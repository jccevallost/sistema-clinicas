import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { Feedback } from './PracticeUI';
type Setting = { key: string; secret: boolean; configured: boolean; value?: string };
const groups = [
  [
    'WhatsApp y recepción',
    /^(WHATSAPP|META_(?!ADS|AD_ACCOUNT)|MANYCHAT|PATIENT_BOOKING|CLINIC_WHATSAPP|REACTIVATION|APPOINTMENT)/,
  ],
  ['Campañas publicitarias', /^(ADS|META_AD|GOOGLE_ADS|TIKTOK)/],
  ['Imágenes e IA de texto', /^(AI_IMAGE|SMILE|GEMINI|ANTHROPIC|LLM)/],
  ['Cobros y facturación', /^(DEUNA|QR_PAYMENT|PAYMENT|INVOICING)/],
] as const;
export function IntegrationSettings() {
  const qc = useQueryClient(),
    [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['integration-settings'],
    queryFn: () => api<{ version: number; fields: Setting[] }>('/integrations'),
  });
  const save = useMutation({
    mutationFn: (body: object) =>
      api('/integrations', { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: async () => {
      setNotice('Configuración guardada.');
      await qc.invalidateQueries({ queryKey: ['integration-settings'] });
      await qc.invalidateQueries({ queryKey: ['integration-smile'] });
    },
  });
  return (
    <section className="card">
      <h2>Conexiones de la clínica</h2>
      <Feedback error={query.error ?? save.error} />
      <p role="status">{notice}</p>
      {query.data &&
        groups.map(([label, pattern]) => (
          <details key={label}>
            <summary>{label}</summary>
            <form
              key={query.data!.version}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget),
                  changes: Record<string, string | null> = {};
                for (const f of query.data!.fields.filter((f) => pattern.test(f.key))) {
                  const value = String(data.get(f.key) ?? '');
                  if (data.has('clear.' + f.key)) changes[f.key] = null;
                  else if (f.secret ? value !== '' : value !== f.value)
                    changes[f.key] = value || null;
                }
                if (Object.keys(changes).length)
                  save.mutate({ version: query.data!.version, changes });
              }}
            >
              {query
                .data!.fields.filter((f) => pattern.test(f.key))
                .map((f) => (
                  <div key={f.key}>
                    <Field label={f.key}>
                      <input
                        autoComplete="off"
                        type={f.secret ? 'password' : 'text'}
                        name={f.key}
                        defaultValue={f.secret ? '' : f.value}
                        placeholder={f.secret && f.configured ? 'Credencial guardada' : ''}
                      />
                    </Field>
                    {f.secret && f.configured && (
                      <label>
                        <input type="checkbox" name={'clear.' + f.key} /> Retirar esta credencial
                      </label>
                    )}
                  </div>
                ))}
              <Button disabled={save.isPending}>Guardar {label}</Button>
            </form>
          </details>
        ))}
    </section>
  );
}
