/** The browser half of the PNG export: read the page's colours and font, paint the SVG on a canvas, offer the file. */
import type { Diagram, Swatch } from './diagram';
import { diagramSvg, exportFileName, exportScale, type ExportColours } from './diagramexport';

const FONT_FILES: readonly [string, number][] = [['/fonts/lato-latin-400-normal.woff2', 400], ['/fonts/lato-latin-700-normal.woff2', 700]];

export function readColours(root: Element): ExportColours {
  const css = getComputedStyle(root);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const swatch = (name: string) => v(`--dg-${name}`);
  return {
    page: v('--color-page'), ink: v('--color-ink'), soft: v('--color-ink-soft'), line: v('--color-line'),
    charcoal: swatch('charcoal'), ivory: swatch('ivory'),
    swatch: { walnut: swatch('walnut'), bronze: swatch('bronze'), sand: swatch('sand'), ivory: swatch('ivory'), copper: swatch('copper'), glow: swatch('glow') } as Record<Swatch, string>,
  };
}

/** The page's own Lato files as data URLs, so the picture uses the same type. A failed fetch just means the fallback font. */
async function embeddedFontCss(family: string): Promise<string> {
  try {
    const parts = await Promise.all(FONT_FILES.map(async ([url, weight]) => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2")}`;
    }));
    return parts.join('');
  } catch {
    return '';
  }
}

export async function downloadPng(d: Diagram, title: string, root: Element): Promise<boolean> {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return false;
  const measure = (text: string, size: number, weight: number) => { ctx.font = `${weight} ${size}px Lato, system-ui, sans-serif`; return ctx.measureText(text).width; };
  const { svg, layout } = diagramSvg(d, readColours(root), measure, await embeddedFontCss(getComputedStyle(root).fontFamily.split(',')[0]!.trim()));
  const scale = exportScale(layout);
  const image = new Image();
  const loaded = new Promise<boolean>((resolve) => { image.onload = () => resolve(true); image.onerror = () => resolve(false); });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (!(await loaded)) return false;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(layout.w * scale));
  canvas.height = Math.max(1, Math.round(layout.h * scale));
  const paint = canvas.getContext('2d');
  if (!paint) return false;
  paint.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = exportFileName(title);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
