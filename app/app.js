'use strict';
/* =====================================================================
   ZAHU DJ — motor de la aplicación
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const host = window.zahu || null;            // puente Electron (null en navegador)
const AUDIO_EXT = ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'aif', 'aiff', 'wma'];
const VIDEO_EXT = ['mp4', 'm4v', 'webm', 'mov', 'mkv', 'avi', 'ogv'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Math.random().toString(36).slice(2, 10);
const extOf = n => { const m = /\.([^./\\]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
const kindOf = n => VIDEO_EXT.includes(extOf(n)) ? 'video' : AUDIO_EXT.includes(extOf(n)) ? 'audio' : null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = n => String(n).padStart(2, '0');
function fmtT(s) { if (!isFinite(s) || s < 0) s = 0; return `${pad2(Math.floor(s / 60))}:${pad2(Math.floor(s % 60))}.${Math.floor(s * 10 % 10)}`; }
function fmtDur(s) { if (!isFinite(s) || !s) return '--:--'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad2(m)}:${pad2(x)}` : `${m}:${pad2(x)}`; }
function fmtHMS(s) { s = Math.round(s || 0); return `${Math.floor(s / 3600)} h ${pad2(Math.floor(s % 3600 / 60))} min ${pad2(s % 60)} s`; }
function fmtDate(ms) { if (!ms) return ''; const d = new Date(ms); return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function parseName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const i = base.indexOf(' - ');
  return i > 0 ? { artist: base.slice(0, i).trim(), title: base.slice(i + 3).trim() } : { artist: '', title: base };
}
function once(el, ev, ms = 20000) {
  return new Promise((res, rej) => {
    const ok = () => { cl(); res(); }, er = () => { cl(); rej(new Error('No se pudo abrir el archivo (formato no compatible o archivo movido).')); };
    const to = setTimeout(() => { cl(); rej(new Error('El archivo tarda demasiado en abrirse.')); }, ms);
    function cl() { clearTimeout(to); el.removeEventListener(ev, ok); el.removeEventListener('error', er); }
    el.addEventListener(ev, ok); el.addEventListener('error', er);
  });
}
function toast(msg, ms = 3500) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), ms);
}
const store = {
  get(k, d) { try { const v = localStorage.getItem('zahu.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('zahu.' + k, JSON.stringify(v)); } catch { toast('No se pudo guardar: almacenamiento lleno.'); } }
};

/* ---------------- ajustes ---------------- */
const settings = Object.assign({
  outId: '', inId: '', amType: 'fade', amDur: 8, amMatch: true, amLoop: false, autoTrim: true,
  xfCurve: 'smooth', py: host && host.platform === 'win32' ? 'python' : 'python3', wModel: 'small', wLang: '',
  recVideo: false, lrcBeside: true, mode: 'music', lyricsOn: true, masterVol: 0.9, micVol: 0.8, smpVol: 0.8
}, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);

/* ---------------- pistas ---------------- */
const Tracks = new Map();
const meta = store.get('meta', {});          // id -> {dur,bpm,key}
let metaDirty = false;
setInterval(() => { if (metaDirty) { store.set('meta', meta); metaDirty = false; } }, 4000);
const cues = store.get('cues', {});          // id -> {in,out,hot}
const saveCues = () => store.set('cues', cues);

function makeTrack({ path = null, file = null, name, size = 0, mtime = 0 }) {
  if (!name) return null;
  const id = path || `mem:${name}:${size}:${mtime}`;
  let t = Tracks.get(id);
  if (t) { if (file && !t.file) t.file = file; return t; }
  const kind = kindOf(name); if (!kind) return null;
  const { artist, title } = parseName(name);
  t = { id, path, file, name, size, mtime, kind, artist, title, _url: null };
  Tracks.set(id, t);
  return t;
}
function trackURL(t) {
  if (t._url) return t._url;
  if (t.path && host) return (t._url = 'zahu://local/media?p=' + encodeURIComponent(t.path));
  if (t.file) return (t._url = URL.createObjectURL(t.file));
  return null;
}
const mediaURL = p => 'zahu://local/media?p=' + encodeURIComponent(p);
const trackRef = t => ({ id: t.id, path: t.path, name: t.name, size: t.size, mtime: t.mtime });
const trackFromRef = r => r ? (Tracks.get(r.id) || makeTrack(r)) : null;
const available = t => !!(t && ((t.path && host) || t.file));
const dur = t => (meta[t.id] && meta[t.id].dur) || 0;
const effDur = t => { const c = cues[t.id] || {}; const d = dur(t); if (!d) return 0; return Math.max(0, (c.out || d) - (c.in || 0)); };
const label = t => t.artist ? `${t.artist} - ${t.title}` : t.title;

/* ---------------- música: tonalidad ---------------- */
const NOTES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
function keyName(pc, minor) { pc = ((pc % 12) + 12) % 12; const num = (((minor ? (pc + 3) % 12 : pc) * 7) % 12 + 7) % 12 + 1; return `${NOTES[pc]}${minor ? 'm' : ''} · ${num}${minor ? 'A' : 'B'}`; }

/* ---------------- procesador de tono (AudioWorklet) ---------------- */
const PITCH_WORKLET = `
class ZahuPitch extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{name:'ratio', defaultValue:1, minValue:0.25, maxValue:4, automationRate:'k-rate'}]; }
  constructor(){ super(); this.N=Math.round(sampleRate*0.07); this.size=4096; while(this.size<this.N*2+8) this.size*=2;
    this.buf=[new Float32Array(this.size), new Float32Array(this.size)]; this.w=0; this.ph=0; this.mix=0; }
  rd(b,d){ const m=this.size-1; let p=this.w-d; if(p<0) p+=this.size; const i=Math.floor(p), f=p-i; const a=b[i&m], c=b[(i+1)&m]; return a+(c-a)*f; }
  process(ins, outs, params){
    const inp=ins[0], out=outs[0]; const n=out[0].length; const r=params.ratio[0];
    if(!inp || !inp.length){ for(const o of out) o.fill(0); return true; }
    const target=Math.abs(r-1)<1e-4?0:1, N=this.N, step=(1-r)/N, m=this.size-1;
    const i0=inp[0], i1=inp[1]||inp[0];
    for(let s=0;s<n;s++){
      this.mix+=(target-this.mix)*0.003;
      this.buf[0][this.w]=i0[s]; this.buf[1][this.w]=i1[s];
      let p1=this.ph, p2=p1+0.5; if(p2>=1) p2-=1;
      const g1=Math.sin(Math.PI*p1)**2, g2=1-g1, d1=2+p1*N, d2=2+p2*N;
      for(let ch=0; ch<out.length; ch++){
        const b=this.buf[ch>1?1:ch], dry=ch===0?i0[s]:i1[s];
        const wet=this.mix>0.0005 ? this.rd(b,d1)*g1+this.rd(b,d2)*g2 : 0;
        out[ch][s]=dry*(1-this.mix)+wet*this.mix;
      }
      this.w=(this.w+1)&m; this.ph+=step; if(this.ph>=1) this.ph-=1; else if(this.ph<0) this.ph+=1;
    }
    return true;
  }
}
registerProcessor('zahu-pitch', ZahuPitch);`;

/* ---------------- motor de audio ---------------- */
let ctx, musicBus, duckG, masterG, limiter, anL, anR, anF, recDest, micG, micStream = null, micSrc = null, smpG;
let workletOK = false;
async function initAudio() {
  ctx = new AudioContext({ latencyHint: 'playback' });
  for (const url of ['pitch-worklet.js', () => URL.createObjectURL(new Blob([PITCH_WORKLET], { type: 'application/javascript' }))]) {
    try { await ctx.audioWorklet.addModule(typeof url === 'function' ? url() : url); workletOK = true; break; } catch (e) { /* probar el siguiente */ }
  }
  if (!workletOK) console.warn('Cambio de tono no disponible en este entorno');
  musicBus = ctx.createGain(); duckG = ctx.createGain(); masterG = ctx.createGain(); masterG.gain.value = settings.masterVol;
  micG = ctx.createGain(); micG.gain.value = 0; smpG = ctx.createGain(); smpG.gain.value = settings.smpVol;
  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.15;
  musicBus.connect(duckG); duckG.connect(masterG); micG.connect(masterG); smpG.connect(masterG);
  masterG.connect(limiter); limiter.connect(ctx.destination);
  const sp = ctx.createChannelSplitter(2); limiter.connect(sp);
  anL = ctx.createAnalyser(); anR = ctx.createAnalyser(); anL.fftSize = anR.fftSize = 1024;
  sp.connect(anL, 0); sp.connect(anR, 1);
  anF = ctx.createAnalyser(); anF.fftSize = 2048; anF.smoothingTimeConstant = 0.82; limiter.connect(anF);
  recDest = ctx.createMediaStreamDestination(); limiter.connect(recDest);
  if (settings.outId) setOutput(settings.outId, true);
  const resume = () => { if (ctx.state !== 'running') ctx.resume(); };
  addEventListener('pointerdown', resume); addEventListener('keydown', resume);
}
async function setOutput(id, silent) {
  if (!ctx.setSinkId) { if (!silent) toast('Este sistema no permite elegir la salida de audio.'); return; }
  try { await ctx.setSinkId(id || ''); settings.outId = id; saveSettings(); updateOutName(); if (!silent) toast('Salida de audio cambiada.'); }
  catch (e) { if (!silent) toast('No se pudo usar esa salida: ' + e.message); }
}
let outLabels = {};
function updateOutName() { $('#outName').textContent = '🔊 Salida: ' + (settings.outId ? (outLabels[settings.outId] || 'dispositivo elegido') : 'predeterminada'); }

// Mid/Side: separa centro (voz principal) y laterales (coros, ambiente)
function msSplit(input) {
  const sp = ctx.createChannelSplitter(2), M = ctx.createGain(), S = ctx.createGain();
  const a = ctx.createGain(), b = ctx.createGain(), c = ctx.createGain(), d = ctx.createGain();
  a.gain.value = .5; b.gain.value = .5; c.gain.value = .5; d.gain.value = -.5;
  input.connect(sp); sp.connect(a, 0); sp.connect(b, 1); sp.connect(c, 0); sp.connect(d, 1);
  a.connect(M); b.connect(M); c.connect(S); d.connect(S);
  return { M, S };
}
function msJoin(M, S, out) {
  const mg = ctx.createChannelMerger(2), inv = ctx.createGain(); inv.gain.value = -1;
  M.connect(mg, 0, 0); M.connect(mg, 0, 1); S.connect(mg, 0, 0); S.connect(inv); inv.connect(mg, 0, 1); mg.connect(out);
}
const stereoGain = () => { const g = ctx.createGain(); g.channelCount = 2; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; return g; };
function biq(type, f, q = 0.707) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }

const STEMS = [['voz', 'Voz'], ['coros', 'Coros'], ['bateria', 'Batería'], ['bajo', 'Bajo'], ['instr', 'Instrum.']];
const pctToDb = p => p >= 100 ? (p - 100) / 100 * 12 : (p <= 0 ? -40 : Math.max(-40, 20 * Math.log10(p / 100)));

/* =====================================================================
   PLATO (DECK)
   ===================================================================== */
class Deck {
  constructor(id) {
    this.id = id; this.side = id === 'A' ? 0 : 1;
    this.el = document.createElement('video');
    this.el.preload = 'auto'; this.el.playsInline = true; this.el.preservesPitch = true;
    $('#vidHolder').appendChild(this.el);
    this.track = null; this.duration = 0; this.tempo = 0; this.range = 8; this.bend = 0; this.key = 0; this.keyLock = true;
    this.inPt = 0; this.outPt = 0; this.hot = [null, null, null, null]; this.analysis = null; this.lyrics = null;
    this.stems = null; this.angle = 0; this.plUid = null; this.loadToken = 0; this.histFor = null; this.waveImg = null;
    this.stemVals = { voz: 100, coros: 100, bateria: 100, bajo: 100, instr: 100 };
    this.echoOn = false; this.filterV = 0;
    this.buildAudio();
    this.el.addEventListener('ended', () => this.onEnd());
    this.el.addEventListener('play', () => this.ui && this.updButtons());
    this.el.addEventListener('pause', () => this.ui && this.updButtons());
  }
  buildAudio() {
    const c = ctx;
    this.src = c.createMediaElementSource(this.el);
    this.srcG = c.createGain(); this.input = stereoGain();
    this.src.connect(this.srcG); this.srcG.connect(this.input);
    // separación aproximada (mid/side + bandas) — se activa solo si tocas los deslizadores
    this.sepOut = c.createGain(); this.byp = c.createGain(); this.net = stereoGain(); this.net.gain.value = 0;
    this.input.connect(this.byp); this.byp.connect(this.sepOut); this.input.connect(this.net);
    const { M, S } = msSplit(this.net), Mo = c.createGain(), So = c.createGain();
    const band = (n, lo, hi) => { const g = c.createGain(); let x = n; if (lo) { const h = biq('highpass', lo); x.connect(h); x = h; } if (hi) { const l = biq('lowpass', hi); x.connect(l); x = l; } x.connect(g); return g; };
    this.ag = {
      bajoM: band(M, 0, 160), vozM: band(M, 160, 6500), batM: band(M, 6500, 0),
      bajoS: band(S, 0, 160), corS: band(S, 160, 6500), batS: band(S, 6500, 0)
    };
    ['bajoM', 'vozM', 'batM'].forEach(k => this.ag[k].connect(Mo));
    ['bajoS', 'corS', 'batS'].forEach(k => this.ag[k].connect(So));
    msJoin(Mo, So, this.sepOut);
    // cadena: tono → ganancia → EQ → filtro → volumen → automix → crossfader
    this.pitch = workletOK ? new AudioWorkletNode(c, 'zahu-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) : c.createGain();
    this.trim = c.createGain();
    this.lo = biq('lowshelf', 220); this.mid = biq('peaking', 1000, 0.8); this.hi = biq('highshelf', 3800);
    this.lp = biq('lowpass', 22000, 1); this.hp = biq('highpass', 10, 1);
    this.vol = c.createGain(); this.vol.gain.value = 0.85; this.autoG = c.createGain(); this.xG = c.createGain();
    this.sepOut.connect(this.pitch); this.pitch.connect(this.trim); this.trim.connect(this.lo); this.lo.connect(this.mid);
    this.mid.connect(this.hi); this.hi.connect(this.lp); this.lp.connect(this.hp); this.hp.connect(this.vol);
    this.vol.connect(this.autoG); this.autoG.connect(this.xG); this.xG.connect(musicBus);
    // eco
    this.echoSend = c.createGain(); this.echoSend.gain.value = 0; this.delay = c.createDelay(4); this.fb = c.createGain(); this.fb.gain.value = 0;
    this.echoRet = c.createGain(); this.echoRet.gain.value = 0.8;
    this.vol.connect(this.echoSend); this.echoSend.connect(this.delay); this.delay.connect(this.fb); this.fb.connect(this.delay);
    this.delay.connect(this.echoRet); this.echoRet.connect(musicBus);
    this.an = c.createAnalyser(); this.an.fftSize = 1024; this.vol.connect(this.an);
    this.anBuf = new Float32Array(1024);
  }
  get playing() { return !this.el.paused && !this.el.ended; }
  get time() { return this.el.currentTime || 0; }
  get end() { return this.outPt || this.duration || 0; }
  get rate() { return 1 + (this.tempo + this.bend) / 100; }
  get bpm() { return this.analysis && this.analysis.bpm ? this.analysis.bpm * (1 + this.tempo / 100) : 0; }
  get weight() { return this.playing ? this.vol.gain.value * this.xG.gain.value * this.autoG.gain.value : 0; }

  async load(t, opts = {}) {
    if (!available(t)) { toast('Ese archivo no está disponible. Vuelve a añadir su carpeta.'); return false; }
    const tok = ++this.loadToken;
    this.el.pause(); this.clearStems(); this.resetFx();
    this.track = t; this.analysis = null; this.lyrics = null; this.waveImg = null; this.histFor = null; this.plUid = opts.plUid || null;
    const c = cues[t.id] || {};
    this.inPt = c.in || 0; this.outPt = c.out || 0; this.hot = (c.hot || [null, null, null, null]).slice(0, 4); this.autoCue = !c.in && !c.out;
    if (!opts.keepTempo) this.setTempo(0); this.setKey(0);
    this.el.src = trackURL(t); this.el.load();
    this.status('Cargando…'); this.updTitle(); this.updHot();
    try { await once(this.el, 'loadedmetadata'); }
    catch (e) { if (tok === this.loadToken) { this.status(''); toast(e.message); } return false; }
    if (tok !== this.loadToken) return false;
    this.duration = this.el.duration || 0;
    if (isFinite(this.duration) && this.duration) { (meta[t.id] ||= {}).dur = this.duration; metaDirty = true; }
    this.el.currentTime = this.inPt;
    this.status(''); this.updTitle(); renderMarks();
    this.analyze(tok); this.loadLyrics(tok);
    return true;
  }
  eject() { this.el.pause(); this.clearStems(); this.el.removeAttribute('src'); this.el.load(); this.track = null; this.lyrics = null; this.waveImg = null; this.analysis = null; this.duration = 0; this.plUid = null; this.updTitle(); renderMarks(); }

  async analyze(tok) {
    const t = this.track;
    if (t.size > 400e6) { this.status('Archivo muy grande: sin forma de onda.'); return; }
    try {
      this.status('Analizando BPM, tono y forma de onda…');
      const buf = await (await fetch(trackURL(t))).arrayBuffer();
      if (tok !== this.loadToken) return;
      const ab = await ctx.decodeAudioData(buf);
      if (tok !== this.loadToken) return;
      const a = analyzeBuffer(ab);
      this.analysis = a;
      Object.assign(meta[t.id] ||= {}, { bpm: a.bpm, key: a.key, dur: ab.duration }); metaDirty = true;
      if (settings.autoTrim && this.autoCue) {
        this.inPt = a.start; this.outPt = a.end < ab.duration - 0.3 ? a.end : 0;
        if (!this.playing && this.time < this.inPt) this.el.currentTime = this.inPt;
      }
      this.waveImg = renderWave(a.peaks, this.side);
      this.status(''); this.updTitle(); updateRowMeta(t); schedulePL();
    } catch (e) { if (tok === this.loadToken) this.status('No se pudo analizar el audio (se puede reproducir igualmente).'); }
  }
  async loadLyrics(tok) {
    const t = this.track; let ly = store.get('lyr:' + t.id, null);
    if (!ly && host && t.path) {
      const base = t.path.replace(/\.[^.\\/]+$/, '');
      const txt = await host.readText(base + '.lrc');
      if (txt) ly = parseLRC(txt);
    }
    if (tok === this.loadToken && ly && ly.lines && ly.lines.length) { this.lyrics = ly; this.status('Letra cargada 🎤'); setTimeout(() => this.status(''), 2000); }
  }
  play() {
    if (!this.track) return;
    if (ctx.state !== 'running') ctx.resume();
    if (this.end && this.time >= this.end - 0.05) this.el.currentTime = this.inPt;
    this.el.play().catch(e => toast('No se puede reproducir: ' + e.message));
    if (this.stems) this.stems.els.forEach(a => { a.currentTime = this.time; a.play().catch(() => { }); });
    if (this.histFor !== this.track.id) { this.histFor = this.track.id; addHistory(this.track); }
  }
  pause() { this.el.pause(); if (this.stems) this.stems.els.forEach(a => a.pause()); }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) { if (!this.track) return; t = clamp(t, 0, (this.duration || 0) - 0.05); this.el.currentTime = t; if (this.stems) this.stems.els.forEach(a => a.currentTime = t); }
  cue() { this.pause(); this.seek(this.inPt); }
  onEnd() { this.pause(); onDeckFinished(this); }

