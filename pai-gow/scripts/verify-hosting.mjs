import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const base = new URL(process.argv[2] ?? 'https://ashe-pai-gow.web.app/');
if (base.protocol !== 'https:') throw new Error('Live verification requires HTTPS.');
const manifest = JSON.parse(await readFile(new URL('.firebase/hosting-manifest.json', root), 'utf8'));
const checks = await Promise.allSettled(manifest.files.map(async file => {
  const response = await fetch(new URL(file.path, base), { cache: 'no-store' });
  if (!response.ok) throw new Error(`${file.path}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== file.sha256) throw new Error(`${file.path}: live file differs from deployment artifact`);
  const type = response.headers.get('content-type') ?? '';
  if (file.path.endsWith('.mjs') && !/javascript/.test(type)) throw new Error(`${file.path}: incorrect module MIME type`);
  return { path: file.path, sha256, bytes: bytes.length, contentType: type };
}));
const failures = checks.filter(check => check.status === 'rejected');
if (failures.length) throw new AggregateError(failures.map(check => check.reason), 'Live runtime verification failed');
const excluded = ['README.md', 'firebase.json', 'engine.test.mjs', 'assets/haru-royale-prompt.txt', 'output/imagegen/haru-royale-source.png'];
for (const path of excluded) {
  const response = await fetch(new URL(path, base));
  if (response.status !== 404) throw new Error(`Non-runtime file unexpectedly published: ${path}`);
}
const report = { url: base.href, commit: manifest.commit, checkedAt: new Date().toISOString(), files: checks.map(check => check.value), excludedFilesReturn404: excluded };
await writeFile(new URL('.firebase/live-verification.json', root), JSON.stringify(report, null, 2) + '\n');
console.log(`Verified ${checks.length} live runtime hashes and JavaScript MIME types; ${excluded.length} non-runtime paths return 404.`);
