import { FACIAL_ZONES, type FacialAssessment, type FacialZone } from '@dental/shared';

export const facePaths = [
  // Silhouette, ears and neck.
  'M 74 141 C 62 111 67 78 83 56 C 101 32 123 24 148 24 C 184 23 211 39 226 65 C 237 84 239 115 228 143',
  'M 74 139 C 65 128 60 140 64 155 C 67 168 72 176 80 173 M 227 139 C 236 128 241 140 237 155 C 234 168 229 176 221 173',
  'M 73 135 C 77 119 76 101 86 82 C 102 74 112 67 125 54 C 149 75 185 76 211 84 C 221 98 224 117 227 136',
  'M 74 137 C 78 158 77 182 89 207 C 101 230 122 249 139 257 C 146 260 155 260 163 256 C 185 246 205 224 214 204 C 223 185 223 160 227 137',
  'M 111 239 C 111 253 107 263 98 268 C 83 275 59 279 47 287 M 190 239 C 190 253 194 263 203 268 C 218 275 242 279 254 287',
  'M 95 269 C 111 279 126 286 141 288 M 206 269 C 190 279 175 286 160 288',
  // Brow, eyelids and irises.
  'M 91 121 C 101 112 115 111 129 118 M 172 118 C 186 111 200 112 210 121',
  'M 92 134 C 105 124 120 124 131 134 C 119 143 105 144 92 134 Z M 170 134 C 181 124 196 124 209 134 C 196 144 182 143 170 134 Z',
  'M 108 130 C 106 142 119 142 117 130 M 184 130 C 182 142 195 142 193 130',
  'M 94 145 C 105 150 117 150 126 145 M 175 145 C 184 150 196 150 207 145',
  // Nose, malar contours and philtrum.
  'M 143 139 C 142 151 139 163 136 170 M 158 139 C 159 151 162 163 165 170',
  'M 136 169 C 127 178 133 183 140 178 C 147 180 153 181 161 178 C 168 183 174 177 165 169',
  'M 145 183 L 143 191 M 156 183 L 158 191 M 90 162 C 95 172 105 175 114 174 M 211 162 C 206 172 196 175 187 174',
  // Lips, teeth, jaw and chin.
  'M 123 201 C 132 199 139 192 146 195 L 151 197 L 156 195 C 163 192 171 199 179 201 C 171 213 159 217 151 217 C 140 217 130 212 123 201 Z',
  'M 124 201 C 138 204 162 205 178 201 M 131 204 C 142 212 162 212 172 204',
  'M 142 204 L 142 208 M 151 205 L 151 210 M 160 204 L 160 208',
  'M 128 185 C 120 191 117 200 117 207 M 173 185 C 181 191 184 200 184 207 M 136 235 C 146 238 155 238 165 235',
];
export const zoneLocations: Record<FacialZone, [number, number]> = {
  FOREHEAD: [150, 96],
  EYES: [117, 131],
  NOSE: [151, 167],
  CHEEKS: [198, 167],
  LIPS: [129, 196],
  SMILE: [171, 209],
  CHIN: [151, 242],
  JAW: [95, 212],
};
const zoneKeys = Object.keys(FACIAL_ZONES) as FacialZone[];
export const zoneNumber = (zone: FacialZone) => zoneKeys.indexOf(zone) + 1;

export function svgForFace(findings: FacialAssessment['findings']) {
  const paths = facePaths.map((d) => `<path d="${d}"/>`).join('');
  const markers = findings
    .map(({ zone }) => {
      const [x, y] = zoneLocations[zone];
      return `<circle cx="${x}" cy="${y}" r="8" fill="#12645d"/><text x="${x}" y="${y + 3}" text-anchor="middle" font-family="Arial" font-size="9" fill="white">${zoneNumber(zone)}</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 305" width="300" height="305"><rect width="300" height="305" fill="#fafcfb"/><g fill="none" stroke="#485e57" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</g>${markers}</svg>`;
}

// Paths use only absolute M, L, C and Z, which map directly to PDF path operators.
export function pdfFace(findings: FacialAssessment['findings']) {
  const path = (d: string) =>
    [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)]
      .map(([, op, coords]) => `${coords!.trim()} ${{ M: 'm', L: 'l', C: 'c', Z: 'h' }[op!]}`)
      .join('\n');
  const outline = facePaths.map((d) => `${path(d)} S`).join('\n');
  const markers = findings
    .map(({ zone }) => {
      const [x, y] = zoneLocations[zone];
      return `0.07 0.39 0.36 rg ${x - 7} ${y - 7} 14 14 re f 1 1 1 rg BT /F1 9 Tf 1 0 0 -1 ${x - 2.5} ${y + 3} Tm (${zoneNumber(zone)}) Tj ET`;
    })
    .join('\n');
  return `q 1.15 0 0 -1.15 124 730 cm 0.28 0.37 0.34 RG 1.5 w 1 J 1 j\n${outline}\n${markers}\nQ`;
}

export async function facePng(findings: FacialAssessment['findings']): Promise<Uint8Array> {
  const svg = new Blob([svgForFace(findings)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 610;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar el esquema facial.');
    context.drawImage(image, 0, 0, 600, 610);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo incorporar el esquema al documento.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