  setTempo(p) {
    const lim = Math.max(this.range, Math.abs(p) > this.range ? (Math.abs(p) > 16 ? 50 : 16) : this.range);
    if (lim !== this.range) this.setRange(lim);
    this.tempo = clamp(p, -this.range, this.range); this.applyRate();
    if (this.ui) { this.ui.tf.value = this.tempo; this.ui.tv.textContent = (this.tempo > 0 ? '+' : '') + this.tempo.toFixed(1) + '%'; this.updTitle(); }
  }
  setRange(r) { this.range = r; if (this.ui) { this.ui.tf.min = -r; this.ui.tf.max = r; this.ui.rng.textContent = '±' + r; } }
  applyRate() {
    const r = this.rate; this.el.playbackRate = r; this.el.preservesPitch = this.keyLock;
    if (this.stems) this.stems.els.forEach(a => { a.playbackRate = r; a.preservesPitch = this.keyLock; });
  }
  setKey(semi) {
    this.key = semi;
    if (workletOK) this.pitch.parameters.get('ratio').setTargetAtTime(Math.pow(2, semi / 12), ctx.currentTime, 0.02);
    else if (semi) toast('El cambio de tono no está disponible en este equipo.');
    if (this.ui) { this.ui.knobs.key.set(semi, true); this.updTitle(); }
  }
  setKeyLock(v) { this.keyLock = v; this.applyRate(); if (this.ui) { this.ui.lock.classList.toggle('on', v); this.updTitle(); } }
  sync() {
    const o = otherDeck(this);
    if (!this.analysis || !o.bpm) return toast('Falta el BPM de algún plato.');
    this.setTempo((o.bpm / this.analysis.bpm - 1) * 100);
  }
  setEq(band, p) { this[band].gain.setTargetAtTime(pctToDb(p), ctx.currentTime, 0.02); }
  setFilter(v) {
    this.filterV = v; const now = ctx.currentTime;
    this.lp.frequency.setTargetAtTime(v < -0.02 ? 22000 * Math.pow(2, v * 9) : 22000, now, 0.03);
    this.hp.frequency.setTargetAtTime(v > 0.02 ? 15 * Math.pow(2, v * 10) : 10, now, 0.03);
    if (this.ui) this.ui.knobs.filter.set(v, true);
  }
  setEcho(on, fb = 0.45) {
    this.echoOn = on; const beat = this.bpm ? 60 / this.bpm : 0.5, now = ctx.currentTime;
    this.delay.delayTime.setValueAtTime(clamp(beat * 0.75, 0.05, 3.9), now);
    this.echoSend.gain.setTargetAtTime(on ? 0.7 : 0, now, 0.02); this.fb.gain.setTargetAtTime(on ? fb : 0, now, on ? 0.02 : 0.6);
    if (this.ui) this.ui.echo.classList.toggle('on', on);
  }
  resetFx() {
    const now = ctx.currentTime;
    this.autoG.gain.cancelScheduledValues(now); this.autoG.gain.setValueAtTime(1, now);
    this.setFilter(0); this.setEcho(false);
    if (this.ui) ['lo', 'mid', 'hi'].forEach(b => this.setEq(b, this.ui.knobs[b].get()));
  }
  // ---- separación de pistas
  applyStems() {
    const v = this.stemVals, now = ctx.currentTime, set = (g, x) => g.gain.setTargetAtTime(x / 100, now, 0.03);
    if (this.stems) {
      const g = this.stems.g; set(g.voz, v.voz); set(g.coros, v.coros); set(g.bateria, v.bateria); set(g.bajo, v.bajo); set(g.instr, v.instr);
      set(this.byp, 100); set(this.net, 0);
    } else {
      const a = this.ag; set(a.vozM, v.voz); set(a.corS, v.coros); set(a.bajoM, v.bajo); set(a.bajoS, v.bajo); set(a.batM, v.bateria); set(a.batS, v.bateria);
      const active = v.voz !== 100 || v.coros !== 100 || v.bajo !== 100 || v.bateria !== 100;
      set(this.byp, active ? 0 : 100); set(this.net, active ? 100 : 0);
    }
    if (this.ui) {
      STEMS.forEach(([k]) => { const l = this.ui.stems[k]; l.input.value = v[k]; l.em.textContent = Math.round(v[k]); });
      this.ui.stems.instr.label.classList.toggle('na', !this.stems);
      this.ui.ai.classList.toggle('on', !!this.stems);
      this.ui.kara.classList.toggle('on', v.voz === 0);
    }
  }
  async useStems(paths) {
    this.clearStems();
    const mk = p => { const a = document.createElement('audio'); a.preload = 'auto'; a.src = mediaURL(p); const s = ctx.createMediaElementSource(a); const g = ctx.createGain(); s.connect(g); return { a, g, s }; };
    const v = mk(paths.vocals), dr = mk(paths.drums), b = mk(paths.bass), o = mk(paths.other);
    const vin = stereoGain(); v.g.connect(vin);
    const { M, S } = msSplit(vin), gv = ctx.createGain(), gc = ctx.createGain(); M.connect(gv); S.connect(gc);
    msJoin(gv, gc, this.input);
    dr.g.connect(this.input); b.g.connect(this.input); o.g.connect(this.input);
    const els = [v.a, dr.a, b.a, o.a];
    this.stems = { els, g: { voz: gv, coros: gc, bateria: dr.g, bajo: b.g, instr: o.g }, nodes: [v, dr, b, o] };
    await Promise.all(els.map(a => once(a, 'loadedmetadata').catch(() => { })));
    this.applyRate(); els.forEach(a => a.currentTime = this.time);
    this.srcG.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    if (this.playing) els.forEach(a => a.play().catch(() => { }));
    this.applyStems();
  }
  clearStems() {
    if (!this.stems) return;
    this.stems.els.forEach(a => { a.pause(); a.removeAttribute('src'); a.load(); });
    this.stems.nodes.forEach(n => { try { n.g.disconnect(); } catch { } });
    this.stems = null; this.srcG.gain.setTargetAtTime(1, ctx.currentTime, 0.02); this.applyStems();
  }
  syncStems() {
    if (!this.stems || !this.playing) return;
    const t = this.time;
    for (const a of this.stems.els) {
      if (a.paused) a.play().catch(() => { });
      if (Math.abs(a.currentTime - t) > 0.06) a.currentTime = t;
    }
  }
  // ---- puntos de inicio/fin y hotcues
  saveCue() { cues[this.track.id] = { in: this.inPt || 0, out: this.outPt || 0, hot: this.hot }; this.autoCue = false; saveCues(); schedulePL(); }
  setIn() { if (!this.track) return; this.inPt = this.time; if (this.outPt && this.outPt <= this.inPt) this.outPt = 0; this.saveCue(); toast(`Inicio del plato ${this.id}: ${fmtT(this.inPt)}`); }
  setOut() { if (!this.track) return; if (this.time <= this.inPt + 1) return toast('El final debe estar después del inicio.'); this.outPt = this.time; this.saveCue(); toast(`Final del plato ${this.id}: ${fmtT(this.outPt)}`); }
  clearIO() { if (!this.track) return; this.inPt = 0; this.outPt = 0; this.saveCue(); toast('Inicio y final restablecidos.'); }
  hotcue(i, clear) {
    if (!this.track) return;
    if (clear) this.hot[i] = null;
    else if (this.hot[i] == null) this.hot[i] = this.time;
    else { this.seek(this.hot[i]); if (!this.playing) this.play(); }
    this.saveCue(); this.updHot();
  }
  // ---- interfaz
  status(html) { if (this.ui) this.ui.st.innerHTML = html; }
  updTitle() {
    if (!this.ui) return; const t = this.track;
    this.ui.ti.textContent = t ? t.title : 'Arrastra aquí una canción o vídeo';
    this.ui.ar.textContent = t ? (t.artist || (t.kind === 'video' ? 'Vídeo' : '')) + (this.lyrics ? '  🎤' : '') + (this.stems ? '  ✂ pistas IA' : '') : '';
    this.ui.bpm.textContent = this.bpm ? this.bpm.toFixed(1) : '---.-';
    const k = this.analysis && this.analysis.key;
    const shift = this.key + (this.keyLock ? 0 : 12 * Math.log2(this.rate));
    const sh = Math.round(shift);
    this.ui.key.textContent = k ? keyName(k.pc + sh, k.minor) + (sh ? ` (${sh > 0 ? '+' : ''}${sh})` : '') : (this.key ? `Tono ${this.key > 0 ? '+' : ''}${this.key}` : '—');
  }
  updButtons() {
    if (!this.ui) return;
    this.ui.play.classList.toggle('on', this.playing); this.ui.play.textContent = this.playing ? '❚❚' : '▶';
    renderMarks();
  }
  updHot() { if (!this.ui) return; this.ui.hc.forEach((b, i) => b.classList.toggle('set', this.hot[i] != null)); }
}
const decks = [];
const otherDeck = d => decks[d.side ^ 1];

/* ---------------- análisis: forma de onda, BPM, tono, silencios ---------------- */
function analyzeBuffer(ab) {
  const sr = ab.sampleRate, L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L, n = L.length;
  const BINS = 1600, per = Math.max(1, Math.floor(n / BINS)), peaks = [];
  for (let b = 0; b < BINS; b++) {
    let mx = 0, sq = 0, zc = 0, prev = 0; const s0 = b * per, s1 = Math.min(n, s0 + per), stp = Math.max(1, Math.floor(per / 600));
    let cnt = 0;
    for (let i = s0; i < s1; i += stp) { const v = (L[i] + R[i]) * 0.5, a = Math.abs(v); if (a > mx) mx = a; sq += v * v; if ((v >= 0) !== (prev >= 0)) zc++; prev = v; cnt++; }
    peaks.push({ mx, rms: Math.sqrt(sq / Math.max(1, cnt)), zc: zc / Math.max(1, cnt) });
  }
  // silencios
  const thr = 0.02; let sb = 0, eb = BINS - 1;
  while (sb < BINS - 1 && peaks[sb].mx < thr) sb++;
  while (eb > sb && peaks[eb].mx < thr) eb--;
  const binDur = ab.duration / BINS;
  const start = sb > 0 ? Math.max(0, sb * binDur - 0.05) : 0, end = eb < BINS - 1 ? Math.min(ab.duration, (eb + 1) * binDur + 0.2) : ab.duration;
  return { peaks, bpm: detectBPM(L, R, sr, ab.duration), key: detectKey(L, R, sr, ab.duration), start, end };
}
function detectBPM(L, R, sr, duration) {
  const hop = 256, from = Math.floor(Math.min(duration * 0.2, 30) * sr), len = Math.min(L.length - from, Math.floor(60 * sr));
  if (len < sr * 8) return 0;
  const frames = Math.floor(len / hop), env = new Float32Array(frames);
  let lp = 0; const a = Math.exp(-2 * Math.PI * 180 / sr);
  for (let f = 0; f < frames; f++) {
    let e = 0; const s0 = from + f * hop;
    for (let i = s0; i < s0 + hop; i++) { lp = a * lp + (1 - a) * (L[i] + R[i]) * 0.5; e += lp * lp; }
    env[f] = Math.sqrt(e);
  }
  const on = new Float32Array(frames);
  for (let f = 1; f < frames; f++) on[f] = Math.max(0, env[f] - env[f - 1]);
  const fps = sr / hop, minLag = Math.floor(fps * 60 / 200), maxLag = Math.ceil(fps * 60 / 60);
  const ac = new Float32Array(maxLag * 2 + 2);
  for (let lag = minLag; lag <= Math.min(maxLag * 2, frames - 1); lag++) { let s = 0; for (let i = 0; i + lag < frames; i++) s += on[i] * on[i + lag]; ac[lag] = s; }
  let best = minLag, bs = -1;
  for (let lag = minLag; lag <= maxLag; lag++) { const s = ac[lag] + 0.5 * (ac[lag * 2] || 0); if (s > bs) { bs = s; best = lag; } }
  const y0 = ac[best - 1] || 0, y1 = ac[best], y2 = ac[best + 1] || 0, den = y0 - 2 * y1 + y2;
  const lagF = best + (den ? 0.5 * (y0 - y2) / den : 0);
  let bpm = 60 * fps / lagF;
  while (bpm < 78) bpm *= 2; while (bpm > 165) bpm /= 2;
  return Math.round(bpm * 10) / 10;
}
function detectKey(L, R, sr, duration) {
  const N = 16384; if (L.length < N * 4) return null;
  const chroma = new Float64Array(12), win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const from = Math.floor(Math.min(duration * 0.15, 20) * sr), to = Math.min(L.length - N, from + Math.floor(90 * sr)), step = Math.floor(sr * 1.5);
  const x = new Float32Array(N);
  for (let s = from; s < to; s += step) {
    for (let i = 0; i < N; i++) x[i] = (L[s + i] + R[s + i]) * 0.5 * win[i];
    for (let midi = 45; midi < 84; midi++) {
      const f = 440 * Math.pow(2, (midi - 69) / 12), w = 2 * Math.PI * f / sr, cw = 2 * Math.cos(w);
      let s1 = 0, s2 = 0; for (let i = 0; i < N; i++) { const s0 = x[i] + cw * s1 - s2; s2 = s1; s1 = s0; }
      chroma[midi % 12] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - cw * s1 * s2));
    }
  }
  const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const corr = (p, r) => { let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += chroma[i]; mb += p[i]; } ma /= 12; mb /= 12; let n = 0, da = 0, db = 0; for (let i = 0; i < 12; i++) { const a = chroma[(i + r) % 12] - ma, b = p[i] - mb; n += a * b; da += a * a; db += b * b; } return n / Math.sqrt(da * db || 1); };
  let best = { pc: 0, minor: false, s: -2 };
  for (let r = 0; r < 12; r++) { const a = corr(maj, r), b = corr(min, r); if (a > best.s) best = { pc: r, minor: false, s: a }; if (b > best.s) best = { pc: r, minor: true, s: b }; }
  return { pc: best.pc, minor: best.minor };
}
function renderWave(peaks, side) {
  const W = peaks.length, H = 100, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); let mx = 0.0001; peaks.forEach(p => { if (p.mx > mx) mx = p.mx; });
  for (let x = 0; x < W; x++) {
    const p = peaks[x], h = (p.mx / mx) * H * 0.48, r = (p.rms / mx) * H * 0.48;
    const z = clamp(p.zc * 9, 0, 1);
    const col = `hsl(${Math.round(18 + z * 170)},${85}%,${50 + z * 8}%)`;
    g.fillStyle = col; g.globalAlpha = 0.55; g.fillRect(x, H / 2 - h, 1, h * 2);
    g.globalAlpha = 1; g.fillRect(x, H / 2 - r, 1, r * 2);
  }
  return cv;
}

