// ZAHU DJ — proceso principal (Electron)
const { app, BrowserWindow, protocol, ipcMain, dialog, shell, session, Menu, powerSaveBlocker, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const os = require('os');

// En Mac, las apps abiertas desde el Finder no ven Homebrew: lo añadimos al PATH
if (process.platform === 'darwin') {
  process.env.PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH || '/usr/bin:/bin'].join(':');
}
const expandHome = (p) => (p && p.startsWith('~')) ? path.join(os.homedir(), p.slice(1)) : p;

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([{
  scheme: 'zahu',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);

const MEDIA_EXT = new Set(['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'aif', 'aiff', 'wma',
  'mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi', 'ogv']);
const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  png: 'image/png', svg: 'image/svg+xml', json: 'application/json', lrc: 'text/plain; charset=utf-8',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff', wma: 'audio/x-ms-wma',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', ogv: 'video/ogg'
};
const extOf = p => path.extname(p).slice(1).toLowerCase();
// Estabilidad: que el audio, el vídeo y los temporizadores no se frenen con la ventana en segundo plano
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Una sola copia abierta (dos a la vez se pelearían por la tarjeta de sonido)
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
// Carpetas propias en Documentos: Letras, Sesiones, Karaoke
const zahuDir = sub => { const d = path.join(app.getPath('documents'), 'ZAHU DJ', sub || ''); fs.mkdirSync(d, { recursive: true }); return d; };
const winFile = () => path.join(app.getPath('userData'), 'ventana.json');
const APP_DIR = path.join(__dirname, 'app');
const cacheDir = () => { const d = path.join(app.getPath('userData'), 'cache'); fs.mkdirSync(d, { recursive: true }); return d; };

// Sirve un archivo con soporte de Range (necesario para avanzar/retroceder en vídeos)
async function serveFile(p, req) {
  let st;
  try { st = await fsp.stat(p); } catch { return new Response('No encontrado', { status: 404 }); }
  if (!st.isFile()) return new Response('No es un archivo', { status: 404 });
  const type = MIME[extOf(p)] || 'application/octet-stream';
  const size = st.size;
  const range = req.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
    let start, end;
    if (m[1] === '' && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1] || 0); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const stream = fs.createReadStream(p, { start, end });
    return new Response(Readable.toWeb(stream), {
      status: 206,
      headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(p)), {
    status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' }
  });
}

function registerProtocol() {
  protocol.handle('zahu', (req) => {
    const u = new URL(req.url);
    if (u.pathname === '/media') return serveFile(u.searchParams.get('p') || '', req);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const full = path.normalize(path.join(APP_DIR, rel));
    if (!full.startsWith(APP_DIR)) return new Response('Prohibido', { status: 403 });
    return serveFile(full, req);
  });
}

// ---------- Biblioteca
let scanCount = 0;
async function scan(dir, depth = 0) {
  const node = { name: path.basename(dir) || dir, path: dir, dirs: [], files: [] };
  if (depth > 8 || scanCount > 60000) return node;
  let ents, dmt = 0;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return node; }
  try { dmt = (await fsp.stat(dir)).mtimeMs; } catch { }
  node.mtime = dmt;
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const sub = await scan(p, depth + 1);
      if (sub.files.length || sub.dirs.length) node.dirs.push(sub);
    } else if (MEDIA_EXT.has(extOf(e.name))) {
      try {
        const st = await fsp.stat(p);
        node.files.push({ name: e.name, path: p, size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs || st.ctimeMs, dmtime: dmt });
        scanCount++;
      } catch { /* ignorar */ }
    }
  }
  node.dirs.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return node;
}

