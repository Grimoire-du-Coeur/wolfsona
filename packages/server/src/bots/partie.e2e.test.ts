// Test de bout en bout : 7 bots jouent une partie complète contre un vrai serveur Node (port 0),
// dont une déconnexion et une reprise en plein vote du jour 1. Rien n'est lu dans l'état interne
// du salon : tout passe par ce que les bots reçoivent.
import { afterEach, describe, expect, it } from 'vitest';
import { ROLES, ROLE_IDS, type PlayerView, type RoleId } from '@wolfsona/shared';
import { DEFAULT_ROOM_CONFIG, createHmacSigner, type ServerConfig } from '../core/index.js';
import { seededRng } from '../core/testing/seeded-rng.js';
import type { ChatMessage, ServerMessage } from '../protocol/index.js';
import { createServer, type NodeServer } from '../node/server.js';
import { Bot } from './bot.js';
import { createRoom } from './http.js';
import { findLeaks } from './leak-check.js';

const ORIGIN = 'http://localhost:5173';
const SECRET = 'secret-de-test-0123456789-abcdefghij';
const PLAYERS = 7;
const MAX_ROUNDS = 10;
const STEP_MS = 5000;
/** Un trou plus long entre deux états du serveur signalerait une échéance tombée. */
const MAX_STATE_GAP_MS = STEP_MS - 500;

const config: ServerConfig = {
  port: 0,
  corsOrigins: [ORIGIN],
  allowWildcardOrigin: false,
  sessionSecret: SECRET,
  nodeEnv: 'test',
  trustProxy: false,
  room: DEFAULT_ROOM_CONFIG,
};

function chats(bot: Bot): ChatMessage[] {
  return bot.messages.flatMap((m) => (m.type === 'chat' ? [m.message] : []));
}

function states(bot: Bot): Extract<ServerMessage, { type: 'state' }>[] {
  return bot.messages.filter((m): m is Extract<ServerMessage, { type: 'state' }> => {
    return m.type === 'state';
  });
}

