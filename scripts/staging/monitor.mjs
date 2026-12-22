// One-shot, read-only local staging monitor. No secrets or container logs are printed.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../../', import.meta.url));
let failed = false;
function check(label, pass, detail = '') {
  if (!pass) failed = true;
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${label}${detail ? ' - ' + detail : ''}`);
}
function docker(args) {
  const result = spawnSync('docker', args, {
    cwd: root, encoding: 'utf8', timeout: 20_000, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error('Docker query failed');
  return result.stdout.trim();
}
function compose(...args) {
  return docker(['compose', '-p', 'nijomart-staging', '--env-file', '.env.staging',
    '-f', 'compose.staging.yml', ...args]);
}
function inspect(id, format) {
  return docker(['inspect', '--format', format, id]);
}
function idFor(service) {
  const id = compose('ps', '-a', '-q', service);
  if (!/^[0-9a-f]{12,64}$/.test(id)) throw new Error('Missing or ambiguous container');
  if (inspect(id, '{{index .Config.Labels "com.docker.compose.project"}}') !== 'nijomart-staging'
      || inspect(id, '{{index .Config.Labels "com.docker.compose.service"}}') !== service) {
    throw new Error('Unexpected container identity');
  }
  return id;
}
function percent(value) {
  if (!/^\d+(?:\.\d+)?%$/.test(value)) throw new Error('Unexpected percentage');
  const number = Number(value.slice(0, -1));
  if (!Number.isFinite(number)) throw new Error('Invalid percentage');
  return number;
}
function metric(name, value, limit) {
  check(name, value < limit, `${value}% (warning threshold ${limit}%)`);
}
async function main() {
  if (!existsSync(resolve(root, '.env.staging')) || !existsSync(resolve(root, 'compose.staging.yml'))) {
    check('Local staging files present', false);
    return;
  }
  let back, db;
  try {
    back = idFor('backend');
    db = idFor('db');
    const migration = idFor('migrate');
    const backPorts = JSON.parse(inspect(back, '{{json .HostConfig.PortBindings}}'));
    const dbPorts = JSON.parse(inspect(db, '{{json .HostConfig.PortBindings}}'));
    const ports = backPorts?.['4000/tcp'];
    const privateApi = Object.keys(backPorts ?? {}).length === 1
      && ports?.length === 1 && ports[0].HostIp === '127.0.0.1'
      && ports[0].HostPort === '4400';
    const privateDb = Object.keys(dbPorts ?? {}).length === 0;
    check('API loopback only', privateApi);
    check('Database not published', privateDb);
    if (!privateApi || !privateDb) return;
    check('Migration job successful', inspect(migration, '{{.State.Status}} {{.State.ExitCode}}') === 'exited 0');
    for (const [name, id] of [['backend', back], ['database', db]]) {
      const healthy = inspect(id, '{{.State.Health.Status}}') === 'healthy';
      check(`${name} container healthy`, healthy);
      const restarts = inspect(id, '{{.RestartCount}}');
      if (!/^\d+$/.test(restarts)) throw new Error('Invalid restart count');
      console.log(`INFO: ${name} restart count - ${restarts}`);
    }
    try {
      const response = await fetch('http://127.0.0.1:4400/health', {
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      const health = await response.json();
      check('API and database health endpoint', response.ok && health.status === 'ok' && health.db === 'ok');
    } catch {
      check('API and database health endpoint', false);
    }
    for (const [name, id] of [['backend', back], ['database', db]]) {
      const data = JSON.parse(docker(['stats', '--no-stream', '--format', '{{json .}}', id]));
      // Docker CPU percent may exceed 100 on multicore hosts. Informational only.
      console.log(`INFO: ${name} CPU - ${percent(data.CPUPerc)}%`);
      metric(`${name} memory`, percent(data.MemPerc), 95);
    }
    const df = compose('exec', '-T', 'db', 'df', '-Pk', '/var/lib/postgresql/data');
    const disk = df.split(/\r?\n/).at(-1).trim().split(/\s+/);
    if (disk.length < 6) throw new Error('Unexpected disk metric');
    metric('Database volume usage', percent(disk[4]), 90);
    const connections = compose('exec', '-T', 'db', 'psql', '-X', '-qAt',
      '-v', 'ON_ERROR_STOP=1', '-U', 'nijomart', '-d', 'nijomart_staging', '-c',
      "SELECT count(*)::text || '|' || current_setting('max_connections') FROM pg_stat_activity WHERE backend_type = 'client backend'");
    if (!/^\d+\|[1-9]\d*$/.test(connections)) throw new Error('Unexpected database metric');
    const [used, max] = connections.split('|').map(Number);
    const usage = Math.round(1000 * used / max) / 10;
    metric('Database client connections', usage, 90);
  } catch {
    check('Read-only Docker monitoring queries completed', false, 'Inspect the local Docker state; raw errors suppressed.');
  }
}
await main();
console.log('Read-only snapshot; no logs, credentials, data, or container changes. Not a continuous alert service or launch approval.');
process.exitCode = failed ? 1 : 0;
