// Environnement du Worker : le binding du Durable Object, les variables de wrangler.toml
// ([vars]) et le secret (`wrangler secret put SESSION_SECRET`, jamais dans wrangler.toml).
export interface Env {
  readonly ROOMS: DurableObjectNamespace;
  /** Binding de limitation de Cloudflare : optionnel, approximatif (voir wrangler.toml). */
  readonly CREATE_LIMITER?: RateLimit;
  readonly SESSION_SECRET?: string;
  readonly NODE_ENV?: string;
  readonly CORS_ORIGINS?: string;
  readonly NIGHT_STEP_SECONDS?: string;
  readonly DAY_SECONDS?: string;
  readonly DEATH_ACTION_SECONDS?: string;
}

/**
 * Les seules variables que lit `readServerConfig`, sous la forme qu'il attend. Le binding
 * `ROOMS` n'est pas une chaîne : il ne doit pas passer par là. `PORT` n'a pas de sens ici.
 */
export function configSource(env: Env): Record<string, string | undefined> {
  return {
    NODE_ENV: env.NODE_ENV,
    CORS_ORIGINS: env.CORS_ORIGINS,
    SESSION_SECRET: env.SESSION_SECRET,
    NIGHT_STEP_SECONDS: env.NIGHT_STEP_SECONDS,
    DAY_SECONDS: env.DAY_SECONDS,
    DEATH_ACTION_SECONDS: env.DEATH_ACTION_SECONDS,
  };
}