/* ---------------- letras (LRC / Whisper) ---------------- */
const toSec = (m, s) => Number(m) * 60 + Number(s);
function parseLRC(txt) {
  let offset = 0; const lines = [];
  for (const raw of txt.split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw); if (off) { offset = Number(off[1]) / 1000; continue; }
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]; if (!tags.length) continue;
    const body = raw.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g, '');
    const words = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)].map(m => ({ t: toSec(m[1], m[2]), w: m[3].trim() })).filter(w => w.w);
    const text = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    for (const tg of tags) lines.push({ t: toSec(tg[1], tg[2]) - offset, text, words: words.length ? words.map(w => ({ ...w, t: w.t - offset })) : null });
  }
  return finishLyrics(lines.filter(l => l.text));
}
function finishLyrics(lines) {
  lines.sort((a, b) => a.t - b.t);
  lines.forEach((l, i) => {
    const nx = lines[i + 1] ? lines[i + 1].t : l.t + 6;
    if (!l.words || !l.words.length) {
      const ws = l.text.split(/\s+/).filter(Boolean), total = ws.reduce((s, w) => s + w.length + 1, 0);
      const span = Math.min(nx - l.t, 0.42 * ws.length + 1.2); let t = l.t;
      l.words = ws.map(w => { const d = span * (w.length + 1) / total, o = { t, e: t + d, w }; t += d; return o; });
    } else l.words.forEach((w, j) => { if (w.e == null) w.e = l.words[j + 1] ? l.words[j + 1].t : Math.min(nx, w.t + 0.8); });
    l.e = Math.max(l.words[l.words.length - 1].e, l.t + 0.5);
  });
  return { lines };
}
function whisperToLyrics(j) {
  const lines = (j.segments || []).map(s => ({
    t: s.start, text: s.text.trim(),
    words: (s.words || []).map(w => ({ t: w.start, e: w.end, w: String(w.word).trim() })).filter(w => w.w)
  })).filter(l => l.text);
  return finishLyrics(lines);
}
const lrcTime = s => `${pad2(Math.floor(s / 60))}:${pad2(Math.floor(s % 60))}.${pad2(Math.floor(s * 100 % 100))}`;
function toLRC(ly, t) {
  const head = t ? `[ti:${t.title}]\n[ar:${t.artist}]\n[re:ZAHU DJ]\n` : '';
  return head + ly.lines.map(l => `[${lrcTime(l.t)}]` + (l.words && l.words.length ? l.words.map(w => `<${lrcTime(w.t)}>${w.w}`).join(' ') : l.text)).join('\n');
}
async function saveLyrics(d, ly) {
  d.lyrics = ly; store.set('lyr:' + d.track.id, ly); d.updTitle();
  if (settings.lrcBeside && host && d.track.path) {
    const ok = await host.writeText(d.track.path.replace(/\.[^.\\/]+$/, '') + '.lrc', toLRC(ly, d.track));
    if (!ok) toast('No se pudo escribir el .lrc junto a la canción (carpeta protegida). La letra se guardó en ZAHU DJ.');
  }
  if (!settings.lyricsOn) { settings.lyricsOn = true; $('#lyrOn').checked = true; saveSettings(); }
}

/* =====================================================================
   MANDOS: knobs, vúmetros
   ===================================================================== */
function polar(a, r = 15) { const rad = a * Math.PI / 180; return [20 + r * Math.sin(rad), 20 - r * Math.cos(rad)]; }
function arcPath(a0, a1) { if (Math.abs(a1 - a0) < 0.5) return ''; const [x0, y0] = polar(a0), [x1, y1] = polar(a1); return `M${x0} ${y0} A15 15 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${x1} ${y1}`; }
function makeKnob(el, o) {
  el.classList.add('knob');
  el.innerHTML = `<svg viewBox="0 0 40 40"><circle class="kb" cx="20" cy="20" r="12"/><path class="kt" d="${arcPath(-135, 135)}"/><path class="kv"/><line class="kp" x1="20" y1="20" x2="20" y2="10"/></svg><div class="kl">${o.label}</div><div class="kn"></div>`;
  const kv = $('.kv', el), kp = $('.kp', el), kn = $('.kn', el);
  let v = o.value ?? o.def;
  const ang = x => -135 + 270 * (x - o.min) / (o.max - o.min);
  const draw = () => {
    const a = ang(v), zero = ang(o.bip ? o.def : o.min);
    kv.setAttribute('d', arcPath(Math.min(zero, a), Math.max(zero, a)));
    const [x, y] = polar(a, 10); kp.setAttribute('x2', x); kp.setAttribute('y2', y);
    kn.textContent = o.fmt ? o.fmt(v) : v.toFixed(0);
  };
  const set = (x, silent) => { x = clamp(x, o.min, o.max); if (o.step) x = Math.round(x / o.step) * o.step; v = x; draw(); if (!silent && o.onChange) o.onChange(v); };
  let sy = 0, sv = 0;
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); sy = e.clientY; sv = v; });
  el.addEventListener('pointermove', e => { if (!el.hasPointerCapture(e.pointerId)) return; const k = e.shiftKey ? 600 : 160; set(sv + (sy - e.clientY) * (o.max - o.min) / k); });
  el.addEventListener('wheel', e => { e.preventDefault(); set(v + (e.deltaY < 0 ? 1 : -1) * (o.step || (o.max - o.min) / 50)); }, { passive: false });
  el.addEventListener('dblclick', () => set(o.def));
  el.title = 'Arrastra arriba/abajo · rueda · doble clic = centro';
  draw();
  return { set, get: () => v };
}
function drawVU(cv, levels) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, n = levels.length, segs = 22, gap = 1;
  g.clearRect(0, 0, W, H);
  const cw = (W - (n - 1) * 2) / n, sh = (H - (segs - 1) * gap) / segs;
  levels.forEach((lv, c) => {
    const db = 20 * Math.log10(lv || 1e-6), lit = clamp(Math.round((db + 48) / 48 * segs), 0, segs);
    for (let s = 0; s < segs; s++) {
      const on = s < lit; g.fillStyle = s >= segs - 2 ? (on ? '#ff3b4f' : '#3a1218') : s >= segs - 6 ? (on ? '#ffcc33' : '#3a3112') : (on ? '#35d07f' : '#123020');
      g.fillRect(c * (cw + 2), H - (s + 1) * (sh + gap) + gap, cw, sh);
    }
  });
}
function drawHVU(cv, levels) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, segs = 32; g.clearRect(0, 0, W, H);
  levels.forEach((lv, c) => {
    const db = 20 * Math.log10(lv || 1e-6), lit = clamp(Math.round((db + 48) / 48 * segs), 0, segs), sw = W / segs, y = c * H / 2;
    for (let s = 0; s < segs; s++) { const on = s < lit; g.fillStyle = s >= segs - 3 ? (on ? '#ff3b4f' : '#2a1014') : s >= segs - 8 ? (on ? '#ffcc33' : '#2a2410') : (on ? '#35d07f' : '#102518'); g.fillRect(s * sw + 1, y + 1, sw - 2, H / 2 - 2); }
  });
}
const peakOf = (an, buf) => { an.getFloatTimeDomainData(buf); let m = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > m) m = a; } return m; };

/* =====================================================================
   INTERFAZ DE LOS PLATOS
   ===================================================================== */
function deckHTML(id) {
  return `<section class="deck deck-${id}" data-deck="${id}">
  <div class="dh"><div class="dl">${id}</div><div class="dt"><div class="ti"></div><div class="ar"></div></div>
    <div class="dbpm"><b class="bpm">---.-</b><small>BPM</small><span class="key">—</span></div></div>
  <canvas class="wave" title="Clic para saltar · línea verde = inicio · roja = final"></canvas>
  <div class="dmid">
    <div class="plat"><canvas title="Arrastra el disco para buscar"></canvas><div class="times"><span class="el">00:00.0</span><span class="rm">-00:00.0</span></div></div>
    <div class="knobs"><div data-k="gain"></div><div data-k="hi"></div><div data-k="mid"></div><div data-k="lo"></div><div data-k="filter"></div><div data-k="key"></div></div>
    <div class="faders">
      <div class="fcol tempo"><span class="fl">TEMPO</span><button class="bu" title="Acelerar momentáneamente">▲</button>
        <input type="range" class="vfader tf" min="-8" max="8" step="0.01" value="0" title="Doble clic = 0">
        <button class="bd" title="Frenar momentáneamente">▼</button><span class="tv">0.0%</span><button class="rng" title="Rango del tempo">±8</button></div>
      <div class="fcol vol"><span class="fl">VOL</span><div class="volwrap"><input type="range" class="vfader vf" min="0" max="1" step="0.001" value="0.85"><canvas class="vu" width="9" height="160"></canvas></div><span class="vv">85</span></div>
    </div>
  </div>
  <div class="stems">${STEMS.map(([k, n]) => `<label data-s="${k}"><span>${n}<em>100</em></span><input type="range" min="0" max="150" value="100"></label>`).join('')}
    <div class="sb"><button class="ai" title="Separación real con IA (Demucs)">✂ IA</button><button class="kara" title="Quitar la voz (karaoke)">🎤</button><button class="srst" title="Restablecer">↺</button></div></div>
  <div class="tr"><button class="cue" title="Volver al inicio y pausar">CUE</button><button class="play">▶</button><button class="prev" title="Anterior de la lista / volver al inicio">⏮</button><button class="next" title="Cargar la siguiente de la lista">⏭</button>
    <button class="in" title="Marcar INICIO aquí">IN</button><button class="out" title="Marcar FINAL aquí">OUT</button><button class="clr" title="Quitar inicio/final">⟲</button><button class="sync" title="Igualar BPM con el otro plato">SYNC</button></div>
  <div class="tr2"><button class="hc">1</button><button class="hc">2</button><button class="hc">3</button><button class="hc">4</button>
    <button class="echo" title="Eco al ritmo">ECO</button><button class="lock on" title="Mantener el tono al cambiar el tempo">🔒 TONO</button><button class="lyr" title="Letras karaoke">📝 LETRA</button><button class="ej" title="Expulsar">⏏</button></div>
  <div class="dstatus"></div>
</section>`;
}
function bindDeck(d) {
  const host_ = $(d.id === 'A' ? '#deckAHost' : '#deckBHost'); host_.innerHTML = deckHTML(d.id);
  const r = host_.firstElementChild, q = s => $(s, r);
  const ui = d.ui = {
    root: r, ti: q('.ti'), ar: q('.ar'), bpm: q('.bpm'), key: q('.key'), wave: q('canvas.wave'), plat: q('.plat canvas'),
    el: q('.times .el'), rm: q('.times .rm'), tf: q('.tf'), tv: q('.tv'), rng: q('.rng'), vf: q('.vf'), vv: q('.vv'), vu: q('canvas.vu'),
    play: q('.play'), st: q('.dstatus'), hc: $$('.hc', r), echo: q('.echo'), lock: q('.lock'), ai: q('.ai'), kara: q('.kara'), stems: {}, knobs: {}
  };
  const K = (k, o) => ui.knobs[k] = makeKnob(q(`[data-k="${k}"]`), o);
  K('gain', { label: 'GANANCIA', min: -12, max: 12, def: 0, bip: true, fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), onChange: v => d.trim.gain.setTargetAtTime(Math.pow(10, v / 20), ctx.currentTime, 0.02) });
  K('hi', { label: 'AGUDOS', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('hi', v) });
  K('mid', { label: 'MEDIOS', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('mid', v) });
  K('lo', { label: 'GRAVES', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('lo', v) });
  K('filter', { label: 'FILTRO', min: -1, max: 1, def: 0, bip: true, fmt: v => v < -0.02 ? 'LP' + Math.round(-v * 100) : v > 0.02 ? 'HP' + Math.round(v * 100) : 'OFF', onChange: v => d.setFilter(v) });
  K('key', { label: 'TONO', min: -12, max: 12, def: 0, step: 1, bip: true, fmt: v => (v > 0 ? '+' : '') + v + ' st', onChange: v => d.setKey(v) });
  STEMS.forEach(([k]) => {
    const label = q(`[data-s="${k}"]`), input = $('input', label), em = $('em', label);
    ui.stems[k] = { label, input, em };
    input.addEventListener('input', () => { d.stemVals[k] = Number(input.value); d.applyStems(); });
    input.addEventListener('dblclick', () => { d.stemVals[k] = 100; d.applyStems(); });
  });
  ui.stems.instr.label.title = 'Necesita la separación con IA (botón ✂ IA)';
  ui.stems.coros.label.title = 'Sin IA: controla lo que suena en los laterales del estéreo (coros, ambiente)';
  ui.stems.voz.label.title = 'Sin IA: controla lo que suena en el centro (normalmente la voz principal)';
  q('.srst').onclick = () => { STEMS.forEach(([k]) => d.stemVals[k] = 100); d.applyStems(); };
  ui.kara.onclick = () => { d.stemVals.voz = d.stemVals.voz === 0 ? 100 : 0; d.applyStems(); if (d.stemVals.voz === 0 && !settings.lyricsOn) { settings.lyricsOn = true; $('#lyrOn').checked = true; saveSettings(); } };
  ui.ai.onclick = () => d.stems ? (d.clearStems(), d.updTitle(), toast('Separación IA desactivada.')) : aiSeparate(d);
  // tempo
  ui.tf.addEventListener('input', () => d.setTempo(Number(ui.tf.value)));
  ui.tf.addEventListener('dblclick', () => d.setTempo(0));
  ui.rng.onclick = () => { const n = { 8: 16, 16: 50, 50: 8 }[d.range]; d.setRange(n); d.setTempo(d.tempo); };
  const bend = (b, v) => { const on = () => { d.bend = v; d.applyRate(); }, off = () => { d.bend = 0; d.applyRate(); }; b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); };
  bend(q('.bu'), 4); bend(q('.bd'), -4);
  // volumen
  ui.vf.addEventListener('input', () => { const v = Number(ui.vf.value); d.vol.gain.setTargetAtTime(v * v * 1.3, ctx.currentTime, 0.02); ui.vv.textContent = Math.round(v * 100); });
  ui.vf.dispatchEvent(new Event('input'));
  // transporte
  ui.play.onclick = () => d.toggle();
  q('.cue').onclick = () => d.cue();
  q('.prev').onclick = () => { if (d.time - d.inPt > 3 || !d.plUid) d.seek(d.inPt); else loadAdjacent(d, -1); };
  q('.next').onclick = () => loadAdjacent(d, 1);
  q('.in').onclick = () => d.setIn(); q('.out').onclick = () => d.setOut(); q('.clr').onclick = () => d.clearIO();
  q('.sync').onclick = () => d.sync();
  ui.hc.forEach((b, i) => { b.onclick = e => d.hotcue(i, e.shiftKey); b.oncontextmenu = e => { e.preventDefault(); d.hotcue(i, true); }; b.title = 'Clic: marcar / saltar · clic derecho: borrar'; });
  ui.echo.onclick = () => d.setEcho(!d.echoOn);
  ui.lock.onclick = () => d.setKeyLock(!d.keyLock);
  q('.lyr').onclick = e => lyricsMenu(d, e.currentTarget);
  q('.ej').onclick = () => d.eject();
  // forma de onda: clic para buscar
  ui.wave.addEventListener('pointerdown', e => { if (!d.duration) return; const r2 = ui.wave.getBoundingClientRect(); d.seek((e.clientX - r2.left) / r2.width * d.duration); });
  // disco: arrastrar para buscar
  let la = null;
  ui.plat.addEventListener('pointerdown', e => { if (!d.track) return; ui.plat.setPointerCapture(e.pointerId); la = platAngle(e); });
  ui.plat.addEventListener('pointermove', e => { if (la == null || !ui.plat.hasPointerCapture(e.pointerId)) return; const a = platAngle(e); let da = a - la; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; la = a; d.angle += da; d.seek(d.time + da / (2 * Math.PI) * 1.8); });
  ui.plat.addEventListener('pointerup', () => la = null);
  function platAngle(e) { const b = ui.plat.getBoundingClientRect(); return Math.atan2(e.clientY - (b.top + b.height * 0.52), e.clientX - (b.left + b.width * 0.46)); }
  new ResizeObserver(() => {
    const box = $('.plat', r).getBoundingClientRect(), s = Math.max(60, Math.floor(Math.min(box.width, box.height))), dpr = devicePixelRatio || 1;
    ui.plat.style.width = ui.plat.style.height = s + 'px'; ui.plat.width = ui.plat.height = Math.round(s * dpr);
    ui.wave.width = Math.round(ui.wave.clientWidth * dpr); ui.wave.height = Math.round(ui.wave.clientHeight * dpr);
    ui.vu.height = Math.max(40, Math.round(ui.vu.clientHeight * dpr));
  }).observe($('.dmid', r));
  // soltar archivos sobre el plato
  r.addEventListener('dragover', e => { e.preventDefault(); r.classList.add('drop'); });
  r.addEventListener('dragleave', () => r.classList.remove('drop'));
  r.addEventListener('drop', async e => {
    e.preventDefault(); e.stopPropagation(); r.classList.remove('drop');
    const lrc = [...(e.dataTransfer.files || [])].find(f => /\.lrc$/i.test(f.name));
    if (lrc && d.track) { const ly = parseLRC(await lrc.text()); if (ly.lines.length) { saveLyrics(d, ly); toast('Letra cargada.'); } return; }
    const ts = await tracksFromDrop(e); if (ts[0]) { const pi = plIndexOfTrack(ts[0]); d.load(ts[0], { plUid: pi >= 0 ? pl().items[pi].uid : null }); }
  });
  d.updTitle(); d.applyStems(); d.updHot();
}

