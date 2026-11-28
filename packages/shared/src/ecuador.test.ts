import { describe, expect, it } from 'vitest';
import {
  CreatePatientDto,
  LoginDto,
  normalizeEcuadorPhone,
  toWhatsappE164,
  validateCedula,
  validateRuc,
} from './index.js';

// Cédulas de prueba con verificador calculado a mano (módulo 10, coeficientes 2,1,2,…).
// 171234567? : 1·2=2,7·1=7,1·2=2,2·1=2,3·2=6,4·1=4,5·2=10→1,6·1=6,7·2=14→5 ⇒ 35 ⇒ verificador 5
const CEDULA_OK = '1712345675';

describe('cédula', () => {
  it('acepta una cédula válida', () => expect(validateCedula(CEDULA_OK)).toEqual({ valid: true }));
  it('acepta guiones y la provincia 30 (exterior)', () => {
    expect(validateCedula('171234567-5').valid).toBe(true);
    // 300000000? : 3·2=6 ⇒ 6 ⇒ verificador 4
    expect(validateCedula('3000000004').valid).toBe(true);
  });
  it('rechaza longitud, provincia, tercer dígito y verificador incorrectos', () => {
    expect(validateCedula('171234567')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/10 dígitos/),
    });
    expect(validateCedula('2512345675')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/provincia/),
    });
    expect(validateCedula('1762345675')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/tercer/),
    });
    expect(validateCedula('1712345670')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/verificador/),
    });
    expect(validateCedula('0012345675').valid).toBe(false);
  });
});

describe('RUC', () => {
  it('persona natural = cédula + establecimiento', () => {
    expect(validateRuc(CEDULA_OK + '001')).toEqual({
      valid: true,
      type: 'NATURAL',
      checksumVerified: true,
    });
    expect(validateRuc(CEDULA_OK + '000')).toMatchObject({ valid: false });
    expect(validateRuc('1712345670001')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/persona natural/),
    });
  });
  it('sociedad privada (tercer dígito 9, módulo 11)', () => {
    // 179000000? : 1·4+7·3+9·2+0+…=43 ⇒ 43 mod 11 = 10 ⇒ 11−10 = 1
    expect(validateRuc('1790000001001')).toEqual({
      valid: true,
      type: 'PRIVATE',
      checksumVerified: true,
    });
    expect(validateRuc('1790000002001')).toMatchObject({ valid: false });
    expect(validateRuc('1790000002001', { strictSocietyChecksum: false })).toEqual({
      valid: true,
      type: 'PRIVATE',
      checksumVerified: false,
    });
    expect(validateRuc('1790000001000')).toMatchObject({ valid: false });
  });
  it('sociedad pública (tercer dígito 6, módulo 11 sobre 8 dígitos)', () => {
    // 1760000? : 1·3+7·2+6·7=59 ⇒ 59 mod 11 = 4 ⇒ 11−4 = 7 → "17600000" + "7" + "0001"
    expect(validateRuc('1760000070001')).toEqual({
      valid: true,
      type: 'PUBLIC',
      checksumVerified: true,
    });
    expect(validateRuc('1760000080001')).toMatchObject({ valid: false });
    expect(validateRuc('1760000070000')).toMatchObject({ valid: false });
  });
  it('rechaza formato, provincia y tercer dígito 7/8', () => {
    expect(validateRuc('123')).toMatchObject({ valid: false });
    expect(validateRuc('9990000001001')).toMatchObject({ valid: false });
    expect(validateRuc('1780000001001')).toMatchObject({
      valid: false,
      reason: expect.stringMatching(/Tercer/),
    });
  });
});

describe('teléfono', () => {
  it('normaliza móviles a +5939…', () => {
    for (const raw of [
      '0991234567',
      '099 123 4567',
      '+593 99 123 4567',
      '593991234567',
      '00593991234567',
    ])
      expect(normalizeEcuadorPhone(raw)).toEqual({ e164: '+593991234567', type: 'MOBILE' });
  });
  it('normaliza fijos con código de área', () => {
    expect(normalizeEcuadorPhone('(02) 222-3333')).toEqual({
      e164: '+59322223333',
      type: 'LANDLINE',
    });
  });
  it('rechaza números inválidos y solo da WhatsApp a móviles', () => {
    for (const raw of ['12345', '0812345678', '09912345', 'abc', '+5939912345678', '0991234a67'])
      expect(normalizeEcuadorPhone(raw)).toBeNull();
    expect(toWhatsappE164('022223333')).toBeNull();
    expect(toWhatsappE164('0991234567')).toBe('+593991234567');
  });
});

describe('DTOs', () => {
  it('paciente: valida la cédula y normaliza el teléfono', () => {
    const ok = CreatePatientDto.parse({
      idType: 'CEDULA',
      idNumber: CEDULA_OK,
      firstName: 'Ana',
      lastName: 'Paz',
      phone: '0991234567',
    });
    expect(ok.phone).toBe('+593991234567');
    expect(ok.whatsappOptIn).toBe(false);
    expect(
      CreatePatientDto.safeParse({
        idType: 'CEDULA',
        idNumber: '1712345670',
        firstName: 'A',
        lastName: 'B',
      }).success,
    ).toBe(false);
    expect(
      CreatePatientDto.safeParse({ idType: 'RUC', idNumber: '123', firstName: 'A', lastName: 'B' })
        .success,
    ).toBe(false);
    expect(
      CreatePatientDto.safeParse({
        idType: 'PASAPORTE',
        idNumber: 'AB12345',
        firstName: 'A',
        lastName: 'B',
        phone: '123',
      }).success,
    ).toBe(false);
    expect(
      CreatePatientDto.safeParse({
        idType: 'PASAPORTE',
        idNumber: 'AB12345',
        firstName: 'A',
        lastName: 'B',
      }).success,
    ).toBe(true);
  });
  it('login normaliza el correo', () => {
    expect(LoginDto.parse({ email: 'Dra@Clinica.EC', password: 'x' }).email).toBe('dra@clinica.ec');
  });
});
