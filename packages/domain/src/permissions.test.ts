import { describe, expect, it } from 'vitest';
import {
  canApplyDiscount,
  canTransitionAppointment,
  effectiveGrant,
  hasPermission,
  isDomainEvent,
  isPermission,
  PERMISSIONS,
  queueKey,
  routeEvent,
} from './index.js';

describe('matriz de permisos (§6)', () => {
  it('el Dueño tiene todo', () => {
    expect(PERMISSIONS.every((p) => hasPermission('OWNER', p))).toBe(true);
  });
  it('recepción ve datos demográficos pero no clínicos', () => {
    expect(hasPermission('RECEPTION', 'patient:read_demographics')).toBe(true);
    expect(hasPermission('RECEPTION', 'patient:read_clinical')).toBe(false);
  });
  it('el especialista solo ve pacientes asignados', () => {
    expect(effectiveGrant('SPECIALIST', 'patient:read_clinical')).toEqual({ scope: 'ASSIGNED' });
  });
  it('contabilidad ve finanzas pero no la ficha', () => {
    expect(hasPermission('ACCOUNTANT', 'reports:financial')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'clinical:write')).toBe(false);
  });
  it('laboratorio externo y paciente no tienen permisos del panel', () => {
    expect(
      PERMISSIONS.some((p) => hasPermission('LAB_EXTERNAL', p) || hasPermission('PATIENT', p)),
    ).toBe(false);
  });
  it('la clínica puede otorgar y revocar permisos', () => {
    expect(
      hasPermission('RECEPTION', 'reports:financial', {
        grant: { 'reports:financial': { scope: 'ALL' } },
      }),
    ).toBe(true);
    expect(hasPermission('OWNER', 'audit:read', { revoke: ['audit:read'] })).toBe(false);
  });
  it('límite de descuento por rol', () => {
    expect(canApplyDiscount('DENTIST', 10)).toBe(true);
    expect(canApplyDiscount('DENTIST', 15)).toBe(false);
    expect(canApplyDiscount('OWNER', 60)).toBe(true);
    expect(canApplyDiscount('RECEPTION', 5)).toBe(false);
    expect(canApplyDiscount('RECEPTION', 0)).toBe(true);
  });
  it('valida códigos', () => {
    expect(isPermission('audit:read')).toBe(true);
    expect(isPermission('audit:delete')).toBe(false);
  });
});

describe('estados, eventos y colas', () => {
  it('transiciones de la cita', () => {
    expect(canTransitionAppointment('SCHEDULED', 'CONFIRMED')).toBe(true);
    expect(canTransitionAppointment('COMPLETED', 'CANCELLED')).toBe(false);
  });
  it('catálogo de eventos y enrutamiento a colas', () => {
    expect(isDomainEvent('procedure.performed')).toBe(true);
    expect(isDomainEvent('foo.bar')).toBe(false);
    expect(routeEvent('procedure.performed')).toEqual(['protocols.schedule', 'tasks.rules']);
    expect(routeEvent('patient.created')).toEqual(['domain.events']);
    expect(queueKey('messaging.send')).toBe('messaging-send');
  });
});
