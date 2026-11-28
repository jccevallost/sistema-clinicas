import { MAX_CLINICAL_FILE } from '@dental/shared';
import { AppError } from '../../common/http/app-error';

export function mediaTypeOf(bytes: Buffer) {
  if (
    bytes.length >= 45 &&
    bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    bytes.subarray(12, 16).toString() === 'IHDR' &&
    bytes.subarray(-8, -4).toString() === 'IEND'
  )
    return 'image/png';
  if (
    bytes.length > 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes.at(-2) === 0xff &&
    bytes.at(-1) === 0xd9
  )
    return 'image/jpeg';
  if (
    bytes.length > 8 &&
    bytes.subarray(0, 5).toString() === '%PDF-' &&
    bytes.subarray(-1024).toString('latin1').includes('%%EOF')
  )
    return 'application/pdf';
  return null;
}

export async function generateSmile(
  key: string,
  model: string,
  source: { bytes: Buffer; mediaType: string },
  appearance: 'TONE' | 'ALIGNMENT',
) {
  const instruction =
    appearance === 'TONE'
      ? 'make the visible teeth one natural shade lighter'
      : 'illustrate a subtle cosmetic alignment of the visible smile';
  const prompt = `Create one illustrative aesthetic preview for a dental consultation: ${instruction}. Preserve the identity, expression, gums, lips, face and background. This illustration is not a treatment prediction. Output only the image.`;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(75_000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: source.mediaType, data: source.bytes.toString('base64') } },
            ],
          },
        ],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '1K' } },
      }),
    });
  } catch {
    throw new AppError(502, 'IMAGE_PROVIDER', 'El servicio de imágenes no respondió.');
  }
  if (!response.ok)
    throw new AppError(502, 'IMAGE_PROVIDER', 'El proveedor no pudo generar la simulación.');
  const data = (await response.json()) as {
    candidates?: {
      content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] };
    }[];
  };
  const image = data.candidates?.[0]?.content?.parts?.find(
    (part) => part.inlineData?.data,
  )?.inlineData;
  if (!image?.data || image.data.length > Math.ceil(MAX_CLINICAL_FILE / 3) * 4)
    throw new AppError(502, 'NO_IMAGE', 'El proveedor no devolvió una imagen compatible.');
  const bytes = Buffer.from(image.data, 'base64');
  const type = mediaTypeOf(bytes);
  if (bytes.length > MAX_CLINICAL_FILE || !type?.startsWith('image/') || type !== image.mimeType)
    throw new AppError(502, 'NO_IMAGE', 'La respuesta no contiene una imagen válida.');
  return { bytes, mediaType: type };
}
