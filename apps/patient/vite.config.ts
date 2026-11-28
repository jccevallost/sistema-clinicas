import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La API corre en 127.0.0.1:3100; el proxy evita CORS y permite la cookie httpOnly del refresh (SameSite=Strict).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:3100' } },
});
