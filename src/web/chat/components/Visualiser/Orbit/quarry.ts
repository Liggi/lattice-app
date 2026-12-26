import { type Pen, type Studio, light, random, noise, lattice } from '../Quayside/paint'
import { reflections } from './sky'
import { wearing } from '../Elsewhere/dress'
import { surface } from '../Quayside/surface'

export const dark = '#171834'
export const blue = '#3b4d73'
export const cool = '#6b819d'
export const glaze = '#94a9c2'
export const bone = '#d4c9bf'
export const cream = '#ffe0b3'
export const sun = '#fff6cc'
export const ochre = '#eb7541'
export const tide = '#73f6dc'
export const shadow = '#15153683'

/** A cut-corner plate. Its coloured face sits one pixel inside the outline. */
export function plate(p:Pen,x:number,y:number,w:number,h:number,b:number,c:string):void {
  p.poly(c,x+b,y,x+w-1-b,y,x+w-1,y+b,x+w-1,y+h-b,x+w-1-b,y+h,x+b,y+h,x,y+h-b,x,y+b)
}

export function guide(p:Pen,x:number,y:number,tall=11):void {
  const {r,oval}=p
  oval(x-1,y,6,2,shadow)
  r(x-2,y-tall,5,tall,dark)
  r(x-1,y-tall,3,tall-1,blue)
  r(x+1,y-tall,1,tall-2,glaze)
  r(x-3,y-3,7,4,dark)
  r(x-2,y-3,5,1,cool)
  r(x-3,y-tall-8,7,10,dark)
  r(x-2,y-tall-7,5,8,'#b55131')
  r(x-2,y-tall-6,5,5,'#ff9b22')
  r(x-1,y-tall-6,3,5,sun)
  r(x-2,y-tall-8,5,1,cream)
  light(p,x,y-tall-4,16,17,'#ff7224',.78)
  light(p,x,y-tall-4,6,7,'#ff7a17',.82)
  light(p,x,y,24,11,'#ff802d',.22)
}

export function deck(p:Pen,x:number,y:number,w:number,h:number,cut:number,depth:number,warm=false):void {
  const {r,px,line}=p, R=random(x+17*y)
  // Build the solid sides below the walking surface before laying the tiles.
  const z=y+h
  for(const [dy,c] of [[depth+6,'#0d1837b3'],[depth,dark],[depth-3,'#2f3559'],[12,'#152444'],[10,'#555c78'],[9,dark],[7,'#383452'],[5,'#9091aa'],[4,'#575b79'],[2,'#222445']] as const){
    plate(p,x,y+dy,w,h,cut,c)
  }
  for(let a=x+cut+2;a<x+w-cut-11;a+=17){
    r(a,z+10,13,depth-12,'#252946')
    r(a+1,z+11,10,depth-14,'#393d62')
    r(a+10,z+11,1,depth-14,'#474d71')
    r(a+2,z+13,5,1,'#25254a')
    if(R()<.32){
      r(a+4,z+10,3,2,'#feb77d')
      light(p,a+5,z+11,6,5,'#ff7534',.45)
    }
  }
  const own=wearing()?.moon,colours = own?.tiles?.[warm?1:0]??(warm?['#706375','#5c556f','#756879','#645a72']:['#555775','#484d6e','#60647d','#5a5975'])
  for(let j=0;j<h;j++){
    const inset=Math.max(cut-j,0,cut-(h-j))
    const start=x+inset,end=x+w-inset-1
    r(start,y+j,end-start+1,1,own?.tiles?.[2]??'#34375a')
    const row=Math.floor(j/14)
    for(let i=x+(row%2)*13-26;i<end;i+=26){
      const a=Math.max(start+1,i+1),b=Math.min(end-1,i+25)
      if(a>b)continue
      const c=colours[Math.floor(lattice(i,row)*4)]
      const count=b-a+1
      r(a,y+j,count,1,c)
      if(j%14===13)r(a,y+j,count,1,'#1818384a')
      if(j%14===0)r(a,y+j,count,1,'#e2b49929')
      if(a===i+1)px(a,y+j,'#fff2da11')
      if(count>10&&R()<.34)r(a+2+R()*(count-8),y+j,R()*5+1,1,R()<.54?'#ba95bd29':'#15163423')
      if(j%14===2&&a===i+1)px(a+1,y+j,'#3430538b')
    }
  }
  if(own?.turf){
    // It lies thickest away from where people walk most, and thins to single blades at its edge.
    const [grow,much]=own.turf,over=surface(w,h)
    over.g.translate(-x,-y);grow(over,x,y,w,h,warm);over.g.translate(x,y)
    for(let j=0;j<h;j++){
      const inset=Math.max(cut-j,0,cut-(h-j))
      for(let i=0;i<w;i++)if(i<inset+1||i>w-inset-2||noise((x+i)/34,(y+j)/13)*.8+lattice(x+i,y+j)*.2>much)over.g.clearRect(i,j,1,1)
    }
    p.add(over,x,y)
  }
  // The same paving continues through pools of late sunlight and cool shadow.
  for(let i=0;i<w;i+=4){
    const v=noise(i/60,144)
    if(v<.39)r(x+i,y+cut,4,h-cut*2,'#2723490c')
  }
  r(x+cut,z-1,w-2*cut,1,'#a8a1aa')
  line(x,z-cut,x+cut,z,'#8d94ac')
  line(x+w-1,z-cut,x+w-cut-1,z,'#e1b192')
  for(let a=x+cut+3;a<x+w-cut-11;a+=20){
    r(a,z+2,1,4,'#302c4d')
    if(R()>.75){
      r(a+3,z+4,8,1,'#f69762')
      r(a+5,z+4,5,1,'#ffdc96')
    }
  }
}

