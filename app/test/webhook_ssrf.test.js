// Measures: whether sendWebhookNotification follows redirects or returns remote response bodies to the caller.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apprankly-webhook-'));
process.env.DATA_DIR = tmpRoot;
process.env.DB_PATH = path.join(tmpRoot, 'database.sqlite');

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
});

async function run() {
  console.log('Testing webhook sender SSRF hardening...');
  const { sendWebhookNotification } = require('../lib/notifier');

  let internalHits = 0;
  const internal = await listen((req, res) => { internalHits++; res.end('{"secret":"INTERNAL-ONLY"}'); });
  const redirector = await listen((req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${internal.address().port}/latest/meta-data` });
    res.end();
  });
  let received = null;
  const hook = await listen((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { received = JSON.parse(body); res.end('{"echo":"REMOTE-BODY"}'); });
  });
  const failing = await listen((req, res) => { res.writeHead(500); res.end('{"detail":"REMOTE-ERROR-BODY"}'); });

  try {
    // 1. Normal delivery still works, body not passed back
    const ok = await sendWebhookNotification({ title: 'T', message: 'M', webhookUrl: `http://127.0.0.1:${hook.address().port}/hook` });
    assert.strictEqual(ok.success, true);
    assert.strictEqual(ok.status, 200);
    assert(received && received.message === 'M', 'Webhook payload must arrive');
    assert(!JSON.stringify(ok).includes('REMOTE-BODY'), 'Response body must not be returned');
    console.log('✓ Delivery works and returns only the status');

    // 2. Redirects are not followed
    const redirected = await sendWebhookNotification({ message: 'M', webhookUrl: `http://127.0.0.1:${redirector.address().port}/hook` });
    assert.strictEqual(redirected.success, false);
    assert.strictEqual(internalHits, 0, 'Redirect target must not be contacted');
    assert(!JSON.stringify(redirected).includes('INTERNAL-ONLY'));
    console.log('✓ Redirect not followed, internal target not contacted');

    // 3. Error bodies are not returned
    const failed = await sendWebhookNotification({ message: 'M', webhookUrl: `http://127.0.0.1:${failing.address().port}/hook` });
    assert.strictEqual(failed.success, false);
    assert.strictEqual(failed.error, 'HTTP 500');
    console.log('✓ Error response returns only the status code');

    // 4. Non-http schemes are rejected
    for (const url of ['file:///etc/passwd', 'ftp://127.0.0.1/', 'not a url']) {
      const r = await sendWebhookNotification({ message: 'M', webhookUrl: url });
      assert.strictEqual(r.success, false, `${url} must be rejected`);
    }
    console.log('✓ Non-http(s) URLs rejected');

    console.log('All webhook SSRF tests passed!');
  } finally {
    [internal, redirector, hook, failing].forEach((s) => s.close());
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
