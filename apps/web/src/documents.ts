import {
  FACIAL_ZONES,
  quoteTotal,
  type FacialAssessment,
  type PracticeRecord,
} from '@dental/shared';
import { api } from './api';
import { makeDocx } from './docx';
import { facePng, pdfFace, zoneNumber } from './facialDrawing';
import { money } from './components/PracticeUI';
import { dateLabel } from './practice';
export function downloadFile(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Self-contained, paginated PDF with embedded WinAnsi text; no external document service.
type AssessmentAppendix = { details: FacialAssessment; createdAt: string };
function assessmentLines({ details, createdAt }: AssessmentAppendix) {
  return [
    details.title,
    `Fecha de valoración: ${dateLabel(createdAt.slice(0, 10))}`,
    ...details.findings.map((f) => `${zoneNumber(f.zone)}. ${FACIAL_ZONES[f.zone]}: ${f.note}`),
    ...(details.plan ? ['Plan propuesto', details.plan] : []),
  ];
}
export function makePdf(lines: string[], assessment?: AssessmentAppendix): Uint8Array {
  const wrap = (items: string[]) =>
    items.flatMap((line) => {
      const words = line.split(/\s+/);
      const result: string[] = [];
      let current = '';
      for (const word of words) {
        if (current.length + word.length > 86 && current) {
          result.push(current);
          current = '';
        }
        current += (current ? ' ' : '') + word;
      }
      result.push(current);
      return result;
    });
  const wrapped = wrap(lines);
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += 43) pages.push(wrapped.slice(i, i + 43));
  if (!pages.length) pages.push(['']);
  const diagramPage = pages.length;
  if (assessment) {
    const notes = wrap(assessmentLines(assessment));
    pages.push(notes.splice(0, 18));
    while (notes.length) pages.push(notes.splice(0, 43));
  }
  const objects: string[] = [
    '',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  const ids: number[] = [];
  const escape = (s: string) => s.replace(/[^\x20-\xff]/g, '-').replace(/([\\()])/g, '\\$1');
  for (const [i, page] of pages.entries()) {
    const pageId = objects.length + 1;
    const streamId = pageId + 1;
    ids.push(pageId);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`,
    );
    const diagram = i === diagramPage && assessment;
    const stream = `${diagram ? `BT /F1 17 Tf 48 782 Td (Valoración estética facial) Tj ET\n${pdfFace(diagram.details.findings)}\n` : ''}0.09 0.26 0.23 rg\nBT /F1 11 Tf 48 ${diagram ? 363 : 786} Td 16 TL\n${page.map((l) => `(${escape(l)}) Tj T*`).join('\n')}\nET\nBT /F1 9 Tf 48 35 Td (Pagina ${i + 1} de ${pages.length}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${ids.map((n) => `${n} 0 R`).join(' ')}] >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
}
export async function exportDocument(kind: 'QUOTE' | 'PAYROLL', id: string, format: 'pdf' | 'doc') {
  const result = await api<{
    record: PracticeRecord;
    clinic: { name: string; ruc: string | null };
    recipient: string;
    assessment?: AssessmentAppendix | null;
  }>(`/practice/export/${kind}/${id}`, { method: 'POST' });
  const r = result.record;
  const lines = [
    result.clinic.name,
    result.clinic.ruc ? `RUC: ${result.clinic.ruc}` : '',
    kind === 'QUOTE' ? 'PRESUPUESTO DE TRATAMIENTO' : 'ROL DE PAGOS - BORRADOR ADMINISTRATIVO',
    `Referencia: ${r.id}`,
    `Destinatario: ${result.recipient}`,
    `Version: ${r.version}`,
    '',
  ];
  if (kind === 'QUOTE') {
    const d = (r as PracticeRecord<'QUOTE'>).data;
    lines.push(
      d.title,
      `Valido hasta: ${dateLabel(d.validUntil)}`,
      '',
      ...d.lines.map(
        (l, i) =>
          `${i + 1}. ${l.description}${l.tooth ? ` - Pieza ${l.tooth}` : ''} | ${l.quantity} x ${money(l.unitCents)} = ${money(l.quantity * l.unitCents)}`,
      ),
      '',
      `TOTAL USD: ${money(quoteTotal(d.lines))}`,
      '',
      d.notes,
      'Aceptacion del paciente: __________________________',
      'Profesional: ____________________________________',
    );
  } else {
    const d = (r as PracticeRecord<'PAYROLL'>).data;
    lines.push(
      `Periodo: ${d.period}`,
      `Sueldo / honorario base: ${money(d.baseCents)}`,
      `Produccion declarada: ${money(d.productionCents)}`,
      `Comision (${d.commissionPct}%): ${money(d.commissionCents)}`,
      `Bonos: ${money(d.bonusCents)}`,
      `Deducciones: ${money(d.deductionCents)}`,
      `NETO A RECIBIR: ${money(d.netCents)}`,
      '',
      d.notes,
      'Calculo administrativo con valores configurados por la clinica.',
      'Requiere revision contable y laboral antes de su uso oficial.',
      'Recibido por: ____________________________________',
    );
  }
  const filename = `${kind === 'QUOTE' ? 'presupuesto' : 'rol-pagos'}-${id.slice(0, 8)}`;
  if (format === 'pdf')
    downloadFile(
      `${filename}.pdf`,
      makePdf(lines, result.assessment ?? undefined) as BlobPart,
      'application/pdf',
    );
  else {
    const a = result.assessment;
    const appendix = a
      ? { notes: assessmentLines(a), image: await facePng(a.details.findings) }
      : undefined;
    downloadFile(
      `${filename}.docx`,
      makeDocx(lines, appendix),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
  }
}