export function steps(p:Pen,x:number,y:number,w:number):void{
  const {r,line}=p
  r(x-4,y,w+8,30,'#11123272')
  r(x,y,w,27,dark)
  for(let i=0;i<6;i++){
    const b=y+i*4
    r(x+3,b,w-6,3,'#5e5c73')
    r(x+3,b,w-6,2,'#ada3a2')
    r(x+4,b,w-8,1,'#dfb995')
    r(x+6,b,3,1,'#ffe3a1')
    r(x+w-9,b,3,1,'#ffe3a1')
  }
  for(const a of [x-1,x+w-4]){
    r(a-1,y-5,7,31,dark)
    r(a,y-4,5,26,blue)
    r(a+1,y-4,3,26,glaze)
    r(a+1,y-4,1,26,bone)
    line(a+4,y,a+4,y+21,'#ffbb68')
    r(a,y+21,5,5,'#464768')
    r(a,y+21,5,1,cream)
    r(a+1,y+23,3,1,'#ffb469')
  }
}

export function bridge(p:Pen,x:number,y:number,w:number):void {
  const {r}=p
  for(let j=0;j<w;j++){
    const bow=Math.round(5*Math.sin(Math.PI*j/w))
    const k=x+j,b=y-bow
    r(k,b+3,1,36,dark)
    r(k,b+27,1,10,blue)
    r(k,b,1,25,j%10===0?'#393c60':'#757088')
    r(k,b+3,1,1,'#e9c197')
    r(k,b+20,1,1,'#e9c197')
    for(const v of [b-5,b+20]){
      r(k,v,1,4,dark)
      r(k,v+1,1,1,'#b2b2bf')
      r(k,v+6,1,3,dark)
      r(k,v+6,1,1,'#ffa353')
      if(j%9===0){
        r(k,v,2,9,dark)
        r(k,v+1,1,5,'#646783')
      }
    }
  }
  guide(p,x+1,y+28,6)
  guide(p,x+w-2,y+28,6)
}

export function quays({p,phone,padX,width}:Studio):void{
  if(phone){
    deck(p,161,95,111,222,15,17)
    deck(p,103,301,128,64,15,18)
    deck(p,-60,156,209,165,12,19,true)
    deck(p,-60,98,220,87,9,17)
    steps(p,78,182,34)
    bridge(p,141,222,30)
    reflections(p,113,385,34)
  } else {
    deck(p,-padX,155,290+padX,141,18,21,true)
    deck(p,-padX,92,331+padX,108,14,18)
    deck(p,386,85,padX+width-370,151,21,19)
    deck(p,350,210,239,91,19,19)
    steps(p,153,198,42)
    bridge(p,323,150,72)
    reflections(p,280,316,54)
    reflections(p,383,319,62)

  }
}
