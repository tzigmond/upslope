// Drives a private headless Chrome with a throwaway profile. No packages needed.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
export async function browser() {
  const p = spawn(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'upslope-')),
    '--no-first-run',
    '--hide-scrollbars',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    'about:blank',
  ]);
  const ws = await new Promise((ok, no) => {
    let s = '';
    p.stderr.on('data', d => {
      s += d;
      const m = s.match(/ws:\/\/\S+/);
      if (m) ok(m[0]);
    });
    setTimeout(() => no(new Error('no chrome ' + s)), 15000).unref();
  });
  const s = new WebSocket(ws);
  await new Promise(r => (s.onopen = r));
  let id = 0;
  const wait = new Map(),
    logs = [];
  s.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const [ok, no] = wait.get(m.id);
      wait.delete(m.id);
      m.error ? no(new Error(m.error.message)) : ok(m.result);
    } else if (m.method === 'Runtime.exceptionThrown')
      logs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type))
      logs.push(
        m.params.args
          .map(a => a.value ?? a.description)
          .join(' ')
          .slice(0, 300),
      );
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, no) => {
      wait.set(++id, [ok, no]);
      s.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    logs,
    close: async () => {
      try {
        await send('Browser.close');
      } catch {}
    },
    async page(w, h, scale = 1, mobile = false) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' }),
        { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const c = (m, p) => send(m, p, sessionId);
      await c('Runtime.enable');
      await c('Page.enable');
      await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile });
      return {
        cmd: c,
        go: url => c('Page.navigate', { url }),
        eval: async x => {
          const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
          return r.result.value;
        },
        until: async (x, ms = 25000) => {
          const t = Date.now();
          while (Date.now() - t < ms) {
            if (
              await c('Runtime.evaluate', { expression: x, returnByValue: true })
                .then(r => r.result.value)
                .catch(() => 0)
            )
              return Date.now() - t;
            await new Promise(r => setTimeout(r, 150));
          }
          return -1;
        },
        shot: async (f, o = {}) =>
          writeFileSync(f, Buffer.from((await c('Page.captureScreenshot', { format: 'png', ...o })).data, 'base64')),
      };
    },
  };
}

// A small web server for this folder, stopped again when the script is done. Python's
// built-in one drops files when several browsers load at once, which broke tests at random.
const KINDS = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};
export async function serve(port = 8123) {
  const root = resolve('.');
  const s = createServer(async (ask, answer) => {
    try {
      const path = decodeURIComponent(new URL(ask.url, 'http://localhost').pathname);
      const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
      if (!file.startsWith(root + sep)) throw new Error('outside this folder');
      const body = await readFile(file);
      answer.writeHead(200, { 'Content-Type': KINDS[file.split('.').pop()] || 'application/octet-stream' }).end(body);
    } catch {
      answer.writeHead(404).end();
    }
  });
  await new Promise((ok, no) => s.once('error', no).listen(port, '127.0.0.1', ok));
  return {
    url: `http://localhost:${port}/`,
    stop: () => {
      s.close();
      s.closeAllConnections();
    },
  };
}
