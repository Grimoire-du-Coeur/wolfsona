import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const URL_PREFIX = '/arcanes/';
const FILE_PATTERN = /^[\w-]+\.webp$/;

/**
 * Sert les illustrations sous licence de `assets/arcanes/` (jamais dans le dépôt, voir
 * docs/ASSETS.md) : en dev par un middleware, au build par une copie vers `dist/arcanes/`.
 * Un dossier sans image (seulement le README) n'est pas une erreur.
 */
export function arcanesAssets(assetsDir: string): Plugin {
  const dir = resolve(assetsDir);
  let outDir = '';
  let command: 'build' | 'serve' = 'serve';
  return {
    name: 'wolfsona-arcanes',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      command = config.command;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (!url.startsWith(URL_PREFIX)) {
          next();
          return;
        }
        const name = url.slice(URL_PREFIX.length).split('?')[0] ?? '';
        const file = join(dir, name);
        if (!FILE_PATTERN.test(name) || !existsSync(file)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'no-cache');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      // Le middleware de dev sert déjà les images : on ne copie qu'au vrai build.
      if (command !== 'build' || !existsSync(dir)) return;
      const files = readdirSync(dir).filter((name) => FILE_PATTERN.test(name));
      if (files.length === 0) return;
      const target = join(outDir, 'arcanes');
      mkdirSync(target, { recursive: true });
      for (const name of files) copyFileSync(join(dir, name), join(target, name));
    },
  };
}
