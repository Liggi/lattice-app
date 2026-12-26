import {type Pen, shadow, ink, deep, candle, random} from './paint'

type Contents='chart'|'read'

/** Open, seen from above. `page` is how far over a leaf has turned, from 0 to 1. */
export function book(p:Pen,x:number,y:number,page?:number):void {
  p.r(x-5,y-3,11,7,'#54273d')
  p.r(x-5,y-3,5,5,'#ffe6a2');p.r(x+1,y-3,5,5,'#fff4c2')
  p.r(x-4,y-2,3,1,'#c0815b');p.r(x+2,y-1,3,1,'#c0815b')
  p.px(x+3,y-3,'#de5153')
  if(page!==undefined){
    const a=Math.round(4-8*page)
    p.r(x+Math.min(0,a),y-4-Math.round(Math.sin(Math.PI*page)*2),Math.max(1,Math.abs(a)),5,'#fffbe0')
    p.r(x+a,y-4-Math.round(Math.sin(Math.PI*page)*2),1,5,'#c0815b')
  }
}

export function copies(p:Pen,x:number,y:number,n:number):void {
  const {r}=p
  for(let j=0;j<n;j++){
    const a=x+j%2,b=y-j*3
    r(a-4,b-3,9,4,ink)
    r(a-4,b-3,8,3,['#80354b','#21526b','#377067','#b85445'][j%4])
    r(a-3,b-2,7,1,'#f6d398')
  }
}

export function shelf(p:Pen,x:number,y:number,w:number):void {
  const {r}=p,R=random(x*4+y*17)
  r(x,y-12,w+4,16,shadow)
  r(x,y-27,w,28,ink)
  r(x+1,y-26,w-2,25,'#733847')
  const colors=['#b54e48','#d47d4f','#42658a','#a24b65','#428375','#a2946f']
  for(let j=0;j<3;j++){
    const a=y-j*7-2
    r(x+2,a-6,w-4,7,'#342339')
    for(let i=x+3;i<x+w-4;i+=2){
      const h=Math.round(3+R()*3)
      if(R()<.15)continue
      r(i,a-h,2,h,colors[Math.floor(R()*6)])
      r(i,a-h,1,h,'#3122367f')
      if(R()<.55)r(i,a-h+1,2,1,'#ffd597a4')
    }
    r(x+1,a,w-2,1,'#cf7050')
  }
  r(x-1,y-27,w+2,5,ink);r(x,y-26,w,3,'#af6251')
  r(x,y-24,w,1,'#f5a765')
}

export function seat(p:Pen,x:number,y:number):void {
  const {r}=p
  p.oval(x+2,y,14,4,shadow)
  for(const i of [-7,8]){
    r(x+i,y-15,3,16,ink)
    r(x+i+1,y-14,1,10,'#b87553')
  }
  r(x-9,y-14,21,6,ink)
  r(x-8,y-13,19,4,'#8f5250')
  r(x-8,y-13,19,1,'#f0a269')
  r(x-9,y-7,21,6,ink)
  r(x-8,y-6,19,3,'#a15b4f')
  r(x-8,y-4,19,1,'#eaa363')
}

export function chart(p:Pen,x:number,y:number,w:number,h:number,inked=true):void {
  const {r,px}=p
  r(x-1,y-1,w+2,h+2,'#713944')
  r(x,y,w,h,'#ffca81')
  r(x+1,y+1,w-2,h-2,'#ffe6a7')
  for(let j=0;j<h;j++){
    const a=Math.round(w*.39+Math.sin(j*.67)*2+j*.48)
    r(x+a,y+j,w-a-1,1,'#82c5bb')
    r(x+a,y+j,1,1,'#3d7983')
    if(inked&&j%2===1){
      px(x+a-3,y+j,'#d04b3a')
      if(j%3===0)r(x+a+3,y+j,3,1,'#d9eac6')
    }
  }
  r(x+2,y+2,4,1,'#9e5350');r(x+2,y+4,3,1,'#d8935e')
  if(inked){
    r(x+w-5,y+2,1,4,'#275878');r(x+w-6,y+3,3,1,'#275878')
    px(x+4,y+h-3,'#e4794a')
  }
}

