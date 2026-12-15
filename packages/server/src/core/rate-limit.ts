// Limiteur à fenêtre fixe, pur : l'horloge est passée en paramètre (jamais Date.now ici) et la
// table des clés est bornée. Partagé par l'adaptateur Node et le Worker.

export interface RateLimiterOptions {
  /** Nombre d'autorisations par clé et par fenêtre. */
  readonly limit: number;
  /** Durée d'une fenêtre, en millisecondes. */
  readonly windowMs: number;
  /** Nombre maximal de clés suivies simultanément. */
  readonly maxKeys: number;
}

export interface RateLimiter {
  /** `true` si la requête de cette clé, à l'instant `now` (ms), est autorisée (et comptée). */
  allow(key: string, now: number): boolean;
}

/** Créations de salon : par adresse IP, puis plafond global, par fenêtre. */
export const CREATE_LIMIT_PER_IP = 5;
export const CREATE_LIMIT_GLOBAL = 12;
export const CREATE_WINDOW_MS = 60_000;
/** Nombre maximal d'IP suivies : au-delà, on purge les fenêtres échues, puis on refuse. */
export const CREATE_MAX_KEYS = 10_000;

interface Window {
  start: number;
  count: number;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { limit, windowMs, maxKeys } = options;
  const windows = new Map<string, Window>();

  const expired = (w: Window, now: number): boolean => now - w.start >= windowMs;

  function purge(now: number): void {
    for (const [key, w] of windows) if (expired(w, now)) windows.delete(key);
  }

  return {
    allow(key, now) {
      const current = windows.get(key);
      if (current !== undefined && !expired(current, now)) {
        if (current.count >= limit) return false;
        current.count += 1;
        return true;
      }
      if (current === undefined && windows.size >= maxKeys) {
        purge(now);
        // Table toujours pleine : refus (sûr par défaut).
        if (windows.size >= maxKeys) return false;
      }
      // Nouvelle clé, ou fenêtre échue : on repart d'une fenêtre neuve.
      if (limit < 1) return false;
      windows.set(key, { start: now, count: 1 });
      return true;
    },
  };
}