// ---------- Procesos de IA (Python: demucs / whisper)
const jobs = new Map();
function runPy(cmd, args, job, onLine) {
  return new Promise((resolve, reject) => {
    let pr;
    try {
      pr = spawn(expandHome(cmd), args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    } catch (e) { reject(e); return; }
    if (job) jobs.set(job, pr);
    // los trabajos en segundo plano (bg…) van con prioridad baja para no quitarle CPU a la música
    if (job && /^bg/.test(job)) { try { os.setPriority(pr.pid, 15); } catch { } }
    let log = '';
    const onData = d => {
      const s = d.toString();
      log = (log + s).slice(-12000);
      s.split(/[\r\n]+/).forEach(l => l && onLine && onLine(l));
    };
    pr.stdout.on('data', onData);
    pr.stderr.on('data', onData);
    pr.on('error', e => { jobs.delete(job); reject(new Error(`No se pudo ejecutar "${cmd}": ${e.message}`)); });
    pr.on('close', code => {
      jobs.delete(job);
      if (code === 0) resolve(log); else reject(new Error(log.slice(-1500) || `El proceso terminó con código ${code}`));
    });
  });
}
const hashOf = (s) => crypto.createHash('md5').update(s).digest('hex').slice(0, 12);

function setupIpc() {
  ipcMain.handle('pick-folders', async () => {
    const r = await dialog.showOpenDialog({ title: 'Añadir carpetas a la biblioteca', properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('pick-files', async (_e, lrc) => {
    const filters = lrc ? [{ name: 'Letras LRC', extensions: ['lrc', 'txt'] }]
      : [{ name: 'Audio y vídeo', extensions: [...MEDIA_EXT] }];
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters });
    if (r.canceled) return [];
    const out = [];
    for (const p of r.filePaths) {
      try { const st = await fsp.stat(p), ds = await fsp.stat(path.dirname(p)); out.push({ name: path.basename(p), path: p, size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs, dmtime: ds.mtimeMs }); } catch { }
    }
    return out;
  });
  ipcMain.handle('scan-folder', async (_e, p) => { scanCount = 0; return scan(p); });
  ipcMain.handle('stat', async (_e, p) => {
    try { const st = await fsp.stat(p); let dm = 0; try { dm = (await fsp.stat(path.dirname(p))).mtimeMs; } catch { } return { isDir: st.isDirectory(), size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs, dmtime: dm, name: path.basename(p) }; }
    catch { return null; }
  });
  ipcMain.handle('read-text', async (_e, p) => { try { return await fsp.readFile(p, 'utf8'); } catch { return null; } });
  ipcMain.handle('write-text', async (_e, p, s) => { try { await fsp.writeFile(p, s, 'utf8'); return true; } catch { return false; } });
  ipcMain.handle('write-file', async (_e, p, buf) => { try { await fsp.writeFile(p, Buffer.from(buf)); return true; } catch { return false; } });
  ipcMain.handle('append-file', async (_e, p, buf) => { try { await fsp.appendFile(p, Buffer.from(buf)); return true; } catch { return false; } });
  ipcMain.handle('save-dialog', async (_e, name, filters) => {
    const r = await dialog.showSaveDialog({ defaultPath: path.join(app.getPath('music'), name), filters: filters || [] });
    return r.canceled ? null : r.filePath;
  });
  ipcMain.handle('show-item', (_e, p) => { shell.showItemInFolder(p); return true; });

  ipcMain.handle('ai-check', async (_e, py) => {
    const res = { python: false, demucs: false, whisper: false, ffmpeg: false, msg: '' };
    try {
      const out = await runPy(py, ['-c', 'import importlib.util as u;print("ZAHU", bool(u.find_spec("demucs")), bool(u.find_spec("whisper")))']);
      res.python = true;
      const m = /ZAHU (\w+) (\w+)/.exec(out);
      if (m) { res.demucs = m[1] === 'True'; res.whisper = m[2] === 'True'; }
    } catch (e) { res.msg = e.message; }
    try { await runPy('ffmpeg', ['-version']); res.ffmpeg = true; } catch { }
    return res;
  });

  ipcMain.handle('ai-separate', async (e, file, py, job, opts) => {
    opts = opts || {};
    const model = /^[\w-]+$/.test(opts.model || '') ? opts.model : 'htdemucs_ft';
    const st = await fsp.stat(file);
    const out = path.join(cacheDir(), 'stems', hashOf(file + st.mtimeMs));
    const dir = path.join(out, model, path.parse(file).name);
    const names = model === 'htdemucs_6s' ? ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'] : ['vocals', 'drums', 'bass', 'other'];
    const at = d => Object.fromEntries(names.map(n => [n, path.join(d, n + '.wav')]));
    const ok = d => names.every(n => fs.existsSync(path.join(d, n + '.wav')));
    const clean = path.join(dir, 'limpio');
    if (opts.clean !== false && ok(clean)) return at(clean);
    if (!ok(dir)) {
      e.sender.send('ai-progress', { job, pct: 0, msg: 'Cargando modelo de separación' + (model === 'htdemucs_ft' ? ' de alta calidad (la primera vez lo descarga)…' : '…') });
      // htdemucs_ft hace 4 pasadas (una por pista); se muestra el avance total
      let pass = 0, last = 0;
      await runPy(py, ['-m', 'demucs', '-n', model, '--shifts', String(opts.shifts || 1), '--overlap', String(Math.min(0.9, Math.max(0.1, Number(opts.overlap) || 0.25))), '-o', out, file], job, l => {
        const m = /(\d{1,3})%\|/.exec(l);
        if (m) {
          const v = Number(m[1]); if (v < last) pass++; last = v;
          const parts = model === 'htdemucs_ft' ? 4 : 1, pct = Math.min(99, Math.round(((Math.min(pass, parts - 1) + v / 100) / parts) * (opts.clean === false ? 100 : 85)));
          e.sender.send('ai-progress', { job, pct, msg: 'Separando voz e instrumentos…' });
        }
      });
      if (!ok(dir)) throw new Error('Demucs terminó pero no se encontraron las pistas separadas.');
    }
    if (opts.clean === false) return at(dir);
    try {
      const scr = path.join(cacheDir(), 'limpiar_stems.py');
      await fsp.writeFile(scr, await fsp.readFile(path.join(__dirname, 'limpiar_stems.py')));
      e.sender.send('ai-progress', { job, pct: 86, msg: 'Limpiando restos de voz y ruidos de la IA…' });
      await runPy(py, [scr, dir, clean, String(opts.strength ?? 0.6)], job, l => {
        const m = /ZAHU-PCT (\d+)/.exec(l);
        if (m) e.sender.send('ai-progress', { job, pct: 86 + Math.round(Number(m[1]) * 0.13), msg: 'Limpiando restos de voz y ruidos de la IA…' });
      });
      if (ok(clean)) return at(clean);
    } catch (err) { console.warn('Limpieza no disponible:', err.message); }
    return at(dir);
  });

  ipcMain.handle('ai-lyrics', async (e, file, opts, job) => {
    const out = path.join(cacheDir(), 'lyrics', hashOf(file + Date.now()));
    fs.mkdirSync(out, { recursive: true });
    const args = ['-m', 'whisper', file, '--model', opts.model || 'small', '--word_timestamps', 'True',
      '--output_format', 'json', '--output_dir', out, '--verbose', 'False'];
    if (opts.lang) args.push('--language', opts.lang);
    e.sender.send('ai-progress', { job, pct: 0, msg: 'Cargando modelo de transcripción…' });
    const onL = l => {
      const m = /(\d{1,3})%\|/.exec(l);
      if (m) e.sender.send('ai-progress', { job, pct: Number(m[1]), msg: 'Transcribiendo letra…' });
    };
    // opciones para canciones: sin arrastrar el texto anterior (evita repeticiones) y sin inventar en silencios
    const extra = ['--condition_on_previous_text', 'False', '--hallucination_silence_threshold', '2'];
    try { await runPy(opts.py, args.concat(extra), job, onL); }
    catch (err) { if (/unrecognized arguments|invalid choice/i.test(err.message)) await runPy(opts.py, args, job, onL); else throw err; }
    const jf = path.join(out, path.parse(file).name + '.json');
    return JSON.parse(await fsp.readFile(jf, 'utf8'));
  });

  // Instala la IA en un entorno propio (~/zahu-ia) para no tocar el Python del sistema
  ipcMain.handle('ai-install', async (e, py, job) => {
    const venv = path.join(os.homedir(), 'zahu-ia');
    const vpy = process.platform === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
    const send = (pct, msg) => e.sender.send('ai-progress', { job, pct, msg });
    let base = py && !py.includes('zahu-ia') ? py : (process.platform === 'win32' ? 'python' : 'python3');
    if (process.platform === 'darwin') for (const c of ['/opt/homebrew/bin/python3.12', '/opt/homebrew/bin/python3.11', '/usr/local/bin/python3.12', '/usr/local/bin/python3.11']) if (fs.existsSync(c)) { base = c; break; }
    if (!fs.existsSync(vpy)) { send(2, 'Creando el entorno zahu-ia…'); await runPy(base, ['-m', 'venv', venv], job); }
    send(5, 'Actualizando pip…'); await runPy(vpy, ['-m', 'pip', 'install', '--upgrade', 'pip'], job);
    let n = 5;
    await runPy(vpy, ['-m', 'pip', 'install', 'demucs', 'openai-whisper', 'soundfile'], job, l => {
      if (/^(Collecting|Downloading|Installing)/.test(l)) { n = Math.min(97, n + 1); send(n, 'Instalando: ' + l.slice(0, 60)); }
    });
    return vpy;
  });
  ipcMain.handle('app-version', () => app.getVersion());
  // no dejar que el ordenador entre en reposo mientras suena
  let psb = -1, psbType = '';
  ipcMain.handle('keep-awake', (_e, on, display) => {
    const t = display ? 'prevent-display-sleep' : 'prevent-app-suspension';
    if (on && psb >= 0 && psbType === t) return true;
    if (psb >= 0) { try { powerSaveBlocker.stop(psb); } catch { } psb = -1; }
    if (on) { psb = powerSaveBlocker.start(t); psbType = t; }
    return true;
  });
  // uso de CPU (todo el equipo y la propia app)
  let cpuPrev = os.cpus().map(c => c.times);
  ipcMain.handle('cpu', () => {
    const cur = os.cpus().map(c => c.times); let idle = 0, tot = 0;
    cur.forEach((t, i) => { const p = cpuPrev[i] || t; const d = k => t[k] - p[k]; const all = d('user') + d('nice') + d('sys') + d('idle') + d('irq'); tot += all; idle += d('idle'); });
    cpuPrev = cur; const sys = tot ? Math.round(100 * (1 - idle / tot)) : 0;
    let appPct = 0; try { appPct = app.getAppMetrics().reduce((a, m) => a + (m.cpu ? m.cpu.percentCPUUsage : 0), 0) / os.cpus().length; } catch { }
    return { sys, app: Math.round(appPct) };
  });
  ipcMain.handle('zahu-dir', (_e, sub) => zahuDir(sub));
  ipcMain.handle('list-files', async (_e, dir, ext) => { try { const ns = await fsp.readdir(dir); const out = []; for (const n of ns) { if (ext && !n.toLowerCase().endsWith(ext)) continue; const p = path.join(dir, n); try { const st = await fsp.stat(p); if (st.isFile()) out.push({ name: n, path: p, mtime: st.mtimeMs, size: st.size }); } catch { } } return out.sort((a, b) => b.mtime - a.mtime); } catch { return []; } });
  ipcMain.handle('delete-file', async (_e, p) => { try { await fsp.unlink(p); return true; } catch { return false; } });
  ipcMain.handle('arch-info', () => ({ arch: process.arch, rosetta: !!app.runningUnderARM64Translation, platform: process.platform }));
  ipcMain.on('close-ack', e => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w._ackT) { clearTimeout(w._ackT); w._ackT = null; } });
  ipcMain.on('close-answer', (e, ok) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w) return; w._asking = false; if (ok) { w._okClose = true; w.close(); } });
  ipcMain.handle('write-tags', async (_e, file, tags) => { try { return await writeTags(file, tags); } catch (err) { return { ok: false, error: String(err && err.message || err) }; } });
  ipcMain.handle('set-icon', (e, dataURL) => { try { const img = nativeImage.createFromDataURL(dataURL); try { fs.writeFileSync(path.join(app.getPath('userData'), 'icono.png'), img.toPNG()); } catch { } const w = BrowserWindow.fromWebContents(e.sender); if (w && process.platform !== 'darwin') w.setIcon(img); if (process.platform === 'darwin' && app.dock) app.dock.setIcon(img); return true; } catch { return false; } });
  ipcMain.handle('factory-reset', async () => { for (const f of ['ventana.json', 'actualizaciones.json']) { try { fs.unlinkSync(path.join(app.getPath('userData'), f)); } catch { } } return true; });
  ipcMain.handle('update-mode', (_e, auto) => { const st = updState(); st.auto = !!auto; saveUpdState(st); return true; });
  ipcMain.handle('update-install-now', () => { if (pendingUpd) { const p = pendingUpd; pendingUpd = null; installNow(p, true); } return true; });
  // vídeo de karaoke: convertir a MP4 si el equipo tiene ffmpeg
  ipcMain.handle('to-mp4', async (_e, src, dst) => {
    const cands = ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', path.join(os.homedir(), 'zahu-ia', process.platform === 'win32' ? 'Scripts' : 'bin', 'ffmpeg')];
    for (const ff of cands) {
      const ok = await new Promise(res => { const p = spawn(ff, ['-y', '-i', src, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', dst], { windowsHide: true }); p.on('error', () => res(false)); p.on('close', c => res(c === 0)); });
      if (ok) { try { await fsp.unlink(src); } catch { } return true; }
    }
    return false;
  });
  ipcMain.handle('update-check', e => checkUpdates(BrowserWindow.fromWebContents(e.sender), true));
  ipcMain.handle('ai-cancel', (_e, job) => { const p = jobs.get(job); if (p) p.kill(); return !!p; });
}

// ---------- Actualizaciones: avisa cuando hay una versión nueva en GitHub
const https = require('https');
const REPO = 'Bandoler0o/zahu-dj';
const updState = () => { try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'actualizaciones.json'), 'utf8')); } catch { return {}; } };
const saveUpdState = s => { try { fs.writeFileSync(path.join(app.getPath('userData'), 'actualizaciones.json'), JSON.stringify(s)); } catch { } };
const verNum = v => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
const isNewer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
function httpGet(url, hops = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'ZAHU-DJ/' + app.getVersion(), Accept: 'application/vnd.github+json, application/octet-stream' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) { res.resume(); resolve(httpGet(new URL(res.headers.location, url).toString(), hops + 1)); return; }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('El servidor respondió ' + res.statusCode)); return; }
      resolve(res);
    });
    req.on('error', reject); req.setTimeout(30000, () => req.destroy(new Error('Sin respuesta del servidor')));
  });
}
async function getJSON(url) { const res = await httpGet(url); let s = ''; res.setEncoding('utf8'); for await (const c of res) s += c; return JSON.parse(s); }
async function downloadTo(url, dest, onPct) {
  const res = await httpGet(url), total = Number(res.headers['content-length']) || 0, tmp = dest + '.part';
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tmp); let got = 0, last = -1;
    res.on('data', c => { got += c.length; const p = total ? Math.floor(got / total * 100) : 0; if (p !== last) { last = p; onPct(p); } });
    res.on('error', reject); out.on('error', reject); out.on('finish', resolve); res.pipe(out);
  });
  await fsp.rename(tmp, dest);
}
const installKind = () => process.platform === 'win32' ? (process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'instalador') : process.platform === 'darwin' ? 'mac' : null;
function assetFor(rel, kind) {
  const re = kind === 'instalador' ? /Instalador.*\.exe$/i : kind === 'portable' ? /Portable.*\.exe$/i : new RegExp('-' + (app.runningUnderARM64Translation ? 'arm64' : process.arch) + '\\.dmg$', 'i');
  return (rel.assets || []).find(a => re.test(a.name));
}
// Mac: sustituir la app por la nueva sin certificado de Apple (copia directa en Aplicaciones)
function macBundle() {
  if (process.platform !== 'darwin') return null;
  const b = path.resolve(process.execPath, '..', '..', '..');
  if (!/\.app$/.test(b) || b.startsWith('/Volumes/') || b.includes('/AppTranslocation/')) return null;
  try { fs.accessSync(path.dirname(b), fs.constants.W_OK); fs.accessSync(b, fs.constants.W_OK); return b; } catch { return null; }
}
async function macReplace(dmg, reopen = true) {
  const b = macBundle(); if (!b) throw new Error('La app no está en una carpeta donde se pueda sustituir (debe estar en Aplicaciones).');
  const work = path.join(app.getPath('temp'), 'zahu-dj-act-' + Date.now()), mnt = path.join(work, 'disco');
  fs.mkdirSync(mnt, { recursive: true });
  await new Promise((res, rej) => { const p = spawn('/usr/bin/hdiutil', ['attach', '-nobrowse', '-noautoopen', '-noverify', '-mountpoint', mnt, dmg]); let err = ''; p.stderr.on('data', d => err += d); p.on('error', rej); p.on('close', c => c === 0 ? res() : rej(new Error('No se pudo abrir el .dmg: ' + err.slice(-300)))); });
  const nw = fs.readdirSync(mnt).find(n => /\.app$/.test(n));
  if (!nw) throw new Error('El .dmg no contiene la aplicación.');
  const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
  const src = path.join(mnt, nw), old = b + '.anterior', log = path.join(work, 'registro.txt');
  const sh = `#!/bin/bash
exec >${q(log)} 2>&1
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
sleep 0.5
rm -rf ${q(old)}
if mv ${q(b)} ${q(old)} && /usr/bin/ditto ${q(src)} ${q(b)}; then
  rm -rf ${q(old)}
else
  rm -rf ${q(b)}; mv ${q(old)} ${q(b)}
fi
/usr/bin/xattr -dr com.apple.quarantine ${q(b)} 2>/dev/null
/usr/bin/hdiutil detach ${q(mnt)} -quiet -force
${reopen ? '/usr/bin/open ' + q(b) : ''}
`;
  const scr = path.join(work, 'actualizar.sh');
  fs.writeFileSync(scr, sh, { mode: 0o755 });
  spawn('/bin/bash', [scr], { detached: true, stdio: 'ignore' }).unref();
}
let updBusy = false, pendingUpd = null;
function installNow(p, reopen) {
  quittingForUpdate = true;
  try {
    if (p.kind === 'instalador') spawn(p.dest, reopen ? [] : ['/S'], { detached: true, stdio: 'ignore' }).unref();
    else if (p.kind === 'mac') macReplace(p.dest, reopen).catch(() => { });
    if (reopen) setTimeout(() => app.quit(), 400);
  } catch { }
}
let quittingForUpdate = false;
app.on('before-quit', () => { if (pendingUpd) { const p = pendingUpd; pendingUpd = null; installNow(p, false); } });
async function checkUpdates(win, manual) {
  const kind = installKind();
  if (!kind || updBusy || (!app.isPackaged && !manual)) return { ok: false, msg: 'Las actualizaciones solo funcionan en la app instalada.' };
  updBusy = true;
  try {
    const say = (type, message, detail) => manual && dialog.showMessageBox(win, { type, title: 'Actualizaciones de ZAHU DJ', message, detail });
    let rel;
    try { rel = await getJSON(`https://api.github.com/repos/${REPO}/releases/latest`); }
    catch (e) { await say('warning', 'No se pudo comprobar si hay versión nueva.', 'Revisa la conexión a internet. (' + e.message + ')'); return { ok: false }; }
    const cur = app.getVersion(), ver = String(rel.tag_name || '').replace(/^v/i, '');
    if (!isNewer(ver, cur)) { await say('info', `Ya tienes la última versión (${cur}).`); return { ok: true, latest: true }; }
    const asset = assetFor(rel, kind);
    if (!asset) { await say('info', `La versión ${ver} se está preparando.`, 'Vuelve a comprobarlo en unos minutos.'); return { ok: true }; }
    const st = updState(); if (!manual && st.skip === ver) return { ok: true };
    if (!manual && st.auto && (kind === 'instalador' || (kind === 'mac' && macBundle()))) {
      const dir = path.join(app.getPath('temp'), 'zahu-dj-actualizacion'); fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, asset.name);
      try { if (!fs.existsSync(dest) || fs.statSync(dest).size !== asset.size) await downloadTo(asset.browser_download_url, dest, () => { }); } catch { return { ok: false }; }
      pendingUpd = { kind, dest, ver };
      if (!win.isDestroyed()) win.webContents.send('update-ready', { ver });
      return { ok: true, pending: true };
    }
    const notes = String(rel.body || '').split(/##\s*Descargas/i)[0].replace(/[#*`|]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1200);
    const how = kind === 'instalador' ? 'Se descargará y se abrirá el instalador. Tus ajustes, listas, sesiones y puntos de entrada y salida se conservan.'
      : kind === 'mac' ? (macBundle() ? 'Se descargará e instalará sola; ZAHU DJ se reiniciará. Tus ajustes y listas se conservan.' : 'Se descargará y se abrirá el .dmg: arrastra ZAHU DJ a Aplicaciones y elige «Reemplazar». (Para que se instale sola, ZAHU DJ tiene que estar en la carpeta Aplicaciones.) Tus ajustes y listas se conservan.')
        : 'Se descargará la nueva versión portable en tu carpeta Descargas.';
    const r = await dialog.showMessageBox(win, { type: 'info', title: 'Actualización de ZAHU DJ', message: `Hay una versión nueva de ZAHU DJ: ${ver}  (tienes la ${cur})`, detail: (notes ? notes + '\n\n' : '') + how, buttons: ['Actualizar ahora', 'Más tarde', 'No avisar de esta versión'], defaultId: 0, cancelId: 1, noLink: true });
    if (r.response === 2) { st.skip = ver; saveUpdState(st); return { ok: true }; }
    if (r.response !== 0) return { ok: true };
    const dir = kind === 'instalador' || (kind === 'mac' && macBundle()) ? path.join(app.getPath('temp'), 'zahu-dj-actualizacion') : app.getPath('downloads');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, asset.name), send = p => { if (!win.isDestroyed()) { win.setProgressBar(p / 100); win.webContents.send('update-progress', { pct: p, ver }); } };
    try { if (!fs.existsSync(dest) || fs.statSync(dest).size !== asset.size) await downloadTo(asset.browser_download_url, dest, send); }
    catch (e) { if (!win.isDestroyed()) win.setProgressBar(-1); await dialog.showMessageBox(win, { type: 'warning', title: 'Actualización', message: 'No se pudo descargar la actualización.', detail: e.message }); return { ok: false }; }
    if (!win.isDestroyed()) { win.setProgressBar(-1); win.webContents.send('update-progress', { pct: 100, ver, done: true }); }
    if (kind === 'instalador') {
      const q = await dialog.showMessageBox(win, { type: 'info', title: 'Actualización lista', message: `ZAHU DJ ${ver} está descargado.`, detail: 'ZAHU DJ se cerrará (guardando todo) y se abrirá el instalador. Sigue los pasos del instalador (se instala encima de la anterior) y al terminar deja marcada la casilla para abrir ZAHU DJ.', buttons: ['Instalar ahora', 'Después'], defaultId: 0, cancelId: 1, noLink: true });
      if (q.response === 0) { spawn(dest, [], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 400); }
      else shell.showItemInFolder(dest);
    } else if (kind === 'mac' && macBundle()) {
      const q = await dialog.showMessageBox(win, { type: 'info', title: 'Actualización lista', message: `ZAHU DJ ${ver} está descargado.`, detail: 'ZAHU DJ se cerrará (guardando todo), se cambiará por la versión nueva y se volverá a abrir solo en unos segundos.', buttons: ['Instalar y reiniciar', 'Después'], defaultId: 0, cancelId: 1, noLink: true });
      if (q.response !== 0) return { ok: true };
      try { await macReplace(dest); setTimeout(() => app.quit(), 300); return { ok: true }; }
      catch (e) { await dialog.showMessageBox(win, { type: 'warning', title: 'Actualización', message: 'No se pudo instalar automáticamente.', detail: e.message + '\n\nSe abrirá el .dmg para instalarla a mano.' }); }
      await shell.openPath(dest);
    } else if (kind === 'mac') {
      await shell.openPath(dest);
      const q = await dialog.showMessageBox(win, { type: 'info', title: 'Actualización lista', message: `Se ha abierto ZAHU DJ ${ver}.`, detail: 'En la ventana que se ha abierto, arrastra ZAHU DJ a la carpeta Aplicaciones y elige «Reemplazar». Para eso, primero cierra esta versión.', buttons: ['Cerrar ZAHU DJ ahora', 'Después'], defaultId: 0, cancelId: 1, noLink: true });
      if (q.response === 0) app.quit();
    } else {
      const q = await dialog.showMessageBox(win, { type: 'info', title: 'Actualización lista', message: `ZAHU DJ ${ver} portable está en Descargas.`, detail: dest + '\n\nA partir de ahora abre ese archivo en lugar de este.', buttons: ['Abrir la nueva y cerrar esta', 'Mostrar en la carpeta'], defaultId: 0, noLink: true });
      if (q.response === 0) { spawn(dest, [], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 400); } else shell.showItemInFolder(dest);
    }
    return { ok: true };
  } finally { updBusy = false; }
}