export function desk(p:Pen,x:number,y:number,w:number,kind:Contents):void {
  const {r,line}=p
  const a=x-Math.floor(w/2)
  p.oval(x+2,y,w*.65,5,'#22132971')
  r(a+1,y-11,w-2,10,'#432339')
  for(const i of [a+1,a+w-5]) {
    r(i,y-12,5,13,deep);r(i+1,y-7,3,7,'#713741')
    r(i+1,y-5,1,4,'#bc694f')
  }
  r(a-1,y-18,w+2,14,ink);r(a,y-17,w,12,'#723c43')
  for(let j=0;j<3;j++) {
    r(a,y-17+j*3,w,2,'#b56548');r(a,y-17+j*3,w-1,1,'#cc7f56')
  }
  r(a,y-8,w,1,'#ffa363');r(a,y-6,w,1,'#9f4941')
  if(kind==='read') {
    book(p,x-4,y-12)
    copies(p,x+7,y-11,3)
    r(x-10,y-10,4,2,'#da4755')
  }else {
    chart(p,a+3,y-17,w-7,10)
    r(a+2,y-18,2,12,'#e29364');r(a+w-5,y-18,2,12,'#ffcf8a')
    r(a+2,y-18,1,12,'#fffbcf')
    r(a+w-3,y-10,3,3,ink)
    line(a+w-3,y-12,a+w-1,y-21,'#f7eed2')
    line(a+w-2,y-15,a+w+1,y-20,'#ffde93')
  }
}

export function rack(p:Pen,x:number,y:number,w:number):void {
  const {r}=p
  r(x-1,y-2,w+7,5,shadow)
  r(x,y-18,w,17,ink)
  r(x+1,y-17,w-2,15,'#884244')
  r(x+1,y-16,w-2,11,'#552b3d')
  for(const dx of [x,x+w-3]) {
    r(dx-1,y-23,5,23,ink)
    r(dx,y-22,2,21,'#b5684d')
  }
  r(x-3,y-24,w+6,4,ink)
  r(x-2,y-23,w+4,2,'#b86a54')
  r(x-2,y-23,w+4,1,'#ffb572')
  for(let j=0;j<(w-9)/12;j++) {
    const a=x+j*12+4,b=y-16-(j%2)
    if(j%2===0) chart(p,a,b,10,9)
    else {
      r(a,b,9,10,'#ffd597')
      r(a+1,b+1,6,1,'#a85854');r(a+1,b+3,5,1,'#c77654')
      r(a+1,b+5,6,1,'#b3996d')
      r(a+1,b+7,3,1,'#c56756')
    }
    r(a+3,b-1,2,2,'#a34743')
  }
}

export function easel(p:Pen,x:number,y:number):void {
  const {r,line}=p
  p.oval(x,y,11,3,shadow)
  for(const s of [-1,1]){
    line(x,y-27,x+s*8,y,ink,2)
    line(x,y-26,x+s*8,y,'#d88a51')
  }
  r(x-10,y-22,21,17,ink)
  r(x-9,y-21,19,15,'#a65143')
  chart(p,x-8,y-20,17,13)
  r(x-11,y-6,23,2,'#e08851')
  r(x-10,y-5,21,1,'#653440')
}
export function measure(p:Pen,x:number,y:number):void {
  const {r,line}=p
  // A marked sounding pole rests on the bottom next to the jetty.
  r(x-13,y-17,5,39,ink)
  for(let j=0;j<9;j++) {
    const b=y-16+j*4
    r(x-12,b,3,4,j%2?'#d04335':'#ffebc4')
    r(x-12,b,1,4,j%2?'#ff8853':candle)
    if(j%2===0)r(x-10,b+2,1,1,'#6b3f48')
  }
  line(x-6,y-6,x-10,y-7,ink,3)
  r(x-10,y-7,4,2,'#dc945b')
  r(x-14,y+20,7,1,'#aadfdb')
  r(x-18,y+22,16,1,'#abdfd8a6')
}
