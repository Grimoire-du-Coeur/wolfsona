// @ts-check
import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/dist/**',
    '**/dist-worker/**',
    '**/coverage/**',
    '**/node_modules/**',
    '**/.wrangler/**',
    '.claude/**',
  ]),
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // Les fichiers de config à la racine n'appartiennent à aucun paquet :
        // on les rattache au projet par défaut plutôt que de les exclure du lint.
        projectService: {
          allowDefaultProject: ['eslint.config.js', 'vitest.config.ts'],
        },
      },
    },
    rules: {
      // Le moteur de règles ne doit jamais muter l'état reçu : on le rend explicite.
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    // Le coeur du serveur et le protocole sont indépendants de la plateforme : ni Node, ni `ws`,
    // ni Cloudflare, et ni horloge ni hasard implicites (tout passe par des ports injectés).
    // `crypto` (WebCrypto : signature des jetons, tirage de production) n'est pas restreint.
    files: ['packages/server/src/core/**/*.ts', 'packages/server/src/protocol/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'Le coeur ne dépend pas de Node : passer par un port.' },
            {
              group: ['ws', 'ws/*'],
              message: 'Le coeur ne dépend pas de `ws` : passer par un port.',
            },
            {
              group: ['cloudflare:*', '@cloudflare/*'],
              message: 'Le coeur ne dépend pas de Cloudflare : passer par un port.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'setTimeout', message: 'Pas de minuteur : utiliser le port Scheduler.' },
        { name: 'setInterval', message: 'Pas de minuteur : utiliser le port Scheduler.' },
        { name: 'clearTimeout', message: 'Pas de minuteur : utiliser le port Scheduler.' },
        { name: 'clearInterval', message: 'Pas de minuteur : utiliser le port Scheduler.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Pas d’horloge implicite : injecter `clock`.' },
        {
          object: 'Math',
          property: 'random',
          message: 'Pas de hasard implicite : injecter `rng`.',
        },
        { object: 'globalThis', property: 'setTimeout', message: 'Utiliser le port Scheduler.' },
        { object: 'globalThis', property: 'setInterval', message: 'Utiliser le port Scheduler.' },
      ],
    },
  },
]);
