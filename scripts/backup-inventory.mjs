/**
 * Automated nightly backup utility for MIDO OPTICS Inventory (inv_* collections).
 * Reads a GCP service account from FIREBASE_SERVICE_ACCOUNT_JSON (env / GitHub Secret),
 * queries Firestore REST API for all inv_* collections, and writes a dated JSON snapshot.
 * Zero secrets are stored in source code.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const appletConfig = (() => {
  try {
    return JSON.parse(
      fs.readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8')
    );
  } catch {
    return {};
  }
})();

const PROJECT_ID =
  process.env.MIDO_FIREBASE_PROJECT_ID || appletConfig.projectId || 'mythic-math-hlvvl';
const DATABASE_ID =
  process.env.MIDO_FIRESTORE_DATABASE_ID || appletConfig.firestoreDatabaseId || 'mido-optics-db2';

const CORE_COLLECTIONS = [
  'inv_branches',
  'inv_branchStock',
  'inv_categories',
  'inv_models',
  'inv_variants',
  'inv_images',
  'inv_saleLinks',
  'inv_counts',
  'inv_settings',
];

const HEAVY_HISTORY_COLLECTIONS = [
  'inv_movements',
  'inv_purchases',
];

function resolveBackupMode(now = new Date()) {
  if (process.argv.includes('--full')) return 'full';
  if (process.argv.includes('--daily')) return 'daily';

  const envMode = String(process.env.BACKUP_MODE || 'auto').trim().toLowerCase();
  if (envMode === 'full') return 'full';
  if (envMode === 'daily' || envMode === 'light') return 'daily';

  // Auto mode: full backup on Sunday (UTC day 0) or manual workflow_dispatch; daily backup otherwise.
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || now.getUTCDay() === 0) {
    return 'full';
  }
  return 'daily';
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = base64Url(signer.sign(serviceAccount.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth token exchange failed: ${res.status}`);
  }
  const data = await res.json();
  return data.access_token;
}

async function fetchCollection(collectionName, token) {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${collectionName}`;
  const docs = [];
  let pageToken = '';

  do {
    const url = pageToken ? `${baseUrl}?pageSize=300&pageToken=${encodeURIComponent(pageToken)}` : `${baseUrl}?pageSize=300`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Failed reading ${collectionName}: ${res.status}`);
    }
    const json = await res.json();
    if (Array.isArray(json.documents)) {
      docs.push(...json.documents);
    }
    pageToken = json.nextPageToken || '';
  } while (pageToken);

  return docs;
}

async function main() {
  const rawCreds = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawCreds) {
    console.error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
    process.exit(1);
  }
  const now = new Date();
  const backupMode = resolveBackupMode(now);
  const includeHistory = backupMode === 'full';
  const collectionsToBackup = includeHistory
    ? [...CORE_COLLECTIONS, ...HEAVY_HISTORY_COLLECTIONS]
    : [...CORE_COLLECTIONS];

  const serviceAccount = JSON.parse(rawCreds);
  const token = await getAccessToken(serviceAccount);

  const snapshot = {
    version: 2,
    backupMode,
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    exportedAtIso: now.toISOString(),
    skippedCollections: includeHistory ? [] : [...HEAVY_HISTORY_COLLECTIONS],
    collections: {},
  };

  for (const col of collectionsToBackup) {
    snapshot.collections[col] = await fetchCollection(col, token);
  }

  const outDir = path.resolve(process.cwd(), process.env.BACKUP_OUTPUT_DIR || '.backups');
  fs.mkdirSync(outDir, { recursive: true });
  const filename = `mido-inventory-backup-${backupMode}-${now.toISOString().slice(0, 10)}.json`;
  const outPath = path.join(outDir, filename);
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');
  console.log(`Inventory ${backupMode} backup written to ${outPath} (${collectionsToBackup.length} collections)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
