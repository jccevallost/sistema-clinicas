import sharp from 'sharp';
import { z } from 'zod';
import { AppError } from '../../../common/http/app-error';
export const SmileInput = z.object({
  consentId: z.uuid(),
  appearance: z.enum(['TONE', 'ALIGNMENT', 'VENEERS', 'DESIGN']),
  authorized: z.literal(true),
  crop: z
    .object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      width: z.number().min(0.05).max(0.7),
      height: z.number().min(0.04).max(0.4),
    })
    .refine(
      (c) => c.x + c.width <= 1.000001 && c.y + c.height <= 1.000001,
      'El recorte debe estar dentro de la foto.',
    ),
});
export type SmileInput = z.infer<typeof SmileInput>;
export async function mouthImage(bytes: Buffer, crop: SmileInput['crop']) {
  try {
    const image = await sharp(bytes, { limitInputPixels: 32_000_000 })
      .rotate()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = image.info;
    const left = Math.min(width - 1, Math.round(width * crop.x)),
      top = Math.min(height - 1, Math.round(height * crop.y));
    return await sharp(image.data)
      .extract({
        left,
        top,
        width: Math.max(1, Math.min(width - left, Math.round(width * crop.width))),
        height: Math.max(1, Math.min(height - top, Math.round(height * crop.height))),
      })
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer();
  } catch {
    throw new AppError(
      400,
      'CROP_INVALID',
      'La fotografía o el recorte no se pudieron interpretar.',
    );
  }
}
export async function markIllustration(bytes: Buffer) {
  const { data, info } = await sharp(bytes, { limitInputPixels: 32_000_000 })
    .rotate()
    .resize(800, 800, { fit: 'contain', background: '#173a32' })
    .removeAlpha()
    .jpeg()
    .toBuffer({ resolveWithObject: true });
  const band = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="60"><rect width="800" height="60" fill="#173a32"/><text x="400" y="38" text-anchor="middle" font-family="sans-serif" font-size="21" fill="white">Simulación ilustrativa — no es un resultado garantizado</text></svg>',
  );
  return sharp(data)
    .extend({ bottom: 60, background: '#173a32' })
    .composite([{ input: band, top: info.height, left: 0 }])
    .jpeg({ quality: 90 })
    .toBuffer();
}
