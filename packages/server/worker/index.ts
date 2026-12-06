// Point d'entrée du Worker (`main` de wrangler.toml) : le routeur HTTP et la classe du
// Durable Object, qui doit être exportée d'ici pour que le binding `ROOMS` la trouve.
import type { Env } from './env.js';
import { handleRequest } from './router.js';

export { RoomDurableObject } from './room-do.js';

export default {
  fetch: handleRequest,
} satisfies ExportedHandler<Env>;
