// Test du client Bot contre un vrai serveur Node (port 0), durées de phase courtes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_CONFIG, createHmacSigner, type ServerConfig } from '../core/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';
import { createServer, type NodeServer } from '../node/server.js';
import { Bot, type BotOptions } from './bot.js';
import { createRoom } from './http.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';

const config: ServerConfig = {
  port: 0,
  corsOrigins: [ORIGIN],
  allowWildcardOrigin: false,
  sessionSecret: SECRET,
  nodeEnv: 'test',
  room: DEFAULT_ROOM_CONFIG,
  trustProxy: false,
};

describe('Bot', () => {
  let server: NodeServer;
  let url: string;
  const bots: Bot[] = [];

  beforeEach(async () => {
    server = createServer({
      config,
      signer: createHmacSigner(SECRET),
      rng: seededRng(11),
      heartbeatMs: 1000,
      roomConfig: { ...DEFAULT_ROOM_CONFIG, nightStepMs: 400, dayMs: 400, deathActionMs: 300 },
      log: () => undefined,
    });
    const { port } = await server.listen(0);
    url = `http://127.0.0.1:${String(port)}`;
  });

  afterEach(async () => {
    await Promise.all(bots.splice(0).map((b) => b.disconnect()));
    await server.close();
  });

  function make(code: string, index: number, extra: Partial<BotOptions> = {}): Bot {
    const bot = new Bot({
      url,
      code,
      name: `Bot ${String(index + 1)}`,
      origin: ORIGIN,
      seed: 5,
      index,
      lang: 'fr',
      chat: true,
      strict: true,
      ...extra,
    });
    bots.push(bot);
    return bot;
  }

  it('rejoint, mémorise jeton et trames, se déconnecte et reprend', async () => {
    const code = await createRoom(url, ORIGIN);
    const [a, b, c] = [make(code, 0), make(code, 1), make(code, 2)] as [Bot, Bot, Bot];
    await a.join();
    await b.join();
    await c.join();
    expect(a.playerId).toMatch(/^p_/);
    expect(typeof a.token).toBe('string');
    expect(a.connected).toBe(true);
    expect(a.frames.length).toBeGreaterThan(0);
    expect(a.messages[0]?.type).toBe('welcome');

    a.sendChat('public', 'Bonjour');
    await b.waitFor((bot) => bot.messages.some((m) => m.type === 'chat'), 2000);

    const id = a.playerId;
    const before = a.frames.length;
    await a.disconnect();
    expect(a.connected).toBe(false);
    await a.resume();
    expect(a.playerId).toBe(id);
    expect(a.frames.length).toBeGreaterThan(before);
    expect(a.errors).toEqual([]);
    await b.leave();
    expect(b.connected).toBe(false);
  });

  it('non strict : NAME_TAKEN donne un pseudo suffixé', async () => {
    const code = await createRoom(url, ORIGIN);
    await make(code, 0).join();
    const twin = make(code, 5, { name: 'Bot 1', strict: false });
    await twin.join();
    expect(twin.name).toBe('Bot 1-2');
    expect(twin.playerId).not.toBeNull();
  });

  it('strict : NAME_TAKEN rejette et reste dans errors', async () => {
    const code = await createRoom(url, ORIGIN);
    await make(code, 0).join();
    const twin = make(code, 5, { name: 'Bot 1' });
    await expect(twin.join()).rejects.toMatchObject({ code: 'NAME_TAKEN' });
    expect(twin.errors[0]).toMatchObject({ type: 'error', code: 'NAME_TAKEN' });
  });

  it('strict : setRoles par un non-hôte enregistre NOT_HOST', async () => {
    const code = await createRoom(url, ORIGIN);
    const host = make(code, 0);
    const guest = make(code, 1);
    await host.join();
    await guest.join();
    guest.setRoles(null);
    await guest.waitFor((bot) => bot.errors.length > 0, 2000);
    expect(guest.errors[0]).toMatchObject({ type: 'error', code: 'NOT_HOST' });
  });

  it('non strict : salon inconnu, arrêt propre', async () => {
    const bot = make('ZZZZZ', 0, { strict: false });
    await expect(bot.join()).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
    expect(await bot.stopped).toBe('ROOM_NOT_FOUND');
    expect(bot.stopCode).toBe('ROOM_NOT_FOUND');
    expect(bot.connected).toBe(false);
  });

  it('resume sans jeton est refusé', async () => {
    const bot = make('ZZZZZ', 0);
    await expect(bot.resume()).rejects.toMatchObject({ code: 'NO_TOKEN' });
  });

  it('waitFor expire avec un message clair', async () => {
    const code = await createRoom(url, ORIGIN);
    const bot = make(code, 0);
    await bot.join();
    await expect(bot.waitFor((b) => b.ended, 80)).rejects.toThrow(/80 ms/);
    await bot.waitFor((b) => b.connected, 80);
  });

  it('joue une partie à 6 jusqu à la fin (réflexion, saut de tour)', async () => {
    const code = await createRoom(url, ORIGIN);
    const logs: string[] = [];
    const skipped: string[] = [];
    const six = Array.from({ length: 6 }, (_, i) =>
      make(code, i, {
        thinkMs: i === 1 ? 20 : 0,
        log: (line) => logs.push(line),
        ...(i === 2
          ? {
              skipTurn: (key: string) => {
                skipped.push(key);
                return skipped.length === 1;
              },
            }
          : {}),
      }),
    );
    for (const bot of six) await bot.join();
    six[0]?.start();
    await Promise.all(six.map((b) => b.waitFor((x) => x.ended, 8000)));
    for (const bot of six) {
      expect(bot.view?.phase).toBe('ended');
      const sent = bot.frames.length;
      expect(sent).toBeGreaterThan(0);
    }
    expect(skipped.length).toBeGreaterThan(0);
    expect(logs.some((l) => l.includes('agit'))).toBe(true);
  });
});
