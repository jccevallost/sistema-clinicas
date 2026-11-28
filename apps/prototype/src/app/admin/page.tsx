import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth';
import { Reception } from '@/features/appointments/screens';
export const metadata = { title: 'Panel de recepción' };
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await getSession(true))) redirect('/admin/ingresar');
  return <Reception />;
}