/* ---------------- dibujo del plato giradiscos ---------------- */
function drawPlatter(d, dt) {
  const cv = d.ui.plat, g = cv.getContext('2d'), S = cv.width; if (!S) return;
  if (d.playing) d.angle += dt * 2 * Math.PI * (33.333 / 60) * d.el.playbackRate;
  g.clearRect(0, 0, S, S);
  const cx = S * 0.46, cy = S * 0.52, R = S * 0.40, col = d.side ? '#ff3d57' : '#2f9bff';
  // base y plato con puntos estroboscópicos
  g.fillStyle = '#171a20'; g.beginPath(); g.arc(cx, cy, R * 1.09, 0, 7); g.fill();
  g.save(); g.translate(cx, cy); g.rotate(d.angle * 0.999);
  for (let i = 0; i < 72; i++) { g.rotate(Math.PI * 2 / 72); g.fillStyle = i % 2 ? '#3a3f48' : '#5d6470'; g.fillRect(R * 1.03, -S * 0.004, S * 0.012, S * 0.008); }
  g.restore();
  // vinilo
  const vg = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R); vg.addColorStop(0, '#151515'); vg.addColorStop(1, '#050505');
  g.fillStyle = vg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  g.lineWidth = Math.max(1, S * 0.002);
  for (let rr = R * 0.38; rr < R * 0.98; rr += R * 0.035) { g.strokeStyle = `rgba(255,255,255,${0.03 + (rr / R) * 0.025})`; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.stroke(); }
  // brillo fijo
  if (g.createConicGradient) {
    const cg = g.createConicGradient(-0.6, cx, cy);
    cg.addColorStop(0, 'rgba(255,255,255,0)'); cg.addColorStop(0.07, 'rgba(255,255,255,.09)'); cg.addColorStop(0.14, 'rgba(255,255,255,0)');
    cg.addColorStop(0.5, 'rgba(255,255,255,0)'); cg.addColorStop(0.57, 'rgba(255,255,255,.07)'); cg.addColorStop(0.64, 'rgba(255,255,255,0)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.arc(cx, cy, R * 0.35, 0, 7, true); g.fill();
  }
  // progreso alrededor
  const p = d.duration ? clamp((d.time - d.inPt) / Math.max(0.1, d.end - d.inPt), 0, 1) : 0;
  g.strokeStyle = col; g.globalAlpha = 0.85; g.lineWidth = S * 0.012; g.beginPath(); g.arc(cx, cy, R * 1.075, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke(); g.globalAlpha = 1;
  // etiqueta giratoria
  g.save(); g.translate(cx, cy); g.rotate(d.angle);
  const lg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.34); lg.addColorStop(0, col); lg.addColorStop(1, d.side ? '#8a1022' : '#0b4f99');
  g.fillStyle = lg; g.beginPath(); g.arc(0, 0, R * 0.34, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.9)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(S * 0.045)}px system-ui`; g.fillText('ZAHU', 0, -R * 0.17);
  if (d.track) {
    g.font = `600 ${Math.round(S * 0.032)}px system-ui`; g.fillText(trunc(g, d.track.title, R * 0.56), 0, R * 0.12);
    g.font = `${Math.round(S * 0.026)}px system-ui`; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(trunc(g, d.track.artist || '', R * 0.5), 0, R * 0.21);
  }
  g.fillStyle = '#fff'; g.fillRect(R * 0.2, -S * 0.004, R * 0.12, S * 0.008);
  g.restore();
  g.fillStyle = '#ccc'; g.beginPath(); g.arc(cx, cy, S * 0.012, 0, 7); g.fill();
  // brazo con aguja
  const px = S * 0.88, py = S * 0.12, D = Math.hypot(cx - px, cy - py), Larm = D * 0.98, a0 = Math.atan2(cy - py, cx - px);
  const phiFor = rr => Math.acos(clamp((Larm * Larm + D * D - rr * rr) / (2 * Larm * D), -1, 1));
  let phi = d.track ? phiFor(R * 0.93) + (phiFor(R * 0.38) - phiFor(R * 0.93)) * p : 0.95;
  if (d.track && !d.playing && p === 0) phi = 0.95 * 0.3 + phiFor(R * 0.93) * 0.7;
  const aa = a0 - phi, tx = px + Larm * Math.cos(aa), ty = py + Larm * Math.sin(aa);
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = S * 0.022; g.beginPath(); g.moveTo(px + 4, py + 6); g.lineTo(tx + 4, ty + 6); g.stroke();
  g.strokeStyle = '#c9ced6'; g.lineWidth = S * 0.016; g.beginPath(); g.moveTo(px, py); g.lineTo(tx, ty); g.stroke();
  g.save(); g.translate(tx, ty); g.rotate(aa + 0.5); g.fillStyle = '#e6e9ee'; g.fillRect(-S * 0.015, -S * 0.03, S * 0.05, S * 0.06); g.fillStyle = col; g.fillRect(S * 0.02, -S * 0.012, S * 0.012, S * 0.024); g.restore();
  g.fillStyle = '#2a2f37'; g.beginPath(); g.arc(px, py, S * 0.05, 0, 7); g.fill();
  g.fillStyle = '#8a919c'; g.beginPath(); g.arc(px, py, S * 0.028, 0, 7); g.fill();
  const bx = px - Math.cos(aa) * S * 0.09, by = py - Math.sin(aa) * S * 0.09;
  g.strokeStyle = '#c9ced6'; g.lineWidth = S * 0.014; g.beginPath(); g.moveTo(px, py); g.lineTo(bx, by); g.stroke();
  g.fillStyle = '#555c66'; g.beginPath(); g.arc(bx, by, S * 0.03, 0, 7); g.fill();
}
function trunc(g, s, w) { if (g.measureText(s).width <= w) return s; while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
function drawWave(d) {
  const cv = d.ui.wave, g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  if (!d.track) return;
  if (d.waveImg) g.drawImage(d.waveImg, 0, 0, W, H);
  else { g.fillStyle = '#1b2028'; g.fillRect(0, H / 2 - 1, W, 2); }
  const D = d.duration || 1, x = t => t / D * W;
  g.fillStyle = 'rgba(0,0,0,.55)';
  if (d.inPt > 0) g.fillRect(0, 0, x(d.inPt), H);
  if (d.outPt) g.fillRect(x(d.outPt), 0, W - x(d.outPt), H);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x(d.inPt), 0, Math.max(0, x(d.time) - x(d.inPt)), H);
  g.fillStyle = '#35d07f'; if (d.inPt > 0) g.fillRect(x(d.inPt) - 1, 0, 3, H);
  g.fillStyle = '#ff3b4f'; if (d.outPt) g.fillRect(x(d.outPt) - 1, 0, 3, H);
  g.fillStyle = d.side ? '#ff3d57' : '#2f9bff';
  d.hot.forEach((h, i) => { if (h == null) return; const xx = x(h); g.fillRect(xx - 1, 0, 2, H); g.font = `${Math.round(H * 0.25)}px system-ui`; g.fillText(String(i + 1), xx + 3, H * 0.28); });
  g.fillStyle = '#fff'; g.fillRect(x(d.time) - 1, 0, 2, H);
}

/* =====================================================================
   CROSSFADER, MEZCLADOR, MICRÓFONO
   ===================================================================== */
const XF = { v: 0 };
function xfGains(v) {
  if (settings.xfCurve === 'sharp') return [v < 0.9 ? 1 : (1 - v) / 0.1, v > 0.1 ? 1 : v / 0.1];
  return [Math.cos(v * Math.PI / 2), Math.sin(v * Math.PI / 2)];
}
function setXF(v, fromUI) {
  XF.v = clamp(v, 0, 1); const [a, b] = xfGains(XF.v), now = ctx.currentTime;
  decks[0].xG.gain.setTargetAtTime(a, now, 0.008); decks[1].xG.gain.setTargetAtTime(b, now, 0.008);
  if (!fromUI) $('#xf').value = XF.v;
}
async function toggleMic() {
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop()); micStream = null; if (micSrc) micSrc.disconnect(); micSrc = null;
    micG.gain.setTargetAtTime(0, ctx.currentTime, 0.02); $('#btnMic').classList.remove('on'); setTalk(false); return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: settings.inId ? { exact: settings.inId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    micSrc = ctx.createMediaStreamSource(micStream); micSrc.connect(micG);
    micG.gain.setTargetAtTime(settings.micVol * 1.5, ctx.currentTime, 0.02); $('#btnMic').classList.add('on');
    toast('Micrófono activado. Usa auriculares para evitar acoples.');
  } catch (e) { micStream = null; toast('No se pudo abrir el micrófono: ' + e.message); }
}
let talk = false;
function setTalk(v) { talk = v; duckG.gain.setTargetAtTime(v ? 0.25 : 1, ctx.currentTime, 0.08); $('#btnTalk').classList.toggle('on', v); }

/* =====================================================================
   PANTALLA CENTRAL / VÍDEO / KARAOKE
   ===================================================================== */
let freqData = null, outWin = null, outCanvas = null, bassLevel = 0;
function leadDeck() {
  if (AM.trans) return (ctx.currentTime - AM.trans.t0) / AM.trans.dur > 0.5 ? AM.trans.to : AM.trans.from;
  const [a, b] = decks; if (!a.track) return b.track ? b : null; if (!b.track) return a;
  return b.weight > a.weight ? b : a.weight > 0 ? a : (XF.v > 0.5 ? b : a);
}
function renderScreen(g, W, H) {
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const vid = d => settings.mode === 'video' && d.track && d.track.kind === 'video' && d.el.readyState >= 2;
  const [A, B] = decks, la = vid(A), lb = vid(B);
  if (!la && !lb) drawViz(g, W, H);
  else {
    if (la) drawVideo(g, A.el, W, H); else drawViz(g, W, H);
    g.globalAlpha = XF.v;
    if (lb) drawVideo(g, B.el, W, H); else if (la) drawViz(g, W, H);
    g.globalAlpha = 1;
  }
  if (settings.lyricsOn) drawLyrics(g, W, H);
}
function drawVideo(g, v, W, H) {
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9, s = Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
  if (g.globalAlpha >= 1) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
  g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
}
function drawViz(g, W, H) {
  const ga = g.globalAlpha;
  const bg = g.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, Math.max(W, H) * 0.7);
  bg.addColorStop(0, `rgba(${60 + bassLevel * 140},${30 + bassLevel * 40},${10},1)`); bg.addColorStop(0.6, '#0a0806'); bg.addColorStop(1, '#000');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (freqData) {
    const n = 64, bw = W / n;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(Math.pow(i / n, 1.7) * freqData.length * 0.7), v = freqData[idx] / 255, h = v * H * 0.42;
      const hue = 30 + i * 2.6; g.fillStyle = `hsla(${hue},95%,${45 + v * 20}%,${ga})`;
      g.fillRect(i * bw + 1, H - h, bw - 2, h);
      g.fillStyle = `hsla(${hue},95%,60%,${ga * 0.25})`; g.fillRect(i * bw + 1, 0, bw - 2, h * 0.35);
    }
  }
  const ld = leadDeck();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(H * 0.09)}px system-ui`;
  const tg = g.createLinearGradient(W / 2 - H * 0.3, 0, W / 2 + H * 0.3, 0); tg.addColorStop(0, '#ffcf4a'); tg.addColorStop(1, '#ff7a1a');
  g.fillStyle = tg; g.fillText('ZAHU DJ', W / 2, H * (settings.lyricsOn && ld && ld.lyrics ? 0.15 : 0.34));
  if (ld && ld.track && !(settings.lyricsOn && ld.lyrics)) {
    g.fillStyle = '#fff'; g.font = `700 ${Math.round(H * 0.055)}px system-ui`; g.fillText(trunc(g, ld.track.title, W * 0.9), W / 2, H * 0.5);
    g.fillStyle = 'rgba(255,255,255,.65)'; g.font = `${Math.round(H * 0.04)}px system-ui`; g.fillText(trunc(g, ld.track.artist || '', W * 0.9), W / 2, H * 0.58);
  }
  g.globalAlpha = ga;
}
function drawLyrics(g, W, H) {
  const d = leadDeck(); if (!d || !d.lyrics) return;
  const L = d.lyrics.lines, t = d.time + 0.05; let i = -1;
  for (let k = 0; k < L.length; k++) { if (L[k].t <= t) i = k; else break; }
  const fs = Math.round(H * 0.068), cyBase = settings.mode === 'video' && d.track.kind === 'video' ? H * 0.78 : H * 0.52;
  const ga = g.globalAlpha; g.globalAlpha = 1;
  const boxH = fs * 3.9; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, cyBase - boxH / 2, W, boxH);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const drawLine = (line, y, size, mode) => {
    if (!line) return;
    g.font = `800 ${size}px system-ui`; const sp = g.measureText(' ').width;
    const ws = line.words; let total = ws.reduce((s, w) => s + g.measureText(w.w).width + sp, -sp);
    let sc = 1; if (total > W * 0.94) { sc = W * 0.94 / total; size = Math.floor(size * sc); g.font = `800 ${size}px system-ui`; total = ws.reduce((s, w) => s + g.measureText(w.w).width, 0) + sp * sc * (ws.length - 1); }
    const sp2 = g.measureText(' ').width; let x = (W - total) / 2;
    for (const w of ws) {
      const ww = g.measureText(w.w).width;
      g.fillStyle = mode === 'cur' ? 'rgba(255,255,255,.92)' : mode === 'prev' ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.5)';
      g.lineWidth = Math.max(2, size * 0.09); g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(w.w, x, y); g.fillText(w.w, x, y);
      if (mode === 'cur') {
        const pr = clamp((t - w.t) / Math.max(0.05, w.e - w.t), 0, 1);
        if (pr > 0) { g.save(); g.beginPath(); g.rect(x, y - size, ww * pr, size * 2); g.clip(); g.fillStyle = '#ffc62e'; g.fillText(w.w, x, y); g.restore(); }
      }
      x += ww + sp2;
    }
  };
  if (i < 0) { drawLine(L[0], cyBase, fs * 0.85, 'next'); g.globalAlpha = ga; return; }
  drawLine(L[i - 1], cyBase - fs * 1.25, fs * 0.6, 'prev');
  drawLine(L[i], cyBase, fs, t > L[i].e + 0.6 ? 'prev' : 'cur');
  drawLine(L[i + 1], cyBase + fs * 1.25, fs * 0.7, 'next');
  g.globalAlpha = ga;
}
function detachVideo() {
  if (outWin && !outWin.closed) { outWin.focus(); return; }
  outWin = window.open('', 'zahu_salida', 'width=1024,height=576');
  if (!outWin) return toast('No se pudo abrir la ventana de vídeo.');
  const doc = outWin.document;
  doc.open(); doc.write(`<!doctype html><html><head><title>ZAHU DJ — Salida de vídeo</title><style>html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}canvas{width:100%;height:100%;display:block}#h{position:fixed;top:10px;left:50%;transform:translateX(-50%);color:#ffb21e;font:14px system-ui;background:rgba(0,0,0,.6);padding:6px 12px;border-radius:6px;transition:opacity 1s}</style></head><body><canvas></canvas><div id="h">Arrastra esta ventana a la otra pantalla · doble clic = pantalla completa</div></body></html>`); doc.close();
  outCanvas = doc.querySelector('canvas');
  doc.addEventListener('dblclick', () => doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen().catch(() => { }));
  setTimeout(() => { const h = doc.getElementById('h'); if (h) h.style.opacity = 0; }, 5000);
  const loop = () => {
    if (!outWin || outWin.closed) return dockVideo();
    const dpr = outWin.devicePixelRatio || 1, W = Math.min(1920, Math.round(outWin.innerWidth * dpr)), H = Math.min(1080, Math.round(outWin.innerHeight * dpr));
    if (outCanvas.width !== W || outCanvas.height !== H) { outCanvas.width = W; outCanvas.height = H; }
    renderScreen(outCanvas.getContext('2d'), W, H);
    outWin.requestAnimationFrame(loop);
  };
  outWin.requestAnimationFrame(loop);
  outWin.addEventListener('beforeunload', () => setTimeout(dockVideo, 0));
  $('#center').classList.add('detached'); $('#btnDetach').classList.add('on');
}
function dockVideo() {
  if (outWin && !outWin.closed) outWin.close();
  outWin = null; outCanvas = null; $('#center').classList.remove('detached'); $('#btnDetach').classList.remove('on');
}

