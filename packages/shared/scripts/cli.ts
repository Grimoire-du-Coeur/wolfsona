/**
 * Point d'entrée du simulateur d'équilibrage (outil de développement, jamais livré).
 *
 * Codes de sortie : 0 si la commande s'est déroulée (y compris quand des anomalies de partie
 * sont relevées : elles sont signalées en tête du rapport et listées avec leur commande de
 * rejeu, mais ne font pas échouer la commande) ; 2 pour une erreur d'arguments ;
 * 1 pour toute exception inattendue.
 */
import { pathToFileURL } from 'node:url';
import { parseArgs, USAGE } from './args.js';
import { formatComparison, formatReport, formatTrace } from './format.js';
import { playGame } from './play.js';
import { gameSeed } from './rng.js';
import { compare, simulate } from './simulate.js';
import type { TraceEntry } from './types.js';

export function main(
  argv: readonly string[],
  out: (s: string) => void,
  err: (s: string) => void,
): number {
  try {
    const parsed = parseArgs(argv);
    if (!parsed.ok) {
      err(`${parsed.error}\nVoir --help pour l'usage.`);
      return 2;
    }
    const cmd = parsed.command;
    switch (cmd.kind) {
      case 'help':
        out(USAGE);
        return 0;
      case 'simulate':
        out(formatReport(simulate(cmd.options), cmd.json, cmd.source));
        return 0;
      case 'compare':
        out(formatComparison(compare(cmd.options, cmd.role), cmd.json));
        return 0;
      case 'replay': {
        const { options, index } = cmd;
        if (index < 0 || index >= options.games) {
          err(
            `Indice de partie hors limites : ${String(index)} (0 à ${String(options.games - 1)}).\nVoir --help pour l'usage.`,
          );
          return 2;
        }
        const entries: TraceEntry[] = [];
        const record = playGame(options.roles, gameSeed(options.seed, index), {
          index,
          ...(options.maxRounds === undefined ? {} : { maxRounds: options.maxRounds }),
          ...(options.maxActions === undefined ? {} : { maxActions: options.maxActions }),
          trace: (e) => entries.push(e),
        });
        out(formatTrace(entries, record));
        return 0;
      }
    }
  } catch (e) {
    err(`Erreur inattendue : ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exitCode = main(
    process.argv.slice(2),
    (s) => {
      process.stdout.write(`${s}\n`);
    },
    (s) => {
      process.stderr.write(`${s}\n`);
    },
  );
}
