import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field } from '@dental/ui';
import { api } from '../api';
import { Feedback, Modal } from './PracticeUI';
export type Branch = {
  id: string;
  name: string;
  timezone: string;
  address: string | null;
  phoneE164: string | null;
  whatsappPhoneId: string | null;
  openingHours: Record<string, string[][]>;
};
const weekdays = [
  ['mon', 'Lunes'],
  ['tue', 'Martes'],
  ['wed', 'Miércoles'],
  ['thu', 'Jueves'],
  ['fri', 'Viernes'],
  ['sat', 'Sábado'],
  ['sun', 'Domingo'],
];
export function SiteSettings({ sites }: { sites: Branch[] }) {
  const [editing, setEditing] = useState<Branch | 'new' | null>(null);
  const site = editing === 'new' ? null : editing;
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const hours: Record<string, string[][]> = {};
      for (const [key] of weekdays) {
        const ranges = String(form.get(key!) ?? '').trim();
        if (ranges)
          hours[key!] = ranges.split(',').map((range) =>
            range
              .trim()
              .split('-')
              .map((v) => v.trim()),
          );
      }
      return api(site ? '/sites/' + site.id : '/sites', {
        method: site ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          address: form.get('address'),
          phoneE164: form.get('phone') || null,
          whatsappPhoneId: form.get('sender') || null,
          timezone: form.get('zone'),
          openingHours: hours,
        }),
      });
    },
    onSuccess: async () => {
      setEditing(null);
      await qc.invalidateQueries();
    },
  });
  return (
    <section className="card">
      <h2>Sucursales</h2>
      <ul>
        {sites.map((s) => (
          <li key={s.id}>
            <strong>{s.name}</strong> · {s.timezone}{' '}
            <button
              className="text-button"
              onClick={() => {
                save.reset();
                setEditing(s);
              }}
            >
              Editar {s.name}
            </button>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        onClick={() => {
          save.reset();
          setEditing('new');
        }}
      >
        Nueva sucursal
      </Button>
      {editing && (
        <Modal title={site ? 'Editar sucursal' : 'Nueva sucursal'} onClose={() => setEditing(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(new FormData(e.currentTarget));
            }}
          >
            <Field label="Nombre">
              <input required name="name" defaultValue={site?.name} />
            </Field>
            <Field label="Dirección">
              <input name="address" defaultValue={site?.address ?? ''} />
            </Field>
            <Field label="Teléfono de mensajería (internacional)">
              <input
                name="phone"
                type="tel"
                placeholder="+593…"
                defaultValue={site?.phoneE164 ?? ''}
              />
            </Field>
            <Field label="ID de número emisor de WhatsApp Cloud">
              <input
                name="sender"
                inputMode="numeric"
                pattern="[0-9]{1,30}"
                defaultValue={site?.whatsappPhoneId ?? ''}
              />
            </Field>
            <Field label="Zona horaria IANA">
              <input
                required
                name="zone"
                list="site-zones"
                defaultValue={site?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
              />
            </Field>
            <datalist id="site-zones">
              {[
                'America/Guayaquil',
                'Pacific/Galapagos',
                Intl.DateTimeFormat().resolvedOptions().timeZone,
              ]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((v) => (
                  <option key={v} value={v} />
                ))}
            </datalist>
            <p>
              Horario local de atención. Escriba intervalos como 08:00-12:00, 14:00-18:00. Si todos
              quedan vacíos, se usan los horarios de los profesionales.
            </p>
            <div className="form-grid">
              {weekdays.map(([key, label]) => (
                <Field key={key} label={label!}>
                  <input
                    name={key}
                    defaultValue={site?.openingHours[key!]?.map((r) => r.join('-')).join(', ')}
                  />
                </Field>
              ))}
            </div>
            <Feedback error={save.error} />
            <Button disabled={save.isPending}>Guardar sucursal</Button>
          </form>
        </Modal>
      )}
    </section>
  );
}
