import { describe, expect, it } from 'vitest';
import { headers, previewPatients } from './csv';
import { reportWorkbook } from './export';
describe('importación y reporte de gestión', () => {
  it('interpreta CSV delimitado, BOM y texto con comillas sin corregir documentos inválidos', () => {
    const h = headers.join(';');
    const valid = previewPatients(
      '\uFEFF' + h + '\r\nPASAPORTE;XZ123;"Ana; María";"Pérez ""JR""";;\r\n',
    );
    expect(valid.errors).toEqual([]);
    expect(valid.rows[0]).toMatchObject({ firstName: 'Ana; María', lastName: 'Pérez "JR"' });
    expect(previewPatients(h + '\nCEDULA;0000000000;Ana;Mena;;').errors).toHaveLength(1);
    expect(previewPatients(h + '\n"sin cerrar').errors).toHaveLength(1);
  });
  it('exporta dinero numérico y conserva nombres como texto escapado en Excel', () => {
    const output = reportWorkbook({
      from: '2026-01-01',
      to: '2026-01-02',
      clinics: [
        {
          id: '1',
          name: '=2+2 & <Q>',
          income: 1234,
          expense: 110,
          movements: 2,
          appointments: 1,
          completed: 1,
          missed: 0,
          plansQuoted: 1,
          plansAccepted: 0,
          treatmentsPlanned: 0,
          treatmentsDone: 1,
          sites: [],
          points: [],
          contribution: [],
        },
      ],
    });
    expect(output).toContain('ss:Type="String">=2+2 &amp; &lt;Q&gt;');
    expect(output).toContain('ss:Type="Number">12.34');
    expect(output.match(/<Worksheet /g)).toHaveLength(4);
  });
});
