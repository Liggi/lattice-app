import { isSeated, type Part } from './actors'
import {type Look} from './portrait'

export type Frame=Look & {
  lean:number; lift:number; turn:number; tilt:number; foot:number
  wrist:[number,number]; free:[number,number]; flip:boolean
  cup?:number; page?:number; lens?:number
  /** The brush is in their hand rather than in the easel's rail. */
  armed:boolean
  /** The arm on our side is held out straight, at something. */
  points?:boolean
}
type Key=readonly [number,...number[]]
export function path(t:number,keys:readonly Key[]):number[]{
  let j=0
  while(j+1<keys.length&&t>keys[j+1][0])j++
  const a=keys[j],b=keys[j+1]??a
  const u=b===a?0:Math.max(0,(t-a[0])/(b[0]-a[0]))
  return a.slice(1).map((n,i)=>Math.round(n+(b[i+1]-n)*u))
}
export const clamp01=(n:number):number=>Math.max(0,Math.min(n,1))

// The point of the brush, from the middle of the easel. Ink appears exactly along this path.
export const lettering=[
  [3.93,-5,-15],[4.08,-6,-18],[4.25,-4,-18],[4.42,-3,-17],[4.65,-1,-18],[4.78,1,-18],
  [4.93,-1,-21],[5.1,-6,-14],[5.21,-6,-15],[5.47,-4,-15],[5.65,-2,-15],[5.83,0,-15],
  [6,-2,-13],[6.19,-4,-9],[6.35,-2,-10],[6.51,0,-11]
] as const
const threeQuarter=(f:Frame,t:number,keys:readonly Key[])=>{
  const [lean,lift,turn,tilt,wx,wy,fx,fy]=path(t,keys)
  Object.assign(f,{lean,lift,turn,tilt})
  if(wx!=null)f.wrist=[wx,wy]
  if(fx!=null)f.free=[fx,fy]
}
function direct(f:Frame,seconds:number){
  const t=seconds%3.48
  threeQuarter(f,t,[
    [0,0,0,-1,0,7,-7],[.4,0,1,1,1,8,-10],[.87,2,1,1,0,11,-10],
    [1.25,3,1,1,0,12,-10],[1.4,2,0,0,-1,11,-12],[1.69,0,-1,-1,0,8,-10],
    [1.98,0,0,-1,0,8,-9],[2.17,1,1,1,1,9,-10],[2.75,2,1,1,1,11,-11],
    [2.97,1,2,1,0,10,-10],[3.47,0,0,-1,0,7,-7]
  ])
  f.view=t<.68||t>2.04&&t<2.7||t>3.1?'near':t>1.65&&t<2?'forward':'side'
  f.gaze=1;f.free=[-3+f.lean,-7+f.lift]
}
/** With a question out: facing you, one hand on the hip, a hand held out now and then. */
function ask(f:Frame,t:number){
  const k=t%5
  f.view='forward'
  f.wrist=k>1.45&&k<2.6?[8,-11]:[7,-6]
  f.free=[-7,-8];f.smile=true;f.blink=k>3.2&&k<3.38
  f.lift=k>.2&&k<.42||k>2.7&&k<3.1?1:0
}
function relax(f:Frame,a:Part,t:number){
  const {id}=a
  f.view='forward'
  // Whoever has a habit of their own leaves the tea to those whose habit it is.
  if((id===0||id===9)&&(!a.habit||a.habit==='tea')){
    const k=(t+id*.39+.8)%5.35
    f.view=k>2.57&&k<4.45?'near':'forward'
    f.flip=id===9
    f.cup=clamp01((k-.53)/.41)-clamp01((k-1.71)/.46)
    f.wrist=[6-Math.round(f.cup*3),-6-Math.round(f.cup*5)]
    if(f.cup>.9){f.blink=true;f.tilt=1}
    f.smile=true
  }else if(id===5||id===3||id===12){
    const stretch=(t+(id===5?.84:id*1.75))%6.9
    if(stretch<2.22){
      threeQuarter(f,stretch,[
        [0,0,0,0,6,-6,-6,-6],[.35,0,2,1,1,5,-9,-5,-9],
        [.6,0,0,0,-1,10,-18,-10,-18],[.88,0,-1,0,-1,10,-22,-11,-20],
        [1.42,-1,-1,-1,-1,10,-20,-11,-22],[1.8,0,0,1,0,10,-12,-10,-13],
        [2.21,0,1,0,1,6,-7,-6,-7]
      ])
      f.blink=stretch>.54&&stretch<1.67;f.smile=true
    }else{f.view=stretch<5?'near':'forward';f.wrist=[6,-8]}
  }else{
    const k=(t+id*2.2)%5
    f.flip=id%2===0;f.view=k>1.3&&k<3.5?'near':'forward'
    f.lean=k>1&&k<3.45?1:0;f.foot=k>2.3&&k<2.68?1:0
    f.wrist=k>1.72&&k<2.45?[7,-15]:[6,-6]
    f.free=[-5,-8]
  }
}

