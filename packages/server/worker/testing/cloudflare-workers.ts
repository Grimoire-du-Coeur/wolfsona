// Doublure de `cloudflare:workers` pour les tests Vitest (Node n'a pas ce module). Même forme
// que la classe de base du runtime : `ctx` et `env` posés par le constructeur.
export class DurableObject<Env> {
  protected ctx: DurableObjectState;
  protected env: Env;
  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
}
