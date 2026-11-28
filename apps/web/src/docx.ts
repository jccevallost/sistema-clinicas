// OOXML text and embedded images in a ZIP container with stored entries.
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const encoder = new TextEncoder();

function storedZip(files: [string, string | Uint8Array][]) {
  const local: Uint8Array[] = [],
    central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, source] of files) {
    const name = encoder.encode(path),
      data = typeof source === 'string' ? encoder.encode(source) : source;
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const header = new Uint8Array(30 + name.length),
      h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(12, 33, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    header.set(name, 30);
    local.push(header, data);
    const entry = new Uint8Array(46 + name.length),
      e = new DataView(entry.buffer);
    e.setUint32(0, 0x02014b50, true);
    e.setUint16(4, 20, true);
    e.setUint16(6, 20, true);
    e.setUint16(14, 33, true);
    e.setUint32(16, crc, true);
    e.setUint32(20, data.length, true);
    e.setUint32(24, data.length, true);
    e.setUint16(28, name.length, true);
    e.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);
    offset += header.length + data.length;
  }
  const indexLength = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22),
    e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, indexLength, true);
  e.setUint32(16, offset, true);
  const output = new Uint8Array(offset + indexLength + end.length);
  let cursor = 0;
  for (const part of [...local, ...central, end]) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}

function paragraph(value: string, heading = false) {
  /* eslint-disable no-control-regex -- XML exige eliminar estos caracteres. */
  const text = value
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  /* eslint-enable no-control-regex */
  return `<w:p><w:r>${heading ? '<w:rPr><w:b/><w:color w:val="193E37"/><w:sz w:val="32"/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

export function makeDocx(lines: string[], appendix?: { notes: string[]; image: Uint8Array }) {
  const picture =
    '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2571750" cy="2619375"/><wp:docPr id="1" name="Esquema facial" descr="Mapa frontal de las regiones evaluadas"/><a:graphic><a:graphicData uri="' +
    drawing +
    '/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="cara.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rFace"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2571750" cy="2619375"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  const annex = appendix
    ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
      paragraph('Valoración estética facial', true) +
      picture +
      appendix.notes.map((line) => paragraph(line)).join('')
    : '';
  const body = lines.map((line, i) => paragraph(line, i === 0)).join('') + annex;
  const files: [string, string | Uint8Array][] = [
    [
      '[Content_Types].xml',
      xml +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      '_rels/.rels',
      xml +
        `<Relationships xmlns="${relationships}"><Relationship Id="rDoc" Type="${office}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    [
      'word/document.xml',
      xml +
        `<w:document xmlns:w="${word}" xmlns:r="${office}" xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr></w:body></w:document>`,
    ],
  ];
  if (appendix)
    files.push(
      [
        'word/_rels/document.xml.rels',
        xml +
          `<Relationships xmlns="${relationships}"><Relationship Id="rFace" Type="${office}/image" Target="media/cara.png"/></Relationships>`,
      ],
      ['word/media/cara.png', appendix.image],
    );
  return storedZip(files);
}
