/* wrangler dev を立てる（試験用）。落として立て直せるように、保存先を決めておく */
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function startRelay(vars = {}) {
  const port = await freePort(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jongen-relay-'));
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  for (const k of Object.keys(env)) if (/^(https?|all)_proxy$/i.test(k)) delete env[k];
  let p = null, log = '';
  const up = async () => {
    log = '';
    p = spawn(process.execPath, [path.join(__dirname, '../node_modules/wrangler/bin/wrangler.js'), 'dev', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', dir,
      ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { cwd: path.join(__dirname, '..'), env, detached: true });
    for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d; });
    for (let i = 0; i < 300; i++) { if (/Ready on/.test(log)) return; if (p.exitCode !== null) break; await sleep(100); }
    throw new Error('中継が起動しない\n' + log);
  };
  const down = async () => { const q = p; if (!q || q.exitCode !== null) return; const gone = new Promise(r => q.once('exit', r)); try { process.kill(-q.pid, 'SIGTERM'); } catch (e) { /* 済み */ } await Promise.race([gone, sleep(5000)]); };
  const stop = () => { try { process.kill(-p.pid, 'SIGTERM'); } catch (e) { /* 済み */ } };
  process.on('exit', stop);
  await up();
  return { port, url: `ws://127.0.0.1:${port}`, log: () => log, stop, restart: async () => { await down(); await up(); }, down, up };
}
module.exports = { startRelay, sleep };
