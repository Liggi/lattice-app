// The harbour shares Home's lattice, noise and colour helpers. Each artist draws in
// whole picture pixels. The camera crops the extra landscape beyond the playable area.
import { surface, type Pen } from './surface'
import { foregroundDepth, plan } from './places'

export { random, lattice, mix, noise, lerp, clamp, rgb, surface } from './surface'
export type { Pen } from './surface'
export const ink = '#211932'
export const deep = '#16172e'
export const shadow = '#17133377'
export const candle = '#fff4b4'

export type Studio = {p:Pen;padX:number;padY:number;width:number;height:number;phone:boolean}
export function studio(phone: boolean,dry=false):Studio {
  const size=plan(phone)
  const p = surface(size.width + size.padX*2, size.height + size.padY*2 + foregroundDepth(phone),dry)
  p.g.translate(size.padX,size.padY)
  return { p, ...size }
}

export function light(p:Pen, x:number,y:number,rx:number,ry:number,colour:string,amount:number):void {
  const {g}=p
  g.save()
  g.translate(x,y)
  g.scale(rx,ry)
  g.globalCompositeOperation='screen'
  g.globalAlpha=amount
  const grad=g.createRadialGradient(0,0,0,0,0,1)
  grad.addColorStop(0,colour)
  grad.addColorStop(.28,colour+'ad')
  grad.addColorStop(.68,colour+'36')
  grad.addColorStop(1,colour+'00')
  g.fillStyle=grad
  g.fillRect(-1,-1,2,2)
  g.restore()
}

export function lamp(p: Pen,x:number,y:number, tall=0):void {
  const {r,px,line,oval}=p
  if (tall) {
    oval(x,y,7,2,shadow)
    r(x-2,y-tall,5,tall,ink)
    r(x-1,y-tall,3,tall,'#5a3c45')
    r(x-1,y-tall,1,tall,'#ad6451')
    r(x-3,y-4,7,5,ink)
    r(x-2,y-4,5,1,'#cb8452')
    r(x-2,y-2,4,2,'#66404b')
    y-=tall
  }
  r(x-4,y-9,9,10,ink)
  r(x-5,y-10,11,2,ink)
  r(x-3,y-12,7,3,ink)
  r(x-1,y-13,3,2,ink)
  r(x-3,y-9,7,8,'#b74528')
  r(x-2,y-8,5,6,'#ffa039')
  r(x-1,y-7,2,5,candle)
  px(x+2,y-7,candle)
  r(x-4,y-10,7,1,'#ad6e51')
  line(x-3,y-11,x-1,y-12,'#efa668')
  light(p,x,y-5,21,22,'#ff6720',.61)
  light(p,x,y-5,7,8,'#ff941d',.94)
  if (tall) light(p,x,y+tall,27,12,'#fc682c',.22)
}

export function post(p:Pen,x:number,y:number,height=13):void {
  const {r,oval,px}=p
  oval(x+1,y,6,2,shadow)
  r(x-3,y-height,7,height+1,ink)
  r(x-2,y-height,5,height,'#5b3543')
  r(x-2,y-height,2,height,'#aa5544')
  r(x+1,y-height,1,height,'#824645')
  r(x-3,y-height+3,7,2,'#302636')
  r(x-3,y-height+3,6,1,'#94816a')
  oval(x,y-height,4,2,ink)
  oval(x,y-height-1,3,1,'#a7614f')
  r(x-2,y-height-2,4,1,'#f6b073')
  px(x-1,y-height-1,'#81505a')
}

export function rope(p:Pen, ax:number,ay:number,bx:number,by:number,drop:number,festoon=false):void {
  const n=Math.max(1,Math.round(Math.hypot(ax-bx,ay-by)))
  const lights=['#ff8844','#ffc48a','#75d5cc','#ffb352']
  for(let k=0;k<=n;k++){
    const u=k/n,x=ax+(bx-ax)*u,y=ay+(by-ay)*u+4*drop*u*(1-u)
    p.r(x,y,1,2,ink)
    if(!festoon)p.px(x,y,'#d79767')
    if(festoon&&k%11===6){
      const c=lights[Math.floor(k/11)%4]
      p.r(x,y+1,1,2,ink);p.r(x-1,y+3,3,3,c);p.px(x,y+4,candle)
      light(p,x,y+4,8,9,c,.35)
    }
  }
}

