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
  static get parameterDescriptors(){ return ['voz','coros','inst','bajo'].map(n=>({name:n, defaultValue:1, minValue:0, maxValue:2, automationRate:'k-rate'})); }
  constructor(){ super(); const N=this.N=2048, H=this.H=512; this.rover=N-H;
    this.win=new Float32Array(N); for(let i=0;i<N;i++) this.win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
    this.inL=new Float32Array(N); this.inR=new Float32Array(N); this.oL=new Float32Array(N); this.oR=new Float32Array(N);
    this.aL=new Float32Array(2*N); this.aR=new Float32Array(2*N);
    this.rl=new Float32Array(N); this.il=new Float32Array(N); this.rr=new Float32Array(N); this.ir=new Float32Array(N);
    const lg=Math.log2(N); this.rev=new Uint32Array(N); for(let i=0;i<N;i++){ let r=0,x=i; for(let b=0;b<lg;b++){ r=(r<<1)|(x&1); x>>=1; } this.rev[i]=r; }
    this.cs=new Float32Array(N/2); this.sn=new Float32Array(N/2); for(let i=0;i<N/2;i++){ this.cs[i]=Math.cos(2*Math.PI*i/N); this.sn[i]=-Math.sin(2*Math.PI*i/N); }
    this.kb=Math.round(150*N/sampleRate); this.k2=Math.round(10000*N/sampleRate); }
  fft(re,im,inv){ const N=this.N, rev=this.rev;
    for(let i=0;i<N;i++){ const j=rev[i]; if(j>i){ let t=re[i]; re[i]=re[j]; re[j]=t; t=im[i]; im[i]=im[j]; im[j]=t; } }
    for(let size=2; size<=N; size<<=1){ const half=size>>1, step=N/size;
      for(let i=0;i<N;i+=size){ for(let j=0,k=0;j<half;j++,k+=step){ const c=this.cs[k], s=inv?-this.sn[k]:this.sn[k], a=i+j, b=a+half;
        const tr=re[b]*c-im[b]*s, ti=re[b]*s+im[b]*c; re[b]=re[a]-tr; im[b]=im[a]-ti; re[a]+=tr; im[a]+=ti; } } } }
  frame(v,c,ins,b){ const N=this.N, H=this.H, w=this.win, rl=this.rl, il=this.il, rr=this.rr, ir=this.ir;
    for(let i=0;i<N;i++){ rl[i]=this.inL[i]*w[i]; il[i]=0; rr[i]=this.inR[i]*w[i]; ir[i]=0; }
    this.fft(rl,il,false); this.fft(rr,ir,false);
    for(let k=0;k<=N/2;k++){
      const Lr=rl[k], Li=il[k], Rr=rr[k], Ri=ir[k];
      if(k<this.kb){ rl[k]=Lr*b; il[k]=Li*b; rr[k]=Rr*b; ir[k]=Ri*b; }
      else if(k<=this.k2){
        const pL=Lr*Lr+Li*Li, pR=Rr*Rr+Ri*Ri, sim=2*(Lr*Rr+Li*Ri)/(pL+pR+1e-12);
        const m = sim>0.45 ? Math.pow((sim-0.45)/0.55,1.5) : 0;
        const Cr=m*(Lr+Rr)*0.5, Ci=m*(Li+Ri)*0.5, aLr=Lr-Cr, aLi=Li-Ci, aRr=Rr-Cr, aRi=Ri-Ci;
        const mr=(aLr+aRr)*0.5, mi=(aLi+aRi)*0.5, sr=(aLr-aRr)*0.5, si=(aLi-aRi)*0.5;
        rl[k]=v*Cr+ins*mr+c*sr; il[k]=v*Ci+ins*mi+c*si; rr[k]=v*Cr+ins*mr-c*sr; ir[k]=v*Ci+ins*mi-c*si;
      } else { rl[k]=Lr*ins; il[k]=Li*ins; rr[k]=Rr*ins; ir[k]=Ri*ins; }
    }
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
    const i0=inp[0], i1=inp[1]||inp[0], N=this.N, H=this.H, lat=N-H, v=P.voz[0], c=P.coros[0], ins_=P.inst[0], b=P.bajo[0];
    for(let s=0;s<n;s++){
      this.inL[this.rover]=i0[s]; this.inR[this.rover]=i1[s];
      out[0][s]=this.oL[this.rover-lat]; if(out[1]) out[1][s]=this.oR[this.rover-lat];
      if(++this.rover>=N){ this.rover=lat; this.frame(v,c,ins_,b); }
    }
    return true;
  }
}
registerProcessor('zahu-sep', ZahuSep);
