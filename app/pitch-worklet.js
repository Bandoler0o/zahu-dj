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
