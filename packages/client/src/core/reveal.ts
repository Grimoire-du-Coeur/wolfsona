// Révélation du rôle : l'écran « voici ton arcane » ne s'affiche qu'une fois par partie. L'accusé
// de réception est mémorisé (avec l'identifiant du joueur) pour ne pas rejouer la révélation
// après une reprise de session ; il est effacé au retour au salon pour la partie suivante.
import type { PlayerId, PlayerView } from '@wolfsona/shared';
import { normalizeCode } from './api.js';
import type { StoragePort } from './ports.js';

export function revealKey(code: string): string {
  return `wolfsona.reveal.${normalizeCode(code)}`;
}

/** Vrai à la manche 1 d'une partie en cours tant que le joueur n'a pas accusé réception. */
export function shouldRevealRole(view: PlayerView, acknowledged: boolean): boolean {
  return !acknowledged && view.round === 1 && view.phase !== 'ended';
}

/** Le joueur a-t-il déjà accusé réception pour cette salle ? */
export function readRevealAck(storage: StoragePort, code: string, playerId: PlayerId): boolean {
  return storage.getItem(revealKey(code)) === playerId;
}

export function writeRevealAck(storage: StoragePort, code: string, playerId: PlayerId): void {
  storage.setItem(revealKey(code), playerId);
}

export function clearRevealAck(storage: StoragePort, code: string): void {
  storage.removeItem(revealKey(code));
}