/* =====================================================================
   BIBLIOTECA
   ===================================================================== */
const Lib = {
  folders: store.get('folders', []), trees: {}, nodes: new Map(), sel: store.get('libSel', { type: 'all' }),
  sort: store.get('libSort', { key: 'mtime', dir: -1 }), expanded: new Set(store.get('expanded', [])),
  dropped: store.get('dropped', []), memRoots: [], list: [], selected: new Set(), anchor: null
};
const history_ = store.get('history', []);
function regTree(node) {
  Lib.nodes.set(node.path, node);
  node.tracks = node.files.map(f => makeTrack(f)).filter(Boolean);
  node.total = node.tracks.length; node.dirs.forEach(c => { regTree(c); node.total += c.total; });
}
async function scanAll() {
  if (!host) return;
  for (const f of Lib.folders) { $('#libCount').textContent = 'Escaneando ' + f + '…'; const tr = await host.scanFolder(f); Lib.trees[f] = tr; regTree(tr); }
  renderTree(); refreshList();
}
async function addFolders() {
  if (!host) { $('#dirIn').click(); return; }
  const ps = await host.pickFolders(); if (!ps.length) return;
  ps.forEach(p => { if (!Lib.folders.includes(p)) Lib.folders.push(p); });
  store.set('folders', Lib.folders);
  for (const p of ps) { const tr = await host.scanFolder(p); Lib.trees[p] = tr; regTree(tr); Lib.expanded.add(p); }
  Lib.sel = { type: 'folder', path: ps[0] }; renderTree(); refreshList(); toast('Carpeta añadida a la biblioteca.');
}
function addLooseTracks(ts) {
  ts.forEach(t => { if (!Lib.dropped.find(r => r.id === t.id)) Lib.dropped.push(trackRef(t)); });
  if (host) store.set('dropped', Lib.dropped);
  renderTree(); refreshList();
}
function collect(node, deep, out = []) { out.push(...node.tracks); if (deep) node.dirs.forEach(c => collect(c, deep, out)); return out; }
function allTracks() {
  const out = []; Object.values(Lib.trees).forEach(t => collect(t, true, out)); Lib.memRoots.forEach(t => collect(t, true, out));
  Lib.dropped.forEach(r => { const t = trackFromRef(r); if (t) out.push(t); });
  return [...new Set(out)];
}
function selectionTracks() {
  const s = Lib.sel, deep = $('#subdirs').checked;
  if (s.type === 'folder') { const n = Lib.nodes.get(s.path); return n ? collect(n, deep) : []; }
  if (s.type === 'loose') return Lib.dropped.map(trackFromRef).filter(Boolean);
  if (s.type === 'history') return [...new Map(history_.map(h => [h.ref.id, trackFromRef(h.ref)])).values()].filter(Boolean);
  const all = allTracks();
  if (s.type === 'audio') return all.filter(t => t.kind === 'audio');
  if (s.type === 'video') return all.filter(t => t.kind === 'video');
  if (s.type === 'recent') { const lim = Date.now() - 30 * 864e5; return all.filter(t => t.mtime >= lim); }
  if (s.type === 'nolyr') return all.filter(t => !store.get('lyr:' + t.id, null));
  return all;
}
function renderTree() {
  const T = $('#tree'), all = allTracks(), parts = [];
  const item = (sel, icon, name, count, extra = '') => `<div class="tn ${isSel(sel) ? 'sel' : ''}" data-sel='${esc(JSON.stringify(sel))}'><span class="tw"></span><span>${icon}</span><span class="nm">${esc(name)}</span><span class="ct">${count ?? ''}</span>${extra}</div>`;
  const isSel = s => Lib.sel.type === s.type && (s.type !== 'folder' || Lib.sel.path === s.path);
  parts.push(item({ type: 'all' }, '🗂', 'Toda la biblioteca', all.length));
  parts.push(item({ type: 'audio' }, '🎵', 'Música', all.filter(t => t.kind === 'audio').length));
  parts.push(item({ type: 'video' }, '🎬', 'Vídeos', all.filter(t => t.kind === 'video').length));
  parts.push(item({ type: 'recent' }, '🆕', 'Recientes (30 días)', ''));
  parts.push(item({ type: 'history' }, '🕘', 'Historial', ''));
  if (Lib.dropped.length) parts.push(item({ type: 'loose' }, '📥', 'Archivos sueltos', Lib.dropped.length));
  parts.push('<div class="tsep"></div>');
  const walk = (n, depth, root) => {
    const open = Lib.expanded.has(n.path), sel = { type: 'folder', path: n.path };
    parts.push(`<div class="tn ${isSel(sel) ? 'sel' : ''}" style="padding-left:${6 + depth * 12}px" data-sel='${esc(JSON.stringify(sel))}'><span class="tw" data-tg="${esc(n.path)}">${n.dirs.length ? (open ? '▾' : '▸') : ''}</span><span>📁</span><span class="nm" title="${esc(n.path)}">${esc(n.name)}</span><span class="ct">${n.total}</span>${root ? `<span class="rm" data-rm="${esc(n.path)}" title="Quitar de la biblioteca">✕</span>` : ''}</div>`);
    if (open) n.dirs.forEach(c => walk(c, depth + 1, false));
  };
  Object.values(Lib.trees).forEach(t => walk(t, 0, true));
  Lib.memRoots.forEach(t => walk(t, 0, false));
  if (!Object.keys(Lib.trees).length && !Lib.memRoots.length) parts.push('<div class="empty" style="padding:12px;font-size:11px">Sin carpetas todavía.</div>');
  T.innerHTML = parts.join('');
}
$('#tree').addEventListener('click', e => {
  const tg = e.target.closest('[data-tg]'), rm = e.target.closest('[data-rm]');
  if (rm) {
    const p = rm.dataset.rm; if (!confirm(`¿Quitar "${p}" de la biblioteca? (No se borra nada del disco)`)) return;
    Lib.folders = Lib.folders.filter(f => f !== p); delete Lib.trees[p]; store.set('folders', Lib.folders);
    if (Lib.sel.path === p) Lib.sel = { type: 'all' }; renderTree(); refreshList(); return;
  }
  if (tg && tg.textContent) { const p = tg.dataset.tg; Lib.expanded.has(p) ? Lib.expanded.delete(p) : Lib.expanded.add(p); store.set('expanded', [...Lib.expanded]); renderTree(); return; }
  const n = e.target.closest('.tn'); if (!n) return;
  Lib.sel = JSON.parse(n.dataset.sel); store.set('libSel', Lib.sel); renderTree(); refreshList();
});
function sortVal(t, k) {
  const m = meta[t.id] || {};
  switch (k) { case 'bpm': return m.bpm || 0; case 'dur': return m.dur || 0; case 'key': return m.key ? m.key.pc + (m.key.minor ? 12 : 0) : 99; case 'mtime': return t.mtime || 0; case 'kind': return t.kind; case 'artist': return (t.artist || '').toLowerCase(); default: return (t.title || '').toLowerCase(); }
}
let listTimer = 0;
function refreshList() { clearTimeout(listTimer); listTimer = setTimeout(doRefreshList, 30); }
function doRefreshList() {
  const q = $('#search').value.trim().toLowerCase(), tf = $('#typeF').value;
  const from = $('#dFrom').value ? new Date($('#dFrom').value + 'T00:00:00').getTime() : 0;
  const to = $('#dTo').value ? new Date($('#dTo').value + 'T23:59:59').getTime() : Infinity;
  const words = q.split(/\s+/).filter(Boolean);
  let list = selectionTracks().filter(t =>
    (tf === 'all' || t.kind === tf) && (t.mtime || 0) >= from && (t.mtime || 0) <= to &&
    words.every(w => (t.title + ' ' + t.artist + ' ' + t.name).toLowerCase().includes(w)));
  const { key, dir } = Lib.sort;
  list.sort((a, b) => { const x = sortVal(a, key), y = sortVal(b, key); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  Lib.list = list; Lib.shown = 400; renderRows();
  $$('.lhead span').forEach(s => s.className = s.dataset.sort === key ? 's' + dir : '');
}
const playedIds = () => new Set(history_.map(h => h.ref.id));
function rowHTML(t, played) {
  const m = meta[t.id] || {}, cls = ['row', Lib.selected.has(t.id) ? 'sel' : '', played.has(t.id) ? 'played' : '', decks[0].track === t ? 'inA' : '', decks[1].track === t ? 'inB' : ''].join(' ');
  return `<div class="${cls}" draggable="true" data-id="${esc(t.id)}"><span class="c-t" title="${esc(t.name)}">${t.kind === 'video' ? '🎬 ' : ''}${esc(t.title)}</span><span class="c-a">${esc(t.artist)}</span><span class="c-b">${m.bpm ? m.bpm.toFixed(1) : ''}</span><span class="c-k">${m.key ? keyName(m.key.pc, m.key.minor).split(' · ')[1] : ''}</span><span class="c-d">${m.dur ? fmtDur(m.dur) : ''}</span><span class="c-n">${fmtDate(t.mtime)}</span><span class="c-x">${t.kind === 'video' ? 'Vídeo' : extOf(t.name).toUpperCase()}</span><span class="acts"><button class="la" data-a="A" title="Cargar en A">A</button><button class="lb" data-a="B" title="Cargar en B">B</button><button data-a="+" title="Añadir a la lista">＋</button></span></div>`;
}
function renderRows() {
  const R = $('#rows'), list = Lib.list, played = playedIds();
  $('#libCount').textContent = `${list.length} archivo${list.length === 1 ? '' : 's'}`;
  if (!list.length) { R.innerHTML = `<div class="empty">${allTracks().length ? 'No hay resultados con estos filtros.' : 'Pulsa <b>＋ Carpeta</b> para añadir tu música y vídeos, o arrastra archivos aquí.'}</div>`; return; }
  const n = Math.min(list.length, Lib.shown);
  R.innerHTML = list.slice(0, n).map(t => rowHTML(t, played)).join('') + (n < list.length ? `<div class="more"><button id="showMore">Mostrar más (${list.length - n} restantes)</button></div>` : '');
  list.slice(0, Math.min(n, 300)).forEach(t => { if (!dur(t)) probe(t); });
}
function renderMarks() { if (Lib.list.length) renderRows(); renderPL(); }
function updateRowMeta(t) {
  const r = $(`#rows .row[data-id="${CSS.escape(t.id)}"]`); if (!r) return;
  const m = meta[t.id] || {};
  $('.c-d', r).textContent = m.dur ? fmtDur(m.dur) : ''; $('.c-b', r).textContent = m.bpm ? m.bpm.toFixed(1) : '';
  $('.c-k', r).textContent = m.key ? keyName(m.key.pc, m.key.minor).split(' · ')[1] : '';
}
$('#rows').addEventListener('click', e => {
  if (e.target.id === 'showMore') { Lib.shown += 600; renderRows(); return; }
  const row = e.target.closest('.row'); if (!row) return; const t = Tracks.get(row.dataset.id);
  const a = e.target.closest('[data-a]');
  if (a) { if (a.dataset.a === '+') addToPL([t]); else decks[a.dataset.a === 'A' ? 0 : 1].load(t); return; }
  if (e.shiftKey && Lib.anchor) {
    const ids = Lib.list.map(x => x.id), i0 = ids.indexOf(Lib.anchor), i1 = ids.indexOf(t.id);
    ids.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).forEach(id => Lib.selected.add(id));
  } else if (e.ctrlKey || e.metaKey) { Lib.selected.has(t.id) ? Lib.selected.delete(t.id) : Lib.selected.add(t.id); Lib.anchor = t.id; }
  else { Lib.selected.clear(); Lib.selected.add(t.id); Lib.anchor = t.id; }
  $$('#rows .row').forEach(r => r.classList.toggle('sel', Lib.selected.has(r.dataset.id)));
});
$('#rows').addEventListener('dblclick', e => {
  const row = e.target.closest('.row'); if (!row || e.target.closest('[data-a]')) return;
  const t = Tracks.get(row.dataset.id), [a, b] = decks;
  (a.playing && !b.playing ? b : b.playing && !a.playing ? a : (a.track ? b : a)).load(t);
});
$('#rows').addEventListener('dragstart', e => {
  const row = e.target.closest('.row'); if (!row) return;
  if (!Lib.selected.has(row.dataset.id)) { Lib.selected.clear(); Lib.selected.add(row.dataset.id); }
  const ids = Lib.list.filter(t => Lib.selected.has(t.id)).map(t => t.id);
  e.dataTransfer.setData('application/x-zahu', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copy';
});
$$('.lhead span[data-sort]').forEach(s => s.onclick = () => {
  const k = s.dataset.sort; Lib.sort = { key: k, dir: Lib.sort.key === k ? -Lib.sort.dir : (k === 'mtime' ? -1 : 1) }; store.set('libSort', Lib.sort); refreshList();
});
['#search', '#typeF', '#dFrom', '#dTo', '#subdirs'].forEach(s => $(s).addEventListener(s === '#search' ? 'input' : 'change', refreshList));

// duraciones en segundo plano
const probeQ = []; let probing = false; const probeEl = document.createElement('audio'); probeEl.preload = 'metadata'; probeEl.muted = true;
function probe(t) { if (dur(t) || t._probing || !available(t)) return; t._probing = true; probeQ.push(t); runProbe(); }
function runProbe() {
  if (probing) return; const t = probeQ.shift(); if (!t) return; probing = true; let done = false;
  const fin = () => { if (done) return; done = true; clearTimeout(to); probing = false; probeEl.onloadedmetadata = probeEl.onerror = null; updateRowMeta(t); schedulePL(); setTimeout(runProbe, 0); };
  probeEl.onloadedmetadata = () => { if (isFinite(probeEl.duration) && probeEl.duration > 0) { (meta[t.id] ||= {}).dur = probeEl.duration; metaDirty = true; } fin(); };
  probeEl.onerror = fin; const to = setTimeout(fin, 8000); probeEl.src = trackURL(t);
}

// arrastrar y soltar desde el sistema
async function tracksFromDrop(e) {
  const dt = e.dataTransfer, internal = dt.getData('application/x-zahu');
  if (internal) return JSON.parse(internal).map(id => Tracks.get(id)).filter(Boolean);
  const pli = dt.getData('application/x-zahu-pl');
  if (pli) { const it = pl().items[Number(pli)]; const t = it && trackFromRef(it.ref); return t ? [t] : []; }
  const out = [], files = [...(dt.files || [])];
  for (const f of files) {
    if (host) {
      const p = host.pathForFile(f); if (!p) continue;
      const st = await host.stat(p); if (!st) continue;
      if (st.isDir) {
        if (!Lib.folders.includes(p)) { Lib.folders.push(p); store.set('folders', Lib.folders); }
        const tr = await host.scanFolder(p); Lib.trees[p] = tr; regTree(tr); out.push(...collect(tr, true)); renderTree(); toast('Carpeta añadida a la biblioteca.');
      } else { const t = makeTrack({ path: p, name: st.name, size: st.size, mtime: st.mtime }); if (t) out.push(t); }
    } else { const t = makeTrack({ file: f, name: f.name, size: f.size, mtime: f.lastModified }); if (t) out.push(t); }
  }
  const loose = out.filter(t => !Object.values(Lib.trees).some(tr => t.path && t.path.startsWith(tr.path)));
  if (loose.length) addLooseTracks(loose);
  return out;
}
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => { e.preventDefault(); if (e.dataTransfer.files && e.dataTransfer.files.length) { const ts = await tracksFromDrop(e); if (ts.length) { Lib.sel = { type: 'loose' }; if (!Lib.dropped.length) Lib.sel = { type: 'all' }; renderTree(); refreshList(); toast(`${ts.length} archivo(s) añadidos.`); } } });
$('#rows').addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); $('#rows').classList.add('drop'); } });
$('#rows').addEventListener('dragleave', () => $('#rows').classList.remove('drop'));
$('#rows').addEventListener('drop', () => $('#rows').classList.remove('drop'));

