// Utilitaires HTTP des bots : création et consultation de salons, conversions d'URL.

/** Réponse publique de GET /rooms/:code. */
export interface RoomInfo {
  readonly exists: boolean;
  readonly status?: string;
  readonly players?: number;
}

/** Convertit une URL ws/wss en http/https, sans barre finale. */
export function httpBase(url: string): string {
  return url.replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
}

/** Construit l'URL WebSocket d'un salon : http->ws, https->wss, ws/wss conservés. */
export function wsUrl(baseUrl: string, code: string): string {
  const base = baseUrl.replace(/^http(s?):\/\//i, 'ws$1://').replace(/\/+$/, '');
  return `${base}/rooms/${encodeURIComponent(code)}/ws`;
}

/** Crée un salon et renvoie son code. */
export async function createRoom(baseUrl: string, origin: string): Promise<string> {
  const res = await fetch(`${httpBase(baseUrl)}/rooms`, {
    method: 'POST',
    headers: { Origin: origin },
  });
  if (res.status === 403) {
    throw new Error(
      `Création du salon impossible : le serveur a répondu 403 (Origin « ${origin} » refusée : l'ajouter à CORS_ORIGINS du serveur).`,
    );
  }
  if (res.status === 429) {
    const retry = res.headers.get('Retry-After');
    const delay = retry !== null && retry.trim() !== '' ? `; réessayer dans ${retry.trim()} s` : '';
    throw new Error(
      `Création du salon impossible : le serveur a répondu 429 (trop de créations${delay}).`,
    );
  }
  if (!res.ok) {
    throw new Error(`Création du salon impossible : le serveur a répondu ${String(res.status)}.`);
  }
  const body = (await res.json()) as { code?: unknown };
  if (typeof body.code !== 'string' || body.code === '') {
    throw new Error('Création du salon impossible : réponse du serveur sans code de salon.');
  }
  return body.code;
}

/** Consulte un salon : 404 donne exists false. */
export async function getRoom(baseUrl: string, code: string, origin: string): Promise<RoomInfo> {
  const res = await fetch(`${httpBase(baseUrl)}/rooms/${encodeURIComponent(code)}`, {
    headers: { Origin: origin },
  });
  if (res.status === 404) return { exists: false };
  if (!res.ok) {
    throw new Error(
      `Consultation du salon impossible : le serveur a répondu ${String(res.status)}.`,
    );
  }
  const body = (await res.json()) as { status?: unknown; players?: unknown };
  return {
    exists: true,
    ...(typeof body.status === 'string' ? { status: body.status } : {}),
    ...(typeof body.players === 'number' ? { players: body.players } : {}),
  };
}
