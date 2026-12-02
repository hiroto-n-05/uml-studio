/** 図に使うフォント。どの端末でも同じ見た目になるようアプリに同梱している */
export const FONT_FAMILY = 'Arimo';
export const FONT_STACK = `${FONT_FAMILY}, Arial, Helvetica, sans-serif`;
export const FONT_SIZE = 13;

export interface TextStyle {
  italic?: boolean;
}

export type Measure = (text: string, style?: TextStyle) => number;

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

/** ブラウザで文字列の幅を測る */
export const measureText: Measure = (text, style) => {
  const key = `${style?.italic ? 'i' : 'n'}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (!ctx) {
    ctx = document.createElement('canvas').getContext('2d');
  }
  if (!ctx) return text.length * FONT_SIZE * 0.55;
  ctx.font = `${style?.italic ? 'italic ' : ''}${FONT_SIZE}px ${FONT_STACK}`;
  const w = ctx.measureText(text).width;
  cache.set(key, w);
  return w;
};

/** フォント読み込み後に呼び、古い計測結果を捨てる */
export function clearMeasureCache(): void {
  cache.clear();
}

/** テスト用の近似計測 */
export const approxMeasure: Measure = (text) => text.length * 7;

/** 同梱フォントの読み込みを待つ */
export async function loadDiagramFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([
    document.fonts.load(`${FONT_SIZE}px ${FONT_FAMILY}`),
    document.fonts.load(`italic ${FONT_SIZE}px ${FONT_FAMILY}`),
  ]);
  clearMeasureCache();
}
