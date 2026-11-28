import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La API corre en 127.0.0.1:3100 (la prueba visual usa otra, vía API_PROXY_TARGET). El proxy evita CORS
// y permite la cookie httpOnly del refresh (SameSite=Strict).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3100' } },
});