export function crate(p:Pen,x:number,y:number):void {
  const {r,line}=p
  r(x-8,y-16,17,17,ink)
  r(x-7,y-15,15,6,'#ac6555')
  r(x-7,y-9,15,9,'#684050')
  for(let k=-6;k<8;k+=4) r(x+k,y-14,1,14,'#41283b')
  for(const a of [-8,-1]) r(x-7,y+a,15,1,'#c87a52')
  line(x-6,y-8,x+4,y-2,'#9c5845',2)
  line(x-5,y-8,x+6,y-2,'#ce8255')
  r(x-7,y-15,15,1,'#f39a61')
  r(x-7,y-9,1,8,'#ec9d67')
}

export function barrel(p:Pen,x:number,y:number):void {
  const {r,oval}=p
  oval(x,y,9,3,shadow)
  r(x-7,y-13,15,12,ink);oval(x,y-1,6,2,ink)
  for(let k=-6;k<=6;k++) r(x+k,y-14,1,15-Math.abs(k)/4,['#563247','#824746','#bd6951','#9b5442','#643740'][Math.floor((k+6)/3)])
  for(const a of [-9,-4]) {
    r(x-7,y+a,15,2,'#35273e')
    r(x-5,y+a,8,1,'#758196');r(x-5,y+a,3,1,'#dba574')
  }
  oval(x,y-13,7,3,ink)
  oval(x,y-13,6,2,'#d58f63');oval(x,y-13,5,1,'#794448')
}

/** `dip` lowers its head to look at the ground, `ruffle` lifts its wing. */
export function gull(p:Pen,x:number,y:number,mirror=false,dip=0,ruffle=false):void {
  p.at(x,y,mirror,()=>{
    p.r(-4,-3,7,3,'#aca8b9')
    p.r(-5,-4,8,2,'#ffe6c3')
    p.r(1,-6+dip,3,4,'#fff7d0')
    p.r(4,-5+dip,2,1,'#ff9562')
    p.r(-5,-3,4,1,'#72677f')
    if(ruffle){p.r(-6,-5,5,2,'#fff7d0');p.r(-7,-6,3,1,'#aca8b9')}
    p.px(3,-5+dip,'#4d3951')
    p.px(1,0,'#e58863')
  })
}

export function smallBoat(p:Pen,x:number,y:number,flip=false):void {
  p.at(x,y,flip,()=>{
    const {r,line,poly,oval}=p
    oval(0,3,35,12,'#12204188')
    r(-33,8,63,1,'#68b5c574')
    poly(deep,-32,-4,-24,-10,14,-10,24,-7,34,0,28,6,15,13,-20,13,-29,7)
    poly('#533149',-30,-4,-22,-9,13,-9,31,0,26,5,13,12,-19,12,-28,6)
    poly('#935047',-30,-4,-22,-8,13,-8,30,0,14,9,-21,9,-28,5)
    poly('#351e37',-28,-5,-20,-9,13,-9,28,-2,14,5,-18,5,-28,0)
    poly('#71404a',-24,-1,-19,-5,14,-5,24,-1,13,4,-19,4)
    line(-30,-4,-22,-9,'#ffc082');r(-22,-9,36,1,'#ffb97c')
    line(14,-9,32,-1,'#e0895a');line(32,-1,14,7,'#f7a260')
    r(-20,6,36,1,'#f3a861');line(-31,-3,-21,6,'#ffce8d')
    for(const x of [-17,-5,11]){
      r(x,-8,5,13,'#34253a');r(x,-8,4,13,'#b26850');r(x,-8,1,13,'#e89867')
    }
    line(-19,0,17,-7,'#3c2639',2);line(-19,0,17,-7,'#ffcc89')
    r(-23,0,8,2,'#de8a58')
    line(-5,2,19,12,'#eab367');line(14,11,21,13,'#ffd785',2)
    r(-19,8,34,1,'#49848b');r(-18,9,2,2,'#f9c582')
    r(-23,16,30,1,'#d89a7a72');r(6,17,19,1,'#7b8dba65')
    lamp(p,-13,0)
  })
}
