// Point d'entrée du script des bots : lit les arguments, fait rejoindre les bots dans un salon
// existant (jamais de lancement de la partie) et reste connecté jusqu'à l'arrêt, pour qu'un
// « rejouer » lancé depuis le navigateur les retrouve.
//
// Fin du script : Ctrl+C (SIGINT) ou SIGTERM, chaque bot quitte le salon puis sortie 0 ; ou bien
// tous les bots arrêtés ou déconnectés (salon fermé, expiré, serveur coupé), sortie 0.
// Arguments invalides ou erreur inattendue : message court sur stderr, sortie 1.

import type { Winner } from '@wolfsona/shared';

import { parseArgs, PRODUCTION_WARNING, USAGE } from './args.js';
import { Bot, BotError } from './bot.js';
import { getRoom } from './http.js';
import { botName, chatLine } from './phrases.js';

/** Délai maximal d'un setTimeout (environ 24,8 jours) : `waitFor` est relancé au-delà. */
const FOREVER_MS = 2 ** 31 - 1;

/** Erreurs d'arrivée qui arrêtent les arrivées sans faire échouer le script. */
const JOIN_STOP_CODES: ReadonlySet<string> = new Set(['ROOM_FULL', 'GAME_ALREADY_STARTED']);

/** Libellés français des vainqueurs (`Winner` de @wolfsona/shared). */
const WINNER_LABELS: Readonly<Record<Winner, string>> = {
  village: 'le village',
  wolves: 'les loups',
  lovers: 'les amoureux',
  hangedMan: 'le Pendu',
  devil: 'le Diable',
  none: 'personne (tous morts)',
};

const log = (message: string): void => {
  console.log(message);
};

function exit(code: number): never {
  process.exit(code);
}

/** Le bot ne jouera plus : arrêt propre (salon fermé, expiré, exclu) ou socket fermée. */
function isDone(bot: Bot): boolean {
  return bot.stopCode !== null || !bot.connected;
}

/** Attend sans limite de durée que le prédicat soit vrai. */
async function waitUntil(bot: Bot, pred: (bot: Bot) => boolean): Promise<void> {
  for (;;) {
    try {
      await bot.waitFor(pred, FOREVER_MS);
      return;
    } catch (error) {
      if (!(error instanceof BotError && error.code === 'WAIT_TIMEOUT')) throw error;
    }
  }
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    if (parsed.help === true) {
      console.log(USAGE);
      exit(0);
    }
    console.error(`${parsed.message}\n\n${USAGE}`);
    exit(1);
  }
  const options = parsed.options;
  log(`Attention : ${PRODUCTION_WARNING}`);

  const room = await getRoom(options.url, options.code, options.origin).catch((error: unknown) => {
    // fetch ne dit que « fetch failed » quand le serveur ne répond pas.
    if (error instanceof TypeError) throw new Error(`serveur injoignable (${options.url}).`);
    throw error;
  });
  if (!room.exists) {
    console.error(`Le salon ${options.code} n'existe pas (ou a expiré).`);
    exit(1);
  }
  if (room.status !== 'lobby') {
    console.error(
      `Le salon ${options.code} n'est pas en salle d'attente (statut : ${room.status ?? 'inconnu'}).`,
    );
    exit(1);
  }

  const bots: Bot[] = [];
  const state = { stopping: false, gameOverLogged: false };
  // Lus par fonction : l'état change pendant les `await` (signaux, autres bots), ce que
  // l'analyse de flux de TypeScript ne voit pas.
  const isStopping = (): boolean => state.stopping;
  const isGameOverLogged = (): boolean => state.gameOverLogged;

  const shutdown = async (): Promise<void> => {
    if (isStopping()) return;
    state.stopping = true;
    log('Arrêt demandé : les bots quittent le salon.');
    await Promise.allSettled(bots.map((bot) => bot.leave()));
    exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  // Suit un bot partie après partie : la fin de partie est journalisée une seule fois (par le
  // premier bot qui la voit), et l'annonce est réarmée quand le salon revient en attente.
  const watch = async (bot: Bot): Promise<void> => {
    for (;;) {
      await waitUntil(bot, (b) => isDone(b) || b.ended);
      if (isDone(bot)) return;
      if (!isGameOverLogged()) {
        state.gameOverLogged = true;
        const winner = bot.view?.winner ?? null;
        const label = winner === null ? 'inconnu' : WINNER_LABELS[winner];
        log(`Partie terminée, vainqueur : ${label}. Les bots restent là pour un « rejouer ».`);
      }
      await waitUntil(bot, (b) => isDone(b) || !b.ended);
      if (isDone(bot)) return;
      if (isGameOverLogged()) {
        state.gameOverLogged = false;
        log('Retour en salle d’attente : les bots attendent la prochaine partie.');
      }
    }
  };

  const watchers: Promise<void>[] = [];
  for (let i = 0; i < options.count && !isStopping(); i++) {
    const bot = new Bot({
      url: options.url,
      code: options.code,
      name: botName(options.lang, i),
      origin: options.origin,
      seed: options.seed,
      index: i,
      lang: options.lang,
      thinkMs: options.delayMs,
      chat: options.chat,
      strict: false,
      // bot.ts préfixe déjà chaque ligne par le pseudo du bot.
      log,
    });
    try {
      await bot.join();
    } catch (error) {
      if (error instanceof BotError && JOIN_STOP_CODES.has(error.code) && bots.length > 0) {
        log(`Arrivées interrompues (${error.code}) : ${String(bots.length)} bot(s) seulement.`);
        break;
      }
      throw error;
    }
    bots.push(bot);
    log(
      `${bot.name} a rejoint le salon ${options.code} (${String(i + 1)}/${String(options.count)}).`,
    );
    if (options.chat) bot.sendChat('public', chatLine(options.lang, 'lobby', options.seed + i));
    watchers.push(watch(bot));
  }
  if (isStopping()) return;
  log(`${String(bots.length)} bot(s) dans le salon. Lancez la partie depuis le navigateur.`);

  await Promise.all(watchers);
  if (isStopping()) return;
  log('Tous les bots se sont arrêtés (salon fermé, expiré ou serveur injoignable).');
  exit(0);
}

main().catch((error: unknown) => {
  console.error(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
  exit(1);
});
