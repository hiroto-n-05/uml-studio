import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Diagram } from '../model/types';
import { DiagramGraphic } from '../render/SceneSvg';
import { measureText, FONT_FAMILY } from '../render/measure';
import { buildScene, sceneBounds } from '../render/scene';
import arimoRegular from '@fontsource/arimo/files/arimo-latin-400-normal.woff2?url';
import arimoItalic from '@fontsource/arimo/files/arimo-latin-400-italic.woff2?url';

const MARGIN = 16;

let fontCss: Promise<string> | null = null;

async function toDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 画像化した SVG の中でもフォントが使えるよう、フォントを埋め込む CSS を作る */
function embeddedFontCss(): Promise<string> {
  if (!fontCss) {
    fontCss = Promise.all([toDataUrl(arimoRegular), toDataUrl(arimoItalic)]).then(
      ([n, i]) =>
        `@font-face{font-family:'${FONT_FAMILY}';font-style:normal;font-weight:400;src:url(${n}) format('woff2');}` +
        `@font-face{font-family:'${FONT_FAMILY}';font-style:italic;font-weight:400;src:url(${i}) format('woff2');}`,
    );
    fontCss.catch(() => {
      fontCss = null;
    });
  }
  return fontCss;
}

/** 図を、背景が透明な SVG 文字列にする */
export async function diagramToSvg(d: Diagram): Promise<{ svg: string; width: number; height: number } | null> {
  const scene = buildScene(d, measureText);
  const b = sceneBounds(scene);
  if (!b) return null;
  const width = Math.ceil(b.w + MARGIN * 2);
  const height = Math.ceil(b.h + MARGIN * 2);
  const css = await embeddedFontCss();
  const body = renderToStaticMarkup(createElement(DiagramGraphic, { diagram: d, scene }));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${b.x - MARGIN} ${b.y - MARGIN} ${width} ${height}">` +
    `<style>${css}</style>${body}</svg>`;
  return { svg, width, height };
}

/** 図を PNG にする（背景透明） */
export async function diagramToPng(d: Diagram, scale: number): Promise<Blob | null> {
  const r = await diagramToSvg(d);
  if (!r) return null;
  const url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('画像の作成に失敗しました'));
      img.src = url;
    });
    // 埋め込みフォントの反映を待つ
    await new Promise((res) => setTimeout(res, 50));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(r.width * scale);
    canvas.height = Math.round(r.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, r.width, r.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
