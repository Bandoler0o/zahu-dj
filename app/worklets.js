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
registerProcessor('zahu-limit', ZahuLimit);