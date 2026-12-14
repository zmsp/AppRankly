// Measures: HTTP status of admin-only routes for admin, viewer and password-less mode against a real server.js process.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ADMIN_ONLY = [
  ['GET', '/api/config'],
  ['PUT', '/api/config', { config: { probe: true } }],
  ['POST', '/api/test/ai', {}],
  ['POST', '/api/test/git', { remoteUrl: '' }],
  ['POST', '/api/notifications/test-webhook', {}],
  ['POST', '/api/github/repos', { url: '' }],
  ['POST', '/api/notes/setup-git', {}],
];

function startServer(tmpRoot, port) {
  const dataDir = path.join(tmpRoot, 'data');
  fs.mkdirSync(path.join(dataDir, 'config'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'config', 'config.json'), JSON.stringify({ secretKey: 'do-not-leak' }));
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: tmpRoot,
    env: {
      PATH: process.env.PATH,
      HOME: tmpRoot,
      PORT: String(port),
      DATA_DIR: dataDir,
      CONFIG_PATH: path.join(dataDir, 'config', 'config.json'),
      DB_PATH: path.join(tmpRoot, 'database.sqlite'),
      JWT_SECRET: 'test-secret-' + Date.now(),
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  return child;
}

async function waitForServer(base) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) return; } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server.js did not start');
}

async function call(base, method, url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function run() {
  console.log('Testing admin role enforcement on sensitive routes...');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apprankly-roles-'));
  const port = 30000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  const child = startServer(tmpRoot, port);
  try {
    await waitForServer(base);

    // 1. Password-less mode: everything stays reachable
    const open = await call(base, 'GET', '/api/config');
    assert.strictEqual(open.status, 200, 'Without a password GET /api/config must stay reachable');
    console.log('✓ Password-less mode keeps admin routes reachable');

    // 2. Set up admin, create a viewer
    assert.strictEqual((await call(base, 'POST', '/api/auth/setup', { password: 'admin-pass-1', username: 'admin' })).status, 200);
    const adminToken = (await call(base, 'POST', '/api/auth/login', { username: 'admin', password: 'admin-pass-1' })).json.token;
    assert(adminToken, 'admin login must return a token');
    const created = await call(base, 'POST', '/api/team/members', { username: 'viewer1', password: 'viewer-pass-1' }, adminToken);
    assert.strictEqual(created.status, 200, 'admin must be able to create a viewer');
    const viewerLogin = await call(base, 'POST', '/api/auth/login', { username: 'viewer1', password: 'viewer-pass-1' });
    assert.strictEqual(viewerLogin.json.user.role, 'viewer');
    const viewerToken = viewerLogin.json.token;

    // 3. Viewer is denied, admin is not
    for (const [method, url, body] of ADMIN_ONLY) {
      const asViewer = await call(base, method, url, body, viewerToken);
      assert.strictEqual(asViewer.status, 403, `viewer must get 403 for ${method} ${url}, got ${asViewer.status}`);
      assert(!JSON.stringify(asViewer.json || {}).includes('do-not-leak'), `viewer must not see config secrets via ${method} ${url}`);
    }
    console.log(`✓ Viewer gets 403 on ${ADMIN_ONLY.length} of ${ADMIN_ONLY.length} admin-only routes`);

    const adminConfig = await call(base, 'GET', '/api/config', null, adminToken);
    assert.strictEqual(adminConfig.status, 200);
    assert.strictEqual(adminConfig.json.config.secretKey, 'do-not-leak');
    const viewerRead = await call(base, 'GET', '/api/notes', null, viewerToken);
    assert.strictEqual(viewerRead.status, 200, 'viewer must keep read access to normal routes');
    console.log('✓ Admin keeps access, viewer keeps normal read access');

    console.log('All admin role enforcement tests passed!');
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
