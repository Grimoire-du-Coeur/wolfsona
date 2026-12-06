// Hôte et hibernation : réconciliation qui diffuse, armement du réveil, issues de `restore`,
// reprise de session dans un salon expiré dont le tick n'a pas eu lieu.
import { describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../protocol/index.js';
import { Client, Rig, startedGame, T0, type LoggedMessage } from './testing/harness.js';

const HOUR = 3_600_000;
const SHORT = { nightStepMs: 5000, dayMs: 7000, deathActionMs: 3000 };
const id = (client: Client | undefined): string => client?.playerId ?? '';
const typesOf = (log: readonly LoggedMessage[]): ServerMessage['type'][] =>
  log.map((l) => l.message.type);

describe('reconcile après une hibernation', () => {
  it('la connexion de l’hôte a disparu : le lobby passe au suivant, qui peut lancer la partie', async () => {
    const rig = await Rig.withPlayers(7);
    const [a, b, c, d, e, f, g] = rig.seats;
    expect(rig.state.hostId).toBe(id(a));
    // L'hibernation a perdu le `onClose` de l'hôte : seules les connexions des autres survivent.
    await rig.host.reconcile(
      [b, c, d, e, f, g].map((client) => ({ connId: client.connId, playerId: id(client) })),
    );
    const lobby = b.of('lobby').at(-1);
    expect(lobby?.hostId).toBe(id(b));
    expect(lobby?.players.find((p) => p.id === id(a))?.connected).toBe(false);
    expect(lobby?.players.find((p) => p.id === id(b))?.isHost).toBe(true);
    await b.send({ type: 'start' });
    expect(b.errors).not.toContain('NOT_HOST');
    expect(rig.state.status).toBe('playing');
  });

  it('un réveil sans changement ne sauvegarde ni n’envoie rien', async () => {
    const rig = await Rig.withPlayers(6);
    const open = rig.seats.map((client) => ({ connId: client.connId, playerId: id(client) }));
    await rig.host.reconcile(open);
    const state = rig.state;
    const saves = rig.storage.saves;
    const sent = rig.connections.log.length;
    await rig.host.reconcile(open);
    expect(rig.state).toBe(state);
    expect(rig.storage.saves).toBe(saves);
    expect(rig.storage.stored).toBe(state);
    expect(rig.connections.log).toHaveLength(sent);
  });
});

describe('armement du réveil', () => {
  it('un Scheduler qui échoue une puis deux fois est armé dans le même événement', async () => {
    for (const failures of [1, 2]) {
      const rig = await startedGame(undefined, { config: SHORT });
      rig.scheduler.failures = failures;
      await rig.expire();
      expect(rig.scheduler.current).toBe(rig.state.wakeAt);
      expect(rig.host.wakeArmed).toBe(true);
    }
  });

  it('un échec persistant laisse le réveil non armé, puis il est retenté à l’événement suivant', async () => {
    const rig = await startedGame(undefined, { config: SHORT });
    rig.scheduler.failAlways = true;
    const before = rig.scheduler.attempts;
    await rig.expire();
    expect(rig.scheduler.attempts - before).toBe(3);
    expect(rig.host.wakeArmed).toBe(false);
    rig.scheduler.failAlways = false;
    await rig.seats[1].chat('wolves', 'x');
    expect(rig.host.wakeArmed).toBe(true);
    expect(rig.scheduler.current).toBe(rig.state.wakeAt);
  });

  it('wakeArmed est vrai quand il n’y a pas d’état', () => {
    expect(new Rig().host.wakeArmed).toBe(true);
  });
});

describe('restore à trois issues', () => {
  it('rend restored, absent ou failed, et ne rejette jamais', async () => {
    const first = await Rig.withPlayers(2);
    const second = new Rig({ storage: first.storage, clock: first.clock });
    await expect(second.host.restore()).resolves.toBe('restored');

    const empty = new Rig();
    await expect(empty.host.restore()).resolves.toBe('absent');
    expect(empty.host.state).toBeNull();

    const broken = new Rig();
    broken.storage.failLoads = true;
    await expect(broken.host.restore()).resolves.toBe('failed');
    expect(broken.host.state).toBeNull();
  });
});

describe('resume dans un salon expiré dont le tick n’a pas eu lieu', () => {
  const LONG = { tokenTtlMs: 30 * HOUR };

  async function expiredRig(dropFirst = false): Promise<{ rig: Rig; signed: { count: number } }> {
    const rig = await Rig.withPlayers(2, { config: LONG });
    if (dropFirst) await rig.seats[0].drop();
    // Plus de la moitié de la durée du jeton, et l'âge maximal du salon dépassé : pas de tick.
    rig.clock.set(T0 + rig.config.roomMaxAgeMs + HOUR);
    expect(rig.state.expired).toBe(false);
    const signed = { count: 0 };
    const original = rig.signer.sign.bind(rig.signer);
    vi.spyOn(rig.signer, 'sign').mockImplementation((payload) => {
      signed.count++;
      return original(payload);
    });
    return { rig, signed };
  }

  it('une seule fermeture ROOM_EXPIRED, aucun welcome, aucune signature', async () => {
    const { rig, signed } = await expiredRig(true);
    const [a] = rig.seats;
    const mark = rig.connections.log.length;
    await a.resume();
    const log = rig.connections.log.slice(mark).filter((l) => l.connId === a.connId);
    expect(log.map((l) => l.message)).toEqual([{ type: 'closed', code: 'ROOM_EXPIRED' }]);
    expect(typesOf(log)).not.toContain('welcome');
    expect(signed.count).toBe(0);
    expect(rig.host.state).toBeNull();
    expect(rig.storage.deletes).toBe(1);
  });

  it('même quand le joueur a déjà une autre connexion : pas de SESSION_REPLACED', async () => {
    const { rig, signed } = await expiredRig();
    const [a] = rig.seats;
    const oldConn = a.connId;
    const mark = rig.connections.log.length;
    await a.resume();
    const newConn = a.connId;
    const log = rig.connections.log.slice(mark);
    for (const conn of [oldConn, newConn]) {
      expect(log.filter((l) => l.connId === conn).map((l) => l.message)).toEqual([
        { type: 'closed', code: 'ROOM_EXPIRED' },
      ]);
    }
    expect(log.some((l) => l.message.type === 'welcome')).toBe(false);
    expect(signed.count).toBe(0);
    expect(rig.connections.closes.filter((c) => c.connId === newConn)).toHaveLength(1);
  });
});
