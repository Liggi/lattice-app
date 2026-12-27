import { type Pen, lattice, light, studio } from '../Quayside/paint'
import { wearing } from '../Elsewhere/dress'
import type { Layout, Part } from './actors'
import { easelSpot } from './instruments'

const gold='#ff903c',orange='#ffa351',aqua='#42f1fa'
type Place=readonly [number,number]
const lamps=(moon:boolean,phone:boolean):Place[]=>moon?
  phone?[[39,159],[158,172],[15,237],[55,308],[166,352],[220,126]]:
    [[60,166],[118,142],[284,138],[46,215],[102,278],[238,283],[279,265],[360,272],[457,289],[539,197],[476,164]]:
  phone?[[30,136],[64,265],[148,129],[187,129],[80,333],[162,257]]:
    [[66,154],[125,250],[227,246],[351,261],[272,142],[301,129],[386,129],[243,95],[218,63],[508,180]]

// Break a long reflection at the joints in the paving. The lettered chart,
// lens and people are painted over the reflection, so its light never
// bleaches out a face. The few sharp glints sit inside a much broader glow.
function streak(p:Pen,x:number,y:number,w:number,h:number,cold=false){
  const {r}=p
  for(let j=0;j<h;j++){
    const n=lattice(x+y,j+14)
    if(n<.37)continue
    const d=w*(.28+n*.67),l=(n-.5)*d*.65
    r(x+l-d/2,y+j,Math.max(1,d),1,cold?'#5cefeb24':'#ff9c4d2e')
    if(n>.81)r(x+n-1,y+j,Math.max(1,d*.34),1,cold?'#91fffc68':'#ffca8467')
  }
}

type Layers = ReturnType<typeof studio> & {glow:Pen}
const overlays=new Map<string,Layers>()
function pools(layout:Layout){
  const {moon,phone,stations}=layout
  const dress=wearing(),k=`${moon} ${phone} ${dress?.key}`
  const cached=overlays.get(k)
  if(cached)return cached
  const glow=studio(phone).p
  const s={...studio(phone),glow},{p,padX,padY,height,width}=s
  const {r,poly,px,g}=p
  const hue=dress?.veilOf??(moon?'#141849':'#181c4d')
  g.globalAlpha=dress?.veil??1
  const vignette=g.createRadialGradient(width*.52,height*.47,42,width*.52,height*.47,phone?246:346)
  vignette.addColorStop(0,hue+'18');vignette.addColorStop(.42,hue+'33')
  vignette.addColorStop(.84,hue+'42');vignette.addColorStop(1,hue+'67')
  g.fillStyle=vignette;g.fillRect(-padX,-padY,p.w,p.h)
  g.globalAlpha=1
  if(dress?.near){
    light(glow,phone?108:262,phone?196:188,phone?86:130,56,moon?'#8fb8ff':gold,.3)
  }else if(moon){
    // The sun catches the silver tops. The crew work in the long shadow
    // below the concourse. A pool of light escapes from the airlock, where there is one.
    if(!dress?.country){
      const x=phone?47:242,y=phone?116:117
      poly('#16153d46',-44,y+5,x+63,y+3,x+36,y+42,-30,y+53)
      poly('#fc965634',x-10,y-8,x+10,y-8,x+25,y+24,x+6,y+33,x-36,y+29)
      streak(p,x-5,y+3,21,25)
      light(glow,x,y-9,56,52,orange,.45)
      light(glow,x+20,y-59,75,44,'#71c5ff',.22)
      light(glow,x-4,y-30,62,21,'#ff9a51',.20)
    }
    light(glow,phone?92:372,35,122,44,'#ff7988',.32)
    light(glow,phone?124:117,7,64,50,'#af81ff',.21)
    light(glow,phone?231:517,48,65,43,'#ff9286',.28)
  }else if(dress?.country){
    // Nobody's windows light the ground here.
    light(glow,phone?175:345,53,66,56,'#5caedc',.32)
  }else{
    const x=phone?57:144,y=phone?91:108
    poly('#21154338',-14,y+2,x+53,y+1,x+84,y+21,-42,y+51)
    for(const u of [x-51,x,x+26]){
      poly('#ff9f5420',u-11,y-4,u+11,y-4,u+24,y+19,u-12,y+19)
      streak(p,u+4,y+1,18,21)
      light(glow,u,y-13,48,50,gold,.30)
    }
    light(glow,x-7,y-23,83,43,'#ff8761',.23)
    light(glow,phone?175:345,53,66,56,'#5caedc',.32)
    light(glow,phone?4:286,15,103,45,'#da87ab',.29)
    if(!phone){
      for(const u of [456,484,511]){
        streak(p,u-2,121,13,14);light(glow,u,107,47,37,gold,.42)
      }
    }
  }
  for(const [x,y] of dress?.near?[]:lamps(moon,phone)){
    const n=lattice(x,57)
    const d=Math.round((n-.5)*30)
    poly('#16123c41',x-2,y+17,x+2,y+17,x+d+3,y+32,x+d-4,y+32)
    const spill=moon?'#ffaf73':gold
    light(glow,x,y+18,28,14,spill,.23)
    light(glow,x,y,25,29,spill,.24)
    streak(p,x,y+20,6,9)
  }
  // Cast shadows under each station. The stone underneath catches the sky.
  for(const [id,dx,w] of [[0,phone?-31:31,23],[1,22,15],[5,20,11],[7,28,18],[9,-13,12]]){
    const [x,y]=stations[id]
    const a=x+dx
    poly('#17153960',a-w,y-3,a+w,y-2,a+w-8,y+8,a-w-8,y+7)
    r(a-w+1,y,w*2,2,'#110e3858')
    if(id===7)streak(p,a,y+1,w,7,moon)
  }
  // Small chips of colour where petals gather at the edge of the paving.
  const beds=moon?phone?[[4,179],[94,306],[17,318],[138,172]]:[[89,122],[184,188],[137,291],[442,294],[535,160]]:
    phone?[[12,145],[128,97],[24,263],[131,269]]:[[49,110],[160,165],[265,126],[80,277],[424,134],[516,203]]
  if(!dress?.near)for(const [x,y] of beds){
    for(let j=0;j<15;j++){
      const u=x+Math.round(36*(lattice(j,x)-.5)),v=y+4+Math.floor(lattice(j,y)*9)
      const col=j%4===0?'#ffe19082':j%3===0?'#fc988299':moon?'#82dbce55':'#ac987666'
      r(u,v+1,2,1,'#29174462');px(u,v,col)
      if(j%4===0)px(u+1,v-1,col)
    }
    light(glow,x,y+1,30,16,moon?'#35e0d5':'#ffa643',.13)
  }
  overlays.set(k,s)
  return s
}

