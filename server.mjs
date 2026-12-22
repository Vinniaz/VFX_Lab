// VfxLab local server: serves the showcase and lets the page save reviews, captures and look/camera.
// Run: node VfxLab/server.mjs   (or VfxLab/start.cmd)  ->  http://127.0.0.1:5178
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(ROOT, 'effects');
const PORT = Number(process.env.PORT) || 5178;
const ID = /^[A-Za-z0-9_-]+$/;
const FILE = /^[A-Za-z0-9_.-]+\.png$/;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
};

const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n', 'utf8');
const mtimeOf = dir => ['effect.js', 'meta.json'].reduce((m, f) => {
  try { return Math.max(m, fs.statSync(path.join(dir, f)).mtimeMs); } catch { return m; }
}, 0);

function listEffects() {
  if (!fs.existsSync(FX)) return [];
  return fs.readdirSync(FX, { withFileTypes: true })
    .filter(d => d.isDirectory() && ID.test(d.name))
    .map(d => {
      const dir = path.join(FX, d.name);
      const meta = readJson(path.join(dir, 'meta.json'));
      if (!meta) return null;
      const review = readJson(path.join(dir, 'review.json'), { entries: [] });
      return {
        ...meta, id: d.name, review,
        hasThumb: fs.existsSync(path.join(dir, 'thumb.png')),
        mtime: mtimeOf(dir),
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(b.updated || b.created || '').localeCompare(String(a.updated || a.created || '')));
}

// effects/index.json = the same list, for the static (GitHub Pages) build. Rewritten on start and after every change.
function writeIndex() {
  try { fs.writeFileSync(path.join(FX, 'index.json'), JSON.stringify(listEffects(), null, 1) + '\n'); } catch (e) { console.error('index.json:', e.message); }
}

function body(req, limit = 40e6) {
  return new Promise((res, rej) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { rej(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => res(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rej);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const today = () => new Date().toISOString().slice(0, 10);
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api, effects, id, action
  if (parts[1] !== 'effects') return send(res, 404, { error: 'not found' });
  if (parts.length === 2 && req.method === 'GET') return send(res, 200, listEffects());
  const id = parts[2];
  if (!ID.test(id || '')) return send(res, 400, { error: 'bad id' });
  const dir = path.join(FX, id);
  if (!fs.existsSync(dir)) return send(res, 404, { error: 'no effect' });
  const action = parts[3];
  const metaPath = path.join(dir, 'meta.json');

  if (action === 'mtime' && req.method === 'GET') return send(res, 200, { mtime: mtimeOf(dir) });

  if (action === 'review' && req.method === 'POST') {
    const b = JSON.parse(await body(req));
    const kind = b.action === 'approve' ? 'approve' : 'changes';
    const reviewPath = path.join(dir, 'review.json');
    const review = readJson(reviewPath, { entries: [] });
    review.entries.push({
      at: stamp(), action: kind, name: String(b.name || '').slice(0, 200),
      notes: String(b.notes || '').slice(0, 20000), tune: b.tune || {}, time: b.time ?? null,
    });
    review.status = kind === 'approve' ? 'approved' : 'changes';
    review.handled = false;
    writeJson(reviewPath, review);
    const meta = readJson(metaPath, {});
    meta.status = review.status;
    if (kind === 'approve' && b.name) meta.name = String(b.name).slice(0, 200);
    meta.updated = today();
    writeJson(metaPath, meta);
    writeIndex();
    return send(res, 200, { ok: true, status: review.status });
  }

  if (action === 'delete' && req.method === 'POST') {
    // Never hard-delete: move to VfxLab/_trash/<id>_<stamp>/ (restore by moving the folder back into effects/).
    const trash = path.join(ROOT, '_trash');
    fs.mkdirSync(trash, { recursive: true });
    const dest = path.join(trash, `${id}_${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.renameSync(dir, dest);
    writeIndex();
    return send(res, 200, { ok: true, path: dest });
  }

  if (action === 'meta' && req.method === 'POST') {
    const b = JSON.parse(await body(req));
    const meta = readJson(metaPath, {});
    for (const k of ['look', 'camera', 'thumbTime']) if (k in b) meta[k] = b[k];
    writeJson(metaPath, meta);
    writeIndex();
    return send(res, 200, { ok: true });
  }

  if (action === 'capture' && req.method === 'POST') {
    const name = url.searchParams.get('name') || `shot_${Date.now()}.png`;
    if (!FILE.test(name)) return send(res, 400, { error: 'bad name' });
    const data = (await body(req)).replace(/^data:image\/png;base64,/, '');
    const out = name === 'thumb.png' ? path.join(dir, name) : path.join(dir, 'captures', name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    if (name === 'thumb.png') writeIndex();
    return send(res, 200, { ok: true, path: out });
  }
  return send(res, 404, { error: 'not found' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && type.startsWith('video/')) { // seeking in <video> needs range requests
      const [s, e] = range.replace('bytes=', '').split('-');
      const start = Number(s) || 0, end = e ? Number(e) : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    serveStatic(req, res, url);
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
}).listen(PORT, '127.0.0.1', () => { writeIndex(); console.log(`VfxLab: http://127.0.0.1:${PORT}`); });

// also: node server.mjs --index  -> only rewrite effects/index.json and exit
if (process.argv.includes('--index')) { writeIndex(); process.exit(0); }
