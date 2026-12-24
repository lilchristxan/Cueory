/** Opening a student's own picture in the browser: Label it uses this, and so does a study set (`study-set/embed-picture.ts`). */
import { MAX_PICTURE_CHARS, capPictureSize } from './model';

export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
/** The largest own picture, in bytes. It is read into this tab's memory only. */
export const MAX_PICTURE_BYTES = 10_000_000;

export interface FittedPicture {
  src: string;
  width: number;
  height: number;
}

export function readAsAddress(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

/**
 * Opens a picture's data address and scales it to the size and length limits. One already inside them is kept as it is,
 * unless `redraw` asks for a fresh copy. Fails with 'open' (not a picture that opens) or 'size' (still too long).
 */
export function fitPicture(raw: string, { redraw = false } = {}): Promise<FittedPicture> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error('open'));
    image.onload = () => {
      const asIs = { src: raw, width: image.naturalWidth, height: image.naturalHeight };
      const size = capPictureSize(image.naturalWidth, image.naturalHeight);
      if (size.width === 0 || size.height === 0) {
        reject(new Error('open'));
        return;
      }
      if (!redraw && size.width === image.naturalWidth && size.height === image.naturalHeight && raw.length <= MAX_PICTURE_CHARS) {
        resolve(asIs);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) {
        if (redraw || raw.length > MAX_PICTURE_CHARS) {
          reject(new Error(redraw ? 'open' : 'size'));
          return;
        }
        resolve(asIs);
        return;
      }
      // Lay see-through pictures on white paper (--picture-paper) before keeping as JPEG in tab memory only.
      const paper = getComputedStyle(document.documentElement).getPropertyValue('--picture-paper').trim();
      if (paper) {
        context.fillStyle = paper;
        context.fillRect(0, 0, size.width, size.height);
      }
      context.drawImage(image, 0, 0, size.width, size.height);
      // Without the paper token a JPEG would turn see-through parts black, so keep PNG then.
      const scaled = paper ? canvas.toDataURL('image/jpeg', 0.85) : canvas.toDataURL('image/png');
      if (scaled.length > MAX_PICTURE_CHARS) {
        reject(new Error('size'));
        return;
      }
      resolve({ src: scaled, width: size.width, height: size.height });
    };
    image.src = raw;
  });
}
