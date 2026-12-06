// ZAHU DJ — proceso principal (Electron)
const { app, BrowserWindow, protocol, ipcMain, dialog, shell, session, Menu } = require('electron');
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
    const names = ['vocals', 'drums', 'bass', 'other'];
    const at = d => Object.fromEntries(names.map(n => [n, path.join(d, n + '.wav')]));
    const ok = d => names.every(n => fs.existsSync(path.join(d, n + '.wav')));
    const clean = path.join(dir, 'limpio');
    if (opts.clean !== false && ok(clean)) return at(clean);
    if (!ok(dir)) {
      e.sender.send('ai-progress', { job, pct: 0, msg: 'Cargando modelo de separación' + (model === 'htdemucs_ft' ? ' de alta calidad (la primera vez lo descarga)…' : '…') });
      // htdemucs_ft hace 4 pasadas (una por pista); se muestra el avance total
      let pass = 0, last = 0;
      await runPy(py, ['-m', 'demucs', '-n', model, '--shifts', String(opts.shifts || 1), '--overlap', '0.25', '-o', out, file], job, l => {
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
    await runPy(opts.py, args, job, l => {
      const m = /(\d{1,3})%\|/.exec(l);
      if (m) e.sender.send('ai-progress', { job, pct: Number(m[1]), msg: 'Transcribiendo letra…' });
    });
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
  ipcMain.handle('ai-cancel', (_e, job) => { const p = jobs.get(job); if (p) p.kill(); return !!p; });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1180, minHeight: 700,
    backgroundColor: '#0b0d10', title: 'ZAHU DJ',
    icon: path.join(__dirname, 'build', 'icon.png'),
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
  win.loadURL('zahu://local/index.html');
}

app.whenReady().then(() => {
  registerProtocol();
  setupIpc();
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'fullscreen', 'speaker-selection', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['media', 'speaker-selection', 'fullscreen'].includes(perm));
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { for (const p of jobs.values()) p.kill(); app.quit(); });
