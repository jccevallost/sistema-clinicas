import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { Feedback } from '../components/PracticeUI';
import { headers, previewPatients, type ImportPreview } from './csv';
import { downloadText } from './export';

export function PatientImport() {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<ImportPreview>();
  const [fileName, setName] = useState('');
  const save = useMutation({
    mutationFn: (rows: ImportPreview['rows']) =>
      api<{ created: number; skipped: number }>('/operations/import-patients', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  });
  return (
    <section className="card stack">
      <div>
        <h2>Carga de pacientes</h2>
        <p className="muted">
          Importa hasta 100 pacientes por archivo CSV. Los duplicados por documento se omiten. El
          consentimiento para mensajería se registra desde la ficha.
        </p>
      </div>
      <div className="row">
        <Button
          variant="secondary"
          onClick={() =>
            downloadText(
              'plantilla-pacientes.csv',
              '\uFEFF' + headers.join(';') + '\r\n',
              'text/csv;charset=utf-8',
            )
          }
        >
          Descargar plantilla
        </Button>
      </div>
      <Field label="Archivo CSV">
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={save.isPending}
          onChange={async (e) => {
            save.reset();
            const f = e.target.files?.[0];
            setName(f?.name ?? '');
            setPreview(undefined);
            if (!f) return;
            if (f.size > 100_000) {
              setPreview({ rows: [], errors: ['El archivo supera los 100 KB.'] });
              return;
            }
            try {
              setPreview(previewPatients(await f.text()));
            } catch {
              setPreview({ rows: [], errors: ['No se pudo leer el archivo.'] });
            }
          }}
        />
      </Field>
      {preview && (
        <>
          <h3>
            {fileName} · {preview.rows.length} filas válidas
          </h3>
          {preview.errors.length > 0 && (
            <ul className="alert">
              {preview.errors.slice(0, 10).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
          {!!preview.rows.length && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Tipo / documento</th>
                    <th>Teléfono</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 5).map((p, i) => (
                    <tr key={i}>
                      <td>
                        {p.firstName} {p.lastName}
                      </td>
                      <td>
                        {p.idType} · {p.idNumber}
                      </td>
                      <td>{p.phone || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div>
            <Button
              disabled={
                save.isSuccess || save.isPending || !!preview.errors.length || !preview.rows.length
              }
              onClick={() => save.mutate(preview.rows)}
            >
              Importar {preview.rows.length} pacientes
            </Button>
          </div>
        </>
      )}
      <Feedback
        error={save.error}
        success={
          save.data
            ? save.data.created +
              ' pacientes creados · ' +
              save.data.skipped +
              ' duplicados omitidos.'
            : undefined
        }
      />
    </section>
  );
}
