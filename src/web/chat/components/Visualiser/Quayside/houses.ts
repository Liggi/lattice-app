import { type Pen, ink, shadow, candle, random, light, lamp, gull } from './paint'
import { ivy, pot, blooms } from './garden'
import { wall } from './harbour'
import { wearing } from '../Elsewhere/dress'

const roofs=[
  ['#41223e','#63253c','#8c3546','#a23d49','#bc514a','#d76149','#ed835a','#ffb96f'],
  ['#18243f','#1e354e','#26506a','#30627a','#3d7985','#509194','#7fb2a1','#ffc37f'],
  ['#241f42','#30274d','#42355c','#54436a','#605581','#806887','#b8767b','#f8ad75']
]

// Broad planes broken by narrow courses of clay or copper tiles. Hips and ridge
// caps catch the warmest light, while the last few rows turn into the shade.
function roof(p:Pen,x:number,y:number,w:number,h:number,c:number,hip:number):void {
  const {r,line,poly}=p,F=(wearing()?.roofs??roofs)[c],R=random(x*91+y*83)
  poly(ink,x-3,y+3,x+hip-2,y-h-2,x+w-hip+2,y-h-2,x+w+3,y+3)
  for(let j=0;j<h;j++){
    const a=Math.round(hip*(1-j/h))
    r(x+a,y-h+j,w-2*a,1,F[3])
  }
  for(let j=0;j<h;j+=5){
    const row=y-h+j,a=x+Math.round(hip*(1-j/h)),b=x+w-(a-x)
    for(let left=a;left<b;){
      const size=Math.min(b-left,5+Math.round(3*R())),ht=Math.min(5,h-j)
      const n=Math.min(6,Math.floor(4.55+R()*1.24-j*1.6/h-(left-x)/w*.9))
      r(left,row,size,ht,F[n-1])
      r(left+1,row,Math.max(1,size-1),ht-1,F[n])
      if(R()<.77) r(left+1,row+2,1,2,F[n+1])
      if(R()<.56) r(left+1,row+3,size-2,1,F[n+1])
      if(R()<.52) r(left+2,row,Math.max(1,size-3),1,F[n-1])
    left+=size
    }
  }
  for(const side of [0,1]){
    const a=side?x+w:x,dx=side?-1:1
    poly(side?F[1]:F[5],a,y+1,a+dx*hip,y-h,a+dx*(hip+10),y)
    for(let j=0;j<h;j+=5){
      const u=1-j/h
      r(side?a-hip-10+j*.22:a+hip*u,y-h+j,j*(hip+8)/h,1,side?F[2]:F[4])
    }
    line(a,y,a+dx*hip,y-h,F[1],2);line(a+dx,y,a+dx*(hip+1),y-h,F[6])
    line(a+dx*(hip+10),y,a+dx*hip,y-h,F[1],2)
    line(a+dx*(hip+9),y,a+dx*hip,y-h,F[6])
  }
  r(x-1,y,w+4,5,ink)
  r(x,y,w+2,2,F[1]);r(x,y,w+2,1,F[6])
  r(x+4,y+3,w-7,1,'#8d4a45')
  r(x+hip-4,y-h-4,w-hip*2+9,6,ink)
  r(x+hip-3,y-h-3,w-hip*2+7,3,F[3])
  r(x+hip-3,y-h-3,w-hip*2+7,1,F[7])
  for(let j=hip+1;j<w-hip;j+=9)r(x+j,y-h-3,1,3,F[1])
}

