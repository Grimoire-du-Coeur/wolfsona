// Orchestrateur de `npm run dev` : serveur Node (watch) + client Vite, sans dépendance.
// Le script `dev` du serveur construit déjà @wolfsona/shared avant de lancer `tsx watch` ;
// le client lit les sources de shared et du protocole par alias, il n'en a pas besoin.
import { spawn, spawnSync } from 'node:child_process';
import process from 'node:process';

const IS_WINDOWS = process.platform === 'win32';

const SERVICES = [
  { name: 'server', color: 36, args: ['run', 'dev', '--workspace', '@wolfsona/server'] },
  { name: 'client', color: 35, args: ['run', 'dev', '--workspace', '@wolfsona/client'] },
];

/** @type {{ name: string, child: import('node:child_process').ChildProcess }[]} */
const running = [];
let stopping = false;
let exitCode = 0;

/** @param {string} name @param {number} color @param {boolean} isError */
function prefixer(name, color, isError) {
  const prefix = `\u001B[${String(color)}m[${name}]\u001B[0m `;
  const out = isError ? process.stderr : process.stdout;
  let pending = '';
  return {
    /** @param {string} chunk */
    write(chunk) {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) out.write(`${prefix}${line}\n`);
    },
    flush() {
      if (pending !== '') out.write(`${prefix}${pending}\n`);
      pending = '';
    },
  };
}

/** @param {import('node:child_process').ChildProcess} child */
function kill(child) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (IS_WINDOWS) {
    // Le shell npm lance des petits-enfants : on abat tout l'arbre.
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

/** @param {number} code */
function stopAll(code) {
  if (!stopping) {
    stopping = true;
    exitCode = code;
    for (const { child } of running) kill(child);
  }
}

for (const service of SERVICES) {
  // Une seule chaîne sous shell (Windows : npm est un .cmd) : arguments statiques, rien à échapper.
  const child = spawn(
    IS_WINDOWS ? `npm ${service.args.join(' ')}` : 'npm',
    IS_WINDOWS ? [] : service.args,
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: IS_WINDOWS,
      detached: !IS_WINDOWS,
      env: { ...process.env, FORCE_COLOR: '1' },
    },
  );
  const out = prefixer(service.name, service.color, false);
  const err = prefixer(service.name, service.color, true);
  child.stdout.on('data', (chunk) => {
    out.write(String(chunk));
  });
  child.stderr.on('data', (chunk) => {
    err.write(String(chunk));
  });
  child.on('error', (error) => {
    process.stderr.write(`[${service.name}] ${error.message}\n`);
    stopAll(1);
  });
  child.on('exit', (code) => {
    out.flush();
    err.flush();
    if (!stopping) {
      process.stderr.write(`[${service.name}] arrêté (code ${String(code)}), arrêt du reste.\n`);
    }
    stopAll(code ?? 1);
    if (
      running.every((entry) => entry.child.exitCode !== null || entry.child.signalCode !== null)
    ) {
      process.exit(exitCode);
    }
  });
  running.push({ name: service.name, child });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopAll(0);
  });
}