function createWindow() {
  let wb = {}; try { wb = JSON.parse(fs.readFileSync(winFile(), 'utf8')); } catch { }
  const win = new BrowserWindow({
    width: wb.width || 1480, height: wb.height || 920, x: wb.x, y: wb.y, minWidth: 1100, minHeight: 680,
    backgroundColor: '#0b0d10', title: 'ZAHU DJ',
    icon: (() => { const u = path.join(app.getPath('userData'), 'icono.png'); return fs.existsSync(u) ? nativeImage.createFromPath(u) : path.join(__dirname, 'build', 'icon.png'); })(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: false, backgroundThrottling: false
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1024, height: 576, backgroundColor: '#000000', autoHideMenuBar: true, title: 'ZAHU DJ — Salida de vídeo',
          webPreferences: { backgroundThrottling: false }
        }
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  if (wb.max) win.maximize();
  const saveB = () => { try { if (win.isDestroyed()) return; const b = win.getNormalBounds(); fs.writeFileSync(winFile(), JSON.stringify({ ...b, max: win.isMaximized() })); } catch { } };
  // al cerrar, la interfaz pregunta si guardar la sesión; si no contesta en 2 s se cierra igual
  win.on('close', e => {
    saveB();
    if (win._okClose || quittingForUpdate) return;
    e.preventDefault(); if (win._asking) return; win._asking = true;
    const t = setTimeout(() => { win._okClose = true; if (!win.isDestroyed()) win.close(); }, 2000);
    win._ackT = t; win.webContents.send('ask-close');
  }); win.on('resize', () => { clearTimeout(win._sb); win._sb = setTimeout(saveB, 800); }); win.on('move', () => { clearTimeout(win._sb); win._sb = setTimeout(saveB, 800); });
  // si la interfaz se cae, se vuelve a abrir sola y recupera su estado guardado
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && !win.isDestroyed()) setTimeout(() => { if (!win.isDestroyed()) win.loadURL('zahu://local/index.html'); }, 800); });
  win.loadURL('zahu://local/index.html');
  return win;
}