function windowFrame(p:Pen,x:number,y:number,w:number,h:number,flowers:boolean,lit=true):void {
  const {r,px}=p
  r(x-3,y-h-2,w+6,h+5,'#653543')
  r(x-2,y-h-1,w+4,h+3,ink)
  r(x-1,y-h,w+2,h+1,'#753439')
  r(x,y-h,w,h,lit?'#ca4f30':'#334661')
  for(let i=0;i<w;i+=5){
    const a=x+i
    r(a,y-h,4,h-1,lit?'#ff953e':'#486789')
    r(a,y-h+3,4,h-6,lit?'#ffcb63':'#6089a0')
    if(i%3===0)r(a,y-h+2,1,h-5,lit?candle:'#8e9ab1')
    if(i>0)r(a-1,y-h,1,h,'#8a4035')
    px(a+1,y-3,lit?'#fff496':'#fd9967')
  }
  r(x,y-h+4,w,1,'#7b3838')
  r(x-3,y,w+6,3,'#482738')
  r(x-3,y,w+6,1,'#e49768')
  if(lit) light(p,x+w/2,y-h/2,w*1.64,h*1.35,'#ff7323',.46)
  if(flowers){
    r(x-3,y+1,w+6,5,ink)
    r(x-2,y+1,w+4,3,'#985048')
    blooms(p,x-2,y+2,w+3,true)
  }
}
function door(p:Pen,x:number,y:number):void {
  const {r,oval,line,px}=p
  oval(x,y-24,13,9,'#5e3545')
  r(x-13,y-24,27,24,'#5e3545')
  oval(x,y-24,11,8,ink)
  r(x-11,y-24,23,24,ink)
  oval(x,y-24,9,6,'#ff9948')
  r(x-9,y-23,19,23,'#58323e')
  for(let i=-8;i<=8;i+=4){
    r(x+i,y-22,3,20,'#8d4740')
    r(x+i,y-13,1,11,'#ac5344')
  }
  r(x-9,y-24,19,2,'#70323a')
  r(x-8,y-22,17,1,'#db7150')
  r(x,y-30,1,6,'#813638')
  line(x-6,y-28,x-3,y-24,'#813638')
  line(x+6,y-28,x+3,y-24,'#813638')
  windowFrame(p,x-4,y-10,9,8,false)
  r(x+6,y-8,2,2,'#ffc86d')
  px(x+6,y-8,'#fff8b0')
  for(const s of [-1,1]) {
    r(x+s*13,y-22,2,23,'#d69872')
    r(x+s*13-2,y-23,6,3,'#673a44')
    r(x+s*13-1,y-23,5,1,'#f1b872')
  }
  r(x-15,y,31,4,ink)
  r(x-14,y,29,2,'#dc9270')
  r(x-16,y+3,33,3,'#623746')
  r(x-16,y+3,33,1,'#f1a76f')
  light(p,x,y+2,24,12,'#ff7427',.32)
}

function chimney(p:Pen,x:number,y:number):void {
  const {r,poly}=p
  poly(shadow,x-5,y,x+8,y,x+27,y+15,x+10,y+15)
  r(x-7,y-26,15,27,ink)
  for(let j=-23;j<=-2;j+=4) {
    r(x-6,y+j,13,3,'#98414a')
    r(x-6,y+j,3,3,'#d0674b')
    r(x+4,y+j,3,3,'#683148')
    r(x+(j%8< -3?-2:2),y+j,1,3,'#4c293e')
  }
  r(x-9,y-28,19,7,ink)
  r(x-8,y-27,17,5,'#995255')
  r(x-8,y-25,17,1,'#fcad6b')
  r(x-6,y-27,13,2,ink)
}
/** From a chimney whose top is here. `sec` is null in the still picture. */
export function smoke(p:Pen,x:number,y:number,sec:number|null):void {
  for(let i=0;i<8;i++){
    const u=sec===null?i:(i+sec*.55)%8
    const c=sec===null||u>1&&u<6.5?'#b9a7b220':'#b9a7b210'
    p.oval(x+Math.sin(u*.85+(sec??0)*.35)*2-u*1.3,y-u*4,2+u*.8,3+u*.38,c)
  }
}
/** The reading room's pennant, from the top of its pole. */
export function pennant(p:Pen,x:number,y:number,sec:number|null):void {
  for(let i=0;i<16;i++){
    const wave=sec===null?0:Math.round(Math.sin(sec*4.6-i*.5)*Math.min(1.4,i*.16))
    const top=y+1+Math.round(i*.15)+(i>11?(i-11):0)+wave,bottom=y+7+wave-(i>9&&i<13?1:0)
    if(bottom<top)continue
    p.r(x+2+i,top,1,bottom-top+1,'#983548')
    if(i<10)p.px(x+2+i,top,'#ff8a55')
  }
}

