import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC para los decoradores de Nest (metadata incluida). Pruebas unitarias en src, de integración en test (PostgreSQL real).
export default defineConfig({
  plugins: [
    swc.vite({
      swcrc: false,
      module: { type: 'es6' },
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        target: 'es2023',
      },
    }),
  ],
  test: {
    globals: true,
    include: ['src/**/*.spec.ts', 'test/**/*.int-spec.ts'],
    setupFiles: ['test/load-env.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', 'src/main.ts', 'src/seed.ts', 'src/openapi.ts'],
    },
  },
});
