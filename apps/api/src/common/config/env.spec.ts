import { validateEnv } from './env';

describe('validateEnv', () => {
  it('rechaza una configuración sin secretos con un mensaje que indica cómo resolverlo', () => {
    expect(() => validateEnv({})).toThrow(/pnpm run configure/);
  });
});
