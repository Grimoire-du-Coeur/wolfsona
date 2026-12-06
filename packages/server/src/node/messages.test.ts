import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Lecture de source : le message de src/index.ts (hors couverture) doit citer la même commande
// de génération du secret que la documentation et .env.example.
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const COMMAND = 'node -e "console.log(crypto.randomBytes(32).toString(\'base64url\'))"';

describe('commande de génération de SESSION_SECRET', () => {
  it('le message de src/index.ts cite la commande node, sans openssl', () => {
    const source = read('../index.ts');
    expect(source).not.toContain('openssl');
    expect(source).toContain(COMMAND);
  });

  it('la même commande figure dans docs/DEPLOY.md et .env.example', () => {
    expect(read('../../../../docs/DEPLOY.md')).toContain(COMMAND);
    expect(read('../../../../.env.example')).toContain(COMMAND);
  });
});
