// ESLint compartido (flat config). Cada paquete lo reexporta en su eslint.config.mjs.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/generated/**', '**/coverage/**', '**/.next/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      'max-len': [
        'warn',
        { code: 120, ignoreUrls: true, ignoreStrings: true, ignoreTemplateLiterals: true },
      ],
      'max-lines-per-function': ['warn', 60],
      complexity: ['warn', 10],
      'max-depth': ['warn', 3],
      'max-params': ['warn', 4],
      'no-nested-ternary': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Regla de arquitectura: ningún módulo importa la infraestructura de otro (ARQUITECTURA §2.3).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../../*/infrastructure/**', '../../../*/infrastructure/**'],
              message: 'Use la interfaz pública del módulo, no su infraestructura.',
            },
          ],
        },
      ],
    },
  },
);
