import {type Frame,lettering,path} from './acting'
import { type Pen, light, shadow, ink, deep, lamp } from '../Quayside/paint'
import type { Layout, Part } from './actors'
import { chart } from '../Quayside/work'

const ivory='#fff5d4',brass='#efa04b',teal='#47efe0',silver='#aabddd'
const wave=(t:number)=>.5+.5*Math.sin(t)

function scroll(p:Pen,open:number):void{
  const {r,oval,px,line}=p
  // The chart lives in two tubes. It opens across a dark oak planning table.
  oval(0,0,23,5,shadow)
  for(const side of [-17,13]){
    r(side,-13,5,14,deep);r(side+1,-9,3,9,'#743e42')
    r(side+1,-9,1,8,'#c78350');r(side+1,-3,3,1,brass)
  }
  r(-20,-20,41,16,ink)
  for(let j=0;j<4;j++){
    r(-19,-19+3*j,39,3,'#834445')
    r(-19,-19+3*j,39,1,'#c6794c')
    r(-19,-18+3*j,39,1,'#ae604a')
  }
  r(-19,-7,39,1,'#ffac60');r(-18,-6,37,1,'#7b3b42')
  const a=-14,b=a+Math.round(open*25)
  if(b>a+1){
    p.g.save()
    p.g.beginPath();p.g.rect(a,-20,b-a,14);p.g.clip()
    chart(p,a,-19,26,11,false)
    // Mark the planned course and the surveyed pier. These marks persist
    // through the drawing pauses. They go away only with the paper.
    line(-7,-10,-3,-14,'#56786d');line(-3,-14,2,-14,'#56786d');line(2,-14,7,-17,'#56786d')
    for(let i=0;i<9;i++)r(-8+2*i,-10-Math.round(.8*i+Math.sin(i)),2,2,'#c54636')
    r(-10,-12,3,3,'#b84139');px(-9,-11,ivory)
    r(6,-18,3,3,ink);px(7,-17,ivory)
    p.g.restore()
  }
  for(const x of [a-2,b]){
    r(x-1,-21,5,15,ink);r(x,-20,3,13,'#bb6c48');r(x,-20,2,12,'#ffce78');r(x,-20,1,12,ivory)
    r(x,-8,2,1,'#864046')
  }
  if(open===0){
    line(-4,-9,7,-17,ink,2);line(-4,-9,7,-17,ivory)
    r(6,-14,6,5,ink);r(7,-14,4,2,'#6282a1')
  }
  lamp(p,17,-14)
  light(p,0,-14,37,24,'#ff9430',.14+.22*open)
}

function hologram(p:Pen,open:number,t:number):void{
  const {r,line,oval,px,poly}=p
  if(!open)return
  const rise=Math.round(open*13),b=-12-rise
  light(p,0,-13,41,28,'#00ecfa',.41*open)
  r(-7,-5,15,1,teal)
  oval(0,-13,15,4,'#1e879d');oval(0,-13,13,3,'#1b4b72')
  for(let i=-13;i<15;i+=3){
    const h=rise-2+Math.round(3*wave(i+t*2))
    r(i,-12-h,1,h,'#58e9fa5a')
  }
  // Closed contour lines rise one by one, with a narrow sweeping scan
  // travelling across the water below the headland.
  for(let j=0;j<rise;j++){
    const w=15-j*.74,x=-w+Math.round(j*.83),d=w-Math.round(j*.23),y=-14-j
    // A succession of illuminated contour slices. Keep the ridgeline and
    // the bright face of the cliff visible from the side.
    poly(j%3?'#166c94':'#58d8ce',x,y-1,x+2,y-3,d-5,y-3,d,y-1,d-2,y+1,0,y+2,x+3,y+2)
    if(j%3===0){
      line(x+1,y,0,y+1,teal);line(1,y+1,d,y,'#c1ffe8')
      px(x+1,y-1,ivory);px(d-2,y,ivory)
    }
  }
  for(let j=0;j<5;j++){
    const u=(wave(j*1.1+t*.7)+j*.2)%1
    const x=-14+j*7
    px(x,-14-u*rise,j%2?teal:'#bdf7f577')
  }
  const sweep=Math.round(26*wave(1.45*t))-13
  r(sweep,-18,1,6,'#b5ffe9');r(sweep-2,-13,5,1,'#dbffe3')
  if(rise>5){
    line(-8,b+3,-8,b+10,ivory)
    r(-8,b+2,5,3,'#ff8044');r(-8,b+2,4,1,'#ffcc6a')
    for(let i=0;i<8;i++)r(-8+i*2,b+9-Math.round(4*Math.sin(i*.5)),2,1,ivory)
    r(7,b,1,8,ivory);r(6,b-2,3,3,teal);px(7,b-1,ivory)
  }
  light(p,0,b,19,14,'#77fff4',.26)
}

