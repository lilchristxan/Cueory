/**
 * Makes a chosen picture small enough for a page before it goes in (the page's JSON holds it as a data: address, and a page
 * may be at most 1 MB; see docsize.ts). Loaded only when a student chooses a picture.
 *
 * The longest side becomes at most 1600 px. A PNG with transparency stays PNG while it is small, and otherwise becomes
 * WebP, which keeps transparency; any other picture becomes WebP (JPEG where the browser can't write WebP). A GIF is kept
 * as it is, so an animation still moves. The smallest result wins, including the original when nothing gets smaller.
 */
export const PICTURE_MAX_SIDE = 1600;
export const PICTURE_QUALITY = 0.82;
/** A PNG this small is kept as it is (re-encoding would only blur it). */
export const SMALL_PNG_BYTES = 300 * 1024;

/** The size a picture is drawn at: the longest side at most `maxSide`, never larger than it was. */
export function scaledSize(width: number, height: number, maxSide = PICTURE_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('unreadable picture')));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable picture'));
    reader.readAsDataURL(blob);
  });
}

function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = context.getImageData(0, 0, width, height);
  for (let index = 3; index < data.length; index += 4) if (data[index]! < 255) return true;
  return false;
}

/** JPEG has no transparency, so a picture saved as JPEG is laid on white (picture data, not an interface colour). */
const JPEG_BACKDROP = 'white';

/** The picture as a data: address, made as small as it sensibly can be. */
export async function shrinkPicture(file: File): Promise<string> {
  const original = await readAsDataUrl(file);
  if (file.type === 'image/gif') return original;
  const bitmap = await createImageBitmap(file);
  const from = { width: bitmap.width, height: bitmap.height };
  const size = scaledSize(from.width, from.height);
  const resized = size.width !== from.width || size.height !== from.height;
  if (file.type === 'image/png' && file.size <= SMALL_PNG_BYTES && !resized) {
    bitmap.close();
    return original;
  }
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    return original;
  }
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  // The original still counts when it needed no resizing (it may already be the smallest).
  const candidates: string[] = resized ? [] : [original];
  const webp = canvas.toDataURL('image/webp', PICTURE_QUALITY);
  const canWebp = webp.startsWith('data:image/webp');
  if (canWebp) candidates.push(webp);
  const clear = file.type !== 'image/jpeg' && hasTransparency(context, size.width, size.height);
  if (clear) candidates.push(canvas.toDataURL('image/png'));
  if (!canWebp && !clear) {
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = JPEG_BACKDROP;
    context.fillRect(0, 0, size.width, size.height);
    candidates.push(canvas.toDataURL('image/jpeg', PICTURE_QUALITY));
  }
  if (candidates.length === 0) candidates.push(canvas.toDataURL('image/png'));
  return candidates.reduce((best, candidate) => (candidate.length < best.length ? candidate : best));
}