app.whenReady().then(() => {
  registerProtocol();
  setupIpc();
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'fullscreen', 'speaker-selection', 'clipboard-sanitized-write', 'local-fonts'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['media', 'speaker-selection', 'fullscreen', 'local-fonts'].includes(perm));
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  const win = createWindow();
  setTimeout(() => { if (!win.isDestroyed()) checkUpdates(win, false).catch(() => { }); }, 10000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { for (const p of jobs.values()) p.kill(); app.quit(); });


/* ---------- escribir título y artista en el archivo original ---------- */
// MP3: se reescribe la etiqueta ID3v2.3 conservando la carátula y el resto de datos.
// Otros formatos: se renombra el archivo a «Artista - Título.ext».
function id3Frame(id, text) {
  const body = Buffer.concat([Buffer.from([1]), Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const h = Buffer.alloc(10); h.write(id, 0, 'latin1'); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]);
}
const syncsafe = n => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
async function writeTags(file, tags) {
  const ext = path.extname(file).toLowerCase(), clean = v => String(v || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (ext === '.mp3') {
    const buf = await fs.promises.readFile(file);
    let audio = buf, frames = [];
    if (buf.slice(0, 3).toString('latin1') === 'ID3') {
      const ver = buf[3], size = ((buf[6] & 127) << 21) | ((buf[7] & 127) << 14) | ((buf[8] & 127) << 7) | (buf[9] & 127), end = 10 + size;
      if (ver === 3 || ver === 4) {
        let p = 10; if (buf[5] & 0x40) p += ver === 3 ? 4 + buf.readUInt32BE(10) : ((buf[10] & 127) << 21) | ((buf[11] & 127) << 14) | ((buf[12] & 127) << 7) | (buf[13] & 127);
        while (p + 10 <= end) {
          const id = buf.slice(p, p + 4).toString('latin1'); if (!/^[A-Z0-9]{4}$/.test(id)) break;
          const fs_ = ver === 4 ? ((buf[p + 4] & 127) << 21) | ((buf[p + 5] & 127) << 14) | ((buf[p + 6] & 127) << 7) | (buf[p + 7] & 127) : buf.readUInt32BE(p + 4);
          if (id !== 'TIT2' && id !== 'TPE1' && fs_ > 0) { const h = Buffer.from(buf.slice(p, p + 10)); h.writeUInt32BE(fs_, 4); frames.push(Buffer.concat([h, buf.slice(p + 10, p + 10 + fs_)])); }
          p += 10 + fs_;
        }
      }
      audio = buf.slice(end + ((buf[5] & 0x10) ? 10 : 0));
    }
    if (tags.title) frames.unshift(id3Frame('TIT2', tags.title));
    if (tags.artist) frames.unshift(id3Frame('TPE1', tags.artist));
    const body = Buffer.concat([...frames, Buffer.alloc(1024)]);
    const head = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0]), syncsafe(body.length)]);
    const tmp = file + '.zahu-tmp';
    await fs.promises.writeFile(tmp, Buffer.concat([head, body, audio]));
    await fs.promises.rename(tmp, file);
    return { ok: true, path: file };
  }
  const base = clean(tags.artist ? `${tags.artist} - ${tags.title}` : tags.title); if (!base) return { ok: false, error: 'Nombre vacío' };
  let dst = path.join(path.dirname(file), base + path.extname(file));
  if (dst === file) return { ok: true, path: file };
  if (fs.existsSync(dst)) return { ok: false, error: 'Ya existe un archivo con ese nombre' };
  await fs.promises.rename(file, dst);
  return { ok: true, path: dst, renamed: true };
}
