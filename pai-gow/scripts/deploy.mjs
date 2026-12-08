import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkHostingProject } from './check-hosting.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const account = process.env.FIREBASE_ACCOUNT;
if (!account) throw new Error('Set FIREBASE_ACCOUNT to your personal Google account.');
function run(command, args) {
  const result = spawnSync(command, args, { cwd, env: process.env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit ${result.status}`);
}
// Ask the CLI to refresh its managed session before the read-only plan check.
run('firebase', ['hosting:sites:list', '--project', 'ashe-pai-gow', '--account', account, '--non-interactive']);
await checkHostingProject();
run(process.execPath, ['scripts/build-hosting.mjs']);
run('firebase', ['deploy', '--project', 'ashe-pai-gow', '--account', account, '--only', 'hosting', '--non-interactive']);
await checkHostingProject();
run(process.execPath, ['scripts/verify-hosting.mjs']);
