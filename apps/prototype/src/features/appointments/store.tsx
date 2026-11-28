'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import type { Appointment, Event, Reservation, StaffRequest, User } from './catalog';
export * from './catalog';
export type Result = { ok: true; id: string } | { ok: false; message: string };
type Data = { appointments: Appointment[]; events: Event[]; tasks: StaffRequest[] };
type ContextValue = Data & {
  patient: User | null;
  staff: User | null;
  reserved: Reservation[];
  ready: boolean;
  error: string;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string, admin: boolean) => Promise<string | null>;
  signOut: (admin: boolean) => Promise<void>;
  request: (
    input: Pick<Appointment, 'service' | 'doctor' | 'date' | 'time'> & {
      replaceId?: string;
      version?: number;
      reason?: string;
    },
  ) => Promise<Result>;
  update: (
    appointment: Appointment,
    status: 'confirmed' | 'cancelled',
    reason?: string,
  ) => Promise<Result>;
  move: (appointment: Appointment, date: string, time: string, reason: string) => Promise<Result>;
};
const Context = createContext<ContextValue | null>(null);
async function json(url: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new Error(
      'No pudimos conectar con la clínica. Revisa tu conexión. Si estabas reservando, consulta Mis citas antes de repetir el envío.',
    );
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(
      'El servicio no respondió correctamente. Revisa tus citas antes de repetir una solicitud.',
    );
  }
  if (!response.ok)
    throw Object.assign(new Error(result.message ?? 'No pudimos completar la operación.'), {
      status: response.status,
    });
  return result;
}
export function AppointmentsProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const admin = pathname.startsWith('/admin');
  const [patient, setPatient] = useState<User | null>(null),
    [staff, setStaff] = useState<User | null>(null);
  const [data, setData] = useState<Data & { scope: boolean }>({
    appointments: [],
    events: [],
    tasks: [],
    scope: admin,
  });
  const [reserved, setReserved] = useState<Reservation[]>([]);
  const [ready, setReady] = useState(false),
    [readyFor, setReadyFor] = useState(''),
    [error, setError] = useState('');
  const keys = useRef(new Map<string, string>());
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const [{ user: patientUser }, { user: staffUser }] = await Promise.all([
        json('/api/session'),
        json('/api/admin/session'),
      ]);
      if (seq !== sequence.current) return;
      setPatient(patientUser);
      setStaff(staffUser);
      const actor = admin ? staffUser : patientUser;
      const next: Data =
        actor && (pathname === '/mis-citas' || pathname === '/agendar' || pathname === '/admin')
          ? await json(admin ? '/api/admin/appointments' : '/api/appointments')
          : { appointments: [], events: [], tasks: [] };
      const availability = pathname === '/agendar' ? await json('/api/availability') : null;
      if (seq !== sequence.current) return;
      setData({ ...next, scope: admin });
      if (availability) setReserved(availability.reservations);
      setError('');
    } catch (error) {
      if (seq === sequence.current) setError((error as Error).message);
    } finally {
      if (seq === sequence.current) {
        setReady(true);
        setReadyFor(pathname);
      }
    }
  }, [admin, pathname]);
  useEffect(() => {
    setReady(false);
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const focused = () => {
      void refresh();
    };
    window.addEventListener('focus', focused);
    return () => window.removeEventListener('focus', focused);
  }, [refresh]);
  async function mutate(input: Record<string, unknown>): Promise<Result> {
    const fingerprint = JSON.stringify({ admin, input });
    if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
    try {
      const result = await json(admin ? '/api/admin/appointments' : '/api/appointments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': keys.current.get(fingerprint)!,
        },
        body: JSON.stringify(input),
      });
      keys.current.delete(fingerprint);
      await refresh();
      return { ok: true, id: result.id };
    } catch (error) {
      if ((error as { status?: number }).status === 401) await refresh();
      return { ok: false, message: (error as Error).message };
    }
  }
  async function signIn(email: string, password: string, isAdmin: boolean) {
    try {
      const { user } = await json(isAdmin ? '/api/admin/session' : '/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (isAdmin) setStaff(user);
      else setPatient(user);
      await refresh();
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  }
  async function signOut(isAdmin: boolean) {
    await json(isAdmin ? '/api/admin/session' : '/api/session', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (isAdmin) setStaff(null);
    else setPatient(null);
    setData({ appointments: [], events: [], tasks: [], scope: admin });
  }
  const scoped = data.scope === admin ? data : { appointments: [], events: [], tasks: [] };
  return (
    <Context.Provider
      value={{
        ...scoped,
        patient,
        staff,
        reserved,
        ready: ready && readyFor === pathname,
        error,
        refresh,
        signIn,
        signOut,
        request: (input) =>
          mutate({
            action: input.replaceId ? 'reschedule' : 'create',
            ...input,
            id: input.replaceId,
          }),
        update: (appointment, status, reason) =>
          mutate({
            action: status === 'confirmed' ? 'confirm' : 'cancel',
            id: appointment.id,
            version: appointment.version,
            reason,
          }),
        move: (appointment, date, time, reason) =>
          mutate({
            action: 'reschedule',
            id: appointment.id,
            version: appointment.version,
            doctor: appointment.doctor,
            service: appointment.service,
            date,
            time,
            reason,
          }),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAppointments() {
  const value = useContext(Context);
  if (!value) throw new Error('Falta el proveedor de citas');
  return value;
}