function gable(p:Pen,x:number,y:number,size:number,clock:boolean):void {
  const {r,line,poly,oval,px}=p
  const w=size
  poly('#17132c80',x-w,y,x-1,y-2*w,x+w+14,y)
  poly('#442238',x-w,y+5,x,y-w-7,x+w,y+5)
  poly('#d68961',x-w+4,y+2,x,y-w-3,x+w-4,y+2)
  for(let j=-w+4;j<w-3;j+=5) {
    r(x+j,y-w+Math.abs(j),2,w-Math.abs(j)+3,'#a55b51')
  }
  for(const s of [-1,1]){
    line(x,y-w-9,x+s*(w+5),y+2,ink,4)
    line(x,y-w-8,x+s*(w+5),y+3,'#873b40',2)
    line(x,y-w-8,x+s*(w+5),y+3,'#fcac68')
    line(x,y-w-3,x+s*(w-1),y+4,'#613345',2)
    line(x,y-w-1,x+s*(w-3),y+3,'#ffd089')
  }
  r(x-w,y+4,w*2+4,3,'#43253a')
  r(x-w,y+4,w*2+4,1,'#ed9558')
  if(clock) {
    const v=y-8
    oval(x,v,12,12,ink);oval(x,v,11,11,'#be6843')
    oval(x,v,10,10,'#77403d');oval(x,v,9,9,'#ffda74')
    oval(x-1,v,7,8,'#fff0a6')
    for(let i=0;i<12;i++) {
      const angle=i*Math.PI/6
      px(x+Math.round(Math.cos(angle)*8),v+Math.round(Math.sin(angle)*8),'#763244')
    }
    line(x,v,x+4,v-4,'#532437',2);line(x,v,x-5,v-2,'#582541',2)
    r(x,v,2,2,'#bd5650')
    light(p,x,v,22,21,'#ff913e',.34)
  } else {
    oval(x,y-4,6,6,ink);oval(x,y-4,5,5,'#de7650')
    oval(x,y-4,4,4,'#ffcf64');r(x,y-8,1,9,'#83333c')
    r(x-4,y-4,9,1,'#83333c')
    light(p,x,y-4,13,12,'#ff7c2a',.5)
  }
}

// The reading room has a high cross-gable over the entry. The print mill
// across the channel has a lower copper roof and a drive shaft over water.
export function house(p:Pen,x:number,y:number,w:number,mill=false,lit=true):void {
  const {r,poly,oval}=p,entry=x+w-(mill?35:49),h=mill?39:43
  poly('#16153396',x-5,y-38,x+w+8,y-38,x+w+26,y+10,x+12,y+10,x-5,y+3)
  r(x-4,y-20,w+10,23,'#321f39')
  r(x-1,y-h-2,w+3,h+3,ink)
  r(x,y-h,w,h,mill?'#806069':'#b27062')
  for(let a=0;a<h;a+=4){
    r(x,y-a,w,1,mill?'#513b50':'#945253')
    r(x,y-a+1,w,1,mill?'#b47e6c':'#cc856b')
  }
  wall(p,x-1,y-7,w+2,9)
  for(let a=0;a<w;a+=18){
    if(Math.abs(a+x-entry)<16)continue
    r(x+a,y-h,4,h-3,'#472638')
    r(x+a,y-h,1,h-3,'#db895d')
    r(x+a,y-h+6,4,1,'#df965f')
  }
  for(const a of [x,entry-20,entry+18,x+w-3]){
    r(a-1,y-h,5,h+1,ink)
    r(a,y-h,3,h-3,'#7b3c41')
    r(a,y-h,1,h-2,'#e09559')
    r(a-1,y-4,5,4,'#502f40')
    r(a-2,y-7,7,3,'#3d2838')
    r(a-2,y-7,7,1,'#c08360')
  }
  r(x,y-h,w,10,'#261832a6')
  r(x,y-h+9,w,2,'#47283d')
  door(p,entry,y)
  const n=Math.max(1,Math.floor((entry-x-18)/28))
  for(let j=0;j<n;j++) {
    const a=x+8+Math.round((entry-x-26)/n*j)
    r(a-5,y-25,28,16,mill?'#24374c':'#723b46')
    windowFrame(p,a,y-11,19,15,j%2===0||!mill,lit)
  }
  if(!mill)windowFrame(p,entry+24,y-11,14,14,true)
  lamp(p,entry-17,y-15)
  pot(p,entry+19,y+3,true)
  roof(p,x-9,y-h-2,w+17,mill?39:48,mill?1:0,mill?17:13)
  if(w>106){
    chimney(p,x+22,y-h-29)
    const a=x+Math.floor(w*.38)
    r(a-12,y-h-21,25,17,ink);r(a-10,y-h-20,21,14,'#a55c4c')
    windowFrame(p,a-6,y-h-8,14,10,false,!mill)
    gable(p,a,y-h-19,12,false)
    gull(p,x+w*.51,y-h-(mill?46:55),true)
  }
  if(!mill){
    const v=y-h-2
    gable(p,entry,v,26,true)
    r(entry,v-52,2,20,ink)
    r(entry,v-52,1,17,'#de9562')
    oval(entry,v-52,2,2,'#ffa65d')
    ivy(p,x-4,v+4,20,14)
    ivy(p,x+w-10,v+3,17,21)
  } else {
    gable(p,entry,y-h-1,17,false)
    ivy(p,x+w-11,y-h,19,22)
    ivy(p,x-7,y-h,20,12)
  }
  light(p,entry-14,y-3,70,31,'#ff6e36',.18)
}