/** The lettering runs over and over while they make something. */
export const lettersAt=(t:number):number=>4+((t+1.5)%2.5)
/** At work with nothing that says at what: over their place, a hand to the chin, then to the work. */
function consider(f:Frame,id:number,t:number){
  const k=(t+id*1.7)%5.2
  threeQuarter(f,k,[
    [0,1,1,1,1,8,-8,-4,-6],[.5,2,2,1,1,10,-8,-4,-6],[1.1,2,1,1,0,9,-9,-4,-6],[1.6,1,2,1,1,11,-8,-4,-6],
    [2.1,0,0,0,0,7,-10,-4,-7],[2.4,0,0,0,-1,6,-14,-4,-8],[4.2,0,1,0,0,6,-14,-4,-8],[4.6,0,1,1,1,7,-9,-4,-6],[5.2,1,1,1,1,8,-8,-4,-6],
  ])
  f.view=k>.5&&k<1.7?'side':'near'
  f.gaze=k>2.4&&k<4.2?0:1
}
/** The glass is watched, looked away from and, once it has run, turned over. */
export const GLASS_SECONDS=11
export const glassAt=(id:number,t:number):number=>(t+id*2.9)%GLASS_SECONDS
function attend(f:Frame,id:number,t:number){
  const k=glassAt(id,t)
  threeQuarter(f,k,[
    [0,0,0,0,0,9,-14,-4,-7],[.5,0,0,0,0,8,-11,-4,-7],[3.2,0,1,1,1,8,-11,-4,-7],[3.8,0,0,0,-1,7,-9,-5,-7],
    [6.6,1,0,0,-1,7,-9,-5,-7],[7.2,0,1,1,1,8,-11,-4,-7],[10.3,0,0,1,1,8,-11,-4,-7],[11,0,0,0,0,9,-14,-4,-7],
  ])
  // Up from the glass and out over the water in the middle of it.
  f.view=k>3.8&&k<6.6?k>4.6&&k<5.8?'forward':'near':'near'
  f.gaze=k>3.8&&k<6.6?-1:1
  f.foot=k>5&&k<5.5?1:0
}

export function pose(a:Part,t:number):Frame{
  const {id,step,tool}=a
  const cycle=(t+id*2.13)%(3.4+(id%3)*.5)
  const f:Frame={view:'near',flip:a.face==='left',lean:0,lift:cycle<1.14?1:0,turn:0,tilt:0,
    wrist:[6,-7],free:[-6,-7],foot:0,blink:cycle>1.22&&cycle<1.39,gaze:0,
    loose:Math.round(.7*Math.sin(t*2.5+id)),smile:false,armed:false}
  if(step){
    // Walking hand counterbalances the leading boot.
    const hand=step.lead*step.rise
    f.view=step.view
    f.wrist=[5-hand,-8-Math.abs(hand)];f.free=[-4+hand,-7-Math.abs(hand)]
    f.lean=1;f.lift=step.rise>1?-1:0;f.loose=step.rise>1?1:-1
    if(step.view==='away'||step.view==='forward'){
      // Seen from in front or behind, the arms go up and down past the hips, and nobody leans to one side.
      const swing=Math.round(hand*.7)
      f.lean=0;f.wrist=[6,-7-swing];f.free=[-6,-7+swing]
    }
    return f
  }
  if(a.aside){
    // One foot back, a look at whoever is coming, and a nod as they go by.
    const k=(t+id*.7)%2.4
    f.view='near';f.lift=k>1.2&&k<1.5?1:0;f.tilt=k>1.2&&k<1.6?1:0;f.gaze=0;f.smile=true
    f.wrist=[5,-7];f.free=[-5,-7]
    return f
  }
  if(a.bearing==='asking'){ask(f,t);return f}
  if(a.bearing==='resting'){relax(f,a,t);return f}
  if(a.bearing==='unknown'){f.lift=0;f.blink=false;f.loose=0;return f}
  switch(tool){
    // The coordinator's glass and reports have scripts of their own, which also move the hands.
    case 'sandglass':if(id!==0)attend(f,id,t);break
    case 'folio':break
    case 'dividers':direct(f,t);break
    case 'telescope':{
      const k=(t+.84)%3.4
      threeQuarter(f,k,[
        [0,-2,0,0,-1,6,-7],[.33,-1,0,1,0,8,-10],
        [.59,1,1,0,0,10,-11],[.83,1,2,0,0,10,-12],
        [1.43,1,1,0,0,10,-13],[1.76,2,0,-1,0,11,-14],
        [2.03,1,1,0,0,10,-13],[2.41,1,2,0,0,10,-12],
        [2.66,1,2,0,0,10,-11],[2.9,-1,0,0,-1,7,-10],[3.39,-2,0,0,-1,6,-7]
      ])
      f.lens=clamp01((k-.18)/.35)-clamp01((k-2.61)/.38)
      f.view=f.lens>.28?'side':k>3.07?'forward':'near'
      f.free=[-4,-7]
      break
    }
    case 'pole':{
      f.lean=2;f.gaze=1;f.view='side';f.lift=1
      f.wrist=[9,path(t%3,[[0,-11],[.45,-7],[1.9,-7],[2.65,-12],[3,-11]])[0]]
      f.free=[-4,-6];break
    }
    default:consider(f,id,t)
  }
  if(a.stowing!==undefined){
    // Down from the work to the satchel at the hip, and up to see where they are going.
    const [u,v,lift]=path(a.stowing,[[0,f.wrist[0],f.wrist[1],f.lift],[.42,1,-7,2],[.6,-1,-6,2],[.85,5,-7,0],[1,5,-7,0]])
    f.wrist=[u,v];f.lift=lift;f.gaze=a.stowing<.6?1:0;f.lean=Math.round(f.lean*(1-a.stowing))
    if(a.stowing>.72)f.view='forward'
    else if(a.stowing>.3)f.view='near'
  }
  if(isSeated(a.place)&&f.lift>1)f.lift=1
  return f
}
