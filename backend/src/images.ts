import sharp from 'sharp';
import { ApiError } from './http.ts';

/** The part to keep, in fractions of the upright picture's width and height. */
export interface Crop { x: number; y: number; w: number; h: number }
const FORMATS = new Set(['jpeg', 'png', 'webp']);

/**
 * Rebuilds a picture from its pixels alone. That drops everything else in the file:
 * the GPS position a phone stored, the camera's serial number, and anything hidden inside.
 */
export async function remakePicture(input: Buffer, crop: Crop | null, size: { width: number; height: number }) {
  try {
    const source = sharp(input, { limitInputPixels: 50_000_000, animated: false, failOn: 'error' });
    const { format } = await source.metadata();
    if (!format || !FORMATS.has(format)) throw new Error('format');
    const upright = await source.rotate().toBuffer({ resolveWithObject: true });
    let image = sharp(upright.data);
    if (crop) {
      const { width, height } = upright.info;
      const left = Math.min(Math.floor(crop.x * width), width - 1);
      const top = Math.min(Math.floor(crop.y * height), height - 1);
      image = image.extract({
        left, top, width: Math.max(1, Math.min(Math.round(crop.w * width), width - left)), height: Math.max(1, Math.min(Math.round(crop.h * height), height - top)),
      });
    }
    const out = await image.resize(size.width, size.height, { fit: 'cover' }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    return { data: out.data, contentType: 'image/webp', width: out.info.width, height: out.info.height };
  } catch {
    throw new ApiError(400, 'unreadable_picture');
  }
}