export function table(p:Pen,layout:Layout,a:Part,t:number):void{
  const [x,y]=layout.stations[0],side=layout.phone?-1:1
  const centre=x+(layout.moon?layout.phone?-31:30:side*32)
  p.at(centre,y+2,layout.phone,()=>{
    if(layout.moon)hologram(p,a.open,t)
    else scroll(p,a.open)
  })
}

export function easelSpot(layout:Layout):[number,number]{
  const [x,y]=layout.stations[5]
  return [x+(layout.moon?21:19),y+(layout.moon?0:1)]
}
export function proof(p:Pen,layout:Layout,a:Part,t:number,f:Frame):void{
  const [x,y]=easelSpot(layout)
  const {r,px,line}=p
  p.at(x,y,false,()=>{
    const k=layout.moon
    r(-9,-21,18,14,k?'#283a58':'#7e4544')
    if(!a.open){
      if(k){r(-3,-15,6,1,'#417190');px(6,-9,teal)}
      else{line(-7,-20,7,-9,'#98574b');r(-3,-22,6,2,brass)}
      return
    }
    // The proof comes down over the board as they arrive.
    const sheet=Math.round(14*a.open)
    p.g.save();p.g.beginPath();p.g.rect(-9,-21,18,sheet);p.g.clip()
    // Off being shown to everybody, it leaves the board bare. A new sheet fills from the top: the coast, then the water, then the name.
    const grown=a.grown??9
    if(grown<0){p.g.restore();return}
    r(-9,-21,18,14,k?'#193f62':'#ffdd91')
    const rows=Math.min(14,Math.ceil(grown*24))
    for(let i=0;i<rows;i++){
      const coast=Math.round(4*Math.sin(i*.34)-i*.46)+3
      r(coast,-21+i,9-coast,1,k?'#2e86a1':'#76bfc6')
      px(coast,-21+i,k?teal:'#267686')
    }
    for(let i=0;i<Math.min(4,Math.floor((grown-.5)*16));i++){
      r(5-i*2,-12+i*2,2,1,k?'#51b4c6':'#a7e2d1')
      px(6-i*2,-13+i*2,k?'#227ab1':'#477da6')
    }
    r(-8,-21,14,1,k?'#3ba6bc':'#fff1c2')
    r(6,-21,3,2,k?'#55bada':'#ffe4af')
    px(6,-20,k?teal:'#ed9547')
    // One name lettered, the next begun.
    const text=k?'#ccffef':'#983741'
    for(const [start,end] of [[4.08,4.78],[5.21,5.65]]){
      const upto=start+(end-start)*(start===4.08?(grown-.68)/.18:(grown-.86)/.14)
      for(let s=start;s<=Math.min(end,upto);s+=.03){
        const [a,b]=path(s,lettering)
        r(a,b,1,start===4.08&&a%3?2:1,text)
      }
    }
    p.g.restore()
    light(p,0,-14,17,16,k?'#45eae6':'#ffe975',.25*a.open)
  })
  // The brush lives in the rail when it isn't in somebody's hand.
  if(!f.armed){
    r(x-11,y-7,11,3,ink);r(x-10,y-6,8,1,layout.moon?teal:brass)
    r(x-3,y-6,2,1,ivory)
  }
  // A hinged proof light. The lamp head clears the artist's working hand
  // and throws a wider cone as they pull it down over the sheet.
  const on=a.tool==='proof'?1:0
  const top=y-(layout.moon?27:24)
  const dx=Math.round(4*(1-on))
  line(x+10,y-16,x+10,top-3,ink,2)
  line(x+10,top-3,x+dx,top-6,ink,2)
  line(x+10,top-2,x+dx,top-5,layout.moon?silver:brass)
  r(x+9,top-4,3,3,ink);px(x+10,top-3,ivory)
  const lx=x+dx,ly=top-4+Math.round(on*3)
  line(x+dx,top-5,lx,ly+1,ink,2)
  r(lx-3,ly-2,7,3,ink);r(lx-5,ly,11,3,ink)
  r(lx-3,ly-1,7,2,layout.moon?'#537baa':'#b85232')
  r(lx-4,ly+1,9,1,layout.moon?teal:brass)
  px(lx-2,ly-1,ivory)
  if(on){
    r(lx-4,ly+2,9,1,ivory)
    p.poly(layout.moon?'#3efbd332':'#fff18844',lx-4,ly+2,lx+4,ly+2,x+13,y-5,x-13,y-5)
    if(layout.moon){
      const scan=Math.round(11*wave(t*2.8))
      r(x-9,y-20+scan,18,1,teal)
      light(p,x,y-20+scan,20,7,'#36ece2',.62)
    }else{
      light(p,x,y-20,19,21,'#ffc035',.64)
      r(x-8,y-8,15,1,ivory)
      for(let i=0;i<6;i++)px(x-8+3*i,y-8,ink)
    }
    light(p,lx,ly+2,16,12,layout.moon?teal:'#ffb446',.42)
  }
}