describe('partie complète à 7 bots', () => {
  let server: NodeServer | null = null;
  const bots: Bot[] = [];

  afterEach(async () => {
    await Promise.all(bots.splice(0).map((b) => b.disconnect()));
    await server?.close();
    server = null;
  });

  it('joue jusqu à la fin, avec une reprise en plein vote', async () => {
    const logged: string[] = [];
    server = createServer({
      config,
      signer: createHmacSigner(SECRET),
      rng: seededRng(2024),
      heartbeatMs: 1000,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        nightStepMs: STEP_MS,
        dayMs: STEP_MS,
        deathActionMs: STEP_MS,
      },
      log: (message) => logged.push(message),
    });
    const { port } = await server.listen(0);
    const url = `http://127.0.0.1:${String(port)}`;
    const code = await createRoom(url, ORIGIN);
    const startedAt = performance.now();

    // Reprise : le bot désigné (premier non-hôte vivant au premier état de jour) saute sa clé.
    const st: { designated: number | null; key: string | null; resumed: boolean } = {
      designated: null,
      key: null,
      resumed: false,
    };
    let signalAway: (index: number) => void = () => undefined;
    const awayIndex = new Promise<number>((resolve) => {
      signalAway = resolve;
    });
    const skipTurn = (index: number) => (key: string, view: PlayerView) => {
      if (view.phase !== 'day') return false;
      if (st.designated === null) {
        const alive = new Set(view.players.filter((p) => p.alive).map((p) => p.id));
        st.designated = bots.findIndex(
          (bot, i) => i > 0 && bot.playerId !== null && alive.has(bot.playerId),
        );
        st.key = key;
        signalAway(st.designated);
      }
      return st.designated === index && key === st.key && !st.resumed;
    };

    for (let i = 0; i < PLAYERS; i++) {
      bots.push(
        new Bot({
          url,
          code,
          name: `Bot ${String(i + 1)}`,
          origin: ORIGIN,
          seed: 77,
          index: i,
          lang: 'fr',
          thinkMs: 0,
          chat: true,
          strict: true,
          skipTurn: skipTurn(i),
        }),
      );
    }

    // Arrivées séquentielles : chacune attend son welcome.
    for (const bot of bots) await bot.join();

    // Chaque bot parle dans le salon ; les 7 messages doivent être arrivés partout avant start.
    bots.forEach((bot, i) => {
      bot.sendChat('public', `Bonjour du salon ${String(i + 1)}`);
    });
    await Promise.all(
      bots.map((bot) =>
        bot.waitFor((b) => chats(b).filter((m) => m.channel === 'public').length >= PLAYERS, 5000),
      ),
    );
    const host = bots[0];
    if (host === undefined) throw new Error('hôte absent');
    host.start();

    // Attente du moment de la reprise.
    const idx = await awayIndex;
    if (idx < 1) throw new Error('aucun bot désigné pour la reprise');
    const away = bots[idx];
    if (away?.playerId == null) throw new Error('bot désigné sans identifiant');
    const awayId = away.playerId;
    const roleBefore = away.view?.you.role;
    // Le bot désigné se déconnecte dès son premier état de jour.
    await away.disconnect();

    await host.waitFor((b) => {
      const v = b.view;
      if (v?.phase !== 'day' || v.round !== 1 || v.votes === null) return false;
      const votes = v.votes;
      return v.players.every((p) => !p.alive || p.id === awayId || p.id in votes);
    }, 6000);
    expect(host.view?.votes).not.toHaveProperty(awayId);
    // Les autres bots ont vu le bot désigné se déconnecter.
    await host.waitFor(
      (b) =>
        b.messages.some(
          (m) => m.type === 'lobby' && m.players.some((p) => p.id === awayId && !p.connected),
        ),
      3000,
    );
    const publicSeen = new Set(
      chats(host)
        .filter((m) => m.channel === 'public')
        .map((m) => m.id),
    );
    const framesBefore = away.frames.length;

    st.resumed = true;
    await away.resume();
    await away.waitFor((b) => b.frames.length > framesBefore + 2, 3000);

    const after = away.messages.slice(away.messages.length - (away.frames.length - framesBefore));
    const welcome = after.find((m) => m.type === 'welcome');
    expect(welcome).toMatchObject({ type: 'welcome', playerId: awayId });
    const resumedState = after.find((m) => m.type === 'state');
    expect(resumedState?.type).toBe('state');
    if (resumedState?.type === 'state') {
      expect(resumedState.view.you.role).toBe(roleBefore);
      expect(resumedState.view.yourTurn).toBe(true);
      expect(resumedState.view.votes ?? {}).not.toHaveProperty(awayId);
    }
    const history = after.find((m) => m.type === 'chatHistory');
    expect(history?.type).toBe('chatHistory');
    if (history?.type === 'chatHistory') {
      const ids = new Set(history.messages.map((m) => m.id));
      for (const id of publicSeen) expect(ids.has(id)).toBe(true);
      expect(history.messages.length).toBeGreaterThanOrEqual(PLAYERS);
      if (roleBefore !== 'MOON') {
        expect(history.messages.some((m) => m.channel === 'wolves')).toBe(false);
      }
    }
    // Il redevient connecté pour les autres.
    await host.waitFor((b) => {
      const lobbies = b.messages.filter((m) => m.type === 'lobby');
      const last = lobbies[lobbies.length - 1];
      return last?.type === 'lobby' && last.players.some((p) => p.id === awayId && p.connected);
    }, 3000);

    // Fin de partie : les 7 bots voient la phase de fin.
    await Promise.all(bots.map((b) => b.waitFor((x) => x.ended, 12000)));
    const duration = performance.now() - startedAt;

    const winners = bots.map((b) => b.view?.winner ?? null);
    const winner = winners[0];
    expect(winner).not.toBeNull();
    expect(new Set(winners).size).toBe(1);
    expect(['village', 'wolves', 'lovers', 'none']).toContain(winner);
    for (const bot of bots) {
      expect(bot.view?.phase).toBe('ended');
      expect(bot.view?.round).toBeLessThanOrEqual(MAX_ROUNDS);
      expect(bot.errors).toEqual([]);
      // Chaque bot a parlé dans le salon, et les sept messages sont arrivés chez tous.
      const mine = chats(bot).filter((m) => m.from === bot.playerId && m.channel === 'public');
      expect(mine.length).toBeGreaterThanOrEqual(1);
    }
    for (const bot of bots) {
      const seen = chats(bot).filter((m) => m.channel === 'public');
      for (const other of bots) {
        expect(seen.some((m) => m.from === other.playerId)).toBe(true);
      }
    }

    // Les messages « wolves » ne vont qu'aux loups, et chaque loup reçoit ceux des deux loups.
    const roleOf = (b: Bot): RoleId | undefined => b.view?.you.role;
    const wolves = bots.filter((b) => roleOf(b) === 'MOON');
    expect(wolves).toHaveLength(2);
    for (const bot of bots) {
      if (roleOf(bot) !== 'MOON') {
        expect(chats(bot).some((m) => m.channel === 'wolves')).toBe(false);
      }
    }
    for (const w of wolves) {
      for (const author of wolves) {
        expect(chats(w).some((m) => m.channel === 'wolves' && m.from === author.playerId)).toBe(
          true,
        );
      }
    }

    // Aucune fuite d'information cachée dans les trames (avant et après la reprise).
    const leaks = findLeaks(
      bots.map((b) => ({
        playerId: b.playerId ?? '',
        token: b.token ?? '',
        role: roleOf(b) ?? null,
        frames: b.frames,
      })),
      { knowsAllies: (role) => ROLES[role].knowsAllies },
    );
    expect(leaks).toEqual([]);

    // Salon : composition par défaut (roles null), bornes de la configuration ; camps révélés en fin.
    for (const bot of bots) {
      const lobbies = bot.messages.filter((m) => m.type === 'lobby');
      expect(lobbies.length).toBeGreaterThan(0);
      for (const l of lobbies) {
        expect(l.roles).toBeNull();
        expect(l.minPlayers).toBe(6);
        expect(l.maxPlayers).toBe(12);
      }
      expect(bot.view?.players.every((p) => p.camp !== null)).toBe(true);
    }

    // Aucune échéance n'est tombée : aucun trou d'une étape entière entre deux états.
    for (const bot of bots) {
      const nows = states(bot).map((s) => s.now);
      for (let i = 1; i < nows.length; i++) {
        expect((nows[i] ?? 0) - (nows[i - 1] ?? 0)).toBeLessThan(MAX_STATE_GAP_MS);
      }
    }

    expect(logged).toEqual([]);
    process.stdout.write(
      `[e2e] vainqueur=${String(winner)} manches=${String(bots[0]?.view?.round)} durée=${String(Math.round(duration))} ms\n`,
    );
  }, 15_000);

  it("joue une composition choisie par l'hôte (setRoles)", async () => {
    const logged: string[] = [];
    server = createServer({
      config,
      signer: createHmacSigner(SECRET),
      rng: seededRng(2025),
      heartbeatMs: 1000,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        nightStepMs: STEP_MS,
        dayMs: STEP_MS,
        deathActionMs: STEP_MS,
      },
      log: (message) => logged.push(message),
    });
    const { port } = await server.listen(0);
    const url = `http://127.0.0.1:${String(port)}`;
    const code = await createRoom(url, ORIGIN);

    for (let i = 0; i < 8; i++) {
      bots.push(
        new Bot({
          url,
          code,
          name: `Bot ${String(i + 1)}`,
          origin: ORIGIN,
          seed: 1,
          index: i,
          lang: 'fr',
          thinkMs: 0,
          chat: true,
          strict: true,
        }),
      );
    }
    for (const bot of bots) await bot.join();

    const chosen: RoleId[] = [
      'TEMPERANCE',
      'STAR',
      'MOON',
      'FORTUNE',
      'JUDGEMENT',
      'MOON',
      'PRIESTESS',
      'DEATH',
    ];
    const sorted = [...chosen].sort((a, b) => ROLE_IDS.indexOf(a) - ROLE_IDS.indexOf(b));
    const host = bots[0];
    if (host === undefined) throw new Error('hôte absent');
    host.setRoles(chosen);
    await Promise.all(
      bots.map((bot) =>
        bot.waitFor((b) => {
          const lobbies = b.messages.filter((m) => m.type === 'lobby');
          const last = lobbies[lobbies.length - 1];
          return (
            last?.type === 'lobby' &&
            last.roles !== null &&
            JSON.stringify(last.roles) === JSON.stringify(sorted)
          );
        }, 5000),
      ),
    );
    host.start();
    await Promise.all(bots.map((b) => b.waitFor((x) => x.ended, 12000)));

    const winners = bots.map((b) => b.view?.winner ?? null);
    const winner = winners[0];
    expect(new Set(winners).size).toBe(1);
    expect(['village', 'wolves', 'lovers', 'hangedMan', 'devil', 'none']).toContain(winner);
    const dealt = bots.map((b) => b.view?.you.role ?? null);
    expect([...dealt].sort()).toEqual([...chosen].sort());
    for (const bot of bots) expect(bot.errors).toEqual([]);

    const leaks = findLeaks(
      bots.map((b) => ({
        playerId: b.playerId ?? '',
        token: b.token ?? '',
        role: b.view?.you.role ?? null,
        frames: b.frames,
      })),
      { knowsAllies: (role) => ROLES[role].knowsAllies },
    );
    expect(leaks).toEqual([]);
    expect(logged).toEqual([]);
    const lifted = bots.some((b) =>
      states(b).some((s) => s.view.events.some((e) => e.kind === 'sentenceLifted')),
    );
    expect(lifted).toBe(true);
  }, 15_000);
});
