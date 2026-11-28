import { clinicName } from '@/features/appointments/catalog';
import type { Metadata } from 'next';
import { AppointmentsProvider } from '@/features/appointments/store';
import { Shell } from '@/components/shell';
import './globals.css';

export const metadata: Metadata = {
  title: { default: `Inicio | ${clinicName}`, template: `%s | ${clinicName}` },
  description: `${clinicName}. Agenda tu atención en línea.`,
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>
        <AppointmentsProvider>
          <Shell>{children}</Shell>
        </AppointmentsProvider>
      </body>
    </html>
  );
}
