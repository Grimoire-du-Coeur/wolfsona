import { describe, expect, it } from 'vitest';
import { isLocalHost, parseArgs, PRODUCTION_WARNING, USAGE } from './args.js';

const base = ['--url', 'http://localhost:3000', '--code', 'abc23', '--count', '6'];

function failure(argv: string[]) {
  const result = parseArgs(argv);
  if (result.ok) throw new Error('échec attendu');
  return result;
}

describe('parseArgs', () => {
  it('applique les défauts au cas minimal', () => {
    const result = parseArgs(base);
    expect(result).toEqual({
      ok: true,
      options: {
        url: 'http://localhost:3000',
        code: 'ABC23',
        count: 6,
        origin: 'http://localhost:5173',
        seed: 1,
        lang: 'fr',
        delayMs: 1500,
        chat: true,
        remoteAllowed: false,
      },
    });
  });

  it('lit toutes les options', () => {
    const result = parseArgs([
      ...base,
      '--origin',
      'https://jeu.example.org/',
      '--seed',
      '-42',
      '--lang',
      'en',
      '--delay',
      '0',
      '--no-chat',
      '--serveur-distant-autorise',
    ]);
    expect(result).toMatchObject({
      ok: true,
      options: {
        origin: 'https://jeu.example.org',
        seed: -42,
        lang: 'en',
        delayMs: 0,
        chat: false,
        remoteAllowed: true,
      },
    });
  });

  it('accepte la forme --option=valeur', () => {
    const result = parseArgs([
      '--url=ws://127.0.0.1:3000',
      '--code=k7m2p',
      '--count=11',
      '--seed=5',
      '--lang=en',
      '--delay=200',
    ]);
    expect(result).toMatchObject({
      ok: true,
      options: { url: 'ws://127.0.0.1:3000', code: 'K7M2P', count: 11, seed: 5, delayMs: 200 },
    });
  });

  it('affiche l’aide avec --help et -h', () => {
    for (const flag of ['--help', '-h']) {
      expect(parseArgs([flag])).toEqual({ ok: false, help: true, message: USAGE });
    }
    expect(USAGE).toContain(PRODUCTION_WARNING);
    expect(USAGE).toContain('Ne lancez jamais les bots contre le serveur de production');
  });

  it('refuse une option inconnue ou un argument nu', () => {
    expect(failure([...base, '--foo']).message).toContain('--foo');
    expect(failure([...base, 'truc']).message).toContain('truc');
  });

  it('refuse une valeur manquante', () => {
    expect(failure(['--url']).message).toContain('--url');
    expect(failure(['--url', '--code', 'ABC23']).message).toContain('--url');
    expect(failure(['--url=']).message).toContain('--url');
  });

  it('refuse une valeur sur un booléen', () => {
    expect(failure([...base, '--no-chat=oui']).message).toContain('--no-chat');
  });

  it('exige --url, --code et --count', () => {
    expect(failure(['--code', 'ABC23', '--count', '6']).message).toContain('--url');
    expect(failure(['--url', 'http://localhost', '--count', '6']).message).toContain('--code');
    expect(failure(['--url', 'http://localhost', '--code', 'ABC23']).message).toContain('--count');
  });

  it('refuse une URL invalide ou d’un autre protocole', () => {
    expect(failure(['--url', 'pas une url', '--code', 'ABC23', '--count', '6']).message).toContain(
      '--url',
    );
    expect(
      failure(['--url', 'ftp://localhost', '--code', 'ABC23', '--count', '6']).message,
    ).toContain('--url');
  });

  it('refuse un code invalide', () => {
    for (const code of ['AB', 'ABCDEF', 'ABC1O', 'AB-23']) {
      expect(
        failure(['--url', 'http://localhost', '--code', code, '--count', '6']).message,
      ).toContain('--code');
    }
  });

  it('refuse un nombre de bots hors bornes ou non entier', () => {
    for (const count of ['0', '12', '-1', 'abc', '2.5']) {
      expect(
        failure(['--url', 'http://localhost', '--code', 'ABC23', '--count', count]).message,
      ).toContain('--count');
    }
    expect(
      failure(['--url', 'http://localhost', '--code', 'ABC23', '--count', '99999999999999999999'])
        .message,
    ).toContain('--count');
  });

  it('refuse origin, seed, lang et delay invalides', () => {
    expect(failure([...base, '--origin', 'nimporte']).message).toContain('--origin');
    expect(failure([...base, '--origin', 'ws://localhost']).message).toContain('--origin');
    expect(failure([...base, '--seed', '1.5']).message).toContain('--seed');
    expect(failure([...base, '--lang', 'de']).message).toContain('--lang');
    expect(failure([...base, '--delay', '-1']).message).toContain('--delay');
    expect(failure([...base, '--delay', 'x']).message).toContain('--delay');
  });

  it('refuse un hôte distant puis l’accepte avec l’option', () => {
    const remote = ['--url', 'https://example.com', '--code', 'ABC23', '--count', '6'];
    const refused = failure(remote);
    expect(refused.message).toContain(PRODUCTION_WARNING);
    expect(refused.message).toContain('--serveur-distant-autorise');
    expect(parseArgs([...remote, '--serveur-distant-autorise'])).toMatchObject({
      ok: true,
      options: { remoteAllowed: true },
    });
  });
});

describe('isLocalHost', () => {
  it('reconnaît les hôtes locaux', () => {
    for (const url of [
      'http://localhost',
      'http://localhost:3000',
      'ws://localhost:3000/rooms/ABC23/ws',
      'http://127.0.0.1:8787',
      'ws://[::1]:3000',
      'https://LOCALHOST',
    ]) {
      expect(isLocalHost(url)).toBe(true);
    }
  });

  it('refuse les autres hôtes et les URL invalides', () => {
    expect(isLocalHost('https://example.com')).toBe(false);
    expect(isLocalHost('wss://example.com:3000')).toBe(false);
    expect(isLocalHost('http://localhost.example.com')).toBe(false);
    expect(isLocalHost('n’importe quoi')).toBe(false);
  });
});
