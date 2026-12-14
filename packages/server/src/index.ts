// Point d'entrée Node du serveur temps réel. La console d'exploitation n'est pas vue par les
// joueurs : ses messages sont en clair (français) et ne passent pas par le système de traduction.
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createHmacSigner, readServerConfig, type ConfigErrorCode } from './core/index.js';
import { createServer } from './node/server.js';

// Racine du dépôt : packages/server/{src,dist}/index.js -> trois dossiers plus haut.
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function loadEnvFile(): void {
  // Le dossier courant d'abord (déploiement), puis la racine du dépôt (développement).
  // Les variables déjà définies dans l'environnement priment (loadEnvFile ne les écrase pas).
  for (const path of ['.env', `${REPO_ROOT}.env`]) {
    try {
      process.loadEnvFile(path);
      return;
    } catch {
      // pas de fichier .env à cet endroit : ce n'est pas une erreur.
    }
  }
}

const CONFIG_ERRORS: Readonly<Record<ConfigErrorCode, string>> = {
  BAD_NODE_ENV: 'NODE_ENV doit valoir development, production ou test.',
  BAD_PORT: 'PORT doit être un entier entre 1 et 65535.',
  BAD_CORS_ORIGINS:
    'CORS_ORIGINS est invalide ou absent (en production : liste d’origines exactes, sans « * »).',
  SESSION_SECRET_MISSING: 'SESSION_SECRET est absent : il est obligatoire en production.',
  SESSION_SECRET_TOO_SHORT: 'SESSION_SECRET est trop court (32 caractères minimum).',
  SESSION_SECRET_IS_EXAMPLE: `SESSION_SECRET vaut encore la valeur d’exemple de .env.example : générez-en un (node -e "console.log(crypto.randomBytes(32).toString('base64url'))").`,
  BAD_DURATION: 'Une durée (NIGHT_STEP_SECONDS, DAY_SECONDS, DEATH_ACTION_SECONDS) est invalide.',
};

function fatal(message: string): never {
  console.error(`[wolfsona] ERREUR : ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  loadEnvFile();
  const env: Record<string, string | undefined> = { ...process.env };
  const production = env.NODE_ENV?.trim() === 'production';

  // Hors production, un secret aléatoire par processus évite d'utiliser un secret connu.
  // En production, SESSION_SECRET absent ou égal à l'exemple est refusé par readServerConfig.
  let devSecret = false;
  if (!production && (env.SESSION_SECRET === undefined || env.SESSION_SECRET.trim() === '')) {
    env.SESSION_SECRET = randomBytes(32).toString('hex');
    devSecret = true;
  }

  const result = readServerConfig(env);
  if (!result.ok) fatal(`${CONFIG_ERRORS[result.code]} (variable : ${result.variable})`);
  const { config } = result;
  if (devSecret) {
    console.warn(
      '[wolfsona] AVERTISSEMENT : SESSION_SECRET absent, secret de développement aléatoire généré ' +
        '(les jetons de reprise ne survivent pas à un redémarrage).',
    );
  }

  const server = createServer({
    config,
    signer: createHmacSigner(config.sessionSecret, config.room.tokenTtlMs),
  });
  const { port } = await server.listen(config.port);
  console.warn(`[wolfsona] serveur à l'écoute sur le port ${String(port)} (${config.nodeEnv}).`);

  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    console.warn(`[wolfsona] ${signal} reçu : arrêt en cours.`);
    server.close().then(
      () => {
        process.exit(0);
      },
      (error: unknown) => {
        console.error('[wolfsona] arrêt en erreur', error);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', () => {
    stop('SIGINT');
  });
  process.on('SIGTERM', () => {
    stop('SIGTERM');
  });
}

main().catch((error: unknown) => {
  fatal(`démarrage impossible : ${error instanceof Error ? error.message : String(error)}`);
});