/** The white water where a turning wheel meets the stream. */
export function wash(p:Pen,x:number,y:number,size:number,angle=0):void {
  const {r,oval,px}=p
  oval(x+2,y+size,Math.round(size*1.2),6,'#a1ece399')
  for(let i=0;i<34;i++){
    const a=x+Math.cos(i*12+angle*.28)*size,b=y+size-Math.cos(i*6.1+angle*8)*3
    r(a,b,1+Math.cos(i)*2+2,1,'#adeade')
    px(a-1,b-3,'#bdedd5')
  }
}
export function wheel(p:Pen,x:number,y:number,size:number,angle=0):void {
  const {r,line,oval,px}=p
  for(const dx of [6,0]){
    const t=x+dx
    for(const [sizeOffset,col] of [[0,ink],[1,'#a85440'],[2,'#663342'],[3,'#803541']] as const){
      const rad=size-sizeOffset
      for(let a=0;a<Math.PI*2;a+=.02) {
        px(t+Math.cos(a)*rad,y+Math.sin(a)*rad,col)
      }
    }
    for(let i=0;i<10;i++) {
      const a=i*Math.PI/5+.12+angle,tx=t+Math.cos(a)*(size-1),ty=y+Math.sin(a)*(size-1)
      line(t-1,y-1,tx-1,ty-1,ink,4)
      line(t,y,tx,ty,dx?'#613643':'#a65740',2)
      if(!dx){
        line(t,y,tx,ty,'#de8250')
        r(tx-2,ty-1,11,4,ink)
        r(tx-1,ty,9,2,'#87443c');r(tx-1,ty,8,1,'#f09052')
      }
    }
  }
  for(let a=0;a<Math.PI*2;a+=.022) {
    px(x+Math.cos(a)*size,y+Math.sin(a)*size,a>2.9?'#ffba67':'#bb6844')
  }
  oval(x,y,6,6,ink);oval(x,y,5,5,'#ffae5e');oval(x,y,4,4,'#a45244')
  oval(x,y,2,2,'#432936');px(x-1,y-1,'#ffd375')
}

export function canopy(p:Pen,x:number,y:number,w:number):void {
  const {r}=p
  r(x,y-24,w,25,'#21173385')
  r(x,y-43,w,26,ink)
  for(const a of [x+1,x+w-5]){
    r(a,y-41,5,41,ink)
    r(a+1,y-39,3,39,'#9e514b')
    r(a+1,y-35,1,34,'#eba363')
  }
  for(let a=x;a<x+w;a+=8){
    const on=(a-x)%16===0
    r(a,y-42,8,18,on?'#c14b4a':'#f0ba7f')
    r(a,y-42,8,2,on?'#833045':'#bb7358')
    r(a,y-40,1,14,on?'#db584b':'#ffdca0')
    r(a,y-28,8,2,on?'#ff9561':'#ffe6a1')
    r(a,y-26,8,7,on?'#853142':'#c9805c')
    r(a+1,y-19,6,1,on?'#923348':'#d98860')
    r(a,y-22,8,1,on?'#bf4051':'#f8ba77')
  }
  r(x-1,y-43,w+2,2,'#48283b')
  lamp(p,x+w-2,y-8)
}