function plume(p:Pen,x:number,y:number,t:number,weight:number){
  const {g,oval}=p
  g.save()
  g.globalCompositeOperation='screen'
  for(let j=0;j<24;j++){
    const u=(j/24+t*.45)%1
    const a=x+7*u+Math.sin((u*2-t*.6)*6)*u*4+(lattice(j,13)-.5)*u*9
    const b=y-23*u+Math.round(lattice(j,2)*3)
    g.globalAlpha=weight*.23*Math.sin(u*Math.PI)
    oval(a,b,1+u*4,1+u*2,j%3?'#a2d2ff':'#ffdbe0')
  }
  g.restore()
}

function landing(p:Pen,phone:boolean,t:number,parked:boolean){
  const {r,px,line}=p
  const x=phone?180:470,y=phone?105:100,k=phone?.72:1
  const u=(t/5.5)%1
  const out=Math.sin(Math.PI*Math.min(1,u*1.5))**2
  // The ship stays firmly on its landing gear. Its two fans freewheel,
  // the vent breathes out, and a running light travels round the pad.
  if(parked)for(const [dx,dy] of [[-33,-23],[29,13]]){
    const cx=x+dx*k,cy=y+(dy-17)*k
    for(let i=0;i<4;i++){
      const a=t*(2.4+dx*.015)+i*Math.PI*.5
      const d=Math.cos(a),e=Math.sin(a)
      line(cx+d*2*k,cy+e*k,cx+d*6*k,cy+e*3*k,'#8edfee99')
    }
    light(p,cx,cy,14*k,9*k,aqua,.24+.23*out)
    r(cx-1,cy-1,3,1,'#adffff')
  }
  if(parked)plume(p,x+36*k,y-20*k,t,out*.85)
  const q=t*.68
  for(let j=0;j<12;j++){
    const a=j*Math.PI/6,dx=(76*k-3)*Math.cos(a),dy=(33*k-2)*Math.sin(a)
    const f=Math.max(0,Math.cos(a-q))**12
    if(f<.04)continue
    light(p,x+dx,y+dy,14,7,orange,f*.65)
    px(x+dx,y+dy,'#fffaba')
  }
  const pulse=Math.max(0,Math.sin(t*3.8))**15
  if(parked)light(p,x+45*k,y-22*k,13,13,'#ff4540',pulse*.95)
  // A small meteor moves in the distant sky.
  const at=(t+1.4)%9
  if(at<1.4){
    const x=(phone?39:350)-53*at,y=(phone?-9:1)+at*16
    const opacity=Math.sin(at/1.4*Math.PI)
    for(let i=1;i<28;i++){
      p.g.globalAlpha=opacity*(1-i/28)
      px(x+i,y-i*.3,'#aef6ff')
    }
    p.g.globalAlpha=1
    light(p,x,y,10,7,'#aaecff',opacity*.6)
    r(x,y,2,1,'#fffef9')
  }
}

