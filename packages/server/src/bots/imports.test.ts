// Garde-fou : le script des bots doit démarrer sous tsx sans que packages/shared/dist existe.
// `@wolfsona/shared` résout vers dist/index.js : un import non typé y ferait donc échouer le
// script. Seuls `import type` / `export type` sont admis (effacés à la compilation) : la forme
// `import { type A }` laisse un `import {}` vide qui charge quand même le paquet à l'exécution.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = dirname(fileURLToPath(import.meta.url));
const SHARED = /^@wolfsona\/shared(?:\/|$)/;

const sources = readdirSync(DIR)
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .sort();

/** Retire les commentaires (les chaînes de ce dossier ne contiennent pas de `//`). */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Imports et ré-exports statiques (`import … from`, `export … from`, `import 'x'`) de shared. */
function runtimeSharedImports(code: string): string[] {
  const found: string[] = [];
  const clause = /\b(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"]([^'"]+)['"]/g;
  for (const match of stripComments(code).matchAll(clause)) {
    const [statement = '', , typeOnly, , specifier = ''] = match;
    if (!SHARED.test(specifier)) continue;
    if (typeOnly !== undefined) continue;
    found.push(statement.replace(/\s+/g, ' '));
  }
  const bare = /\bimport\s*['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of stripComments(code).matchAll(bare)) {
    const specifier = match[1] ?? match[2] ?? '';
    if (SHARED.test(specifier)) found.push(match[0].replace(/\s+/g, ' '));
  }
  return found;
}

describe('imports du dossier bots', () => {
  it('trouve des fichiers à vérifier', () => {
    expect(sources).toContain('strategy.ts');
    expect(sources).toContain('bot.ts');
  });

  it.each(sources)('%s n’importe @wolfsona/shared qu’en type', (file) => {
    const code = readFileSync(join(DIR, file), 'utf8');
    expect(runtimeSharedImports(code)).toEqual([]);
  });

  it('strategy.ts n’utilise ni Math.random ni Date.now', () => {
    const code = stripComments(readFileSync(join(DIR, 'strategy.ts'), 'utf8'));
    expect(code).not.toMatch(/Math\.random|Date\.now/);
  });

  it('le détecteur repère les imports qui ne sont pas des types', () => {
    const bad = [
      "import { pick } from '@wolfsona/shared';",
      "import type { A } from '@wolfsona/shared';\nimport {\n  type B,\n  pick,\n} from '@wolfsona/shared';",
      "import * as shared from '@wolfsona/shared';",
      "import shared from '@wolfsona/shared/dist/x.js';",
      "export { pick } from '@wolfsona/shared';",
      "import '@wolfsona/shared';",
      "import { type A, type B } from '@wolfsona/shared';",
      "import {\n  type A,\n  type B,\n} from '@wolfsona/shared';",
      "const m = await import('@wolfsona/shared');",
    ];
    for (const code of bad) expect(runtimeSharedImports(code)).not.toEqual([]);
    const good = [
      "import type { A } from '@wolfsona/shared';",
      "export type { A } from '@wolfsona/shared';",
      "// import { pick } from '@wolfsona/shared';\nimport ws from 'ws';",
    ];
    for (const code of good) expect(runtimeSharedImports(code)).toEqual([]);
  });
});
