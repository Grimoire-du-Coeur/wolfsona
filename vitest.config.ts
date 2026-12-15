import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Les tests ne dépendent pas de packages/shared/dist (ignoré par git).
      '@wolfsona/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
      '@wolfsona/protocol': fileURLToPath(
        new URL('./packages/server/src/protocol/index.ts', import.meta.url),
      ),
      // Module du runtime Workers, absent de Node : doublure pour les tests de l'adaptateur.
      'cloudflare:workers': fileURLToPath(
        new URL('./packages/server/worker/testing/cloudflare-workers.ts', import.meta.url),
      ),
    },
  },
  test: {
    // Les tests de l'outil de simulation (packages/shared/scripts) tournent, mais l'outil n'est pas
    // livré : il reste hors de coverage.include et des seuils.
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/server/worker/**/*.test.ts',
      'packages/shared/scripts/**/*.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**', 'packages/server/worker/**/*.ts'],
      // Exclusion par chemin explicite : le harnais de test du serveur (horloge manuelle, ports en
      // mémoire, aides pour jouer une partie, générateur à graine) n'est pas du code livré.
      // Aucun fichier du coeur (`core/`) ni du protocole n'est exclu.
      exclude: [
        '**/*.test.ts',
        '**/index.ts',
        'packages/server/src/core/testing/**',
        'packages/server/worker/testing/**',
        // Interface, point d'entrée et outillage Vite du client : la logique testable vit dans core/.
        'packages/client/src/ui/**',
        'packages/client/src/main.tsx',
        'packages/client/vite.config.ts',
        'packages/client/vite-plugin-*.ts',
        // Point d'entrée du script des bots (arguments, signaux, sortie du processus) : comme
        // `**/index.ts`, il n'est vérifié que de bout en bout.
        'packages/server/src/bots/cli.ts',
      ],
      // Le moteur de règles est pur : il n'y a aucune excuse pour ne pas le couvrir.
      thresholds: {
        'packages/shared/src/**': { statements: 90, branches: 85, functions: 90, lines: 90 },
        // Le coeur du serveur (salon, hôte, sessions) et le protocole portent la sécurité : mêmes
        // exigences que le moteur.
        'packages/server/src/core/**': { statements: 90, branches: 85, functions: 90, lines: 90 },
        // Le coeur du client (protocole, état, session) ne calcule aucune règle mais porte la fiabilité.
        'packages/client/src/core/**': { statements: 90, branches: 85, functions: 90, lines: 90 },
        'packages/server/src/protocol/**': {
          statements: 90,
          branches: 85,
          functions: 90,
          lines: 90,
        },
      },
    },
  },
});
