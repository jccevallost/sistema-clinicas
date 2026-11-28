import { CreatePatientDto } from '@dental/shared';

export const headers = [
  'tipo_documento',
  'documento',
  'nombres',
  'apellidos',
  'telefono',
  'correo',
];
type CsvRow = {
  idType: string;
  idNumber: string;
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
};
export type ImportPreview = { rows: CsvRow[]; errors: string[] };
export function previewPatients(source: string): ImportPreview {
  const text = source.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = first.includes(';') ? ';' : ',';
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  const line = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) records.push(row);
    row = [];
    cell = '';
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') {
        cell += c;
        continue;
      }
      if (text[i + 1] === '"') {
        cell += '"';
        i++;
        continue;
      }
      quoted = false;
      closed = true;
      continue;
    }
    if (c === sep) {
      row.push(cell.trim());
      cell = '';
      closed = false;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      line();
      continue;
    }
    if (c === '"' && !cell && !closed) {
      quoted = true;
      continue;
    }
    if (closed || c === '"')
      return {
        rows: [],
        errors: ['El archivo contiene una comilla fuera de una celda delimitada.'],
      };
    cell += c;
  }
  if (quoted) return { rows: [], errors: ['Hay una celda con comillas sin cerrar.'] };
  line();
  if (records[0]?.join('|') !== headers.join('|'))
    return { rows: [], errors: ['Usa los seis encabezados de la plantilla en el mismo orden.'] };
  const lines = records.slice(1);
  if (!lines.length || lines.length > 100)
    return { rows: [], errors: ['El archivo debe contener entre 1 y 100 pacientes.'] };
  const rows: CsvRow[] = [];
  const errors: string[] = [];
  lines.forEach((cells, index) => {
    if (cells.length !== headers.length) {
      errors.push('Fila ' + (index + 2) + ' · cantidad de columnas incorrecta.');
      return;
    }
    const [type, num, firstName, lastName, phone, email] = cells;
    const payload = {
      idType: type!.toUpperCase(),
      idNumber: num!,
      firstName: firstName!,
      lastName: lastName!,
      phone: phone || undefined,
      email: email || undefined,
    };
    const valid = CreatePatientDto.safeParse(payload);
    if (!valid.success) {
      errors.push(
        'Fila ' + (index + 2) + ' · ' + valid.error.issues.map((i) => i.message).join(' · '),
      );
      return;
    }
    rows.push(payload);
  });
  return { rows, errors };
}
