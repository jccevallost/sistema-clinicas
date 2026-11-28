export const LOCALE = 'es-EC' as const;
export const TIME_ZONE = 'America/Guayaquil' as const;
export const CURRENCY = 'USD' as const;

/**
 * Marca del proveedor del sistema. Regla de diseño (prompt §14, D-041): aparece SOLO en la pantalla
 * de inicio de sesión y en "Acerca de". El resto de la interfaz usa la marca de cada clínica.
 */
export const VENDOR = {
  name: 'New Era Software Ecuador',
  product: 'Plataforma de gestión odontológica',
  url: 'https://www.newerasoftec.com',
  city: 'Quito, Ecuador',
} as const;

/** Contrato de error estable de la API. */
export type ApiError = {
  code: string;
  message: string;
  fields?: Record<string, string>;
  requestId: string;
};