// modo navegador: carpeta mediante selector
$('#dirIn').addEventListener('change', e => {
  const files = [...e.target.files]; if (!files.length) return;
  const rootName = (files[0].webkitRelativePath || '').split('/')[0] || 'Carpeta';
  const root = { name: rootName, path: 'mem-dir:' + rootName + ':' + uid(), dirs: [], files: [] }, map = new Map([[rootName, root]]);
  for (const f of files) {
    if (!kindOf(f.name)) continue;
    const segs = f.webkitRelativePath.split('/'); let node = root, acc = rootName;
    for (let i = 1; i < segs.length - 1; i++) {
      acc += '/' + segs[i]; let n = map.get(acc);
      if (!n) { n = { name: segs[i], path: root.path + '/' + acc, dirs: [], files: [] }; map.set(acc, n); node.dirs.push(n); }
      node = n;
    }
    node.files.push({ file: f, name: f.name, size: f.size, mtime: f.lastModified });
  }
  regTree(root); Lib.memRoots.push(root); Lib.expanded.add(root.path); Lib.sel = { type: 'folder', path: root.path };
  renderTree(); refreshList(); e.target.value = '';
});
$('#fileIn').addEventListener('change', e => {
  const ts = [...e.target.files].map(f => makeTrack({ file: f, name: f.name, size: f.size, mtime: f.lastModified })).filter(Boolean);
  addLooseTracks(ts); Lib.sel = { type: 'loose' }; renderTree(); refreshList(); e.target.value = '';
});
async function addFiles() {
  if (!host) { $('#fileIn').click(); return; }
  const fs_ = await host.pickFiles(); const ts = fs_.map(makeTrack).filter(Boolean); if (!ts.length) return;
  addLooseTracks(ts); Lib.sel = { type: 'loose' }; renderTree(); refreshList();
}

/* =====================================================================
   LISTAS DE REPRODUCCIÓN
   ===================================================================== */
