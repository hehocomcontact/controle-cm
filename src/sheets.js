// Accès à Google Sheets avec un compte de service : l'app n'atteint que les classeurs partagés avec son adresse.
import crypto from 'node:crypto';

const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly';

/** Clé JSON du compte de service, collée telle quelle ou encodée en base64 dans GOOGLE_SERVICE_ACCOUNT_JSON. */
function readKey(raw) {
  if (!raw?.trim()) return null;
  try {
    const t = raw.trim();
    const k = JSON.parse(t.startsWith('{') ? t : Buffer.from(t, 'base64').toString('utf8'));
    if (!k.client_email || !k.private_key) throw new Error('client_email ou private_key absent');
    return { email: k.client_email, key: k.private_key.replace(/\\n/g, '\n') };
  } catch (e) { return { error: `Clé Google illisible (${e.message.slice(0, 80)})` }; }
}
const account = readKey(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
export const SHEETS_READY = !!account?.key;
export const SHEETS_EMAIL = account?.email || null;
export const SHEETS_ERROR = account?.error || null;

let token = null;
async function accessToken() {
  if (token && token.until > Date.now()) return token.value;
  if (!SHEETS_READY) throw new Error(SHEETS_ERROR || 'Accès Google Sheets non configuré');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const t = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: account.email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 })}`;
  const assertion = `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), account.key).toString('base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Connexion Google refusée : ${j.error_description || j.error || res.status}`);
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return token.value;
}
async function call(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' } });
  const j = await res.json().catch(() => ({}));
  if (res.ok) return j;
  if (res.status === 404 || (res.status === 403 && /permission/i.test(j.error?.message || ''))) throw new Error(`Planning inaccessible : partagez-le en Éditeur avec ${SHEETS_EMAIL}`);
  throw new Error(`Google : HTTP ${res.status} ${j.error?.message || ''}`.slice(0, 300));
}

const api = (id) => `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
/** Classeur complet : titre, onglets et cellules (valeurs seulement). */
export async function readWorkbook(id) {
  const fields = 'properties.title,sheets(properties(sheetId,title,index,hidden,sheetType),merges,data.rowData.values(userEnteredValue,effectiveValue,formattedValue))';
  const j = await call(`${api(id)}?includeGridData=true&fields=${encodeURIComponent(fields)}`);
  return { title: j.properties?.title || '', sheets: (j.sheets || []).filter((s) => (s.properties.sheetType || 'GRID') === 'GRID').map((s) => ({
    sheetId: s.properties.sheetId || 0, title: s.properties.title, index: s.properties.index || 0, hidden: !!s.properties.hidden,
    merges: s.merges || [], rows: (s.data?.[0]?.rowData || []).map((r) => r.values || []) })) };
}
/** Cellules complètes (valeur, mise en forme, notes) de plusieurs zones, dans l'ordre demandé. */
export async function readRanges(id, ranges, cellFields) {
  const out = [];
  for (const gridRange of ranges) {
    const j = await call(`${api(id)}:getByDataFilter?fields=${encodeURIComponent(`sheets.data.rowData.values(${cellFields})`)}`, { method: 'POST', body: JSON.stringify({ includeGridData: true, dataFilters: [{ gridRange }] }) });
    out.push((j.sheets?.[0]?.data?.[0]?.rowData || []).map((r) => r.values || []));
  }
  return out;
}
/** Applique les modifications en une seule fois : tout passe ou rien ne passe. */
export const writeBatch = (id, requests) => call(`${api(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });

/** Google Sheets partagés avec l'app, du plus récemment modifié au plus ancien. */
export async function listSpreadsheets() {
  const out = []; let pageToken = '';
  do {
    const q = new URLSearchParams({ q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false", fields: 'nextPageToken,files(id,name,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '200',
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(pageToken ? { pageToken } : {}) });
    const j = await call(`https://www.googleapis.com/drive/v3/files?${q}`);
    out.push(...(j.files || [])); pageToken = j.nextPageToken || '';
  } while (pageToken && out.length < 1000);
  return out;
}
