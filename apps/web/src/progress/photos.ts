import type { Measurement } from '@fitness/shared';
import { apiFile, uploadFile } from '../api.ts';

const LONGEST_SIDE = 1600;

export class UnreadablePhoto extends Error {}

/**
 * Redraws a photo smaller and as a JPEG. Redrawing also leaves behind everything hidden in the
 * original file, such as where it was taken.
 */
export async function preparePhoto(file: Blob): Promise<Blob> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new UnreadablePhoto();
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new UnreadablePhoto())), 'image/jpeg', 0.85),
  );
}

const address = (id: string, name: string) => `/body/photo?id=${id}&name=${encodeURIComponent(name)}`;

export const photoBlob = (id: string, name: string): Promise<Blob> => apiFile(address(id, name));

export const uploadPhoto = async (file: Blob, date: string, view: string): Promise<Measurement> =>
  uploadFile<Measurement>(`/body/photo?date=${date}&view=${view}`, await preparePhoto(file));

export const photoAddress = address;
