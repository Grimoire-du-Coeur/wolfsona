export const DEFAULT_SERVER_URL = 'http://localhost:3000';

export interface ServerEndpoints {
  /** Base HTTP sans barre finale. */
  readonly http: string;
  /** Même hôte en ws:// ou wss://. */
  readonly ws: string;
}

/** Dérive les adresses du serveur depuis `VITE_SERVER_URL` (valeur fournie, jamais lue ici). */
export function serverEndpoints(value: string | undefined): ServerEndpoints {
  const raw = value?.trim();
  const url = new URL(raw === undefined || raw === '' ? DEFAULT_SERVER_URL : raw);
  const http = url.origin + url.pathname.replace(/\/+$/, '');
  const ws = http.replace(/^http/, 'ws');
  return { http, ws };
}
