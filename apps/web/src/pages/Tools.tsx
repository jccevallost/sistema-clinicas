import { useState } from 'react';
import { BarcodeError, isExpired, parseBarcode, type BarcodeResult } from '@dental/domain';
import { normalizeEcuadorPhone, validateCedula, validateRuc } from '@dental/shared';
import { Field } from '@dental/ui';

const EXAMPLES = [
  {
    label: 'Implante GS1 (paréntesis)',
    value: '(01)09506000134352(17)281231(10)LOTE-A77(21)SN0042',
  },
  { label: 'Implante GS1 crudo (lector USB)', value: '01095060001343521727063010B-1234<GS>21XYZ9' },
  { label: 'Injerto HIBC', value: '+E123IMP0BL1/$$3271130LOT55' },
  { label: 'Lote vencido', value: '(01)09506000134352(17)250131(10)VIEJO1' },
  { label: 'EAN-13 (sin lote)', value: '9506000134352' },
];

function withHibcCheck(v: string) {
  // Los ejemplos HIBC se completan con su carácter de control para que el lector los acepte.
  if (!v.startsWith('+')) return v;
  const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
  return v + C[[...v].reduce((s, ch) => s + C.indexOf(ch), 0) % 43];
}

export function Tools() {
  const [code, setCode] = useState('');
  const [id, setId] = useState('');
  const [phone, setPhone] = useState('');
  let parsed: BarcodeResult | null = null;
  let err: string | null = null;
  if (code.trim()) {
    try {
      parsed = parseBarcode(code);
    } catch (e) {
      err = e instanceof BarcodeError ? e.message : 'Código no reconocido';
    }
  }
  const ced = /^\d{10}$/.test(id.replace(/\D/g, '')) ? validateCedula(id) : null;
  const ruc = /^\d{13}$/.test(id.replace(/\D/g, ''))
    ? validateRuc(id, { strictSocietyChecksum: false })
    : null;
  const tel = phone ? normalizeEcuadorPhone(phone) : null;
  return (
    <div className="stack">
      <div>
        <h1>Escáner y validadores</h1>
        <p className="lead">
          Lo que usará el sistema al registrar implantes, injertos y pacientes. Funciona con la
          cámara (Fase 4) o con un lector USB tipo teclado.
        </p>
      </div>
      <section className="card">
        <h2>Lote por paciente: lectura de códigos GS1 / HIBC</h2>
        <Field label="Escanee o pegue el código">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="mono"
            autoComplete="off"
          />
        </Field>
        <div className="tabs">
          {EXAMPLES.map((x) => (
            <button
              key={x.label}
              type="button"
              className="btn secondary"
              onClick={() => setCode(withHibcCheck(x.value))}
            >
              {x.label}
            </button>
          ))}
        </div>
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}
        {parsed && (
          <dl className="kv" data-testid="lectura">
            <dt>Formato</dt>
            <dd>{parsed.kind}</dd>
            {'gtin' in parsed && (
              <>
                <dt>GTIN / REF</dt>
                <dd className="mono">{parsed.gtin ?? '—'}</dd>
              </>
            )}
            {'lic' in parsed && (
              <>
                <dt>Fabricante (LIC)</dt>
                <dd className="mono">{parsed.lic ?? '—'}</dd>
                <dt>Producto</dt>
                <dd className="mono">{parsed.product ?? '—'}</dd>
              </>
            )}
            <dt>Lote</dt>
            <dd className="mono">
              {parsed.lot ?? (parsed.kind === 'EAN13' ? 'Ingresar a mano' : '—')}
            </dd>
            <dt>Serie</dt>
            <dd className="mono">{parsed.serial ?? '—'}</dd>
            <dt>Vencimiento</dt>
            <dd>
              {parsed.expiry ?? '—'}{' '}
              {parsed.expiry &&
                (isExpired(parsed.expiry) ? (
                  <span className="badge bad">VENCIDO · uso bloqueado</span>
                ) : (
                  <span className="badge ok">Vigente</span>
                ))}
            </dd>
          </dl>
        )}
      </section>
      <section className="card">
        <h2>Validadores de Ecuador</h2>
        <div className="row">
          <Field label="Cédula (10) o RUC (13)">
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              inputMode="numeric"
              placeholder="1712345675"
            />
          </Field>
          <Field label="Teléfono">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              placeholder="(02) 222-3333 o 099 123 4567"
            />
          </Field>
        </div>
        <p data-testid="validacion-id">
          {ced &&
            (ced.valid ? (
              <span className="badge ok">Cédula válida</span>
            ) : (
              <span className="badge bad">{ced.reason}</span>
            ))}
          {ruc &&
            (ruc.valid ? (
              <span className="badge ok">
                RUC válido ·{' '}
                {ruc.type === 'NATURAL'
                  ? 'persona natural'
                  : ruc.type === 'PUBLIC'
                    ? 'sector público'
                    : 'sociedad'}
                {ruc.checksumVerified ? '' : ' (verificador no estándar)'}
              </span>
            ) : (
              <span className="badge bad">{ruc.reason}</span>
            ))}
          {id && !ced && !ruc && (
            <span className="muted">Escriba 10 dígitos (cédula) o 13 (RUC).</span>
          )}
        </p>
        <p>
          {phone &&
            (tel ? (
              <span className="badge ok">
                {tel.e164} · {tel.type === 'MOBILE' ? 'móvil (WhatsApp)' : 'fijo'}
              </span>
            ) : (
              <span className="badge bad">Teléfono inválido</span>
            ))}
        </p>
      </section>
    </div>
  );
}
