import type { OperationsReport } from '@dental/shared';

// Excel XML permits tab, carriage return and line feed as its only control characters.
/* eslint-disable no-control-regex -- XML exige eliminar estos caracteres. */
const xmlText = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
    );
/* eslint-enable no-control-regex */
type Cell = number | string;
function sheet(name: string, rows: Cell[][]) {
  const cells = (row: Cell[]) =>
    '<Row>' +
    row
      .map(
        (value) =>
          '<Cell><Data ss:Type="' +
          (typeof value === 'number' ? 'Number' : 'String') +
          '">' +
          xmlText(String(value)) +
          '</Data></Cell>',
      )
      .join('') +
    '</Row>';
  return (
    '<Worksheet ss:Name="' +
    xmlText(name) +
    '"><Table>' +
    rows.map(cells).join('') +
    '</Table></Worksheet>'
  );
}

/** Excel XML 2003. Texto tipado explícitamente: las etiquetas no se interpretan como fórmulas. */
export function reportWorkbook(report: OperationsReport) {
  const labels = [
    'Ingresos USD',
    'Gastos USD',
    'Resultado de caja USD',
    'Movimientos',
    'Citas vigentes',
    'Atendidas',
    'Inasistencias',
  ];
  const clinics: Cell[][] = [
    [
      'Clínica',
      'Desde',
      'Hasta',
      ...labels,
      'Presupuestos creados',
      'Aceptados',
      'Marcas planificadas',
      'Marcas completadas',
    ],
  ];
  const sites: Cell[][] = [['Clínica', 'Sede', ...labels]];
  const contribution: Cell[][] = [
    [
      'Clínica',
      'Tratamiento',
      'Número de cobros',
      'Ingreso USD',
      'Costo directo USD',
      'Contribución USD',
    ],
  ];
  const dates: Cell[][] = [
    ['Clínica', 'Fecha', 'Ingresos USD', 'Gastos USD', 'Resultado de caja USD'],
  ];
  for (const c of report.clinics) {
    const values = (
      s: Pick<
        typeof c,
        'income' | 'expense' | 'movements' | 'appointments' | 'completed' | 'missed'
      >,
    ) => [
      s.income / 100,
      s.expense / 100,
      (s.income - s.expense) / 100,
      s.movements,
      s.appointments,
      s.completed,
      s.missed,
    ];
    clinics.push([
      c.name,
      report.from,
      report.to,
      ...values(c),
      c.plansQuoted,
      c.plansAccepted,
      c.treatmentsPlanned,
      c.treatmentsDone,
    ]);
    c.sites.forEach((s) => sites.push([c.name, s.name, ...values(s)]));
    c.contribution.forEach((t) =>
      contribution.push([
        c.name,
        t.name,
        t.count,
        t.income / 100,
        t.cost / 100,
        (t.income - t.cost) / 100,
      ]),
    );
    c.points.forEach((d) =>
      dates.push([c.name, d.day, d.income / 100, d.expense / 100, (d.income - d.expense) / 100]),
    );
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    sheet('Clínicas', clinics) +
    sheet('Sedes', sites) +
    sheet('Flujo diario', dates) +
    sheet('Contribución', contribution) +
    '</Workbook>'
  );
}
export function downloadText(name: string, contents: string, mime: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
