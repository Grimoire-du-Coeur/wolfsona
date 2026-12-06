import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_CONFIG,
  EXAMPLE_SESSION_SECRET,
  isOriginAllowed,
  readServerConfig,
} from './config.js';

const SECRET = 'a'.repeat(40);
const prod = { NODE_ENV: 'production', SESSION_SECRET: SECRET, CORS_ORIGINS: 'https://a.example' };

function failure(env: Record<string, string | undefined>) {
  const result = readServerConfig(env);
  if (result.ok) throw new Error('succès inattendu');
  return result;
}

describe('readServerConfig', () => {
  it('donne des valeurs de développement par défaut', () => {
    const result = readServerConfig({});
    expect(result.ok && result.config.port).toBe(3000);
    expect(result.ok && result.config.nodeEnv).toBe('development');
    expect(result.ok && result.config.room).toEqual(DEFAULT_ROOM_CONFIG);
    expect(result.ok && result.config.allowWildcardOrigin).toBe(true);
  });

  it('lit le port, les origines et les durées', () => {
    const result = readServerConfig({
      PORT: '8080',
      CORS_ORIGINS: ' https://a.example , http://localhost:5173 ,',
      NIGHT_STEP_SECONDS: '10',
      DAY_SECONDS: '20',
      DEATH_ACTION_SECONDS: '5',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.port).toBe(8080);
    expect(result.config.corsOrigins).toEqual(['https://a.example', 'http://localhost:5173']);
    expect(result.config.room).toMatchObject({
      nightStepMs: 10000,
      dayMs: 20000,
      deathActionMs: 5000,
    });
  });

  it('refuse les valeurs invalides avec un code et le nom de la variable', () => {
    expect(failure({ NODE_ENV: 'prod' })).toEqual({
      ok: false,
      code: 'BAD_NODE_ENV',
      variable: 'NODE_ENV',
    });
    expect(failure({ PORT: 'abc' }).code).toBe('BAD_PORT');
    expect(failure({ PORT: '70000' }).code).toBe('BAD_PORT');
    expect(failure({ CORS_ORIGINS: 'pas une origine' }).code).toBe('BAD_CORS_ORIGINS');
    expect(failure({ CORS_ORIGINS: ' , ' }).code).toBe('BAD_CORS_ORIGINS');
    expect(failure({ DAY_SECONDS: '0' })).toEqual({
      ok: false,
      code: 'BAD_DURATION',
      variable: 'DAY_SECONDS',
    });
    expect(failure({ NIGHT_STEP_SECONDS: 'x' }).code).toBe('BAD_DURATION');
  });

  it('traite une variable vide comme absente', () => {
    expect(readServerConfig({ PORT: '  ', SESSION_SECRET: '' }).ok).toBe(true);
  });

  it('accepte une configuration de production correcte', () => {
    const result = readServerConfig(prod);
    expect(result.ok && result.config.allowWildcardOrigin).toBe(false);
    expect(result.ok && result.config.sessionSecret).toBe(SECRET);
  });

  it('refuse en production un secret absent, court ou égal à l’exemple', () => {
    expect(failure({ ...prod, SESSION_SECRET: undefined }).code).toBe('SESSION_SECRET_MISSING');
    expect(failure({ ...prod, SESSION_SECRET: 'court' }).code).toBe('SESSION_SECRET_TOO_SHORT');
    expect(failure({ ...prod, SESSION_SECRET: EXAMPLE_SESSION_SECRET }).code).toBe(
      'SESSION_SECRET_IS_EXAMPLE',
    );
  });

  it('exige les origines et refuse le joker en production', () => {
    expect(failure({ ...prod, CORS_ORIGINS: undefined }).code).toBe('BAD_CORS_ORIGINS');
    expect(failure({ ...prod, CORS_ORIGINS: '*' }).code).toBe('BAD_CORS_ORIGINS');
    expect(readServerConfig({ CORS_ORIGINS: '*' }).ok).toBe(true);
  });

  it('ne met jamais le secret dans l’échec', () => {
    expect(JSON.stringify(failure({ ...prod, SESSION_SECRET: 'court' }))).not.toContain('court"');
  });
});

describe('TRUST_PROXY', () => {
  it('est faux par défaut, vrai seulement pour « true »', () => {
    const trust = (env: Record<string, string>) => {
      const result = readServerConfig(env);
      return result.ok && result.config.trustProxy;
    };
    expect(trust({})).toBe(false);
    expect(trust({ TRUST_PROXY: 'true' })).toBe(true);
    expect(trust({ TRUST_PROXY: ' true ' })).toBe(true);
    expect(trust({ TRUST_PROXY: '1' })).toBe(false);
    expect(trust({ TRUST_PROXY: 'false' })).toBe(false);
  });
});

describe('isOriginAllowed', () => {
  const allowed = ['https://a.example'];
  it('compare l’origine exactement', () => {
    expect(isOriginAllowed('https://a.example', allowed)).toBe(true);
    expect(isOriginAllowed('https://a.example:444', allowed)).toBe(false);
    expect(isOriginAllowed('https://evil.example', allowed)).toBe(false);
    expect(isOriginAllowed(undefined, allowed)).toBe(false);
  });
  it('n’honore le joker que si l’appelant l’autorise', () => {
    expect(isOriginAllowed('https://x.example', ['*'])).toBe(false);
    expect(isOriginAllowed('https://x.example', ['*'], { allowWildcard: true })).toBe(true);
  });
});
