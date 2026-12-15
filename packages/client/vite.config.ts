import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { arcanesAssets } from './vite-plugin-arcanes.js';

const fromRoot = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));

export default defineConfig({
  plugins: [preact(), arcanesAssets(fromRoot('assets/arcanes'))],
  resolve: {
    alias: {
      // Le client lit les sources : pas besoin de construire shared ni le serveur.
      '@wolfsona/shared': fromRoot('packages/shared/src/index.ts'),
      '@wolfsona/protocol': fromRoot('packages/server/src/protocol/index.ts'),
    },
  },
  // `.env` vit à la racine du dépôt (voir .env.example).
  envDir: fromRoot(''),
  server: { port: 5173, strictPort: true },
  preview: { port: 4173 },
});
