import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = [
  'index.html', 'game.js', 'game.css', 'engine.mjs', 'session.mjs',
  'side-bets.mjs', 'settlement.mjs', 'dealers.mjs',
  'assets/haru-royale.png', 'assets/reina-royale.png', 'assets/momo-royale.png'
];
await rm(dist, { recursive: true, force: true });
await mkdir(`${dist}/assets`, { recursive: true });
const manifest = [];
for (const path of files) {
  const source = await readFile(`${root}/${path}`);
  // Keep personal credentials and local tooling out of the public artifact.
  if (!path.endsWith('.png') && /sk-proj-|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|github_pat_|ghp_[A-Za-z0-9]{20}/.test(source.toString())) throw new Error(`Credential marker in ${path}`);
  await cp(`${root}/${path}`, `${dist}/${path}`);
  manifest.push({ path, bytes: source.length, sha256: createHash('sha256').update(source).digest('hex') });
}
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
await mkdir(`${root}/.firebase`, { recursive: true });
await writeFile(`${root}/.firebase/hosting-manifest.json`, JSON.stringify({ commit, files: manifest }, null, 2) + '\n');
console.log(`Prepared ${files.length} runtime files (${manifest.reduce((n, file) => n + file.bytes, 0)} bytes) for Firebase Hosting.`);
