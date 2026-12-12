import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Diagram } from '../model/types';
import { DiagramGraphic } from '../render/SceneSvg';
import { measureText, FONT_FAMILY } from '../render/measure';
import { buildScene, sceneBounds } from '../render/scene';
// フォントはアプリ本体に埋め込んでおく（通信やキャッシュの状態に左右されないように）
import arimoRegular from '@fontsource/arimo/files/arimo-latin-400-normal.woff2?inline';
import arimoItalic from '@fontsource/arimo/files/arimo-latin-400-italic.woff2?inline';

const MARGIN = 16;
/** スマホでも確実に作れる画像の大きさの上限（画素数） */
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8192;

const FONT_CSS =
  `@font-face{font-family:'${FONT_FAMILY}';font-style:normal;font-weight:400;src:url(${arimoRegular}) format('woff2');}` +
  `@font-face{font-family:'${FONT_FAMILY}';font-style:italic;font-weight:400;src:url(${arimoItalic}) format('woff2');}`;

/** 図を、背景が透明な SVG 文字列にする */
export function diagramToSvg(d: Diagram): { svg: string; width: number; height: number } | null {
  const scene = buildScene(d, measureText);
  const b = sceneBounds(scene);
  if (!b) return null;
  const width = Math.ceil(b.w + MARGIN * 2);
  const height = Math.ceil(b.h + MARGIN * 2);
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        createElement(
          'svg',
          {
            xmlns: 'http://www.w3.org/2000/svg',
            width,
            height,
            viewBox: `${b.x - MARGIN} ${b.y - MARGIN} ${width} ${height}`,
          },
          createElement('style', null, FONT_CSS),
          createElement(DiagramGraphic, { diagram: d, scene }),
        ),
      ),
    );
    const el = host.firstElementChild;
    if (!el) throw new Error('図を描けませんでした');
    return { svg: new XMLSerializer().serializeToString(el), width, height };
  } finally {
    root.unmount();
  }
}

/** 図を PNG にする（背景透明） */
export async function diagramToPng(d: Diagram, scale: number): Promise<Blob | null> {
  const r = diagramToSvg(d);
  if (!r) return null;
  // 大きすぎる図はスマホで失敗するので、倍率を自動で下げる
  const fit = Math.min(scale, Math.sqrt(MAX_PIXELS / (r.width * r.height)), MAX_SIDE / r.width, MAX_SIDE / r.height);
  const s = Math.max(fit, 0.5);
  const url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('図を画像に変換できませんでした'));
      img.src = url;
    });
    // 埋め込みフォントの反映を待つ
    await new Promise((res) => setTimeout(res, 50));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(r.width * s));
    canvas.height = Math.max(1, Math.round(r.height * s));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('この端末では画像を作れませんでした');
    ctx.scale(s, s);
    ctx.drawImage(img, 0, 0, r.width, r.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('画像が大きすぎます。設定で解像度を下げてください');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
