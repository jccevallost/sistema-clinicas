import {
  base32Decode,
  base32Encode,
  decryptField,
  encryptField,
  totpAt,
  verifyTotp,
} from './tokens';

describe('TOTP (RFC 6238)', () => {
  // Vector de prueba del RFC 6238 (SHA1): secreto ASCII "12345678901234567890".
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  it('coincide con los vectores del RFC', () => {
    expect(totpAt(secret, 59_000)).toBe('287082');
    expect(totpAt(secret, 1_111_111_109_000)).toBe('081804');
    expect(totpAt(secret, 1_234_567_890_000)).toBe('005924');
  });
  it('acepta ±1 ventana y rechaza el resto', () => {
    const t = 1_234_567_890_000;
    expect(verifyTotp(secret, totpAt(secret, t - 30_000), t)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, t + 90_000), t)).toBe(false);
    expect(verifyTotp(secret, 'abc123', t)).toBe(false);
  });
  it('base32 ida y vuelta', () => {
    expect(base32Decode(base32Encode(Buffer.from('hola mundo'))).toString()).toBe('hola mundo');
    expect(() => base32Decode('1!')).toThrow();
  });
});

describe('cifrado de campos', () => {
  const key = 'a'.repeat(64);
  it('cifra con AES-256-GCM y detecta alteraciones', () => {
    const enc = encryptField('secreto', key);
    expect(enc).not.toContain('secreto');
    expect(decryptField(enc, key)).toBe('secreto');
    const parts = enc.split('.');
    parts[3] = Buffer.from('otro').toString('base64url');
    expect(() => decryptField(parts.join('.'), key)).toThrow();
    expect(() => decryptField('x.y', key)).toThrow(/Formato/);
  });
});
