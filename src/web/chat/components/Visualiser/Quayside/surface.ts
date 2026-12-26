// The pen every part of the harbour is drawn with, over the lattice, noise and
// colour helpers Home's landscape uses.
import { clamp, lattice, lerp, mix, noise, random, rgb } from '../../Landscape/art/engine'

export { noise, random, lattice, mix, rgb, lerp, clamp }
const round=Math.round

/** All strokes land on the lattice. Even a sloping roof has hard, unblurred edges. */
function makeSurface(w:number,h:number,dry:boolean) {
  const canvas=new OffscreenCanvas(w,h)
  const g=canvas.getContext('2d',{willReadFrequently:true})!
  g.imageSmoothingEnabled=false
  const r=(x:number,y:number,w:number,h:number,c:string)=>{
    g.fillStyle=c
    g.fillRect(round(x),round(y),round(w),round(h))
  }
  const px=(x:number,y:number,c:string)=>r(x,y,1,1,c)
  const line=(x:number,y:number,a:number,b:number,c:string,width=1)=>{
    const n=Math.max(1,round(Math.max(Math.abs(a-x),Math.abs(b-y))))
    for(let j=0;j<=n;j++)r(x+(a-x)*j/n,y+(b-y)*j/n,width,width,c)
  }
  const oval=(x:number,y:number,rx:number,ry:number,c:string)=>{
    rx=round(rx);ry=round(ry)
    for(let q=-ry;q<=ry;q++){
      const dx=Math.floor(rx*Math.sqrt(1-(q/(ry+0.38))**2))
      r(x-dx,y+q,2*dx+1,1,c)
    }
  }
  const poly=(c:string,...pairs:number[])=>{
    const ys=pairs.filter((_,i)=>i%2)
    const low=round(Math.min(...ys)), high=round(Math.max(...ys))
    for(let y=low;y<=high;y++){
      const hits:number[]=[]
      for(let i=0;i<pairs.length;i+=2){
        const j=(i+2)%pairs.length, a=pairs[i+1],b=pairs[j+1]
        if((a>y)!==(b>y))hits.push(round(pairs[i]+(pairs[j]-pairs[i])*((y-a)/(b-a))))
      }
      hits.sort((a,b)=>a-b)
      for(let j=0;j<hits.length;j+=2)r(hits[j],y,hits[j+1]-hits[j]+1,1,c)
    }
  }
  const halo=(x:number,y:number,rx:number,ry:number,c:string,amount:number)=>{
    const old=g.globalAlpha
    for(let i=10;i>=1;i--){
      g.globalAlpha=old*amount*(11-i)/46
      oval(x,y,rx*i/10,ry*i/10,c)
    }
    g.globalAlpha=old
  }
  const add=(p:{canvas:OffscreenCanvas},x=0,y=0)=>g.drawImage(p.canvas,round(x),round(y))
  const at=(x:number,y:number,flip:boolean,draw:()=>void)=>{
    g.save()
    g.translate(round(x),round(y))
    if(flip)g.scale(-1,1)
    draw()
    g.restore()
  }
  return {canvas,g,w,h,px,r,line,oval,halo,poly,add,at,dry}
}
export type Pen=ReturnType<typeof makeSurface>
/** A `dry` one is drawn without the water, to find where the water shows. */
export const surface = (w:number,h:number,dry=false):Pen => makeSurface(w,h,dry)
