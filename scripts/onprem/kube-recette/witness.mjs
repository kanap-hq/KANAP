// The witness of the upgrade test of kube-recette.sh: a task with an attachment of about 5 MB,
// written on the previous version, then read back after the upgrade and after the rollback.
//
//   node witness.mjs write <state file>   creates the task and its attachment, notes them in the file
//   node witness.mjs read <state file>    downloads the attachment and compares its SHA-256
//
// KANAP_URL, KANAP_EMAIL, KANAP_PASSWORD: the address and the administrator account.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [mode, stateFile] = process.argv.slice(2);
const { KANAP_URL: url, KANAP_EMAIL: email, KANAP_PASSWORD: password } = process.env;
if (!['write', 'read'].includes(mode) || !stateFile || !url || !email || !password) {
  console.error('usage: KANAP_URL=... KANAP_EMAIL=... KANAP_PASSWORD=... node witness.mjs write|read <state file>');
  process.exit(2);
}

async function call(method, path, { token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method !== 'GET') headers.Origin = url;
  let body = form;
  if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(`${url}/api${path}`, { method, headers, body });
  if (!res.ok) throw new Error(`${method} /api${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res;
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

async function main() {
  const { access_token: token } = await (await call('POST', '/auth/login', { json: { email, password } })).json();
  if (mode === 'write') {
    // Text, which every attachment check accepts, and above the 1 MB that ingress-nginx lets
    // through by default: the upload proves the body size annotation of the ingress.
    const content = Buffer.from(randomBytes(3_900_000).toString('base64'));
    const task = await (await call('POST', '/tasks/standalone', { token, json: { title: 'Upgrade witness' } })).json();
    const form = new FormData();
    form.append('file', new Blob([content], { type: 'text/plain' }), 'witness.txt');
    const attachment = await (await call('POST', `/tasks/${task.id}/attachments`, { token, form })).json();
    const state = { task: `T-${task.item_number}`, attachmentId: attachment.id, bytes: content.length, sha256: sha256(content) };
    writeFileSync(stateFile, JSON.stringify(state));
    console.log(`${state.task}: witness.txt attached, ${state.bytes} bytes, SHA-256 ${state.sha256}`);
  } else {
    const state = JSON.parse(readFileSync(stateFile, 'utf8'));
    const content = Buffer.from(await (await call('GET', `/tasks/attachments/${state.attachmentId}`, { token })).arrayBuffer());
    if (sha256(content) !== state.sha256) {
      throw new Error(`${state.task}: witness.txt read back with ${content.length} bytes and SHA-256 ${sha256(content)}, expected ${state.bytes} bytes and ${state.sha256}`);
    }
    console.log(`${state.task}: witness.txt read back, ${content.length} bytes, same SHA-256`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
