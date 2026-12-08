import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

export async function checkHostingProject() {
  const project = 'ashe-pai-gow';
  const account = process.env.FIREBASE_ACCOUNT;
  if (!account) throw new Error('Set FIREBASE_ACCOUNT to your personal Google account.');
  const config = JSON.parse(await readFile(`${homedir()}/.config/configstore/firebase-tools.json`, 'utf8'));
  const login = [config, ...(config.additionalAccounts ?? [])].find(item => item.user?.email === account);
  if (!login?.tokens?.access_token) throw new Error('Sign in to Firebase CLI with the named personal account.');
  const get = async (url) => {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${login.tokens.access_token}` } });
    if (!response.ok) throw new Error(`Project verification returned HTTP ${response.status}. Refresh the Firebase CLI login.`);
    return response.json();
  };
  const [firebase, cloud, billing] = await Promise.all([
    get(`https://firebase.googleapis.com/v1beta1/projects/${project}`),
    get(`https://cloudresourcemanager.googleapis.com/v1/projects/${project}`),
    get(`https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`)
  ]);
  if (firebase.projectId !== project || cloud.projectId !== project || cloud.parent || billing.billingEnabled || billing.billingAccountName) throw new Error('Hosting requires this standalone personal project with billing unlinked.');
  const report = { project, plan: 'SPARK (billing unlinked)', billingEnabled: billing.billingEnabled, parent: cloud.parent ?? null, checkedAt: new Date().toISOString() };
  console.log(JSON.stringify(report));
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await checkHostingProject();
