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
  recVideo: false, lrcBeside: true, mode: 'music', lyricsOn: true, masterVol: 0.9, micVol: 0.8, smpVol: 0.8,
  keyTarget: '', levelOn: true, sound: 'natural', aiModel: 'htdemucs_6s', aiClean: true, skin: 'modern', vidShow: { music: false, video: true }, vidBox: null, fx: { type: 'echo', ch: 'M', time: 3, depth: 50 }, phMix: 50, phLvl: 80, master: { lo: 100, mid: 100, hi: 100 }, masterPreset: 'off',
  colorA: '#2f9bff', colorB: '#ff3d57', lightOn: true, vfit: 'cover',
  msg: { text: '', show: false, target: 'both', pos: 'bottom', scroll: true, size: 7, color: '#ffffff', box: true, logoPos: 'tr', logoSize: 18 },
  globalGain: 0, compAmt: 0, limitCeil: -0.8, platColorA: '#0b0b0b', platColorB: '#0b0b0b', nameColor: '#ffffff', dateSrc: 'folder',
  platStyle: 'jog', mixFold: { music: false, video: true }, vuFold: { music: false, video: true }, sessName: '',
  tempoBack: true, defRange: 8, stemsOpen: false, stageFrac: 0.66, padMode: { A: 'hot', B: 'hot' },
  rack: [{ type: 'none', on: true, p: [] }, { type: 'none', on: true, p: [] }, { type: 'none', on: true, p: [] }, { type: 'none', on: true, p: [] }]
}, store.get('settings', {}));
const saveSettings = () => { if (!window.__noSave) store.set('settings', settings); };

/* ---------------- caché local (IndexedDB) ---------------- */
const idb = {
  db: null,
  open() { return this.db || (this.db = new Promise((res, rej) => { const r = indexedDB.open('zahu', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
  async get(k) { try { const db = await this.open(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); } catch { return undefined; } },
  async set(k, v) { try { const db = await this.open(); await new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = res; }); } catch { } }
};
const anKey = t => 'an3:' + t.id + ':' + t.size + ':' + Math.round(t.mtime || 0);

/* ---------------- pistas ---------------- */
const Tracks = new Map();
const meta = store.get('meta', {});          // id -> {dur,bpm,key}
let metaDirty = false;
setInterval(() => { if (metaDirty) { store.set('meta', meta); metaDirty = false; } }, 4000);
const cues = store.get('cues', {});          // id -> {in,out,hot}
const saveCues = () => store.set('cues', cues);

function makeTrack({ path = null, file = null, name, size = 0, mtime = 0, dmtime = 0, ctime = 0 }) {
  if (!name) return null;
  const id = path || `mem:${name}:${size}:${mtime}`;
  let t = Tracks.get(id);
  if (t) { if (file && !t.file) t.file = file; if (dmtime) t.dmtime = dmtime; if (ctime) t.ctime = ctime; return t; }
  const kind = kindOf(name); if (!kind) return null;
  const { artist, title } = parseName(name);
  t = { id, path, file, name, size, mtime, dmtime, ctime, kind, artist, title, _url: null };
  const mt = meta[id]; if (mt && mt.tt) { t.title = mt.tt; t.artist = mt.ta || t.artist; }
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
const trackRef = t => ({ id: t.id, path: t.path, name: t.name, size: t.size, mtime: t.mtime, dmtime: t.dmtime || 0 });
const dateOf = t => settings.dateSrc === 'folder' ? (t.dmtime || t.mtime) : settings.dateSrc === 'created' ? (t.ctime || t.mtime) : t.mtime;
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
registerProcessor('zahu-pitch', ZahuPitch);
// Separador espectral: detecta lo que suena centrado y en fase (voz principal) en cada frecuencia
class ZahuSep extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return ['voz','coros','inst','bajo','bat'].map(n=>({name:n, defaultValue:1, minValue:0, maxValue:2, automationRate:'k-rate'})).concat([{name:'clean', defaultValue:0, minValue:0, maxValue:1, automationRate:'k-rate'},{name:'viz', defaultValue:0, minValue:0, maxValue:1, automationRate:'k-rate'}]); }
  constructor(){ super(); const N=this.N=2048, H=this.H=512, B=N/2+1; this.rover=N-H;
    this.win=new Float32Array(N); for(let i=0;i<N;i++) this.win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
    this.inL=new Float32Array(N); this.inR=new Float32Array(N); this.oL=new Float32Array(N); this.oR=new Float32Array(N);
    this.aL=new Float32Array(2*N); this.aR=new Float32Array(2*N);
    this.rl=new Float32Array(N); this.il=new Float32Array(N); this.rr=new Float32Array(N); this.ir=new Float32Array(N);
    const lg=Math.log2(N); this.rev=new Uint32Array(N); for(let i=0;i<N;i++){ let r=0,x=i; for(let b=0;b<lg;b++){ r=(r<<1)|(x&1); x>>=1; } this.rev[i]=r; }
    this.cs=new Float32Array(N/2); this.sn=new Float32Array(N/2); for(let i=0;i<N/2;i++){ this.cs[i]=Math.cos(2*Math.PI*i/N); this.sn[i]=-Math.sin(2*Math.PI*i/N); }
    const hz=k=>k*sampleRate/N; this.kb=Math.round(150*N/sampleRate); this.k2=Math.round(11000*N/sampleRate);
    // peso de la banda vocal (la voz vive sobre todo entre 200 Hz y 7 kHz)
    this.vw=new Float32Array(B); for(let k=0;k<B;k++){ const f=hz(k); this.vw[k]= f<150?0 : f<300?0.55+0.45*(f-150)/150 : f<7000?1 : f<11000?1-0.5*(f-7000)/4000 : 0.5; }
    this.ms=new Float32Array(B); this.mt=new Float32Array(B); this.pp=new Float32Array(B);
    // limpieza: suelo de ruido por mínimos (bloques de ~0,5 s), suavizado de agudos y ganancia suavizada
    this.nf=new Float32Array(B).fill(1e9); this.bm=new Float32Array(B).fill(1e9); this.hist=[]; this.fc=0;
    this.hs=new Float32Array(B); this.gs=new Float32Array(B).fill(1); this.gtmp=new Float32Array(B); this.pw=new Float32Array(B);
    this.kh=Math.round(8500*N/sampleRate); this.kg=Math.round(1800*N/sampleRate);
    // batería: historial corto de magnitudes por frecuencia (mediana de los últimos 5 bloques = parte estable)
    this.TH=5; this.mh=[]; for(let i=0;i<this.TH;i++) this.mh.push(new Float32Array(B)); this.mhi=0; this.mag=new Float32Array(B); this.mp=new Float32Array(B); this.med=new Float32Array(B); this.t5=new Float32Array(5); }
  fft(re,im,inv){ const N=this.N, rev=this.rev;
    for(let i=0;i<N;i++){ const j=rev[i]; if(j>i){ let t=re[i]; re[i]=re[j]; re[j]=t; t=im[i]; im[i]=im[j]; im[j]=t; } }
    for(let size=2; size<=N; size<<=1){ const half=size>>1, step=N/size;
      for(let i=0;i<N;i+=size){ for(let j=0,k=0;j<half;j++,k+=step){ const c=this.cs[k], s=inv?-this.sn[k]:this.sn[k], a=i+j, b=a+half;
        const tr=re[b]*c-im[b]*s, ti=re[b]*s+im[b]*c; re[b]=re[a]-tr; im[b]=im[a]-ti; re[a]+=tr; im[a]+=ti; } } } }
  frame(v,c,ins,b,cl,viz,bt){ const N=this.N, H=this.H, B=N/2+1, w=this.win, rl=this.rl, il=this.il, rr=this.rr, ir=this.ir;
    for(let i=0;i<N;i++){ rl[i]=this.inL[i]*w[i]; il[i]=0; rr[i]=this.inR[i]*w[i]; ir[i]=0; }
    this.fft(rl,il,false); this.fft(rr,ir,false);
    const sepOn = v!==1||c!==1||ins!==1||b!==1||bt!==1, pw=this.pw;
    for(let k=0;k<B;k++) pw[k]=rl[k]*rl[k]+il[k]*il[k]+rr[k]*rr[k]+ir[k]*ir[k];
    // ---- limpieza (siseo, ruido de fondo y "brillo" metálico típico de audio generado o separado con IA)
    if(cl>0.001){
      const gs=this.gs, g=this.gtmp, nf=this.nf, bm=this.bm, hs=this.hs, ps=this.ps||(this.ps=new Float32Array(B)), gmin=Math.pow(10,-(6+16*cl)/20), thr=1+2.5*cl;
      for(let k=0;k<B;k++){ ps[k]=ps[k]*0.8+pw[k]*0.2; if(ps[k]<bm[k]) bm[k]=ps[k]; }
      if(++this.fc>=43){ this.fc=0; this.hist.push(bm.slice()); if(this.hist.length>8) this.hist.shift(); bm.fill(1e9);
        for(let k=0;k<B;k++){ let m=1e9; for(const h of this.hist) if(h[k]<m) m=h[k]; nf[k]=m*2.2; } }
      let pmax=0; for(let k=0;k<B;k++) if(pw[k]>pmax) pmax=pw[k];
      this.pmx = Math.max(pmax, (this.pmx||0)*0.995); const lim = this.pmx*Math.pow(10,-(50-20*cl)/10);
      for(let k=0;k<B;k++){
        const p=pw[k]+1e-20; let gk=1;
        const n=nf[k]<lim?nf[k]*thr:0; if(n>0) gk=Math.max(gmin, Math.sqrt(Math.max(0, 1-n/p)));
        if(k>=this.kh){ const mag=Math.sqrt(p); hs[k]=hs[k]*0.55+mag*0.45; if(mag>hs[k]*1.05) gk*=Math.pow(hs[k]*1.05/mag, 0.6*cl); }
        g[k]=gk;
      }
      for(let k=1;k<B-1;k++){ const sm=0.25*g[k-1]+0.5*g[k]+0.25*g[k+1]; gs[k]= sm>gs[k] ? gs[k]+(sm-gs[k])*0.7 : gs[k]+(sm-gs[k])*0.35; }
      for(let k=0;k<B;k++){ const q=gs[k]; rl[k]*=q; il[k]*=q; rr[k]*=q; ir[k]*=q; }
    }
    let Ev=0,Ec=0,Ei=0,Eb=0,Ed=0;
    if(sepOn||viz){
      const ms=this.ms, mt=this.mt, pp=this.pp, vw=this.vw;
      // ---- batería (separación armónico/percusiva causal): lo que sube de golpe sobre su nivel estable y en muchas frecuencias
      { const mag=this.mag, mp=this.mp, med=this.med, t=this.t5, H5=this.mh, TH=this.TH;
        for(let k=0;k<B;k++){ mag[k]=Math.sqrt(pw[k]); for(let j=0;j<TH;j++) t[j]=H5[j][k];
          // mediana de 5 (red de ordenación corta)
          for(let i=1;i<5;i++){ const x=t[i]; let j=i-1; while(j>=0&&t[j]>x){ t[j+1]=t[j]; j--; } t[j+1]=x; } med[k]=t[2]; }
        let up=0,tot=0; for(let k=2;k<B-1;k+=2){ tot++; if(mag[k]>med[k]*2.2+1e-9) up++; } const broad=Math.min(1, up/(tot||1)*4);
        for(let k=0;k<B;k++){
          const fs = k>0&&k<B-1 ? 0.25*mag[k-1]+0.5*mag[k]+0.25*mag[k+1] : mag[k], r=fs/(med[k]+1e-9), q=r>1.25 ? (r-1.25)*(r-1.25) : 0;
          let m = q/(q+0.6) * broad; if(k<this.kb) m = Math.min(1, m*1.25);
          mp[k] = m>mp[k] ? m : mp[k]*0.8 + m*0.2; }
        H5[this.mhi].set(mag); this.mhi=(this.mhi+1)%TH;
        const ext = bt!==1 || bt>Math.max(v,c,ins,b)+0.01; this.drOn=ext;
        if(ext) for(let k=0;k<B;k++){ const m=mp[k]; if(m<0.002) continue; const pr=rl[k]*m, pi=il[k]*m, qr=rr[k]*m, qi=ir[k]*m;
          Ed+=pr*pr+pi*pi+qr*qr+qi*qi; rl[k]-=pr; il[k]-=pi; rr[k]-=qr; ir[k]-=qi; this.dr=this.dr||[new Float32Array(B),new Float32Array(B),new Float32Array(B),new Float32Array(B)]; this.dr[0][k]=pr; this.dr[1][k]=pi; this.dr[2][k]=qr; this.dr[3][k]=qi; }
        }
      // golpes de batería: subida brusca de energía en muchas frecuencias a la vez → no es voz
      let up=0, tot=0; for(let k=this.kb;k<=this.k2;k++){ tot++; if(pw[k]>pp[k]*4) up++; }
      const flux=up/(tot||1);
      for(let k=0;k<B;k++){
        if(k<this.kb || k>this.k2){ mt[k]=0; continue; }
        const Lr=rl[k], Li=il[k], Rr=rr[k], Ri=ir[k], pL=Lr*Lr+Li*Li, pR=Rr*Rr+Ri*Ri, sim=2*(Lr*Rr+Li*Ri)/(pL+pR+1e-12);
        let m = sim>0.4 ? Math.pow((sim-0.4)/0.6,1.3) : 0;
        const tr = pw[k]>pp[k]*6 ? Math.min(1, flux*2.2) : 0;
        m *= vw[k]*(1-0.85*tr);
        ms[k] = m>ms[k] ? ms[k]+(m-ms[k])*0.6 : ms[k]+(m-ms[k])*0.3;
      }
      for(let k=0;k<B;k++) pp[k]=pp[k]*0.5+pw[k]*0.5;
      const over = v<1 ? 1+0.5*(1-v) : 1;
      for(let k=0;k<B;k++){
        const Lr=rl[k], Li=il[k], Rr=rr[k], Ri=ir[k];
        if(k<this.kb){ Eb+=Lr*Lr+Li*Li+Rr*Rr+Ri*Ri; rl[k]=Lr*b; il[k]=Li*b; rr[k]=Rr*b; ir[k]=Ri*b; continue; }
        if(k>this.k2+3){ Ei+=Lr*Lr+Li*Li+Rr*Rr+Ri*Ri; rl[k]=Lr*ins; il[k]=Li*ins; rr[k]=Rr*ins; ir[k]=Ri*ins; continue; }
        const sm=k>0&&k<B-1 ? 0.25*ms[k-1]+0.5*ms[k]+0.25*ms[k+1] : ms[k], m=Math.min(1, sm*over);
        const Cr=m*(Lr+Rr)*0.5, Ci=m*(Li+Ri)*0.5, aLr=Lr-Cr, aLi=Li-Ci, aRr=Rr-Cr, aRi=Ri-Ci;
        const mr=(aLr+aRr)*0.5, mi=(aLi+aRi)*0.5, sr=(aLr-aRr)*0.5, si=(aLi-aRi)*0.5;
        Ev+=2*(Cr*Cr+Ci*Ci); Ei+=2*(mr*mr+mi*mi); Ec+=2*(sr*sr+si*si);
        rl[k]=v*Cr+ins*mr+c*sr; il[k]=v*Ci+ins*mi+c*si; rr[k]=v*Cr+ins*mr-c*sr; ir[k]=v*Ci+ins*mi-c*si;
      }
      if(this.drOn && this.dr){ const D=this.dr, mp=this.mp; for(let k=0;k<B;k++){ if(mp[k]<0.002) continue; rl[k]+=bt*D[0][k]; il[k]+=bt*D[1][k]; rr[k]+=bt*D[2][k]; ir[k]+=bt*D[3][k]; } }
    } else { this.pp.set(pw); for(let k=0;k<B;k++) this.mh[this.mhi][k]=Math.sqrt(pw[k]); this.mhi=(this.mhi+1)%this.TH; }
    if(viz && (this.vc=(this.vc||0)+1)%4===0){ const n=1/(this.N*this.N); this.port.postMessage({voz:Math.sqrt(Ev*n),coros:Math.sqrt(Ec*n),instr:Math.sqrt(Ei*n),bajo:Math.sqrt(Eb*n),bat:Math.sqrt(Ed*n)}); }
    for(let k=1;k<N/2;k++){ rl[N-k]=rl[k]; il[N-k]=-il[k]; rr[N-k]=rr[k]; ir[N-k]=-ir[k]; }
    this.fft(rl,il,true); this.fft(rr,ir,true);
    const sc=1/(N*1.5);
    for(let i=0;i<N;i++){ this.aL[i]+=w[i]*rl[i]*sc; this.aR[i]+=w[i]*rr[i]*sc; }
    for(let i=0;i<H;i++){ this.oL[i]=this.aL[i]; this.oR[i]=this.aR[i]; }
    this.aL.copyWithin(0,H); this.aR.copyWithin(0,H); this.aL.fill(0,2*N-H); this.aR.fill(0,2*N-H);
    this.inL.copyWithin(0,H); this.inR.copyWithin(0,H); }
  process(ins, outs, P){
    const inp=ins[0], out=outs[0], n=out[0].length;
    if(!inp || !inp.length){ for(const o of out) o.fill(0); return true; }
    const i0=inp[0], i1=inp[1]||inp[0], N=this.N, H=this.H, lat=N-H, v=P.voz[0], c=P.coros[0], ins_=P.inst[0], b=P.bajo[0], bt=P.bat[0], cl=P.clean[0], vz=P.viz[0]>0.5;
    for(let s=0;s<n;s++){
      this.inL[this.rover]=i0[s]; this.inR[this.rover]=i1[s];
      out[0][s]=this.oL[this.rover-lat]; if(out[1]) out[1][s]=this.oR[this.rover-lat];
      if(++this.rover>=N){ this.rover=lat; this.frame(v,c,ins_,b,cl,vz,bt); }
    }
    return true;
  }
}
registerProcessor('zahu-sep', ZahuSep);
// limitador transparente con anticipación (2 ms): baja el volumen justo antes del pico, sin distorsión
class ZahuLimit extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'ceil', defaultValue: 0.9, minValue: 0.1, maxValue: 1 }, { name: 'on', defaultValue: 1, minValue: 0, maxValue: 1 }]; }
  constructor() {
    super(); this.L = Math.max(32, Math.round(sampleRate * 0.002)); this.buf = [new Float32Array(this.L), new Float32Array(this.L)]; this.w = 0;
    this.req = new Float32Array(this.L).fill(1); this.env = 1; this.rel = 1 - Math.exp(-1 / (sampleRate * 0.12)); this.att = 1 - Math.exp(-1 / (this.L * 0.18)); this.gr = 0; this.n = 0;
  }
  process(ins, outs, P) {
    const i = ins[0], o = outs[0]; if (!o || !o.length) return true;
    const N = o[0].length, ceil = P.ceil[0], on = P.on[0] > 0.5, L = this.L, c0 = i && i[0] ? i[0] : null, c1 = i && i[1] ? i[1] : c0;
    let minG = 1;
    for (let k = 0; k < N; k++) {
      const a = c0 ? c0[k] : 0, b = c1 ? c1[k] : 0, pk = Math.max(Math.abs(a), Math.abs(b));
      const r = on && pk > ceil ? ceil / pk : 1;
      const w = this.w; const ya = this.buf[0][w], yb = this.buf[1][w]; this.buf[0][w] = a; this.buf[1][w] = b; this.req[w] = r; this.w = (w + 1) % L;
      let m = 1; for (let j = 0; j < L; j += 4) { const q = this.req[j]; if (q < m) m = q; }
      if (r < m) m = r;
      this.env += (m - this.env) * (m < this.env ? this.att : this.rel);
      let g = this.env; let oa = ya * g, ob = yb * g;
      if (Math.abs(oa) > ceil) oa = oa > 0 ? ceil : -ceil; if (Math.abs(ob) > ceil) ob = ob > 0 ? ceil : -ceil;
      o[0][k] = oa; if (o[1]) o[1][k] = ob; if (g < minG) minG = g;
    }
    this.gr = Math.min(this.gr * 0.9, 20 * Math.log10(minG)); if (++this.n % 8 === 0) this.port.postMessage(this.gr);
    return true;
  }
}
registerProcessor('zahu-limit', ZahuLimit);`;

/* ---------------- motor de audio ---------------- */
let ctx, musicBus, duckG, masterG, limiter, anL, anR, anF, recDest, micG, micStream = null, micSrc = null, smpG;
let workletOK = false, limW = null, limGR = 0;
let mEq, mast, agcG, anPre, agcDb = 0, agcEma = -60, globalG, mComp, mCompMk, rackIn, rackOut;
const LEVEL_TARGET = -14;
const natSnd = () => settings.sound === 'natural' || settings.sound === 'calido';
let warm = null;
function applyWarm() { if (!warm) return; const on = settings.sound === 'calido', t = ctx.currentTime; warm.lo.gain.setTargetAtTime(on ? 1.6 : 0, t, 0.1); warm.pr.gain.setTargetAtTime(on ? -1.2 : 0, t, 0.1); warm.hi.gain.setTargetAtTime(on ? -1.8 : 0, t, 0.1); }
async function initAudio() {
  ctx = new AudioContext({ latencyHint: settings.latency || 'playback' });
  for (const url of ['worklets.js', () => URL.createObjectURL(new Blob([PITCH_WORKLET], { type: 'application/javascript' }))]) {
    try { await ctx.audioWorklet.addModule(typeof url === 'function' ? url() : url); workletOK = true; break; } catch (e) { /* probar el siguiente */ }
  }
  if (!workletOK) console.warn('Cambio de tono no disponible en este entorno');
  musicBus = ctx.createGain(); duckG = ctx.createGain(); masterG = ctx.createGain(); masterG.gain.value = settings.masterVol;
  micG = ctx.createGain(); micG.gain.value = 0; smpG = ctx.createGain(); smpG.gain.value = settings.smpVol;
  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -0.8; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.15;
  mEq = { lo: biq('lowshelf', 120), mid: biq('peaking', 1000, 0.7), hi: biq('highshelf', 6000) };
  ['lo', 'mid', 'hi'].forEach(b => mEq[b].gain.value = pctToDb(settings.master[b]));
  mast = buildMastering(); agcG = ctx.createGain(); anPre = ctx.createAnalyser(); anPre.fftSize = 2048;
  globalG = ctx.createGain(); rackIn = ctx.createGain(); rackOut = ctx.createGain();
  mComp = ctx.createDynamicsCompressor(); mCompMk = ctx.createGain();
  musicBus.connect(duckG); duckG.connect(globalG); globalG.connect(mEq.lo); mEq.lo.connect(mEq.mid); mEq.mid.connect(mEq.hi);
  warm = { lo: biq('lowshelf', 160), pr: biq('peaking', 3200, 0.9), hi: biq('highshelf', 8000) }; mEq.hi.connect(warm.lo); warm.lo.connect(warm.pr); warm.pr.connect(warm.hi); warm.hi.connect(rackIn); applyWarm();
  rackOut.connect(mast.inp);
  mast.out.connect(anPre); mast.out.connect(agcG); agcG.connect(mComp); mComp.connect(mCompMk); mCompMk.connect(masterG);
  setGlobalGain(settings.globalGain); setComp(settings.compAmt); setLimit(settings.limitCeil); buildRack();
  micG.connect(masterG); smpG.connect(masterG);
  limW = null; try { if (workletOK) { limW = new AudioWorkletNode(ctx, 'zahu-limit', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); limW.port.onmessage = e => limGR = e.data; } } catch { limW = null; }
  if (limW) { masterG.connect(limW); limW.connect(limiter); limiter.threshold.value = -0.1; } else masterG.connect(limiter);
  limiter.connect(ctx.destination); setLimit(settings.limitCeil);
  setMastering(settings.masterPreset, true);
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


/* ---------------- ganancia global, compresor y limitador del master ---------------- */
const db2g = db => Math.pow(10, db / 20);
function setGlobalGain(db) { settings.globalGain = db; globalG.gain.setTargetAtTime(db2g(db), ctx.currentTime, 0.03); }
function setComp(a) {
  settings.compAmt = a; const k = mComp;
  k.threshold.value = -a * 0.3; k.ratio.value = 1 + a * 0.05; k.knee.value = 6; k.attack.value = 0.008; k.release.value = 0.22;
  mCompMk.gain.setTargetAtTime(db2g(a * 0.07), ctx.currentTime, 0.05);
}
function setLimit(db) { settings.limitCeil = db; if (limW) { limW.parameters.get('ceil').value = Math.pow(10, db / 20); limiter.threshold.value = -0.1; } else limiter.threshold.value = db; }

/* ---------------- plugins del master (rack de 4 ranuras) ---------------- */
const PLUG = {
  none: { n: '— Vacío —', p: [] },
  comp: { n: 'Compresor de bus', p: [['UMBRAL', -40, 0, -18, 'dB'], ['RATIO', 1, 10, 3, ':1'], ['GANANCIA', 0, 12, 3, 'dB']] },
  maxi: { n: 'Maximizador de volumen', p: [['EMPUJE', 0, 12, 4, 'dB'], ['TECHO', -3, 0, -0.3, 'dB'], ['LIBERAR', 10, 500, 80, 'ms']] },
  peq: { n: 'Ecualizador paramétrico', p: [['GRAVES', -12, 12, 0, 'dB'], ['MEDIOS', -12, 12, 0, 'dB'], ['PRESENCIA', -12, 12, 0, 'dB'], ['AIRE', -12, 12, 0, 'dB']] },
  bass: { n: 'Realce de graves', p: [['CANTIDAD', 0, 100, 40, '%'], ['FRECUENCIA', 40, 150, 80, 'Hz']] },
  exc: { n: 'Excitador (brillo y presencia)', p: [['CANTIDAD', 0, 100, 30, '%'], ['FRECUENCIA', 1500, 8000, 3500, 'Hz']] },
  rev: { n: 'Reverb de sala', p: [['MEZCLA', 0, 100, 18, '%'], ['TAMAÑO', 0.3, 6, 1.8, 's']] },
  dly: { n: 'Delay al ritmo', p: [['MEZCLA', 0, 100, 20, '%'], ['REPETIR', 0, 90, 40, '%'], ['TIEMPO', 1, 8, 3, '/8']] },
  cho: { n: 'Chorus', p: [['MEZCLA', 0, 100, 35, '%'], ['VELOCIDAD', 0.1, 5, 0.8, 'Hz']] },
  flg: { n: 'Flanger', p: [['MEZCLA', 0, 100, 40, '%'], ['VELOCIDAD', 0.05, 2, 0.25, 'Hz']] },
  wid: { n: 'Imagen estéreo (amplitud)', p: [['ANCHURA', 0, 200, 130, '%']] }
};
function makeIR(sec) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.8); }
  return b;
}
function makePlug(type) {
  const c = ctx, inp = c.createGain(), out = c.createGain(), P = { inp, out, set: () => { }, stop: () => { } };
  const dryWet = () => { const dry = c.createGain(), wet = c.createGain(); inp.connect(dry); dry.connect(out); wet.connect(out); return { dry, wet }; };
  const lfo = (f, depth, target) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = depth; o.connect(g); g.connect(target); o.start(); P.stop = () => { try { o.stop(); } catch { } }; return o; };
  switch (type) {
    case 'comp': { const k = c.createDynamicsCompressor(), g = c.createGain(); k.knee.value = 6; k.attack.value = 0.01; k.release.value = 0.2; inp.connect(k); k.connect(g); g.connect(out);
      P.set = (i, v) => { if (i === 0) k.threshold.value = v; else if (i === 1) k.ratio.value = v; else g.gain.value = db2g(v); }; break; }
    case 'maxi': { const g = c.createGain(), k = c.createDynamicsCompressor(); k.ratio.value = 20; k.knee.value = 0; k.attack.value = 0.001; inp.connect(g); g.connect(k); k.connect(out);
      P.set = (i, v) => { if (i === 0) g.gain.value = db2g(v); else if (i === 1) k.threshold.value = v; else k.release.value = v / 1000; }; break; }
    case 'peq': { const f = [biq('lowshelf', 90), biq('peaking', 450, 0.9), biq('peaking', 3200, 0.9), biq('highshelf', 11000)];
      inp.connect(f[0]); f[0].connect(f[1]); f[1].connect(f[2]); f[2].connect(f[3]); f[3].connect(out); P.set = (i, v) => { f[i].gain.value = v; }; break; }
    case 'bass': { const sb = biq('lowshelf', 80), lp = biq('lowpass', 80), sh = c.createWaveShaper(), bp = biq('bandpass', 160, 0.8), wet = c.createGain();
      const cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(4 * x) * 0.6 + Math.abs(x) * 0.4; } sh.curve = cv;
      inp.connect(sb); sb.connect(out); inp.connect(lp); lp.connect(sh); sh.connect(bp); bp.connect(wet); wet.connect(out);
      P.set = (i, v) => { if (i === 0) { wet.gain.value = v / 100 * 0.6; sb.gain.value = v / 100 * 6; } else { lp.frequency.value = v; sb.frequency.value = v; bp.frequency.value = v * 2; } }; break; }
    case 'exc': { const { wet } = dryWet(), hp = biq('highpass', 3500), sh = c.createWaveShaper(); const cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) cv[i] = Math.tanh(3 * (i / 511.5 - 1)); sh.curve = cv; sh.oversample = '2x';
      inp.connect(hp); hp.connect(sh); sh.connect(wet); P.set = (i, v) => { if (i === 0) wet.gain.value = v / 100 * 0.15; else hp.frequency.value = v; }; break; }
    case 'rev': { const { dry, wet } = dryWet(), cv = c.createConvolver(); cv.buffer = makeIR(1.8); inp.connect(cv); cv.connect(wet); let tm = 0;
      P.set = (i, v) => { if (i === 0) { wet.gain.value = v / 100; dry.gain.value = 1 - v / 250; } else { clearTimeout(tm); tm = setTimeout(() => cv.buffer = makeIR(v), 200); } }; break; }
    case 'dly': { const { wet } = dryWet(), dl = c.createDelay(4), fb = c.createGain(); inp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); let n8 = 3;
      const upd = () => { const ld = leadDeck(), beat = ld && ld.bpm ? 60 / ld.bpm : 0.5; dl.delayTime.setTargetAtTime(clamp(beat * n8 / 8 * 2, 0.02, 3.9), ctx.currentTime, 0.05); };
      const iv = setInterval(upd, 2000); P.stop = () => clearInterval(iv);
      P.set = (i, v) => { if (i === 0) wet.gain.value = v / 100; else if (i === 1) fb.gain.value = v / 100; else { n8 = Math.round(v); upd(); } }; break; }
    case 'cho': { const { wet } = dryWet(), dl = c.createDelay(0.1); dl.delayTime.value = 0.018; inp.connect(dl); dl.connect(wet); const o = lfo(0.8, 0.004, dl.delayTime);
      P.set = (i, v) => { if (i === 0) wet.gain.value = v / 100; else o.frequency.value = v; }; break; }
    case 'flg': { const { wet } = dryWet(), dl = c.createDelay(0.05), fb = c.createGain(); dl.delayTime.value = 0.004; fb.gain.value = 0.55; inp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); const o = lfo(0.25, 0.0028, dl.delayTime);
      P.set = (i, v) => { if (i === 0) wet.gain.value = v / 100; else o.frequency.value = v; }; break; }
    case 'wid': { const w = stereoGain(); inp.connect(w); const { M, S } = msSplit(w), sg = c.createGain(); S.connect(sg); msJoin(M, sg, out); P.set = (i, v) => { sg.gain.value = v / 100; }; break; }
    default: inp.connect(out);
  }
  return P;
}
const rack = [];
function buildRack() {
  try { rackIn.disconnect(); } catch { }
  rack.forEach(r => { if (r && r.node) try { r.node.out.disconnect(); } catch { } });
  let prev = rackIn;
  settings.rack.forEach((cfg, i) => {
    const r = rack[i] || (rack[i] = {});
    if (r.type !== cfg.type) { if (r.node) r.node.stop(); r.node = cfg.type === 'none' ? null : makePlug(cfg.type); r.type = cfg.type; }
    if (r.node) { (cfg.p || []).forEach((v, k) => r.node.set(k, v)); if (cfg.on) { prev.connect(r.node.inp); prev = r.node.out; } }
  });
  prev.connect(rackOut);
}
function renderRack() {
  const box = $('#rack');
  box.innerHTML = settings.rack.map((cfg, i) => `<div class="slot ${cfg.on ? '' : 'off'}" data-i="${i}"><div class="slh"><b>${i + 1}</b><select>${Object.entries(PLUG).map(([k, v]) => `<option value="${k}" ${k === cfg.type ? 'selected' : ''}>${v.n}</option>`).join('')}</select><button class="sl-on ${cfg.on ? 'on' : ''}">${cfg.on ? 'ACTIVO' : 'APAGADO'}</button></div><div class="slk"></div></div>`).join('');
  $$('.slot', box).forEach(el => {
    const i = Number(el.dataset.i), cfg = settings.rack[i], def = PLUG[cfg.type];
    $('select', el).onchange = e => { const t = e.target.value; settings.rack[i] = { type: t, on: true, p: PLUG[t].p.map(q => q[3]) }; saveSettings(); buildRack(); renderRack(); updPlugBtn(); };
    $('.sl-on', el).onclick = () => { cfg.on = !cfg.on; saveSettings(); buildRack(); renderRack(); updPlugBtn(); };
    def.p.forEach(([lb, mn, mx, df, un], k) => {
      const kd = document.createElement('div'); $('.slk', el).appendChild(kd);
      makeKnob(kd, { label: lb, min: mn, max: mx, def: df, value: cfg.p[k] ?? df, bip: mn < 0 && mx > 0, step: un === '/8' ? 1 : undefined,
        fmt: v => (Math.abs(v) >= 100 || un === '%' || un === 'Hz' ? Math.round(v) : v.toFixed(1)) + un,
        onChange: v => { cfg.p[k] = v; saveSettings(); const r = rack[i]; if (r && r.node) r.node.set(k, v); } });
    });
  });
}
function updPlugBtn() { const n = settings.rack.filter(r => r.type !== 'none' && r.on).length; $('#btnPlug').classList.toggle('on', n > 0); $('#btnPlug').textContent = n ? `🎛 Plugins (${n})` : '🎛 Plugins'; }

/* ---------------- masterización (multibanda + cola + tono + excitador + estéreo) ---------------- */
const MASTER_PRESETS = {
  off: null,
  natural: { bands: [[-24, 2], [-22, 1.8], [-26, 2]], glue: [-14, 1.5], low: 1, mud: -1, air: 1.5, ex: 0.04, width: 1.08, makeup: 2 },
  club: { bands: [[-20, 3], [-20, 2.5], [-24, 2.5]], glue: [-12, 2], low: 3, mud: -1.5, air: 2, ex: 0.06, width: 1.15, makeup: 4 },
  radio: { bands: [[-26, 4], [-24, 3.5], [-28, 3.5]], glue: [-16, 3], low: 1.5, mud: -2, air: 3, ex: 0.08, width: 1.2, makeup: 6 }
};
function buildMastering() {
  const c = ctx, inp = c.createGain(), out = c.createGain(), dry = c.createGain(), wet = c.createGain(); wet.gain.value = 0;
  inp.connect(dry); dry.connect(out);
  const hp = biq('highpass', 28, 0.7); inp.connect(hp);
  const lr = (type, f) => { const a = biq(type, f), b = biq(type, f); a.connect(b); return [a, b]; };
  const [l1, l2] = lr('lowpass', 180), [h1, h2] = lr('highpass', 4000), [m1, m2] = lr('highpass', 180), [m3, m4] = lr('lowpass', 4000);
  hp.connect(l1); hp.connect(h1); hp.connect(m1); m2.connect(m3);
  const cL = c.createDynamicsCompressor(), cM = c.createDynamicsCompressor(), cH = c.createDynamicsCompressor(), glue = c.createDynamicsCompressor();
  l2.connect(cL); m4.connect(cM); h2.connect(cH);
  const sum = c.createGain(); cL.connect(sum); cM.connect(sum); cH.connect(sum); sum.connect(glue);
  const low = biq('lowshelf', 90), mud = biq('peaking', 320, 0.9), air = biq('highshelf', 11000);
  glue.connect(low); low.connect(mud); mud.connect(air);
  const exHp = biq('highpass', 3500), sh = c.createWaveShaper(), exG = c.createGain(); exG.gain.value = 0;
  const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(3 * (i / 511.5 - 1));
  sh.curve = curve; sh.oversample = '2x'; air.connect(exHp); exHp.connect(sh); sh.connect(exG);
  const wIn = stereoGain(); air.connect(wIn); exG.connect(wIn);
  const makeup = c.createGain(), sG = c.createGain(), { M, S } = msSplit(wIn); S.connect(sG);
  msJoin(M, sG, makeup); makeup.connect(wet); wet.connect(out);
  return { inp, out, dry, wet, cL, cM, cH, glue, low, mud, air, exG, sG, makeup };
}
function setMastering(name, silent) {
  if (!(name in MASTER_PRESETS)) name = 'off';
  const p = MASTER_PRESETS[name], M = mast, now = ctx.currentTime;
  settings.masterPreset = name; saveSettings();
  M.dry.gain.setTargetAtTime(p ? 0 : 1, now, 0.05); M.wet.gain.setTargetAtTime(p ? 1 : 0, now, 0.05);
  if (p) {
    const cfg = (k, [th, ra], at, rel) => { k.threshold.value = th; k.ratio.value = ra; k.attack.value = at; k.release.value = rel; k.knee.value = 6; };
    cfg(M.cL, p.bands[0], 0.03, 0.25); cfg(M.cM, p.bands[1], 0.012, 0.15); cfg(M.cH, p.bands[2], 0.004, 0.1); cfg(M.glue, p.glue, 0.03, 0.2);
    M.low.gain.value = p.low; M.mud.gain.value = p.mud; M.air.gain.value = p.air; M.exG.gain.value = p.ex; M.sG.gain.value = p.width;
    M.makeup.gain.value = Math.pow(10, p.makeup / 20);
  }
  if (!silent) toast(p ? 'Masterización activada: ' + $('#mastSel').selectedOptions[0].textContent : 'Masterización desactivada.');
}
// Igualar volumen del master (control automático lento)
function agcTick() {
  if (!anPre) return;
  const b = agcTick.buf || (agcTick.buf = new Float32Array(2048)); anPre.getFloatTimeDomainData(b);
  let ms = 0; for (let i = 0; i < b.length; i++) ms += b[i] * b[i]; ms /= b.length;
  const db = 10 * Math.log10(ms + 1e-12) - agcDb;
  let want = 0;
  if (settings.levelOn && !natSnd()) {
    if (db > -45) { agcEma += (db - agcEma) * 0.012; want = clamp(LEVEL_TARGET + (settings.levelOff || 0) - agcEma, -6, 6); } else want = agcDb;
  } else agcEma = -60;
  agcDb += clamp(want - agcDb, -0.03, 0.03);
  agcG.gain.setTargetAtTime(Math.pow(10, agcDb / 20), ctx.currentTime, 0.05);
}

const STEMS = [['voz', 'Voz'], ['coros', 'Coros'], ['bateria', 'Batería'], ['guitarra', 'Guitarra'], ['bajo', 'Bajo'], ['piano', 'Piano'], ['instr', 'Otros']];
const AI_ONLY = ['guitarra', 'piano'];
const pctToDb = p => p >= 100 ? (p - 100) / 100 * 12 : (p <= 0 ? -40 : Math.max(-40, 20 * Math.log10(p / 100)));

/* =====================================================================
   PLATO (DECK)
   ===================================================================== */
class Deck {
  constructor(id) {
    this.id = id; this.side = id === 'A' ? 0 : 1;
    this.el = document.createElement('video');
    this.el.preload = 'auto'; this.el.playsInline = true; this.el.preservesPitch = true;
    this.el.className = 'layer'; $('#screenWrap').insertBefore(this.el, $('#fg'));
    this.track = null; this.duration = 0; this.tempo = 0; this.range = 8; this.bend = 0; this.key = 0; this.keyLock = true;
    this.inPt = 0; this.outPt = 0; this.hot = [null, null, null, null]; this.analysis = null; this.lyrics = null;
    this.stems = null; this.angle = 0; this.plUid = null; this.loadToken = 0; this.histFor = null; this.waveImg = null;
    this.stemVals = { voz: 100, coros: 100, bateria: 100, guitarra: 100, bajo: 100, piano: 100, instr: 100 };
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
    // separación sin IA (separador espectral) — solo se activa si mueves los deslizadores
    this.sepOut = c.createGain(); this.byp = c.createGain(); this.net = stereoGain(); this.net.gain.value = 0;
    this.input.connect(this.byp); this.byp.connect(this.sepOut);
    this.sep = workletOK ? new AudioWorkletNode(c, 'zahu-sep', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) : null;
    if (this.sep) { this.input.connect(this.sep); this.sep.connect(this.net); this.net.connect(this.sepOut); this.sep.port.onmessage = e => { this.sepLv = e.data; }; } else this.input.connect(this.net), this.net.connect(this.sepOut);
    // cadena: tono → ganancia → EQ → filtro → volumen → automix → crossfader
    this.pitch = workletOK ? new AudioWorkletNode(c, 'zahu-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) : c.createGain();
    this.trim = c.createGain();
    this.lo = biq('lowshelf', 220); this.mid = biq('peaking', 1000, 0.8); this.hi = biq('highshelf', 3800);
    this.lp = biq('lowpass', c.sampleRate / 2, 0.707); this.hp = biq('highpass', 10, 0.707);
    this.vol = c.createGain(); this.vol.gain.value = 0.85; this.autoG = c.createGain(); this.xG = c.createGain();
    this.norm = c.createGain();
    this.dynDry = c.createGain(); this.dynWet = c.createGain(); this.comp = c.createDynamicsCompressor(); this.compMk = c.createGain(); this.lim = c.createDynamicsCompressor();
    Object.assign(this.comp, {}); this.comp.threshold.value = -20; this.comp.ratio.value = 2.2; this.comp.knee.value = 12; this.comp.attack.value = 0.02; this.comp.release.value = 0.35;
    this.compMk.gain.value = Math.pow(10, 3 / 20); this.lim.threshold.value = -1.5; this.lim.ratio.value = 20; this.lim.knee.value = 0; this.lim.attack.value = 0.002; this.lim.release.value = 0.1;
    this.sepOut.connect(this.pitch); this.pitch.connect(this.trim); this.trim.connect(this.norm);
    this.norm.connect(this.dynDry); this.norm.connect(this.comp); this.comp.connect(this.compMk); this.compMk.connect(this.lim); this.lim.connect(this.dynWet);
    this.dynDry.connect(this.lo); this.dynWet.connect(this.lo); this.lo.connect(this.mid);
    this.mid.connect(this.hi); this.hi.connect(this.lp); this.lp.connect(this.hp); this.hp.connect(this.vol);
    this.vol.connect(this.autoG); this.autoG.connect(this.xG); this.xG.connect(musicBus);
    // eco
    this.echoSend = c.createGain(); this.echoSend.gain.value = 0; this.delay = c.createDelay(4); this.fb = c.createGain(); this.fb.gain.value = 0;
    this.echoRet = c.createGain(); this.echoRet.gain.value = 0.8;
    this.vol.connect(this.echoSend); this.echoSend.connect(this.delay); this.delay.connect(this.fb); this.fb.connect(this.delay);
    this.delay.connect(this.echoRet); this.echoRet.connect(musicBus);
    const vsp = c.createChannelSplitter(2); this.vol.connect(vsp);
    this.anL = c.createAnalyser(); this.anR = c.createAnalyser(); this.anL.fftSize = this.anR.fftSize = 1024; vsp.connect(this.anL, 0); vsp.connect(this.anR, 1);
    this.anBuf = new Float32Array(1024); this._lvl = 0;
  }
  get playing() { return !this.el.paused && !this.el.ended; }
  get time() { return this.el.currentTime || 0; }
  get end() { return this.outPt || this.duration || 0; }
  get rate() { return (1 + (this.tempo + this.bend) / 100) * (this.speed45 ? 1.35 : 1); }
  get bpm() { return this.analysis && this.analysis.bpm ? this.analysis.bpm * (1 + this.tempo / 100) : 0; }
  get weight() { return this.playing ? this.vol.gain.value * this.xG.gain.value * this.autoG.gain.value : 0; }

  async load(t, opts = {}) {
    if (!available(t)) { toast('Ese archivo no está disponible. Vuelve a añadir su carpeta.'); return false; }
    const tok = ++this.loadToken;
    this.el.pause(); this.clearStems(); this.resetFx();
    this.track = t; this.analysis = null; this.lyrics = null; this.waveImg = null; this.cover = null; this._phi = null; this.histFor = null; this.plUid = opts.plUid || null;
    const c = cues[t.id] || {};
    this.loop = null; this.roll = null; this.inPt = c.in || 0; this.outPt = c.out || 0; this.hot = (c.hot || [null, null, null, null]).slice(0, 4); this.autoCue = !c.in && !c.out;
    this._glide = null; if (!opts.keepTempo) { this.setRange(settings.defRange || 8); this.setTempo(0); } this.setKey(0); this.applyNorm();
    this.el.src = trackURL(t); this.el.load();
    this.status('Cargando…'); this.updTitle(); this.updHot();
    try { await once(this.el, 'loadedmetadata'); }
    catch (e) { if (tok === this.loadToken) { this.status(''); toast(e.message); } return false; }
    if (tok !== this.loadToken) return false;
    this.duration = this.el.duration || 0; refreshOut(this);
    if (isFinite(this.duration) && this.duration) { (meta[t.id] ||= {}).dur = this.duration; metaDirty = true; }
    this.el.currentTime = this.inPt;
    this.status(''); this.updTitle(); renderMarks();
    if (settings.skin === 'classic' && !vidOn() && t.kind === 'video') toast('Es un vídeo: pulsa 📺 VÍDEO (arriba) para verlo en el centro.', 4000);
    this.analyze(tok); this.loadLyrics(tok);
    return true;
  }
  eject() { this.el.pause(); this.clearStems(); this.el.removeAttribute('src'); this.el.load(); this.track = null; this.lyrics = null; this.waveImg = null; this.analysis = null; this.duration = 0; this.plUid = null; this.updTitle(); renderMarks(); }

  async analyze(tok) {
    const t = this.track;
    try {
      let c = await idb.get(anKey(t));
      if (tok !== this.loadToken) return;
      if (!c) {
        if (t.size > (t.kind === 'video' ? 160e6 : 250e6)) { this.status('Archivo muy grande: sin forma de onda (se reproduce igual).'); setTimeout(() => this.status(''), 3000); return; }
        this.status('Analizando BPM, tono y forma de onda… (solo la primera vez)');
        c = await analyzeTrackData(t);
      } else applyMetaFrom(t, c);
      if (tok !== this.loadToken) return;
      if (c.cover) { try { this.cover = await createImageBitmap(c.cover); this._lblKey = null; } catch { this.cover = null; } }
      if (tok !== this.loadToken) return;
      const a = c.a; this.analysis = a;
      this.applyNorm(); applyKeyTarget(this); if (this.ui) this.ui.knobs.key.set(this.key, true);
      if (settings.autoTrim && this.autoCue) {
        this.inPt = a.start; this.outPt = a.end < c.dur - 0.3 ? a.end : 0;
        if (!this.playing && this.time < this.inPt) this.el.currentTime = this.inPt;
      }
      this.waveImg = renderWave(a.peaks); this._lblKey = null;
      this.status(''); this.updTitle(); this.updHot(); updateRowMeta(t); schedulePL();
    } catch (e) { if (tok === this.loadToken) this.status('No se pudo analizar el audio (se puede reproducir igualmente).'); }
  }
  async loadLyrics(tok) {
    const t = this.track; let ly = store.get('lyr:' + t.id, null);
    if (!ly && host && t.path) {
      const base = t.path.replace(/\.[^.\\/]+$/, '');
      const txt = await host.readText(base + '.lrc');
      if (txt) ly = parseLRC(txt);
    }
    if (!ly && host) {
      const dir = await letrasDir(), sep = host.platform === 'win32' ? '\\' : '/';
      if (dir) for (const n of [lrcName(t), lrcBaseName(t)]) { const txt = await host.readText(dir + sep + n); if (txt) { ly = parseLRC(txt); break; } }
    }
    if (ly && ly.lines && ly.lines.length && !store.get('lyr:' + t.id, null)) store.set('lyr:' + t.id, ly);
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
  applyNorm(loud) {
    if (loud === undefined) loud = (this.analysis && this.analysis.loud) ?? (this.track && meta[this.track.id] && meta[this.track.id].loud);
    const nat = natSnd(), db = settings.levelOn && isFinite(loud) ? clamp(LEVEL_TARGET + (settings.levelOff || 0) - loud, -24, (nat ? 6 : 9) + Math.max(0, settings.levelOff || 0)) : 0, dyn = settings.levelOn && !nat;
    this.normDb = db; const now = ctx.currentTime; this.norm.gain.setTargetAtTime(Math.pow(10, db / 20), now, 0.08);
    this.dynDry.gain.setTargetAtTime(dyn ? 0 : 1, now, 0.05); this.dynWet.gain.setTargetAtTime(dyn ? 1 : 0, now, 0.05);
  }
  setKey(semi) {
    semi = clamp(Math.round(semi), -10, 10); this.key = semi;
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
    this.lp.frequency.setTargetAtTime(v < -0.02 ? 22000 * Math.pow(2, v * 9) : ctx.sampleRate / 2, now, 0.03); this.lp.Q.setTargetAtTime(v < -0.02 ? 1 : 0.707, now, 0.03); this.hp.Q.setTargetAtTime(v > 0.02 ? 1 : 0.707, now, 0.03);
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
    if (!this.stems && this.track && this.track.stems && !this._usingAI && Object.values(this.stemVals).some(x => x !== 100)) { this._usingAI = true; const tr = this.track; this.useStems(tr.stems).then(() => { this.updTitle(); this.updStemAvail(); }).catch(() => { }).finally(() => { this._usingAI = false; }); }
    const v = this.stemVals, now = ctx.currentTime, set = (g, x) => g.gain.setTargetAtTime(x / 100, now, 0.03);
    const cl = clamp((this.cleanAmt || 0) / 100, 0, 1);
    if (this.sep) this.sep.parameters.get('clean').setTargetAtTime(cl, now, 0.05);
    if (this.stems) {
      const g = this.stems.g; Object.keys(g).forEach(k => set(g[k], v[k] ?? 100));
      if (this.sep) { const P = this.sep.parameters; ['voz', 'coros', 'inst', 'bajo', 'bat'].forEach(n => P.get(n).setTargetAtTime(1, now, 0.03)); }
      const active = !!this.sep && cl > 0; set(this.byp, active ? 0 : 100); set(this.net, active ? 100 : 0);
    } else {
      const active = !!this.sep && (cl > 0 || v.voz !== 100 || v.coros !== 100 || v.bajo !== 100 || v.instr !== 100 || v.bateria !== 100);
      if (this.sep) { const P = this.sep.parameters; P.get('voz').setTargetAtTime(v.voz / 100, now, 0.03); P.get('coros').setTargetAtTime(v.coros / 100, now, 0.03); P.get('inst').setTargetAtTime(v.instr / 100, now, 0.03); P.get('bajo').setTargetAtTime(v.bajo / 100, now, 0.03); P.get('bat').setTargetAtTime(v.bateria / 100, now, 0.03); }
      set(this.byp, active ? 0 : 100); set(this.net, active ? 100 : 0);
    }
    if (this.ui) {
      STEMS.forEach(([k]) => { const l = this.ui.stems[k]; l.input.value = v[k]; l.em.textContent = Math.round(v[k]); });
      this.ui.ai.classList.toggle('on', !!this.stems);
      this.ui.kara.classList.toggle('on', v.voz === 0);
    }
  }
  setClean(v) { this.cleanAmt = clamp(Math.round(v), 0, 100); if (this.cleanAmt) this._lastClean = this.cleanAmt; this.applyStems(); if (this.ui && this.ui.cln) { this.ui.cln.input.value = this.cleanAmt; this.ui.cln.em.textContent = this.cleanAmt; } this.updNz(); if (this.onClean) this.onClean(this.cleanAmt); }
  updNz() { if (this.ui && this.ui.nz) { const on = this.cleanAmt > 0; this.ui.nz.classList.toggle('on', on); this.ui.nz.textContent = on ? '🔇 RUIDO ' + this.cleanAmt + '%' : '🔇 RUIDO'; this.ui.nz.title = on ? 'Quitando ruido al ' + this.cleanAmt + '% (perilla RUIDO de la mesa). Pulsa para apagar.' : 'Quitar ruido al ' + Math.round(this.nzLevel ?? 70) + '% (cámbialo con la perilla RUIDO de la mesa)'; } }
  async useStems(paths) {
    this.clearStems();
    const mk = p => { const a = document.createElement('audio'); a.preload = 'auto'; a.src = mediaURL(p); const s = ctx.createMediaElementSource(a); const g = ctx.createGain(); s.connect(g); return { a, g, s }; };
    const v = mk(paths.vocals), dr = mk(paths.drums), b = mk(paths.bass), o = mk(paths.other), gt = paths.guitar ? mk(paths.guitar) : null, pn = paths.piano ? mk(paths.piano) : null;
    const vin = stereoGain(); v.g.connect(vin);
    const { M, S } = msSplit(vin), gv = ctx.createGain(), gc = ctx.createGain(); M.connect(gv); S.connect(gc);
    msJoin(gv, gc, this.input);
    dr.g.connect(this.input); b.g.connect(this.input); o.g.connect(this.input); if (gt) gt.g.connect(this.input); if (pn) pn.g.connect(this.input);
    const nodes = [v, dr, b, o, gt, pn].filter(Boolean), els = nodes.map(n => n.a);
    this.stems = { els, g: { voz: gv, coros: gc, bateria: dr.g, bajo: b.g, instr: o.g, ...(gt ? { guitarra: gt.g } : {}), ...(pn ? { piano: pn.g } : {}) }, nodes, six: !!(gt || pn) };
    this.updStemAvail();
    await Promise.all(els.map(a => once(a, 'loadedmetadata').catch(() => { })));
    this.applyRate(); els.forEach(a => a.currentTime = this.time);
    this.srcG.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    if (this.playing) els.forEach(a => a.play().catch(() => { }));
    this.applyStems();
  }
  updStemAvail() { if (!this.ui) return; AI_ONLY.forEach(k => { const st = this.ui.stems[k]; if (!st) return; const ok = !!(this.stems && this.stems.g[k]) || !!(this.track && this.track.stems && this.track.stems[k === 'guitarra' ? 'guitar' : 'piano']); st.label.classList.toggle('na', !ok); st.label.title = ok ? '' : (k === 'guitarra' ? 'La guitarra' : 'El piano') + ' por separado necesita la separación con IA (✂ IA, modelo de 7 pistas)'; }); }
  clearStems() {
    if (!this.stems) return;
    this.stems.els.forEach(a => { a.pause(); a.removeAttribute('src'); a.load(); });
    this.stems.nodes.forEach(n => { try { n.g.disconnect(); } catch { } });
    this.stems = null; this.srcG.gain.setTargetAtTime(1, ctx.currentTime, 0.02); this.applyStems(); this.updStemAvail();
  }
  syncStems() {
    // corrige la deriva acelerando o frenando un poco cada pista (sin saltos ni chasquidos)
    if (!this.stems || !this.playing) return;
    const t = this.time, r = this.rate;
    for (const a of this.stems.els) {
      if (a.paused) a.play().catch(() => { });
      const diff = a.currentTime - t;
      if (Math.abs(diff) > 0.3) { a.currentTime = t; a.playbackRate = r; }
      else if (Math.abs(diff) > 0.012) a.playbackRate = r * (1 - clamp(diff * 0.4, -0.01, 0.01));
      else if (a.playbackRate !== r) a.playbackRate = r;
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
  updHot() {
    if (!this.ui) return; const m = this.padMode || 'hot';
    this.ui.modes.forEach(b => b.classList.toggle('on', b.dataset.m === m));
    this.ui.pads.forEach((b, i) => {
      b.className = 'pad4 m-' + m;
      const lbl = m === 'smp' ? (padCustom[i + this.side * 4] ? parseName(padCustom[i + this.side * 4].name).title : PADS[i + this.side * 4][0]) : PAD_LABEL[m][i];
      $('b', b).textContent = lbl;
      $('small', b).textContent = m === 'hot' ? (this.hot[i] != null ? fmtT(this.hot[i]).slice(0, 5) : '') : m === 'loop' ? 'tiempos' : m === 'roll' ? 'tiempo' : '';
      b.classList.toggle('set', m === 'hot' ? this.hot[i] != null : m === 'loop' ? !!(this.loop && this.loop.beats === LOOP_BEATS[i]) : m === 'smp');
    });
  }
  beatLen() { return this.analysis && this.analysis.bpm ? 60 / this.analysis.bpm : 0.5; }
  toggleLoop(beats) {
    if (!this.track) return;
    if (this.loop && this.loop.beats === beats) this.loop = null;
    else { const st = this.loop ? this.loop.start : this.time; this.loop = { start: st, end: st + beats * this.beatLen(), beats }; }
    this.updHot();
  }
  startRoll(beats) { if (!this.track || !this.playing) return; this.roll = { t0: this.time, r0: performance.now(), rate: this.el.playbackRate }; this.loop = { start: this.time, end: this.time + beats * this.beatLen(), beats: -1 }; }
  endRoll() { if (!this.roll) return; const R = this.roll; this.roll = null; this.loop = null; this.seek(R.t0 + (performance.now() - R.r0) / 1000 * R.rate); }
}
const decks = [];
const otherDeck = d => decks[d.side ^ 1];

/* ---------------- análisis completo de un archivo (con caché en disco) ---------------- */
async function analyzeTrackData(t) {
  if (t.size > (t.kind === 'video' ? 160e6 : 250e6)) throw new Error('grande');
  let buf = await (await fetch(trackURL(t))).arrayBuffer();
  const tags = parseTags(buf, extOf(t.name)), cover = tags.cover || await folderCover(t); delete tags.cover;
  let ab; try { ab = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(buf); } catch { ab = await ctx.decodeAudioData(buf); }
  const a = await analyzeAsync(ab);
  const c = { a, tags, cover: cover || null, dur: ab.duration };
  idb.set(anKey(t), c); applyMetaFrom(t, c);
  return c;
}
function applyMetaFrom(t, c) {
  const m = meta[t.id] ||= {}; Object.assign(m, { bpm: c.a.bpm, key: c.a.key, loud: c.a.loud, dur: c.dur });
  const tg = c.tags || {};
  if (tg.title) { t.title = tg.title; t.artist = tg.artist || t.artist; m.tt = t.title; m.ta = t.artist; }
  if (tg.album) m.al = tg.album; if (tg.genre) m.gn = tg.genre; if (tg.year) m.yr = tg.year;
  metaDirty = true;
}
/* ---------------- análisis: forma de onda, BPM, tono, silencios ---------------- */
function analyzeCore(X, sr, duration) {
  const n = X.length, BINS = Math.round(Math.min(20000, Math.max(2400, duration * 40))), per = Math.max(1, Math.floor(n / BINS)), peaks = [];
  const aLo = Math.exp(-2 * Math.PI * 250 / sr), aHi = Math.exp(-2 * Math.PI * 2500 / sr); let lpL = 0, lpH = 0;
  for (let b = 0; b < BINS; b++) {
    let mx = 0, mn = 0, sq = 0, eL = 0, eM = 0, eH = 0, cnt = 0; const s0 = b * per, s1 = Math.min(n, s0 + per);
    for (let i = s0; i < s1; i++) {
      const v = X[i]; lpL = aLo * lpL + (1 - aLo) * v; lpH = aHi * lpH + (1 - aHi) * v;
      const lo = lpL, md = lpH - lpL, hi = v - lpH; eL += lo * lo; eM += md * md; eH += hi * hi;
      if (v > mx) mx = v; if (v < mn) mn = v; sq += v * v; cnt++;
    }
    const k = Math.max(1, cnt);
    peaks.push({ mx, mn, rms: Math.sqrt(sq / k), lo: Math.sqrt(eL / k), md: Math.sqrt(eM / k), hi: Math.sqrt(eH / k) });
  }
  const thr = 0.02, pk = q => Math.max(q.mx, -q.mn); let sb = 0, eb = BINS - 1;
  while (sb < BINS - 1 && pk(peaks[sb]) < thr) sb++;
  while (eb > sb && pk(peaks[eb]) < thr) eb--;
  const binDur = duration / BINS;
  const start = sb > 0 ? Math.max(0, sb * binDur - 0.05) : 0, end = eb < BINS - 1 ? Math.min(duration, (eb + 1) * binDur + 0.2) : duration;
  // sonoridad aproximada (bloques de 400 ms con puerta absoluta y relativa)
  const blk = Math.floor(sr * 0.4), a = Math.exp(-2 * Math.PI * 80 / sr), ms = []; let y = 0, px = 0;
  for (let s = 0; s + blk <= n; s += blk) { let acc = 0; for (let i = s; i < s + blk; i++) { const x = X[i]; y = a * (y + x - px); px = x; acc += y * y; } ms.push(acc / blk); }
  const g1 = ms.filter(v => v > 1e-7), m1 = g1.reduce((p, v) => p + v, 0) / Math.max(1, g1.length);
  const g2 = g1.filter(v => v >= m1 * 0.1), loud = g2.length ? 10 * Math.log10(g2.reduce((p, v) => p + v, 0) / g2.length) : -70;
  return { peaks, bpm: detectBPM(X, sr, duration), key: detectKey(X, sr, duration), start, end, loud: Math.round(loud * 10) / 10 };
}
function detectBPM(X, sr, duration) {
  const hop = 256, from = Math.floor(Math.min(duration * 0.2, 30) * sr), len = Math.min(X.length - from, Math.floor(60 * sr));
  if (len < sr * 8) return 0;
  const frames = Math.floor(len / hop), env = new Float32Array(frames);
  let lp = 0; const a = Math.exp(-2 * Math.PI * 180 / sr);
  for (let f = 0; f < frames; f++) { let e = 0; const s0 = from + f * hop; for (let i = s0; i < s0 + hop; i++) { lp = a * lp + (1 - a) * X[i]; e += lp * lp; } env[f] = Math.sqrt(e); }
  const on = new Float32Array(frames);
  for (let f = 1; f < frames; f++) on[f] = Math.max(0, env[f] - env[f - 1]);
  const fps = sr / hop, minLag = Math.floor(fps * 60 / 200), maxLag = Math.ceil(fps * 60 / 60);
  const ac = new Float32Array(maxLag * 2 + 2);
  for (let lag = minLag; lag <= Math.min(maxLag * 2, frames - 1); lag++) { let s = 0; for (let i = 0; i + lag < frames; i++) s += on[i] * on[i + lag]; ac[lag] = s; }
  let best = minLag, bs = -1;
  for (let lag = minLag; lag <= maxLag; lag++) { const s = ac[lag] + 0.5 * (ac[lag * 2] || 0); if (s > bs) { bs = s; best = lag; } }
  const y0 = ac[best - 1] || 0, y1 = ac[best], y2 = ac[best + 1] || 0, den = y0 - 2 * y1 + y2;
  let bpm = 60 * fps / (best + (den ? 0.5 * (y0 - y2) / den : 0));
  while (bpm < 78) bpm *= 2; while (bpm > 165) bpm /= 2;
  return Math.round(bpm * 10) / 10;
}
function detectKey(X, sr, duration) {
  const N = 16384; if (X.length < N * 4) return null;
  const chroma = new Float64Array(12), win = new Float32Array(N), x = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const from = Math.floor(Math.min(duration * 0.15, 20) * sr), to = Math.min(X.length - N, from + Math.floor(90 * sr)), step = Math.floor(sr * 1.5);
  for (let s = from; s < to; s += step) {
    for (let i = 0; i < N; i++) x[i] = X[s + i] * win[i];
    for (let midi = 45; midi < 84; midi++) {
      const w = 2 * Math.PI * 440 * Math.pow(2, (midi - 69) / 12) / sr, cw = 2 * Math.cos(w);
      let s1 = 0, s2 = 0; for (let i = 0; i < N; i++) { const s0 = x[i] + cw * s1 - s2; s2 = s1; s1 = s0; }
      chroma[midi % 12] += Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - cw * s1 * s2));
    }
  }
  const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const corr = (p, r) => { let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += chroma[i]; mb += p[i]; } ma /= 12; mb /= 12; let nn = 0, da = 0, db = 0; for (let i = 0; i < 12; i++) { const a = chroma[(i + r) % 12] - ma, b = p[i] - mb; nn += a * b; da += a * a; db += b * b; } return nn / Math.sqrt(da * db || 1); };
  let best = { pc: 0, minor: false, s: -2 };
  for (let r = 0; r < 12; r++) { const a = corr(maj, r), b = corr(min, r); if (a > best.s) best = { pc: r, minor: false, s: a }; if (b > best.s) best = { pc: r, minor: true, s: b }; }
  return { pc: best.pc, minor: best.minor };
}
// El análisis pesado va en un hilo aparte para que el vídeo y el audio no den saltos
let anWorker = null; const anJobs = new Map();
function analysisWorker() {
  if (anWorker !== null) return anWorker;
  try {
    const src = [analyzeCore, detectBPM, detectKey].map(f => f.toString()).join('\n') +
      '\nonmessage = e => { const { id, X, sr, dur } = e.data; try { postMessage({ id, res: analyzeCore(X, sr, dur) }); } catch (err) { postMessage({ id, err: String(err) }); } };';
    anWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    anWorker.onmessage = e => { const j = anJobs.get(e.data.id); if (!j) return; anJobs.delete(e.data.id); e.data.err ? j.rej(new Error(e.data.err)) : j.res(e.data.res); };
    anWorker.onerror = () => { anWorker = false; for (const j of anJobs.values()) j.rej(new Error('worker')); anJobs.clear(); };
  } catch { anWorker = false; }
  return anWorker;
}
function monoOf(ab) {
  const L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L, X = new Float32Array(L.length);
  for (let i = 0; i < X.length; i++) X[i] = (L[i] + R[i]) * 0.5;
  return X;
}
function analyzeAsync(ab) {
  const w = analysisWorker();
  if (!w) return Promise.resolve(analyzeCore(monoOf(ab), ab.sampleRate, ab.duration));
  const X = monoOf(ab);
  return new Promise((res, rej) => { const id = uid(); anJobs.set(id, { res, rej }); w.postMessage({ id, X, sr: ab.sampleRate, dur: ab.duration }, [X.buffer]); })
    .catch(() => analyzeCore(monoOf(ab), ab.sampleRate, ab.duration));
}
function renderWave(peaks) {
  // ondas de 3 bandas: graves (azul), medios (ámbar) y agudos (blanco), con relieve y picos marcados
  const W = peaks.length, H = 140, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), mid = H / 2; let top = 1e-4, bl = 1e-6, bm = 1e-6, bh = 1e-6;
  for (const p of peaks) { top = Math.max(top, p.mx, -p.mn); bl = Math.max(bl, p.lo); bm = Math.max(bm, p.md); bh = Math.max(bh, p.hi); }
  const sm = (k, i) => { const a = peaks[Math.max(0, i - 1)][k], b = peaks[i][k], c = peaks[Math.min(W - 1, i + 1)][k]; return 0.25 * a + 0.5 * b + 0.25 * c; };
  const grad = (c0, c1) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, c1); gr.addColorStop(0.5, c0); gr.addColorStop(1, c1); return gr; };
  const env = grad('rgba(70,110,190,.35)', 'rgba(40,60,110,.25)'), lo = grad('#3f7bff', '#16307a'), md = grad('#ffb23a', '#9a4c00'), hi = grad('rgba(255,255,255,.92)', 'rgba(160,180,216,.75)');
  for (let x = 0; x < W; x++) {
    const p = peaks[x], up = p.mx / top * mid * 0.96, dn = -p.mn / top * mid * 0.96, amp = Math.max(up, dn);
    g.fillStyle = env; g.fillRect(x, mid - up, 1, up + dn);
    const l = Math.sqrt(sm('lo', x) / bl), m = Math.sqrt(sm('md', x) / bm), h = Math.sqrt(sm('hi', x) / bh), sc = amp;
    const hl = Math.min(amp, sc * l * 0.98), hm = Math.min(amp, sc * m * 0.72), hh = Math.min(amp * 0.6, sc * h * 0.32);
    g.fillStyle = lo; g.fillRect(x, mid - hl, 1, hl * 2);
    g.fillStyle = md; g.fillRect(x, mid - hm, 1, hm * 2);
    g.fillStyle = hi; g.fillRect(x, mid - hh, 1, hh * 2);
    if (p.mx >= 0.985 || p.mn <= -0.985) { g.fillStyle = '#ff2a3d'; g.fillRect(x, 0, 1, 4); g.fillRect(x, H - 4, 1, 4); }
  }
  g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, mid, W, 1);
  return cv;
}

/* ---------------- etiquetas: título, artista y carátula (MP3, FLAC, M4A/MP4) ---------------- */
function parseTags(buf, ext) {
  const out = {};
  try {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const txt = (b, enc) => { try { return new TextDecoder(enc).decode(b).replace(/\0+$/g, '').replace(/\0/g, ' ').trim(); } catch { return ''; } };
    const ss = (o) => ((u8[o] & 127) << 21) | ((u8[o + 1] & 127) << 14) | ((u8[o + 2] & 127) << 7) | (u8[o + 3] & 127);
    if (u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33 && u8[3] >= 3) {
      const ver = u8[3], end = Math.min(u8.length, 10 + ss(6)); let p = 10;
      if (u8[5] & 0x40) p += ver === 4 ? ss(10) : dv.getUint32(10) + 4;
      const encOf = x => x === 1 ? 'utf-16' : x === 2 ? 'utf-16be' : x === 3 ? 'utf-8' : 'latin1';
      while (p + 10 <= end) {
        const id = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const sz = ver === 4 ? ss(p + 4) : dv.getUint32(p + 4), b = p + 10, e = b + sz; if (sz <= 0 || e > end) break;
        const TF = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TCON: 'genre', TYER: 'year', TDRC: 'year' };
        if (TF[id]) { let t = txt(u8.subarray(b + 1, e), encOf(u8[b])); if (id === 'TCON') t = t.replace(/^\((\d+)\)/, ''); if (t) out[TF[id]] = id === 'TDRC' ? t.slice(0, 4) : t; }
        else if (id === 'APIC' && !out.cover) {
          const enc = u8[b]; let q = b + 1; while (q < e && u8[q] !== 0) q++;
          const mime = txt(u8.subarray(b + 1, q), 'latin1') || 'image/jpeg'; q += 2;
          if (enc === 1 || enc === 2) { while (q + 1 < e && !(u8[q] === 0 && u8[q + 1] === 0)) q += 2; q += 2; } else { while (q < e && u8[q] !== 0) q++; q++; }
          out.cover = new Blob([u8.slice(q, e)], { type: mime.includes('/') ? mime : 'image/' + mime.toLowerCase() });
        }
        p = e;
      }
    } else if (u8[0] === 0x66 && u8[1] === 0x4c && u8[2] === 0x61 && u8[3] === 0x43) {
      let p = 4;
      while (p + 4 <= u8.length) {
        const hdr = u8[p], type = hdr & 127, len = (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3], b = p + 4;
        if (type === 6 && !out.cover) { let q = b + 4; const ml = dv.getUint32(q); q += 4; const mime = txt(u8.subarray(q, q + ml), 'latin1'); q += ml; const dl = dv.getUint32(q); q += 4 + dl + 16; const n = dv.getUint32(q); q += 4; out.cover = new Blob([u8.slice(q, q + n)], { type: mime || 'image/jpeg' }); }
        if (type === 4) { let q = b; q += 4 + dv.getUint32(q, true); const cnt = dv.getUint32(q, true); q += 4; for (let i = 0; i < cnt && q < b + len; i++) { const l = dv.getUint32(q, true); q += 4; const c = txt(u8.subarray(q, q + l), 'utf-8'); q += l; const eq = c.indexOf('='), k = c.slice(0, eq).toUpperCase(), v = c.slice(eq + 1); if (k === 'TITLE') out.title = v; if (k === 'ARTIST') out.artist = v; if (k === 'ALBUM') out.album = v; if (k === 'GENRE') out.genre = v; if (k === 'DATE') out.year = v.slice(0, 4); } }
        p = b + len; if (hdr & 128) break;
      }
    } else if (['m4a', 'mp4', 'm4v', 'mov', 'aac'].includes(ext)) {
      const walk = (st, en) => {
        let p = st;
        while (p + 8 <= en) {
          let sz = dv.getUint32(p), h = 8; const ty = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
          if (sz === 1) { sz = Number(dv.getBigUint64(p + 8)); h = 16; } else if (sz === 0) sz = en - p;
          if (sz < h || p + sz > en) break;
          if (ty === 'moov' || ty === 'udta' || ty === 'ilst') walk(p + h, p + sz);
          else if (ty === 'meta') walk(p + h + 4, p + sz);
          else if (ty === 'covr' || ty === '\xa9nam' || ty === '\xa9ART' || ty === '\xa9alb' || ty === '\xa9gen' || ty === '\xa9day') {
            const d = p + h;
            if (String.fromCharCode(u8[d + 4], u8[d + 5], u8[d + 6], u8[d + 7]) === 'data') {
              const dsz = dv.getUint32(d), dt = dv.getUint32(d + 8) & 0xffffff, data = u8.subarray(d + 16, d + dsz);
              if (ty === 'covr' && !out.cover) out.cover = new Blob([data.slice()], { type: dt === 14 ? 'image/png' : 'image/jpeg' });
              else if (ty === '\xa9nam') out.title = txt(data, 'utf-8'); else if (ty === '\xa9ART') out.artist = txt(data, 'utf-8');
              else if (ty === '\xa9alb') out.album = txt(data, 'utf-8'); else if (ty === '\xa9gen') out.genre = txt(data, 'utf-8'); else if (ty === '\xa9day') out.year = txt(data, 'utf-8').slice(0, 4);
            }
          }
          p += sz;
        }
      };
      walk(0, u8.length);
    }
  } catch { /* etiquetas dañadas: se ignoran */ }
  return out;
}
async function folderCover(t) {
  if (!host || !t.path) return null;
  const sep = t.path.includes('\\') ? '\\' : '/', dir = t.path.slice(0, t.path.lastIndexOf(sep));
  for (const n of ['cover.jpg', 'folder.jpg', 'Cover.jpg', 'Folder.jpg', 'front.jpg', 'cover.png', 'folder.png', 'AlbumArtSmall.jpg']) {
    try { const r = await fetch(mediaURL(dir + sep + n)); if (r.ok) return await r.blob(); } catch { }
  }
  return null;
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
// sílabas aproximadas (grupos de vocales): el relleno avanza al ritmo en que se canta
const syl = w => Math.max(1, (String(w).toLowerCase().match(/[aeiouáéíóúüyàèìòùâêîôûäëïöå]+/g) || []).length);
function spreadWords(text, t0, t1) {
  const ws = String(text).split(/\s+/).filter(Boolean); if (!ws.length) return [];
  const wt = ws.map(w => syl(w) + 0.35), tot = wt.reduce((a, b) => a + b, 0); let t = t0;
  return ws.map((w, i) => { const dd = (t1 - t0) * wt[i] / tot, o = { t, e: t + dd, w }; t += dd; return o; });
}
function finishLyrics(lines, offset = 0) {
  lines.sort((a, b) => a.t - b.t);
  lines.forEach((l, i) => {
    const nx = lines[i + 1] ? lines[i + 1].t : l.t + 8;
    if (!l.words || !l.words.length) {
      const n = l.text.split(/\s+/).filter(Boolean).length, sy = l.text.split(/\s+/).reduce((a, w) => a + syl(w), 0);
      const span = clamp(Math.min(nx - l.t - 0.15, sy * 0.36 + n * 0.12 + 1.2), 0.3, 30);
      l.words = spreadWords(l.text, l.t, l.t + span);
    } else l.words.forEach((w, j) => { if (w.e == null || w.e <= w.t) w.e = l.words[j + 1] ? l.words[j + 1].t : Math.min(nx, w.t + 0.8); });
    l.e = Math.max(l.words[l.words.length - 1].e, l.t + 0.3);
  });
  return { lines, offset };
}
function whisperToLyrics(j) {
  // las frases largas de Whisper se parten en pausas o cada ~8 palabras para que se lean bien
  const lines = [];
  for (const s of j.segments || []) {
    const ws = (s.words || []).map(w => ({ t: w.start, e: w.end, w: String(w.word).trim() })).filter(w => w.w);
    if (!ws.length) { if (s.text.trim()) lines.push({ t: s.start, text: s.text.trim(), words: null }); continue; }
    let cur = [];
    const flush = () => { if (cur.length) lines.push({ t: cur[0].t, text: cur.map(w => w.w).join(' '), words: cur }); cur = []; };
    ws.forEach((w, k) => { if (cur.length && (w.t - cur[cur.length - 1].e > 0.7 || cur.length >= 8 && /[,.;:!?]$/.test(cur[cur.length - 1].w) || cur.length >= 11)) flush(); cur.push(w); if (k === ws.length - 1) flush(); });
  }
  return finishLyrics(lines);
}
// Pone los tiempos de las palabras de Whisper a una letra escrita a mano (alineación palabra a palabra)
const normW = w => String(w).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');
function alignLyrics(textLines, wj) {
  const ref = []; textLines.forEach((tx, li) => tx.split(/\s+/).filter(Boolean).forEach(w => ref.push({ w, n: normW(w), li })));
  const hyp = []; for (const s of wj.segments || []) for (const w of s.words || []) { const n = normW(w.word); if (n) hyp.push({ n, t: w.start, e: w.end }); }
  const R = ref.length, Hn = hyp.length; if (!R || !Hn) return null;
  const sim = (a, b) => { if (a === b) return 1; if (!a || !b) return 0; const m = Math.max(a.length, b.length); let c = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === b[i]) c++; return c / m > 0.5 ? 0.6 : 0; };
  const D = Array.from({ length: R + 1 }, () => new Float32Array(Hn + 1)), B = Array.from({ length: R + 1 }, () => new Uint8Array(Hn + 1));
  for (let i = 1; i <= R; i++) { D[i][0] = -0.4 * i; B[i][0] = 1; } for (let j = 1; j <= Hn; j++) { D[0][j] = -0.4 * j; B[0][j] = 2; }
  for (let i = 1; i <= R; i++) for (let j = 1; j <= Hn; j++) {
    const m = D[i - 1][j - 1] + (sim(ref[i - 1].n, hyp[j - 1].n) || -0.6), u = D[i - 1][j] - 0.4, l = D[i][j - 1] - 0.4;
    if (m >= u && m >= l) { D[i][j] = m; B[i][j] = 0; } else if (u >= l) { D[i][j] = u; B[i][j] = 1; } else { D[i][j] = l; B[i][j] = 2; }
  }
  for (let i = R, j = Hn; i > 0 || j > 0;) { const b = B[i][j]; if (i > 0 && j > 0 && b === 0) { if (sim(ref[i - 1].n, hyp[j - 1].n) > 0) { ref[i - 1].t = hyp[j - 1].t; ref[i - 1].e = hyp[j - 1].e; } i--; j--; } else if (i > 0 && (b === 1 || j === 0)) i--; else j--; }
  // las palabras sin pareja se reparten entre sus vecinas con tiempo
  let k = 0; while (k < R) {
    if (ref[k].t != null) { k++; continue; }
    let e = k; while (e < R && ref[e].t == null) e++;
    const a = k > 0 ? ref[k - 1].e : (e < R ? Math.max(0, ref[e].t - (e - k) * 0.4) : 0), b = e < R ? ref[e].t : a + (e - k) * 0.4, st = (b - a) / (e - k);
    for (let q = k; q < e; q++) { ref[q].t = a + st * (q - k); ref[q].e = ref[q].t + st; } k = e;
  }
  const lines = textLines.map((tx, li) => { const ws = ref.filter(r => r.li === li); return ws.length ? { t: ws[0].t, text: tx, words: ws.map(r => ({ t: r.t, e: r.e, w: r.w })) } : null; }).filter(Boolean);
  return finishLyrics(lines);
}
const lrcTime = s => `${pad2(Math.floor(s / 60))}:${pad2(Math.floor(s % 60))}.${pad2(Math.floor(s * 100 % 100))}`;
function toLRC(ly, t) {
  const head = (t ? `[ti:${t.title}]\n[ar:${t.artist}]\n[re:ZAHU DJ]\n` : '') + (ly.offset ? `[offset:${Math.round(ly.offset * 1000)}]\n` : '');
  return head + ly.lines.map(l => `[${lrcTime(l.t)}]` + (l.words && l.words.length ? l.words.map(w => `<${lrcTime(w.t)}>${w.w}`).join(' ') : l.text)).join('\n');
}
// carpeta Documentos/ZAHU DJ/Letras: las letras quedan siempre disponibles
let LETRAS = null;
async function letrasDir() { if (!host || !host.zahuDir) return null; if (!LETRAS) LETRAS = await host.zahuDir('Letras'); return LETRAS; }
const lrcName = t => ((t.artist ? t.artist + ' - ' : '') + (t.title || t.name || 'letra')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) + '.lrc';
const lrcBaseName = t => String(t.name || '').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.lrc';
async function saveLyrics(d, ly) {
  d.lyrics = ly; store.set('lyr:' + d.track.id, ly); d.updTitle();
  const dir = await letrasDir();
  if (dir) { const ok = await host.writeText(dir + (host.platform === 'win32' ? '\\' : '/') + lrcName(d.track), toLRC(ly, d.track)); if (!ok) toast('No se pudo guardar la letra en la carpeta Letras.'); }
  if (settings.lrcBeside && host && d.track.path) {
    const ok = await host.writeText(d.track.path.replace(/\.[^.\\/]+$/, '') + '.lrc', toLRC(ly, d.track));
    if (!ok) toast('No se pudo escribir el .lrc junto a la canción (carpeta protegida). La letra se guardó en ZAHU DJ.');
  }
  if (!settings.lyricsOn) { settings.lyricsOn = true; $('#lyrOn').checked = true; saveSettings(); }
}

/* ---------------- tono: igualar al otro plato o fijar un tono para todas ---------------- */
const majEq = k => k.minor ? (k.pc + 3) % 12 : k.pc;
const wrapSemi = x => ((x % 12) + 18) % 12 - 6;
function applyKeyTarget(d, manual) {
  const k = d.analysis && d.analysis.key;
  if (!settings.keyTarget) { if (manual) d.setKey(0); return; }
  if (!k) return;
  let T;
  if (settings.keyTarget === 'match') {
    const o = otherDeck(d), ok = o.analysis && o.analysis.key;
    if (!ok || !o.track || (manual && d === leadDeck())) return;
    T = majEq(ok) + o.key;
  } else { const [pc, m] = settings.keyTarget.split(':'); T = majEq({ pc: Number(pc), minor: m === 'm' }); }
  d.setKey(wrapSemi(T - majEq(k)));
}
function matchKey(d) {
  const o = otherDeck(d), k = d.analysis && d.analysis.key, ok = o.analysis && o.analysis.key;
  if (!k || !ok) return toast('Todavía no se ha detectado el tono de los dos platos.');
  d.setKey(wrapSemi(majEq(ok) + o.key - majEq(k))); toast(`Plato ${d.id} en el mismo tono que el ${o.id}.`);
}

/* =====================================================================
   MANDOS: knobs, vúmetros
   ===================================================================== */
function polar(a, r, c = 25) { const rad = a * Math.PI / 180; return [c + r * Math.sin(rad), c - r * Math.cos(rad)]; }
function arcPath(a0, a1, r = 19.5) { if (Math.abs(a1 - a0) < 0.5) return ''; const [x0, y0] = polar(a0, r), [x1, y1] = polar(a1, r); return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; }
const KNOB_TICKS = Array.from({ length: 11 }, (_, i) => { const a = -135 + i * 27, [x1, y1] = polar(a, 21.5), [x2, y2] = polar(a, i % 5 === 0 ? 24.5 : 23.5); return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`; }).join('');
const KNOB_KNURL = Array.from({ length: 30 }, (_, i) => `<line x1="25" y1="9.6" x2="25" y2="12.6" transform="rotate(${(i * 12).toFixed(1)} 25 25)"/>`).join('');
// Perilla estilo mesa analógica: falda, cuerpo moleteado, tapa de aluminio, línea indicadora y brillo fijo
function makeKnob(el, o) {
  el.classList.add('knob');
  el.innerHTML = `<svg viewBox="0 0 50 50"><g class="kt">${KNOB_TICKS}</g><path class="ktr" d="${arcPath(-135, 135)}"/><path class="kv"/><circle class="ksh" cx="25.6" cy="27" r="16.6"/><circle class="ksk" cx="25" cy="25" r="16.4"/><g class="krot"><circle class="kbd" cx="25" cy="25" r="15"/><g class="kkn">${KNOB_KNURL}</g><circle class="kcap" cx="25" cy="25" r="10.2"/><line class="kp" x1="25" y1="15.6" x2="25" y2="21.6"/><line class="kpo" x1="25" y1="9.2" x2="25" y2="13"/></g><ellipse class="kshine" cx="22.3" cy="21.2" rx="5.6" ry="3.1"/></svg><div class="kl">${o.label}</div><div class="kn"></div>`;
  const kv = $('.kv', el), rot = $('.krot', el), kn = $('.kn', el);
  let v = o.value ?? o.def;
  const ang = x => -135 + 270 * (x - o.min) / (o.max - o.min);
  const draw = () => {
    const a = ang(v), zero = ang(o.bip ? o.def : o.min);
    kv.setAttribute('d', arcPath(Math.min(zero, a), Math.max(zero, a)));
    rot.setAttribute('transform', `rotate(${a.toFixed(1)} 25 25)`);
    kn.textContent = o.fmt ? o.fmt(v) : v.toFixed(0);
  };
  const set = (x, silent) => { x = clamp(x, o.min, o.max); if (o.step) x = Math.round(x / o.step) * o.step; v = x; draw(); if (!silent && o.onChange) o.onChange(v); };
  let sy = 0, sv = 0;
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); sy = e.clientY; sv = v; });
  el.addEventListener('pointermove', e => { if (!el.hasPointerCapture(e.pointerId)) return; const k = e.shiftKey ? 600 : 160; set(sv + (sy - e.clientY) * (o.max - o.min) / k); });
  el.addEventListener('wheel', e => { e.preventDefault(); set(v + (e.deltaY < 0 ? 1 : -1) * (o.step || (o.max - o.min) / 50)); }, { passive: false });
  el.addEventListener('dblclick', () => set(o.def));
  el.title = (o.tip ? o.tip + ' · ' : '') + 'Arrastra arriba/abajo · rueda · doble clic = posición inicial';
  draw();
  return { set, get: () => v };
}
// Vúmetro LED con marca de pico (se mantiene 1,5 s) y escala
function drawVU(cv, levels, scale) {
  const g = cv.getContext('2d'), H = cv.height, n = levels.length, segs = 26, gap = 1, now = performance.now(), dp = devicePixelRatio || 1;
  const SW = scale ? Math.round(Math.min(cv.width * 0.48, 15 * dp)) : 0, W = cv.width - SW;
  cv._pk = cv._pk || [];
  g.fillStyle = '#040506'; g.fillRect(0, 0, cv.width, H);
  const cw = (W - (n - 1) * 2) / n, sh = (H - (segs - 1) * gap) / segs;
  if (SW) { // escala en dB al lado
    g.font = `600 ${Math.round(7.5 * dp)}px system-ui`; g.textAlign = 'right'; g.textBaseline = 'middle';
    [[0, '0'], [-6, '6'], [-12, '12'], [-20, '20'], [-30, '30'], [-40, '40']].forEach(([db, t]) => { const y = H - (db + 50) / 50 * H; g.fillStyle = db >= -6 ? '#ffb2b8' : '#8b95a3'; g.fillRect(W + 1, y, 3 * dp, 1); g.fillText(t, cv.width - 1, clamp(y, 5 * dp, H - 5 * dp)); });
  }
  levels.forEach((lv, c) => {
    const db = 20 * Math.log10(lv || 1e-6), lit = clamp(Math.round((db + 50) / 50 * segs), 0, segs);
    const pk = cv._pk[c] || { v: 0, t: 0 }; if (lit >= pk.v || now - pk.t > 1500) { pk.v = lit; pk.t = now; } cv._pk[c] = pk;
    for (let s = 0; s < segs; s++) {
      const on = s < lit || s === pk.v - 1, red = s >= segs - 2, yel = s >= segs - 7;
      g.fillStyle = red ? (on ? '#ff3346' : '#2c0c10') : yel ? (on ? '#ffd23a' : '#2b2510') : (on ? '#2fe07f' : '#0d2618');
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
// Vúmetros analógicos de aguja: L, R y reducción de ganancia del compresor/limitador
const NV = { L: 0, R: 0, G: 1, pk: [0, 0] };
function drawNeedleVU(cv, lDb, rDb, grDb, dt) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; if (!W || !H) return;
  const vuP = db => { const v = clamp(db + 18, -20, 3); return (Math.pow(10, v / 20) - 0.1) / (Math.pow(10, 3 / 20) - 0.1); };
  const k = 1 - Math.exp(-dt / 0.3);
  NV.L += (vuP(lDb) - NV.L) * k; NV.R += (vuP(rDb) - NV.R) * k; NV.G += ((1 - clamp(-grDb, 0, 20) / 20) - NV.G) * (1 - Math.exp(-dt / 0.12));
  g.clearRect(0, 0, W, H);
  const mw = (W - 8) / 3;
  [['L', NV.L, 'vu'], ['R', NV.R, 'vu'], ['GR', NV.G, 'gr']].forEach(([lb, pos, kind], i) => {
    const x = 2 + i * (mw + 2), y = 2, w = mw, h = H - 4;
    g.fillStyle = '#0b0c0e'; g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill();
    const fg = g.createLinearGradient(0, y, 0, y + h); fg.addColorStop(0, kind === 'gr' ? '#dfe9f2' : '#fbe7b0'); fg.addColorStop(1, kind === 'gr' ? '#9fb3c4' : '#e2b45c');
    g.fillStyle = fg; g.beginPath(); g.roundRect(x + 3, y + 3, w - 6, h - 6, 3); g.fill();
    const cx = x + w / 2, cy = y + h * 1.05, R = h * 0.82, a0 = -0.85, a1 = 0.85, A = t => -Math.PI / 2 + a0 + (a1 - a0) * t;
    g.save(); g.beginPath(); g.roundRect(x + 3, y + 3, w - 6, h - 6, 3); g.clip();
    g.lineWidth = Math.max(1, h * 0.02); g.strokeStyle = '#2a2a2a'; g.beginPath(); g.arc(cx, cy, R, A(0), A(1)); g.stroke();
    if (kind === 'vu') { g.strokeStyle = '#d0202a'; g.lineWidth = Math.max(2, h * 0.05); g.beginPath(); g.arc(cx, cy, R, A(vuP(-18)), A(1)); g.stroke(); }
    const marks = kind === 'vu' ? [[-20, '20'], [-10, '10'], [-7, '7'], [-5, '5'], [-3, '3'], [0, '0'], [3, '+3']] : [[-20, '20'], [-10, '10'], [-5, '5'], [-2, '2'], [0, '0']];
    g.fillStyle = '#222'; g.font = `${Math.max(7, Math.round(h * 0.12))}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    marks.forEach(([v, t]) => {
      const tt = kind === 'vu' ? vuP(v - 18) : 1 - (-v) / 20, a = A(tt);
      g.strokeStyle = kind === 'vu' && v >= 0 ? '#d0202a' : '#222'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * (R - h * 0.1), cy + Math.sin(a) * (R - h * 0.1)); g.stroke();
      g.fillStyle = kind === 'vu' && v >= 0 ? '#c01822' : '#222'; g.fillText(t, cx + Math.cos(a) * (R - h * 0.22), cy + Math.sin(a) * (R - h * 0.22));
    });
    g.fillStyle = '#333'; g.font = `600 ${Math.max(7, Math.round(h * 0.13))}px system-ui`; g.fillText(kind === 'vu' ? 'VU ' + lb : 'COMP', cx, y + h * 0.66);
    const a = A(clamp(pos, -0.03, 1.05));
    g.strokeStyle = '#111'; g.lineWidth = Math.max(1, h * 0.022); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * 1.02, cy + Math.sin(a) * R * 1.02); g.stroke();
    g.restore();
    const gl = g.createLinearGradient(0, y, 0, y + h * 0.5); gl.addColorStop(0, 'rgba(255,255,255,.35)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gl; g.fillRect(x + 3, y + 3, w - 6, h * 0.35);
    if (kind === 'vu' && NV.pk[i] > performance.now()) { g.fillStyle = '#ff2030'; g.beginPath(); g.arc(x + w - 9, y + 9, 3, 0, 7); g.fill(); }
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
  <div class="lcd cx"><div><small>TIEMPO</small><b class="l-el">00:00.0</b></div><div><small>RESTA</small><b class="l-rm">-00:00.0</b></div><div><small>CUE 1</small><b class="l-cu">--:--</b></div><div><small>NIVEL</small><b class="l-lv">-∞</b></div><div><small>GANANCIA</small><b class="l-gn">0.0</b></div><div><small>TONO</small><b class="l-ky">0</b></div></div>
  <canvas class="wave" title="Clic: saltar · Arrastra la línea verde (inicio) o roja (final) · Mayús+clic: inicio aquí · Clic derecho: final aquí · Doble clic: editor grande"></canvas>
  <div class="loops cx"><span class="cl">BUCLE</span>${LOOP_SIZES.map(([b, t]) => `<button data-lb="${b}">${t}</button>`).join('')}<button class="lin" title="Inicio del bucle manual">IN</button><button class="lout" title="Final del bucle manual (empieza a repetir)">OUT</button><button class="lex" title="Salir del bucle">SALIR</button></div>
  <div class="crow cx"><span class="cl">CUES</span>${[0, 1, 2, 3].map(i => `<button class="hc4" data-h="${i}" title="Hot cue ${i + 1}: clic marca o salta · clic derecho borra">${i + 1}</button>`).join('')}
    <span class="cl">EFECTO</span><select class="dfx" title="Efecto del plato"><option value="echo">Eco</option><option value="flanger">Flanger</option><option value="sweep">Filtro barrido</option><option value="roll">Repetición</option><option value="brake">Freno</option></select><button class="dfxon" title="Activar el efecto del plato">ON</button></div>
  <div class="dmid">
    <div class="fcol tempo"><span class="fl">TEMPO</span><button class="bu" title="Acelerar momentáneamente">▲</button>
      <input type="range" class="vfader tf" min="-8" max="8" step="0.01" value="0" title="Tempo · doble clic = 0">
      <button class="bd" title="Frenar momentáneamente">▼</button><span class="tv">0.0%</span><button class="rng" title="Rango del tempo">±8</button><button class="t0" title="Volver el tempo a 0">=0</button></div>
    <div class="plat"><canvas title="Arrastra el disco para buscar"></canvas><div class="pk pk-in" data-k="filter"></div><div class="pk pk-out" data-k="key"></div><div class="times"><span class="el">00:00.0</span><span class="rm">-00:00.0</span></div></div>
  </div>
  <div class="stembox"><div class="sthead"><button class="stog" title="Mostrar u ocultar la separación de voz e instrumentos">✂ SEPARACIÓN VOZ / INSTRUMENTOS <b>▾</b></button><button class="nz" title="Aislar y quitar el ruido (siseo, zumbido, ruidos de IA). Púlsalo otra vez para volver al sonido original. El nivel fino está en Limpieza IA.">🔇 RUIDO</button></div>
  <div class="stems">${STEMS.map(([k, n]) => `<label data-s="${k}"><span>${n}<em>100</em></span><input type="range" min="0" max="150" value="100"><i class="sm"></i></label>`).join('')}
    <div class="sb"><button class="ai" title="Separación real con IA (Demucs)">✂ IA</button><button class="kara" title="Quitar la voz (karaoke)">🎤</button><button class="srst" title="Restablecer">↺</button></div></div></div>
  <div class="tr2"><button class="in" title="Marcar INICIO aquí">IN</button><button class="out" title="Marcar FINAL aquí">OUT</button><button class="clr" title="Quitar inicio/final">⟲</button>
    <button class="prev" title="Anterior de la lista / volver al inicio">⏮</button><button class="next" title="Cargar la siguiente de la lista">⏭</button>
    <button class="echo" title="Eco al ritmo">ECO</button><button class="lock on" title="Bloquear tono: el tono no cambia al mover el tempo">🔒</button><button class="lyr" title="Letras karaoke (cargar, transcribir con IA o sincronizar)">📝</button><button class="keym" title="Poner este plato en el mismo tono que el otro">♪=</button><button class="ej" title="Expulsar">⏏</button></div>
  <div class="perf">
    <div class="tbtns"><button class="cue" title="Volver al inicio y pausar">CUE</button><button class="play">▶</button><button class="sync" title="Igualar BPM con el otro plato">SYNC</button></div>
    <div class="padarea"><div class="pmodes"><button data-m="hot">HOT CUE</button><button data-m="loop">AUTO LOOP</button><button data-m="roll">ROLL</button><button data-m="smp">SAMPLER</button></div>
      <div class="pads">${[0, 1, 2, 3].map(i => `<button class="pad4" data-p="${i}"><b></b><small></small></button>`).join('')}</div></div>
  </div>
  <div class="dstatus"></div>
</section>`;
}
const LOOP_SIZES = [[1 / 32, '1/32'], [1 / 16, '1/16'], [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 2, '1/2'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32'], [64, '64'], [128, '128']];
const PAD_LABEL = { hot: ['1', '2', '3', '4'], loop: ['1', '2', '4', '8'], roll: ['1/4', '1/2', '1', '2'] };
const LOOP_BEATS = [1, 2, 4, 8], ROLL_BEATS = [0.25, 0.5, 1, 2];
function bindDeck(d) {
  const host_ = $(d.id === 'A' ? '#deckAHost' : '#deckBHost'); host_.innerHTML = deckHTML(d.id);
  const r = host_.firstElementChild, q = s => $(s, r), strip = $('#strip' + d.id), chf = $('#chf' + d.id);
  const ui = d.ui = {
    root: r, ti: q('.ti'), ar: q('.ar'), bpm: q('.bpm'), key: q('.key'), wave: q('canvas.wave'), plat: q('.plat canvas'),
    el: q('.times .el'), rm: q('.times .rm'), tf: q('.tf'), tv: q('.tv'), rng: q('.rng'), vf: $('.vf', chf), vv: $('.vv', chf), vu: $('canvas.vu', chf), vdb: $('.vdb', chf),
    play: q('.play'), st: q('.dstatus'), pads: $$('.pad4', r), modes: $$('.pmodes button', r), echo: q('.echo'), lock: q('.lock'), ai: q('.ai'), kara: q('.kara'), stems: {}, knobs: {}
  };
  const K = (k, o) => ui.knobs[k] = makeKnob($(`[data-k="${k}"]`, strip) || q(`[data-k="${k}"]`), o);
  K('gain', { label: 'GANANCIA', min: -15, max: 15, def: 0, bip: true, fmt: v => (v > 0 ? '+' : '') + v.toFixed(1), onChange: v => d.trim.gain.setTargetAtTime(Math.pow(10, v / 20), ctx.currentTime, 0.02) });
  K('hi', { label: 'AGUDOS', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('hi', v) });
  K('mid', { label: 'MEDIOS', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('mid', v) });
  K('lo', { label: 'GRAVES', min: 0, max: 200, def: 100, bip: true, fmt: v => Math.round(v) + '%', onChange: v => d.setEq('lo', v) });
  K('nz', { label: 'RUIDO', tip: 'Cuánto ruido se quita (siseo, zumbido, ruidos de IA). Se activa con 🔇 RUIDO del plato', min: 0, max: 100, def: 70, fmt: v => Math.round(v) + '%', onChange: v => { d.nzLevel = v; if (d.cleanAmt > 0) d.setClean(v); else d.updNz && d.updNz(); } });
  K('filter', { label: 'FILTRO', min: -1, max: 1, def: 0, bip: true, fmt: v => v < -0.02 ? 'LP' + Math.round(-v * 100) : v > 0.02 ? 'HP' + Math.round(v * 100) : 'OFF', onChange: v => d.setFilter(v) });
  K('key', { label: 'TONO', min: -10, max: 10, def: 0, step: 1, bip: true, fmt: v => { const k = d.analysis && d.analysis.key; const sg = (v > 0 ? '+' : '') + v; return k ? sg + ' ' + NOTES[((k.pc + v) % 12 + 12) % 12] + (k.minor ? 'm' : '') : sg + ' st'; }, onChange: v => d.setKey(v) });
  STEMS.forEach(([k]) => {
    const label = q(`[data-s="${k}"]`), input = $('input', label), em = $('em', label);
    ui.stems[k] = { label, input, em };
    input.addEventListener('input', () => { d.stemVals[k] = Number(input.value); d.applyStems(); });
    input.addEventListener('dblclick', () => { d.stemVals[k] = 100; d.applyStems(); });
  });
  ui.stems.instr.label.title = 'Otros: lo que no es voz, batería, bajo, guitarra ni piano (sin IA: todo menos la voz)';
  setTimeout(() => d.updStemAvail(), 0);
  ui.stems.coros.label.title = 'Coros y sonidos abiertos a los lados del estéreo';
  ui.stems.voz.label.title = 'Voz principal (sin IA: lo que suena centrado; con ✂ IA: la voz real)';
  ui.nz = q('.nz'); ui.nz.onclick = () => d.setClean(d.cleanAmt > 0 ? 0 : (d.nzLevel ?? 70));
  q('.srst').onclick = () => { STEMS.forEach(([k]) => d.stemVals[k] = 100); d.applyStems(); };
  ui.kara.onclick = () => {
    const on = d.stemVals.voz !== 0;
    d.stemVals.voz = on ? 0 : 100;
    // con IA, la pista de voz tiene voz principal (centro) y coros/reverberación (lados): se quitan las dos
    d.stemVals.coros = on ? (d.stems ? 0 : 55) : 100; d.applyStems();
    if (on && !d.stems && !CX.karaTip) { CX.karaTip = true; toast(host ? 'Sin IA la voz baja mucho pero no desaparece del todo. Para quitarla del todo pulsa ✂ IA (o 🤖 Transcribir con IA, que también la separa).' : 'Sin IA la voz baja mucho pero no desaparece del todo; para quitarla del todo hace falta la app con IA.', 8000); } if (d.stemVals.voz === 0 && !settings.lyricsOn) { settings.lyricsOn = true; $('#lyrOn').checked = true; saveSettings(); } };
  ui.ai.onclick = () => d.stems ? (d.clearStems(), d.updTitle(), toast('Separación IA desactivada.')) : aiSeparate(d);
  // tempo
  ui.tf.addEventListener('input', () => { d._glide = null; d.setTempo(Number(ui.tf.value)); });
  ui.tf.addEventListener('dblclick', () => d.setTempo(0));
  q('.t0').onclick = () => d.setTempo(0);
  q('.stog').onclick = () => { settings.stemsOpen = !settings.stemsOpen; saveSettings(); $$('.stembox').forEach(b => b.classList.toggle('open', settings.stemsOpen)); };
  q('.stembox').classList.toggle('open', !!settings.stemsOpen);
  // pads con modos (como una controladora): hot cue, bucle automático, roll y sampler
  d.padMode = (settings.padMode && settings.padMode[d.id]) || 'hot';
  ui.modes.forEach(b => b.onclick = () => { d.padMode = b.dataset.m; (settings.padMode ||= {})[d.id] = d.padMode; saveSettings(); d.updHot(); });
  ui.pads.forEach((b, i) => {
    b.addEventListener('pointerdown', e => {
      if (e.button === 2) return; b.classList.add('down');
      if (d.padMode === 'hot') d.hotcue(i, e.shiftKey);
      else if (d.padMode === 'loop') d.toggleLoop(LOOP_BEATS[i]);
      else if (d.padMode === 'roll') d.startRoll(ROLL_BEATS[i]);
      else playPad(i + d.side * 4);
    });
    const up = () => { b.classList.remove('down'); if (d.padMode === 'roll') d.endRoll(); };
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up);
    b.oncontextmenu = e => { e.preventDefault(); if (d.padMode === 'hot') d.hotcue(i, true); };
  });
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
  ui.echo.onclick = () => d.setEcho(!d.echoOn);
  ui.lock.onclick = () => d.setKeyLock(!d.keyLock);
  q('.lyr').onclick = e => lyricsMenu(d, e.currentTarget);
  q('.keym').onclick = () => matchKey(d);
  q('.ej').onclick = () => d.eject();
  // forma de onda: clic para buscar
  const wx = e => { const b = ui.wave.getBoundingClientRect(); return { x: e.clientX - b.left, w: b.width }; };
  const near = (x, w) => { if (!d.duration) return null; if (Math.abs(x - d.inPt / d.duration * w) < 9) return 'in'; if (Math.abs(x - d.end / d.duration * w) < 9) return 'out'; return null; };
  let wdrag = null;
  ui.wave.addEventListener('pointerdown', e => {
    if (!d.duration || e.button !== 0) return; const { x, w } = wx(e), t = clamp(x / w, 0, 1) * d.duration;
    if (e.shiftKey) { d.inPt = Math.min(t, d.end - 1); d.saveCue(); return; }
    wdrag = near(x, w); if (wdrag) ui.wave.setPointerCapture(e.pointerId); else d.seek(t);
  });
  ui.wave.addEventListener('pointermove', e => {
    const { x, w } = wx(e);
    if (wdrag && ui.wave.hasPointerCapture(e.pointerId)) {
      const t = clamp(x / w, 0, 1) * d.duration;
      if (wdrag === 'in') d.inPt = clamp(t, 0, d.end - 1);
      else { d.outPt = clamp(t, d.inPt + 1, d.duration); if (d.outPt >= d.duration - 0.05) d.outPt = 0; }
    } else ui.wave.style.cursor = near(x, w) ? 'ew-resize' : 'pointer';
  });
  ui.wave.addEventListener('pointerup', () => { if (wdrag) { wdrag = null; d.saveCue(); } });
  ui.wave.addEventListener('contextmenu', e => { e.preventDefault(); if (!d.duration) return; const { x, w } = wx(e), t = clamp(x / w, 0, 1) * d.duration; if (t > d.inPt + 1) { d.outPt = t; d.saveCue(); } });
  ui.wave.addEventListener('dblclick', () => d.track && openCueEditor(d.track));
  // disco: arrastrar para buscar
  let la = null;
  let tdrag = false;
  ui.plat.addEventListener('pointerdown', e => { const h = platHit(d, e); if (h.a === 'tempo') { tdrag = true; ui.plat.setPointerCapture(e.pointerId); platAction(d, h); return; } if (h.a !== 'plat') { platAction(d, h); return; } if (!d.track) return; ui.plat.setPointerCapture(e.pointerId); la = platAngle(e); });
  ui.plat.addEventListener('pointermove', e => { if (tdrag && ui.plat.hasPointerCapture(e.pointerId)) { const h = platHit(d, e); if (h.a === 'tempo') platAction(d, h); return; } if (la == null || !ui.plat.hasPointerCapture(e.pointerId)) return; const a = platAngle(e); let da = a - la; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; la = a; d.angle += da; d.seek(d.time + da / (2 * Math.PI) * 1.8); });
  ui.plat.addEventListener('pointerup', () => { la = null; tdrag = false; });
  function platAngle(e) { const b = ui.plat.getBoundingClientRect(), L = d._pc, sx = b.width / ui.plat.width; const cx = L && L.cx ? b.left + L.cx * sx : b.left + b.width * 0.46, cy = L && L.cy ? b.top + L.cy * sx : b.top + b.height * 0.52; return Math.atan2(e.clientY - cy, e.clientX - cx); }
  d.sizePlat = () => {
    const box = $('.plat', r).getBoundingClientRect(), dpr = Math.min(perf().dpr, devicePixelRatio || 1);
    if (settings.platStyle === 'plx') { const w = Math.max(80, Math.floor(box.width)), h = Math.max(60, Math.floor(box.height)); ui.plat.style.width = w + 'px'; ui.plat.style.height = h + 'px'; ui.plat.width = Math.round(w * dpr); ui.plat.height = Math.round(h * dpr); }
    else { const s = Math.max(60, Math.floor(Math.min(box.width, box.height))); ui.plat.style.width = ui.plat.style.height = s + 'px'; ui.plat.width = ui.plat.height = Math.round(s * dpr); }
    d._platKey = null;
  };
  new ResizeObserver(() => { requestAnimationFrame(() => {
    const dpr = devicePixelRatio || 1; d.sizePlat();
    ui.wave.width = Math.round(ui.wave.clientWidth * dpr); ui.wave.height = Math.round(ui.wave.clientHeight * dpr);
  }); }).observe($('.dmid', r));
  new ResizeObserver(() => { const dp = devicePixelRatio || 1; ui.vu.height = Math.max(40, Math.round(ui.vu.clientHeight * dp)); ui.vu.width = Math.max(16, Math.round(ui.vu.clientWidth * dp)); }).observe(ui.vu);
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
function hexRGB(h) { const n = parseInt(String(h).slice(1), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const rgba = (h, a) => { const [r, g, b] = hexRGB(h); return `rgba(${r},${g},${b},${a})`; };
const shade = (h, f) => { const [r, g, b] = hexRGB(h); return `rgb(${r * f | 0},${g * f | 0},${b * f | 0})`; };
function platLayers(d, S) {
  const col = d.side ? settings.colorB : settings.colorA, pc = d.side ? settings.platColorB : settings.platColorA;
  const key = [S, col, pc, settings.lightOn, settings.vinyl].join('|'); if (d._platKey === key && d._pc) return d._pc;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cx = S * 0.46, cy = S * 0.53, R = S * 0.39, [v1, v2] = vinylCols(d);
  // base: chasis de aluminio + vinilo con surcos y reflejos
  const base = mk(), g = base.getContext('2d');
  const bg = g.createRadialGradient(cx - R * 0.3, cy - R * 0.4, R * 0.2, cx, cy, R * 1.15); bg.addColorStop(0, '#2c3037'); bg.addColorStop(1, '#111317');
  g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, R * 1.11, 0, 7); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = S * 0.004; g.stroke();
  g.fillStyle = '#23272e'; g.beginPath(); g.arc(cx, cy, R * 1.055, 0, 7); g.fill();
  const vg = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R); vg.addColorStop(0, isMetal() ? v1 : shade(v1, 1.6)); vg.addColorStop(1, isMetal() ? v2 : v1);
  g.fillStyle = vg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  g.lineWidth = Math.max(1, S * 0.0018);
  drawGrooves(g, cx, cy, R * 0.37, R * 0.985, S, 5);
  if (g.createConicGradient) {
    const cg = g.createConicGradient(-0.7, cx, cy);
    [[0, 0], [0.06, isMetal() ? 0.35 : 0.12], [0.12, 0], [0.5, 0], [0.56, isMetal() ? 0.28 : 0.09], [0.62, 0], [1, 0]].forEach(([o, a]) => cg.addColorStop(o, `rgba(255,255,255,${a})`));
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.arc(cx, cy, R * 0.35, 0, 7, true); g.fill();
  }
  // anillo de luz (el brillo se dibuja una sola vez)
  const glow = mk(), gg = glow.getContext('2d');
  gg.shadowColor = col; gg.shadowBlur = S * 0.05; gg.strokeStyle = col; gg.lineWidth = S * 0.011; gg.beginPath(); gg.arc(cx, cy, R * 1.09, 0, 7); gg.stroke();
  // puntos estroboscópicos (giran)
  const strobe = mk(), sg = strobe.getContext('2d'); sg.translate(cx, cy);
  for (let i = 0; i < 96; i++) { sg.rotate(Math.PI * 2 / 96); sg.fillStyle = settings.lightOn ? rgba(col, i % 2 ? 0.25 : 0.9) : (i % 2 ? '#3a3f48' : '#7a818c'); sg.fillRect(R * 1.015, -S * 0.003, S * 0.011, S * 0.006); }
  d._pc = { base, glow, strobe, cx, cy, R }; d._platKey = key; return d._pc;
}
function jogLayers(d, S) {
  const col = d.side ? settings.colorB : settings.colorA, pc = d.side ? settings.platColorB : settings.platColorA;
  const key = ['jog', S, col, pc, settings.lightOn].join('|'); if (d._platKey === key && d._pc) return d._pc;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cx = S * 0.5, cy = S * 0.5, R = S * 0.36;
  const base = mk(), g = base.getContext('2d');
  // aro de LEDs (apagados) y hueco del chasis
  g.fillStyle = '#060708'; g.beginPath(); g.arc(cx, cy, R * 1.26, 0, 7); g.fill();
  for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; g.fillStyle = settings.lightOn ? rgba(col, 0.13) : '#1a1c20'; g.beginPath(); g.arc(cx + Math.cos(a) * R * 1.205, cy + Math.sin(a) * R * 1.205, S * 0.008, 0, 7); g.fill(); }
  // tapa superior negra brillante con aro plateado
  const rim = g.createConicGradient ? g.createConicGradient(0, cx, cy) : null;
  if (rim) { [[0, '#8d939b'], [0.12, '#f4f6f8'], [0.25, '#7c828a'], [0.4, '#dfe3e7'], [0.55, '#6c727a'], [0.7, '#eef1f4'], [0.85, '#868c94'], [1, '#8d939b']].forEach(([o, c]) => rim.addColorStop(o, c)); g.fillStyle = rim; }
  else g.fillStyle = '#b8bec6';
  g.beginPath(); g.arc(cx, cy, R * 1.035, 0, 7); g.fill();
  const tg = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R); tg.addColorStop(0, shade(pc, 2.4)); tg.addColorStop(0.6, shade(pc, 1.3)); tg.addColorStop(1, pc);
  g.fillStyle = tg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  g.lineWidth = Math.max(1, S * 0.0015);
  for (let rr = R * 0.45; rr < R * 0.98; rr += R * 0.045) { g.strokeStyle = 'rgba(255,255,255,.035)'; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.stroke(); }
  const gl = g.createLinearGradient(cx - R, cy - R, cx + R * 0.2, cy + R * 0.2); gl.addColorStop(0, 'rgba(255,255,255,.16)'); gl.addColorStop(0.5, 'rgba(255,255,255,.02)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  // buje central plateado
  const hub = g.createRadialGradient(cx - R * 0.1, cy - R * 0.12, R * 0.02, cx, cy, R * 0.4); hub.addColorStop(0, '#ffffff'); hub.addColorStop(0.5, '#b9bfc7'); hub.addColorStop(1, '#5c626a');
  g.fillStyle = hub; g.beginPath(); g.arc(cx, cy, R * 0.4, 0, 7); g.fill();
  // aro moleteado (gira)
  const grip = mk(), gg = grip.getContext('2d'); gg.translate(cx, cy);
  gg.fillStyle = '#141619'; gg.beginPath(); gg.arc(0, 0, R * 1.16, 0, 7); gg.arc(0, 0, R * 1.04, 0, 7, true); gg.fill();
  for (let i = 0; i < 120; i++) { gg.rotate(Math.PI * 2 / 120); gg.fillStyle = i % 2 ? '#24272c' : '#0b0c0e'; gg.fillRect(R * 1.045, -S * 0.004, R * 0.11, S * 0.008); }
  d._pc = { base, grip, cx, cy, R }; d._platKey = key; return d._pc;
}
function drawJog(d, dt) {
  const cv = d.ui.plat, g = cv.getContext('2d'), S = cv.width; if (!S) return;
  if (d.playing) d.angle += dt * 2 * Math.PI * (33.333 / 60) * d.el.playbackRate;
  const L = jogLayers(d, S), { cx, cy, R } = L, col = d.side ? settings.colorB : settings.colorA, lvl = clamp(d._lvl || 0, 0, 1);
  g.clearRect(0, 0, S, S); g.drawImage(L.base, 0, 0);
  // LEDs: progreso de la canción y punto que gira
  const p = d.duration ? clamp((d.time - d.inPt) / Math.max(0.1, d.end - d.inPt), 0, 1) : 0, n = 40, pos = ((d.angle / (Math.PI * 2)) % 1 + 1) % 1;
  if (settings.lightOn && d.track) {
    g.save(); g.shadowColor = col; g.shadowBlur = S * 0.02;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i / n * Math.PI * 2, on = i / n <= p, spin = Math.abs(i / n - pos) < 0.5 / n * 2.2 || Math.abs(i / n - pos) > 1 - 1.1 / n;
      if (!on && !spin) continue; g.fillStyle = spin ? '#ffffff' : rgba(col, 0.55 + 0.45 * lvl);
      g.beginPath(); g.arc(cx + Math.cos(a) * R * 1.205, cy + Math.sin(a) * R * 1.205, S * 0.008, 0, 7); g.fill();
    }
    g.restore();
  }
  g.save(); g.translate(cx, cy); g.rotate(d.angle); g.translate(-cx, -cy); g.drawImage(L.grip, 0, 0); g.restore();
  // marca blanca que gira sobre la tapa
  g.save(); g.translate(cx, cy); g.rotate(d.angle); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(R * 0.78, -S * 0.004, R * 0.18, S * 0.008); g.restore();
  const LR = R * 0.34;
  g.save(); g.translate(cx, cy); g.rotate(d.angle);
  if (d.track && d.track.kind === 'video' && !d.cover && d.el.readyState >= 2) {
    g.beginPath(); g.arc(0, 0, LR, 0, 7); g.clip(); const v = d.el, iw = v.videoWidth, ih = v.videoHeight, sc = (LR * 2) / Math.min(iw, ih); g.drawImage(v, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc);
  } else g.drawImage(labelLayer(d, LR), -Math.ceil(LR * 2) / 2, -Math.ceil(LR * 2) / 2);
  g.restore();
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = S * 0.006; g.beginPath(); g.arc(cx, cy, LR, 0, 7); g.stroke();
}
/* ---- giradiscos negro de tracción directa (estilo ZAHU TP) ---- */
function noiseTex(g, x, y, w, h, a) { const im = g.getImageData(x, y, w, h), D = im.data; for (let i = 0; i < D.length; i += 4) { const n = (Math.random() - 0.5) * a; D[i] += n; D[i + 1] += n; D[i + 2] += n; } g.putImageData(im, x, y); }
function drawGrooves(g, cx, cy, r0, r1, S, seed) {
  // surcos finos con relieve: cada anillo mezcla claro/oscuro al azar; zonas lisas entre canciones; entrada y salida brillantes
  let rnd = seed || 7; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const step = Math.max(0.75, S * 0.0011), gaps = [0.36, 0.52, 0.64, 0.75, 0.86].map(f => r0 + (r1 - r0) * (f + (R() - 0.5) * 0.05));
  let band = 0.5;
  for (let rr = r0; rr < r1; rr += step) {
    const gap = gaps.some(q => Math.abs(rr - q) < S * 0.003); band += (R() - 0.5) * 0.12; band = clamp(band, 0.2, 0.8);
    g.lineWidth = step * 0.62;
    g.strokeStyle = gap ? 'rgba(0,0,0,.6)' : (Math.floor(rr / step) % 2 ? `rgba(255,255,255,${(0.035 + R() * 0.05) * (0.6 + band)})` : `rgba(0,0,0,${0.22 + R() * 0.22})`);
    g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.stroke();
  }
  gaps.forEach(q => { const gg = g.createRadialGradient(cx, cy, q - S * 0.003, cx, cy, q + S * 0.004); gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(0.5, 'rgba(255,255,255,.09)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); g.strokeStyle = gg; g.lineWidth = S * 0.006; g.beginPath(); g.arc(cx, cy, q, 0, 7); g.stroke(); });
  g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = Math.max(1, S * 0.0028); g.beginPath(); g.arc(cx, cy, r1, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = Math.max(1, S * 0.006); g.beginPath(); g.arc(cx, cy, r0 + S * 0.004, 0, 7); g.stroke();
}
/* =====================================================================
   v1.6 · PLATOS: nitidez máxima, fondos integrados, luces de haz,
   color del vinilo, etiqueta con el nombre del archivo y giradiscos DD-1
   ===================================================================== */
let NOISE = null;
function noisePat(g) {
  if (!NOISE) { NOISE = document.createElement('canvas'); NOISE.width = NOISE.height = 256; const q = NOISE.getContext('2d'), im = q.createImageData(256, 256); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 14; } q.putImageData(im, 0, 0); }
  return g.createPattern(NOISE, 'repeat');
}
// el color del vinilo: negro, oro, plata, acero, rojo, azul, blanco o uno propio
const VINYL = { black: ['#0b0b0c', '#020202'], gold: ['#d9b45a', '#6b5016'], silver: ['#d7dbe0', '#6e747c'], steel: ['#8b939c', '#30353b'], red: ['#c0222c', '#3d070b'], blue: ['#2763c9', '#0a1a3d'], white: ['#f2f2f2', '#9a9a9a'], green: ['#1f9e57', '#06321a'], purple: ['#7a35c9', '#22093f'] };
const vinylCols = d => settings.vinyl && settings.vinyl !== 'custom' && VINYL[settings.vinyl] ? VINYL[settings.vinyl] : [(d.side ? settings.platColorB : settings.platColorA) || '#0b0b0b', shade((d.side ? settings.platColorB : settings.platColorA) || '#0b0b0b', 0.35)];
const isMetal = () => ['gold', 'silver', 'steel'].includes(settings.vinyl);
function drawRecord(g, d, cx, cy, R, S) {
  const [c1, c2] = vinylCols(d), rg = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, R);
  rg.addColorStop(0, c1); rg.addColorStop(0.55, shade(c1, 0.85)); rg.addColorStop(1, c2);
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
  drawGrooves(g, cx, cy, R * 0.37, R * 0.985, S, 11 + d.side);
}
function recordSheen(cx, cy, R, S, strong) {
  // brillo en abanico de un foco sobre los surcos: dos lóbulos opuestos, suaves, más intensos en el centro del surco
  const c = document.createElement('canvas'); c.width = c.height = Math.max(1, Math.round(S)); const sh = c.getContext('2d');
  if (sh.createConicGradient) {
    const a = strong ? 0.42 : 0.2, cg = sh.createConicGradient(-0.95, cx, cy), lobe = (o, k) => [[o - 0.075, 0], [o - 0.045, a * 0.18 * k], [o - 0.02, a * 0.6 * k], [o, a * k], [o + 0.02, a * 0.6 * k], [o + 0.045, a * 0.18 * k], [o + 0.075, 0]];
    [[0, 0], ...lobe(0.1, 1), [0.4, 0], ...lobe(0.6, 0.7), [1, 0]].filter(([o]) => o >= 0 && o <= 1).sort((x, y) => x[0] - y[0]).forEach(([o, v]) => cg.addColorStop(o, `rgba(255,255,255,${v.toFixed(3)})`));
    sh.fillStyle = cg; sh.beginPath(); sh.arc(cx, cy, R * 0.985, 0, 7); sh.arc(cx, cy, R * 0.36, 0, 7, true); sh.fill();
    // más brillo a media distancia del centro y menos en los bordes
    sh.globalCompositeOperation = 'destination-in'; const rg = sh.createRadialGradient(cx, cy, R * 0.36, cx, cy, R);
    rg.addColorStop(0, 'rgba(0,0,0,.35)'); rg.addColorStop(0.45, 'rgba(0,0,0,1)'); rg.addColorStop(0.85, 'rgba(0,0,0,.85)'); rg.addColorStop(1, 'rgba(0,0,0,.3)'); sh.fillStyle = rg; sh.fillRect(0, 0, c.width, c.height);
    // irisación muy leve en el brillo (como la luz sobre el vinilo)
    sh.globalCompositeOperation = 'source-atop'; const ir = sh.createConicGradient(-0.95, cx, cy); ['rgba(120,180,255,.10)', 'rgba(255,255,255,0)', 'rgba(255,200,120,.08)', 'rgba(255,255,255,0)', 'rgba(120,180,255,.10)'].forEach((v, i, A) => ir.addColorStop(i / (A.length - 1), v)); sh.fillStyle = ir; sh.fillRect(0, 0, c.width, c.height);
  }
  return c;
}
// centro del disco: el nombre del archivo (imagen fija y ligera)
function labelLayer(d, LR) {
  const col = d.side ? settings.colorB : settings.colorA, sz = Math.ceil(LR * 2), t = d.track;
  const key = [sz, col, settings.nameColor, t ? t.id + t.name + t.title : ''].join('|'); if (d._lblKey === key && d._lbl) return d._lbl;
  const c = document.createElement('canvas'); c.width = c.height = sz; const g = c.getContext('2d'); g.translate(sz / 2, sz / 2);
  g.beginPath(); g.arc(0, 0, LR, 0, 7); g.clip();
  const lg = g.createRadialGradient(-LR * 0.3, -LR * 0.3, 0, 0, 0, LR); lg.addColorStop(0, shade(col, 1.2)); lg.addColorStop(1, shade(col, 0.45)); g.fillStyle = lg; g.fillRect(-LR, -LR, LR * 2, LR * 2);
  g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = LR * 0.02; g.beginPath(); g.arc(0, 0, LR * 0.93, 0, 7); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = LR * 0.05;
  g.fillStyle = settings.nameColor; g.font = `800 ${Math.round(LR * 0.2)}px "Helvetica Neue", "Segoe UI", system-ui`; g.fillText('ZAHU DJ', 0, -LR * 0.55);
  if (t) {
    const name = String(t.name || t.title).replace(/\.[^.]+$/, ''), words = name.split(/\s+/), lines = []; let cur = '';
    g.font = `600 ${Math.round(LR * 0.16)}px system-ui`;
    for (const w of words) { const s = cur ? cur + ' ' + w : w; if (g.measureText(s).width > LR * 1.55 && cur) { lines.push(cur); cur = w; } else cur = s; }
    if (cur) lines.push(cur); const L = lines.slice(0, 3); if (lines.length > 3) L[2] = trunc(g, L[2] + '…', LR * 1.5);
    g.fillStyle = '#fff'; L.forEach((s, i) => g.fillText(trunc(g, s, LR * 1.6), 0, LR * (0.08 + (i - (L.length - 1) / 2) * 0.21)));
    g.font = `${Math.round(LR * 0.11)}px system-ui`; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(d.side ? 'CARA B' : 'CARA A', 0, LR * 0.66);
  }
  g.shadowBlur = 0; d._lbl = c; d._lblKey = key; return c;
}
// haz de luz: más definido en la lámpara y se abre hacia el plato
function beamPath(g, lx, ly, tx, ty, len, half) {
  const a = Math.atan2(ty - ly, tx - lx);
  g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + Math.cos(a - half) * len, ly + Math.sin(a - half) * len);
  g.arc(lx, ly, len, a - half, a + half); g.closePath();
}
function beamLayer(S, W, H, lamps, cx, cy, len) {
  const c = document.createElement('canvas'); c.width = W || S; c.height = H || S; const g = c.getContext('2d');
  for (const [lx, ly, col] of lamps) {
    g.save(); beamPath(g, lx, ly, cx, cy, len, 0.3); g.clip();
    const rg = g.createRadialGradient(lx, ly, 0, lx, ly, len); rg.addColorStop(0, rgba(col, 0.95)); rg.addColorStop(0.25, rgba(col, 0.55)); rg.addColorStop(1, rgba(col, 0));
    g.fillStyle = rg; g.fillRect(0, 0, c.width, c.height);
    const a = Math.atan2(cy - ly, cx - lx), lg = g.createLinearGradient(lx + Math.cos(a + 1.57) * len * 0.3, ly + Math.sin(a + 1.57) * len * 0.3, lx + Math.cos(a - 1.57) * len * 0.3, ly + Math.sin(a - 1.57) * len * 0.3);
    lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(0.35, 'rgba(0,0,0,0)'); lg.addColorStop(0.65, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = lg; g.fillRect(0, 0, c.width, c.height); g.restore();
  }
  return c;
}
function strobeDots(q, lq, cx, cy, Rp, S, rows) {
  rows.forEach(([f, n], row) => {
    for (let i = 0; i < n; i++) {
      const a = (i + (row % 2) * 0.5) / n * Math.PI * 2, x = cx + Math.cos(a) * Rp * f, y = cy + Math.sin(a) * Rp * f, r = S * 0.0034;
      const dg = q.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); dg.addColorStop(0, '#ffffff'); dg.addColorStop(1, '#8d939b');
      q.fillStyle = dg; q.beginPath(); q.arc(x, y, r, 0, 7); q.fill();
      if (lq) { lq.fillStyle = '#fff'; lq.beginPath(); lq.arc(x, y, r * 1.3, 0, 7); lq.fill(); }
    }
  });
}
function zahuBadge(q, x, y, h, glow) {
  // placa Z ZAHU grande, con brillo del color elegido
  const w = h * 4.6;
  q.save(); if (glow) { q.shadowColor = glow; q.shadowBlur = h * 0.5; }
  q.strokeStyle = glow || '#e8ebef'; q.lineWidth = h * 0.07; q.beginPath(); q.roundRect(x, y, w, h, h * 0.32); q.stroke();
  q.beginPath(); q.roundRect(x + h * 0.16, y + h * 0.16, h * 0.68, h * 0.68, h * 0.16); q.stroke();
  q.fillStyle = glow || '#e8ebef'; q.textAlign = 'center'; q.textBaseline = 'middle';
  q.font = `900 ${Math.round(h * 0.5)}px "Arial Black", system-ui`; q.fillText('Z', x + h * 0.5, y + h * 0.53);
  q.font = `800 ${Math.round(h * 0.62)}px "Helvetica Neue", "Arial Black", system-ui`; try { q.letterSpacing = Math.round(h * 0.07) + 'px'; } catch { }
  q.fillText('ZAHU', x + h + (w - h) / 2, y + h * 0.54); try { q.letterSpacing = '0px'; } catch { }
  q.restore();
}
const logoGlow = () => settings.zahuGlowOn === false ? null : (settings.zahuGlow || '#5aa0ff');
function plinthTint(g, x, y, w, h, r) {
  // la caja del plato deja ver el fondo elegido: solo un velo oscuro con relieve
  g.fillStyle = 'rgba(0,0,0,.32)'; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.fillStyle = noisePat(g); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = Math.max(1, h * 0.003); g.stroke();
}
/* ---- giradiscos negro ZAHU TP (rehecho) ---- */
function tpLayers(d, S) {
  const col = d.side ? settings.colorB : settings.colorA;
  const key = ['tp2', S, col, settings.nameColor, settings.vinyl, settings.platColorA, settings.platColorB, logoGlow()].join('|'); if (d._platKey === key && d._pc) return d._pc;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cx = S * 0.43, cy = S * 0.5, Rp = S * 0.405, Rm = Rp * 0.84;
  const base = mk(), g = base.getContext('2d');
  plinthTint(g, S * 0.004, S * 0.004, S * 0.992, S * 0.992, S * 0.025);
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(cx + S * 0.008, cy + S * 0.012, Rp * 1.02, 0, 7); g.fill();
  const lamps = [[2.55, col], [1.08, '#ffd27a']].map(([a, c]) => [cx + Math.cos(a) * Rp * 1.07, cy + Math.sin(a) * Rp * 1.07, c]);
  lamps.forEach(([lx, ly]) => { g.fillStyle = '#050506'; g.beginPath(); g.arc(lx, ly, S * 0.014, 0, 7); g.fill(); g.strokeStyle = '#3a3e45'; g.lineWidth = S * 0.003; g.stroke(); });
  const bx = S * 0.04, by = S * 0.865, bw = S * 0.13, bh = S * 0.09;
  const sg = g.createLinearGradient(0, by, 0, by + bh); sg.addColorStop(0, '#e9ecef'); sg.addColorStop(1, '#9aa0a8');
  g.fillStyle = sg; g.beginPath(); g.roundRect(bx, by, bw, bh, S * 0.006); g.fill(); g.strokeStyle = '#555'; g.lineWidth = S * 0.002; g.stroke();
  g.fillStyle = '#222'; g.font = `600 ${Math.round(S * 0.016)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('START/STOP', bx + bw / 2, by + bh / 2);
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `700 ${Math.round(S * 0.018)}px "Helvetica Neue", system-ui`; g.textAlign = 'right';
  g.fillText('Z ZAHU  TP-1', S * 0.97, S * 0.955); g.font = `${Math.round(S * 0.011)}px system-ui`; g.fillStyle = 'rgba(255,255,255,.5)'; g.fillText('Professional Direct Drive Turntable', S * 0.97, S * 0.978);
  drawArmBase(g, S, S * 0.885, S * 0.13);
  const plat = mk(), q = plat.getContext('2d'), lit = mk(), lq = lit.getContext('2d');
  const rg = q.createRadialGradient(cx, cy, Rm, cx, cy, Rp); rg.addColorStop(0, '#2b2e33'); rg.addColorStop(0.5, '#3a3e44'); rg.addColorStop(1, '#202226');
  q.fillStyle = rg; q.beginPath(); q.arc(cx, cy, Rp, 0, 7); q.fill();
  q.strokeStyle = 'rgba(255,255,255,.28)'; q.lineWidth = S * 0.002; q.beginPath(); q.arc(cx, cy, Rp * 0.995, 0, 7); q.stroke();
  strobeDots(q, lq, cx, cy, Rp, S, [[0.965, 183], [0.935, 177], [0.905, 171], [0.875, 165]]);
  q.fillStyle = '#121314'; q.beginPath(); q.arc(cx, cy, Rm, 0, 7); q.fill(); q.fillStyle = noisePat(q); q.fill();
  q.strokeStyle = '#d9dde2'; q.lineWidth = S * 0.0045; q.beginPath(); q.arc(cx, cy, Rm * 0.9, 0, 7); q.stroke();
  zahuBadge(q, cx - Rm * 0.62, cy - Rm * 0.11, Rm * 0.22, logoGlow());
  const rec = mk(); drawRecord(rec.getContext('2d'), d, cx, cy, Rm * 0.985, S);
  const sheen = recordSheen(cx, cy, Rm, S, isMetal());
  const beams = beamLayer(S, 0, 0, lamps, cx, cy, Rp * 0.62), mask = beamLayer(S, 0, 0, lamps.map(([x, y]) => [x, y, '#ffffff']), cx, cy, Rp * 0.62);
  const tmp = mk();
  d._pc = { base, plat, lit, rec, sheen, beams, mask, tmp, cx, cy, R: Rm, Rp, hit: { ss: [bx, by, bw, bh] } }; d._platKey = key; return d._pc;
}
function litDots(g, L, d, cx, cy, W, H) {
  const t = L.tmp.getContext('2d'); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, W, H);
  t.save(); t.translate(cx, cy); t.rotate(d.angle); t.translate(-cx, -cy); t.drawImage(L.lit, 0, 0); t.restore();
  t.globalCompositeOperation = 'destination-in'; t.drawImage(L.mask, 0, 0); t.globalCompositeOperation = 'source-over';
  g.save(); g.globalCompositeOperation = 'lighter'; g.drawImage(L.tmp, 0, 0); g.globalAlpha = 0.55 + 0.45 * clamp((d._lvl || 0) * 1.5, 0, 1); g.drawImage(L.beams, 0, 0); g.restore();
}
function drawTP(d, dt) {
  const cv = d.ui.plat, g = cv.getContext('2d'), S = cv.width; if (!S) return;
  if (d.playing) d.angle += dt * 2 * Math.PI * (33.333 / 60) * d.el.playbackRate;
  const L = tpLayers(d, S), { cx, cy, R } = L, col = d.side ? settings.colorB : settings.colorA;
  const rot = c => { g.save(); g.translate(cx, cy); g.rotate(d.angle); g.translate(-cx, -cy); g.drawImage(c, 0, 0); g.restore(); };
  g.clearRect(0, 0, S, S); g.drawImage(L.base, 0, 0); rot(L.plat);
  if (settings.lightOn && d.playing) litDots(g, L, d, cx, cy, S, S);
  const p = d.duration ? clamp((d.time - d.inPt) / Math.max(0.1, d.end - d.inPt), 0, 1) : 0;
  if (d.track) {
    rot(L.rec); const LR = R * 0.34, lb = labelLayer(d, LR);
    g.save(); g.translate(cx, cy); g.rotate(d.angle); g.drawImage(lb, -lb.width / 2, -lb.height / 2); g.restore(); g.drawImage(L.sheen, 0, 0);
    g.strokeStyle = rgba(col, 0.85); g.lineWidth = S * 0.006; g.beginPath(); g.arc(cx, cy, L.Rp * 1.012, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
  }
  // botón 33/45 encendido
  [['33', 0], ['45', 1]].forEach(([t, i]) => { const x = S * 0.19 + i * S * 0.075, y = S * 0.915, on = !!d.speed45 === !!i; g.fillStyle = on ? rgba(col, 0.9) : '#2a2d32'; g.fillRect(x, y, S * 0.065, S * 0.026); g.fillStyle = on ? '#fff' : '#c9ced5'; g.font = `700 ${Math.round(S * 0.015)}px system-ui`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, x + S * 0.008, y + S * 0.013); });
  L.hit.b33 = [S * 0.19, S * 0.915, S * 0.065, S * 0.026]; L.hit.b45 = [S * 0.265, S * 0.915, S * 0.065, S * 0.026];
  const sp = g.createRadialGradient(cx - S * 0.004, cy - S * 0.004, 0, cx, cy, S * 0.013); sp.addColorStop(0, '#fff'); sp.addColorStop(1, '#777');
  g.fillStyle = sp; g.beginPath(); g.arc(cx, cy, S * 0.012, 0, 7); g.fill();
  drawArm(g, S, cx, cy, R, p, d, col);
}
// base del brazo: plato de giro con escala, contrapeso y palanca de elevación
function drawArmBase(g, S, px, py, U) {
  U = U || S; const r = U * 0.095;
  g.save(); g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.arc(px + U * 0.006, py + U * 0.01, r, 0, 7); g.fill();
  const bg = g.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r); bg.addColorStop(0, '#2a2e34'); bg.addColorStop(1, '#0c0d10');
  g.fillStyle = bg; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); g.strokeStyle = '#4a515b'; g.lineWidth = U * 0.003; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = U * 0.0015;
  for (let i = 0; i <= 12; i++) { const a = Math.PI * 0.55 + i * 0.085; g.beginPath(); g.moveTo(px + Math.cos(a) * r * 0.78, py + Math.sin(a) * r * 0.78); g.lineTo(px + Math.cos(a) * r * (i % 4 ? 0.86 : 0.92), py + Math.sin(a) * r * (i % 4 ? 0.86 : 0.92)); g.stroke(); }
  // antideslizamiento
  const ax = px + r * 0.55, ay = py + r * 0.35; g.fillStyle = '#16181c'; g.beginPath(); g.arc(ax, ay, r * 0.26, 0, 7); g.fill(); g.strokeStyle = '#7d848e'; g.lineWidth = U * 0.002; g.stroke();
  g.fillStyle = 'rgba(255,255,255,.7)'; g.font = `${Math.max(6, Math.round(U * 0.009))}px system-ui`; g.textAlign = 'center'; g.fillText('ANTI-SKATING', ax, ay - r * 0.34);
  // palanca de elevación
  g.strokeStyle = '#c9ced5'; g.lineWidth = U * 0.006; g.lineCap = 'round'; g.beginPath(); g.moveTo(px - r * 0.55, py + r * 0.55); g.lineTo(px - r * 0.95, py + r * 0.85); g.stroke();
  g.restore();
}
/* ---- giradiscos profesional DD-1 (como la foto, con ZAHU) ---- */
const PW = 1280, PH = 998;
function plxLayers(d, W, H) {
  const col = d.side ? settings.colorB : settings.colorA;
  const key = ['plx', W, H, col, settings.nameColor, settings.vinyl, settings.platColorA, settings.platColorB, logoGlow()].join('|'); if (d._platKey === key && d._pc) return d._pc;
  const U = Math.min(W / PW, H / PH), ox = (W - PW * U) / 2, oy = (H - PH * U) / 2, X = x => ox + x * U, Y = y => oy + y * U;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cx = X(515), cy = Y(505), Rp = 478 * U, Rm = 410 * U, S = PH * U;
  const base = mk(), g = base.getContext('2d');
  plinthTint(g, X(4), Y(4), PW * U - 8 * U, PH * U - 8 * U, 22 * U);
  g.strokeStyle = 'rgba(255,255,255,.04)'; g.lineWidth = 1; for (let y = Y(10); y < Y(990); y += Math.max(2, 3 * U)) { g.beginPath(); g.moveTo(X(8), y); g.lineTo(X(1272), y); g.stroke(); }
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(cx + 8 * U, cy + 12 * U, Rp * 1.02, 0, 7); g.fill();
  // adaptador de 45
  const ad = g.createRadialGradient(X(80), Y(85), 0, X(92), Y(97), 50 * U); ad.addColorStop(0, '#f4f6f8'); ad.addColorStop(1, '#8c929a');
  g.fillStyle = '#0c0d10'; g.beginPath(); g.arc(X(92), Y(97), 62 * U, 0, 7); g.fill(); g.fillStyle = ad; g.beginPath(); g.arc(X(92), Y(97), 52 * U, 0, 7); g.fill();
  g.fillStyle = '#111'; g.beginPath(); g.arc(X(92), Y(97), 9 * U, 0, 7); g.fill();
  // lámparas del estroboscopio
  const lamps = [[X(128), Y(770), col], [X(722), Y(895), '#f4f7ff']];
  lamps.forEach(([lx, ly]) => { g.fillStyle = '#050506'; g.beginPath(); g.arc(lx, ly, 15 * U, 0, 7); g.fill(); g.strokeStyle = '#3a3e45'; g.lineWidth = 3 * U; g.stroke(); });
  // textos
  g.fillStyle = 'rgba(255,255,255,.85)'; g.textBaseline = 'middle';
  g.font = `800 ${Math.round(24 * U)}px "Helvetica Neue", "Arial Black", system-ui`; g.textAlign = 'left'; g.fillText('ZAHU', X(830), Y(968));
  g.font = `${Math.round(13 * U)}px system-ui`; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText('PROFESSIONAL TURNTABLE   DD-1', X(950), Y(970));
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = `${Math.round(11 * U)}px system-ui`; g.textAlign = 'left';
  ['+7.2', '3.3', '0', '−3.3'].forEach((t, i) => g.fillText('• ' + t, X(108), Y(832 + i * 12)));
  g.textAlign = 'center'; g.fillText('RESET', X(1105), Y(805)); g.fillText('TEMPO', X(1212), Y(935));
  // base del brazo
  drawArmBase(g, S, X(1090), Y(250), PH * U * 1.25);
  const plat = mk(), q = plat.getContext('2d'), lit = mk(), lq = lit.getContext('2d');
  const rg = q.createRadialGradient(cx, cy, Rm, cx, cy, Rp); rg.addColorStop(0, '#26292e'); rg.addColorStop(0.6, '#3b3f45'); rg.addColorStop(1, '#1d1f23');
  q.fillStyle = rg; q.beginPath(); q.arc(cx, cy, Rp, 0, 7); q.fill();
  q.strokeStyle = 'rgba(255,255,255,.35)'; q.lineWidth = 2 * U; q.beginPath(); q.arc(cx, cy, Rp * 0.996, 0, 7); q.stroke(); q.beginPath(); q.arc(cx, cy, Rm * 1.03, 0, 7); q.stroke();
  strobeDots(q, lq, cx, cy, Rp, S, [[0.972, 190], [0.945, 184], [0.918, 178], [0.891, 172]]);
  q.fillStyle = '#141516'; q.beginPath(); q.arc(cx, cy, Rm, 0, 7); q.fill(); q.fillStyle = noisePat(q); q.fill();
  q.strokeStyle = 'rgba(200,205,212,.6)'; q.lineWidth = 3 * U; q.beginPath(); q.arc(cx, cy, Rm * 0.965, 0, 7); q.stroke();
  // ZAHU grande en la alfombrilla, con luz del color elegido
  const glow = logoGlow(); q.save(); if (glow) { q.shadowColor = glow; q.shadowBlur = 26 * U; } q.fillStyle = glow ? shade(glow, 1.15) : '#9aa0a8';
  q.font = `italic 800 ${Math.round(96 * U)}px "Helvetica Neue", "Arial Black", system-ui`; q.textAlign = 'right'; q.textBaseline = 'middle'; try { q.letterSpacing = Math.round(4 * U) + 'px'; } catch { }
  q.fillText('ZAHU', cx - 20 * U, cy - 8 * U); try { q.letterSpacing = '0px'; } catch { } q.restore();
  const rec = mk(); drawRecord(rec.getContext('2d'), d, cx, cy, Rm * 0.99, S);
  const sheen = recordSheen(cx, cy, Rm, Math.max(W, H), isMetal());
  const beams = beamLayer(0, W, H, lamps, cx, cy, Rp * 0.6), mask = beamLayer(0, W, H, lamps.map(([x, y]) => [x, y, '#ffffff']), cx, cy, Rp * 0.6);
  d._pc = { base, plat, lit, rec, sheen, beams, mask, tmp: mk(), cx, cy, R: Rm, Rp, U, X, Y, S, W, H }; d._platKey = key; return d._pc;
}
function drawPLX(d, dt) {
  const cv = d.ui.plat, g = cv.getContext('2d'), W = cv.width, H = cv.height; if (!W || !H) return;
  if (d.playing) d.angle += dt * 2 * Math.PI * (33.333 / 60) * d.el.playbackRate;
  const L = plxLayers(d, W, H), { cx, cy, R, U, X, Y, S } = L, col = d.side ? settings.colorB : settings.colorA, on = !d.powerOff;
  const rot = c => { g.save(); g.translate(cx, cy); g.rotate(d.angle); g.translate(-cx, -cy); g.drawImage(c, 0, 0); g.restore(); };
  g.clearRect(0, 0, W, H); g.drawImage(L.base, 0, 0); rot(L.plat);
  if (settings.lightOn && d.playing && on) litDots(g, L, d, cx, cy, W, H);
  const p = d.duration ? clamp((d.time - d.inPt) / Math.max(0.1, d.end - d.inPt), 0, 1) : 0;
  if (d.track) {
    rot(L.rec); const LR = R * 0.33, lb = labelLayer(d, LR);
    g.save(); g.translate(cx, cy); g.rotate(d.angle); g.drawImage(lb, -lb.width / 2, -lb.height / 2); g.restore(); g.drawImage(L.sheen, 0, 0);
  }
  const sp = g.createRadialGradient(cx - 3 * U, cy - 3 * U, 0, cx, cy, 11 * U); sp.addColorStop(0, '#fff'); sp.addColorStop(1, '#777'); g.fillStyle = sp; g.beginPath(); g.arc(cx, cy, 10 * U, 0, 7); g.fill();
  // encendido (anillo de luz) y START/STOP
  const knob = (x, y, r) => { const kg = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); kg.addColorStop(0, '#3a3e45'); kg.addColorStop(1, '#0b0c0e'); g.fillStyle = kg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  g.save(); if (on) { g.shadowColor = col; g.shadowBlur = 16 * U; } g.strokeStyle = on ? col : '#2a2d33'; g.lineWidth = 5 * U; g.beginPath(); g.arc(X(60), Y(800), 44 * U, 0, 7); g.stroke(); g.restore();
  knob(X(60), Y(800), 38 * U); g.save(); g.translate(X(60), Y(800)); g.rotate(on ? 0.6 : -0.6); g.fillStyle = '#d9dde2'; g.fillRect(-2 * U, -34 * U, 4 * U, 14 * U); g.restore();
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `${Math.round(10 * U)}px system-ui`; g.textAlign = 'center'; g.fillText(on ? 'ON' : 'OFF', X(60), Y(855));
  g.save(); if (on) { g.shadowColor = col; g.shadowBlur = (d.playing ? 22 : 10) * U; } g.strokeStyle = on ? col : '#2a2d33'; g.lineWidth = 7 * U; g.beginPath(); g.arc(X(78), Y(930), 52 * U, 0, 7); g.stroke(); g.restore();
  const sg = g.createRadialGradient(X(68), Y(918), 0, X(78), Y(930), 46 * U); sg.addColorStop(0, '#f2f4f7'); sg.addColorStop(1, '#9aa0a8'); g.fillStyle = sg; g.beginPath(); g.arc(X(78), Y(930), 45 * U, 0, 7); g.fill();
  g.fillStyle = '#2a2d33'; g.font = `600 ${Math.round(13 * U)}px system-ui`; g.fillText('START/', X(78), Y(924)); g.fillText('STOP', X(78), Y(940));
  [['33', 0, X(147)], ['45', 1, X(217)]].forEach(([t, i, x]) => { const sel = !!d.speed45 === !!i; g.fillStyle = sel && on ? rgba(col, 0.9) : '#1b1d21'; g.fillRect(x, Y(958), 60 * U, 22 * U); g.strokeStyle = '#3a3e45'; g.strokeRect(x, Y(958), 60 * U, 22 * U); g.fillStyle = sel ? '#fff' : '#8b939d'; g.font = `700 ${Math.round(13 * U)}px system-ui`; g.textAlign = 'left'; g.fillText(t, x + 8 * U, Y(970)); });
  // TEMPO RANGE con luces ±8 / ±16 / ±50
  [[50, 448], [16, 471], [8, 494]].forEach(([r, y]) => { const sel = d.range === r; g.fillStyle = sel && on ? rgba('#7fd0ff', 0.95) : '#2a2e35'; if (sel && on) { g.save(); g.shadowColor = '#7fd0ff'; g.shadowBlur = 10 * U; } g.fillRect(X(1186), Y(y - 7), 54 * U, 14 * U); if (sel && on) g.restore(); g.fillStyle = sel ? '#04121c' : '#8b939d'; g.font = `${Math.round(10 * U)}px system-ui`; g.textAlign = 'center'; g.fillText('±' + r, X(1213), Y(y)); });
  g.fillStyle = '#0d0e10'; g.beginPath(); g.roundRect(X(1184), Y(518), 58 * U, 34 * U, 4 * U); g.fill(); g.strokeStyle = '#5a616b'; g.lineWidth = 1.5 * U; g.stroke();
  g.fillStyle = '#e8ebef'; g.font = `600 ${Math.round(10 * U)}px system-ui`; g.fillText('TEMPO', X(1213), Y(529)); g.fillText('RANGE', X(1213), Y(541));
  // RESET con luz de tempo 0
  knob(X(1105), Y(765), 24 * U); const zero = Math.abs(d.tempo) < 0.05;
  g.fillStyle = zero && on ? '#ffe15a' : '#3a3418'; if (zero && on) { g.save(); g.shadowColor = '#ffe15a'; g.shadowBlur = 10 * U; } g.fillRect(X(1140), Y(762), 22 * U, 6 * U); if (zero && on) g.restore();
  // deslizador de TEMPO con escala del rango actual
  g.fillStyle = '#060708'; g.beginPath(); g.roundRect(X(1178), Y(585), 70 * U, 360 * U, 6 * U); g.fill(); g.strokeStyle = '#3e444d'; g.lineWidth = 2 * U; g.stroke();
  g.fillStyle = '#000'; g.fillRect(X(1208), Y(605), 10 * U, 320 * U);
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `${Math.round(11 * U)}px system-ui`; g.textAlign = 'right';
  for (let i = -4; i <= 4; i++) { const y = Y(765 + i * 36), v = Math.abs(i) * d.range / 4; g.fillRect(X(1150), y, 10 * U, 1.5 * U); g.fillText(i === 0 ? '' : (i < 0 ? '−' : '+') + (v % 1 ? v.toFixed(1) : v), X(1146), y + 1); }
  const ty = Y(765 + clamp(d.tempo / d.range, -1, 1) * 144);
  const cg = g.createLinearGradient(0, ty - 16 * U, 0, ty + 16 * U); cg.addColorStop(0, '#f4f6f8'); cg.addColorStop(0.45, '#9aa0a8'); cg.addColorStop(0.5, '#3a3e45'); cg.addColorStop(0.55, '#c9ced5'); cg.addColorStop(1, '#6b717a');
  g.fillStyle = cg; g.beginPath(); g.roundRect(X(1183), ty - 16 * U, 60 * U, 32 * U, 4 * U); g.fill(); g.fillStyle = '#111'; g.fillRect(X(1183), ty - 1 * U, 60 * U, 2 * U);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `600 ${Math.round(11 * U)}px var(--mono, monospace)`; g.textAlign = 'center'; g.fillText((d.tempo >= 0 ? '+' : '') + d.tempo.toFixed(1) + '%', X(1213), Y(578));
  drawArm(g, S, cx, cy, R, p, d, col, X(1090), Y(250));
}
// botones de los giradiscos: funcionan como dicen
function platHit(d, e) {
  const cv = d.ui.plat, b = cv.getBoundingClientRect(), sx = cv.width / b.width, x = (e.clientX - b.left) * sx, y = (e.clientY - b.top) * (cv.height / b.height), L = d._pc;
  const inR = (r) => r && x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3], inC = (X0, Y0, R0) => Math.hypot(x - X0, y - Y0) <= R0;
  if (settings.platStyle === 'tp' && L && L.hit) {
    if (inR(L.hit.ss)) return { a: 'ss' }; if (inR(L.hit.b33)) return { a: '33' }; if (inR(L.hit.b45)) return { a: '45' };
    return inC(L.cx, L.cy, L.Rp) ? { a: 'plat' } : { a: 'none' };
  }
  if (settings.platStyle === 'plx' && L && L.X) {
    const { X, Y, U } = L;
    if (inC(X(78), Y(930), 55 * U)) return { a: 'ss' }; if (inC(X(60), Y(800), 46 * U)) return { a: 'power' };
    if (x >= X(147) && x <= X(207) && y >= Y(955) && y <= Y(983)) return { a: '33' }; if (x >= X(217) && x <= X(277) && y >= Y(955) && y <= Y(983)) return { a: '45' };
    if (x >= X(1180) && x <= X(1246) && y >= Y(515) && y <= Y(555)) return { a: 'range' };
    if (inC(X(1105), Y(765), 30 * U)) return { a: 'reset' };
    if (x >= X(1176) && x <= X(1250) && y >= Y(585) && y <= Y(945)) return { a: 'tempo', v: clamp((y - Y(765)) / (144 * U), -1, 1) };
    return inC(L.cx, L.cy, L.Rp) ? { a: 'plat' } : { a: 'none' };
  }
  return { a: 'plat' };
}
function platAction(d, h) {
  switch (h.a) {
    case 'ss': if (d.powerOff) return toast('El plato está apagado: gira POWER.'); if (d.track) d.toggle(); return true;
    case 'power': d.powerOff = !d.powerOff; if (d.powerOff && d.playing) d.pause(); return true;
    case '33': d.speed45 = false; d.applyRate(); return true;
    case '45': d.speed45 = true; d.applyRate(); toast('45 RPM: la canción suena un 35 % más rápida (como en un giradiscos). Pulsa 33 para volver.', 4000); return true;
    case 'range': { const R = [8, 16, 50], n = R[(R.indexOf(d.range) + 1) % R.length]; d.setRange(n); d.setTempo(clamp(d.tempo, -n, n)); return true; }
    case 'reset': d.setTempo(0); return true;
    case 'tempo': d.setTempo(h.v * d.range); return true;
  }
  return false;
}

function drawPlatter(d, dt) {
  if (settings.platStyle === 'plx') return drawPLX(d, dt);
  if (settings.platStyle === 'tp') return drawTP(d, dt);
  if (settings.platStyle !== 'tt') return drawJog(d, dt);
  const cv = d.ui.plat, g = cv.getContext('2d'), S = cv.width; if (!S) return;
  if (d.playing) d.angle += dt * 2 * Math.PI * (33.333 / 60) * d.el.playbackRate;
  const L = platLayers(d, S), { cx, cy, R } = L, col = d.side ? settings.colorB : settings.colorA, lvl = clamp(d._lvl || 0, 0, 1);
  g.clearRect(0, 0, S, S);
  g.drawImage(L.base, 0, 0);
  if (settings.lightOn) { g.globalAlpha = 0.45 + 0.55 * lvl; g.drawImage(L.glow, 0, 0); g.globalAlpha = 1; }
  g.save(); g.translate(cx, cy); g.rotate(d.angle); g.translate(-cx, -cy); g.drawImage(L.strobe, 0, 0); g.restore();
  const p = d.duration ? clamp((d.time - d.inPt) / Math.max(0.1, d.end - d.inPt), 0, 1) : 0;
  g.strokeStyle = rgba(col, 0.9); g.lineWidth = S * 0.008; g.beginPath(); g.arc(cx, cy, R * 1.0, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
  const LR = R * 0.34;
  g.save(); g.translate(cx, cy); g.rotate(d.angle);
  if (d.track && d.track.kind === 'video' && !d.cover && d.el.readyState >= 2) {
    g.beginPath(); g.arc(0, 0, LR, 0, 7); g.clip(); const v = d.el, iw = v.videoWidth, ih = v.videoHeight, sc = (LR * 2) / Math.min(iw, ih); g.drawImage(v, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc);
    g.fillStyle = settings.nameColor; g.textAlign = 'center'; g.font = `300 ${Math.round(LR * 0.24)}px "Helvetica Neue", system-ui`; g.shadowColor = '#000'; g.shadowBlur = 6; g.fillText('ZAHU DJ', 0, -LR * 0.52);
  } else g.drawImage(labelLayer(d, LR), -Math.ceil(LR * 2) / 2, -Math.ceil(LR * 2) / 2);
  g.restore();
  const sp = g.createRadialGradient(cx - S * 0.004, cy - S * 0.004, 0, cx, cy, S * 0.014); sp.addColorStop(0, '#fff'); sp.addColorStop(1, '#777');
  g.fillStyle = sp; g.beginPath(); g.arc(cx, cy, S * 0.013, 0, 7); g.fill();
  drawArm(g, S, cx, cy, R, p, d, col);
}
function drawArm(g, S, cx, cy, R, p, d, col, PX, PY) {
  const px = PX ?? S * 0.885, py = PY ?? S * 0.13, D = Math.hypot(cx - px, cy - py), L = D * 0.97, a0 = Math.atan2(cy - py, cx - px);
  const phiFor = rr => Math.acos(clamp((L * L + D * D - rr * rr) / (2 * L * D), -1, 1));
  const pOut = phiFor(R * 0.94), pIn = phiFor(R * 0.37), rest = pOut + 0.45;
  let phi = !d.track ? rest : (!d.playing && p === 0 ? pOut + 0.06 : pOut + (pIn - pOut) * p);
  d._phi = d._phi == null ? phi : d._phi + (phi - d._phi) * 0.2; phi = d._phi;
  const aa = a0 - phi, ux = Math.cos(aa), uy = Math.sin(aa);
  // normal que mira HACIA el centro del plato (o) y hacia fuera (−o)
  let nx = -uy, ny = ux; if (nx * (cx - px) + ny * (cy - py) < 0) { nx = -nx; ny = -ny; }
  const P = (t, n) => [px + ux * L * t + nx * L * n, py + uy * L * t + ny * L * n];
  // tubo en «S» (como el PLX): recto al salir del pivote, se abre hacia fuera y en el centro dobla hacia el plato
  const p0 = P(0.04, 0), c1 = P(0.30, -0.004), c2 = P(0.40, -0.055), m = P(0.55, -0.05), c3 = P(0.68, -0.045), c4 = P(0.74, 0.035), e = P(0.86, 0.05), k = P(0.90, 0.05);
  const tx = px + ux * L, ty = py + uy * L, lw = S * 0.0135;
  // soporte de descanso
  const rx = px + Math.cos(a0 - rest) * L * 0.62, ry = py + Math.sin(a0 - rest) * L * 0.62;
  g.fillStyle = '#1b1e23'; g.beginPath(); g.arc(rx, ry, S * 0.019, 0, 7); g.fill(); g.strokeStyle = '#4a515b'; g.lineWidth = S * 0.003; g.stroke();
  g.fillStyle = '#0d0f12'; g.beginPath(); g.arc(rx, ry, S * 0.009, 0, 7); g.fill();
  const path = () => { g.beginPath(); g.moveTo(p0[0], p0[1]); g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], m[0], m[1]); g.bezierCurveTo(c3[0], c3[1], c4[0], c4[1], e[0], e[1]); g.lineTo(k[0], k[1]); };
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  // sombra sobre el disco (más difusa y desplazada, como una luz cenital)
  g.save(); g.translate(S * 0.014, S * 0.022); g.filter = `blur(${Math.max(1, S * 0.006)}px)`; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = lw * 1.5; path(); g.stroke(); g.restore();
  // tubo de aluminio: varias pasadas para dar volumen y un brillo fino a lo largo
  g.strokeStyle = '#2a2e34'; g.lineWidth = lw * 1.25; path(); g.stroke();
  g.strokeStyle = '#7f868f'; g.lineWidth = lw * 1.05; path(); g.stroke();
  g.strokeStyle = '#b9bfc7'; g.lineWidth = lw * 0.78; path(); g.stroke();
  g.strokeStyle = '#d9dde2'; g.lineWidth = lw * 0.5; path(); g.stroke();
  g.save(); g.translate(-nx * lw * 0.18, -ny * lw * 0.18); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = lw * 0.16; path(); g.stroke(); g.restore();
  g.save(); g.translate(nx * lw * 0.32, ny * lw * 0.32); g.strokeStyle = 'rgba(30,34,40,.55)'; g.lineWidth = lw * 0.14; path(); g.stroke(); g.restore();
  // abrazadera del elevador (anillo negro a un tercio)
  { const q = P(0.33, -0.012); g.fillStyle = '#121418'; g.beginPath(); g.ellipse(q[0], q[1], lw * 0.9, lw * 0.55, aa, 0, 7); g.fill(); }
  // conector de la cápsula (collar plateado)
  const hd = Math.atan2(k[1] - e[1], k[0] - e[0]);
  g.save(); g.translate(k[0], k[1]); g.rotate(hd);
  const cg = g.createLinearGradient(0, -lw, 0, lw); cg.addColorStop(0, '#6d737b'); cg.addColorStop(0.45, '#f3f5f7'); cg.addColorStop(1, '#4e535a');
  g.fillStyle = cg; g.beginPath(); g.roundRect(-lw * 0.4, -lw * 0.85, lw * 2.1, lw * 1.7, lw * 0.3); g.fill();
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(lw * 0.5, -lw * 0.85, lw * 0.12, lw * 1.7); g.fillRect(lw * 1.05, -lw * 0.85, lw * 0.12, lw * 1.7);
  g.restore();
  // portacápsula plateado con ángulo de compensación hacia el plato (como el de la foto)
  const off = -0.42 * (nx * (-uy) + ny * ux > 0 ? 1 : -1), ha = Math.atan2(ty - k[1], tx - k[0]) + off;
  g.save(); g.translate(tx, ty); g.rotate(ha);
  g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.roundRect(-S * 0.058, -S * 0.014, S * 0.074, S * 0.042, S * 0.006); g.fill();
  const hg = g.createLinearGradient(0, -S * 0.021, 0, S * 0.021); hg.addColorStop(0, '#f6f7f9'); hg.addColorStop(0.4, '#c3c8cf'); hg.addColorStop(1, '#6a7078');
  g.fillStyle = hg; g.beginPath(); g.moveTo(-S * 0.064, -S * 0.018); g.lineTo(S * 0.012, -S * 0.021); g.quadraticCurveTo(S * 0.02, 0, S * 0.012, S * 0.021); g.lineTo(-S * 0.064, S * 0.018); g.closePath(); g.fill();
  g.strokeStyle = '#7b828b'; g.lineWidth = S * 0.0016; g.stroke();
  g.fillStyle = 'rgba(20,22,26,.85)'; [[-0.05, -0.009], [-0.05, 0.009], [-0.03, -0.009], [-0.03, 0.009]].forEach(([x, y]) => { g.beginPath(); g.arc(S * x, S * y, S * 0.0032, 0, 7); g.fill(); });
  if (settings.lightOn) { g.shadowColor = col; g.shadowBlur = S * 0.018; }
  g.fillStyle = col; g.beginPath(); g.roundRect(-S * 0.016, -S * 0.011, S * 0.026, S * 0.022, S * 0.004); g.fill(); g.shadowBlur = 0;
  g.fillStyle = 'rgba(255,255,255,.75)'; g.font = `700 ${Math.max(5, S * 0.0075)}px system-ui`; g.textAlign = 'center'; g.fillText('ZAHU', -S * 0.04, S * 0.004);
  // alza de dedo
  g.strokeStyle = '#e3e6ea'; g.lineWidth = S * 0.005; g.beginPath(); g.moveTo(-S * 0.045, S * 0.019); g.quadraticCurveTo(-S * 0.05, S * 0.048, -S * 0.078, S * 0.052); g.stroke();
  g.restore();
  // contrapeso y pivote
  const bx = px - ux * S * 0.08, by = py - uy * S * 0.08;
  g.strokeStyle = '#9aa0a8'; g.lineWidth = S * 0.01; g.beginPath(); g.moveTo(px, py); g.lineTo(bx, by); g.stroke();
  g.save(); g.translate(bx, by); g.rotate(aa);
  const wg = g.createLinearGradient(0, -S * 0.034, 0, S * 0.034); wg.addColorStop(0, '#5d6269'); wg.addColorStop(0.45, '#f0f2f4'); wg.addColorStop(1, '#41464d');
  g.fillStyle = wg; g.beginPath(); g.roundRect(-S * 0.036, -S * 0.034, S * 0.05, S * 0.068, S * 0.01); g.fill();
  g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 6; i++) g.fillRect(-S * 0.032 + i * S * 0.008, -S * 0.034, S * 0.002, S * 0.068);
  g.fillStyle = '#141619'; g.fillRect(S * 0.014, -S * 0.026, S * 0.006, S * 0.052);
  g.restore();
  g.fillStyle = '#16181c'; g.beginPath(); g.arc(px, py, S * 0.056, 0, 7); g.fill();
  g.strokeStyle = '#3d434c'; g.lineWidth = S * 0.004; g.stroke();
  const pg = g.createRadialGradient(px - S * 0.01, py - S * 0.01, 0, px, py, S * 0.034); pg.addColorStop(0, '#fbfcfd'); pg.addColorStop(0.6, '#a9afb7'); pg.addColorStop(1, '#5f6670');
  g.fillStyle = pg; g.beginPath(); g.arc(px, py, S * 0.03, 0, 7); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = S * 0.0015; for (let r = 0.012; r < 0.03; r += 0.006) { g.beginPath(); g.arc(px, py, S * r, 0, 7); g.stroke(); }
  g.fillStyle = settings.lightOn ? col : '#333'; g.beginPath(); g.arc(px, py, S * 0.007, 0, 7); g.fill();
  g.restore();
}
function trunc(g, s, w) { if (g.measureText(s).width <= w) return s; while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
function drawWave(d) {
  const cv = d.ui.wave, g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  if (!d.track) return;
  if (d.waveImg) { g.imageSmoothingEnabled = true; g.drawImage(d.waveImg, 0, 0, W, H); }
  else { g.fillStyle = '#1b2028'; g.fillRect(0, H / 2 - 1, W, 2); }
  const D = d.duration || 1, x = t => t / D * W, xi = x(d.inPt), xo = x(d.end), xp = x(d.time);
  g.fillStyle = 'rgba(5,7,10,.72)'; g.fillRect(0, 0, xi, H); g.fillRect(xo, 0, W - xo, H);
  g.fillStyle = 'rgba(5,7,10,.38)'; g.fillRect(xi, 0, Math.max(0, xp - xi), H);
  if (d.loop) { g.fillStyle = 'rgba(53,208,127,.28)'; g.fillRect(x(d.loop.start), 0, Math.max(2, x(d.loop.end) - x(d.loop.start)), H); }
  const flag = (xx, c, txt, right) => { g.fillStyle = c; g.fillRect(xx - 1, 0, 2, H); g.font = `700 ${Math.round(H * 0.2)}px system-ui`; const tw = g.measureText(txt).width + 6; const fx = right ? xx - tw : xx; g.fillRect(fx, 0, tw, H * 0.26); g.fillStyle = '#000'; g.fillText(txt, fx + 3, H * 0.2); };
  flag(xi, '#35d07f', 'IN', false); flag(xo, '#ff3b4f', 'OUT', true);
  g.fillStyle = d.side ? settings.colorB : settings.colorA;
  d.hot.forEach((h, i) => { if (h == null) return; const xx = x(h); g.fillRect(xx - 1, H * 0.3, 2, H * 0.7); g.font = `700 ${Math.round(H * 0.22)}px system-ui`; g.fillText(String(i + 1), xx + 3, H * 0.95); });
  g.save(); g.shadowColor = '#fff'; g.shadowBlur = 6; g.fillStyle = '#fff'; g.fillRect(xp - 1, 0, 2, H); g.restore();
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
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: settings.inId ? { exact: settings.inId } : undefined, echoCancellation: !!settings.micNs, noiseSuppression: !!settings.micNs, autoGainControl: false } });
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
let freqData = null, outWin = null, OUT = null, MAIN = null, bassLevel = 0;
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
  if (msgVisible(true)) drawMessage(g, W, H);
}
// ajuste automático: llena la pantalla si el formato se parece; si no, muestra el vídeo entero
const fitOf = (vw, vh, W, H) => settings.vfit === 'fill' ? 'contain' : settings.vfit !== 'auto' ? settings.vfit : (Math.abs(Math.log((vw / vh) / (W / H))) < 0.22 ? 'cover' : 'contain');
function drawVideo(g, v, W, H) {
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9, s = fitOf(vw, vh, W, H) === 'cover' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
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
  // ondas de sonido reales del master (osciloscopio en 3 capas con brillo)
  if (anF) {
    const td = drawViz._td || (drawViz._td = new Float32Array(anF.fftSize)); anF.getFloatTimeDomainData(td);
    let z = 0; for (let i = 1; i < td.length / 2; i++) if (td[i - 1] < 0 && td[i] >= 0) { z = i; break; }
    const n = Math.floor(td.length / 2), cy = H * 0.62, amp = H * 0.3;
    [[settings.colorA, 1, 0], [settings.colorB, 0.75, 6], ['#ffffff', 0.5, 12]].forEach(([c, a, off]) => {
      g.save(); g.globalAlpha = ga * a; g.strokeStyle = c; g.lineWidth = Math.max(1.5, H / 260); g.shadowColor = c; g.shadowBlur = H / 40; g.beginPath();
      for (let i = 0; i < n; i++) { const v = td[(z + i + off) % td.length], x = i / (n - 1) * W, y = cy - v * amp * (1 + bassLevel * 0.6); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke(); g.restore();
    });
  }
  const ld = leadDeck();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `200 ${Math.round(H * 0.1)}px "Helvetica Neue", "Segoe UI", system-ui`;
  g.fillStyle = 'rgba(255,255,255,.92)'; g.fillText('Z A H U', W / 2, H * (settings.lyricsOn && ld && ld.lyrics ? 0.15 : 0.32));
  if (ld && ld.track && !(settings.lyricsOn && ld.lyrics)) {
    g.fillStyle = '#fff'; g.font = `700 ${Math.round(H * 0.055)}px system-ui`; g.fillText(trunc(g, ld.track.title, W * 0.9), W / 2, H * 0.5);
    g.fillStyle = 'rgba(255,255,255,.65)'; g.font = `${Math.round(H * 0.04)}px system-ui`; g.fillText(trunc(g, ld.track.artist || '', W * 0.9), W / 2, H * 0.58);
  }
  g.globalAlpha = ga;
}
/* ---- karaoke: estilo personalizable ---- */
const KARA_DEF = { font: 'system-ui', weight: 800, italic: false, size: 100, upper: false, spacing: 0,
  sung: '#ffc62e', unsung: '#ffffff', outline: '#000000', outW: 9, glow: true, box: 55, boxColor: '#000000',
  pos: 'auto', y: 52, lines: 3, align: 'center', effect: 'sweep', grow: false, countdown: true, lat: 0,
  depth: 0, dAngle: 45, dColor: '', material: 'flat', matAll: false, bevel: false, bgOn: false, bgWhen: 'audio', bgDim: 25 };
const KARA_PRESETS = {
  'Clásico amarillo': {},
  'TV karaoke': { sung: '#3aa0ff', unsung: '#ffffff', outline: '#0a1a40', outW: 12, glow: false, box: 0, font: 'Arial Black', weight: 900 },
  'Neón': { sung: '#ff3df2', unsung: '#7ff6ff', outline: '#14001f', outW: 6, glow: true, box: 30, boxColor: '#12001a', font: 'Trebuchet MS', effect: 'sweep', grow: true },
  'Fiesta grande': { size: 140, upper: true, font: 'Impact', weight: 400, sung: '#35d07f', unsung: '#ffffff', outW: 12, box: 0, lines: 2, grow: true },
  'Minimal': { font: 'Helvetica Neue', weight: 500, sung: '#ffffff', unsung: '#8a9099', outW: 0, glow: false, box: 0, lines: 2, effect: 'word' },
  'Oro 3D': { font: 'Arial Black', weight: 900, material: 'gold', depth: 10, bevel: true, outW: 4, outline: '#2a1d05', box: 0, glow: false, upper: true, sung: '#ffd76a' },
  'Cromo 3D': { font: 'Impact', weight: 400, material: 'chrome', depth: 12, dAngle: 60, bevel: true, outW: 3, outline: '#111', box: 0, glow: false, upper: true, size: 120 },
  'Neón 3D': { font: 'Trebuchet MS', material: 'neon', sung: '#00f0ff', unsung: '#ffffff', depth: 6, dColor: '#002a33', outW: 0, box: 20, boxColor: '#000814', grow: true },
  'Fuego': { font: 'Impact', weight: 400, material: 'fire', depth: 8, dColor: '#3a0a00', outW: 5, outline: '#2a0700', box: 0, upper: true },
  'Elegante': { font: 'Georgia', weight: 700, italic: true, sung: '#f3d28b', unsung: '#e8e8e8', outline: '#1a1206', outW: 6, glow: true, box: 40, boxColor: '#120c04' }
};
const MAT_BASE = { gold: '#d4a537', silver: '#c9ced5', chrome: '#9aa4ae', neon: '#ff3df2', fire: '#ff7a00', ice: '#6fd6ff', wood: '#a0662f', rainbow: '#ff5a5a', glass: '#cfe8ff' };
const MAT_NAMES = { flat: 'Color liso', gold: 'Oro', silver: 'Plata', chrome: 'Cromo', neon: 'Neón', fire: 'Fuego', ice: 'Hielo', wood: 'Madera', rainbow: 'Arcoíris', glass: 'Cristal' };
function karaMaterial(g, m, x, y, w, size, sung) {
  const lg = (stops, horiz) => { const gr = horiz ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y - size * 0.5, 0, y + size * 0.5); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
  switch (m) {
    case 'gold': return lg([[0, '#fff6c8'], [0.3, '#f5d36b'], [0.52, '#a8770c'], [0.7, '#f0c75e'], [1, '#7a5a12']]);
    case 'silver': return lg([[0, '#ffffff'], [0.35, '#d9dde2'], [0.55, '#868d96'], [0.75, '#e9edf1'], [1, '#5c636b']]);
    case 'chrome': return lg([[0, '#ffffff'], [0.45, '#c4ccd6'], [0.5, '#30353b'], [0.62, '#5e6670'], [0.8, '#b5bec8'], [1, '#ffffff']]);
    case 'neon': return sung;
    case 'fire': return lg([[0, '#fff6a8'], [0.35, '#ffc400'], [0.7, '#ff5a00'], [1, '#b81600']]);
    case 'ice': return lg([[0, '#ffffff'], [0.4, '#c8f6ff'], [0.75, '#5fd0ff'], [1, '#1a6fd0']]);
    case 'wood': { const gr = g.createLinearGradient(x, y - size * 0.5, x + w * 0.3, y + size * 0.5); [[0, '#e2b07a'], [0.2, '#a8692f'], [0.35, '#d49a5c'], [0.55, '#8a5422'], [0.75, '#c98b4e'], [1, '#6e3f17']].forEach(([o, c]) => gr.addColorStop(o, c)); return gr; }
    case 'rainbow': return lg([[0, '#ff4d4d'], [0.2, '#ffb84d'], [0.4, '#f7ff4d'], [0.6, '#4dff88'], [0.8, '#4dc3ff'], [1, '#b44dff']], true);
    case 'glass': return lg([[0, 'rgba(255,255,255,.95)'], [0.48, 'rgba(210,235,255,.55)'], [0.52, 'rgba(160,200,240,.35)'], [1, 'rgba(255,255,255,.75)']]);
  }
  return sung;
}
let karaBg = null;
async function loadKaraBg() { try { const b = await idb.get('karabg'); if (!b) { karaBg = null; return; } karaBg = await createImageBitmap(new Blob([b])); } catch { karaBg = null; } }
const kara = () => { settings.kara = Object.assign({}, KARA_DEF, settings.kara || {}); return settings.kara; };
let karaFontOK = false;
async function loadKaraFont() {
  try { const buf = await idb.get('karafont'); if (!buf) return; const f = new FontFace('ZahuKara', buf); await f.load(); document.fonts.add(f); karaFontOK = true; } catch { karaFontOK = false; }
}
const karaFamily = K => K.font === '__custom' ? (karaFontOK ? '"ZahuKara", system-ui' : 'system-ui') : `"${K.font}", system-ui, sans-serif`;
// Retraso entre lo que reproduce el plato y lo que llega a los altavoces
function audioLatency(d) {
  let l = (ctx && (ctx.outputLatency || 0) + (ctx.baseLatency || 0)) || 0;
  if (d && d.sep && d.net && d.net.gain.value > 0.5) l += 2048 / ctx.sampleRate;
  return l;
}
function lyricTime(d) { const ly = d.lyrics; return d.time - audioLatency(d) - (kara().lat || 0) / 1000 + ((ly && ly.offset) || 0); }

function drawLyrics(g, W, H, src) {
  const d = src ? null : leadDeck(); const ly = src ? src.lyrics : d && d.lyrics; if (!ly || !ly.lines || !ly.lines.length) return;
  const K = kara(), L = ly.lines, t = src ? src.t : lyricTime(d); let i = -1;
  for (let k = 0; k < L.length; k++) { if (L[k].t <= t) i = k; else break; }
  const isVid = src ? !!src.video : settings.mode === 'video' && d.track.kind === 'video';
  const fs = Math.round((src && src.fs ? src.fs : H * 0.068) * K.size / 100);
  const yf = src && src.y ? src.y : K.pos === 'auto' ? (isVid ? 0.78 : 0.52) : K.pos === 'top' ? 0.2 : K.pos === 'center' ? 0.5 : K.pos === 'bottom' ? 0.8 : K.y / 100;
  const cy = H * yf, nL = K.lines, ga = g.globalAlpha; g.globalAlpha = 1;
  if (K.bgOn && karaBg && (K.bgWhen === 'always' || !isVid)) { const iw = karaBg.width, ih = karaBg.height, sc = Math.max(W / iw, H / ih); g.drawImage(karaBg, (W - iw * sc) / 2, (H - ih * sc) / 2, iw * sc, ih * sc); if (K.bgDim) { g.fillStyle = `rgba(0,0,0,${K.bgDim / 100})`; g.fillRect(0, 0, W, H); } }
  const rows = nL === 1 ? 1.4 : nL === 2 ? 2.7 : 3.9;
  if (K.box > 0) { g.fillStyle = rgba(K.boxColor, K.box / 100); g.fillRect(0, cy - fs * rows / 2 - (nL === 2 ? fs * 0.6 : 0), W, fs * rows); }
  g.textBaseline = 'middle';
  const fam = karaFamily(K), fnt = s => `${K.italic ? 'italic ' : ''}${K.weight} ${Math.round(s)}px ${fam}`;
  const T = s => K.upper ? s.toLocaleUpperCase('es-ES') : s;
  try { g.letterSpacing = (K.spacing || 0) + 'px'; } catch { }
  const drawLine = (line, y, size, mode) => {
    if (!line || !line.words || !line.words.length) return;
    g.font = fnt(size); let sp = g.measureText(' ').width * (K.grow ? 1.7 : 1);
    const ws = line.words; let total = ws.reduce((s, w) => s + g.measureText(T(w.w)).width + sp, -sp);
    if (total > W * 0.94) { size = Math.floor(size * W * 0.94 / total); g.font = fnt(size); sp = g.measureText(' ').width * (K.grow ? 1.7 : 1); total = ws.reduce((s, w) => s + g.measureText(T(w.w)).width + sp, -sp); }
    let x = K.align === 'left' ? W * 0.04 : (W - total) / 2;
    const alpha = mode === 'cur' ? 1 : mode === 'prev' ? 0.35 : 0.6;
    for (const w of ws) {
      const tx = T(w.w), ww = g.measureText(tx).width;
      const pr = mode === 'cur' ? (K.effect === 'word' ? (t >= w.t ? 1 : 0) : clamp((t - w.t) / Math.max(0.05, w.e - w.t), 0, 1)) : mode === 'prev' ? 1 : 0;
      const active = mode === 'cur' && t >= w.t && t < w.e;
      g.save();
      if (K.grow && active) { const s = 1 + 0.08 * Math.sin(Math.min(1, (t - w.t) / 0.18) * Math.PI / 2); g.translate(x + ww / 2, y); g.scale(s, s); g.translate(-(x + ww / 2), -y); }
      g.globalAlpha = alpha;
      // letras en 3D: extrusión en la dirección elegida
      if (K.depth > 0) {
        const a = (K.dAngle ?? 45) * Math.PI / 180, st = Math.max(0.6, size * 0.01), n = Math.round(K.depth), ec = K.dColor || shade(K.material !== 'flat' ? MAT_BASE[K.material] || K.sung : K.sung, 0.32);
        for (let k = n; k >= 1; k--) { g.fillStyle = shade(ec, 0.75 + 0.5 * (1 - k / n)); g.fillText(tx, x + Math.cos(a) * st * k, y + Math.sin(a) * st * k); }
      }
      if (K.outW > 0) { g.lineWidth = Math.max(1, size * K.outW / 100); g.lineJoin = 'round'; g.strokeStyle = K.outline; g.strokeText(tx, x, y); }
      const mat = K.material && K.material !== 'flat' ? karaMaterial(g, K.material, x, y, ww, size, K.sung) : null;
      if (mode === 'prev') g.fillStyle = mat || K.sung; else if (K.matAll && mat) { g.save(); g.globalAlpha = alpha * 0.5; g.fillStyle = mat; g.fillText(tx, x, y); g.restore(); g.fillStyle = 'rgba(0,0,0,0)'; } else g.fillStyle = K.unsung;
      g.fillText(tx, x, y);
      if (pr > 0 && mode === 'cur') {
        g.save(); g.beginPath(); g.rect(x - 2, y - size, (ww + 4) * pr, size * 2); g.clip();
        if (K.glow || K.material === 'neon') { g.shadowColor = K.material === 'neon' ? K.sung : K.sung; g.shadowBlur = size * (K.material === 'neon' ? 0.6 : 0.35); }
        g.fillStyle = mat || K.sung; g.fillText(tx, x, y);
        if (K.material === 'neon') { g.shadowBlur = size * 0.2; g.fillStyle = 'rgba(255,255,255,.85)'; g.lineWidth = Math.max(1, size * 0.025); g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(tx, x, y); }
        g.restore();
      }
      if (K.bevel) { g.save(); g.globalAlpha = alpha * 0.55; g.lineWidth = Math.max(1, size * 0.022); g.strokeStyle = '#ffffff'; g.beginPath(); g.rect(x - 4, y - size, ww + 8, size * 0.55); g.clip(); g.strokeText(tx, x - size * 0.012, y - size * 0.012); g.restore(); }
      g.restore();
      x += ww + sp;
    }
  };
  const next = i < 0 ? L[0] : L[i + 1];
  if (K.countdown && next && (i < 0 || t > L[i].e) && next.t - t < 4 && next.t - t > 0.15 && (i < 0 || next.t - L[i].e > 3)) {
    const n = Math.ceil(next.t - t); g.fillStyle = K.sung; const r = fs * 0.14;
    for (let k = 0; k < Math.min(3, n); k++) { g.beginPath(); g.arc(W / 2 + (k - 1) * r * 3.2, cy - fs * (nL === 1 ? 0.95 : 1.9), r, 0, 7); g.fill(); }
  }
  if (i < 0) { drawLine(L[0], cy, fs * 0.85, 'next'); g.globalAlpha = ga; return; }
  const curMode = t > L[i].e + 0.6 ? 'prev' : 'cur';
  if (nL === 1) drawLine(curMode === 'cur' ? L[i] : L[i + 1], cy, fs, curMode === 'cur' ? 'cur' : 'next');
  else if (nL === 2) { drawLine(L[i], cy - fs * 0.6, fs, curMode); drawLine(L[i + 1], cy + fs * 0.7, fs * 0.75, 'next'); }
  else { drawLine(L[i - 1], cy - fs * 1.25, fs * 0.6, 'prev'); drawLine(L[i], cy, fs, curMode); drawLine(L[i + 1], cy + fs * 1.25, fs * 0.7, 'next'); }
  try { g.letterSpacing = '0px'; } catch { }
  g.globalAlpha = ga;
}
/* ---- pantalla de la controladora (modo Música) ---- */
function drawEng(g, W, H) {
  g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
  const dp = devicePixelRatio || 1, roomy = H / dp > 250, hh = roomy ? H * 0.37 : H / 2 - 2, fs = Math.round(clamp(hh * 0.12, 10 * dp, 18 * dp));
  decks.forEach((d, i) => {
    const y = i === 0 ? 0 : H - hh, col = d.side ? settings.colorB : settings.colorA, bh = Math.round(hh * 0.36), wy = y + bh, wh = hh - bh;
    g.fillStyle = '#0f1318'; g.fillRect(0, y, W, bh); g.fillStyle = col; g.fillRect(0, y, 4, hh);
    const cs = bh - 6;
    if (d.cover) g.drawImage(d.cover, 8, y + 3, cs, cs); else { g.fillStyle = shade(col, 0.4); g.fillRect(8, y + 3, cs, cs); g.fillStyle = '#fff'; g.font = `800 ${Math.round(cs * 0.6)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(d.id, 8 + cs / 2, y + 3 + cs / 2); }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tx = 16 + cs, rw = W * 0.3;
    g.fillStyle = '#fff'; g.font = `700 ${fs}px system-ui`; g.fillText(trunc(g, d.track ? d.track.title : 'Plato ' + d.id + ' vacío', W - tx - rw), tx, y + bh * 0.45);
    g.fillStyle = '#8b95a3'; g.font = `${Math.round(fs * 0.85)}px system-ui`; g.fillText(trunc(g, d.track ? (d.track.artist || '') : '', W - tx - rw), tx, y + bh * 0.85);
    g.textAlign = 'right'; g.font = `700 ${fs}px "SF Mono", Consolas, monospace`; g.fillStyle = '#bff3ff';
    g.fillText(d.bpm ? d.bpm.toFixed(1) + ' BPM' : '', W - 10, y + bh * 0.45);
    g.fillStyle = d.playing && d.end - d.time < 30 ? '#ff3b4f' : '#ffd23a'; g.font = `600 ${Math.round(fs * 0.9)}px "SF Mono", Consolas, monospace`;
    g.fillText(d.track ? '-' + fmtT(Math.max(0, d.end - d.time) / (d.el.playbackRate || 1)) : '', W - 10, y + bh * 0.88);
    const k = d.analysis && d.analysis.key; if (k) { g.fillStyle = '#ffb21e'; g.font = `${Math.round(fs * 0.8)}px system-ui`; g.fillText(keyName(k.pc + d.key, k.minor), W - 10 - rw * 0.55, y + bh * 0.88); }
    g.textAlign = 'left';
    // onda ampliada que se desplaza
    if (d.waveImg && d.duration) {
      const img = d.waveImg, D = d.duration, span = 12, t0 = d.time - span / 2, a = Math.max(0, t0), b = Math.min(D, t0 + span);
      if (b > a) g.drawImage(img, a / D * img.width, 0, (b - a) / D * img.width, img.height, (a - t0) / span * W, wy + 2, (b - a) / span * W, wh - 4);
      const xs = t => (t - t0) / span * W;
      g.fillStyle = 'rgba(5,7,10,.65)'; if (d.inPt > t0) g.fillRect(0, wy, xs(d.inPt), wh); if (d.end < t0 + span) g.fillRect(xs(d.end), wy, W - xs(d.end), wh);
      if (d.analysis && d.analysis.bpm) { const bl = 60 / d.analysis.bpm; g.fillStyle = 'rgba(255,255,255,.12)'; for (let t = d.inPt + Math.ceil((t0 - d.inPt) / bl) * bl; t < t0 + span; t += bl) g.fillRect(xs(t), wy + wh - 6, 1, 6); }
      if (d.loop) { g.fillStyle = 'rgba(53,208,127,.25)'; g.fillRect(xs(d.loop.start), wy, xs(d.loop.end) - xs(d.loop.start), wh); }
    } else { g.fillStyle = '#1b2028'; g.fillRect(0, wy + wh / 2, W, 1); }
    g.save(); g.shadowColor = col; g.shadowBlur = 8; g.fillStyle = '#fff'; g.fillRect(W / 2 - 1, wy, 2, wh); g.restore();
  });
  // centro: reloj, estado y lo siguiente de la lista
  const my = hh + 4, mh = H - 2 * hh - 8; if (!roomy || mh < 30 * dp) return;
  const L = pl().items, ld = leadPlaying(), start = ld && ld.plUid ? plIndexOfUid(ld.plUid) : AM.idx;
  const lh = clamp(mh / 5, 12 * dp, fs * 1.6), maxRows = Math.max(1, Math.floor((mh - lh * 1.3) / lh));
  const ups = []; for (let i = Math.max(0, start + 1); i < L.length && ups.length < Math.min(4, maxRows); i++) ups.push([i, L[i]]); g.font = `600 ${Math.round(lh * 0.62)}px system-ui`;
  g.fillStyle = '#ffb21e'; g.fillText(AM.on ? '▶ AUTOMIX · A continuación' : '▶ A continuación', 10, my + lh * 0.8);
  g.textAlign = 'right'; g.fillStyle = '#9fe8ff'; g.fillText(new Date().toLocaleTimeString('es-ES'), W - 10, my + lh * 0.8); g.textAlign = 'left';
  ups.forEach(([i, it], k) => {
    const t = trackFromRef(it.ref), y2 = my + lh * (k + 1.8), m = t ? meta[t.id] || {} : {};
    g.fillStyle = k === 0 ? '#fff' : '#aeb6c2'; g.font = `${k === 0 ? 700 : 400} ${Math.round(lh * 0.58)}px system-ui`;
    g.fillText(trunc(g, `${i + 1}. ${t ? label(t) : it.ref.name}`, W * 0.7), 10, y2);
    g.textAlign = 'right'; g.font = `${Math.round(lh * 0.55)}px "SF Mono", Consolas, monospace`; g.fillStyle = '#8b95a3';
    g.fillText(`${m.bpm ? m.bpm.toFixed(0) + ' BPM  ' : ''}${t && dur(t) ? fmtDur(effDur(t)) : ''}`, W - 10, y2); g.textAlign = 'left';
  });
  if (!ups.length) { g.fillStyle = '#6b7480'; g.font = `${Math.round(lh * 0.55)}px system-ui`; g.fillText('La lista no tiene más canciones.', 10, my + lh * 1.8); }
}

/* ---- capas de vídeo nativas (fluidas) + lienzos de visualizador y textos ---- */
function layerState() {
  const v = d => settings.mode === 'video' && d.track && d.track.kind === 'video', [A, B] = decks, la = v(A), lb = v(B), x = XF.v;
  if (la && lb) return { a: 1, b: x, bg: false };
  if (la) return { a: 1 - x, b: 0, bg: x > 0.001 };
  if (lb) return { a: 0, b: x, bg: x < 0.999 };
  return { a: 0, b: 0, bg: true };
}
// karaoke: con la voz quitada y la letra activa, la pantalla muestra solo la letra
const karaOnly = () => { const ld = leadDeck(); return !!(ld && ld.track && ld.stemVals.voz === 0 && settings.lyricsOn && ld.lyrics); };
function setOp(T, i, v) { v = Math.round(v * 100) / 100; if (T.op[i] !== v) { T.op[i] = v; T.v[i].style.opacity = v; } }
function paintLayers(T, W, H, isOut) {
  if (T === MAIN && ghost) { const tr = AM.trans, on = settings.mode === 'video' && ghost.track && ghost.track.kind === 'video'; const gp = on ? (tr && tr.single ? clamp((ctx.currentTime - tr.t0) / tr.dur, 0, 1) : AM.handing ? 1 : 0) : 0; if (ghost._op !== gp) { ghost._op = gp; ghost.el.style.opacity = gp; } }
  const L = layerState(), kar = karaOnly(); if (kar) { L.a = 0; L.b = 0; L.bg = false; } else if (T === MAIN && settings.mode === 'music') L.bg = settings.musicScreen === 'info' ? false : true; setOp(T, 0, L.a); setOp(T, 1, L.b); if (T.logo && (frame % 10 === 0 || T.logo._src !== msgLogoURL)) placeLogo(T.logo, isOut);
  if (frame % 15 === 0 || T.fit !== settings.vfit) { T.fit = settings.vfit; T.v.forEach(v => { const f = fitOf(v.videoWidth || 16, v.videoHeight || 9, W, H); if (v.style.objectFit !== f) v.style.objectFit = f; }); }
  if (!L.bg && fillBlur(T, L)) { }
  else if (L.bg) {
    const bw = Math.min(W, 1280), bh = Math.max(1, Math.round(H * bw / W));
    if (T.bg.width !== bw || T.bg.height !== bh) { T.bg.width = bw; T.bg.height = bh; }
    drawViz(T.bg.getContext('2d'), bw, bh); T.bgClear = false;
  } else if (!T.bgClear) { T.bg.getContext('2d').clearRect(0, 0, T.bg.width, T.bg.height); T.bgClear = true; }
  const ld = leadDeck(), lyr = settings.lyricsOn && ld && ld.lyrics, msg = msgVisible(isOut);
  if (lyr || msg) {
    if (T.fg.width !== W || T.fg.height !== H) { T.fg.width = W; T.fg.height = H; }
    const g = T.fg.getContext('2d'); g.clearRect(0, 0, W, H);
    if (lyr) drawLyrics(g, W, H);
    if (msg) drawMessage(g, W, H);
    T.fgClear = false;
  } else if (!T.fgClear) { T.fg.getContext('2d').clearRect(0, 0, T.fg.width, T.fg.height); T.fgClear = true; }
}
// ---- texto en pantalla
const msgVisible = isOut => settings.msg.show && settings.msg.text.trim() && (settings.msg.target === 'both' || (settings.msg.target === 'out') === !!isOut);
function drawMessage(g, W, H) {
  const m = settings.msg, fs = Math.round(H * m.size / 100), y = m.pos === 'top' ? fs * 1.1 : m.pos === 'middle' ? H / 2 : H - fs * 1.1;
  g.save(); g.font = `${m.italic ? 'italic ' : ''}${m.weight || 700} ${fs}px "${m.font || 'Helvetica Neue'}", system-ui`; g.textBaseline = 'middle';
  const text = m.text.replace(/\s*\n\s*/g, '   ·   '), tw = g.measureText(text).width;
  if (m.box) { g.globalAlpha = (m.boxOp ?? 60) / 100; g.fillStyle = m.boxCol || '#000'; g.fillRect(0, y - fs * 0.8, W, fs * 1.6); g.globalAlpha = 1; }
  g.fillStyle = m.color; g.lineWidth = Math.max(2, fs * 0.08); g.strokeStyle = m.outline || 'rgba(0,0,0,.75)'; g.lineJoin = 'round';
  if (m.scroll && tw > 0) {
    const gap = W * 0.25, span = tw + gap, off = (performance.now() / 1000 * W * 0.12) % span; g.textAlign = 'left';
    for (let x = W - off; x > -tw - gap; x -= span) { g.strokeText(text, x, y); g.fillText(text, x, y); }
    for (let x = W - off + span; x < W; x += span) { g.strokeText(text, x, y); g.fillText(text, x, y); }
  } else { const al = m.align || 'center', x = al === 'left' ? W * 0.03 : al === 'right' ? W * 0.97 : W / 2; g.textAlign = al; const t2 = trunc(g, text, W * 0.94); g.strokeText(t2, x, y); g.fillText(t2, x, y); }
  g.restore();
}
let msgLogoURL = null;
function placeLogo(img, isOut) {
  const m = settings.msg, on = !!(msgLogoURL && m.showLogo && (m.target === 'both' || (m.target === 'out') === !!isOut));
  if (!img) return;
  if (img._src !== msgLogoURL) { img._src = msgLogoURL; img.src = msgLogoURL || ''; }
  img.style.display = on ? 'block' : 'none'; if (!on) return;
  const pos = m.logoPos || 'tr', sz = (m.logoSize || 18) + '%';
  Object.assign(img.style, { position: 'absolute', zIndex: 3, height: sz, width: 'auto', maxWidth: '45%', objectFit: 'contain', top: '', bottom: '', left: '', right: '', transform: '', filter: 'drop-shadow(0 2px 6px rgba(0,0,0,.6))' });
  if (pos[0] === 't') img.style.top = '3%'; else if (pos[0] === 'b') img.style.bottom = '3%'; else { img.style.top = '50%'; img.style.transform = 'translateY(-50%)'; }
  if (pos[1] === 'l') img.style.left = '3%'; else if (pos[1] === 'r') img.style.right = '3%'; else { img.style.left = '50%'; img.style.transform = (img.style.transform || '') + ' translateX(-50%)'; }
}
function refreshOut(d) {
  if (!OUT || !OUT.win || OUT.win.closed) return;
  const v = OUT.v[d.side];
  OUT.t0 = performance.now();
  try { v.srcObject = d.track && d.track.kind === 'video' && d.el.captureStream ? d.el.captureStream() : null; if (v.srcObject) v.play().catch(() => { }); }
  catch { v.srcObject = null; OUT.canvasMode = true; }
}
function detachVideo() {
  if (outWin && !outWin.closed) { outWin.focus(); return; }
  outWin = window.open('', 'zahu_salida', 'width=1024,height=576');
  if (!outWin) return toast('No se pudo abrir la ventana de vídeo.');
  const doc = outWin.document;
  doc.open(); doc.write(`<!doctype html><html><head><title>ZAHU DJ — Salida de vídeo</title><style>html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}canvas,video{position:absolute;inset:0;width:100%;height:100%;display:block}video{opacity:0;object-fit:cover}#h{position:fixed;top:10px;left:50%;transform:translateX(-50%);color:#fff;font:14px system-ui;background:rgba(0,0,0,.6);padding:6px 12px;border-radius:6px;transition:opacity 1s;z-index:5}</style></head><body><canvas id="bg"></canvas><video id="va" muted playsinline autoplay></video><video id="vb" muted playsinline autoplay></video><canvas id="fg"></canvas><img id="lg" alt=""><div id="h">Arrastra esta ventana a la otra pantalla · doble clic = pantalla completa</div></body></html>`); doc.close();
  OUT = { t0: performance.now(), canvasMode: false, win: outWin, bg: doc.getElementById('bg'), fg: doc.getElementById('fg'), logo: doc.getElementById('lg'), v: [doc.getElementById('va'), doc.getElementById('vb')], op: [-1, -1] };
  decks.forEach(refreshOut);
  doc.addEventListener('dblclick', () => doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen().catch(() => { }));
  setTimeout(() => { const h = doc.getElementById('h'); if (h) h.style.opacity = 0; }, 5000);
  const loop = () => {
    if (!outWin || outWin.closed) return dockVideo();
    const dpr = Math.min(2, outWin.devicePixelRatio || 1), W = Math.round(outWin.innerWidth * dpr), H = Math.round(outWin.innerHeight * dpr);
    if (!OUT.canvasMode && performance.now() - OUT.t0 > 2500 && decks.some(d => settings.mode === 'video' && d.track && d.track.kind === 'video' && d.playing && !(OUT.v[d.side].readyState >= 2 && OUT.v[d.side].videoWidth))) OUT.canvasMode = true;
    if (OUT.canvasMode) {
      OUT.v.forEach(v => v.style.opacity = 0); const cw = Math.min(W, 1920), ch = Math.round(H * cw / W);
      if (OUT.bg.width !== cw || OUT.bg.height !== ch) { OUT.bg.width = cw; OUT.bg.height = ch; }
      renderScreen(OUT.bg.getContext('2d'), cw, ch); if (OUT.logo) placeLogo(OUT.logo, true);
    } else paintLayers(OUT, W, H, true);
    outWin.requestAnimationFrame(loop);
  };
  outWin.requestAnimationFrame(loop);
  outWin.addEventListener('beforeunload', () => setTimeout(dockVideo, 0));
  $('#center').classList.add('detached'); $('#btnDetach').classList.add('on');
}
function dockVideo() {
  if (outWin && !outWin.closed) outWin.close();
  outWin = null; OUT = null; $('#center').classList.remove('detached'); $('#btnDetach').classList.remove('on');
}

/* =====================================================================
   BIBLIOTECA
   ===================================================================== */
const Lib = {
  folders: store.get('folders', []), trees: {}, nodes: new Map(), sel: store.get('libSel', { type: 'all' }),
  sort: store.get('libSort', { key: 'date', dir: -1 }), expanded: new Set(store.get('expanded', [])),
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
  renderTree(); refreshList(); idb.set('trees', Lib.trees);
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
const plays = new Map();
function countPlays() { plays.clear(); history_.forEach(h => plays.set(h.ref.id, (plays.get(h.ref.id) || 0) + 1)); }
const COLS = {
  title: { n: 'Título', w: 'minmax(0,2.4fr)', v: t => (t.kind === 'video' ? '🎬 ' : '') + t.title, s: t => (t.title || '').toLowerCase() },
  artist: { n: 'Artista', w: 'minmax(0,1.5fr)', v: t => t.artist, s: t => (t.artist || '').toLowerCase() },
  album: { n: 'Álbum', w: 'minmax(0,1.3fr)', v: (t, m) => m.al || '', s: (t, m) => (m.al || '').toLowerCase() },
  genre: { n: 'Género', w: '96px', v: (t, m) => m.gn || '', s: (t, m) => (m.gn || '').toLowerCase() },
  year: { n: 'Año', w: '48px', v: (t, m) => m.yr || '', s: (t, m) => m.yr || '' },
  bpm: { n: 'BPM', w: '54px', v: (t, m) => m.bpm ? m.bpm.toFixed(1) : '', s: (t, m) => m.bpm || 0, mono: 1 },
  key: { n: 'Tono', w: '46px', v: (t, m) => m.key ? keyName(m.key.pc, m.key.minor).split(' · ')[1] : '', s: (t, m) => m.key ? m.key.pc + (m.key.minor ? 12 : 0) : 99, mono: 1 },
  dur: { n: 'Duración', w: '58px', v: (t, m) => m.dur ? fmtDur(m.dur) : '', s: (t, m) => m.dur || 0, mono: 1 },
  date: { n: 'Fecha', w: '118px', v: t => fmtDate(dateOf(t)), s: t => dateOf(t) || 0, mono: 1 },
  size: { n: 'Tamaño', w: '64px', v: t => t.size ? (t.size / 1048576).toFixed(1) + ' MB' : '', s: t => t.size || 0, mono: 1 },
  kind: { n: 'Formato', w: '52px', v: t => t.kind === 'video' ? 'Vídeo' : extOf(t.name).toUpperCase(), s: t => extOf(t.name) },
  loud: { n: 'Volumen', w: '62px', v: (t, m) => m.loud != null ? m.loud.toFixed(1) + ' dB' : '', s: (t, m) => m.loud ?? -99, mono: 1 },
  plays: { n: 'Veces', w: '48px', v: t => plays.get(t.id) || '', s: t => plays.get(t.id) || 0, mono: 1 },
  folder: { n: 'Carpeta', w: 'minmax(0,1fr)', v: t => t.path ? t.path.split(/[\\/]/).slice(-2, -1)[0] : '', s: t => (t.path || '').toLowerCase() },
  path: { n: 'Ruta', w: 'minmax(0,2fr)', v: t => t.path || t.name, s: t => (t.path || t.name).toLowerCase() }
};
Lib.cols = store.get('cols', ['title', 'artist', 'bpm', 'key', 'dur', 'date', 'kind']).filter(c => COLS[c]);
function colTemplate() { return Lib.cols.map(c => COLS[c].w).join(' ') + ' 118px'; }
function renderHead() {
  const h = $('.lhead'); h.style.gridTemplateColumns = colTemplate(); $('#rows').style.setProperty('--cols', colTemplate());
  h.innerHTML = Lib.cols.map(c => `<span draggable="true" data-sort="${c}" class="${Lib.sort.key === c ? 's' + Lib.sort.dir : ''}" title="Clic: ordenar · Arrastra para mover · Clic derecho: elegir columnas">${COLS[c].n}</span>`).join('') + '<span class="colbtn" title="Elegir columnas">⚙</span>';
}
{
  const h = $('.lhead'); let dragC = null;
  h.addEventListener('click', e => {
    const sp = e.target.closest('[data-sort]'); if (e.target.closest('.colbtn')) return colMenu(e);
    if (!sp) return; const k = sp.dataset.sort; Lib.sort = { key: k, dir: Lib.sort.key === k ? -Lib.sort.dir : (k === 'date' ? -1 : 1) }; store.set('libSort', Lib.sort); renderHead(); refreshList();
  });
  h.addEventListener('contextmenu', e => { e.preventDefault(); colMenu(e); });
  h.addEventListener('dragstart', e => { const sp = e.target.closest('[data-sort]'); if (sp) { dragC = sp.dataset.sort; e.dataTransfer.setData('text/plain', dragC); } });
  h.addEventListener('dragover', e => { if (dragC) e.preventDefault(); });
  h.addEventListener('drop', e => { const sp = e.target.closest('[data-sort]'); if (!dragC || !sp) return; e.preventDefault(); e.stopPropagation(); const to = Lib.cols.indexOf(sp.dataset.sort); Lib.cols = Lib.cols.filter(c => c !== dragC); Lib.cols.splice(to, 0, dragC); dragC = null; store.set('cols', Lib.cols); renderHead(); renderRows(); });
}
function colMenu(e) {
  const m = $('#menu');
  m.innerHTML = '<div class="mh">Columnas visibles</div>' + Object.entries(COLS).map(([k, c]) => `<label class="mi"><input type="checkbox" data-col="${k}" ${Lib.cols.includes(k) ? 'checked' : ''}> ${c.n}</label>`).join('');
  m.style.display = 'block'; m.style.left = Math.min(innerWidth - 220, e.clientX) + 'px'; m.style.top = Math.min(innerHeight - m.offsetHeight - 10, e.clientY) + 'px';
  m.onclick = null; m.onchange = ev => {
    const k = ev.target.dataset.col; if (!k) return;
    if (ev.target.checked) { if (!Lib.cols.includes(k)) Lib.cols.push(k); } else if (Lib.cols.length > 1) Lib.cols = Lib.cols.filter(c => c !== k); else ev.target.checked = true;
    store.set('cols', Lib.cols); renderHead(); renderRows();
  };
}
function sortVal(t, k) { const c = COLS[k] || COLS.title; return c.s(t, meta[t.id] || {}); }
let listTimer = 0;
function refreshList() { clearTimeout(listTimer); listTimer = setTimeout(doRefreshList, 30); }
function doRefreshList() {
  const q = $('#search').value.trim().toLowerCase(), tf = $('#typeF').value;
  const from = $('#dFrom').value ? new Date($('#dFrom').value + 'T00:00:00').getTime() : 0;
  const to = $('#dTo').value ? new Date($('#dTo').value + 'T23:59:59').getTime() : Infinity;
  const words = q.split(/\s+/).filter(Boolean);
  let list = selectionTracks().filter(t =>
    (tf === 'all' || t.kind === tf) && (dateOf(t) || 0) >= from && (dateOf(t) || 0) <= to &&
    words.every(w => (t.title + ' ' + t.artist + ' ' + t.name).toLowerCase().includes(w)));
  const { key, dir } = Lib.sort;
  list.sort((a, b) => { const x = sortVal(a, key), y = sortVal(b, key); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  Lib.list = list; renderRows();
  renderHead();
}
const playedIds = () => new Set(history_.filter(h => h.s === SESSION.id).map(h => h.ref.id));
const ROW_H = 24;
function rowHTML(t, played, idx) {
  const m = meta[t.id] || {}, cls = ['row', idx % 2 ? 'odd' : '', Lib.selected.has(t.id) ? 'sel' : '', played.has(t.id) ? 'played' : '', decks[0].track === t ? 'inA' : '', decks[1].track === t ? 'inB' : '', prevId === t.id ? 'prev' : ''].join(' ');
  return `<div class="${cls}" draggable="true" data-id="${esc(t.id)}">` + Lib.cols.map(c => { const v = COLS[c].v(t, m); return `<span class="c-${c}${COLS[c].mono ? ' mono' : ''}"${c === 'title' || c === 'path' ? ` title="${esc(t.path || t.name)}"` : ''}>${esc(v)}</span>`; }).join('') +
    `<span class="acts"><button data-a="p" title="Escucha previa (auriculares)">${prevId === t.id ? '■' : '🎧'}</button><button class="la" data-a="A" title="Cargar en A">A</button><button class="lb" data-a="B" title="Cargar en B">B</button><button data-a="+" title="Añadir a la lista">＋</button><button data-a="e" title="Editar inicio y final">✎</button></span></div>`;
}
function renderRows() {
  const R = $('#rows'), list = Lib.list;
  $('#libCount').textContent = `${list.length} archivo${list.length === 1 ? '' : 's'}`;
  if (!list.length) { R.innerHTML = `<div class="empty">${allTracks().length ? 'No hay resultados con estos filtros.' : 'Pulsa <b>＋ Carpeta</b> para añadir tu música y vídeos, o arrastra archivos aquí.'}</div>`; return; }
  if (!$('.vpad', R)) R.innerHTML = '<div class="vpad"><div class="vwin"></div></div>';
  $('.vpad', R).style.height = list.length * ROW_H + 'px'; Lib.vKey = null; paintRows(true);
}
function paintRows(force) {
  const R = $('#rows'), win = $('.vwin', R); if (!win) return;
  const first = Math.max(0, Math.floor(R.scrollTop / ROW_H) - 8), last = Math.min(Lib.list.length, first + Math.ceil(R.clientHeight / ROW_H) + 18), key = first + ':' + last;
  if (!force && key === Lib.vKey) return; Lib.vKey = key;
  const played = playedIds(), part = Lib.list.slice(first, last);
  win.style.transform = `translateY(${first * ROW_H}px)`;
  win.innerHTML = part.map((t, i) => rowHTML(t, played, first + i)).join('');
  part.forEach(t => { if (!dur(t)) probe(t); });
}
$('#rows').addEventListener('scroll', () => paintRows());
function renderMarks() { paintRows(true); schedulePL(); }
let rowMetaTimer = 0;
function updateRowMeta() { clearTimeout(rowMetaTimer); rowMetaTimer = setTimeout(() => paintRows(true), 150); }
$('#rows').addEventListener('click', e => {
  const row = e.target.closest('.row'); if (!row) return; const t = Tracks.get(row.dataset.id);
  const a = e.target.closest('[data-a]');
  if (a) { const k = a.dataset.a; if (k === '+') addToPL([t]); else if (k === 'p') previewTrack(t); else if (k === 'e') openCueEditor(t); else decks[k === 'A' ? 0 : 1].load(t); return; }
  if (e.shiftKey && Lib.anchor) {
    const ids = Lib.list.map(x => x.id), i0 = ids.indexOf(Lib.anchor), i1 = ids.indexOf(t.id);
    ids.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).forEach(id => Lib.selected.add(id));
  } else if (e.ctrlKey || e.metaKey) { Lib.selected.has(t.id) ? Lib.selected.delete(t.id) : Lib.selected.add(t.id); Lib.anchor = t.id; }
  else { Lib.selected.clear(); Lib.selected.add(t.id); Lib.anchor = t.id; }
  $$('#rows .row').forEach(r => r.classList.toggle('sel', Lib.selected.has(r.dataset.id)));
});
$('#rows').addEventListener('dblclick', e => {
  const row = e.target.closest('.row'); if (!row || e.target.closest('[data-a]')) return;
  libPlayNext(Tracks.get(row.dataset.id));
});
$('#rows').addEventListener('dragstart', e => {
  const row = e.target.closest('.row'); if (!row) return;
  if (!Lib.selected.has(row.dataset.id)) { Lib.selected.clear(); Lib.selected.add(row.dataset.id); }
  const ids = Lib.list.filter(t => Lib.selected.has(t.id)).map(t => t.id);
  e.dataTransfer.setData('application/x-zahu', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copy';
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
      } else { const t = makeTrack({ path: p, name: st.name, size: st.size, mtime: st.mtime, ctime: st.ctime, dmtime: st.dmtime }); if (t) out.push(t); }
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
const savePL = () => { const keep = PLs.filter(p => !p.temp); store.set('playlists', keep); store.set('curPL', keep.some(p => p.id === curPL) ? curPL : (keep[0] || {}).id); };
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
  const sel = $('#plSel'); sel.innerHTML = PLs.map(p => `<option value="${p.id}" ${p.id === curPL ? 'selected' : ''}>${p.temp ? '✱ ' : ''}${esc(p.name)} (${p.items.length})${p.temp ? ' · sin guardar' : ''}</option>`).join('');
  $('#plRen').classList.toggle('blink', !!pl().temp); $('#plRen').title = pl().temp ? 'Ponle nombre para guardar esta lista' : 'Renombrar lista';
  const L = pl().items, box = $('#plItems');
  const playingU = new Set(decks.filter(d => d.playing && d.plUid).map(d => d.plUid));
  const nextI = AM.on ? amNextIndex() : -1;
  let total = 0, rest = 0, unknown = 0, playedN = 0;
  box.innerHTML = L.length ? L.map((it, i) => {
    const t = trackFromRef(it.ref), av = available(t), d = t ? effDur(t) : 0;
    if (t && !dur(t) && av) probe(t);
    if (!d) unknown++; total += d; if (!it.played) rest += d; else playedN++;
    const cls = ['pli', it.played ? 'played' : '', playingU.has(it.uid) ? 'playing' : '', i === nextI ? 'next' : '', av ? '' : 'missing'].join(' ');
    const cut_ = t && cues[t.id] && (cues[t.id].in || cues[t.id].out) ? ' ✂' : '', mixc = it.mix ? ` <i class="mixchip" title="Mezcla personalizada">⤵ ${it.mix.type ? ({ fade: 'Fundido', filter: 'Filtro', bass: 'Graves', echo: 'Eco', dip: 'Bajar/subir', cut: 'Corte' })[it.mix.type] : ''} ${it.mix.dur}s</i>` : '';
    const cu = t ? plCover(t) : '', pv = t && prevId === t.id;
    return `<div class="${cls}${pv ? ' prev' : ''}" draggable="true" data-i="${i}" title="${esc(it.ref.path || it.ref.name)}"><span class="n">${playingU.has(it.uid) ? '▶' : i + 1}</span><span class="cv">${cu ? `<img src="${cu}" alt="" draggable="false">` : (t && t.kind === 'video' ? '🎬' : '♪')}</span><span class="pv" data-pv="${i}" title="Preescucha (solo por auriculares si los tienes elegidos)">${pv ? '⏸' : '🎧'}</span><span class="t">${t && t.kind === 'video' ? '🎬 ' : ''}${esc(t ? t.title : it.ref.name)} <small>${esc(t ? t.artist : '')}</small>${mixc}</span><span class="d" title="${cut_ ? 'Duración recortada (inicio/final)' : ''}">${d ? fmtDur(d) : '--:--'}${cut_}</span><span class="e" data-e="${i}" title="Editar inicio y final">✎</span><span class="x" data-x="${i}" title="Quitar">✕</span></div>`;
  }).join('') : '<div class="plempty">Arrastra canciones aquí o pulsa ＋ en la biblioteca.<br>La lista se guarda sola.</div>';
  $('#plTot').innerHTML = `<div class="tot1"><span>🎵 <b>${L.length}</b> canci${L.length === 1 ? 'ón' : 'ones'}</span><span>⏱ <b>${fmtHMS(total)}</b></span></div><div class="tot2">Quedan ${L.length - playedN} · ${fmtHMS(rest)} · Reproducidas ${playedN}${unknown ? ` · calculando ${unknown}…` : ''}</div>`;
}
$('#plSel').onchange = e => { curPL = e.target.value; AM.idx = -1; savePL(); renderPL(); };
$('#plNew').onclick = () => { const p = { id: uid(), name: 'Lista sin nombre', temp: true, items: [] }; PLs.push(p); curPL = p.id; AM.idx = -1; savePL(); renderPL(); toast('Lista nueva sin nombre: arrastra canciones. Solo se guarda si le pones nombre con ✎.', 5000); };
$('#plRen').onclick = async () => { const p = pl(), n = await ask(p.temp ? 'Nombre para guardar la lista' : 'Nuevo nombre de la lista', p.temp ? `Lista ${new Date().toLocaleDateString('es-ES')}` : p.name); if (!n) return; p.name = n; delete p.temp; savePL(); renderPL(); if (n) toast(`Lista «${n}» guardada.`); };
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
plBox.addEventListener('click', e => { const pv = e.target.closest('[data-pv]'); if (pv) { const it = pl().items[Number(pv.dataset.pv)], t = it && trackFromRef(it.ref); if (t) { previewTrack(t); renderPL(); } return; } if (prevId) prevAudio.pause(); const ed = e.target.closest('[data-e]'); if (ed) { const it = pl().items[Number(ed.dataset.e)], t = it && trackFromRef(it.ref); if (t) openCueEditor(t); return; } const x = e.target.closest('[data-x]'); if (!x) return; const i = Number(x.dataset.x); pl().items.splice(i, 1); if (AM.idx >= i) AM.idx--; savePL(); renderPL(); });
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
// Vista de la próxima mezcla: final de la saliente arriba, principio de la entrante abajo, con la zona de fundido
const MP = { drag: null };
function mixPreviewDecks() {
  const cur = AM.trans ? AM.trans.from : (AM.cur && AM.cur.track ? AM.cur : leadPlaying()); if (!cur) return null;
  const nxt = otherDeck(cur); if (!nxt.track || !cur.waveImg || !nxt.waveImg) return null;
  const ni = nxt.plUid ? plIndexOfUid(nxt.plUid) : -1;
  return { cur, nxt, ni, mx: ni >= 0 ? mixOf(ni) : { type: settings.amType, dur: settings.amDur } };
}
function drawMixPreview() {
  const cv = $('#mixCanvas'); if (!cv || !cv.offsetParent) return;
  const dpr = devicePixelRatio || 1, W = cv.width = Math.round(cv.clientWidth * dpr), H = cv.height = Math.round(cv.clientHeight * dpr), g = cv.getContext('2d');
  g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
  const P = mixPreviewDecks(), info = $('#mixInfo');
  if (!P) { g.fillStyle = '#7c8796'; g.font = `${Math.round(clamp(H * 0.3, 9 * dpr, 12 * dpr))}px system-ui`; g.textBaseline = 'middle'; g.fillText('Próxima mezcla: activa AUTO o carga la siguiente canción', 8, H / 2); g.textBaseline = 'alphabetic'; if (info) info.textContent = ''; return; }
  const { cur, nxt, mx } = P, span = Math.max(20, mx.dur * 2.5), h2 = H / 2, mid = W * 0.55, pxs = W / span;
  const seg = (d, t0, t1, y) => { const D = d.duration || 1, img = d.waveImg, sx = clamp(t0 / D, 0, 1) * img.width, sw = Math.max(1, (clamp(t1 / D, 0, 1) - clamp(t0 / D, 0, 1)) * img.width), x0 = (Math.max(t0, 0) - t0) * pxs; g.drawImage(img, sx, 0, sw, img.height, x0, y + 2, sw / img.width * D * pxs, h2 - 4); };
  const outEnd = cur.end, fadeOut = outEnd - mx.dur, curT0 = fadeOut - mid / pxs;
  seg(cur, curT0, curT0 + span, 0);
  const nxtT0 = nxt.inPt - mid / pxs; seg(nxt, nxtT0, nxtT0 + span, h2);
  const fx = mid, fw = mx.dur * pxs;
  g.fillStyle = 'rgba(255,178,30,.16)'; g.fillRect(fx, 0, fw, H);
  g.strokeStyle = '#ffb21e'; g.setLineDash([4, 3]); g.strokeRect(fx + 0.5, 0.5, fw, H - 1); g.setLineDash([]);
  g.strokeStyle = '#ff3b4f'; g.lineWidth = 2; g.beginPath(); g.moveTo(fx, 2); g.lineTo(fx + fw, h2 - 2); g.stroke();
  g.strokeStyle = '#35d07f'; g.beginPath(); g.moveTo(fx, H - 2); g.lineTo(fx + fw, h2 + 2); g.stroke();
  g.fillStyle = '#ff3b4f'; g.fillRect((outEnd - curT0) * pxs - 1, 0, 3, h2);
  g.fillStyle = '#35d07f'; g.fillRect(fx - 1, h2, 3, h2);
  if (cur.time > curT0) { g.fillStyle = '#fff'; g.fillRect((cur.time - curT0) * pxs, 0, 2, h2); }
  g.font = `600 ${Math.round(clamp(H * 0.24, 8 * dpr, 12 * dpr))}px system-ui`; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3;
  g.fillText(`${cur.id} ▸ sale: ${trunc(g, cur.track.title, W * 0.4)}`, 5, h2 * 0.72); g.fillText(`${nxt.id} ▸ entra: ${trunc(g, nxt.track.title, W * 0.4)}`, 5, h2 + h2 * 0.72); g.shadowBlur = 0;
  if (info) info.textContent = `${$('#amType').querySelector(`option[value="${mx.type}"]`).textContent} ${mx.dur}s · sale ${fmtT(fadeOut)} · entra ${fmtT(nxt.inPt)}`;
}
{
  const cv = () => $('#mixCanvas');
  document.addEventListener('pointerdown', e => {
    if (e.target !== cv()) return; const P = mixPreviewDecks(); if (!P) return;
    const b = cv().getBoundingClientRect(); MP.drag = { top: e.clientY - b.top < b.height / 2, x0: e.clientX, P, out0: P.cur.end, in0: P.nxt.inPt }; cv().setPointerCapture(e.pointerId);
  });
  document.addEventListener('pointermove', e => {
    if (!MP.drag || e.target !== cv()) return; const { P, top, x0, out0, in0 } = MP.drag, b = cv().getBoundingClientRect(), span = Math.max(20, P.mx.dur * 2.5), dt = -(e.clientX - x0) / b.width * span;
    if (top) P.cur.outPt = clamp(out0 + dt, P.cur.inPt + 5, P.cur.duration); else P.nxt.inPt = clamp(in0 + dt, 0, P.nxt.end - 5);
  });
  document.addEventListener('pointerup', () => { if (!MP.drag) return; const { P } = MP.drag; MP.drag = null; if (P.cur.outPt >= P.cur.duration - 0.05) P.cur.outPt = 0; P.cur.saveCue(); P.nxt.saveCue(); toast('Puntos de mezcla guardados para siempre en estas canciones.', 2200); });
}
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
  const mx = mixOf(ni), td = mx.type === 'cut' ? 0.06 : Math.min(mx.dur, Math.max(1, (d.end - d.inPt) / 3), Math.max(1, (other.end - other.inPt) / 2));
  if (remain <= td) startTransition(d, other, ni, td, mx.type);
}
function mixOf(i) { const it = pl().items[i], m = (it && it.mix) || {}; return { type: m.type || settings.amType, dur: m.dur || settings.amDur, custom: !!(it && it.mix) }; }
function startTransition(from, to, ni, td, type = settings.amType) {
  if (AM.trans) finishTransition();
  AM.trans = { from, to, ni, dur: Math.max(0.05, td), t0: ctx.currentTime, type, swapped: false, killed: false, xf0: XF.v, single: !!to.isGhost };
  to.resetFx(); to.seek(to.inPt); to.bend = 0;
  if (to.isGhost) { ['lo', 'mid', 'hi'].forEach(b => to[b].gain.value = from[b].gain.value); to.vol.gain.value = from.vol.gain.value; to.xG.gain.value = from.xG.gain.value; if (type !== 'cut') to.autoG.gain.setValueAtTime(0.0001, ctx.currentTime); }
  if ((settings.amMatch || type === 'beat') && from.bpm && to.analysis && to.analysis.bpm) {
    const pct = (from.bpm / to.analysis.bpm - 1) * 100;
    if (Math.abs(pct) <= 12) to.setTempo(pct);
  }
  const now = ctx.currentTime;
  if (type === 'bass') to.lo.gain.setValueAtTime(-40, now);
  if (type === 'filter') to.setFilter(0.6);
  if (type === 'dip') to.autoG.gain.setValueAtTime(0.0001, now);
  if (type === 'echo') from.setEcho(true, 0.55);
  if (type === 'beat') { to.lo.gain.setValueAtTime(-40, now); const B = beatAlign(from, to); if (B) { to.seek(B.start); AM.trans.t0 = ctx.currentTime + B.delay; AM.trans.grid = B; setTimeout(() => { if (AM.trans && AM.trans.to === to) to.play(); }, Math.max(0, B.delay * 1000 - 12)); renderPL(); return; } }
  to.play(); renderPL();
}
// ---- rejilla de golpes (bombo) a partir de los graves analizados
function beatGrid(d) {
  const a = d.analysis; if (!a || !a.bpm || !a.peaks || !a.peaks.length) return null; if (d._bg && d._bg.a === a) return d._bg;
  const P = a.peaks, n = P.length, dur = d.duration || a.dur || n / 40, pps = n / dur, bl = 60 / a.bpm, env = new Float32Array(n);
  for (let i = 1; i < n; i++) env[i] = Math.max(0, P[i].lo - P[i - 1].lo);
  let best = -1, ph = 0; const steps = 64, lim = Math.min(dur, 120);
  for (let s = 0; s < steps; s++) { const o = s / steps * bl; let sum = 0; for (let t = o; t < lim; t += bl) { const i = Math.round(t * pps); if (i > 0 && i < n - 1) sum += env[i] + 0.5 * (env[i - 1] + env[i + 1]); } if (sum > best) { best = sum; ph = o; } }
  return (d._bg = { a, ph, bl });
}
const fracW = x => { x = x - Math.floor(x); return x > 0.5 ? x - 1 : x; };
function beatAlign(from, to) {
  const F = beatGrid(from), T = beatGrid(to); if (!F || !T || !from.playing) return null;
  const tf = from.time, rf = from.el.playbackRate || 1, k = Math.ceil((tf + 0.18 * rf - F.ph) / F.bl), tb = F.ph + k * F.bl, delay = (tb - tf) / rf;
  const start = T.ph + Math.max(0, Math.ceil((to.inPt - T.ph) / T.bl - 0.001)) * T.bl;
  return { delay, start, F, T };
}
function phaseNudge(T) {
  const { from, to, grid } = T; if (!grid || !to.playing || !from.playing) return;
  const e = fracW((to.time - grid.T.ph) / grid.T.bl) - fracW((from.time - grid.F.ph) / grid.F.bl), ew = fracW(e);
  const nb = clamp(-ew * 30, -3, 3); if (Math.abs(nb - (to.bend || 0)) > 0.05) { to.bend = nb; to.applyRate(); }
}
function singleStep(T, p) {
  const { from, to } = T, now = ctx.currentTime, ease = p * p * (3 - 2 * p), a = Math.cos(ease * Math.PI / 2), b = Math.sin(ease * Math.PI / 2);
  to.vol.gain.value = from.vol.gain.value; to.xG.gain.value = from.xG.gain.value;
  const G = (n, v) => n.gain.setTargetAtTime(Math.max(0.0001, v), now, 0.025);
  switch (T.type) {
    case 'cut': G(from.autoG, 0); G(to.autoG, 1); break;
    case 'dip': G(from.autoG, 1 - p * 2); G(to.autoG, p * 2 - 1); break;
    case 'echo': if (!T.killed && p >= 0.2) { T.killed = true; G(from.autoG, 0); from.echoSend.gain.setTargetAtTime(0, now + 0.15, 0.02); } G(to.autoG, p); break;
    case 'filter': G(from.autoG, a); G(to.autoG, b); from.setFilter(-0.85 * p); to.setFilter(0.6 * (1 - p)); break;
    default:
      G(from.autoG, a); G(to.autoG, b);
      if ((T.type === 'bass' || T.type === 'beat') && !T.swapped && p >= 0.5) { T.swapped = true; from.lo.gain.setTargetAtTime(-40, now, 0.05); to.lo.gain.setTargetAtTime(from.ui ? pctToDb(from.ui.knobs.lo.get()) : 0, now, 0.05); }
  }
}
function stepTransition() {
  const T = AM.trans, p = clamp((ctx.currentTime - T.t0) / T.dur, 0, 1), now = ctx.currentTime, { from, to } = T;
  if (T.type === 'beat') phaseNudge(T);
  if (T.single) { singleStep(T, p); if (p >= 1) finishTransition(); return; }
  const target = to.side, ease = p * p * (3 - 2 * p);
  switch (T.type) {
    case 'cut': setXF(target); break;
    case 'filter': setXF(T.xf0 + (target - T.xf0) * ease); from.setFilter(-0.85 * p); to.setFilter(0.6 * (1 - p)); break;
    case 'bass': case 'beat':
      setXF(T.xf0 + (target - T.xf0) * ease);
      if (!T.swapped && p >= 0.5) { T.swapped = true; from.lo.gain.setTargetAtTime(-40, now, 0.05); to.lo.gain.setTargetAtTime(pctToDb(to.ui.knobs.lo.get()), now, 0.05); }
      break;
    case 'echo':
      if (!T.killed && p >= 0.2) { T.killed = true; from.autoG.gain.setTargetAtTime(0.0001, now, 0.04); from.echoSend.gain.setTargetAtTime(0, now + 0.15, 0.02); }
      setXF(T.xf0 + (target - T.xf0) * p); break;
    case 'dip':
      setXF(T.xf0 + (target - T.xf0) * p);
      from.autoG.gain.setTargetAtTime(Math.max(0.0001, 1 - p * 2), now, 0.03);
      to.autoG.gain.setTargetAtTime(Math.max(0.0001, p * 2 - 1), now, 0.03);
      break;
    default: setXF(T.xf0 + (target - T.xf0) * p);
  }
  if (p >= 1) finishTransition();
}
function finishTransition() {
  const T = AM.trans; if (!T) return; AM.trans = null;
  const { from, to } = T; if (to.bend) { to.bend = 0; to.applyRate(); }
  if (T.single) { handoff(from, to, T.ni, T.type); return; }
  setXF(to.side);
  from.pause(); markPlayed(from);
  if (T.type === 'echo') { from.fb.gain.setTargetAtTime(0, ctx.currentTime + 2, 0.5); setTimeout(() => { if (!from.playing) from.resetFx(); }, 4500); }
  else from.resetFx();
  to.autoG.gain.setTargetAtTime(1, ctx.currentTime, 0.02); to.setFilter(0);
  if (to.ui) to.setEq('lo', to.ui.knobs.lo.get());
  AM.cur = to; AM.idx = T.ni; renderPL();
  if (settings.tempoBack && Math.abs(to.tempo) > 0.01) to._glide = { from: to.tempo, t0: performance.now() };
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
  const mx = mixOf(i); AM.cur = cur; startTransition(cur, o, i, mx.type === 'cut' ? 0.06 : (td === settings.amDur ? mx.dur : td), mx.type);
}
// doble clic en la biblioteca: va al plato que está en espera y entra con un fundido
async function libPlayMix(t) {
  if (!t) return; const cur = leadPlaying();
  if (!cur) { const d = decks[0].track && !decks[1].track ? decks[1] : decks[0]; const ok = await d.load(t); if (ok !== false) { setXF(d.side ? 1 : 0); d.play(); } return; }
  const o = otherDeck(cur); const ok = await o.load(t); if (ok === false) return;
  AM.cur = cur; startTransition(cur, o, AM.idx, settings.amDur, settings.amType);
  toast(`⤵ Fundido a «${label(t)}» en el plato ${o.id}`, 2500);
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
    const stems = await host.aiSeparate(d.track.path, settings.py, job, aiOpts());
    if (tok !== d.loadToken) return;
    d.track.stems = stems; await d.useStems(stems); d.status('✂ Pistas separadas con IA' + (settings.aiClean !== false ? ' y limpiadas' : '') + ': voz, coros, batería, bajo e instrumentos.'); d.updTitle();
  } catch (e) { d.status(''); toast('Separación IA fallida: ' + shortErr(e), 7000); }
  delete aiJobs[job];
}
async function aiLyrics(d, opts = {}) {
  if (!d.track) return toast('Carga primero una canción.');
  if (!host || !d.track.path) return needApp();
  const job = 'lyr' + uid(); aiJobs[job] = d; const tok = d.loadToken, t = d.track;
  d.status('Preparando transcripción… (la primera vez descarga el modelo)');
  try {
    if (!t.stems && settings.lyrSep !== false) { delete aiJobs[job]; await aiSeparate(d); aiJobs[job] = d; if (tok !== d.loadToken) return; d.status('Transcribiendo la voz separada…'); }
    const file = t.stems ? t.stems.vocals : t.path;
    const j = await host.aiLyrics(file, { py: settings.py, model: settings.wModel, lang: settings.wLang }, job);
    const ly = opts.text ? alignLyrics(opts.text, j) : whisperToLyrics(j); if (!ly || !ly.lines.length) throw new Error('No se detectó letra.');
    if (tok === d.loadToken) { await saveLyrics(d, ly); d.status(opts.text ? '🎯 Tu letra está sincronizada con la voz. Si algo no cuadra, corrígelo en 📝 → Editar letra y tiempos.' : '🎤 Letra transcrita. Si algo falla, corrígelo en 📝 → Editar letra y tiempos.'); if (opts.done) opts.done(ly); }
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
  m.innerHTML = `<button data-l="sync">✏️ Editar letra y tiempos…</button><button data-l="ai">🤖 Transcribir con IA (separa la voz y la escucha)</button><button data-l="own">🎯 Sincronizar mi letra con IA…</button><button data-l="lrc">📂 Cargar archivo .lrc…</button><button data-l="style">🎨 Estilo del karaoke…</button>${d.lyrics ? '<button data-l="exp">⇩ Exportar .lrc…</button><button data-l="del">🗑 Quitar letra</button>' : ''}`;
  m.style.display = 'block'; m.style.left = Math.min(innerWidth - 230, r.left) + 'px'; m.style.top = Math.max(8, r.top - m.offsetHeight - 6) + 'px';
  m.onclick = async e => {
    const a = e.target.closest('[data-l]'); if (!a) return; m.style.display = 'none';
    if (!d.track) return toast('Carga primero una canción.');
    switch (a.dataset.l) {
      case 'ai': aiLyrics(d); break;
      case 'lrc': { const inp = $('#lrcIn'); inp.onchange = async () => { const f = inp.files[0]; inp.value = ''; if (!f) return; const ly = parseLRC(await f.text()); if (!ly.lines.length) return toast('Ese archivo no tiene marcas de tiempo LRC.'); saveLyrics(d, ly); toast('Letra cargada.'); }; inp.click(); break; }
      case 'sync': openLyricEditor(d); break;
      case 'own': openLyricEditor(d); toast('Pega la letra correcta a la izquierda y pulsa 🎯 Sincronizar con IA.', 6000); break;
      case 'style': openKaraStyle(); break;
      case 'exp': saveBlob(new Blob([toLRC(d.lyrics, d.track)], { type: 'text/plain' }), d.track.name.replace(/\.[^.]+$/, '') + '.lrc', [{ name: 'LRC', extensions: ['lrc'] }]); break;
      case 'del': d.lyrics = null; localStorage.removeItem('zahu.lyr:' + d.track.id); d.updTitle(); break;
    }
  };
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu') && !e.target.closest('.lyr')) $('#menu').style.display = 'none'; });
/* ---- editor de letra y tiempos ---- */
const LE = { d: null, ly: null, orig: null, sel: 0, tap: null, raf: 0 };
const cloneLy = ly => JSON.parse(JSON.stringify(ly || { lines: [], offset: 0 }));
const fmtL = t => `${pad2(Math.floor(Math.max(0, t) / 60))}:${pad2(Math.floor(Math.max(0, t) % 60))}.${pad2(Math.floor(Math.max(0, t) * 100 % 100))}`;
function leMark() { const d = LE.d; return Math.max(0, d.time - audioLatency(d) - (kara().lat || 0) / 1000 + (LE.ly.offset || 0) - 0.08); }
function leFinish() { const off = LE.ly.offset || 0; LE.ly = finishLyrics(LE.ly.lines.filter(l => l.text), off); LE.d.lyrics = LE.ly.lines.length ? LE.ly : null; }
function leShift(l, dt) { l.t = Math.max(0, l.t + dt); (l.words || []).forEach(w => { w.t = Math.max(0, w.t + dt); w.e = Math.max(w.t, w.e + dt); }); }
function leSetText(l, text) {
  text = text.replace(/\s+/g, ' ').trim(); const ws = text.split(' ').filter(Boolean);
  if (l.words && l.words.length === ws.length) l.words.forEach((w, i) => w.w = ws[i]);
  else l.words = spreadWords(text, l.t, Math.max(l.e || 0, l.t + 0.3 * ws.length + 0.8));
  l.text = text;
}
function openLyricEditor(d) {
  if (!d.track) return toast('Carga primero una canción.');
  LE.d = d; LE.orig = d.lyrics; LE.ly = cloneLy(d.lyrics); LE.ly.offset = LE.ly.offset || 0; LE.sel = 0; LE.tap = null;
  if (!settings.lyricsOn) { settings.lyricsOn = true; $('#lyrOn').checked = true; saveSettings(); }
  $('#lyDeck').textContent = d.id; $('#lyTitle').textContent = d.track.title;
  $('#lyText').value = LE.ly.lines.map(l => l.text).join('\n');
  $('#lyOff').value = LE.ly.offset; leRender(); leTapInfo();
  $('#dlgLyrics').showModal();
  cancelAnimationFrame(LE.raf); const loop = () => { if (!$('#dlgLyrics').open) return; leTick(); LE.raf = requestAnimationFrame(loop); }; loop();
}
function leRender() {
  const L = LE.ly.lines;
  $('#lyOffV').textContent = (LE.ly.offset >= 0 ? '+' : '') + LE.ly.offset.toFixed(2).replace('.', ',') + ' s';
  $('#lyRows').innerHTML = L.length ? L.map((l, i) => `<div class="lyrow${i === LE.sel ? ' sel' : ''}" data-i="${i}"><button data-a="play" title="Escuchar desde un poco antes">▶</button><input class="lt" value="${fmtL(l.t)}" title="Inicio (mm:ss.cc)"><button data-a="now" title="Poner aquí la hora actual">⏱</button><button data-a="m" title="0,1 s antes">−</button><button data-a="p" title="0,1 s después">+</button><input class="lx" value="${esc(l.text)}"><button data-a="w" title="Marcar sus palabras con Espacio">🎯</button><button data-a="ins" title="Añadir una línea debajo">＋</button><button data-a="del" title="Borrar la línea">✕</button></div>`).join('')
    : '<div class="dim" style="padding:12px">No hay líneas. Pega la letra a la izquierda y pulsa «Pasar texto a la lista», o usa 🎯 Sincronizar con IA.</div>';
}
function leTick() {
  const d = LE.d, t = d.time - audioLatency(d) - (kara().lat || 0) / 1000 + (LE.ly.offset || 0);
  $('#lyTime').textContent = fmtT(d.time); $('#lyPlay').textContent = d.playing ? '❚❚' : '▶';
  const L = LE.ly.lines; let cur = -1; for (let k = 0; k < L.length; k++) { if (L[k].t <= t) cur = k; else break; }
  if (cur !== LE._cur) { LE._cur = cur; $$('#lyRows .lyrow').forEach((r, i) => r.classList.toggle('now', i === cur)); const r = $(`#lyRows .lyrow[data-i="${cur}"]`); if (r && d.playing && !LE.tap) r.scrollIntoView({ block: 'nearest' }); }
  const cv = $('#lyPrev'), dp = devicePixelRatio || 1, W = Math.round(cv.clientWidth * dp), H = Math.round(cv.clientHeight * dp);
  if (W && H) { if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d'); g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H); drawLyrics(g, W, H, { lyrics: LE.ly, t, video: false, fs: H * 0.24, y: 0.5 }); }
}
function leTapInfo() {
  const T = LE.tap, L = LE.ly.lines, el = $('#lyTapInfo');
  if (!T) { el.textContent = ' Elige una línea (clic) y un modo.'; el.className = 'dim'; return; }
  el.className = 'lytapon';
  if (T.mode === 'lines') el.textContent = T.i < L.length ? ` ● Espacio cuando empiece: «${L[T.i].text}»` : ' ✔ Todas las líneas marcadas';
  else { const l = L[T.li], w = l && l.words[T.wi]; el.textContent = w ? ` ● Espacio en: «${w.w}»  (${T.wi + 1}/${l.words.length})` : ' ● Pulsa Espacio o Intro cuando termine la línea'; }
}
function leTap(enter) {
  const T = LE.tap, L = LE.ly.lines; if (!T) return;
  const now = leMark();
  if (T.mode === 'lines') {
    if (T.i >= L.length) return; const l = L[T.i]; leShift(l, now - l.t); l.words = null; T.i++;
    if (T.i >= L.length) LE.tap = null;
    leFinish();
  } else {
    const l = L[T.li]; if (!l) { LE.tap = null; return; }
    if (T.wi < l.words.length && !enter) { const w = l.words[T.wi]; if (T.wi === 0) l.t = now; w.t = now; if (T.wi > 0) l.words[T.wi - 1].e = now; w.e = now + 0.6; T.wi++; }
    else { const last = l.words[l.words.length - 1]; last.e = Math.max(last.t + 0.1, now); l.e = last.e; LE.tap = null; }
    LE.ly.lines.forEach(x => x.e = x.words && x.words.length ? x.words[x.words.length - 1].e : x.t + 1);
    LE.d.lyrics = LE.ly;
  }
  leRender(); leTapInfo();
}
$('#lyRows').addEventListener('click', e => {
  const row = e.target.closest('.lyrow'); if (!row) return; const i = Number(row.dataset.i), L = LE.ly.lines, l = L[i];
  if (LE.sel !== i) { LE.sel = i; $$('#lyRows .lyrow').forEach(r => r.classList.toggle('sel', r === row)); }
  const b = e.target.closest('button'); if (!b) return; const d = LE.d;
  switch (b.dataset.a) {
    case 'play': d.seek(Math.max(0, l.t - (LE.ly.offset || 0) - 1.5)); d.play(); return;
    case 'now': leShift(l, leMark() - l.t); break;
    case 'm': leShift(l, -0.1); break;
    case 'p': leShift(l, 0.1); break;
    case 'w': LE.tap = { mode: 'words', li: i, wi: 0 }; d.seek(Math.max(0, l.t - (LE.ly.offset || 0) - 2)); d.play(); leTapInfo(); return;
    case 'ins': { const t0 = l.e + 0.3, nx = L[i + 1] ? L[i + 1].t : t0 + 3; L.splice(i + 1, 0, { t: Math.min(t0, nx - 0.1), text: '…', words: null }); LE.sel = i + 1; break; }
    case 'del': L.splice(i, 1); LE.sel = Math.max(0, i - 1); break;
  }
  leFinish(); leRender(); $('#lyText').value = LE.ly.lines.map(x => x.text).join('\n');
});
$('#lyRows').addEventListener('change', e => {
  const row = e.target.closest('.lyrow'); if (!row) return; const l = LE.ly.lines[Number(row.dataset.i)];
  if (e.target.classList.contains('lt')) { const v = parseT(e.target.value); if (v != null) leShift(l, v - l.t); }
  if (e.target.classList.contains('lx')) leSetText(l, e.target.value);
  leFinish(); leRender(); $('#lyText').value = LE.ly.lines.map(x => x.text).join('\n');
});
$('#lyApply').onclick = () => {
  const tx = $('#lyText').value.split('\n').map(x => x.trim()).filter(Boolean), L = LE.ly.lines;
  if (!tx.length) return toast('Escribe o pega la letra primero.');
  let lastT = L.length ? L[L.length - 1].t : (LE.d.inPt || 0);
  const out = tx.map((text, i) => { if (L[i]) { const l = L[i]; leSetText(l, text); return l; } lastT += 3; return { t: lastT, text, words: null }; });
  LE.ly.lines = out; leFinish(); leRender();
  if (tx.length > L.length) toast(`${tx.length - L.length} líneas nuevas sin tiempo: márcalas con «Inicio de cada línea» o con 🎯 Sincronizar con IA.`, 6000);
};
$('#lyOff').oninput = e => { LE.ly.offset = Number(e.target.value); LE.d.lyrics = LE.ly; leRender(); };
$('#lyOffM').onclick = () => { LE.ly.offset = clamp(+(LE.ly.offset - 0.1).toFixed(2), -3, 3); $('#lyOff').value = LE.ly.offset; leRender(); };
$('#lyOffP').onclick = () => { LE.ly.offset = clamp(+(LE.ly.offset + 0.1).toFixed(2), -3, 3); $('#lyOff').value = LE.ly.offset; leRender(); };
$('#lyPlay').onclick = () => LE.d.toggle();
$('#lyTapLines').onclick = () => {
  if (!LE.ly.lines.length) return toast('Primero pasa el texto a la lista.');
  const i = LE.sel || 0, l = LE.ly.lines[i]; LE.tap = { mode: 'lines', i };
  LE.d.seek(i ? Math.max(0, l.t - (LE.ly.offset || 0) - 3) : LE.d.inPt); LE.d.play(); leTapInfo(); $('#lyTapLines').blur();
};
$('#lyTapWords').onclick = () => { const b = $(`#lyRows .lyrow[data-i="${LE.sel}"] [data-a="w"]`); if (b) b.click(); else toast('Elige una línea.'); };
$('#lyTapStop').onclick = () => { LE.tap = null; LE.d.pause(); leTapInfo(); };
$('#lyAI').onclick = () => {
  const tx = $('#lyText').value.split('\n').map(x => x.trim()).filter(Boolean);
  if (!tx.length) return toast('Escribe o pega la letra correcta a la izquierda; la IA pondrá los tiempos.');
  if (!host) return needApp();
  toast('Sincronizando tu letra con la voz… (puede tardar unos minutos; verás el avance en el plato)', 6000);
  aiLyrics(LE.d, { text: tx, done: ly => { if ($('#dlgLyrics').open) { LE.ly = cloneLy(ly); LE.ly.offset = 0; $('#lyOff').value = 0; leFinish(); leRender(); } } });
};
$('#lyStyleB').onclick = () => openKaraStyle();
$('#lyCancel').onclick = () => { LE.d.lyrics = LE.orig; LE.tap = null; $('#dlgLyrics').close(); };
$('#dlgLyrics').addEventListener('cancel', () => { LE.d.lyrics = LE.orig; LE.tap = null; });
$('#lySave').onclick = () => {
  leFinish(); LE.tap = null;
  if (!LE.ly.lines.length) { LE.d.lyrics = null; localStorage.removeItem('zahu.lyr:' + LE.d.track.id); LE.d.updTitle(); }
  else saveLyrics(LE.d, LE.ly);
  $('#dlgLyrics').close(); toast('Letra guardada.');
};
$('#dlgLyrics').addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && document.activeElement.type !== 'range';
  if (typing) return;
  if (e.code === 'Space') { e.preventDefault(); if (LE.tap) leTap(false); else LE.d.toggle(); }
  else if (e.code === 'Enter' && LE.tap && LE.tap.mode === 'words') { e.preventDefault(); leTap(true); }
});

/* ---- diálogo de estilo del karaoke ---- */
const KARA_DEMO = finishLyrics([
  { t: 0, text: 'Así se ve tu karaoke en ZAHU', words: null },
  { t: 3.2, text: 'cambia colores, fuente y tamaño', words: null },
  { t: 6.4, text: 'y se guarda para la próxima vez', words: null }]);
function karaFmt(k, v) { return k === 'size' || k === 'y' || k === 'box' || k === 'bgDim' ? v + ' %' : k === 'lat' ? v + ' ms' : k === 'spacing' ? v + ' px' : k === 'dAngle' ? v + '°' : String(v); }
function karaSync() {
  const K = kara();
  $$('#dlgKara [data-k]').forEach(el => { let v = K[el.dataset.k]; if (el.dataset.k === 'dColor' && !v) v = shade(MAT_BASE[K.material] || K.sung, 0.32); if (el.type === 'checkbox') el.checked = !!v; else if (el.tagName === 'SELECT' && v != null && ![...el.options].some(o => o.value === String(v))) { const o = document.createElement('option'); o.value = o.textContent = v; el.appendChild(o); el.value = v; } else el.value = v; });
  $$('#dlgKara [data-v]').forEach(el => el.textContent = karaFmt(el.dataset.v, K[el.dataset.v]));
  $('#dlgKara .kfile').style.display = K.font === '__custom' ? '' : 'none';
  $('#dlgKara [data-k="y"]').closest('label').style.display = K.pos === 'custom' ? '' : 'none';
}
function openKaraStyle() {
  $('#kPreset').innerHTML = '<option value="">— Elegir un estilo —</option>' + Object.keys(KARA_PRESETS).map(n => `<option>${esc(n)}</option>`).join('');
  karaSync(); $('#dlgKara').showModal(); if (host) loadSysFonts(true);
  const t0 = performance.now(), loop = () => {
    if (!$('#dlgKara').open) return;
    const cv = $('#karaPrev'), dp = devicePixelRatio || 1, W = Math.round(cv.clientWidth * dp), H = Math.round(cv.clientHeight * dp);
    if (W && H) {
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d'), bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1b2a4a'); bg.addColorStop(1, '#3a1830'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.06)'; for (let i = 0; i < 12; i++) g.fillRect((i * 97 + (performance.now() / 40)) % W, 0, 2, H);
      drawLyrics(g, W, H, { lyrics: KARA_DEMO, t: ((performance.now() - t0) / 1000) % 10.5, video: true, fs: Math.min(H * 0.15, W * 0.035) });
    }
    requestAnimationFrame(loop);
  }; loop();
}
$('#dlgKara').addEventListener('input', e => {
  const el = e.target.closest('[data-k]'); if (!el) return; const K = kara();
  K[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.dataset.n ? Number(el.value) : el.value;
  if (el.dataset.k === 'pos' && el.value === 'custom' && !K.y) K.y = 52;
  saveSettings(); karaSync();
});
$('#kPreset').onchange = e => { const p = KARA_PRESETS[e.target.value]; if (!p) return; const lat = kara().lat; settings.kara = Object.assign({}, KARA_DEF, p, { lat }); saveSettings(); karaSync(); };
$('#kReset').onclick = () => { settings.kara = Object.assign({}, KARA_DEF); saveSettings(); karaSync(); };
$('#kFontFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const buf = await f.arrayBuffer(); const ff = new FontFace('ZahuKara', buf); await ff.load(); document.fonts.add(ff); karaFontOK = true; await idb.set('karafont', buf); kara().font = '__custom'; saveSettings(); karaSync(); toast('Fuente cargada: ' + f.name); }
  catch { toast('No se pudo usar ese archivo de fuente.'); }
};
$('#kClose').onclick = () => $('#dlgKara').close();
// todas las fuentes instaladas en el ordenador
let sysFontsLoaded = false;
async function loadSysFonts(quiet) {
  if (sysFontsLoaded) return true;
  if (!window.queryLocalFonts) { if (!quiet) toast('Este equipo no permite leer la lista de fuentes; usa «Mi fuente (archivo)».'); return false; }
  try {
    const fonts = await queryLocalFonts(), fams = [...new Set(fonts.map(f => f.family))].sort((a, b) => a.localeCompare(b, 'es'));
    const sel = $('#dlgKara [data-k="font"]'), og = document.createElement('optgroup'); og.label = `Fuentes del sistema (${fams.length})`;
    fams.forEach(f => { if ([...sel.options].some(o => o.value === f)) return; const o = document.createElement('option'); o.value = f; o.textContent = f; o.style.fontFamily = `"${f}"`; og.appendChild(o); });
    sel.appendChild(og); sysFontsLoaded = true; sel.value = kara().font; if (!quiet) toast(fams.length + ' fuentes del sistema añadidas a la lista.'); return true;
  } catch { if (!quiet) toast('No se pudieron leer las fuentes del sistema.'); return false; }
}
$('#kSysFonts').onclick = () => loadSysFonts(false);
$('#kBgFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const buf = await f.arrayBuffer(); await idb.set('karabg', buf); await loadKaraBg(); kara().bgOn = true; saveSettings(); karaSync(); toast('Imagen de fondo del karaoke: ' + f.name); } catch { toast('No se pudo usar esa imagen.'); } };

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
const SESSION = { id: Date.now() };
const sessions = store.get('sessions', []);
sessions.push({ id: SESSION.id, start: SESSION.id, end: SESSION.id }); if (sessions.length > 200) sessions.splice(0, sessions.length - 200);
const touchSession = () => { const se = sessions.find(x => x.id === SESSION.id); if (se) { se.end = Date.now(); store.set('sessions', sessions); } };
setInterval(touchSession, 60000); addEventListener('beforeunload', touchSession);
function addHistory(t) {
  plays.set(t.id, (plays.get(t.id) || 0) + 1);
  history_.unshift({ ref: trackRef(t), at: Date.now(), s: SESSION.id }); if (history_.length > 3000) history_.length = 3000;
  store.set('history', history_); touchSession(); renderHist();
}
function renderHist() {
  if (!history_.length) { $('#hist').innerHTML = '<div class="plempty">Cada vez que abras ZAHU DJ se crea una sesión nueva con todo lo que suene hasta que la cierres.</div>'; return; }
  const groups = new Map();
  history_.slice(0, 1500).forEach(h => { const k = h.s || 0; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); });
  const fmtH = ms => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  $('#hist').innerHTML = [...groups].map(([k, hs]) => {
    const se = sessions.find(x => x.id === k), st = se ? se.start : hs[hs.length - 1].at, en = k === SESSION.id ? Date.now() : (se ? se.end : hs[0].at);
    const head = k ? `${new Date(st).toLocaleDateString('es-ES')} · ${fmtH(st)} → ${k === SESSION.id ? 'ahora' : fmtH(en)}` : 'Anteriores';
    return `<div class="hs"><div class="hsh"><b>${k === SESSION.id ? '● Sesión actual' : 'Sesión'}</b> ${head} · ${hs.length} canci${hs.length === 1 ? 'ón' : 'ones'}<span class="sp"></span><button data-hpl="${k}" title="Crear lista con esta sesión">→ Lista</button><button data-hex="${k}" title="Exportar a texto">⇩</button></div>` +
      hs.map(h => { const t = trackFromRef(h.ref); return `<div class="hi"><span class="h">${fmtH(h.at)}</span><span class="t" title="${fmtDate(h.at)}">${esc(t ? label(t) : h.ref.name)}</span></div>`; }).join('') + '</div>';
  }).join('');
}
const histOf = k => history_.filter(h => (h.s || 0) === k).reverse();
$('#hist').addEventListener('click', e => {
  const a = e.target.closest('[data-hpl]'), b = e.target.closest('[data-hex]');
  if (a) { const hs = histOf(Number(a.dataset.hpl)), seen = new Set(), items = []; hs.forEach(h => { if (!seen.has(h.ref.id)) { seen.add(h.ref.id); items.push({ uid: uid(), ref: h.ref, played: false }); } });
    const p = { id: uid(), name: 'Sesión ' + new Date(hs[0] ? hs[0].at : Date.now()).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }), items }; PLs.push(p); curPL = p.id; savePL(); renderPL(); $('[data-tab="pl"]').click(); toast('Lista creada con la sesión.'); }
  if (b) { const hs = histOf(Number(b.dataset.hex)); const lines = ['Hora;Artista;Título;Archivo'].concat(hs.map(h => { const t = trackFromRef(h.ref); return [fmtDate(h.at), t ? t.artist : '', t ? t.title : h.ref.name, h.ref.path || h.ref.name].join(';'); }));
    saveBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }), `ZAHU-sesion-${new Date(hs[0] ? hs[0].at : Date.now()).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`, [{ name: 'CSV', extensions: ['csv'] }]); }
});
$('#histClear').onclick = () => { if (confirm('¿Borrar todo el historial?')) { history_.length = 0; store.set('history', history_); renderHist(); renderMarks(); } };
$('#histToPl').onclick = () => { const k = SESSION.id; if (!histOf(k).length) return toast('En esta sesión aún no ha sonado nada.'); const btn = document.createElement('button'); btn.dataset.hpl = k; $('#hist').appendChild(btn); btn.click(); btn.remove(); };

/* ---------------- escucha previa (auriculares) y análisis en lote ---------------- */
const prevAudio = new Audio(); let prevId = null;
function previewTrack(t) {
  if (prevId === t.id && !prevAudio.paused) { prevAudio.pause(); prevId = null; paintRows(true); return; }
  if (!available(t)) return toast('Archivo no disponible.');
  prevAudio.src = trackURL(t); prevId = t.id;
  const sink = settings.cueId || settings.outId; if (sink && prevAudio.setSinkId) prevAudio.setSinkId(sink).catch(() => { });
  prevAudio.addEventListener('loadedmetadata', () => { prevAudio.currentTime = Math.min(prevAudio.duration * 0.3, 60); prevAudio.play().catch(() => { }); }, { once: true });
  paintRows(true);
}
prevAudio.addEventListener('pause', () => { if (prevId) { prevId = null; paintRows(true); schedulePL(); } });
let batch = null;
async function analyzeBatch() {
  if (batch) { batch.stop = true; return; }
  let list = Lib.list.filter(t => Lib.selected.has(t.id)); if (list.length < 2) list = Lib.list;
  list = list.filter(t => available(t) && !(meta[t.id] && meta[t.id].bpm != null && meta[t.id].loud != null && meta[t.id].al !== undefined));
  if (!list.length) return toast('Ya están todas analizadas.');
  batch = { stop: false }; $('#btnAnalyze').classList.add('on');
  for (let i = 0; i < list.length && !batch.stop; i++) {
    const t = list[i]; $('#btnAnalyze').textContent = `⏹ ${i + 1}/${list.length}`;
    try {
      if (t.size > 400e6) continue;
      const c = await idb.get(anKey(t)); if (c) applyMetaFrom(t, c); else await analyzeTrackData(t);
      updateRowMeta(t); schedulePL();
    } catch { /* archivo no compatible */ }
  }
  batch = null; $('#btnAnalyze').classList.remove('on'); $('#btnAnalyze').textContent = '⚡ Analizar'; paintRows(true); toast('Análisis terminado.');
}

/* ---------------- editor grande de inicio y final ---------------- */
const CE = { t: null, inP: 0, outP: 0, dur: 0, img: null, auto: null, drag: null };
const parseT = v => { v = String(v).trim().replace(',', '.'); if (!v) return 0; const p = v.split(':').map(Number); if (p.some(isNaN)) return null; return p.reduce((a, b) => a * 60 + b, 0); };
async function openCueEditor(t) {
  if (!available(t)) return toast('Archivo no disponible.');
  const c = cues[t.id] || {};
  Object.assign(CE, { t, inP: c.in || 0, outP: c.out || 0, dur: dur(t), img: null, auto: null, drag: null });
  $('#cueName').textContent = label(t); updCue(); $('#dlgCue').showModal(); cueLoop();
  prevAudio.pause(); prevAudio.src = trackURL(t); prevId = null;
  const sink = settings.cueId || settings.outId; if (sink && prevAudio.setSinkId) prevAudio.setSinkId(sink).catch(() => { });
  try {
    if (t.size > 400e6) return;
    const c = (await idb.get(anKey(t))) || await analyzeTrackData(t); if (CE.t !== t) return;
    CE.dur = c.dur; CE.img = renderWave(c.a.peaks); CE.auto = { in: c.a.start, out: c.a.end }; updCue();
  } catch { }
}
function updCue() { $('#cueIn').value = fmtT(CE.inP); $('#cueOut').value = fmtT(CE.outP || CE.dur); $('#cueLen').textContent = 'Duración: ' + fmtDur(Math.max(0, (CE.outP || CE.dur) - CE.inP)); }
function cueLoop() {
  if (!$('#dlgCue').open) return;
  const cv = $('#cueWave'), g = cv.getContext('2d'), W = cv.width = cv.clientWidth * (devicePixelRatio || 1), H = cv.height = cv.clientHeight * (devicePixelRatio || 1), D = CE.dur || 1, x = t => t / D * W;
  g.fillStyle = '#07090b'; g.fillRect(0, 0, W, H);
  if (CE.img) g.drawImage(CE.img, 0, 0, W, H); else { g.fillStyle = '#7c8796'; g.font = `${H * 0.18}px system-ui`; g.fillText('Analizando la onda…', 12, H / 2); }
  const xi = x(CE.inP), xo = x(CE.outP || D);
  g.fillStyle = 'rgba(5,7,10,.72)'; g.fillRect(0, 0, xi, H); g.fillRect(xo, 0, W - xo, H);
  g.fillStyle = '#35d07f'; g.fillRect(xi - 2, 0, 4, H); g.fillRect(xi, 0, H * 0.18, H * 0.18);
  g.fillStyle = '#ff3b4f'; g.fillRect(xo - 2, 0, 4, H); g.fillRect(xo - H * 0.18, 0, H * 0.18, H * 0.18);
  if (prevAudio.src && !prevAudio.paused) {
    g.fillStyle = '#fff'; g.fillRect(x(prevAudio.currentTime) - 1, 0, 2, H);
    if (CE.stopAt && prevAudio.currentTime >= CE.stopAt) { prevAudio.pause(); CE.stopAt = 0; }
  }
  requestAnimationFrame(cueLoop);
}
{
  const cv = $('#cueWave'), tAt = e => { const b = cv.getBoundingClientRect(); return clamp((e.clientX - b.left) / b.width, 0, 1) * (CE.dur || 0); };
  const nearM = e => { const b = cv.getBoundingClientRect(), px = e.clientX - b.left, D = CE.dur || 1; if (Math.abs(px - CE.inP / D * b.width) < 10) return 'in'; if (Math.abs(px - (CE.outP || D) / D * b.width) < 10) return 'out'; return null; };
  cv.addEventListener('pointerdown', e => { if (!CE.dur) return; CE.drag = nearM(e); if (CE.drag) cv.setPointerCapture(e.pointerId); else { CE.stopAt = 0; prevAudio.currentTime = tAt(e); prevAudio.play().catch(() => { }); } });
  cv.addEventListener('pointermove', e => { if (CE.drag && cv.hasPointerCapture(e.pointerId)) { const t = tAt(e); if (CE.drag === 'in') CE.inP = Math.min(t, (CE.outP || CE.dur) - 1); else { CE.outP = Math.max(t, CE.inP + 1); if (CE.outP >= CE.dur - 0.05) CE.outP = 0; } updCue(); } else cv.style.cursor = nearM(e) ? 'ew-resize' : 'pointer'; });
  cv.addEventListener('pointerup', () => CE.drag = null);
  $('#cueIn').onchange = () => { const v = parseT($('#cueIn').value); if (v != null) CE.inP = clamp(v, 0, (CE.outP || CE.dur) - 1); updCue(); };
  $('#cueOut').onchange = () => { const v = parseT($('#cueOut').value); if (v != null) { CE.outP = clamp(v, CE.inP + 1, CE.dur); if (CE.outP >= CE.dur - 0.05) CE.outP = 0; } updCue(); };
  $('#cuePlayIn').onclick = () => { CE.stopAt = CE.inP + 8; prevAudio.currentTime = CE.inP; prevAudio.play().catch(() => { }); };
  $('#cuePlayOut').onclick = () => { CE.stopAt = CE.outP || CE.dur; prevAudio.currentTime = Math.max(0, (CE.outP || CE.dur) - 8); prevAudio.play().catch(() => { }); };
  $('#cueStop').onclick = () => prevAudio.pause();
  $('#cueAuto').onclick = () => { if (!CE.auto) return toast('Espera a que termine de analizarse.'); CE.inP = CE.auto.in; CE.outP = CE.auto.out < CE.dur - 0.3 ? CE.auto.out : 0; updCue(); };
  $('#cueClear').onclick = () => { CE.inP = 0; CE.outP = 0; updCue(); };
  $('#cueCancel').onclick = () => $('#dlgCue').close();
  $('#cueSave').onclick = () => {
    const t = CE.t, old = cues[t.id] || {};
    cues[t.id] = { in: CE.inP, out: CE.outP && CE.outP < CE.dur - 0.05 ? CE.outP : 0, hot: old.hot || [null, null, null, null] }; saveCues();
    decks.forEach(d => { if (d.track === t) { d.inPt = cues[t.id].in; d.outPt = cues[t.id].out; d.autoCue = false; } });
    schedulePL(); $('#dlgCue').close(); toast('Inicio y final guardados.');
  };
  $('#dlgCue').addEventListener('close', () => { prevAudio.pause(); CE.t = null; });
}
async function saveBlob(blob, name, filters) {
  if (host) { const p = await host.saveDialog(name, filters); if (!p) return; const ok = await host.writeFile(p, await blob.arrayBuffer()); toast(ok ? 'Guardado en ' + p : 'No se pudo guardar.'); if (ok) host.showItem(p); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
let rec = null, recT0 = 0;
function toggleRec() {
  if (rec) { rec.stop(); return; }
  if (ctx.state !== 'running') ctx.resume();
  let stream = recDest.stream, mime = 'audio/webm;codecs=opus';
  let vcv = null;
  if (settings.recVideo) { vcv = document.createElement('canvas'); vcv.width = 1280; vcv.height = 720; stream = new MediaStream([...vcv.captureStream(30).getVideoTracks(), ...recDest.stream.getAudioTracks()]); mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm'; }
  const chunks = [];
  try { rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 256000 }); } catch (e) { return toast('No se puede grabar: ' + e.message); }
  rec.vcv = vcv; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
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
    $('#cueSel').innerHTML = '<option value="">Igual que la salida principal</option>' + outs.filter(d => d.deviceId !== 'default').map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Salida ' + d.deviceId.slice(0, 6))}</option>`).join('');
    $('#outSel').value = settings.outId; $('#inSel').value = settings.inId; $('#cueSel').value = settings.cueId || ''; updateOutName();
  } catch (e) { toast('No se pudieron listar los dispositivos: ' + e.message); }
}
function openSettings() {
  $('#setTrim').checked = settings.autoTrim; $('#setLoop').checked = settings.amLoop; $('#setRecVideo').checked = settings.recVideo; $('#setLrc').checked = settings.lrcBeside;
  $('#setLyrSep').checked = settings.lyrSep !== false; $('#setAiModel').value = settings.aiModel || 'htdemucs_6s'; $('#setAiClean').checked = settings.aiClean !== false;
  $('#setPy').value = settings.py; $('#setWModel').value = settings.wModel; $('#setWLang').value = settings.wLang;
  $('#setAmType').value = settings.amType; $('#setAmDur').value = settings.amDur; $('#setMatch').checked = settings.amMatch; $('#setTempoBack').checked = settings.tempoBack;
  $('#setRange').value = String(settings.defRange || 8); $('#setCurve').value = settings.xfCurve; $('#setDateSrc').value = settings.dateSrc;
  $('#platA').value = settings.platColorA; $('#platB').value = settings.platColorB; $('#nameCol').value = settings.nameColor;
  listDevices(false); $('#dlgSettings').showModal();
}
$$('.stabs button').forEach(b => b.onclick = () => { $$('.stabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.spane').forEach(x => x.classList.toggle('on', x.dataset.st === b.dataset.st)); });
const syncAm = () => { $('#amType').value = settings.amType; $('#amDur').value = settings.amDur; $('#amDurV').textContent = settings.amDur + ' s'; $('#amMatch').checked = settings.amMatch; $('#xfCurve').value = settings.xfCurve; saveSettings(); };
$('#setAmType').onchange = e => { settings.amType = e.target.value; syncAm(); };
$('#setAmDur').onchange = e => { settings.amDur = clamp(Number(e.target.value) || 8, 1, 30); syncAm(); };
$('#setMatch').onchange = e => { settings.amMatch = e.target.checked; syncAm(); };
$('#setTempoBack').onchange = e => { settings.tempoBack = e.target.checked; saveSettings(); };
$('#setRange').onchange = e => { settings.defRange = Number(e.target.value); saveSettings(); };
$('#setCurve').onchange = e => { settings.xfCurve = e.target.value; syncAm(); setXF(XF.v); };
$('#setDateSrc').onchange = e => { settings.dateSrc = e.target.value; saveSettings(); refreshList(); };
$('#platA').oninput = e => { settings.platColorA = e.target.value; saveSettings(); };
$('#platB').oninput = e => { settings.platColorB = e.target.value; saveSettings(); };
$('#nameCol').oninput = e => { settings.nameColor = e.target.value; saveSettings(); };
$('#resetLook').onclick = () => { Object.assign(settings, { colorA: '#2f9bff', colorB: '#ff3d57', platColorA: '#0b0b0b', platColorB: '#0b0b0b', nameColor: '#ffffff', lightOn: true }); saveSettings(); openSettings(); $('#colA').value = settings.colorA; $('#colB').value = settings.colorB; $('#setLight').checked = true; };
// control de la mezcla concreta (se guarda en la canción entrante de la lista)
function updMixCtl() {
  const P = mixPreviewDecks(), it = P && P.ni >= 0 ? pl().items[P.ni] : null, m = (it && it.mix) || {};
  $('#mixType').value = m.type || ''; $('#mixDur').value = m.dur || settings.amDur; $('#mixDurV').textContent = (m.dur || settings.amDur) + ' s';
  $('#mixPrev').classList.toggle('dis', !it);
}
const setMix = () => { const P = mixPreviewDecks(), it = P && P.ni >= 0 ? pl().items[P.ni] : null; if (!it) return toast('La canción entrante tiene que estar en la lista.');
  const t = $('#mixType').value, d = Number($('#mixDur').value); it.mix = t || d !== settings.amDur ? { type: t || undefined, dur: d } : undefined; savePL(); updMixCtl(); renderPL(); };
$('#mixType').onchange = setMix; $('#mixDur').oninput = () => { $('#mixDurV').textContent = $('#mixDur').value + ' s'; }; $('#mixDur').onchange = setMix;
setInterval(() => { if (document.activeElement !== $('#mixDur') && document.activeElement !== $('#mixType')) updMixCtl(); }, 1000);
$('#btnDevices').onclick = () => listDevices(true);
$('#outSel').onchange = e => setOutput(e.target.value);
$('#inSel').onchange = e => { settings.inId = e.target.value; saveSettings(); if (micStream) { toggleMic(); toggleMic(); } };
$('#setTrim').onchange = e => { settings.autoTrim = e.target.checked; saveSettings(); };
$('#setLoop').onchange = e => { settings.amLoop = e.target.checked; saveSettings(); };
$('#setRecVideo').onchange = e => { settings.recVideo = e.target.checked; saveSettings(); };
$('#setLrc').onchange = e => { settings.lrcBeside = e.target.checked; saveSettings(); };
$('#setLyrSep').onchange = e => { settings.lyrSep = e.target.checked; saveSettings(); };
$('#setAiModel').onchange = e => { settings.aiModel = e.target.value; saveSettings(); };
$('#setAiClean').onchange = e => { settings.aiClean = e.target.checked; saveSettings(); };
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
  if (libKey(e, k)) return;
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
    if (d._glide) { const q = (performance.now() - d._glide.t0) / 8000; if (q >= 1) { d._glide = null; d.setTempo(0); } else d.setTempo(d._glide.from * (1 - q)); }
    if (d.playing && d.outPt && d.time >= d.outPt - 0.02 && !(AM.trans && AM.trans.from === d)) {
      d.pause(); d.el.currentTime = d.outPt; onDeckFinished(d);
    }
  }
  automixTick(); agcTick();
}
setInterval(() => { for (const d of decks) if (d.loop && d.playing && d.time >= d.loop.end) d.seek(d.loop.start + (d.time - d.loop.end)); }, 8);
let lastT = performance.now(), frame = 0;
const vuBuf = new Float32Array(1024);
// rendimiento: cuántas veces por segundo se redibuja la interfaz y con qué resolución
const PERF = { alto: { fps: 60, dpr: 2 }, eq: { fps: 30, dpr: 1.5 }, eco: { fps: 20, dpr: 1 } };
const perf = () => PERF[settings.perf] || PERF.eq;
function draw(now) {
  { const P = perf(); if (P.fps < 59 && now - lastT < 1000 / P.fps - 3) { requestAnimationFrame(draw); return; } }
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now; frame++;
  if (!freqData) freqData = new Uint8Array(anF.frequencyBinCount);
  anF.getByteFrequencyData(freqData);
  let b = 0; for (let i = 1; i < 12; i++) b += freqData[i]; bassLevel = bassLevel * 0.8 + (b / 11 / 255) * 0.2;
  for (const d of decks) {
    drawPlatter(d, dt); drawWave(d);
    d.ui.el.textContent = fmtT(d.time); d.ui.rm.textContent = '-' + fmtT(Math.max(0, d.end - d.time) / (d.el.playbackRate || 1));
    const vl = peakOf(d.anL, d.anBuf), vr = peakOf(d.anR, d.anBuf); d._lvl = d._lvl * 0.8 + Math.max(vl, vr) * 0.2; drawVU(d.ui.vu, [vl, vr], true);
    { const pk = Math.max(vl, vr), now2 = performance.now(); if (!d._dbh || pk >= d._dbh.v || now2 - d._dbh.t > 1500) d._dbh = { v: pk, t: now2 }; if (frame % 6 === 0 && d.ui.vdb) { const db = 20 * Math.log10(d._dbh.v || 1e-6), tx = db < -60 ? '-∞ dB' : (db > 0 ? '+' : '') + db.toFixed(1) + ' dB'; if (d.ui.vdb.textContent !== tx) { d.ui.vdb.textContent = tx; d.ui.vdb.classList.toggle('hot', db > -1); } } }
    if (frame % 15 === 0) d.updTitle();
  }
  const rmsDb = an => { an.getFloatTimeDomainData(vuBuf); let s = 0, m = 0; for (let i = 0; i < vuBuf.length; i++) { const v = vuBuf[i]; s += v * v; if (Math.abs(v) > m) m = Math.abs(v); } return [10 * Math.log10(s / vuBuf.length + 1e-12), m]; };
  const [lD, l] = rmsDb(anL), [rD, r] = rmsDb(anR);
  if (l > 0.97) NV.pk[0] = now + 700; if (r > 0.97) NV.pk[1] = now + 700;
  if (!classic()) drawNeedleVU($('#needleVU'), lD, rD, (mComp.reduction || 0) + (limiter.reduction || 0) + (limW ? limGR : 0), dt); drawHVU($('#topVU'), [l, r]); cxFrame(l, r); sumFrame(l, r); stemFrame();
  const engOn = settings.mode === 'music' && settings.musicScreen === 'info' && !karaOnly(); if (frame % 10 === 0) document.body.classList.toggle('eng-off', !engOn);
  const wrap = $('#screenWrap'), dpr = Math.min(perf().dpr === 2 ? 2 : 1, devicePixelRatio || 1), W = Math.round(wrap.clientWidth * dpr), H = Math.round(wrap.clientHeight * dpr);
  if (W && H) {
    paintLayers(MAIN, W, H, false);
    if (engOn) { const ec = $('#eng'); if (ec.width !== W || ec.height !== H) { ec.width = W; ec.height = H; } drawEng(ec.getContext('2d'), W, H); }
  }
  if (rec && rec.vcv) renderScreen(rec.vcv.getContext('2d'), rec.vcv.width, rec.vcv.height);
  if (frame % 3 === 0) drawMixPreview();
  if (frame % Math.round(perf().fps / 2) === 0) {
    const d = new Date(); $('#clock').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const ld = leadDeck(); $('#nowTitle').textContent = ld && ld.track ? `${ld.id} ▸ ${label(ld.track)}` : 'ZAHU DJ';
    if (rec) $('#btnRec').textContent = '● ' + fmtDur((Date.now() - recT0) / 1000);
    $('#agcVal').textContent = !settings.levelOn ? 'Apagado' : natSnd() ? (settings.sound === 'calido' ? 'Cálido' : 'Natural') : `Master ${agcDb >= 0 ? '+' : ''}${agcDb.toFixed(1)} dB`;
    decks.forEach(x => { const p = x.playing; if (p !== x._wasPlaying) { x._wasPlaying = p; x.updButtons(); } });
  }
  requestAnimationFrame(draw);
}

/* ---------------- sesiones con nombre: guardar, abrir, exportar e importar ---------------- */
function snapshot(name) { saveState(); savePL(); return { v: 1, name, at: Date.now(), settings: JSON.parse(JSON.stringify(settings)), state: store.get('state', null), playlists: PLs, curPL, cues }; }
async function saveSession(asNew) {
  let name = settings.sessName;
  if (asNew || !name) { name = await ask('Nombre de la sesión', name || 'Sesión ' + new Date().toLocaleDateString('es-ES')); if (!name) return; }
  settings.sessName = name; const list = (await idb.get('sessions')) || [], snap = snapshot(name);
  const i = list.findIndex(x => x.name === name); if (i >= 0) list[i] = snap; else list.push(snap);
  await idb.set('sessions', list); saveSettings(); updSessBtn();
  const dir = await sesionesDir(); if (dir) await host.writeText(dir + (host.platform === 'win32' ? '\\' : '/') + name.replace(/[\\/:*?"<>|]/g, '') + '.zahu', JSON.stringify(snap));
  toast(`Sesión «${name}» guardada${dir ? ' (también en Documentos/ZAHU DJ/Sesiones)' : ''}.`);
}
function applySnapshot(sn) {
  if (!sn || !sn.settings) return toast('Ese archivo no es una sesión de ZAHU DJ.');
  window.__noSave = true;
  store.set('settings', Object.assign({}, sn.settings, { sessName: sn.name }));
  if (sn.state) store.set('state', sn.state);
  if (sn.playlists) { store.set('playlists', sn.playlists); store.set('curPL', sn.curPL); }
  if (sn.cues) store.set('cues', Object.assign(store.get('cues', {}), sn.cues));
  location.reload();
}
const updSessBtn = () => { $('#btnSess').textContent = '💾 ' + (settings.sessName ? trunc2(settings.sessName, 16) : 'Sesión'); };
const trunc2 = (t, n) => t.length > n ? t.slice(0, n - 1) + '…' : t;
async function sessionMenu(btn) {
  const m = $('#menu'), r = btn.getBoundingClientRect(), list = (await idb.get('sessions')) || [];
  const sdir = await sesionesDir(), files = sdir ? (await host.listFiles(sdir, '.zahu')).filter(f => !list.some(x => x.name + '.zahu' === f.name)) : [];
  m.innerHTML = `<button data-s="save">💾 Guardar sesión${settings.sessName ? ' «' + esc(settings.sessName) + '»' : ''}</button><button data-s="saveas">💾 Guardar como…</button><div class="mh">Abrir sesión</div>` +
    (list.length ? list.slice().reverse().map((x, i) => `<button data-o="${list.length - 1 - i}">📂 ${esc(x.name)} <small class="dim">${new Date(x.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</small></button>`).join('') : '<div class="mh dim">Aún no hay sesiones guardadas</div>') + (files.length ? '<div class="mh">En la carpeta Sesiones</div>' + files.slice(0, 15).map((f, i) => `<button data-f="${i}">📁 ${esc(f.name.replace(/\.zahu$/, ''))} <small class="dim">${new Date(f.mtime).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</small></button>`).join('') : '') +
    `<div class="mh">Archivo</div><button data-s="exp">⇩ Exportar sesión a archivo…</button><button data-s="imp">⇧ Importar sesión de archivo…</button>${list.length ? '<button data-s="del">🗑 Borrar una sesión…</button>' : ''}`;
  m.style.display = 'block'; m.style.left = Math.min(innerWidth - 280, r.left) + 'px'; m.style.top = (r.bottom + 4) + 'px';
  m.onchange = null;
  m.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; m.style.display = 'none';
    if (b.dataset.f) { const f = files[Number(b.dataset.f)]; try { const sn = JSON.parse(await host.readText(f.path)); if (confirm(`¿Abrir la sesión «${sn.name}»?`)) applySnapshot(sn); } catch { toast('No se pudo leer esa sesión.'); } return; }
    if (b.dataset.o) { if (confirm(`¿Abrir la sesión «${list[b.dataset.o].name}»? Se cargarán sus listas, platos y ajustes.`)) applySnapshot(list[b.dataset.o]); return; }
    switch (b.dataset.s) {
      case 'save': return saveSession(false);
      case 'saveas': return saveSession(true);
      case 'exp': { const n = settings.sessName || 'sesion'; return saveBlob(new Blob([JSON.stringify(snapshot(n))], { type: 'application/json' }), n.replace(/[\\/:*?"<>|]/g, '') + '.zahu', [{ name: 'Sesión ZAHU DJ', extensions: ['zahu'] }]); }
      case 'imp': { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.zahu,.json'; inp.onchange = async () => { try { applySnapshot(JSON.parse(await inp.files[0].text())); } catch { toast('No se pudo leer la sesión.'); } }; inp.click(); return; }
      case 'del': { const n = await ask('Nombre de la sesión a borrar', list[list.length - 1].name); if (!n) return; await idb.set('sessions', list.filter(x => x.name !== n)); if (settings.sessName === n) { settings.sessName = ''; saveSettings(); updSessBtn(); } toast('Sesión borrada.'); }
    }
  };
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu') && !e.target.closest('#btnSess')) { const m = $('#menu'); if (m.querySelector('[data-s]')) m.style.display = 'none'; } });

/* ---------------- estado de la sesión: se guarda al cerrar y se recupera al abrir ---------------- */
function saveState() {
  if (window.__noSave || !decks.length || !decks[0].ui) return;
  const st = {
    xf: XF.v, am: { idx: AM.idx },
    decks: decks.map(d => ({ ref: d.track ? trackRef(d.track) : null, t: d.time, plUid: d.plUid, range: d.range, key: d.key, keyLock: d.keyLock,
      k: Object.fromEntries(Object.entries(d.ui.knobs).map(([k, kn]) => [k, kn.get()])), vol: Number(d.ui.vf.value), stems: d.stemVals, clean: d.cleanAmt || 0, mode: d.padMode }))
  };
  store.set('state', st); store.set('meta', meta); saveSettings();
}
addEventListener('beforeunload', saveState); setInterval(saveState, 5000);
async function restoreState() {
  const st = store.get('state', null); if (!st) return;
  setXF(st.xf ?? 0);
  for (let i = 0; i < 2; i++) {
    const d = decks[i], s = st.decks && st.decks[i]; if (!s) continue;
    Object.entries(s.k || {}).forEach(([k, v]) => { if (k !== 'key' && d.ui.knobs[k]) d.ui.knobs[k].set(v); });
    if (s.vol != null) { d.ui.vf.value = s.vol; d.ui.vf.dispatchEvent(new Event('input')); }
    if (s.stems) { Object.assign(d.stemVals, s.stems); d.applyStems(); }
    if (s.clean) d.setClean(s.clean);
    d.setKeyLock(s.keyLock !== false);
    if (s.ref) {
      const t = trackFromRef(s.ref);
      if (available(t)) { const ok = await d.load(t, { plUid: s.plUid }); if (ok) { if (s.t > 0) d.seek(s.t); if (s.key) d.setKey(s.key); } }
    }
  }
  if (st.am && st.am.idx != null) AM.idx = st.am.idx;
}

/* =====================================================================
   ARRANQUE
   ===================================================================== */
async function main() {
  document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><defs><radialGradient id="kBody" cx="45%" cy="35%" r="70%"><stop offset="0" stop-color="#4a4f57"/><stop offset=".6" stop-color="#1e2126"/><stop offset="1" stop-color="#0c0d10"/></radialGradient><radialGradient id="kCap" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#dfe2e6"/><stop offset=".75" stop-color="#9ba1a9"/><stop offset="1" stop-color="#6c7179"/></radialGradient><radialGradient id="kSkirt" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#2a2d33"/><stop offset="1" stop-color="#08090b"/></radialGradient></defs></svg>');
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
  const applyFold = () => { $('#center').classList.toggle('fold', !!settings.mixFold[settings.mode]); $('#btnMixFold').classList.toggle('on', !settings.mixFold[settings.mode]); document.body.classList.toggle('m-music', settings.mode === 'music'); document.body.classList.toggle('m-video', settings.mode === 'video'); if (typeof applyVuFold === 'function') applyVuFold(); if (CX.moved.length) applyVid(); else if (typeof updSum === 'function' && SUM.ph) updSum(); };
  const applyVuFold = () => { if (!settings.vuFold) settings.vuFold = { music: false, video: true }; const f = !!settings.vuFold[settings.mode]; $('#mixer').classList.toggle('vufold', f); $('#btnVuFold').textContent = (f ? '▸' : '▾') + ' VÚMETROS'; };
  $('#btnVuFold').onclick = () => { if (!settings.vuFold) settings.vuFold = { music: false, video: true }; settings.vuFold[settings.mode] = !settings.vuFold[settings.mode]; saveSettings(); applyVuFold(); };
  $('#btnMixFold').onclick = () => { settings.mixFold[settings.mode] = !settings.mixFold[settings.mode]; saveSettings(); applyFold(); };
  const setMode = m => { settings.mode = m; saveSettings(); applyFold(); $$('#modeSw button').forEach(b => b.classList.toggle('on', b.dataset.mode === m)); $('#typeF').value = m === 'video' ? 'video' : 'all'; refreshList(); };
  $$('#modeSw button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $$('#modeSw button').forEach(b => b.classList.toggle('on', b.dataset.mode === settings.mode)); applyFold();
  $('#lyrOn').checked = settings.lyricsOn; $('#lyrOn').onchange = e => { settings.lyricsOn = e.target.checked; saveSettings(); };
  $('#btnDetach').onclick = () => outWin && !outWin.closed ? dockVideo() : detachVideo(); $('#btnDock').onclick = dockVideo;
  $('#btnSettings').onclick = openSettings; $('#btnRec').onclick = toggleRec;
  $('#btnFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => { });
  $('#btnAddFolder').onclick = addFolders; $('#btnAddFiles').onclick = addFiles; $('#btnRescan').onclick = () => { if (host) scanAll(); else toast('En el navegador vuelve a añadir la carpeta.'); };
  // automix
  $('#amOn').onclick = () => setAuto(!AM.on);
  $('#amType').value = settings.amType; $('#amType').onchange = e => { settings.amType = e.target.value; saveSettings(); };
  $('#amOn').title = 'Mezcla automática de la lista. Abajo verás la próxima mezcla: arrastra para decidir dónde sale y dónde entra.';
  $('#amDur').value = settings.amDur; $('#amDurV').textContent = settings.amDur + ' s';
  $('#amDur').oninput = e => { settings.amDur = Number(e.target.value); $('#amDurV').textContent = settings.amDur + ' s'; saveSettings(); };
  $('#amMatch').checked = settings.amMatch; $('#amMatch').onchange = e => { settings.amMatch = e.target.checked; saveSettings(); };
  $('#plPlay').onclick = playPause; $('#plNext').onclick = mixNext; $('#plPrev').onclick = mixPrev;
  $$('.tabs button').forEach(b => b.onclick = () => { $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab)); });
  MAIN = { bg: $('#screen'), fg: $('#fg'), logo: $('#msgLogo'), v: [decks[0].el, decks[1].el], op: [-1, -1] };
  makeKnob($('#kGlobal'), { label: 'GANANCIA', tip: 'Ganancia general para todas las canciones (−15 a +15 dB)', min: -15, max: 15, def: 0, value: settings.globalGain, bip: true, fmt: v => (v > 0 ? '+' : '') + v.toFixed(1) + 'dB', onChange: v => { setGlobalGain(v); saveSettings(); } });
  makeKnob($('#kComp'), { label: 'COMPRESOR', tip: 'Compresor del master: cuanto más alto, más comprimido y uniforme', min: 0, max: 100, def: 0, value: settings.compAmt, fmt: v => Math.round(v) + '%', onChange: v => { setComp(v); saveSettings(); } });
  makeKnob($('#kLimit'), { label: 'LIMITADOR', tip: 'Techo del limitador del master', min: -6, max: -0.1, def: -0.8, value: settings.limitCeil, fmt: v => v.toFixed(1) + 'dB', onChange: v => { setLimit(v); saveSettings(); } });
  new ResizeObserver(() => { const c = $('#needleVU'), dp = devicePixelRatio || 1; c.width = Math.round(c.clientWidth * dp); c.height = Math.round(c.clientHeight * dp); }).observe($('#needleVU'));
  $('#btnPlug').onclick = () => { renderRack(); $('#dlgPlug').show(); };
  $('#plugClose').onclick = () => $('#dlgPlug').close();
  $('#plugReset').onclick = () => { settings.rack = settings.rack.map(() => ({ type: 'none', on: true, p: [] })); saveSettings(); buildRack(); renderRack(); updPlugBtn(); };
  updPlugBtn();
  $('#btnSess').onclick = e => sessionMenu(e.currentTarget); updSessBtn();
  $('#setPlat').value = settings.platStyle; $('#setPlat').onchange = e => { settings.platStyle = e.target.value; saveSettings(); applyPlatClass(); decks.forEach(d => { d._platKey = null; d._phi = null; d.sizePlat && d.sizePlat(); }); };
  // divisor entre la mesa y la biblioteca (arrastrable, se recuerda)
  const applySplit = () => document.body.style.setProperty('--sf', clamp(settings.stageFrac, 0.35, 0.8).toFixed(3));
  applySplit();
  { const sp = $('#split'); let y0 = 0, f0 = 0;
    sp.addEventListener('pointerdown', e => { sp.setPointerCapture(e.pointerId); y0 = e.clientY; f0 = settings.stageFrac; });
    sp.addEventListener('pointermove', e => { if (!sp.hasPointerCapture(e.pointerId)) return; settings.stageFrac = clamp(f0 + (e.clientY - y0) / (innerHeight - 48), 0.35, 0.8); applySplit(); });
    sp.addEventListener('pointerup', () => saveSettings()); sp.addEventListener('dblclick', () => { settings.stageFrac = 0.66; applySplit(); saveSettings(); }); }
  // logo para el texto en pantalla
  msgLogoURL = (await idb.get('msglogo')) || null;
  $('#msgLogoFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 8e6) return toast('El logo es demasiado grande (máx. 8 MB).');
    msgLogoURL = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }); idb.set('msglogo', msgLogoURL); settings.msg.showLogo = true; $('#msgShowLogo').checked = true; saveSettings(); $('#msgLogoPrev').src = msgLogoURL; };
  $('#msgLogoDel').onclick = () => { msgLogoURL = null; idb.set('msglogo', null); $('#msgLogoPrev').removeAttribute('src'); };
  if (msgLogoURL) $('#msgLogoPrev').src = msgLogoURL;
  $('#msgShowLogo').checked = !!settings.msg.showLogo; $('#msgShowLogo').onchange = e => { settings.msg.showLogo = e.target.checked; saveSettings(); };
  $('#msgLogoPos').value = settings.msg.logoPos || 'tr'; $('#msgLogoPos').onchange = e => { settings.msg.logoPos = e.target.value; saveSettings(); };
  $('#msgLogoSize').value = settings.msg.logoSize || 18; $('#msgLogoSize').oninput = e => { settings.msg.logoSize = Number(e.target.value); saveSettings(); };
  // las canciones reproducidas vuelven a su color original al abrir (sesión nueva)
  PLs.forEach(p0 => p0.items.forEach(it => it.played = false)); savePL(); countPlays();
  // ecualizador del master
  [['kMLo', 'lo', 'GRAVES'], ['kMMid', 'mid', 'MEDIOS'], ['kMHi', 'hi', 'AGUDOS']].forEach(([id, b, lb]) => makeKnob($('#' + id), { label: lb, min: 0, max: 200, def: 100, value: settings.master[b], bip: true, fmt: v => Math.round(v) + '%', onChange: v => { settings.master[b] = v; saveSettings(); mEq[b].gain.setTargetAtTime(pctToDb(v), ctx.currentTime, 0.02); } }));
  $('#mastSel').value = settings.masterPreset; $('#mastSel').onchange = e => setMastering(e.target.value);
  const SND = { natural: 'Natural (alta fidelidad)', calido: 'Cálido y dulce (natural con un toque cálido, sin brillo áspero)', estable: 'Volumen estable', club: 'Club' };
  const setSound = (v, silent) => { settings.sound = v; if (v === 'club') { setMastering('club', true); $('#mastSel').value = 'club'; } else if (!silent && settings.masterPreset === 'club') { setMastering('off', true); $('#mastSel').value = 'off'; } saveSettings(); decks.forEach(d => d.applyNorm()); applyWarm(); $('#sndSel').value = v; if (!silent) toast('Sonido: ' + SND[v] + (v === 'natural' || v === 'calido' ? ' — sin compresión, solo igualado de volumen entre canciones.' : '.')); };
  $('#sndSel').onchange = e => setSound(e.target.value); setSound(settings.sound in SND ? settings.sound : 'natural', true);
  const updLevel = () => { $('#btnLevel').classList.toggle('on', settings.levelOn); decks.forEach(d => d.applyNorm()); };
  $('#btnLevel').onclick = () => { settings.levelOn = !settings.levelOn; saveSettings(); updLevel(); toast(settings.levelOn ? 'Volumen igualado y estable activado.' : 'Volumen igualado desactivado.'); };
  updLevel();
  // tono común
  const ks = $('#keySel'), order = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];
  ks.innerHTML = '<option value="">🎼 Tono libre</option><option value="match">🎼 Igual al otro plato</option>' +
    order.map(pc => [`<option value="${pc}:M">🎼 Todas en ${keyName(pc, false)}</option>`, `<option value="${(pc + 9) % 12}:m">🎼 Todas en ${keyName((pc + 9) % 12, true)}</option>`].join('')).join('');
  ks.value = settings.keyTarget; ks.onchange = () => { settings.keyTarget = ks.value; saveSettings(); decks.forEach(d => applyKeyTarget(d, true)); };
  // ajuste del vídeo
  $('#fitSel').value = settings.vfit; $('#fitSel').onchange = e => { settings.vfit = e.target.value; saveSettings(); };
  // texto en pantalla
  const M = settings.msg, syncMsg = () => { M.text = $('#msgText').value; M.target = $('#msgTarget').value; M.pos = $('#msgPos').value; M.size = Number($('#msgSize').value); M.color = $('#msgColor').value; M.scroll = $('#msgScroll').checked; M.box = $('#msgBox').checked; saveSettings(); };
  $('#msgText').value = M.text; $('#msgTarget').value = M.target; $('#msgPos').value = M.pos; $('#msgSize').value = M.size; $('#msgColor').value = M.color; $('#msgScroll').checked = M.scroll; $('#msgBox').checked = M.box;
  $$('#dlgMsg textarea, #dlgMsg select, #dlgMsg input').forEach(el => el.addEventListener('input', syncMsg));
  const updMsgBtn = () => $('#btnMsg').classList.toggle('on', M.show && !!M.text.trim());
  $('#btnMsg').onclick = () => $('#dlgMsg').show();
  $('#msgShow').onclick = () => { syncMsg(); M.show = true; saveSettings(); updMsgBtn(); };
  $('#msgHide').onclick = () => { M.show = false; saveSettings(); updMsgBtn(); };
  $('#msgClose').onclick = () => $('#dlgMsg').close();
  updMsgBtn();
  // luces y auriculares
  $('#setLight').checked = settings.lightOn; $('#setLight').onchange = e => { settings.lightOn = e.target.checked; saveSettings(); };
  $('#colA').value = settings.colorA; $('#colB').value = settings.colorB;
  $('#colA').oninput = e => { settings.colorA = e.target.value; saveSettings(); }; $('#colB').oninput = e => { settings.colorB = e.target.value; saveSettings(); };
  $('#cueSel').onchange = e => { settings.cueId = e.target.value; saveSettings(); phApply(); };
  $('#btnAnalyze').onclick = analyzeBatch;
  $('#btnAiInstall').onclick = async () => {
    if (!host || !host.aiInstall) { $('#aiStatus').textContent = 'Solo en la app de escritorio.'; return; }
    const job = 'ins' + uid(); aiJobs[job] = { status: h => $('#aiStatus').innerHTML = h };
    $('#aiStatus').textContent = 'Instalando… puede tardar 5–15 minutos (descarga unos 2 GB).';
    try { const py = await host.aiInstall(settings.py, job); settings.py = py; saveSettings(); $('#setPy').value = py; $('#aiStatus').textContent = '✅ IA instalada. Ya puedes usar ✂ IA y la transcripción de letras.'; }
    catch (e) { $('#aiStatus').textContent = '❌ ' + shortErr(e) + ' (revisa que Python 3.10–3.12 y ffmpeg estén instalados: ver LEEME).'; }
    delete aiJobs[job];
  };
  renderPads(); renderHist(); renderPL(); renderTree(); renderHead(); refreshList();
  if (host) {
    const cached = await idb.get('trees');
    if (cached) { Lib.folders.forEach(f => { if (cached[f]) { Lib.trees[f] = cached[f]; regTree(cached[f]); } }); renderTree(); refreshList(); }
    setTimeout(scanAll, cached ? 2500 : 0);
  }
  initClassic(); initUI15(); initSys15(); initSel15(); initAud15(); loadKaraFont(); loadKaraBg();
  if (host && host.appVersion) {
    host.appVersion().then(v => $('#appVer').textContent = v);
    $('#btnUpd').onclick = () => host.checkUpdates();
    host.onUpdateProgress(({ pct, ver, done }) => { const now = Date.now(); if (done) toast(`Actualización ${ver} descargada.`); else if (pct === 0 || now - (window.__updT || 0) > 1500) { window.__updT = now; toast(`Descargando ZAHU DJ ${ver}… ${pct}%`, 1800); } });
  } else { $('#appVer').textContent = '(navegador)'; $('#btnUpd').onclick = () => toast('Las actualizaciones automáticas funcionan en la app instalada.'); }
  await restoreState();
  if (!host) toast('Modo navegador: usa ＋ Carpeta o arrastra archivos. Para todas las funciones, instala la app.', 6000);
  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) listDevices(false);
  setInterval(logicTick, 40);
  requestAnimationFrame(draw);
}
/* =====================================================================
   INTERFAZ CLÁSICA: dos giradiscos, mesa de mezclas tipo club,
   onda general arriba y ventana de vídeo que se muestra u oculta
   ===================================================================== */
const CX = { moved: [], zoom: 8, fx: null, ph: null, warnPh: false };
const classic = () => settings.skin === 'classic';
function moveToSlots(on) {
  if (!CX.moved.length) {
    $$('#djm [data-slot]').forEach(slot => { const n = $(slot.dataset.slot); if (!n) return; const ph = document.createComment('zahu'); n.parentNode.insertBefore(ph, n); CX.moved.push({ n, ph, slot }); });
    const sb = $('#vidBox .sbar'), ph = document.createComment('zahu'); sb.parentNode.insertBefore(ph, sb); CX.moved.push({ n: sb, ph, slot: $('#sbarSlot') });
  }
  CX.moved.forEach(m => { if (on) { if (m.n.parentNode !== m.slot) m.slot.appendChild(m.n); } else if (m.ph.nextSibling !== m.n) m.ph.parentNode.insertBefore(m.n, m.ph.nextSibling); });
}
function applySkin() {
  const cl = classic();
  document.body.classList.toggle('skin-classic', cl);
  moveToSlots(cl);
  $('#btnSkin').textContent = cl ? '🎛 Moderna' : '🎛 Clásica';
  $('#btnSkin').title = cl ? 'Volver a la interfaz moderna' : 'Interfaz clásica: giradiscos, mesa de mezclas y vídeo en ventana';
  if (!cl) ['left', 'top', 'width', 'height'].forEach(k => $('#vidBox').style[k] = '');
  applyVid();
  decks.forEach(d => { d._platKey = null; d._lblKey = null; });
  if ($('#setSkin')) $('#setSkin').value = settings.skin;
}
// vista del centro en la clásica: 'mixer' (mesa), 'video' (vídeo dentro del recuadro + master resumido) o 'float' (ventana flotante)
const cxView = () => { if (typeof settings.cxView !== 'object' || !settings.cxView) settings.cxView = { music: 'mixer', video: 'video' }; return settings.cxView[settings.mode] || 'mixer'; };
const vidOn = () => cxView() !== 'mixer';
function applyVid() {
  const cl = classic(), v = cxView();
  document.body.classList.toggle('vid-off', cl && v === 'mixer');
  document.body.classList.toggle('cxv-video', cl && v === 'video');
  document.body.classList.toggle('cxv-float', cl && v === 'float');
  $('#btnVid').classList.toggle('on', v !== 'mixer'); $('#btnVid').textContent = v === 'mixer' ? '📺 VÍDEO' : '🎚 MESA';
  $('#btnVid').title = v === 'mixer' ? 'Ver el vídeo en el recuadro central (con el master resumido abajo)' : 'Volver a ver la mesa de mezclas en el centro';
  if (cl && v === 'float') placeVidBox(); else ['left', 'top', 'width', 'height'].forEach(k => $('#vidBox').style[k] = '');
  if (typeof updSum === 'function') updSum();
}
function placeVidBox(big) {
  const b = big ? { w: innerWidth * 0.62, h: innerHeight * 0.62, x: innerWidth * 0.19, y: 60 } : (settings.vidBox || {}), W = innerWidth, H = innerHeight;
  const w = clamp(b.w || 520, 260, W - 10), h = clamp(b.h || 330, 170, H - 50);
  const x = clamp(b.x ?? (W - w) / 2, 0, W - w), y = clamp(b.y ?? 96, 42, H - 40);
  Object.assign($('#vidBox').style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}
function saveVidBox() { const r = $('#vidBox').getBoundingClientRect(); settings.vidBox = { x: r.left, y: r.top, w: r.width, h: r.height }; saveSettings(); }
function setVidShow(on, view) { cxView(); settings.cxView[settings.mode] = on ? (view || 'video') : 'mixer'; saveSettings(); applyVid(); }

/* ---- efectos del plato ---- */
function deckFx(d, type, on) {
  const r = d.ui.root, btn = $('.dfxon', r);
  if (!on) {
    const t = d._fx; d._fx = null; btn.classList.remove('on');
    if (t === 'echo') d.setEcho(false);
    if (t === 'flanger' && d.fl) { d.fl.wet.gain.setTargetAtTime(0, ctx.currentTime, 0.05); d.fl.fb.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
    if (t === 'sweep') { clearInterval(d._sw); d.setFilter(0); }
    if (t === 'roll') d.endRoll();
    return;
  }
  if (d._fx) deckFx(d, d._fx, false);
  if (!d.track) return toast('Carga primero una canción en el plato ' + d.id + '.');
  d._fx = type; btn.classList.add('on');
  if (type === 'echo') d.setEcho(true);
  else if (type === 'flanger') {
    if (!d.fl) {
      const dl = ctx.createDelay(0.05), osc = ctx.createOscillator(), og = ctx.createGain(), fb = ctx.createGain(), wet = ctx.createGain();
      dl.delayTime.value = 0.004; osc.frequency.value = 0.25; og.gain.value = 0.0028; fb.gain.value = 0; wet.gain.value = 0;
      osc.connect(og); og.connect(dl.delayTime); osc.start();
      d.hp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(d.vol);
      d.fl = { dl, osc, fb, wet };
    }
    d.fl.wet.gain.setTargetAtTime(0.75, ctx.currentTime, 0.05); d.fl.fb.gain.setTargetAtTime(0.55, ctx.currentTime, 0.05);
  } else if (type === 'sweep') {
    const t0 = performance.now();
    d._sw = setInterval(() => { const per = d.beatLen() * 8 * 1000, ph = ((performance.now() - t0) % per) / per; d.setFilter(-0.12 - 0.62 * (0.5 - 0.5 * Math.cos(ph * 2 * Math.PI))); }, 30);
  } else if (type === 'roll') {
    if (!d.playing) { deckFx(d, 'roll', false); return toast('La repetición funciona con el plato sonando.'); }
    d.startRoll(0.5);
  } else if (type === 'brake') {
    if (!d.playing) { d._fx = null; btn.classList.remove('on'); return; }
    const r0 = d.el.playbackRate, t0 = performance.now(), lock = d.el.preservesPitch; d.el.preservesPitch = false;
    const step = () => {
      const q = (performance.now() - t0) / 1400;
      if (q >= 1 || !d.playing) { d.pause(); d.el.preservesPitch = lock; d.applyRate(); d._fx = null; btn.classList.remove('on'); return; }
      d.el.playbackRate = Math.max(0.0625, r0 * (1 - q) * (1 - q)); requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/* ---- unidad de efectos de la mesa (canal 1, canal 2 o master) ---- */
const FX_TIMES = [[1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 2, '1/2'], [3 / 4, '3/4'], [1, '1'], [2, '2']];
function buildFxUnit() {
  const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const F = CX.fx = { in: g(0), out: g(1), tap: { A: g(0), B: g(0), M: g(0) } };
  decks[0].vol.connect(F.tap.A); decks[1].vol.connect(F.tap.B); globalG.connect(F.tap.M);
  Object.values(F.tap).forEach(t => t.connect(F.in));
  F.dl = ctx.createDelay(4); F.fb = g(0.45); F.lp = biq('lowpass', 8000); F.ew = g(0);
  F.in.connect(F.dl); F.dl.connect(F.lp); F.lp.connect(F.fb); F.fb.connect(F.dl); F.lp.connect(F.ew);
  F.cv = ctx.createConvolver(); F.cv.buffer = makeIR(2.4); F.rw = g(0); F.in.connect(F.cv); F.cv.connect(F.rw);
  F.fd = ctx.createDelay(0.05); F.fd.delayTime.value = 0.004; F.osc = ctx.createOscillator(); F.og = g(0.0028); F.ffb = g(0.55); F.fw = g(0);
  F.osc.frequency.value = 0.25; F.osc.connect(F.og); F.og.connect(F.fd.delayTime); F.osc.start();
  F.in.connect(F.fd); F.fd.connect(F.ffb); F.ffb.connect(F.fd); F.fd.connect(F.fw);
  [F.ew, F.rw, F.fw].forEach(n => n.connect(F.out)); F.out.connect(rackIn);
  F.on = false; fxApply();
}
function fxApply() {
  const F = CX.fx; if (!F) return; const s = settings.fx, now = ctx.currentTime;
  const ld = leadPlaying() || decks[0], beat = ld && ld.bpm ? 60 / ld.bpm : 0.5, mult = FX_TIMES[clamp(Math.round(s.time), 0, 5)][0], dep = s.depth / 100;
  Object.entries(F.tap).forEach(([k, t]) => t.gain.setTargetAtTime(k === s.ch ? 1 : 0, now, 0.02));
  F.in.gain.setTargetAtTime(F.on ? 1 : 0, now, 0.01);
  F.dl.delayTime.setTargetAtTime(clamp(beat * mult * (s.type === 'dub' ? 1.5 : 1), 0.02, 3.9), now, 0.05);
  F.fb.gain.setTargetAtTime(s.type === 'dub' ? 0.72 : 0.45, now, 0.05); F.lp.frequency.setTargetAtTime(s.type === 'dub' ? 2200 : 8000, now, 0.05);
  F.osc.frequency.setTargetAtTime(clamp(1 / (beat * mult * 16), 0.05, 4), now, 0.1);
  F.ew.gain.setTargetAtTime(s.type === 'echo' || s.type === 'dub' ? dep : 0, now, 0.03);
  F.rw.gain.setTargetAtTime(s.type === 'reverb' ? dep * 0.9 : 0, now, 0.03);
  F.fw.gain.setTargetAtTime(s.type === 'flanger' ? dep : 0, now, 0.03);
  if (s.type === 'reverb' && F._irLen !== mult) { F._irLen = mult; F.cv.buffer = makeIR(1.2 + mult * 2); }
  $('#fxOn').classList.toggle('on', F.on);
}

/* ---- auriculares: CUE por canal + mezcla con el master ---- */
function initPhones() {
  const P = CX.ph = { cue: ctx.createGain(), mst: ctx.createGain(), lvl: ctx.createGain(), dest: ctx.createMediaStreamDestination() };
  P.cue.connect(P.lvl); P.mst.connect(P.lvl); P.lvl.connect(P.dest); limiter.connect(P.mst);
  decks.forEach(d => { d.pfl = ctx.createGain(); d.pfl.gain.value = 0; d.hp.connect(d.pfl); d.pfl.connect(P.cue); d.pflOn = false; });
  P.audio = new Audio(); P.audio.srcObject = P.dest.stream;
  phApply();
}
const phDevice = () => settings.cueId && settings.cueId !== settings.outId;
function phApply() {
  const P = CX.ph; if (!P) return; const now = ctx.currentTime, m = settings.phMix / 100;
  P.cue.gain.setTargetAtTime(Math.cos(m * Math.PI / 2), now, 0.02); P.mst.gain.setTargetAtTime(Math.sin(m * Math.PI / 2), now, 0.02);
  P.lvl.gain.setTargetAtTime(Math.pow(settings.phLvl / 100, 2) * 1.2, now, 0.02);
  decks.forEach(d => { d.pfl.gain.setTargetAtTime(d.pflOn ? 1 : 0, now, 0.02); const b = $('#pfl' + d.id); if (b) b.classList.toggle('on', d.pflOn); });
  const want = !!phDevice();
  if (want && P.audio.setSinkId) {
    if (P.sink !== settings.cueId) { P.sink = settings.cueId; P.audio.setSinkId(settings.cueId).catch(() => { }); }
    if (P.audio.paused) P.audio.play().catch(() => { });
  } else if (!P.audio.paused) P.audio.pause();
}

/* ---- onda general (arriba) ---- */

/* ---- onda real a partir de los picos analizados (sin estirar una imagen) ---- */
function peakNorm(d) {
  const P = d.analysis.peaks; if (d._pn && d._pn.P === P) return d._pn;
  let top = 1e-4, bl = 1e-6, bm = 1e-6, bh = 1e-6; for (const p of P) { if (p.mx > top) top = p.mx; if (-p.mn > top) top = -p.mn; if (p.lo > bl) bl = p.lo; if (p.md > bm) bm = p.md; if (p.hi > bh) bh = p.hi; }
  return (d._pn = { P, top, bl, bm, bh });
}
function drawPeaks(g, d, x0, y, W, h, t0, span) {
  if (!d.analysis || !d.analysis.peaks || !d.duration) return false;
  const N = peakNorm(d), P = N.P, n = P.length, D = d.duration, mid = y + h / 2, sc = h / 2 * 0.94 / N.top, step = Math.max(1, Math.round(W / 900));
  for (let x = 0; x < W; x += step) {
    const ta = t0 + x / W * span, tb = t0 + (x + step) / W * span; if (tb < 0 || ta > D) continue;
    let i0 = Math.max(0, Math.floor(ta / D * n)), i1 = Math.min(n - 1, Math.floor(tb / D * n)); if (i1 < i0) i1 = i0;
    let mx = 0, mn = 0, rms = 0, lo = 0, md = 0, hi = 0, k = 0;
    for (let i = i0; i <= i1; i++) { const p = P[i]; if (p.mx > mx) mx = p.mx; if (p.mn < mn) mn = p.mn; rms += p.rms; lo += p.lo; md += p.md; hi += p.hi; k++; }
    rms /= k; const l = lo / k / N.bl, m = md / k / N.bm, hh = hi / k / N.bh, s = l + m + hh + 1e-6;
    const R = (255 * l + 60 * m + 70 * hh) / s, G = (50 * l + 210 * m + 170 * hh) / s, B = (60 * l + 80 * m + 255 * hh) / s;
    g.fillStyle = `rgba(${R | 0},${G | 0},${B | 0},.62)`; g.fillRect(x0 + x, mid - mx * sc, step, (mx - mn) * sc);
    g.fillStyle = `rgb(${Math.min(255, R + 70) | 0},${Math.min(255, G + 70) | 0},${Math.min(255, B + 70) | 0})`; g.fillRect(x0 + x, mid - rms * sc, step, rms * 2 * sc);
    if (mx >= 0.985 || mn <= -0.985) { g.fillStyle = '#ff2a3d'; g.fillRect(x0 + x, y, step, 3); g.fillRect(x0 + x, y + h - 3, step, 3); }
  }
  return true;
}
function drawScrollWave(g, d, x0, y, W, h, span) {
  const col = d.side ? settings.colorB : settings.colorA;
  const bg = g.createLinearGradient(0, y, 0, y + h); bg.addColorStop(0, '#04122b'); bg.addColorStop(0.5, '#061c40'); bg.addColorStop(1, '#04122b');
  g.fillStyle = bg; g.fillRect(x0, y, W, h);
  g.fillStyle = 'rgba(80,150,255,.18)'; g.fillRect(x0, y + h / 2, W, 1);
  if (d.waveImg && d.duration) {
    const img = d.waveImg, D = d.duration, t0 = d.time - span / 2, a = Math.max(0, t0), b = Math.min(D, t0 + span);
    if (b > a) g.drawImage(img, a / D * img.width, 0, (b - a) / D * img.width, img.height, x0 + (a - t0) / span * W, y + 2, (b - a) / span * W, h - 4);
    const xs = t => x0 + (t - t0) / span * W;
    g.fillStyle = 'rgba(2,8,20,.7)'; if (d.inPt > t0) g.fillRect(x0, y, xs(d.inPt) - x0, h); if (d.end < t0 + span) g.fillRect(xs(d.end), y, x0 + W - xs(d.end), h);
    if (d.analysis && d.analysis.bpm) {
      const bl = 60 / d.analysis.bpm; let i = Math.ceil((t0 - d.inPt) / bl);
      for (let t = d.inPt + i * bl; t < t0 + span; t += bl, i++) { const bar = ((i % 4) + 4) % 4 === 0; g.fillStyle = bar ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.2)'; g.fillRect(xs(t), y + h - (bar ? 9 : 5), bar ? 2 : 1, bar ? 9 : 5); }
    }
    if (d.loop) { g.fillStyle = 'rgba(53,208,127,.25)'; g.fillRect(xs(d.loop.start), y, xs(d.loop.end) - xs(d.loop.start), h); }
    d.hot.forEach((t, i) => { if (t == null) return; const xx = xs(t); if (xx < x0 || xx > x0 + W) return; g.fillStyle = col; g.fillRect(xx - 1, y, 2, h); g.font = `700 ${Math.round(h * 0.22)}px system-ui`; g.fillText(String(i + 1), xx + 3, y + h * 0.25); });
  }
  g.fillStyle = col; g.font = `800 ${Math.round(h * 0.26)}px system-ui`; g.fillText(d.id, x0 + 6, y + h * 0.32);
}
function drawOvw() {
  const cv = $('#ovwCv'), dpr = devicePixelRatio || 1, W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (!W || !H) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'), h = Math.floor(H / 2);
  drawScrollWave(g, decks[0], 0, 0, W, h - 1, CX.zoom); drawScrollWave(g, decks[1], 0, h + 1, W, H - h - 1, CX.zoom);
  g.fillStyle = '#000'; g.fillRect(0, h - 1, W, 2);
  g.save(); g.shadowColor = '#35d07f'; g.shadowBlur = 8; g.fillStyle = '#7dffb6'; g.fillRect(W / 2 - 1, 0, 2, H); g.restore();
}

/* ---- dibujo y textos de la interfaz clásica (desde el bucle principal) ---- */
function cxFrame(l, r) {
  if (!classic()) return;
  drawOvw();
  const mv = $('#mVU'); if (mv.clientHeight) { const dp = devicePixelRatio || 1, w = Math.round(mv.clientWidth * dp), hh = Math.round(mv.clientHeight * dp); if (mv.width !== w || mv.height !== hh) { mv.width = w; mv.height = hh; } drawVU(mv, [l, r]); }
  if (frame % 4) return;
  for (const d of decks) {
    const R = d.ui.root, k = d.analysis && d.analysis.key, set = (s, v) => { const e = $(s, R); if (e.textContent !== v) e.textContent = v; };
    set('.l-el', fmtT(d.time)); set('.l-rm', '-' + fmtT(Math.max(0, d.end - d.time) / (d.el.playbackRate || 1)));
    set('.l-cu', d.hot[0] != null ? fmtT(d.hot[0]).slice(0, 7) : '--:--');
    const lv = 20 * Math.log10(d._lvl || 1e-6); set('.l-lv', lv < -60 ? '-∞' : lv.toFixed(1));
    const gn = d.ui.knobs.gain.get(); set('.l-gn', (gn > 0 ? '+' : '') + gn.toFixed(1));
    set('.l-ky', k ? keyName(k.pc + d.key, k.minor).split(' ·')[0] + (d.key ? ` (${d.key > 0 ? '+' : ''}${d.key})` : '') : (d.key ? (d.key > 0 ? '+' : '') + d.key : '0'));
    const bp = $('#bpm' + d.id), bt = d.bpm ? d.bpm.toFixed(1) : '---.-'; if (bp.textContent !== bt) bp.textContent = bt;
    $$('.loops [data-lb]', R).forEach(b => b.classList.toggle('on', !!(d.loop && d.loop.beats === Number(b.dataset.lb))));
    $('.lout', R).classList.toggle('on', !!(d.loop && d.loop.beats === 'm')); $('.lin', R).classList.toggle('on', d._lin != null && !d.loop);
    $$('.hc4', R).forEach((b, i) => b.classList.toggle('set', d.hot[i] != null));
  }
  $('#cxMic').classList.toggle('on', $('#btnMic').classList.contains('on')); $('#cxTalk').classList.toggle('on', $('#btnTalk').classList.contains('on'));
}

function initClassic() {
  buildFxUnit(); initPhones();
  if (!settings.fx) settings.fx = { type: 'echo', ch: 'M', time: 3, depth: 50 };
  // platos: bucles, cues, efectos y ganancia
  decks.forEach(d => {
    const r = d.ui.root;
    $$('.loops [data-lb]', r).forEach(b => b.onclick = () => { if (!d.track) return; d._lin = null; d.toggleLoop(Number(b.dataset.lb)); });
    $('.lin', r).onclick = () => { if (!d.track) return; d._lin = d.time; d.loop = null; d.updHot(); };
    $('.lout', r).onclick = () => { if (d._lin == null || d.time <= d._lin + 0.03) return toast('Pulsa IN en el punto donde empieza el bucle y luego OUT donde acaba.'); d.loop = { start: d._lin, end: d.time, beats: 'm' }; d._lin = null; d.seek(d.loop.start); d.updHot(); };
    $('.lex', r).onclick = () => { d.loop = null; d._lin = null; d.updHot(); };
    $$('.hc4', r).forEach((b, i) => { b.addEventListener('pointerdown', e => { if (e.button === 0) d.hotcue(i, e.shiftKey); }); b.oncontextmenu = e => { e.preventDefault(); d.hotcue(i, true); }; });
    const sel = $('.dfx', r); sel.onchange = () => { if (d._fx) deckFx(d, sel.value, true); };
    $('.dfxon', r).onclick = () => deckFx(d, sel.value, !d._fx || d._fx !== sel.value);
    $('#pfl' + d.id).onclick = () => { d.pflOn = !d.pflOn; phApply(); if (d.pflOn && !phDevice() && !CX.warnPh) { CX.warnPh = true; toast('Para escuchar por auriculares, elige su salida en Ajustes → Audio → Auriculares (debe ser distinta de la salida principal).', 7000); } };
  });
  // mesa
  makeKnob($('#kPhMix'), { label: 'CUE ↔ MASTER', tip: 'Qué oyes por los auriculares: los canales con CUE, el master o una mezcla', min: 0, max: 100, def: 50, value: settings.phMix, fmt: v => v < 5 ? 'CUE' : v > 95 ? 'MASTER' : Math.round(v) + '%', onChange: v => { settings.phMix = v; saveSettings(); phApply(); } });
  makeKnob($('#kPhLvl'), { label: 'AURIC.', tip: 'Volumen de los auriculares', min: 0, max: 100, def: 80, value: settings.phLvl, fmt: v => Math.round(v) + '%', onChange: v => { settings.phLvl = v; saveSettings(); phApply(); } });
  makeKnob($('#kFxTime'), { label: 'TIEMPO', tip: 'Tiempo del efecto en tiempos del compás', min: 0, max: 5, def: 3, step: 1, value: settings.fx.time, fmt: v => FX_TIMES[clamp(Math.round(v), 0, 5)][1], onChange: v => { settings.fx.time = v; saveSettings(); fxApply(); } });
  makeKnob($('#kFxDepth'), { label: 'NIVEL', tip: 'Cantidad de efecto', min: 0, max: 100, def: 50, value: settings.fx.depth, fmt: v => Math.round(v) + '%', onChange: v => { settings.fx.depth = v; saveSettings(); fxApply(); } });
  $('#fxType').value = settings.fx.type; $('#fxCh').value = settings.fx.ch;
  $('#fxType').onchange = e => { settings.fx.type = e.target.value; saveSettings(); fxApply(); };
  $('#fxCh').onchange = e => { settings.fx.ch = e.target.value; saveSettings(); fxApply(); };
  $('#fxOn').onclick = () => { CX.fx.on = !CX.fx.on; fxApply(); };
  setInterval(() => { if (CX.fx && CX.fx.on) fxApply(); }, 1000);
  $('#cxMic').onclick = () => $('#btnMic').click(); $('#cxTalk').onclick = () => $('#btnTalk').click();
  // onda general
  $$('.ovbar [data-z]').forEach(b => b.onclick = () => { CX.zoom = Number(b.dataset.z); $$('.ovbar [data-z]').forEach(x => x.classList.toggle('on', x === b)); });
  const ov = $('#ovwCv'); let od = null;
  ov.addEventListener('pointerdown', e => { const b = ov.getBoundingClientRect(), d = decks[e.clientY - b.top < b.height / 2 ? 0 : 1]; if (!d.track) return; ov.setPointerCapture(e.pointerId); od = { d, x: e.clientX, t: d.time, w: b.width }; });
  ov.addEventListener('pointermove', e => { if (!od || !ov.hasPointerCapture(e.pointerId)) return; od.d.seek(od.t - (e.clientX - od.x) / od.w * CX.zoom); });
  ov.addEventListener('pointerup', () => od = null);
  // vídeo en ventana
  $('#btnVid').onclick = () => setVidShow(!vidOn());
  $('#vbClose').onclick = () => setVidShow(false);
  $('#vbFloat').onclick = () => setVidShow(true, cxView() === 'float' ? 'video' : 'float');
  $('#vbMax').onclick = () => { if (cxView() !== 'float') setVidShow(true, 'float'); CX.big = !CX.big; if (CX.big) placeVidBox(true); else placeVidBox(); };
  const vb = $('#vidBox'); let mv = null;
  $('.vbh', vb).addEventListener('pointerdown', e => { if (e.target.closest('button') || cxView() !== 'float') return; const r = vb.getBoundingClientRect(); mv = { k: 'm', x: e.clientX, y: e.clientY, r }; e.currentTarget.setPointerCapture(e.pointerId); });
  $('.vrs', vb).addEventListener('pointerdown', e => { if (cxView() !== 'float') return; const r = vb.getBoundingClientRect(); mv = { k: 'r', x: e.clientX, y: e.clientY, r }; e.currentTarget.setPointerCapture(e.pointerId); });
  const mmove = e => { if (!mv) return; const dx = e.clientX - mv.x, dy = e.clientY - mv.y, r = mv.r, s = vb.style;
    if (mv.k === 'm') { s.left = clamp(r.left + dx, 0, innerWidth - r.width) + 'px'; s.top = clamp(r.top + dy, 42, innerHeight - 40) + 'px'; }
    else { s.width = clamp(r.width + dx, 260, innerWidth - r.left) + 'px'; s.height = clamp(r.height + dy, 170, innerHeight - r.top) + 'px'; } };
  const mup = () => { if (mv) { mv = null; CX.big = false; saveVidBox(); } };
  $('.vbh', vb).addEventListener('dblclick', e => { if (!e.target.closest('button')) setVidShow(true, cxView() === 'float' ? 'video' : 'float'); });
  [$('.vbh', vb), $('.vrs', vb)].forEach(h => { h.addEventListener('pointermove', mmove); h.addEventListener('pointerup', mup); });
  addEventListener('resize', () => { if (classic() && cxView() === 'float') placeVidBox(CX.big); });
  // cambio de interfaz
  $('#btnSkin').onclick = () => { settings.skin = classic() ? 'modern' : 'classic'; saveSettings(); applySkin(); toast(classic() ? 'Interfaz clásica. 📺 VÍDEO muestra u oculta el vídeo; puedes moverlo y cambiarle el tamaño.' : 'Interfaz moderna.', 5000); };
  if ($('#setSkin')) $('#setSkin').onchange = e => { settings.skin = e.target.value; saveSettings(); applySkin(); };
  applySkin(); fxApply();
}

/* =====================================================================
   v1.5 · DISEÑO: fondos, tamaños, vistas del centro, CPU, modo diseño
   ===================================================================== */
const DECK_BG = {
  alu: 'repeating-linear-gradient(90deg,rgba(255,255,255,.05) 0 1px,rgba(0,0,0,.06) 1px 3px),linear-gradient(180deg,#666d76,#3c4148)',
  steel: 'repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,rgba(0,0,0,.08) 1px 3px),linear-gradient(180deg,#30353c,#15181c)',
  titan: 'repeating-linear-gradient(90deg,rgba(255,255,255,.04) 0 1px,rgba(0,0,0,.06) 1px 3px),linear-gradient(180deg,#56524c,#2c2a27)',
  carbon: 'repeating-linear-gradient(45deg,rgba(255,255,255,.035) 0 3px,transparent 3px 6px),repeating-linear-gradient(-45deg,rgba(0,0,0,.35) 0 3px,transparent 3px 6px),linear-gradient(180deg,#1c1d1f,#0d0d0e)',
  gold: 'repeating-linear-gradient(90deg,rgba(255,240,200,.06) 0 1px,rgba(0,0,0,.08) 1px 3px),linear-gradient(180deg,#7a6230,#3b2e13)',
  copper: 'repeating-linear-gradient(90deg,rgba(255,220,200,.06) 0 1px,rgba(0,0,0,.08) 1px 3px),linear-gradient(180deg,#7b4a2e,#3a2115)',
  blue: 'repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,rgba(0,0,0,.06) 1px 3px),linear-gradient(180deg,#24497f,#0f2240)',
  red: 'repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 1px,rgba(0,0,0,.06) 1px 3px),linear-gradient(180deg,#6d2229,#310e12)'
};
function applyDeckBg() {
  let el = $('#dbgStyle'); if (!el) { el = document.createElement('style'); el.id = 'dbgStyle'; document.head.appendChild(el); }
  const k = settings.deckBg || '', tex = k === 'color' ? `linear-gradient(180deg,${shade(settings.deckCol || '#2a2f38', 1.25)},${shade(settings.deckCol || '#2a2f38', 0.7)})` : DECK_BG[k];
  el.textContent = tex ? `.deck{background:var(--scr) 4px 4px/12px 12px no-repeat,var(--scr) calc(100% - 4px) 4px/12px 12px no-repeat,var(--scr) 4px calc(100% - 4px)/12px 12px no-repeat,var(--scr) calc(100% - 4px) calc(100% - 4px)/12px 12px no-repeat,${tex}!important}` : '';
  if ($('#setDeckBg')) { $('#setDeckBg').value = k; $('.dbgc').style.display = k === 'color' ? '' : 'none'; $('#setDeckCol').value = settings.deckCol || '#2a2f38'; }
}
// tamaño de los platos (ancho del centro) y de las ondas de arriba
const layoutKey = () => settings.skin === 'classic' ? 'classic' : 'modern';
function applyLayout() {
  const L = settings.layout = settings.layout || {}, cw = (L[layoutKey()] || {}).cw, st = $('#stage').style;
  document.body.classList.toggle('cwset', !!cw); st.setProperty('--cw', cw ? cw + 'px' : '');
  document.documentElement.style.setProperty('--ovwH', (settings.ovwH || 84) + 'px');
  document.body.classList.toggle('ovw-off', settings.ovwOn === false);
  $('#btnOvw').classList.toggle('on', settings.ovwOn !== false);
}
function initLayoutDrag() {
  $$('.csp').forEach(h => {
    let st = null;
    h.addEventListener('pointerdown', e => { st = { x: e.clientX, w: $('#center').getBoundingClientRect().width, left: h.classList.contains('csl') }; h.setPointerCapture(e.pointerId); document.body.classList.add('resizing'); });
    h.addEventListener('pointermove', e => {
      if (!st) return; const dx = e.clientX - st.x, W = $('#stage').clientWidth;
      const cw = clamp(Math.round(st.w + (st.left ? -dx : dx) * 2), 360, W - 520);
      (settings.layout[layoutKey()] = settings.layout[layoutKey()] || {}).cw = cw; applyLayout();
    });
    h.addEventListener('pointerup', () => { if (!st) return; st = null; document.body.classList.remove('resizing'); if (!DZ.on) saveSettings(); });
    h.addEventListener('dblclick', () => { delete (settings.layout[layoutKey()] || {}).cw; applyLayout(); saveSettings(); });
  });
  const gr = $('.ovgrip'); let og = null;
  gr.addEventListener('pointerdown', e => { og = { y: e.clientY, h: settings.ovwH || 84 }; gr.setPointerCapture(e.pointerId); });
  gr.addEventListener('pointermove', e => { if (!og) return; settings.ovwH = clamp(Math.round(og.h + e.clientY - og.y), 36, 260); settings.ovwOn = true; applyLayout(); });
  gr.addEventListener('pointerup', () => { if (og) { og = null; if (!DZ.on) saveSettings(); } });
  gr.addEventListener('dblclick', () => { settings.ovwH = 84; applyLayout(); saveSettings(); });
  $('#btnOvw').onclick = () => { settings.ovwOn = settings.ovwOn === false; applyLayout(); saveSettings(); };
}
// resumen del master (vídeo en el centro): título, tiempos y ⏮ ▶ ⏭ (se mueven aquí desde la lista, sin repetirse)
const SUM = { moved: false, ph: [] };
function sumVisible() { return classic() ? cxView() === 'video' : $('#center').classList.contains('fold'); }
function updSum() {
  const on = sumVisible(); document.body.classList.toggle('msum-on', on);
  const ids = ['#plPrev', '#plPlay', '#plNext'];
  if (!SUM.ph.length) ids.forEach(i => { const n = $(i), c = document.createComment('zahu'); n.parentNode.insertBefore(c, n); SUM.ph.push({ n, c }); });
  SUM.ph.forEach(({ n, c }) => { if (on) { if (n.parentNode !== $('#msTr')) $('#msTr').appendChild(n); } else if (c.nextSibling !== n) c.parentNode.insertBefore(n, c.nextSibling); });
}
function sumFrame(l, r) {
  if (!document.body.classList.contains('msum-on') || frame % 3) return;
  const d = leadDeck(), set = (s, v) => { const e = $(s); if (e.textContent !== v) e.textContent = v; };
  set('#msTitle', d && d.track ? d.track.title : '—'); set('#msArt', d && d.track ? d.track.artist || '' : '');
  set('#msEl', d ? fmtT(d.time).slice(0, 5) : '00:00'); set('#msRm', d ? '-' + fmtT(Math.max(0, d.end - d.time)).slice(0, 5) : '-00:00'); set('#msBpm', d && d.bpm ? d.bpm.toFixed(1) + ' BPM' : '--- BPM');
  const cv = $('#msVU'), dp = devicePixelRatio || 1, w = Math.round(cv.clientWidth * dp), h = Math.round(cv.clientHeight * dp); if (w && h) { if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } drawHVU(cv, [l, r]); }
}
// CPU
const CPU = { sys: 0, app: 0 };
async function cpuTick() {
  if (host && host.cpu) { try { Object.assign(CPU, await host.cpu()); } catch { } }
  const cv = $('#cpuCv'), g = cv.getContext('2d'), W = cv.width, H = cv.height, v = clamp(CPU.sys / 100, 0, 1), n = 12;
  g.clearRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { const on = i / n < v, c = i < 7 ? '#35d07f' : i < 10 ? '#ffc62e' : '#ff3b4f'; g.fillStyle = on ? c : '#1c2027'; g.fillRect(i * (W / n) + 1, 1, W / n - 2, H - 2); }
  $('#cpuV').textContent = host ? `CPU ${CPU.sys}%` : 'CPU --';
  $('#cpuM').title = host ? `Uso de CPU del ordenador: ${CPU.sys}% · ZAHU DJ: ${CPU.app}%` : 'El uso de CPU se ve en la app instalada';
}
// modo diseño: se ajusta con el ratón y pregunta si guardar
const DZ = { on: false, snap: null };
function designMode(on) {
  if (on === DZ.on) return; DZ.on = on; document.body.classList.toggle('design', on); $('#btnDesign').classList.toggle('on', on);
  if (on) {
    DZ.snap = JSON.stringify({ layout: settings.layout, ovwH: settings.ovwH, ovwOn: settings.ovwOn, stageFrac: settings.stageFrac, vidBox: settings.vidBox });
    let bar = $('#dzBar'); if (!bar) { bar = document.createElement('div'); bar.id = 'dzBar'; document.body.appendChild(bar); }
    bar.innerHTML = '<b>✎ Modo diseño</b><span>Arrastra los bordes resaltados: lados del centro = tamaño de los platos · borde de las ondas · separador del escenario y la biblioteca · ventana de vídeo.</span><button id="dzSave" class="primary">Guardar</button><button id="dzCancel">Cancelar</button><button id="dzDef">Valores originales</button>';
    $('#dzSave').onclick = () => { saveSettings(); designMode(false); toast('Diseño guardado.'); };
    $('#dzCancel').onclick = () => { Object.assign(settings, JSON.parse(DZ.snap)); applyLayout(); if (typeof applySplit === 'function') applySplit(); designMode(false); };
    $('#dzDef').onclick = () => { settings.layout = {}; settings.ovwH = 84; settings.ovwOn = true; settings.stageFrac = 0.66; settings.vidBox = null; applyLayout(); if (typeof applySplit === 'function') applySplit(); applyVid(); };
  } else { const bar = $('#dzBar'); if (bar) bar.remove(); }
}
async function factoryReset() {
  if (!confirm('¿Restablecer ZAHU DJ como recién instalado?\n\nSe borran ajustes, diseño, listas, sesiones, letras guardadas en la app, puntos de entrada/salida e historial.\n(Tus canciones y la carpeta Documentos/ZAHU DJ no se tocan.)')) return;
  window.__noSave = true;
  try { Object.keys(localStorage).filter(k => k.startsWith('zahu.')).forEach(k => localStorage.removeItem(k)); } catch { }
  try { await new Promise(res => { const r = indexedDB.deleteDatabase('zahu'); r.onsuccess = r.onerror = r.onblocked = () => res(); }); } catch { }
  if (host && host.factoryReset) await host.factoryReset();
  location.reload();
}
function applyPlatClass() { ['jog', 'tt', 'tp', 'plx'].forEach(k => document.body.classList.toggle('plat-' + k, settings.platStyle === k)); requestAnimationFrame(() => decks.forEach(d => d.sizePlat && d.sizePlat())); }
function initUI15() {
  applyPlatClass();
  if (!settings.v15) { settings.v15 = true; settings.platStyle = 'tp'; saveSettings(); }
  applyDeckBg(); applyLayout(); initLayoutDrag();
  const redraw = () => decks.forEach(d => { d._platKey = null; d._lblKey = null; });
  $('#setVinyl').value = settings.vinyl || 'black'; $('#setVinyl').onchange = e => { settings.vinyl = e.target.value; saveSettings(); redraw(); };
  $('#setZahuGlow').checked = settings.zahuGlowOn !== false; $('#setZahuGlow').onchange = e => { settings.zahuGlowOn = e.target.checked; saveSettings(); redraw(); };
  $('#setZahuCol').value = settings.zahuGlow || '#5aa0ff'; $('#setZahuCol').oninput = e => { settings.zahuGlow = e.target.value; saveSettings(); redraw(); };
  $('#setDeckBg').onchange = e => { settings.deckBg = e.target.value; saveSettings(); applyDeckBg(); };
  $('#setDeckCol').oninput = e => { settings.deckCol = e.target.value; saveSettings(); applyDeckBg(); };
  $('#btnDesign').onclick = () => designMode(!DZ.on);
  if ($('#btnFactory')) $('#btnFactory').onclick = factoryReset;
  setInterval(cpuTick, 1000); cpuTick();
  updSum();
}

/* ---- logos de la app (5 opciones + imagen propia) ---- */
const LOGOS = [
  { n: 'Minimal', icon: '<circle cx="16" cy="16" r="14.5" fill="none" stroke="#f3f4f6" stroke-width="1.4"/><circle cx="16" cy="16" r="9" fill="none" stroke="#f3f4f6" stroke-opacity=".35" stroke-width=".8"/><circle cx="16" cy="16" r="2.2" fill="#f3f4f6"/><path d="M26 4 L19 19" stroke="#f3f4f6" stroke-width="1.4" stroke-linecap="round"/>', txt: '<text x="38" y="22" font-family="Helvetica Neue,Segoe UI,system-ui" font-weight="300" font-size="17" letter-spacing="4" fill="#f3f4f6">ZAHU</text><text x="104" y="22" font-family="Helvetica Neue,system-ui" font-weight="700" font-size="11" fill="#9aa3ad">DJ</text>' },
  { n: 'Vinilo Z', icon: '<defs><radialGradient id="lv1"><stop offset="0" stop-color="#2a2d33"/><stop offset="1" stop-color="#050506"/></radialGradient></defs><circle cx="16" cy="16" r="15" fill="url(#lv1)" stroke="#ffc62e" stroke-width="1.2"/><circle cx="16" cy="16" r="11" fill="none" stroke="#fff" stroke-opacity=".12"/><circle cx="16" cy="16" r="8" fill="none" stroke="#fff" stroke-opacity=".12"/><circle cx="16" cy="16" r="5.5" fill="#ffc62e"/><path d="M13.6 13.8h4.8l-4.8 4.4h4.8" fill="none" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/>', txt: '<text x="38" y="23" font-family="Arial Black,Helvetica,system-ui" font-weight="900" font-size="18" fill="#fff" letter-spacing="1">ZAHU</text><rect x="100" y="9" width="24" height="15" rx="3" fill="#ffc62e"/><text x="112" y="21" text-anchor="middle" font-family="Arial Black,system-ui" font-weight="900" font-size="11" fill="#111">DJ</text>' },
  { n: 'Auriculares', icon: '<path d="M5 19v-3a11 11 0 0 1 22 0v3" fill="none" stroke="#5aa0ff" stroke-width="2.6" stroke-linecap="round"/><rect x="3" y="17" width="7" height="11" rx="2.5" fill="#5aa0ff"/><rect x="22" y="17" width="7" height="11" rx="2.5" fill="#5aa0ff"/><text x="16" y="25" text-anchor="middle" font-family="Arial Black,system-ui" font-weight="900" font-size="10" fill="#fff">Z</text>', txt: '<defs><linearGradient id="la2" x1="0" x2="1"><stop offset="0" stop-color="#7db5ff"/><stop offset="1" stop-color="#c38bff"/></linearGradient></defs><text x="38" y="23" font-family="Trebuchet MS,Helvetica,system-ui" font-weight="800" font-size="19" fill="url(#la2)">ZAHU</text><text x="100" y="23" font-family="Trebuchet MS,system-ui" font-weight="300" font-size="17" fill="#fff">DJ</text>' },
  { n: 'Ecualizador', icon: '<rect x="3" y="14" width="4" height="14" rx="1" fill="#35d07f"/><rect x="9" y="7" width="4" height="21" rx="1" fill="#35d07f"/><rect x="15" y="3" width="4" height="25" rx="1" fill="#ffc62e"/><rect x="21" y="10" width="4" height="18" rx="1" fill="#35d07f"/><rect x="27" y="17" width="3" height="11" rx="1" fill="#ff3b4f"/>', txt: '<text x="38" y="23" font-family="Impact,Arial Black,system-ui" font-size="21" fill="#fff" letter-spacing="2">ZAHU</text><text x="104" y="23" font-family="Impact,system-ui" font-size="21" fill="#35d07f">DJ</text>' },
  { n: 'Placa', icon: '<rect x="1.5" y="6" width="29" height="20" rx="5" fill="none" stroke="#e8ebef" stroke-width="1.6"/><rect x="5" y="9.5" width="13" height="13" rx="3" fill="none" stroke="#e8ebef" stroke-width="1.4"/><text x="11.5" y="20.5" text-anchor="middle" font-family="Arial Black,system-ui" font-weight="900" font-size="10" fill="#e8ebef">Z</text><circle cx="24" cy="16" r="3" fill="#ff5a3c"/>', txt: '<text x="38" y="23" font-family="Helvetica Neue,Arial,system-ui" font-weight="800" font-size="18" fill="#e8ebef" letter-spacing="3">ZAHU</text><text x="108" y="23" font-family="Helvetica Neue,system-ui" font-weight="800" font-size="13" fill="#ff5a3c">DJ</text>' },
  { n: 'Onda neón', icon: '<circle cx="16" cy="16" r="14" fill="#14001f" stroke="#ff3df2" stroke-width="1.6"/><path d="M5 16h4l2-6 3 12 3-15 3 15 2-6h5" fill="none" stroke="#00f0ff" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>', txt: '<text x="38" y="23" font-family="Trebuchet MS,system-ui" font-weight="800" font-size="19" fill="#ff3df2" style="filter:drop-shadow(0 0 3px #ff3df2)">ZAHU</text><text x="102" y="23" font-family="Trebuchet MS,system-ui" font-weight="800" font-size="17" fill="#00f0ff" style="filter:drop-shadow(0 0 3px #00f0ff)">DJ</text>' }
];
let customLogo = null;
function logoSVG(i, full) { const L = LOGOS[i] || LOGOS[0]; return full ? `<svg viewBox="0 0 132 32" class="lgfull" xmlns="http://www.w3.org/2000/svg"><g>${L.icon}</g>${L.txt}</svg>` : `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${L.icon}</svg>`; }
async function applyLogo() {
  const i = settings.logo ?? 0, el = $('#top .logo');
  if (i === 'custom' && customLogo) el.innerHTML = `<img src="${customLogo}" class="lgimg" alt="ZAHU DJ">`;
  else el.innerHTML = logoSVG(typeof i === 'number' ? i : 0, true);
  if ($('#logoPick')) $$('#logoPick button').forEach(b => b.classList.toggle('on', String(b.dataset.l) === String(i)));
  // icono de la ventana
  if (host && host.setIcon) {
    try {
      const src = i === 'custom' && customLogo ? customLogo : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(logoSVG(typeof i === 'number' ? i : 0, false).replace('<svg ', '<svg width="256" height="256" '));
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
      g.fillStyle = '#0b0d10'; g.beginPath(); g.roundRect(0, 0, 256, 256, 48); g.fill(); if (i !== 'custom') g.drawImage(img, 58, 10, 140, 140); else { const r = Math.min(140 / img.width, 140 / img.height); g.drawImage(img, 128 - img.width * r / 2, 80 - img.height * r / 2, img.width * r, img.height * r); }
      g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = '900 62px "Arial Black", Impact, system-ui'; g.fillText('ZAHU', 128, 208); g.fillStyle = '#ffc62e'; g.font = '800 36px "Arial Black", system-ui'; g.fillText('DJ', 128, 246);
      host.setIcon(c.toDataURL('image/png'));
    } catch { }
  }
}
/* ---- exportar el karaoke a vídeo ---- */
let KX = null;
async function exportKaraoke() {
  if (KX) { KX.cancel = true; return; }
  const d = decks[Number($('#kxDeck').value)];
  if (!d.track) return toast('Carga una canción en el plato ' + d.id + '.');
  if (!d.lyrics) return toast('Ese plato no tiene letra: créala con 📝 primero.');
  if (d.playing) return toast('Para exportar, pausa el plato ' + d.id + ' (se reproducirá desde el principio).');
  if (!window.MediaRecorder) return toast('Este equipo no puede grabar vídeo.');
  const big = $('#kxRes').value === '1080', W = big ? 1920 : 1280, H = big ? 1080 : 720;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const dest = ctx.createMediaStreamDestination(); d.hp.connect(dest);
  const kv = { ...d.stemVals }; if ($('#kxKara').checked) { d.stemVals.voz = 0; d.stemVals.coros = d.stems ? 0 : 55; d.applyStems(); }
  const mute = $('#kxMute').checked, xg = d.xG.gain.value; if (mute) d.xG.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]), { mimeType: mime, videoBitsPerSecond: big ? 10e6 : 6e6, audioBitsPerSecond: 256000 });
  const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  KX = { cancel: false }; $('#kxGo').textContent = '■ Cancelar exportación';
  const isVid = d.track.kind === 'video';
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (isVid && d.el.readyState >= 2) drawVideo(g, d.el, W, H);
    else { const K = kara(); if (!(K.bgOn && karaBg)) { const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#101a33'); bg.addColorStop(1, '#2a1030'); g.fillStyle = bg; g.fillRect(0, 0, W, H); if (d.cover) { g.globalAlpha = 0.35; const iw = d.cover.width, ih = d.cover.height, sc = Math.max(W / iw, H / ih); g.drawImage(d.cover, (W - iw * sc) / 2, (H - ih * sc) / 2, iw * sc, ih * sc); g.globalAlpha = 1; } } }
    drawLyrics(g, W, H, { lyrics: d.lyrics, t: d.time + (d.lyrics.offset || 0), video: isVid });
  };
  d.seek(d.inPt); await new Promise(r => setTimeout(r, 250));
  rec.start(1000); d.play();
  const total = Math.max(1, d.end - d.inPt);
  await new Promise(res => {
    const tick = () => {
      draw();
      $('#kxProg').textContent = `Grabando… ${Math.round(clamp((d.time - d.inPt) / total, 0, 1) * 100)} %  (${fmtT(d.time).slice(0, 5)} de ${fmtT(d.end).slice(0, 5)})`;
      if (KX.cancel || !d.playing || d.time >= d.end - 0.08) return res();
      requestAnimationFrame(tick);
    };
    tick();
  });
  d.pause(); rec.stop(); await new Promise(r => rec.onstop = r);
  try { d.hp.disconnect(dest); } catch { }
  Object.assign(d.stemVals, kv); d.applyStems(); if (mute) d.xG.gain.setTargetAtTime(xg, ctx.currentTime, 0.02);
  const cancelled = KX.cancel; KX = null; $('#kxGo').textContent = '🎬 Exportar vídeo del karaoke';
  if (cancelled) { $('#kxProg').textContent = 'Exportación cancelada.'; return; }
  const blob = new Blob(chunks, { type: 'video/webm' }), name = 'Karaoke - ' + lrcName(d.track).replace(/\.lrc$/, '');
  if (host && host.zahuDir) {
    const dir = await host.zahuDir('Karaoke'), sep = host.platform === 'win32' ? '\\' : '/', webm = dir + sep + name + '.webm', mp4 = dir + sep + name + '.mp4';
    $('#kxProg').textContent = 'Guardando…';
    await host.writeFile(webm, new Uint8Array(0)); const buf = new Uint8Array(await blob.arrayBuffer());
    for (let i = 0; i < buf.length; i += 8 << 20) await host.appendFile(webm, buf.subarray(i, i + (8 << 20)));
    $('#kxProg').textContent = 'Convirtiendo a MP4…';
    const ok = await host.toMp4(webm, mp4), out = ok ? mp4 : webm;
    $('#kxProg').textContent = '✔ Guardado: ' + out; toast('🎬 Vídeo de karaoke guardado.'); host.showItem(out);
  } else { saveBlob(blob, name + '.webm', [{ name: 'Vídeo', extensions: ['webm'] }]); $('#kxProg').textContent = '✔ Descargado.'; }
}
/* ---- sesiones en la carpeta Documentos/ZAHU DJ/Sesiones ---- */
async function sesionesDir() { return host && host.zahuDir ? host.zahuDir('Sesiones') : null; }
function openSettingsTab(tab) { if (!$('#dlgSettings').open) openSettings(); const b = $(`.stabs [data-st="${tab}"]`); if (b) b.click(); }
function initSys15() {
  setTimeout(initV16, 0);
  // texto/logo del vídeo y plugins pasan a Ajustes (sin repetir controles)
  // karaoke
  $('#kxGo').onclick = exportKaraoke;
  $('#btnLetras').onclick = async () => { const d = await letrasDir(); if (d) host.showItem(d); else toast('La carpeta Letras se usa en la app instalada.'); };
  $('#btnKaraStyle2').onclick = () => openKaraStyle();
  // sistema
  $('#setUpdMode').value = settings.updMode || 'ask';
  $('#setUpdMode').onchange = e => { settings.updMode = e.target.value; saveSettings(); if (host && host.updateMode) host.updateMode(settings.updMode === 'auto'); };
  if (host && host.updateMode) host.updateMode(settings.updMode === 'auto');
  if (host && host.onUpdateReady) host.onUpdateReady(({ ver }) => toast(`⬇ ZAHU DJ ${ver} descargado: se instalará al cerrar la app.`, 8000));
  $('#setAwake').checked = settings.awake !== false; $('#setAwake').onchange = e => { settings.awake = e.target.checked; saveSettings(); };
  $('#setLatency').value = settings.latency || 'playback'; $('#setLatency').onchange = e => { settings.latency = e.target.value; saveSettings(); toast('Se aplicará al volver a abrir ZAHU DJ.'); };
  $('#btnSesDir').onclick = async () => { const d = await sesionesDir(); if (d) host.showItem(d); else toast('La carpeta Sesiones se usa en la app instalada.'); };
  $('#btnDesign2').onclick = () => { $('#dlgSettings').close(); designMode(true); };
  $('#logoPick').innerHTML = LOGOS.map((L, i) => `<button data-l="${i}" title="${L.n}">${logoSVG(i, true)}</button>`).join('') + '<button data-l="custom" title="Tu imagen">🖼 Propia</button>';
  $('#logoPick').onclick = e => { const b = e.target.closest('[data-l]'); if (!b) return; if (b.dataset.l === 'custom' && !customLogo) return $('#logoFile').click(); settings.logo = b.dataset.l === 'custom' ? 'custom' : Number(b.dataset.l); saveSettings(); applyLogo(); };
  $('#logoFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const r = new FileReader(); r.onload = () => { customLogo = r.result; store.set('customLogo', customLogo); settings.logo = 'custom'; saveSettings(); applyLogo(); }; r.readAsDataURL(f); };
  customLogo = store.get('customLogo', null); applyLogo();
  // fiabilidad: los errores no paran la música, el audio se reanuda solo y un plato atascado se recupera
  addEventListener('error', e => { if (!/ResizeObserver loop/.test(e.message)) console.error('ZAHU:', e.message); });
  addEventListener('unhandledrejection', e => { console.warn('ZAHU:', e.reason); e.preventDefault(); });
  ctx.addEventListener('statechange', () => { if (ctx.state !== 'running' && ctx.state !== 'closed' && decks.some(d => d.playing)) ctx.resume().catch(() => { }); });
  setInterval(() => {
    if (ctx.state !== 'running' && decks.some(d => d.playing)) ctx.resume().catch(() => { });
    decks.forEach(d => {
      if (!d.playing || !d.track || d.scrubbing) { d._wd = null; return; }
      const t = d.el.currentTime;
      if (d.el.paused && !d.el.ended) { d.el.play().catch(() => { }); return; }
      if (d._wd && Math.abs(t - d._wd.t) < 0.01) { if (++d._wd.n >= 3 && !d.el.ended) { d.el.currentTime = t + 0.05; d._wd.n = 0; } } else d._wd = { t, n: 0 };
    });
  }, 1000);
  // no dormir mientras suena
  let awake = null;
  setInterval(() => { const on = settings.awake !== false && decks.some(d => d.playing); const k = on + '|' + settings.mode; if (k !== awake && host && host.keepAwake) { awake = k; host.keepAwake(on, settings.mode === 'video'); } }, 2000);
}

/* ---- selección masiva por parámetros ---- */
const normS = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function selQuery() {
  const v = id => $(id).value.trim(), num = id => v(id) === '' ? null : Number(v(id));
  const ty = v('#sqType'), exts = v('#sqExt').toLowerCase().split(/[\s,;]+/).filter(Boolean).map(x => x.replace(/^\./, '')), tx = normS(v('#sqText'));
  const d1 = v('#sqD1') ? new Date(v('#sqD1')).getTime() : null, d2 = v('#sqD2') ? new Date(v('#sqD2')).getTime() + 864e5 : null;
  const b1 = num('#sqB1'), b2 = num('#sqB2'), l1 = num('#sqL1'), l2 = num('#sqL2'), s1 = num('#sqS1'), s2 = num('#sqS2');
  const keys = v('#sqKey').toUpperCase().split(/[\s,;]+/).filter(Boolean), pl_ = v('#sqPlays'), an = v('#sqAn');
  return Lib.list.filter(t => {
    const m = meta[t.id] || {};
    if (ty && t.kind !== ty) return false;
    if (exts.length && !exts.includes((t.ext || String(t.name).split('.').pop() || '').toLowerCase())) return false;
    if (tx && !normS(`${t.title} ${t.artist} ${t.path || t.name}`).includes(tx)) return false;
    const dt = dateOf(t); if (d1 != null && !(dt >= d1)) return false; if (d2 != null && !(dt < d2)) return false;
    if ((b1 != null || b2 != null) && !m.bpm) return false; if (b1 != null && m.bpm < b1) return false; if (b2 != null && m.bpm > b2) return false;
    const du = dur(t) / 60; if ((l1 != null || l2 != null) && !du) return false; if (l1 != null && du < l1) return false; if (l2 != null && du > l2) return false;
    const mb = (t.size || 0) / 1048576; if (s1 != null && mb < s1) return false; if (s2 != null && mb > s2) return false;
    if (keys.length) { if (!m.key) return false; const cam = keyName(m.key.pc, m.key.minor).split('· ')[1]; if (!keys.includes(cam)) return false; }
    const pn = plays.get(t.id) || 0; if (pl_ === '0' && pn) return false; if (pl_ && pl_ !== '0' && pn < Number(pl_)) return false;
    if (an === 'no' && m.bpm != null) return false; if (an === 'yes' && m.bpm == null) return false;
    return true;
  });
}
function initSel15() {
  const upd = () => { const n = selQuery().length; $('#sqCount').textContent = `${n} de ${Lib.list.length} archivos cumplen las condiciones.`; };
  $('#btnSelAdv').onclick = () => { upd(); $('#dlgSel').showModal(); };
  $('#dlgSel').addEventListener('input', upd);
  $('#sqClose').onclick = () => $('#dlgSel').close();
  $('#sqReset').onclick = () => { $$('#dlgSel input, #dlgSel select').forEach(e => e.value = ''); upd(); };
  const pick = () => { const L = selQuery(); Lib.selected.clear(); L.forEach(t => Lib.selected.add(t.id)); renderRows(); return L; };
  $('#sqSel').onclick = () => { const L = pick(); toast(`${L.length} archivos seleccionados.`); $('#dlgSel').close(); };
  $('#sqAdd').onclick = () => { const L = pick(); if (!L.length) return toast('Ningún archivo cumple las condiciones.'); addToPL(L); $('#dlgSel').close(); };
  $('#sqNew').onclick = () => { const L = pick(); if (!L.length) return toast('Ningún archivo cumple las condiciones.'); const p = { id: uid(), name: 'Lista sin nombre', temp: true, items: [] }; PLs.push(p); curPL = p.id; AM.idx = -1; addToPL(L); $('#dlgSel').close(); toast('Lista creada. Ponle nombre con ✎ para guardarla.', 4000); };
  $('#sqAna').onclick = () => { const L = pick(); if (!L.length) return toast('Ningún archivo cumple las condiciones.'); $('#dlgSel').close(); analyzeBatch(); };
}

/* ---- audio v1.5: nivel de igualado, ruido del micro y medidores de pistas ---- */
function stemFrame() {
  if (!settings.stemViz || frame % 4) return;
  for (const d of decks) {
    const box = d.ui.root.querySelector('.stembox'); if (!box || !box.classList.contains('open')) continue;
    let lv = null;
    if (d.stems) {
      if (!d.stems.an) { d.stems.an = {}; Object.entries(d.stems.g).forEach(([k, g]) => { const a = ctx.createAnalyser(); a.fftSize = 512; g.connect(a); d.stems.an[k] = a; }); d.stems.buf = new Float32Array(512); }
      lv = {}; Object.entries(d.stems.an).forEach(([k, a]) => { a.getFloatTimeDomainData(d.stems.buf); let s = 0; for (const x of d.stems.buf) s += x * x; lv[k] = Math.sqrt(s / 512); });
    } else if (d.sepLv) { const L = d.sepLv; lv = { voz: L.voz, coros: L.coros, bajo: L.bajo, instr: L.instr, bateria: L.bat }; }
    if (!lv) continue;
    STEMS.forEach(([k]) => { const el = box.querySelector(`[data-s="${k}"] .sm`); if (!el) return; const db = 20 * Math.log10((lv[k] || 0) + 1e-9), w = clamp((db + 60) / 60, 0, 1) * (d.playing ? 1 : 0); el.style.width = (w * 100).toFixed(0) + '%'; });
  }
}
function applyStemViz() {
  document.body.classList.toggle('stemviz', !!settings.stemViz);
  decks.forEach(d => { if (!d.sep) return; const box = d.ui && d.ui.root && d.ui.root.querySelector('.stembox'), on = !!settings.stemViz && d.playing && !!(box && box.classList.contains('open')) ? 1 : 0; if (d._vizOn !== on) { d._vizOn = on; d.sep.parameters.get('viz').setValueAtTime(on, ctx.currentTime); } });
}
setInterval(() => { try { applyStemViz(); } catch { } }, 700);
function initAud15() {
  const lv = $('#setLevOff'), lvv = () => $('#levOffV').textContent = (settings.levelOff > 0 ? '+' : '') + (settings.levelOff || 0) + ' dB';
  lv.value = settings.levelOff || 0; lvv();
  lv.oninput = () => { settings.levelOff = Number(lv.value); lvv(); decks.forEach(d => d.applyNorm()); };
  lv.onchange = () => saveSettings(); lv.ondblclick = () => { settings.levelOff = 0; lv.value = 0; lvv(); decks.forEach(d => d.applyNorm()); saveSettings(); };
  $('#setStemViz').checked = !!settings.stemViz; $('#setStemViz').onchange = e => { settings.stemViz = e.target.checked; saveSettings(); applyStemViz(); };
  applyStemViz();
  const ns = $('#btnMicNs'), updNs = () => ns.classList.toggle('on', !!settings.micNs); updNs();
  ns.onclick = async () => { settings.micNs = !settings.micNs; saveSettings(); updNs(); if (micStream) { await toggleMic(); await toggleMic(); } toast(settings.micNs ? 'Reducción de ruido del micrófono activada.' : 'Micrófono sin reducción de ruido.'); };
}

main().catch(e => { console.error(e); toast('Error al iniciar: ' + e.message, 10000); });

/* =====================================================================
   v1.6 · ventanas movibles, texto del vídeo, plugins en la mesa, sesiones al abrir/cerrar,
   personalización, selección con teclado, análisis en segundo plano, etiquetas en el archivo
   ===================================================================== */
// ---- ventanas que se pueden mover por la pantalla (arrastrando el título)
function makeDraggable(dlg) {
  const h = dlg.querySelector(':scope > h2, :scope > h3, :scope > .dh'); if (!h || dlg._drag) return; dlg._drag = true; h.classList.add('draghandle');
  const place = (l, t) => { const r = dlg.getBoundingClientRect(); dlg.style.left = clamp(l, 80 - r.width, innerWidth - 80) + 'px'; dlg.style.top = clamp(t, 0, innerHeight - 40) + 'px'; };
  h.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button,input,select,a,label')) return;
    const r = dlg.getBoundingClientRect(); dlg.classList.add('moved'); Object.assign(dlg.style, { margin: '0', position: 'fixed', right: 'auto', bottom: 'auto' }); place(r.left, r.top);
    const ox = e.clientX - r.left, oy = e.clientY - r.top; h.setPointerCapture(e.pointerId); e.preventDefault();
    const mv = ev => place(ev.clientX - ox, ev.clientY - oy);
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); const p = store.get('dlgPos', {}); p[dlg.id] = { l: parseFloat(dlg.style.left), t: parseFloat(dlg.style.top) }; store.set('dlgPos', p); };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  });
  h.addEventListener('dblclick', () => { dlg.classList.remove('moved'); Object.assign(dlg.style, { margin: '', position: '', left: '', top: '', right: '', bottom: '' }); const p = store.get('dlgPos', {}); delete p[dlg.id]; store.set('dlgPos', p); });
  new MutationObserver(() => { if (!dlg.open) return; const p = store.get('dlgPos', {})[dlg.id]; if (!p) return; dlg.classList.add('moved'); Object.assign(dlg.style, { margin: '0', position: 'fixed', right: 'auto', bottom: 'auto' }); requestAnimationFrame(() => place(p.l, p.t)); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
}
// ---- fuentes instaladas en el ordenador, para cualquier lista de fuentes
let sysFams = null;
async function fillFontSelect(sel, cur) {
  if (!sel || sel._sys) return; sel._sys = true;
  try { if (!sysFams && window.queryLocalFonts) { const f = await queryLocalFonts(); sysFams = [...new Set(f.map(x => x.family))].sort((a, b) => a.localeCompare(b, 'es')); } } catch { sysFams = null; }
  if (!sysFams || !sysFams.length) { sel._sys = false; return; }
  const og = document.createElement('optgroup'); og.label = `Fuentes del sistema (${sysFams.length})`;
  sysFams.forEach(f => { if ([...sel.options].some(o => o.value === f)) return; const o = document.createElement('option'); o.value = f; o.textContent = f; o.style.fontFamily = `"${f}"`; og.appendChild(o); });
  sel.appendChild(og); if (cur != null) sel.value = cur;
}
const fontPicker = (sel, get) => { ['pointerdown', 'focus', 'keydown'].forEach(ev => sel.addEventListener(ev, () => fillFontSelect(sel, get()), { once: true })); };
function ensureOption(sel, v) { if (v && ![...sel.options].some(o => o.value === v)) { const o = document.createElement('option'); o.value = o.textContent = v; sel.appendChild(o); } sel.value = v; }

// ---- texto y logo del vídeo: ventana propia que abre y cierra el botón 💬 Texto
function initMsg16() {
  const M = settings.msg, def = { font: 'Helvetica Neue', weight: 700, align: 'center', outline: '#000000', boxCol: '#000000', boxOp: 60, italic: false };
  Object.keys(def).forEach(k => { if (M[k] == null) M[k] = def[k]; });
  ensureOption($('#msgFont'), M.font); $('#msgWeight').value = String(M.weight); $('#msgAlign').value = M.align; $('#msgOutline').value = M.outline; $('#msgBoxCol').value = M.boxCol; $('#msgBoxOp').value = M.boxOp; $('#msgItalic').checked = !!M.italic;
  const sync = () => { M.font = $('#msgFont').value; M.weight = Number($('#msgWeight').value); M.align = $('#msgAlign').value; M.outline = $('#msgOutline').value; M.boxCol = $('#msgBoxCol').value; M.boxOp = Number($('#msgBoxOp').value); M.italic = $('#msgItalic').checked; saveSettings(); };
  ['#msgFont', '#msgWeight', '#msgAlign', '#msgOutline', '#msgBoxCol', '#msgBoxOp', '#msgItalic'].forEach(s => { $(s).addEventListener('input', sync); $(s).addEventListener('change', sync); });
  fontPicker($('#msgFont'), () => M.font);
  const dlg = $('#dlgMsg'), btn = $('#btnMsg'), upd = () => btn.classList.toggle('open', dlg.open);
  btn.onclick = () => { dlg.open ? dlg.close() : dlg.show(); upd(); };
  $('#btnMsg2').onclick = () => { $('#dlgSettings').close(); if (!dlg.open) dlg.show(); upd(); };
  $('#msgClose').style.display = ''; $('#msgClose').onclick = () => { dlg.close(); upd(); };
  dlg.addEventListener('close', upd);
}
// ---- plugins: ventana propia, desde la mesa
function initPlug16() {
  const dlg = $('#dlgPlug'), toggle = () => { if (dlg.open) dlg.close(); else { renderRack(); dlg.show(); } $('#btnPlug').classList.toggle('open', dlg.open); };
  $('#btnPlug').onclick = toggle; $('#btnPlug2').onclick = () => { $('#dlgSettings').close(); if (!dlg.open) toggle(); };
  const pc = $('#plugClose'); if (pc) pc.onclick = () => { dlg.close(); $('#btnPlug').classList.remove('open'); };
}

// ---- controles de la mesa que se pueden quitar (pasan a Ajustes y siguen funcionando)
const CTL_EXTRA = { btnLevel: ['agcVal'] };
function applyCtlVis() {
  const vis = settings.ctlVis || {}, host_ = $('#hiddenCtl');
  $$('[data-ctl]').forEach(cb => {
    const id = cb.dataset.ctl, on = vis[id] !== false; cb.checked = on;
    [id, ...(CTL_EXTRA[id] || [])].forEach(eid => {
      const el = document.getElementById(eid); if (!el) return;
      if (!el._ph) { el._ph = document.createComment('ctl:' + eid); el.parentNode.insertBefore(el._ph, el); }
      if (!on && el.parentNode !== host_) host_.appendChild(el);
      if (on && el.parentNode === host_) el._ph.parentNode.insertBefore(el, el._ph.nextSibling);
    });
  });
  $('#hiddenCtl').classList.toggle('empty', !$('#hiddenCtl').children.length);
}
// ---- letra y tamaño de la interfaz, colores y personalización
const THEME_KEYS = ['bg', 'panel', 'border', 'text', 'accent', 'button', 'fader', 'knob'];
const THEME_DEF = { bg: '#0a0c0f', panel: '#13161b', border: '#2a303a', text: '#d9dee7', accent: '#ffb21e', button: '#262b33', fader: '#ffb21e', knob: '#dfe2e6' };
const THEME_PRESETS = {
  'Original': {}, 'Grafito': { bg: '#101112', panel: '#1b1c1e', border: '#33363b', accent: '#e8e8e8', button: '#2a2c30', fader: '#cfd3d8', knob: '#c9cdd2' },
  'Azul noche': { bg: '#070b14', panel: '#0f1626', border: '#22314d', text: '#d6e2ff', accent: '#3aa0ff', button: '#18233a', fader: '#3aa0ff', knob: '#bcd4ff' },
  'Vino': { bg: '#0f0709', panel: '#1c0e12', border: '#3d1d25', text: '#f3dfe3', accent: '#ff4d6d', button: '#2a1419', fader: '#ff4d6d', knob: '#f0c8d0' },
  'Bosque': { bg: '#070d0a', panel: '#0f1a14', border: '#1f3a2a', text: '#dcefe3', accent: '#35d07f', button: '#15261c', fader: '#35d07f', knob: '#c8ecd6' },
  'Club neón': { bg: '#07020c', panel: '#130a1f', border: '#3a1f5c', text: '#f0e6ff', accent: '#ff3df2', button: '#1e1030', fader: '#00f0ff', knob: '#e7d4ff' },
  'Arena': { bg: '#14110c', panel: '#211c15', border: '#433826', text: '#f2e8d6', accent: '#e6a64b', button: '#2c251b', fader: '#e6a64b', knob: '#efe0c4' }
};
const mixHex = (a, b, t) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
function applyTheme() {
  const T = Object.assign({}, THEME_DEF, settings.theme || {}), r = document.documentElement.style, custom = settings.theme && Object.keys(settings.theme).length;
  r.setProperty('--bg', T.bg); r.setProperty('--p1', T.panel); r.setProperty('--p2', mixHex(T.panel, '#ffffff', 0.04)); r.setProperty('--p3', mixHex(T.panel, '#ffffff', 0.09));
  r.setProperty('--bd', T.border); r.setProperty('--tx', T.text); r.setProperty('--gold', T.accent); r.setProperty('--btn', T.button); r.setProperty('--btn2', mixHex(T.button, '#000000', 0.25)); r.setProperty('--fader', T.fader);
  document.body.classList.toggle('themed', !!custom);
  const st = $('#kCap') && $('#kCap').querySelectorAll('stop'); if (st && st.length >= 4) { st[1].setAttribute('stop-color', T.knob); st[2].setAttribute('stop-color', mixHex(T.knob, '#000000', 0.3)); st[3].setAttribute('stop-color', mixHex(T.knob, '#000000', 0.5)); }
  const sc = (settings.uiScale || 100) / 100; document.documentElement.style.zoom = sc === 1 ? '' : sc;
  document.body.style.fontFamily = settings.uiFont ? `"${settings.uiFont}", system-ui, -apple-system, "Segoe UI", sans-serif` : '';
  $('#uiScaleV').textContent = $('#thScaleV').textContent = Math.round(sc * 100) + ' %';
  requestAnimationFrame(() => decks.forEach(d => d.sizePlat && d.sizePlat()));
}
function initTheme16() {
  const dlg = $('#dlgTheme'), T = () => Object.assign({}, THEME_DEF, settings.theme || {});
  const load = () => { const t = T(); $$('[data-th]').forEach(i => i.value = i.dataset.th === 'A' ? settings.colorA : i.dataset.th === 'B' ? settings.colorB : t[i.dataset.th]); $('#thScale').value = $('#setUiScale').value = settings.uiScale || 100; ensureOption($('#thFont'), settings.uiFont || ''); ensureOption($('#setUiFont'), settings.uiFont || ''); $('#thPlat').value = settings.platStyle; };
  $$('[data-th]').forEach(i => i.addEventListener('input', () => {
    const k = i.dataset.th;
    if (k === 'A' || k === 'B') { settings['color' + k] = i.value; const c = $('#col' + k); if (c) { c.value = i.value; c.dispatchEvent(new Event('input', { bubbles: true })); } }
    else { settings.theme = Object.assign({}, settings.theme || {}, { [k]: i.value }); }
    saveSettings(); applyTheme();
  }));
  $('#thPreset').onchange = e => { const p = THEME_PRESETS[e.target.value]; if (!p) return; settings.theme = Object.keys(p).length ? Object.assign({}, p) : {}; saveSettings(); applyTheme(); load(); e.target.value = ''; };
  const setScale = v => { settings.uiScale = Number(v); saveSettings(); applyTheme(); $('#thScale').value = $('#setUiScale').value = v; };
  $('#thScale').oninput = e => setScale(e.target.value); $('#setUiScale').oninput = e => setScale(e.target.value);
  const setFont = v => { settings.uiFont = v; saveSettings(); applyTheme(); ensureOption($('#thFont'), v); ensureOption($('#setUiFont'), v); };
  $('#thFont').onchange = e => setFont(e.target.value); $('#setUiFont').onchange = e => setFont(e.target.value);
  fontPicker($('#thFont'), () => settings.uiFont || ''); fontPicker($('#setUiFont'), () => settings.uiFont || '');
  $('#thPlat').onchange = e => { const s = $('#setPlat'); s.value = e.target.value; s.dispatchEvent(new Event('change')); };
  $('#thReset').onclick = () => { settings.theme = {}; settings.uiScale = 100; settings.uiFont = ''; saveSettings(); applyTheme(); load(); };
  $('#thClose').onclick = () => dlg.close();
  const open = () => { load(); if (!dlg.open) dlg.show(); };
  $('#btnTheme2').onclick = () => { $('#dlgSettings').close(); open(); };
  const bd = $('#btnDesign'); if (bd) bd.addEventListener('contextmenu', e => { e.preventDefault(); open(); });
  window.openTheme = open; applyTheme();
}

// ---- al abrir: ¿qué sesión? · al cerrar: ¿guardar?
async function initSessions16() {
  $('#setAskOpen').checked = settings.askOpen !== false; $('#setAskOpen').onchange = e => { settings.askOpen = e.target.checked; saveSettings(); };
  $('#setAskClose').checked = settings.askClose !== false; $('#setAskClose').onchange = e => { settings.askClose = e.target.checked; saveSettings(); };
  if (host && host.onAskClose) host.onAskClose(() => {
    if (settings.askClose === false) return host.closeAnswer(true);
    const d = $('#dlgClose'); $('#clName').value = settings.sessName || 'Sesión ' + new Date().toLocaleDateString('es-ES'); if (!d.open) d.showModal();
  });
  const dc = $('#dlgClose');
  $('#clSave').onclick = async () => { const n = $('#clName').value.trim() || 'Sesión ' + new Date().toLocaleDateString('es-ES'); settings.sessName = n; try { await saveSession(false); } catch { } dc.close(); host && host.closeAnswer(true); };
  $('#clNo').onclick = () => { dc.close(); host && host.closeAnswer(true); };
  $('#clCancel').onclick = () => { dc.close(); host && host.closeAnswer(false); };
  dc.addEventListener('cancel', () => host && host.closeAnswer(false));
  // al abrir (una vez por arranque; al recargar la ventana no se vuelve a preguntar)
  let first = false; try { first = !sessionStorage.getItem('zahuOpened'); sessionStorage.setItem('zahuOpened', '1'); } catch { }
  if (!first || settings.askOpen === false) return;
  const list = (await idb.get('sessions')) || [], d = $('#dlgStart');
  $('#stList').innerHTML = list.length ? list.slice().reverse().map((s, i) => `<button data-s="${list.length - 1 - i}"><b>${esc(s.name)}</b><small>${s.date ? new Date(s.date).toLocaleString('es-ES') : ''}</small></button>`).join('') : '<div class="dim">Todavía no hay sesiones guardadas. Se guardan con 💾 Sesión o al cerrar la app.</div>';
  $('#stNoAsk').checked = false;
  const done = () => { if ($('#stNoAsk').checked) { settings.askOpen = false; $('#setAskOpen').checked = false; saveSettings(); } d.close(); };
  $('#stCont').onclick = done;
  $('#stNew').onclick = () => { done(); decks.forEach(x => { if (x.track) x.eject(); }); settings.sessName = ''; saveSettings(); updSessBtn(); if (pl().items.some(i => i.played)) { pl().items.forEach(i => i.played = false); savePL(); renderPL(); } toast('Sesión nueva: platos vacíos. Tus listas y tu biblioteca siguen ahí.'); };
  $('#stList').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; done(); applySnapshot(list[Number(b.dataset.s)]); };
  d.showModal();
}

// ---- doble clic: entra como siguiente de la lista, fundido y suena
async function libPlayNext(t) {
  if (!t) return; prevAudio.pause();
  const cur = leadPlaying(), L = pl().items;
  let at = cur && cur.plUid ? plIndexOfUid(cur.plUid) + 1 : (AM.idx >= 0 ? AM.idx + 1 : L.length); if (at <= 0 || at > L.length) at = L.length;
  const it = { uid: uid(), ref: trackRef(t), played: false }; L.splice(at, 0, it); if (AM.idx >= at) AM.idx++; savePL(); renderPL(); probe(t);
  if (!cur) { const d = decks[0].track && !decks[1].track ? decks[1] : decks[0]; const ok = await d.load(t, { plUid: it.uid }); if (ok !== false) { AM.idx = at; setXF(d.side ? 1 : 0); d.play(); renderPL(); } return; }
  const o = otherDeck(cur); const ok = await o.load(t, { plUid: it.uid }); if (ok === false) return;
  AM.cur = cur; AM.idx = at; startTransition(cur, o, at, settings.amDur, settings.amType);
  toast(`⤵ «${label(t)}» entra ahora en el plato ${o.id} (añadida a la lista como siguiente)`, 3000); renderPL();
}

// ---- selección con el teclado en la biblioteca
function libKey(e, k) {
  if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); Lib.list.forEach(t => Lib.selected.add(t.id)); paintRows(true); toast(`${Lib.list.length} canciones seleccionadas.`, 1500); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (k === 'escape' && Lib.selected.size) { Lib.selected.clear(); paintRows(true); return true; }
  if (k !== 'arrowup' && k !== 'arrowdown' && k !== 'pageup' && k !== 'pagedown' && k !== 'home' && k !== 'end') return false;
  if (!Lib.list.length) return true; e.preventDefault();
  const R = $('#rows'), per = Math.max(1, Math.floor(R.clientHeight / ROW_H) - 1), ids = Lib.list.map(t => t.id);
  let i = Lib.cursor != null ? ids.indexOf(Lib.cursor) : ids.indexOf(Lib.anchor);
  const step = { arrowup: -1, arrowdown: 1, pageup: -per, pagedown: per }[k];
  i = k === 'home' ? 0 : k === 'end' ? ids.length - 1 : i < 0 ? (step > 0 ? 0 : ids.length - 1) : clamp(i + step, 0, ids.length - 1);
  const id = ids[i];
  if (e.shiftKey) { if (!Lib.anchor || !ids.includes(Lib.anchor)) Lib.anchor = id; const a = ids.indexOf(Lib.anchor); Lib.selected.clear(); ids.slice(Math.min(a, i), Math.max(a, i) + 1).forEach(x => Lib.selected.add(x)); }
  else { Lib.selected.clear(); Lib.selected.add(id); Lib.anchor = id; }
  Lib.cursor = id;
  const y = i * ROW_H; if (y < R.scrollTop) R.scrollTop = y; else if (y + ROW_H > R.scrollTop + R.clientHeight) R.scrollTop = y + ROW_H - R.clientHeight;
  paintRows(true); return true;
}

// ---- carátulas en la lista
const plCov = new Map(); let plCovT = 0;
function plCover(t) {
  if (!t) return ''; if (plCov.has(t.id)) return plCov.get(t.id);
  plCov.set(t.id, '');
  idb.get(anKey(t)).then(r => { if (r && r.cover) { try { plCov.set(t.id, URL.createObjectURL(r.cover)); clearTimeout(plCovT); plCovT = setTimeout(renderPL, 200); } catch { } } });
  return '';
}

// ---- análisis automático en segundo plano (no toca lo que suena)
const AUTO = { busy: false, skip: new Set(), n: 0 };
function autoAnTick() {
  if (settings.autoAn === false || AUTO.busy || batch || AM.trans) return;
  if (CPU && CPU.sys > 75) return;
  if (decks.some(d => d.scrubbing || d._loading)) return;
  const playing = decks.some(d => d.playing); if (playing && (AM.trans || ++AUTO.n % 4)) return;
  const need = t => available(t) && !AUTO.skip.has(t.id) && t.size < (playing ? 40e6 : t.kind === 'video' ? 160e6 : 250e6) && !(meta[t.id] && meta[t.id].bpm != null && meta[t.id].loud != null);
  let t = Lib.list.find(need); if (!t) for (const x of Tracks.values()) if (need(x)) { t = x; break; }
  if (!t) return;
  AUTO.busy = true; AUTO.skip.add(t.id);
  (async () => { try { const c = await idb.get(anKey(t)); if (c) applyMetaFrom(t, c); else await analyzeTrackData(t); plCov.delete(t.id); updateRowMeta(t); schedulePL(); } catch { } AUTO.busy = false; })();
}

// ---- cambiar título y artista (también en el archivo original)
async function editTags(t) {
  if (!t) return;
  const ti = await ask('Título de la canción', t.title || ''); if (ti == null) return;
  const ar = await ask('Artista (puede quedar vacío)', t.artist || ''); if (ar == null) return;
  const nt = ti.trim() || t.title, na = ar.trim();
  t.title = nt; t.artist = na; const m = meta[t.id] ||= {}; m.tt = nt; m.ta = na; metaDirty = true;
  const c = await idb.get(anKey(t)); if (c) { c.tags = Object.assign({}, c.tags || {}, { title: nt, artist: na }); idb.set(anKey(t), c); }
  if (host && host.writeTags && t.path) {
    const r = await host.writeTags(t.path, { title: nt, artist: na });
    if (!r || !r.ok) toast('Cambiado en ZAHU DJ, pero no en el archivo: ' + ((r && r.error) || 'error') + (decks.some(d => d.track === t) ? ' (quita la canción del plato y prueba otra vez).' : '.'), 8000);
    else if (r.renamed) { retargetTrack(t, r.path); toast('Archivo renombrado a «' + r.path.split(/[\\/]/).pop() + '».', 4000); }
    else toast('Título y artista guardados dentro del archivo.', 3000);
  } else toast('Cambiado en ZAHU DJ (el archivo original solo se cambia en la app instalada).', 4000);
  paintRows(true); schedulePL(); decks.forEach(d => { if (d.track === t) { d._lblKey = null; d._platKey = null; d.updTitle(); } });
}
function retargetTrack(t, np) {
  const old = t.id; Tracks.delete(old);
  t.path = np; t.id = np; t.name = np.split(/[\\/]/).pop(); t._url = null; Tracks.set(np, t);
  if (meta[old]) { meta[np] = meta[old]; delete meta[old]; metaDirty = true; }
  if (cues[old]) { cues[np] = cues[old]; delete cues[old]; saveCues(); }
  PLs.forEach(p => p.items.forEach(it => { if (it.ref.id === old) it.ref = trackRef(t); })); savePL();
}
function rowMenu(e, t) {
  const m = $('#menu');
  m.innerHTML = `<div class="mh">${esc(label(t))}</div><div class="mi" data-r="play">⤵ Que suene ahora (fundido)</div><div class="mi" data-r="pl">＋ Añadir a la lista</div><div class="mi" data-r="pv">🎧 Preescucha</div><div class="mi" data-r="ed">✎ Cambiar título y artista (también en el archivo)</div><div class="mi" data-r="cut">✂ Editar inicio y final</div>`;
  m.style.display = 'block'; m.style.left = Math.min(innerWidth - 300, e.clientX) + 'px'; m.style.top = Math.min(innerHeight - m.offsetHeight - 10, e.clientY) + 'px';
  m.onchange = null; m.onclick = ev => { const a = ev.target.closest('[data-r]'); if (!a) return; m.style.display = 'none'; const k = a.dataset.r; if (k === 'play') libPlayNext(t); else if (k === 'pl') addToPL([t]); else if (k === 'pv') previewTrack(t); else if (k === 'ed') editTags(t); else if (k === 'cut') openCueEditor(t); };
}

async function initPerf() {
  const sel = $('#setPerf'); if (sel) { sel.value = settings.perf || 'eq'; sel.onchange = () => { settings.perf = sel.value; saveSettings(); decks.forEach(d => { d._platKey = null; d.sizePlat && d.sizePlat(); }); toast('Rendimiento: ' + sel.options[sel.selectedIndex].text, 2500); }; }
  try {
    const a = host && host.archInfo ? await host.archInfo() : null;
    if (a && a.rosetta) {
      settings.perf = settings.perf || 'eco'; if (sel) sel.value = settings.perf;
      toast('⚠ Tu Mac es Apple Silicon (M1/M2/M3/M4), pero esta copia de ZAHU DJ es la de Intel y va por Rosetta: gasta mucha más CPU y puede cortarse. Descarga el archivo …-arm64.dmg (la próxima actualización automática ya lo hará sola).', 15000);
    }
  } catch { }
}
function initV16() {
  initPerf(); setTimeout(initV17, 0);
  if (!settings.v16) { settings.v16 = true; if (settings.aiModel === 'htdemucs_ft') settings.aiModel = 'htdemucs_6s'; saveSettings(); const s = $('#setAiModel'); if (s) s.value = settings.aiModel; }
  $$('dialog').forEach(makeDraggable);
  initMsg16(); initPlug16(); initTheme16(); applyCtlVis();
  $$('[data-ctl]').forEach(cb => cb.onchange = () => { settings.ctlVis = Object.assign({}, settings.ctlVis || {}, { [cb.dataset.ctl]: cb.checked }); saveSettings(); applyCtlVis(); });
  $('#setMusicScr').value = settings.musicScreen || 'viz'; $('#setMusicScr').onchange = e => { settings.musicScreen = e.target.value; saveSettings(); };
  $('#setAutoAn').checked = settings.autoAn !== false; $('#setAutoAn').onchange = e => { settings.autoAn = e.target.checked; saveSettings(); };
  setInterval(autoAnTick, 2500);
  $('#rows').addEventListener('contextmenu', e => { const row = e.target.closest('.row'); if (!row) return; e.preventDefault(); const t = Tracks.get(row.dataset.id); if (t) rowMenu(e, t); });
  $('#rows').addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (prevId && !(a && a.dataset.a === 'p')) prevAudio.pause(); const r = e.target.closest('.row'); if (r) Lib.cursor = r.dataset.id; }, true);
  initSessions16();
}

/* =====================================================================
   v1.7 · AutoMix en un solo plato, vídeo sin fantasmas y completo, separador de pistas arriba,
   preescucha con barra, panel de la lista a elección y modo trabajo
   ===================================================================== */
// ---- plato invisible que prepara la siguiente canción cuando el AutoMix va en un solo plato
let ghost = null;
function getGhost() {
  if (!ghost) { ghost = new Deck('G'); ghost.isGhost = true; ghost.el.classList.add('ghost'); ghost.el.muted = false; ghost.autoG.gain.value = 0.0001; }
  return ghost;
}
const amSolo = () => settings.amDeck === 'A' ? decks[0] : settings.amDeck === 'B' ? decks[1] : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitPlaying = (d, ms = 1500) => new Promise(r => { if (d.playing && d.el.readyState >= 3) return r(); const t = setTimeout(r, ms); d.el.addEventListener('playing', () => { clearTimeout(t); r(); }, { once: true }); });
async function handoff(D, G, ni) {
  AM.handing = true;
  try {
    const t = G.track, u = G.plUid, inP = G.inPt, outP = G.outPt, tempo = G.tempo, key = G.key;
    D.pause(); markPlayed(D);
    const ok = await D.load(t, { plUid: u });
    if (ok === false || !D.track) { AM.handing = false; return; }
    D.inPt = inP; D.outPt = outP; if (Math.abs(D.tempo - tempo) > 0.01) D.setTempo(tempo); if (D.key !== key) D.setKey(key);
    const now = ctx.currentTime; D.autoG.gain.cancelScheduledValues(now); D.autoG.gain.setValueAtTime(0.0001, now);
    D.seek(G.time + 0.06); D.play(); await waitPlaying(D); await sleep(140);
    let diff = G.time - D.time; if (Math.abs(diff) > 0.02) { D.seek(D.time + diff + 0.02); await waitPlaying(D, 800); await sleep(100); }
    const n2 = ctx.currentTime; D.autoG.gain.setTargetAtTime(1, n2, 0.05); G.autoG.gain.setTargetAtTime(0.0001, n2, 0.05);
    if (G.lo.gain.value !== D.lo.gain.value && D.ui) D.setEq('lo', D.ui.knobs.lo.get());
    await sleep(380); G.pause(); G.eject(); G.resetFx(); G.autoG.gain.setValueAtTime(0.0001, ctx.currentTime);
    AM.cur = D; AM.idx = ni; renderPL();
    if (settings.tempoBack && Math.abs(D.tempo) > 0.01) D._glide = { from: D.tempo, t0: performance.now() };
  } finally { AM.handing = false; }
  if (AM.on) setTimeout(amPreload, 2500);
}
// envolver las funciones del AutoMix para el modo de un solo plato
{
  const _pre = amPreload, _tick = automixTick, _play = playIndex, _fin = onDeckFinished, _mix = mixTo, _set = setAuto;
  amPreload = async function () {
    const D = amSolo(); if (!D) return _pre();
    const G = getGhost(), ni = amNextIndex(); if (ni < 0 || G._loading || AM.trans || AM.handing) return;
    const it = pl().items[ni]; if (G.plUid === it.uid && G.track) return;
    G._loading = true; try { await G.load(trackFromRef(it.ref), { plUid: it.uid }); G.autoG.gain.setValueAtTime(0.0001, ctx.currentTime); } finally { G._loading = false; }
  };
  automixTick = function () {
    const D = amSolo(); if (!D) return _tick();
    if (AM.handing) return; if (AM.trans) { stepTransition(); return; } if (!AM.on) return;
    if (!D.playing || !D.track || !D.duration) return;
    AM.cur = D; if (D.plUid) { const i = plIndexOfUid(D.plUid); if (i >= 0) AM.idx = i; }
    const ni = amNextIndex(); if (ni < 0) return;
    const G = getGhost(), it = pl().items[ni];
    if (G.plUid !== it.uid || !G.track) { if (!G._loading) amPreload(); return; }
    if (G._loading || !G.duration) return;
    const remain = (D.end - D.time) / (D.el.playbackRate || 1), mx = mixOf(ni);
    const td = mx.type === 'cut' ? 0.06 : Math.min(mx.dur, Math.max(1, (D.end - D.inPt) / 3), Math.max(1, (G.end - G.inPt) / 2));
    if (remain <= td + (mx.type === 'beat' ? 0.6 : 0)) startTransition(D, G, ni, td, mx.type);
  };
  playIndex = function (i, deck) { const D = amSolo(); return _play(i, D || deck); };
  onDeckFinished = function (d) {
    const D = amSolo(); if (!D || d.isGhost) return d.isGhost ? undefined : _fin(d);
    if (d !== D) return _fin(d);
    markPlayed(d);
    if (AM.trans && AM.trans.from === d) { finishTransition(); return; }
    if (AM.on) { const ni = amNextIndex(); if (ni < 0) { toast('Fin de la lista.'); return; } _play(ni, D); }
  };
  mixTo = async function (i, td = settings.amDur) {
    const D = amSolo(); if (!D) return _mix(i, td);
    const it = pl().items[i]; if (!it) return;
    if (!D.playing) { _play(i, D); return; }
    const G = getGhost(); if (G.plUid !== it.uid || !G.track) { const ok = await G.load(trackFromRef(it.ref), { plUid: it.uid }); if (!ok) return; }
    const mx = mixOf(i); AM.cur = D; startTransition(D, G, i, mx.type === 'cut' ? 0.06 : (td === settings.amDur ? mx.dur : td), mx.type);
  };
  setAuto = function (on) {
    const D = amSolo(); if (!D || !on) return _set(on);
    AM.on = true; $('#amOn').classList.add('on'); $('#amState').textContent = 'AUTOMIX ON · ' + D.id; $('#amState').classList.add('on');
    if (D.playing) { AM.cur = D; const i = D.plUid ? plIndexOfUid(D.plUid) : -1; if (i >= 0) AM.idx = i; amPreload(); }
    else { let i = pl().items.findIndex((it, k) => k > AM.idx && !it.played && available(trackFromRef(it.ref))); if (i < 0) i = amNextIndex(-1); if (i < 0) { toast('La lista está vacía: añade canciones.'); setAuto(false); return; } _play(i, D); }
    renderPL();
  };
  const _lpn = libPlayNext;
  libPlayNext = async function (t) {
    const D = amSolo(); if (!D || !t) return _lpn(t);
    prevAudio.pause(); const L = pl().items;
    let at = D.plUid ? plIndexOfUid(D.plUid) + 1 : L.length; if (at <= 0 || at > L.length) at = L.length;
    const it = { uid: uid(), ref: trackRef(t), played: false }; L.splice(at, 0, it); if (AM.idx >= at) AM.idx++; savePL(); renderPL();
    if (!D.playing) { const ok = await D.load(t, { plUid: it.uid }); if (ok !== false) { AM.idx = at; setXF(D.side); D.play(); renderPL(); } return; }
    await mixTo(at); toast(`⤵ «${label(t)}» entra ahora en el plato ${D.id}`, 2500);
  };
}
function applyAmDeck() {
  const v = settings.amDeck || 'both'; $('#amDeck').value = v;
  document.body.classList.toggle('am-solo-A', v === 'A'); document.body.classList.toggle('am-solo-B', v === 'B');
  if (AM.on) { $('#amState').textContent = 'AUTOMIX ON' + (v !== 'both' ? ' · ' + v : ''); }
}

// ---- vídeo: solo se ve el plato que suena (el otro no asoma detrás) y fondo desenfocado en modo completo
{
  const _ls = layerState;
  layerState = function () {
    const L = _ls(), [A, B] = decks, x = XF.v;
    const v = d => settings.mode === 'video' && d.track && d.track.kind === 'video';
    if (v(A) && v(B)) {
      const pa = A.playing, pb = B.playing;
      if (pa && !pb) { L.a = 1; L.b = 0; } else if (pb && !pa) { L.a = 0; L.b = 1; }
      else if (pa && pb) { L.a = x >= 0.995 ? 0 : 1; L.b = x <= 0.005 ? 0 : x; }
      else { L.a = x < 0.5 ? 1 : 0; L.b = x < 0.5 ? 0 : 1; }
    }
    return L;
  };
}
function fillBlur(T, L) {
  if (settings.vfit !== 'fill' || settings.mode !== 'video') return false;
  const vis = (L.b > L.a ? [T.v[1], T.v[0]] : [T.v[0], T.v[1]]).find(v => v && v.readyState >= 2 && v.videoWidth);
  if (!vis || (L.a < 0.01 && L.b < 0.01)) return false;
  if (frame % 2) return true;
  const c = T.bg, bw = 192, bh = 108; if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
  const g = c.getContext('2d'), vw = vis.videoWidth, vh = vis.videoHeight, sc = Math.max(bw / vw, bh / vh);
  g.filter = 'blur(7px) brightness(.5) saturate(1.25)'; g.drawImage(vis, (bw - vw * sc) / 2 - 8, (bh - vh * sc) / 2 - 8, vw * sc + 16, vh * sc + 16); g.filter = 'none';
  T.bgClear = false; return true;
}

// ---- separador de pistas en ventana propia (botón PISTAS de arriba)
const SX = { knobs: { A: {}, B: {} } };
function initStemX() {
  const dlg = $('#dlgStemX');
  ['A', 'B'].forEach((id, i) => {
    const d = decks[i], col = $(`.sxcol[data-d="${id}"]`);
    col.innerHTML = `<div class="sxh"><b class="sxid" style="color:var(--${id})">${id}</b><span class="sxt">—</span><span class="sxmode"></span></div>
      <div class="sxk">${STEMS.map(([k]) => `<div data-sx="${k}"></div>`).join('')}</div>
      <div class="sxq"><button data-q="kara">🎤 Karaoke</button><button data-q="aca">🗣 Acapella</button><button data-q="nodr">🥁✕ Sin batería</button><button data-q="rit">🥁 Solo ritmo</button><button data-q="all">↺ Todo</button><button data-q="ai" class="sxai">✂ IA</button></div>`;
    STEMS.forEach(([k, lab]) => { SX.knobs[id][k] = makeKnob(col.querySelector(`[data-sx="${k}"]`), { label: lab, min: 0, max: 100, def: 100, step: 1, fmt: v => Math.round(v) + '%', tip: lab + ': 0 % lo quita del todo, 100 % suena normal', onChange: v => { d.stemVals[k] = v; d.applyStems(); } }); });
    col.querySelector('.sxq').onclick = e => {
      const q = e.target.closest('[data-q]'); if (!q) return; const Q = q.dataset.q;
      if (Q === 'ai') { d.ui.ai.click(); return; }
      const all = v => Object.fromEntries(STEMS.map(([k]) => [k, v]));
      const P = { kara: { ...all(100), voz: 0 }, aca: { ...all(0), voz: 100, coros: 100 }, nodr: { ...all(100), bateria: 0 }, rit: { ...all(0), bateria: 100, bajo: 100 }, all: all(100) }[Q];
      Object.assign(d.stemVals, P); d.applyStems(); syncStemX(true);
    };
  });
  const btn = $('#btnStemX'), upd = () => btn.classList.toggle('open', dlg.open);
  btn.onclick = () => { if (dlg.open) dlg.close(); else { syncStemX(true); dlg.show(); } upd(); };
  $('#sxClose').onclick = () => { dlg.close(); upd(); };
  dlg.addEventListener('close', upd);
  setInterval(() => { if (dlg.open) syncStemX(false); }, 400);
}
function syncStemX(force) {
  ['A', 'B'].forEach((id, i) => {
    const d = decks[i], col = $(`.sxcol[data-d="${id}"]`); if (!col) return;
    STEMS.forEach(([k]) => { const kn = SX.knobs[id][k]; if (kn && (force || Math.round(kn.get()) !== Math.round(d.stemVals[k]))) kn.set(d.stemVals[k], true); const el = col.querySelector(`[data-sx="${k}"]`); el.classList.toggle('na', AI_ONLY.includes(k) && !(d.stems && d.stems.g[k]) && !(d.track && d.track.stems && d.track.stems[k === 'guitarra' ? 'guitar' : 'piano'])); });
    col.querySelector('.sxt').textContent = d.track ? label(d.track) : 'Plato vacío';
    const m = col.querySelector('.sxmode'), ai = !!d.stems; m.textContent = ai ? 'IA ✓ (7 pistas)' : 'Tiempo real'; m.classList.toggle('ai', ai);
    col.querySelector('.sxai').classList.toggle('on', ai);
  });
}

// ---- barra de preescucha (un clic en una canción de la biblioteca o de la lista)
const PV = { t: null, peaks: null };
function showPreview(t) {
  if (!t) return; const bar = $('#pvBar'); bar.classList.remove('hidden');
  if (PV.t !== t) { if (prevId && prevId !== t.id) prevAudio.pause(); PV.t = t; PV.peaks = null; $('#pvTitle').textContent = label(t); idb.get(anKey(t)).then(c => { if (PV.t === t && c && c.a) { PV.peaks = c.a.peaks; PV.dur = c.dur; drawPv(); } }); }
  drawPv();
}
function drawPv() {
  const cv = $('#pvWave'), dp = Math.min(2, devicePixelRatio || 1), W = Math.max(10, Math.round(cv.clientWidth * dp)), H = Math.max(10, Math.round(cv.clientHeight * dp));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'); g.clearRect(0, 0, W, H);
  const playing = PV.t && prevId === PV.t.id, dur = prevAudio.duration || PV.dur || 0, pos = playing && dur ? prevAudio.currentTime / dur : 0;
  if (PV.peaks) {
    const P = PV.peaks, n = P.length; let top = 1e-4; for (const p of P) top = Math.max(top, p.mx, -p.mn);
    for (let x = 0; x < W; x++) { const i0 = Math.floor(x / W * n), i1 = Math.max(i0, Math.floor((x + 1) / W * n) - 1); let mx = 0, mn = 0; for (let i = i0; i <= i1; i++) { if (P[i].mx > mx) mx = P[i].mx; if (P[i].mn < mn) mn = P[i].mn; } g.fillStyle = x / W < pos ? '#ffb21e' : '#5d6b7c'; g.fillRect(x, H / 2 - mx / top * H / 2, 1, Math.max(1, (mx - mn) / top * H / 2)); }
  } else { g.fillStyle = '#2a313b'; g.fillRect(0, H / 2 - 1, W, 2); g.fillStyle = '#ffb21e'; g.fillRect(0, H / 2 - 1, W * pos, 2); }
  $('#pvPlay').textContent = playing && !prevAudio.paused ? '❚❚' : '▶';
  $('#pvTime').textContent = playing ? `${fmtT(prevAudio.currentTime)} / ${fmtT(dur)}` : (PV.dur ? fmtT(PV.dur) : '');
}
function initPreview17() {
  $('#pvPlay').onclick = () => { if (PV.t) { previewTrack(PV.t); setTimeout(drawPv, 300); } };
  $('#pvClose').onclick = () => { prevAudio.pause(); $('#pvBar').classList.add('hidden'); PV.t = null; };
  $('#pvWave').onclick = e => { if (!PV.t) return; const r = e.currentTarget.getBoundingClientRect(), f = (e.clientX - r.left) / r.width; const go = () => { if (prevAudio.duration) prevAudio.currentTime = f * prevAudio.duration; drawPv(); }; if (prevId !== PV.t.id) { previewTrack(PV.t); prevAudio.addEventListener('playing', go, { once: true }); } else go(); };
  setInterval(() => { if (PV.t && !$('#pvBar').classList.contains('hidden')) drawPv(); }, 250);
  $('#rows').addEventListener('click', e => { if (e.target.closest('[data-a]')) return; const r = e.target.closest('.row'); if (r) showPreview(Tracks.get(r.dataset.id)); });
  $('#plItems').addEventListener('click', e => { if (e.target.closest('[data-pv],[data-a],input,button')) return; const r = e.target.closest('.pli'); if (!r) return; const it = pl().items[Number(r.dataset.i)], t = it && trackFromRef(it.ref); if (t) showPreview(t); });
}

// ---- panel de la lista: elegir qué se ve, y modo trabajo
const RP = [
  ['smp', 'Pestaña Sampler', '#right .tabs [data-tab="smp"]'], ['hist', 'Pestaña Historial', '#right .tabs [data-tab="hist"]'],
  ['plbar', 'Barra de listas guardadas', '#tab-pl .plbar'], ['amType', 'Tipo de fundido', '#amType'], ['amDur', 'Duración del fundido', '#amDur,#amDurV'],
  ['amMatch', 'Igualar BPM', 'label:has(#amMatch)'], ['amBack', 'Tempo original', 'label:has(#amBack)'], ['amDeck', 'Plato del AutoMix', '#amDeck'], ['amStart', 'Inicio de cada canción', '#amStart'],
  ['pltr', 'Botones de la lista (⏮ ▶ ⏭ …)', '#tab-pl .pltr'], ['plTot', 'Duración total', '#plTot'], ['mixPrev', 'Próxima mezcla (arriba)', '#mixPrev'], ['pvBar', 'Barra de preescucha', '#pvBar']
];
function applyRP() {
  const vis = settings.rpVis || {}, work = !!settings.work;
  RP.forEach(([k, , sel]) => { const on = vis[k] !== false && !(work && !['amDeck', 'pvBar'].includes(k) && !(settings.workKeep || []).includes(k)); $$(sel).forEach(el => el.classList.toggle('rp-hide', !on)); });
  document.body.classList.toggle('work', work); $('#btnWork').classList.toggle('on', work);
  const cur = $('#right .tabs button.on'); if (cur && cur.classList.contains('rp-hide')) $('#right .tabs [data-tab="pl"]').click();
}
function rpMenu(e) {
  e.preventDefault(); const m = $('#menu'), vis = settings.rpVis || {};
  m.innerHTML = `<div class="mh">Qué se ve en el panel</div>${RP.map(([k, n]) => `<label class="mi chk"><input type="checkbox" data-rp="${k}" ${vis[k] !== false ? 'checked' : ''}> ${n}</label>`).join('')}<div class="mi" data-rpa="min">▣ Vista mínima</div><div class="mi" data-rpa="all">☰ Verlo todo</div>`;
  m.style.display = 'block'; const r = (e.currentTarget || e.target).getBoundingClientRect(); m.style.left = Math.max(4, Math.min(innerWidth - 280, r.right - 260)) + 'px'; m.style.top = (r.bottom + 4) + 'px';
  m.onclick = ev => { const a = ev.target.closest('[data-rpa]'); if (a) { settings.rpVis = a.dataset.rpa === 'all' ? {} : Object.fromEntries(RP.filter(([k]) => !['amDeck', 'pvBar'].includes(k)).map(([k]) => [k, false])); saveSettings(); applyRP(); m.style.display = 'none'; } };
  m.onchange = ev => { const c = ev.target.closest('[data-rp]'); if (!c) return; settings.rpVis = Object.assign({}, settings.rpVis || {}, { [c.dataset.rp]: c.checked }); saveSettings(); applyRP(); };
}

function initV17() {
  setTimeout(initV18, 0);
  if (!settings.v17) { settings.v17 = true; if (!settings.vfit || settings.vfit === 'auto' || settings.vfit === 'cover') settings.vfit = 'fill'; saveSettings(); }
  const fs = $('#fitSel'); if (fs) fs.value = settings.vfit;
  $('#amDeck').onchange = e => { settings.amDeck = e.target.value; saveSettings(); applyAmDeck(); if (AM.on) { const on = AM.on; setAuto(false); if (on) setAuto(true); } toast(e.target.value === 'both' ? 'AutoMix en los dos platos (A ↔ B).' : `AutoMix siempre en el plato ${e.target.value}; el otro queda libre.`, 3000); };
  $('#amStart').value = settings.autoTrim === false ? 'full' : 'trim';
  $('#amStart').onchange = e => { settings.autoTrim = e.target.value === 'trim'; saveSettings(); toast(settings.autoTrim ? 'Las canciones nuevas empiezan sin el silencio del principio y acaban sin el del final.' : 'Las canciones empiezan desde el principio, sin quitar nada.', 3000); };
  $('#amBack').checked = !!settings.tempoBack; $('#amBack').onchange = e => { settings.tempoBack = e.target.checked; const s2 = $('#setTempoBack'); if (s2) s2.checked = e.target.checked; saveSettings(); };
  const sa = $('#setAmType'); if (sa && ![...sa.options].some(o => o.value === 'beat')) { const o = document.createElement('option'); o.value = 'beat'; o.textContent = 'Sincronizado al bombo'; sa.appendChild(o); sa.value = settings.amType; }
  applyAmDeck(); initStemX(); initPreview17();
  $('#rpCfg').onclick = rpMenu; $('#right .tabs').addEventListener('contextmenu', rpMenu);
  $('#btnWork').onclick = () => { settings.work = !settings.work; saveSettings(); applyRP(); toast(settings.work ? 'Modo trabajo: solo lo esencial. Vuelve a pulsar ▣ para verlo todo.' : 'Se ve todo otra vez.', 2500); };
  applyRP();
  if (!$('#dlgStemX')._drag) makeDraggable($('#dlgStemX'));
}

/* =====================================================================
   v1.8 · separación con IA en segundo plano y de más calidad
   ===================================================================== */
const aiOpts = () => ({ model: settings.aiModel || 'htdemucs_6s', clean: settings.aiClean !== false, strength: 0.6, shifts: settings.aiQ === 'normal' ? 1 : 2, overlap: settings.aiQ === 'normal' ? 0.25 : 0.5 });
const AIQ = { busy: false, q: [], fail: 0 };
function aiAutoQueue(t) {
  if ((settings.aiAuto || 'load') !== 'load' || !host || !host.aiSeparate || !t || !t.path || t.stems || AIQ.fail >= 2) return;
  if (AIQ.q.includes(t) || AIQ.cur === t) return; AIQ.q.push(t); setTimeout(aiAutoRun, 1500);
}
async function aiAutoRun() {
  if (AIQ.busy) return; const t = AIQ.q.shift(); if (!t) return;
  if (t.stems || !decks.some(d => d.track === t) && !(ghost && ghost.track === t)) return aiAutoRun();
  AIQ.busy = true; AIQ.cur = t; const job = 'bg' + uid();
  try {
    t.stems = await host.aiSeparate(t.path, settings.py, job, aiOpts()); AIQ.fail = 0;
    decks.forEach(d => { if (d.track !== t || d.stems) return; d.updStemAvail(); d.updTitle();
      if (Object.values(d.stemVals).some(x => x !== 100)) d.applyStems();
      else if (!d.playing) d.useStems(t.stems).then(() => { d.updTitle(); d.updStemAvail(); }).catch(() => { });
      d.status('✂ Pistas IA listas para esta canción (guitarra y piano incluidos).'); setTimeout(() => d.status(''), 4000); });
  } catch (e) { AIQ.fail++; if (AIQ.fail >= 2) toast('La separación automática con IA no funciona en este equipo (revisa Ajustes → IA). Se sigue usando el separador en tiempo real.', 7000); }
  AIQ.busy = false; AIQ.cur = null; setTimeout(aiAutoRun, 500);
}
function initV18() {
  const a = $('#setAiAuto'), q = $('#setAiQ');
  if (a) { a.value = settings.aiAuto || 'load'; a.onchange = () => { settings.aiAuto = a.value; AIQ.fail = 0; saveSettings(); decks.forEach(d => d.track && aiAutoQueue(d.track)); }; }
  if (q) { q.value = settings.aiQ || 'max'; q.onchange = () => { settings.aiQ = q.value; saveSettings(); }; }
  // cada vez que un plato carga una canción, se encola su separación
  const _load = Deck.prototype.load;
  Deck.prototype.load = async function (t, opts) { const r = await _load.call(this, t, opts); if (r !== false && this.track && !this.isGhost) aiAutoQueue(this.track); return r; };
}
