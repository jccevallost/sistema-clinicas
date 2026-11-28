// The authenticator's PRF output is only used to wrap a device-local key.
export type Passkey = { id: ArrayBuffer; salt: Uint8Array<ArrayBuffer> };
const random = () => crypto.getRandomValues(new Uint8Array(32));

export async function hasPlatformAuthenticator() {
  return (
    !!window.PublicKeyCredential &&
    (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  );
}

type PrfResult = { prf?: { enabled?: boolean; results?: { first: ArrayBuffer } } };
function output(credential: PublicKeyCredential) {
  return (credential.getClientExtensionResults() as PrfResult).prf;
}

export async function readPasskey(passkey: Passkey) {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      allowCredentials: [{ id: passkey.id, type: 'public-key', transports: ['internal'] }],
      userVerification: 'required',
      extensions: {
        prf: { eval: { first: passkey.salt } },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  const bytes = credential && output(credential)?.results?.first;
  if (!bytes) throw new Error('Este autenticador no ofrece el desbloqueo local. Use su frase.');
  return bytes;
}

export async function createPasskey(id: string, name: string) {
  const salt = random();
  const account = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: random(),
      rp: { name: 'Consulta rápida' },
      user: { id: account, name: id, displayName: name },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
      attestation: 'none',
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('No se activó el desbloqueo del dispositivo.');
  const result = output(credential);
  if (!result?.enabled && !result?.results)
    throw new Error('Este autenticador no admite PRF. Puede usar su frase.');
  const passkey = { id: credential.rawId, salt };
  return { passkey, bytes: result.results?.first ?? (await readPasskey(passkey)) };
}