let PLs = store.get('playlists', null) || [{ id: uid(), name: 'Mi lista', items: [] }];
let curPL = store.get('curPL', PLs[0].id);
const pl = () => PLs.find(p => p.id === curPL) || PLs[0];
const savePL = () => { store.set('playlists', PLs); store.set('curPL', curPL); };
function addToPL(ts, at) {
  const items = ts.map(t => ({ uid: uid(), ref: trackRef(t), played: false }));
  const L = pl().items; if (at == null || at > L.length) at = L.length;
  L.splice(at, 0, ...items);
  if (AM.idx >= at && AM.idx >= 0) AM.idx += items.length;
  savePL(); renderPL(); ts.forEach(probe); toast(`${ts.length} añadida(s) a "${pl().name}".`, 1800);
}
const plIndexOfUid = u => pl().items.findIndex(i => i.uid === u);
const plIndexOfTrack = t => pl().items.findIndex(i => i.ref.id === t.id);
let plTimer = 0;
function schedulePL() { clearTimeout(plTimer); plTimer = setTimeout(renderPL, 120); }
function renderPL() {
  const sel = $('#plSel'); sel.innerHTML = PLs.map(p => `<option value="${p.id}" ${p.id === curPL ? 'selected' : ''}>${esc(p.name)} (${p.items.length})</option>`).join('');
  const L = pl().items, box = $('#plItems');
  const playingU = new Set(decks.filter(d => d.playing && d.plUid).map(d => d.plUid));
  const nextI = AM.on ? amNextIndex() : -1;
  let total = 0, rest = 0, unknown = 0, playedN = 0;
  box.innerHTML = L.length ? L.map((it, i) => {
    const t = trackFromRef(it.ref), av = available(t), d = t ? effDur(t) : 0;
    if (t && !dur(t) && av) probe(t);
    if (!d) unknown++; total += d; if (!it.played) rest += d; else playedN++;
    const cls = ['pli', it.played ? 'played' : '', playingU.has(it.uid) ? 'playing' : '', i === nextI ? 'next' : '', av ? '' : 'missing'].join(' ');
    return `<div class="${cls}" draggable="true" data-i="${i}" title="${esc(it.ref.path || it.ref.name)}"><span class="n">${playingU.has(it.uid) ? '▶' : i + 1}</span><span class="t">${t && t.kind === 'video' ? '🎬 ' : ''}${esc(t ? t.title : it.ref.name)} <small>${esc(t ? t.artist : '')}</small></span><span class="d">${d ? fmtDur(d) : '--:--'}</span><span class="x" data-x="${i}" title="Quitar">✕</span></div>`;
  }).join('') : '<div class="plempty">Arrastra canciones aquí o pulsa ＋ en la biblioteca.<br>La lista se guarda sola.</div>';
  $('#plTot').innerHTML = `Total: <b>${fmtHMS(total)}</b> · ${L.length} pistas · Restante: <b>${fmtHMS(rest)}</b> · Reproducidas: ${playedN}${unknown ? ` · <span title="Calculando duración">(${unknown} sin duración)</span>` : ''}`;
}
$('#plSel').onchange = e => { curPL = e.target.value; AM.idx = -1; savePL(); renderPL(); };
$('#plNew').onclick = async () => { const n = await ask('Nombre de la nueva lista', `Lista ${new Date().toLocaleDateString('es-ES')}`); if (!n) return; const p = { id: uid(), name: n, items: [] }; PLs.push(p); curPL = p.id; AM.idx = -1; savePL(); renderPL(); };
$('#plRen').onclick = async () => { const n = await ask('Nuevo nombre de la lista', pl().name); if (!n) return; pl().name = n; savePL(); renderPL(); };
$('#plDup').onclick = () => { const p = pl(), c = { id: uid(), name: p.name + ' (copia)', items: p.items.map(i => ({ ...i, uid: uid(), played: false })) }; PLs.push(c); curPL = c.id; savePL(); renderPL(); };
$('#plDel').onclick = () => { if (!confirm(`¿Borrar la lista "${pl().name}"?`)) return; PLs = PLs.filter(p => p.id !== curPL); if (!PLs.length) PLs.push({ id: uid(), name: 'Mi lista', items: [] }); curPL = PLs[0].id; AM.idx = -1; savePL(); renderPL(); };
$('#plClear').onclick = () => { if (pl().items.length && confirm('¿Vaciar la lista?')) { pl().items = []; AM.idx = -1; savePL(); renderPL(); } };
$('#plReset').onclick = () => { pl().items.forEach(i => i.played = false); savePL(); renderPL(); };
$('#plShuf').onclick = () => {
  const L = pl().items, start = Math.max(0, AM.idx + 1), tail = L.slice(start).filter(i => !i.played), head = L.slice(0, start).concat(L.slice(start).filter(i => i.played));
  for (let i = tail.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [tail[i], tail[j]] = [tail[j], tail[i]]; }
  pl().items = head.concat(tail); AM.idx = Math.min(AM.idx, head.length - 1); savePL(); renderPL();
};
$('#plM3U').onclick = () => {
  const lines = ['#EXTM3U'].concat(pl().items.flatMap(i => { const t = trackFromRef(i.ref); return [`#EXTINF:${Math.round(dur(t) || -1)},${t ? label(t) : i.ref.name}`, i.ref.path || i.ref.name]; }));
  saveBlob(new Blob([lines.join('\n')], { type: 'audio/x-mpegurl' }), pl().name.replace(/[\\/:*?"<>|]/g, '') + '.m3u', [{ name: 'Lista M3U', extensions: ['m3u'] }]);
};
const plBox = $('#plItems');
plBox.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (!x) return; const i = Number(x.dataset.x); pl().items.splice(i, 1); if (AM.idx >= i) AM.idx--; savePL(); renderPL(); });
plBox.addEventListener('dblclick', e => { const r = e.target.closest('.pli'); if (r && !e.target.closest('[data-x]')) mixTo(Number(r.dataset.i)); });
plBox.addEventListener('dragstart', e => { const r = e.target.closest('.pli'); if (!r) return; e.dataTransfer.setData('application/x-zahu-pl', r.dataset.i); e.dataTransfer.effectAllowed = 'copyMove'; });
plBox.addEventListener('dragover', e => { e.preventDefault(); plBox.classList.add('drop'); $$('.pli.dragover').forEach(x => x.classList.remove('dragover')); const r = e.target.closest('.pli'); if (r) r.classList.add('dragover'); });
plBox.addEventListener('dragleave', e => { if (!plBox.contains(e.relatedTarget)) { plBox.classList.remove('drop'); $$('.pli.dragover').forEach(x => x.classList.remove('dragover')); } });
plBox.addEventListener('drop', async e => {
  e.preventDefault(); e.stopPropagation(); plBox.classList.remove('drop');
  const r = e.target.closest('.pli'); let at = r ? Number(r.dataset.i) : pl().items.length;
  const from = e.dataTransfer.getData('application/x-zahu-pl');
  if (from !== '') {
    const L = pl().items, fi = Number(from); if (fi === at) return;
    const curU = AM.idx >= 0 && L[AM.idx] ? L[AM.idx].uid : null;
    const [it] = L.splice(fi, 1); if (fi < at) at--; L.splice(at, 0, it);
    if (curU) AM.idx = plIndexOfUid(curU); savePL(); renderPL(); return;
  }
  const ts = await tracksFromDrop(e); if (ts.length) addToPL(ts, at);
});

/* =====================================================================
   AUTOMIX Y TRANSICIONES
   ===================================================================== */
const AM = { on: false, idx: -1, cur: null, trans: null };
function amNextIndex(from = AM.idx) {
  const L = pl().items;
  for (let i = from + 1; i < L.length; i++) if (available(trackFromRef(L[i].ref))) return i;
  if (settings.amLoop) for (let i = 0; i <= Math.min(from, L.length - 1); i++) if (available(trackFromRef(L[i].ref))) { return i; }
  return -1;
}
function markPlayed(d) { const i = d.plUid ? plIndexOfUid(d.plUid) : -1; if (i >= 0) { pl().items[i].played = true; savePL(); } schedulePL(); }
async function playIndex(i, deck) {
  const it = pl().items[i]; if (!it) return;
  const ok = await deck.load(trackFromRef(it.ref), { plUid: it.uid }); if (!ok) return;
  AM.idx = i; AM.cur = deck; setXF(deck.side); deck.play(); renderPL();
  if (AM.on) setTimeout(amPreload, 800);
}
async function amPreload() {
  if (!AM.cur) return; const other = otherDeck(AM.cur), ni = amNextIndex(); if (ni < 0 || other.playing || other._loading) return;
  const it = pl().items[ni]; if (other.plUid === it.uid && other.track) return;
  other._loading = true; try { await other.load(trackFromRef(it.ref), { plUid: it.uid }); } finally { other._loading = false; }
  renderPL();
}
function setAuto(on) {
  AM.on = on; $('#amOn').classList.toggle('on', on); $('#amState').textContent = on ? 'AUTOMIX ON' : 'AUTOMIX OFF'; $('#amState').classList.toggle('on', on);
  if (!on) { renderPL(); return; }
  const playing = decks.filter(d => d.playing).sort((a, b) => b.weight - a.weight)[0];
  if (playing) { AM.cur = playing; const i = playing.plUid ? plIndexOfUid(playing.plUid) : -1; if (i >= 0) AM.idx = i; amPreload(); }
  else { let i = pl().items.findIndex((it, k) => k > AM.idx && !it.played && available(trackFromRef(it.ref))); if (i < 0) i = amNextIndex(-1); if (i < 0) { toast('La lista está vacía: añade canciones.'); setAuto(false); return; } playIndex(i, decks[0]); }
  renderPL();
}
function automixTick() {
  if (AM.trans) { stepTransition(); return; }
  if (!AM.on) return;
  let d = AM.cur;
  if (!d || !d.playing) { const o = decks.find(x => x.playing); if (o) { AM.cur = d = o; const i = o.plUid ? plIndexOfUid(o.plUid) : -1; if (i >= 0) AM.idx = i; } else return; }
  if (!d.track || !d.duration) return;
  const ni = amNextIndex(); if (ni < 0) return;
  const other = otherDeck(d), it = pl().items[ni];
  if (other.plUid !== it.uid || !other.track) { if (!other._loading && !other.playing) amPreload(); return; }
  if (other._loading || !other.duration) return;
  const remain = (d.end - d.time) / (d.el.playbackRate || 1);
  const td = settings.amType === 'cut' ? 0.06 : Math.min(settings.amDur, Math.max(1, (d.end - d.inPt) / 3), Math.max(1, (other.end - other.inPt) / 2));
  if (remain <= td) startTransition(d, other, ni, td);
}
function startTransition(from, to, ni, td, type = settings.amType) {
  if (AM.trans) finishTransition();
  AM.trans = { from, to, ni, dur: Math.max(0.05, td), t0: ctx.currentTime, type, swapped: false, killed: false, xf0: XF.v };
  to.resetFx(); to.seek(to.inPt);
  if (settings.amMatch && from.bpm && to.analysis && to.analysis.bpm) {
    const pct = (from.bpm / to.analysis.bpm - 1) * 100;
    if (Math.abs(pct) <= 12) to.setTempo(pct);
  }
  const now = ctx.currentTime;
  if (type === 'bass') to.lo.gain.setValueAtTime(-40, now);
  if (type === 'filter') to.setFilter(0.6);
  if (type === 'dip') { to.autoG.gain.setValueAtTime(0.0001, now); setXF(0.5); }
  if (type === 'echo') from.setEcho(true, 0.55);
  to.play(); renderPL();
}
function stepTransition() {
  const T = AM.trans, p = clamp((ctx.currentTime - T.t0) / T.dur, 0, 1), now = ctx.currentTime, { from, to } = T;
  const target = to.side, ease = p * p * (3 - 2 * p);
  switch (T.type) {
    case 'cut': setXF(target); break;
    case 'filter': setXF(T.xf0 + (target - T.xf0) * ease); from.setFilter(-0.85 * p); to.setFilter(0.6 * (1 - p)); break;
    case 'bass':
      setXF(T.xf0 + (target - T.xf0) * ease);
      if (!T.swapped && p >= 0.5) { T.swapped = true; from.lo.gain.setTargetAtTime(-40, now, 0.05); to.lo.gain.setTargetAtTime(pctToDb(to.ui.knobs.lo.get()), now, 0.05); }
      break;
    case 'echo':
      if (!T.killed && p >= 0.2) { T.killed = true; from.autoG.gain.setTargetAtTime(0.0001, now, 0.04); from.echoSend.gain.setTargetAtTime(0, now + 0.15, 0.02); }
      setXF(T.xf0 + (target - T.xf0) * clamp((p - 0.15) / 0.85, 0, 1)); break;
    case 'dip':
      from.autoG.gain.setTargetAtTime(Math.max(0.0001, 1 - p * 2), now, 0.03);
      to.autoG.gain.setTargetAtTime(Math.max(0.0001, p * 2 - 1), now, 0.03);
      break;
    default: setXF(T.xf0 + (target - T.xf0) * p);
  }
  if (p >= 1) finishTransition();
}
function finishTransition() {
  const T = AM.trans; if (!T) return; AM.trans = null;
  const { from, to } = T; setXF(to.side);
  from.pause(); markPlayed(from);
  if (T.type === 'echo') { from.fb.gain.setTargetAtTime(0, ctx.currentTime + 2, 0.5); setTimeout(() => { if (!from.playing) from.resetFx(); }, 4500); }
  else from.resetFx();
  to.autoG.gain.setTargetAtTime(1, ctx.currentTime, 0.02); to.setFilter(0);
  to.setEq('lo', to.ui.knobs.lo.get());
  AM.cur = to; AM.idx = T.ni; renderPL();
  if (AM.on) setTimeout(amPreload, 2500);
}
function onDeckFinished(d) {
  markPlayed(d);
  if (AM.trans && AM.trans.from === d) { finishTransition(); return; }
  if (AM.on && (AM.cur === d || !AM.cur)) {
    const ni = amNextIndex(); if (ni < 0) { toast('Fin de la lista.'); return; }
    const o = otherDeck(d);
    if (o.plUid === pl().items[ni].uid && o.track) startTransition(d, o, ni, 0.06, 'cut'); else playIndex(ni, o);
  }
}
function leadPlaying() { return decks.filter(d => d.playing).sort((a, b) => b.weight - a.weight)[0] || null; }
async function mixTo(i, td = settings.amDur) {
  const it = pl().items[i]; if (!it) return;
  const cur = leadPlaying();
  if (!cur) { playIndex(i, decks[0].track && !decks[1].track ? decks[1] : decks[0]); return; }
  const o = otherDeck(cur);
  if (o.plUid !== it.uid || !o.track) { const ok = await o.load(trackFromRef(it.ref), { plUid: it.uid }); if (!ok) return; }
  AM.cur = cur; startTransition(cur, o, i, settings.amType === 'cut' ? 0.06 : td);
}
function mixNext() {
  const cur = leadPlaying();
  if (cur && cur.plUid) { const i = plIndexOfUid(cur.plUid); if (i >= 0) AM.idx = i; }
  const ni = amNextIndex(); if (ni < 0) return toast('No hay más canciones en la lista.');
  mixTo(ni);
}
function mixPrev() {
  const cur = leadPlaying(); let i = cur && cur.plUid ? plIndexOfUid(cur.plUid) : AM.idx;
  i = Math.max(0, i - 1); const it = pl().items[i]; if (!it) return;
  const d = cur || decks[0];
  d.load(trackFromRef(it.ref), { plUid: it.uid }).then(ok => { if (ok) { AM.idx = i; AM.cur = d; setXF(d.side); d.play(); renderPL(); } });
}
function loadAdjacent(d, dir) {
  const i = d.plUid ? plIndexOfUid(d.plUid) : AM.idx, j = i + dir, it = pl().items[j];
  if (!it) return toast(dir > 0 ? 'No hay siguiente en la lista.' : 'No hay anterior en la lista.');
  d.load(trackFromRef(it.ref), { plUid: it.uid });
}
function playPause() {
  const lead = leadPlaying();
  if (lead) { decks.forEach(d => d.playing && d.pause()); AM._paused = lead; return; }
  if (AM._paused && AM._paused.track) { AM._paused.play(); AM._paused = null; return; }
  const d = decks.find(x => x.track); if (d) { d.play(); return; }
  setAuto(true);
}

/* =====================================================================
   IA: separación de pistas y letras
   ===================================================================== */
const aiJobs = {};
if (host) host.onAiProgress(({ job, pct, msg }) => { const d = aiJobs[job]; if (d) d.status(`${msg}<span class="bar"><i style="width:${pct}%"></i></span>${pct}% <button data-cancel="${job}">Cancelar</button>`); });
document.addEventListener('click', e => { const c = e.target.closest('[data-cancel]'); if (c && host) host.aiCancel(c.dataset.cancel); });
function needApp() { toast('Esta función necesita la app de escritorio ZAHU DJ con Python + IA instalados (ver LEEME).', 5000); }
async function aiSeparate(d) {
  if (!d.track) return toast('Carga primero una canción.');
  if (!host || !d.track.path) return needApp();
  const job = 'sep' + uid(); aiJobs[job] = d; const tok = d.loadToken;
  d.status('Preparando separación con IA… (la primera vez descarga el modelo)');
  try {
    const stems = await host.aiSeparate(d.track.path, settings.py, job);
    if (tok !== d.loadToken) return;
    d.track.stems = stems; await d.useStems(stems); d.status('✂ Pistas separadas con IA: voz, coros, batería, bajo e instrumentos.'); d.updTitle();
  } catch (e) { d.status(''); toast('Separación IA fallida: ' + shortErr(e), 7000); }
  delete aiJobs[job];
}
async function aiLyrics(d) {
  if (!d.track) return toast('Carga primero una canción.');
  if (!host || !d.track.path) return needApp();
  const job = 'lyr' + uid(); aiJobs[job] = d; const tok = d.loadToken, t = d.track;
  d.status('Preparando transcripción… (la primera vez descarga el modelo)');
  try {
    const file = t.stems ? t.stems.vocals : t.path;
    const j = await host.aiLyrics(file, { py: settings.py, model: settings.wModel, lang: settings.wLang }, job);
    const ly = whisperToLyrics(j); if (!ly.lines.length) throw new Error('No se detectó letra.');
    if (tok === d.loadToken) { await saveLyrics(d, ly); d.status('🎤 Letra transcrita. Revisa que esté bien: puedes corregirla en LETRA → Escribir y sincronizar.'); }
    else store.set('lyr:' + t.id, ly);
  } catch (e) { d.status(''); toast('Transcripción fallida: ' + shortErr(e), 7000); }
  delete aiJobs[job];
}
function shortErr(e) {
  const m = String(e && e.message || e);
  if (/No module named ['"]?demucs/.test(m)) return 'falta instalar demucs (pip install demucs).';
  if (/No module named ['"]?whisper/.test(m)) return 'falta instalar whisper (pip install openai-whisper).';
  if (/ENOENT|No se pudo ejecutar/.test(m)) return 'no se encuentra Python. Revisa el comando en Ajustes.';
  if (/ffmpeg/i.test(m)) return 'falta ffmpeg en el sistema.';
  return m.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300);
}

/* ---------------- menú de letras y editor de sincronización ---------------- */
function lyricsMenu(d, btn) {
  const m = $('#menu'), r = btn.getBoundingClientRect();
  m.innerHTML = `<button data-l="ai">🤖 Transcribir con IA (Whisper)</button><button data-l="lrc">📂 Cargar archivo .lrc…</button><button data-l="sync">✍️ Escribir y sincronizar…</button>${d.lyrics ? '<button data-l="exp">⇩ Exportar .lrc…</button><button data-l="del">🗑 Quitar letra</button>' : ''}`;
  m.style.display = 'block'; m.style.left = Math.min(innerWidth - 230, r.left) + 'px'; m.style.top = Math.max(8, r.top - m.offsetHeight - 6) + 'px';
  m.onclick = async e => {
    const a = e.target.closest('[data-l]'); if (!a) return; m.style.display = 'none';
    if (!d.track) return toast('Carga primero una canción.');
    switch (a.dataset.l) {
      case 'ai': aiLyrics(d); break;
      case 'lrc': { const inp = $('#lrcIn'); inp.onchange = async () => { const f = inp.files[0]; inp.value = ''; if (!f) return; const ly = parseLRC(await f.text()); if (!ly.lines.length) return toast('Ese archivo no tiene marcas de tiempo LRC.'); saveLyrics(d, ly); toast('Letra cargada.'); }; inp.click(); break; }
      case 'sync': openLyricEditor(d); break;
      case 'exp': saveBlob(new Blob([toLRC(d.lyrics, d.track)], { type: 'text/plain' }), d.track.name.replace(/\.[^.]+$/, '') + '.lrc', [{ name: 'LRC', extensions: ['lrc'] }]); break;
      case 'del': d.lyrics = null; localStorage.removeItem('zahu.lyr:' + d.track.id); d.updTitle(); break;
    }
  };
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu') && !e.target.closest('.lyr')) $('#menu').style.display = 'none'; });
const LE = { d: null, marks: [], lines: [], on: false };
function openLyricEditor(d) {
  LE.d = d; LE.marks = []; LE.on = false;
  $('#lyDeck').textContent = d.id; $('#lyText').value = d.lyrics ? d.lyrics.lines.map(l => l.text).join('\n') : '';
  updLE(); $('#dlgLyrics').showModal();
}
function updLE() {
  LE.lines = $('#lyText').value.split('\n').map(s => s.trim()).filter(Boolean);
  $('#lyNextLine').textContent = LE.lines[LE.marks.length] || (LE.lines.length ? '✔ Todas marcadas' : '—');
  $('#lyCount').textContent = `(${LE.marks.length}/${LE.lines.length})`;
}
$('#lyText').addEventListener('input', updLE);
$('#lyStart').onclick = () => { LE.marks = []; LE.on = true; LE.d.seek(LE.d.inPt); LE.d.play(); updLE(); $('#lyMark').focus(); };
$('#lyMark').onclick = () => { if (!LE.on) { LE.on = true; if (!LE.d.playing) LE.d.play(); } if (LE.marks.length < LE.lines.length) LE.marks.push(LE.d.time - 0.15); updLE(); };
$('#lyUndo').onclick = () => { LE.marks.pop(); updLE(); };
$('#lyCancel').onclick = () => $('#dlgLyrics').close();
$('#lySave').onclick = () => {
  if (!LE.marks.length) return toast('Marca al menos una línea mientras suena la canción.');
  const ly = finishLyrics(LE.marks.map((t, i) => ({ t: Math.max(0, t), text: LE.lines[i], words: null })));
  saveLyrics(LE.d, ly); $('#dlgLyrics').close(); toast('Letra sincronizada y guardada.');
};
$('#dlgLyrics').addEventListener('keydown', e => { if (e.code === 'Space' && document.activeElement !== $('#lyText')) { e.preventDefault(); $('#lyMark').click(); } });

/* =====================================================================
   SAMPLER
   ===================================================================== */
const PADS = [['Bocina', 'horn', '📯'], ['Sirena', 'siren', '🚨'], ['Láser', 'laser', '⚡'], ['Bombo', 'kick', '🥁'], ['Platillo', 'cymbal', '✨'], ['Palmada', 'clap', '👏'], ['Rebobinar', 'rewind', '⏪'], ['Caída', 'drop', '💥']];
const padCustom = store.get('pads', {}); const padBuf = {};
function noiseSrc(d) { const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * d), ctx.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = ctx.createBufferSource(); s.buffer = b; return s; }
function synth(k) {
  const t = ctx.currentTime, out = smpG;
  const env = (g, t0, a, d, pk = 0.8) => { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(pk, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d); };
  const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[0]; };
  switch (k) {
    case 'horn': [0, 0.2, 0.4].forEach((o, j) => { const len = j === 2 ? 0.7 : 0.15; [415, 418, 830].forEach(f => { const s = osc('sawtooth', f), g = ctx.createGain(), lp = biq('lowpass', 2600); chain(s, lp, g, out); env(g, t + o, 0.01, len, 0.22); s.start(t + o); s.stop(t + o + len + 0.1); }); }); break;
    case 'siren': { const s = osc('square', 750), l = osc('sine', 1.7), lg = ctx.createGain(), g = ctx.createGain(), lp = biq('lowpass', 2800); lg.gain.value = 380; l.connect(lg); lg.connect(s.frequency); chain(s, lp, g, out); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.05); g.gain.setValueAtTime(0.25, t + 2); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5); s.start(t); l.start(t); s.stop(t + 2.6); l.stop(t + 2.6); break; }
    case 'laser': { const s = osc('sawtooth', 2400), g = ctx.createGain(); s.frequency.exponentialRampToValueAtTime(60, t + 0.4); chain(s, g, out); env(g, t, 0.005, 0.42, 0.35); s.start(t); s.stop(t + 0.5); break; }
    case 'kick': { const s = osc('sine', 160), g = ctx.createGain(); s.frequency.exponentialRampToValueAtTime(42, t + 0.35); chain(s, g, out); env(g, t, 0.003, 0.45, 1); s.start(t); s.stop(t + 0.5); break; }
    case 'cymbal': { const n = noiseSrc(1.4), h = biq('highpass', 7000), g = ctx.createGain(); chain(n, h, g, out); env(g, t, 0.002, 1.3, 0.5); n.start(t); break; }
    case 'clap': { const n = noiseSrc(0.4), b = biq('bandpass', 1400, 1.2), g = ctx.createGain(); chain(n, b, g, out); g.gain.setValueAtTime(0, t);[0, 0.012, 0.024].forEach(o => { g.gain.setValueAtTime(0.9, t + o); g.gain.exponentialRampToValueAtTime(0.1, t + o + 0.01); }); g.gain.setValueAtTime(0.8, t + 0.035); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); n.start(t); break; }
    case 'rewind': { const s = osc('sawtooth', 900), l = osc('sine', 13), lg = ctx.createGain(), g = ctx.createGain(), b = biq('bandpass', 1200, 0.8); lg.gain.value = 250; l.connect(lg); lg.connect(s.frequency); s.frequency.exponentialRampToValueAtTime(70, t + 1.2); chain(s, b, g, out); env(g, t, 0.02, 1.2, 0.45); s.start(t); l.start(t); s.stop(t + 1.3); l.stop(t + 1.3); break; }
    case 'drop': { const s = osc('sine', 900), g = ctx.createGain(); s.frequency.exponentialRampToValueAtTime(40, t + 1.3); chain(s, g, out); env(g, t, 0.01, 1.4, 0.7); s.start(t); s.stop(t + 1.5); synthDelay('kick', 1.25); break; }
  }
}
function synthDelay(k, s) { setTimeout(() => synth(k), s * 1000); }
async function playPad(i) {
  if (ctx.state !== 'running') ctx.resume();
  const el = $$('.pad')[i]; if (el) { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 150); }
  const c = padCustom[i];
  if (c) {
    try {
      if (!padBuf[i]) { const t = trackFromRef(c); padBuf[i] = await ctx.decodeAudioData(await (await fetch(trackURL(t))).arrayBuffer()); }
      const s = ctx.createBufferSource(); s.buffer = padBuf[i]; s.connect(smpG); s.start(); return;
    } catch { toast('No se pudo reproducir el sonido del pad.'); }
  }
  synth(PADS[i][1]);
}
function renderPads() {
  $('#pads').innerHTML = PADS.map((p, i) => { const c = padCustom[i]; return `<div class="pad ${c ? 'custom' : ''}" data-p="${i}"><b>${c ? '🎵' : p[2]}</b>${esc(c ? parseName(c.name).title : p[0])}<small class="dim">F${i + 1}</small></div>`; }).join('');
}
$('#pads').addEventListener('pointerdown', e => { const p = e.target.closest('.pad'); if (p && e.button === 0) playPad(Number(p.dataset.p)); });
$('#pads').addEventListener('contextmenu', e => { const p = e.target.closest('.pad'); if (!p) return; e.preventDefault(); const i = Number(p.dataset.p); delete padCustom[i]; delete padBuf[i]; store.set('pads', padCustom); renderPads(); });
$('#pads').addEventListener('dragover', e => { const p = e.target.closest('.pad'); if (p) { e.preventDefault(); p.classList.add('drop'); } });
$('#pads').addEventListener('dragleave', e => { const p = e.target.closest('.pad'); if (p) p.classList.remove('drop'); });
$('#pads').addEventListener('drop', async e => {
  const p = e.target.closest('.pad'); if (!p) return; e.preventDefault(); e.stopPropagation(); p.classList.remove('drop');
  const ts = await tracksFromDrop(e); if (!ts[0]) return; const i = Number(p.dataset.p);
  padCustom[i] = trackRef(ts[0]); delete padBuf[i]; if (host) store.set('pads', padCustom); renderPads();
});

