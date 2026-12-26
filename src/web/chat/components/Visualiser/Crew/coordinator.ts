import { type Frame, clamp01, GLASS_SECONDS, glassAt, path } from './acting'
import type { Part, Layout } from './actors'
import { grip } from './crew'
import { type Pen, light } from '../Quayside/paint'

const ink='#17172f',bronze='#a55329',brass='#ffb347',paper='#fff0c8',mint='#86ffec'
type Glass={x:number;y:number;roll:number;exposed:number;flow:number}
export type Handling={dividers?:number;glass?:Glass}

// How far the sand has run, and the glass turning over once it has. Upside
// down and full is the same drawing as upright and empty.
const TURNS_AT=GLASS_SECONDS-.8
const sand=(k:number)=>({flow:k<TURNS_AT?clamp01((k-.5)/(TURNS_AT-.7)):0,roll:k<TURNS_AT?0:clamp01((GLASS_SECONDS-.1-k)/.6)})
// Set down, left standing while they look out over the water, and picked up.
const watching:readonly (readonly [number,number])[]=[[0,6.58],[.5,6.96],[.8,7.16],[2.4,7.16],[3,7.85],[6,8.6],[6.3,8.84],[8.7,8.95],[9.2,9.18],[9.5,9.32],[9.9,9.53],[11,9.53]]
function along(keys:readonly (readonly [number,number])[],k:number):number{
  let j=0
  while(j+2<keys.length&&k>keys[j+1][0])j++
  const [a,b]=keys[j],[c,d]=keys[j+1]
  return b+(d-b)*clamp01((k-a)/(c-a))
}
/** What the coordinator has in hand, which also moves the hands. */
export function handling(f:Frame,a:Part,t:number):Handling|undefined{
  if(a.tool==='dividers')return {dividers:1}
  if(a.tool==='sandglass'){
    const k=glassAt(a.id,t),held=handle(f,along(watching,k))
    return held.glass&&{glass:{...held.glass,...sand(k)}}
  }
  return undefined
}
/** Someone else's glass, which they keep in their hand. */
export function heldGlass(p:Pen,a:Part,f:Frame,moon:boolean,t:number):void{
  const [x,y]=f.wrist
  sandglass(p,{x:x+4,y:y-3,exposed:1,...sand(glassAt(a.id,t))},moon,t)
  grip(p,a.id,x,y,moon)
}

// All coordinates are in the coordinator's own frame, looking into the
// table. During the lookout the hand turns with the body, the glass stays put.
function handle(f:Frame,t:number):Handling{
  const [lean,lift,turn,tilt,hand,height]=path(t,[
    // Set the sandglass down and release the frame.
    [6.58,1,-1,1,-1,10,-18],
    [6.69,3,0,1,0,13,-16],[6.85,3,2,1,1,14,-11],[6.96,2,2,0,0,14,-11],
    [7.07,0,1,0,0,7,-7],[7.16,0,0,0,0,6,-7],
    // Look towards the water. Shield the eyes, drop the elbow, turn back.
    [7.46,1,-1,1,-1,9,-20],[7.85,1,0,0,0,10,-19],[8.22,0,0,1,-1,9,-19],
    [8.6,0,0,0,-1,8,-19],[8.74,0,1,0,0,8,-12],[8.83,0,1,0,0,6,-7],
    [8.95,1,1,0,1,6,-7],[9.18,3,2,1,1,14,-11],[9.32,3,2,1,1,14,-11],
    [9.53,1,0,0,-1,11,-16],[9.72,-1,1,0,0,6,-10],[9.88,0,2,0,1,5,-5],
  ])
  const pivot=t>=7.04&&t<7.29||t>=8.75&&t<9.02
  const watching=t>=7.16&&t<8.84
  f.view=pivot?'forward':watching?t>8.34?'near':'side':
    t>=6.51&&t<6.96||t>=9.14&&t<9.55?'side':'near'
  f.gaze=watching?-1:height<-12?0:1
  f.blink=t>7.03&&t<7.14||t>8.79&&t<8.9
  f.wrist=[hand,height]
  f.free=pivot?[-6,-7]:[-4+lean,-7+lift]
  f.foot=lean>=3||pivot?1:0
  f.loose=lean>=2?1:0
  Object.assign(f,{lean,lift,turn,tilt})
  const held=t<=6.96||t>=9.18
  return {glass:{x:held?hand+4:18,y:held?height-2:-13,roll:0,exposed:1,flow:0}}
}

function sandglass(p:Pen,item:Glass,moon:boolean,t:number){
  const {x,y,roll,flow,exposed}=item
  if(!exposed)return
  const {r,px,line,g}=p
  const frame=moon?mint:brass,angle=roll*Math.PI
  const c=Math.cos(angle),s=Math.sin(angle)
  const pt=(i:number,j:number):[number,number]=>[x+Math.round(c*i-s*j),y+Math.round(s*i+c*j)]
  // Shorten the cast shadow as the base meets the table.
  if(x>12)p.oval(x+1,-7,5,2,'#23163168')
  g.save()
  if(exposed<1){g.beginPath();g.rect(x-7,y-7,15,Math.round(exposed*14));g.clip()}
  for(const a of [-1,1]){
    line(...pt(-3,a*4),...pt(0,0),ink,2)
    line(...pt(3,a*4),...pt(0,0),ink,2)
    for(let j=1;j<5;j++)line(...pt(1-j,a*j),...pt(j-1,a*j),paper,2)
    const [u,v]=pt(-4,a*5),[i,j]=pt(4,a*5)
    line(u-1,v-1,i-1,j-1,ink,3);line(u,v,i,j,frame)
    px(u,v,paper)
  }
  for(let i=1;i<4;i++){
    if(flow<1-i*.21)line(...pt(1-i,-i-1),...pt(i,-i-1),bronze)
    if(flow>i*.21)line(...pt(i-3,5-i),...pt(4-i,5-i),bronze)
  }
  if(flow>0&&flow<1)r(x,Math.floor(t*12)%5+y-2,1,2,bronze)
  g.restore()
}

export function handleTools(p:Pen,a:Part,f:Frame,layout:Layout,tools:Handling,t:number):void{
  const {moon,phone}=layout,{line,px,r}=p
  const [u,v]=f.wrist
  p.at(a.x,a.y,phone,()=>{
    if(tools.glass)sandglass(p,tools.glass,moon,t)
    if(tools.dividers!==undefined){
      const k=tools.dividers
      const x=u+Math.round(10*k),y=v-Math.round(4*k)
      if(moon){
        const ny=y-Math.round(2*k)
        line(u,v,x,ny,ink,2);line(u,v,x,ny,mint)
        r(x-1,ny-1,3,3,paper)
        light(p,x,ny,8,8,'#83ecfb',.63*k)
        if(k>.75){r(x+1,y-6,2,1,mint);r(x+4,y-4,1,2,mint)}
      }else{
        const h=u+Math.round(6*k),j=v-Math.round(8*k)
        line(u,v,h,j,ink,3);line(u,v,h,j,brass,2)
        for(const n of [2,12]){
          const m=u+Math.round(n*k)
          line(h,j,m,v,ink,2);line(h,j,m,v,'#fff3b1')
        }
        r(h-1,j-1,4,3,ink);r(h,j-1,2,2,brass);px(h,j-1,paper)
      }
    }
    if(f.flip===phone)grip(p,0,u,v,moon)
  })
}
