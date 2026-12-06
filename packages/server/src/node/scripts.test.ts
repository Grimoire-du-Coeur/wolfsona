// Garde-fou : tout script npm qui lance wrangler doit d'abord construire @wolfsona/shared,
// dont le `main` pointe sur dist/ (sinon wrangler échoue sur un dépôt fraîchement cloné).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PREFIXE = 'npm run build --workspace @wolfsona/shared && ';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};
const scriptsWrangler = Object.entries(pkg.scripts).filter(([, commande]) =>
  commande.includes('wrangler'),
);

describe('scripts wrangler de packages/server', () => {
  it('il existe au moins un script wrangler (le test ne passe pas à vide)', () => {
    expect(scriptsWrangler.length).toBeGreaterThan(0);
  });

  it.each(scriptsWrangler)('%s construit shared avant wrangler', (_nom, commande) => {
    expect(commande.startsWith(PREFIXE)).toBe(true);
  });
});