/* =====================================================================
   HISTORIAL, GRABACIÓN, GUARDAR ARCHIVOS
   ===================================================================== */
function addHistory(t) { history_.unshift({ ref: trackRef(t), at: Date.now() }); if (history_.length > 1000) history_.length = 1000; if (host) store.set('history', history_); renderHist(); }
function renderHist() {
  $('#hist').innerHTML = history_.length ? history_.slice(0, 300).map(h => { const t = trackFromRef(h.ref), d = new Date(h.at); return `<div class="hi"><span class="h">${pad2(d.getHours())}:${pad2(d.getMinutes())}</span><span class="t" title="${fmtDate(h.at)}">${esc(t ? label(t) : h.ref.name)}</span></div>`; }).join('') : '<div class="plempty">Aquí aparecerá lo que vayas reproduciendo.</div>';
}
$('#histClear').onclick = () => { if (confirm('¿Borrar el historial?')) { history_.length = 0; store.set('history', history_); renderHist(); renderMarks(); } };
$('#histToPl').onclick = () => {
  const day = new Date().toLocaleDateString('es-ES'), seen = new Set(), items = [];
  history_.slice().reverse().forEach(h => { if (!seen.has(h.ref.id)) { seen.add(h.ref.id); items.push({ uid: uid(), ref: h.ref, played: false }); } });
  const p = { id: uid(), name: 'Sesión ' + day, items }; PLs.push(p); curPL = p.id; savePL(); renderPL(); $('[data-tab="pl"]').click(); toast('Lista creada con el historial.');
};
async function saveBlob(blob, name, filters) {
  if (host) { const p = await host.saveDialog(name, filters); if (!p) return; const ok = await host.writeFile(p, await blob.arrayBuffer()); toast(ok ? 'Guardado en ' + p : 'No se pudo guardar.'); if (ok) host.showItem(p); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
let rec = null, recT0 = 0;
function toggleRec() {
  if (rec) { rec.stop(); return; }
  if (ctx.state !== 'running') ctx.resume();
  let stream = recDest.stream, mime = 'audio/webm;codecs=opus';
  if (settings.recVideo) { stream = new MediaStream([...$('#screen').captureStream(30).getVideoTracks(), ...recDest.stream.getAudioTracks()]); mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm'; }
  const chunks = [];
  try { rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 256000 }); } catch (e) { return toast('No se puede grabar: ' + e.message); }
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    rec = null; $('#btnRec').classList.remove('on'); $('#btnRec').textContent = '● REC';
    const d = new Date(), name = `ZAHU-mezcla-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.webm`;
    saveBlob(new Blob(chunks, { type: mime }), name, [{ name: 'WebM', extensions: ['webm'] }]);
  };
  rec.start(1000); recT0 = Date.now(); $('#btnRec').classList.add('on'); toast('Grabando la mezcla…');
}

/* =====================================================================
   AJUSTES Y DIÁLOGOS
   ===================================================================== */
function ask(title, def = '') {
  return new Promise(res => {
    const d = $('#dlgAsk'); $('#askTitle').textContent = title; $('#askInput').value = def; d.showModal(); $('#askInput').select();
    const done = v => { d.close(); $('#askOk').onclick = $('#askCancel').onclick = null; $('#askInput').onkeydown = null; res(v); };
    $('#askOk').onclick = () => done($('#askInput').value.trim()); $('#askCancel').onclick = () => done(null);
    $('#askInput').onkeydown = e => { if (e.key === 'Enter') done($('#askInput').value.trim()); };
  });
}
async function listDevices(ask_) {
  try {
    if (ask_) { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); }
    const ds = await navigator.mediaDevices.enumerateDevices();
    const outs = ds.filter(d => d.kind === 'audiooutput'), ins = ds.filter(d => d.kind === 'audioinput');
    outLabels = Object.fromEntries(outs.map(d => [d.deviceId, d.label]));
    $('#outSel').innerHTML = '<option value="">Predeterminada del sistema</option>' + outs.filter(d => d.deviceId !== 'default').map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Salida ' + d.deviceId.slice(0, 6))}</option>`).join('');
    $('#inSel').innerHTML = '<option value="">Predeterminada del sistema</option>' + ins.filter(d => d.deviceId !== 'default').map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Entrada ' + d.deviceId.slice(0, 6))}</option>`).join('');
    $('#outSel').value = settings.outId; $('#inSel').value = settings.inId; updateOutName();
  } catch (e) { toast('No se pudieron listar los dispositivos: ' + e.message); }
}
function openSettings() {
  $('#setTrim').checked = settings.autoTrim; $('#setLoop').checked = settings.amLoop; $('#setRecVideo').checked = settings.recVideo; $('#setLrc').checked = settings.lrcBeside;
  $('#setPy').value = settings.py; $('#setWModel').value = settings.wModel; $('#setWLang').value = settings.wLang;
  listDevices(false); $('#dlgSettings').showModal();
}
$('#btnDevices').onclick = () => listDevices(true);
$('#outSel').onchange = e => setOutput(e.target.value);
$('#inSel').onchange = e => { settings.inId = e.target.value; saveSettings(); if (micStream) { toggleMic(); toggleMic(); } };
$('#setTrim').onchange = e => { settings.autoTrim = e.target.checked; saveSettings(); };
$('#setLoop').onchange = e => { settings.amLoop = e.target.checked; saveSettings(); };
$('#setRecVideo').onchange = e => { settings.recVideo = e.target.checked; saveSettings(); };
$('#setLrc').onchange = e => { settings.lrcBeside = e.target.checked; saveSettings(); };
$('#setPy').onchange = e => { settings.py = e.target.value.trim() || 'python'; saveSettings(); };
$('#setWModel').onchange = e => { settings.wModel = e.target.value; saveSettings(); };
$('#setWLang').onchange = e => { settings.wLang = e.target.value; saveSettings(); };
$('#setClose').onclick = () => $('#dlgSettings').close();
$('#btnAiCheck').onclick = async () => {
  if (!host) { $('#aiStatus').textContent = 'Solo en la app de escritorio.'; return; }
  $('#aiStatus').textContent = 'Comprobando…';
  const r = await host.aiCheck(settings.py), ok = v => v ? '✅' : '❌';
  $('#aiStatus').textContent = `Python ${ok(r.python)} · Demucs ${ok(r.demucs)} · Whisper ${ok(r.whisper)} · ffmpeg ${ok(r.ffmpeg)}`;
};

/* =====================================================================
   TECLADO
   ===================================================================== */
addEventListener('keydown', e => {
  if (e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select, dialog')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'f') { e.preventDefault(); $('#search').focus(); return; }
  if (/^f[1-8]$/.test(k)) { e.preventDefault(); playPad(Number(k.slice(1)) - 1); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const A = decks[0], B = decks[1];
  switch (k) {
    case ' ': e.preventDefault(); playPause(); break;
    case 'z': A.toggle(); break; case 'm': B.toggle(); break;
    case 'x': A.cue(); break; case 'n': B.cue(); break;
    case '1': case '2': case '3': case '4': A.hotcue(Number(k) - 1, e.shiftKey); break;
    case '7': case '8': case '9': B.hotcue(Number(k) - 7, e.shiftKey); break;
    case '0': B.hotcue(3, e.shiftKey); break;
    case 'arrowleft': e.preventDefault(); setXF(XF.v - 0.05); break;
    case 'arrowright': e.preventDefault(); setXF(XF.v + 0.05); break;
    case 'enter': { const ts = Lib.list.filter(t => Lib.selected.has(t.id)); if (ts.length) addToPL(ts); break; }
  }
});

/* =====================================================================
   BUCLES: lógica (50 ms) y dibujo (60 fps)
   ===================================================================== */
function logicTick() {
  for (const d of decks) {
    d.syncStems();
    if (d.playing && d.outPt && d.time >= d.outPt - 0.02 && !(AM.trans && AM.trans.from === d)) {
      d.pause(); d.el.currentTime = d.outPt; onDeckFinished(d);
    }
  }
  automixTick();
}
let lastT = performance.now(), frame = 0;
const vuBuf = new Float32Array(1024);
function draw(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; frame++;
  if (!freqData) freqData = new Uint8Array(anF.frequencyBinCount);
  anF.getByteFrequencyData(freqData);
  let b = 0; for (let i = 1; i < 12; i++) b += freqData[i]; bassLevel = bassLevel * 0.8 + (b / 11 / 255) * 0.2;
  for (const d of decks) {
    drawPlatter(d, dt); drawWave(d);
    d.ui.el.textContent = fmtT(d.time); d.ui.rm.textContent = '-' + fmtT(Math.max(0, d.end - d.time) / (d.el.playbackRate || 1));
    drawVU(d.ui.vu, [peakOf(d.an, d.anBuf)]);
    if (frame % 15 === 0) d.updTitle();
  }
  const l = peakOf(anL, vuBuf), r = peakOf(anR, vuBuf);
  drawVU($('#masterVU'), [l, r]); drawHVU($('#topVU'), [l, r]);
  const sc = $('#screen'), dpr = devicePixelRatio || 1, W = Math.round(sc.clientWidth * dpr), H = Math.round(sc.clientHeight * dpr);
  if (W && H) { if (sc.width !== W || sc.height !== H) { sc.width = W; sc.height = H; } renderScreen(sc.getContext('2d'), W, H); }
  if (frame % 30 === 0) {
    const d = new Date(); $('#clock').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const ld = leadDeck(); $('#nowTitle').textContent = ld && ld.track ? `${ld.id} ▸ ${label(ld.track)}` : 'ZAHU DJ';
    if (rec) $('#btnRec').textContent = '● ' + fmtDur((Date.now() - recT0) / 1000);
    decks.forEach(x => { const p = x.playing; if (p !== x._wasPlaying) { x._wasPlaying = p; x.updButtons(); } });
  }
  requestAnimationFrame(draw);
}

/* =====================================================================
   ARRANQUE
   ===================================================================== */
async function main() {
  document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="kgrad" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#5a616d"/><stop offset="1" stop-color="#1b1f26"/></radialGradient></defs></svg>');
  await initAudio();
  decks.push(new Deck('A'), new Deck('B'));
  decks.forEach(bindDeck);
  setXF(0);
  makeKnob($('#kMaster'), { label: 'MASTER', min: 0, max: 1.2, def: 0.9, value: settings.masterVol, fmt: v => Math.round(v * 100) + '%', onChange: v => { masterG.gain.setTargetAtTime(v, ctx.currentTime, 0.02); settings.masterVol = v; saveSettings(); } });
  makeKnob($('#kMic'), { label: 'MIC', min: 0, max: 1.5, def: 0.8, value: settings.micVol, fmt: v => Math.round(v * 100) + '%', onChange: v => { settings.micVol = v; saveSettings(); if (micStream) micG.gain.setTargetAtTime(v * 1.5, ctx.currentTime, 0.02); } });
  makeKnob($('#kSmp'), { label: 'SAMPLER', min: 0, max: 1.2, def: 0.8, value: settings.smpVol, fmt: v => Math.round(v * 100) + '%', onChange: v => { smpG.gain.setTargetAtTime(v, ctx.currentTime, 0.02); settings.smpVol = v; saveSettings(); } });
  $('#xf').addEventListener('input', e => setXF(Number(e.target.value), true));
  $('#xf').addEventListener('dblclick', () => setXF(0.5));
  $('#xfA').onclick = () => setXF(0); $('#xfB').onclick = () => setXF(1); $('#xfMid').onclick = () => setXF(0.5);
  $('#xfCurve').value = settings.xfCurve; $('#xfCurve').onchange = e => { settings.xfCurve = e.target.value; saveSettings(); setXF(XF.v); };
  $('#btnMic').onclick = toggleMic; $('#btnTalk').onclick = () => setTalk(!talk);
  // modo música / vídeo
  const setMode = m => { settings.mode = m; saveSettings(); $$('#modeSw button').forEach(b => b.classList.toggle('on', b.dataset.mode === m)); $('#typeF').value = m === 'video' ? 'video' : 'all'; refreshList(); };
  $$('#modeSw button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $$('#modeSw button').forEach(b => b.classList.toggle('on', b.dataset.mode === settings.mode));
  $('#lyrOn').checked = settings.lyricsOn; $('#lyrOn').onchange = e => { settings.lyricsOn = e.target.checked; saveSettings(); };
  $('#btnDetach').onclick = () => outWin && !outWin.closed ? dockVideo() : detachVideo(); $('#btnDock').onclick = dockVideo;
  $('#btnSettings').onclick = openSettings; $('#btnRec').onclick = toggleRec;
  $('#btnFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => { });
  $('#btnAddFolder').onclick = addFolders; $('#btnAddFiles').onclick = addFiles; $('#btnRescan').onclick = () => { if (host) scanAll(); else toast('En el navegador vuelve a añadir la carpeta.'); };
  // automix
  $('#amOn').onclick = () => setAuto(!AM.on);
  $('#amType').value = settings.amType; $('#amType').onchange = e => { settings.amType = e.target.value; saveSettings(); };
  $('#amDur').value = settings.amDur; $('#amDurV').textContent = settings.amDur + ' s';
  $('#amDur').oninput = e => { settings.amDur = Number(e.target.value); $('#amDurV').textContent = settings.amDur + ' s'; saveSettings(); };
  $('#amMatch').checked = settings.amMatch; $('#amMatch').onchange = e => { settings.amMatch = e.target.checked; saveSettings(); };
  $('#plPlay').onclick = playPause; $('#plNext').onclick = mixNext; $('#plPrev').onclick = mixPrev;
  $$('.tabs button').forEach(b => b.onclick = () => { $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab)); });
  renderPads(); renderHist(); renderPL(); renderTree(); refreshList();
  if (host) scanAll(); else toast('Modo navegador: usa ＋ Carpeta o arrastra archivos. Para todas las funciones, instala la app.', 6000);
  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) listDevices(false);
  setInterval(logicTick, 40);
  requestAnimationFrame(draw);
}
main().catch(e => { console.error(e); toast('Error al iniciar: ' + e.message, 10000); });