/** The light and shade that lie over all that stands still. */
export function shade(p:Pen,layout:Layout):void{
  const layer=pools(layout)
  p.add(layer.p,-layer.padX,-layer.padY)
  p.g.save()
  p.g.globalCompositeOperation='screen'
  p.g.globalAlpha=wearing()?.lamps??1
  p.add(layer.glow,-layer.padX,-layer.padY)
  p.g.restore()
}

/** The shuttle's own lights are only there while it is `parked`. */
export function weather(p:Pen,layout:Layout,parts:readonly Part[],t:number,parked=true):void{
  const {phone,moon,stations}=layout,{lamps:bright=1,petals=['#ff7885','#ffb866'],near}=wearing()??{}
  shade(p,layout)
  if(moon&&!near)landing(p,phone,t,parked)
  // Distant spray and reflected light under the arch.
  if(!moon&&!near){
    const x=phone?170:344,y=phone?62:70
    light(p,x,y,52,20,'#81ffff',.24+.07*Math.sin(t*2))
    for(let j=0;j<22;j++){
      const u=(t*.5+j*.14)%1
      const k=x+(lattice(j,121)-.5)*(phone?40:52)-u*5
      p.g.globalAlpha=.095*Math.sin(u*Math.PI)
      p.oval(k,y-9*u+2*Math.sin(u+j),2+7*u,2+4*u,'#ccffff')
    }
    p.g.globalAlpha=1
  }
  for(const [x,y] of near?[]:lamps(moon,phone)){
    const strength=bright*(.21+.05*Math.sin(t*4.1+x)+.04*Math.sin(t*6.7-y))
    light(p,x,y,18,18,orange,strength)
  }
  for(const a of parts){
    // The light goes with the place, whoever is there.
    const {place:id,open}=a
    if(id!==0&&id!==5&&id!==1&&id!==9||open===0)continue
    const [x,y]=stations[id]
    const [u,v]=id===5?easelSpot(layout):[x+(id===0?(phone?-29:29):id===1?20:-17),y]
    const c=moon&&id!==1?aqua:gold
    const power=(a.bearing==='working'?1:.74)*open*bright
    const exposure=power*(id===5&&a.tool==='proof'?.88:id===9?.33:.64)
    light(p,u,v-9,id===0?52:42,37,c,exposure*.55)
    light(p,u,v+3,id===0?39:27,11,c,exposure*.53)
    p.g.globalAlpha=power
    streak(p,u,v+3,id===5?10:20,id===5?6:10,moon)
    p.g.globalAlpha=1
  }
  // A few petals rather than a particle curtain. The reflected speck and
  // the petal meet at the bottom of each drift.
  const count=!petals?0:phone?13:29
  for(let j=0;j<count;j++){
    const u=(lattice(j,77)+t*(.09+lattice(j,23)*.07))%1
    const x=lattice(j,2)*pools(layout).width-18*u+6*Math.sin(u*10+j)
    const y=(moon?118:68)+lattice(j,22)*(phone?210:146)+35*u
    const flutter=Math.sin(u*27+j)
    const d=moon?0:Math.round(24*(1-u))
    p.g.globalAlpha=Math.sin(u*Math.PI)*.73
    if(!moon)p.r(x,y+d,3,1,'#261e3d88')
    p.r(x,y,moon?1:2+flutter,1,moon?'#90fffb':petals![j%2])
    p.px(x+1,y+Math.sign(flutter),moon?'#ffffff':'#ffdeb0')
    p.g.globalAlpha=1
  }
}