export function telescope(p:Pen,layout:Layout,a:Part,t:number,f:Frame):void{
  const [x,y]=layout.stations[9]
  const {line,r,oval,px}=p
  p.at(x,y,false,()=>{
    const lit=layout.moon?silver:'#db9558',colour=layout.moon?'#776fb4':'#8e5043'
    oval(-14,0,12,3,shadow)
    for(const b of [-23,-14,-5]){
      line(-14,-13,b,-1,deep,3);line(-13,-12,b,0,lit)
    }
    // Hinge around a fixed pivot. Both legs and lens stay on the pixel grid.
    const pivot=-17
    // The eye stays on the eyepiece while the far lens tracks the tide.
    const eye=-17+f.lift+f.tilt
    const looking=a.tool==='telescope'
    const right=looking?Math.round(-15+(eye+14)*(f.lens??0)):-18
    const h=Math.round(-14+(pivot+14)*a.open)
    const left=h+Math.round((h-right)*2)
    r(-16,-17,5,6,ink);r(-15,-16,3,5,colour)
    line(-26,left-2,-9,right-2,ink,6)
    line(-25,left-1,-9,right-1,brass,4)
    line(-24,left,-8,right,lit,2)
    line(-24,left-1,-8,right-1,ivory)
    r(-15,h-2,4,7,ink);r(-14,h-1,2,5,colour);r(-14,h-1,2,1,ivory)
    r(-27,left-4,6,10,ink);r(-26,left-3,4,8,lit)
    r(-27,left-2,3,6,'#216c81');r(-27,left-2,2,3,teal)
    r(-11,right-1,4,5,ink);r(-10,right,2,3,lit)
    r(-21,left,2,4,colour);px(-21,left,ivory)
    if(looking){
      light(p,-25,left,11,10,'#65fff2',.2+.24*wave(t*3))
      px(-26,left-1,ivory)
    }
  })
}
