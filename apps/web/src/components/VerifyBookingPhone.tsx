import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Field, Button } from '@dental/ui';
import { Feedback } from './PracticeUI';

type Request = <T>(path: string, body: unknown) => Promise<T>;
export function VerifyBookingPhone({
  request,
  siteId,
  verified,
  initialPhone,
  onVerified,
}: {
  siteId?: string;
  initialPhone: string;
  request: Request;
  verified: boolean;
  onVerified: (proof: string, phone: string) => void;
}) {
  const [phone, setPhone] = useState(initialPhone),
    [challenge, setChallenge] = useState(''),
    [code, setCode] = useState('');
  const send = useMutation({
    mutationFn: () => request<{ challengeId: string }>('/phone', { phone, siteId }),
    onSuccess: (r) => {
      setChallenge(r.challengeId);
      setCode('');
    },
  });
  const check = useMutation({
    mutationFn: () =>
      request<{ verification: string }>('/phone/verify', { challengeId: challenge, code }),
    onSuccess: (r) => onVerified(r.verification, phone),
  });
  return (
    <fieldset className="phone-verification">
      <legend>Verifica tu celular</legend>
      <Field label="Teléfono registrado o de contacto">
        <input
          value={phone}
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          readOnly={verified || send.isPending || check.isPending}
          onChange={(e) => {
            setPhone(e.target.value);
            setChallenge('');
            check.reset();
            send.reset();
          }}
        />
      </Field>
      {verified ? (
        <p role="status">
          Celular verificado{' '}
          <button
            type="button"
            onClick={() => {
              onVerified('', '');
              setChallenge('');
            }}
          >
            Cambiar
          </button>
        </p>
      ) : (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={phone.length < 9 || send.isPending || check.isPending}
            onClick={() => send.mutate()}
          >
            {challenge ? 'Solicitar otro código' : 'Recibir código por WhatsApp'}
          </Button>
          {challenge && (
            <>
              <Field label="Código de seis dígitos">
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  maxLength={6}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </Field>
              <Button
                type="button"
                disabled={code.length !== 6 || check.isPending || send.isPending}
                onClick={() => check.mutate()}
              >
                Verificar código
              </Button>
              <small>El código vence en 10 minutos.</small>
            </>
          )}
          <Feedback error={send.error ?? check.error} />
        </>
      )}
    </fieldset>
  );
}
