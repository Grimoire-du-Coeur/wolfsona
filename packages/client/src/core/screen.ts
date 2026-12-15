// Sélection de l'écran et petits calculs d'affichage, purs : tout dérive de l'état du store.
import { normalizeCode } from './api.js';
import type { ClientState } from './store.js';

export type Screen = 'home' | 'lobby' | 'game' | 'end' | 'closed';

/** L'écran à montrer. Ne dépend ni de la connexion ni d'une erreur : seulement de la session. */
export function screenOf(state: ClientState): Screen {
  if (state.closedCode !== null) return 'closed';
  const { session, lobby, view } = state;
  if (session === null || lobby === null) return 'home';
  if (lobby.status === 'lobby') return 'lobby';
  // Le message `lobby` (statut `ended`) arrive avant le dernier `state` : on attend la vue finale
  // pour ne pas montrer l'écran de fin sans vainqueur ni rôles.
  if (view?.phase === 'ended') return 'end';
  return 'game';
}

const CODE_PATTERN = /^[A-Za-z0-9]{1,16}$/;

/** Le code d'invitation de `?code=XXXXX` (normalisé), `null` s'il est absent ou invalide. */
export function codeFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get('code');
  if (raw === null) return null;
  const code = normalizeCode(raw);
  return CODE_PATTERN.test(code) ? code : null;
}

/** Lien à partager : origine + `?code=XXXXX`. */
export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/?code=${encodeURIComponent(normalizeCode(code))}`;
}

/** Part de temps restant (0 à 1) par rapport au plus grand reste observé pour cette échéance. */
export function countdownFraction(remainingMs: number, totalMs: number): number {
  if (totalMs <= 0) return 0;
  return Math.min(1, Math.max(0, remainingMs / totalMs));
}
