import { isGesture } from '@/utils/work-gestures'
import { seal } from '../Deskwork/seals'
import { isSeated, type Layout, type Part } from './actors'
import { lookOf } from '../Elsewhere/dress'
import { headroom } from './portrait'
import { type Pen, light } from '../Quayside/paint'
import { miniature } from './miniatures'

const ink='#17142c',midnight='#1a1b35'
/** One drawing in twelve of a second, the rate the glass was drawn to form at. */
const RATE=12

// The half widths of hand-cut scan lines. Draw the two sides together, on
// whole pixels, so one-pixel lips survive even a very small viewport.
function shape(p:Pen,y:number,rows:readonly number[],colour:string){
  for(const w of rows)p.r(-w,y++,2*w+1,1,colour)
}

function glass(p:Pen,moon:boolean):void{
  const {r,px}=p
  const [field,shadow,edge,half,light,shine]=moon
    ?['#151f38bc','#1b2447','#32406e','#536797','#809ed7','#b8eee8']
    :['#211735bc','#2a1e3e','#51304f','#7d5368','#d38983','#ffe9bd']
  const widths=[3,5,7,8,8,9,9,10,10,10,10,10,10,10,9,9,8,7,5,3]
  for(let i=0;i<widths.length;i++){
    const y=i-10,w=widths[i]
    const border=Math.max(1,w-(widths[i+Math.sign(y)]??-1))
    r(-w,y,border,1,ink);r(w+1-border,y,border,1,ink)
    if(w>=border)r(-w+border,y,2*(w-border)+1,1,field)
  }
  // A narrow reflection of the warm windows and one of the water.
  r(-3,-9,7,1,half);r(-5,-8,11,1,edge);r(-3,-8,7,1,shadow)
  r(-5,-8,3,1,half);r(-7,-7,3,1,half)
  r(-6,-7,2,1,shine);px(-7,-6,shine);r(-8,-5,1,2,light)
  r(-9,-3,1,5,edge);px(-9,-2,half);px(-9,-1,light)
  r(4,-8,2,1,light);r(6,-7,2,1,half)
  r(7,-6,1,2,edge);r(8,-5,1,2,half);r(9,-3,1,5,edge)
  r(-8,4,1,2,edge);px(-7,6,half);r(-4,7,8,1,edge)
  r(-3,8,6,1,half);r(4,7,2,1,half);px(7,6,light)
  r(8,4,1,2,half);px(9,2,light)
  // A smaller, overlapping bubble continues down to the crown of the hat.
  r(-1,9,7,2,ink);r(0,10,5,2,ink)
  r(0,8,5,2,edge);r(1,10,3,1,half);r(3,9,2,1,light)
  r(-2,10,4,4,ink);r(-1,11,2,2,light);px(-1,11,shine)
}

// Two small cels on the ascent. The attachment stays put as the top
// inflates. The pearl left at the end carries no stale activity.
function pearl(p:Pen,moon:boolean,big:boolean){
  const {oval,r,px}=p
  const edge=moon?'#6687bc':'#b67377',shine=moon?'#b5eeed':'#ffdda6'
  r(-2,9,5,4,ink);r(-1,11,2,2,edge);px(-1,11,shine)
  const x=big?0:1,y=big?4:7,w=big?7:4
  oval(x,y,w,w,ink);oval(x,y,w-1,w-1,moon?'#212544':'#362139')
  r(x-1,y-w+1,3,1,edge);r(x+1,y+w-2,2,1,edge)
  r(x-w+2,y-(big?4:2),2,1,shine);px(x-w+1,y-1,edge)
}

const goneFor=({gone}:Part):number=>gone===undefined?Infinity:Math.floor(gone*RATE)
/** The middle of their thought. Its tip is just above the different hats and tied-up hair. */
function thoughtAt(a:Part,moon:boolean):[x:number,y:number]{
  const id=lookOf(a.id),tall=moon||id===1||id===5||id===11
  return [a.x+(id===5?1:0),a.y-(isSeated(a.place)?(moon?44:43):tall?46:id===0?45:44)-headroom(id)]
}

/** While they do one of the five things that show in their hands, which it is takes the place of the kind of work. */
function sealed(p:Pen,a:Part,moon:boolean):boolean{
  const {doing,activity}=a,kind=doing?.kind
  if(!doing||!isGesture(kind))return false
  const frame=Math.floor(doing.age*RATE),left=Math.floor((doing.long-doing.age)*RATE)
  p.at(...thoughtAt(a,moon),false,()=>{
    // With nothing there before or after it, it forms and goes as any other does.
    if(!activity&&Math.min(frame,left)<2){pearl(p,moon,Math.min(frame,left)===1);return}
    glass(p,moon)
    p.at(0,frame<5?[2,0,-1,0,0][frame]:0,false,()=>seal(p,kind,doing.age))
  })
  return true
}

export function thought(p:Pen,a:Part,moon:boolean):void{
  if(sealed(p,a,moon))return
  const {activity}=a,gone=goneFor(a)
  if(!activity&&gone>1)return
  p.at(...thoughtAt(a,moon),false,()=>{
    if(!activity){
      pearl(p,moon,gone===0)
      return
    }
    // Only the first few frames after a real change get a glint. The glass
    // stays where it is when one thought takes the place of another.
    const frame=Math.min(5,Math.floor(a.since*RATE))
    if(frame<2&&!a.replaced){
      pearl(p,moon,frame===1)
      if(frame===1)p.at(0,4,false,()=>miniature(p,activity,'small'))
      return
    }
    glass(p,moon)
    if(frame<5){
      p.at(0,[2,0,-1,0,0][frame],false,()=>miniature(p,activity,frame<2?'small':'full'))
      const x=frame*3-6
      p.r(x-1,Math.abs(x)>4?-7:-9,3,1,moon?'#b5eeed':'#ffdda6')
    }else miniature(p,activity,'full',a.since)
  })
}

/** They have said something nobody has opened: a pale balloon with lines of writing in it. */
export function words(p:Pen,x:number,y:number,moon:boolean):void{
  const {r}=p
  p.at(x,y-46,false,()=>{
    shape(p,-10,[8,10,11,11,11,11,11,11,11,11,11,11,11,10,8],ink)
    shape(p,-9,[8,10,10,10,10,10,10,10,10,10,10,10,8],moon?'#dff6f5':'#fff0cf')
    r(-2,4,6,2,ink);r(-1,6,4,2,ink);r(0,8,2,1,ink)
    r(-1,3,4,3,moon?'#dff6f5':'#fff0cf');r(0,6,2,1,moon?'#dff6f5':'#fff0cf')
    const line=moon?'#2d6a86':'#8d5140'
    r(-7,-6,14,2,line);r(-7,-2,11,2,line);r(-7,2,5,1,line)
  })
}

/** The same while they are still at work: small, on the edge of the bubble that says what they are at. */
export function wordsToo(p:Pen,a:Part,moon:boolean):void{
  const {r}=p,[x,y]=thoughtAt(a,moon),line=moon?'#2d6a86':'#8d5140',face=moon?'#dff6f5':'#fff0cf'
  p.at(x+11,y-9,false,()=>{
    shape(p,-5,[5,6,6,6,6,6,6,6,5],ink)
    r(-5,3,4,3,ink)
    shape(p,-4,[5,5,5,5,5,5,5],face)
    r(-4,3,2,2,face)
    r(-3,-2,7,1,line);r(-3,0,5,1,line)
  })
}

// Shared enamel and metal edges. Only the person who needs an answer
// gets the gold face and the solid point of a speech balloon.
export function question(p:Pen,x:number,y:number):void{
  const {r,px}=p
  p.at(x,y-46,false,()=>{
    light(p,0,0,23,21,'#ffa32a',.32)
    shape(p,-11,[6,8,9,10,11,11,11,11,11,11,11,11,11,11,11,11,10,9,8,6,4,3,2,1,0],ink)
    shape(p,-10,[6,8,9,10,10,10,10,10,10,10,10,10,10,10,10,9,8,6,3,2,1,0],'#b05429')
    shape(p,-10,[5,8,9,10,10,10,10,10,10,10,10,10,10,10,9,9,7,4,3,2,1,0],'#ff9922')
    shape(p,-9,[6,8,9,9,9,9,9,9,9,9,9,9,9,8,7,5,2,1,0],'#ffc433')
    shape(p,-9,[5,7,8,9,9,9,9,9,9,9,9,8,8,7,5],'#ffdd56')
    r(-7,-8,15,1,'#ffe980');r(-6,-10,12,1,'#ffec94')
    r(-5,-10,6,1,'#fffddb');r(-8,-8,3,1,'#fffddb')
    r(-9,-7,1,3,'#fffad1');px(-8,-7,'#fffad1')
    r(8,2,1,2,'#fff2a2');px(7,4,'#fff2a2')
    for(const [d,c] of [[1,'#fff3a6'],[0,midnight]] as const){
      r(-2,-7+d,5,1,c);r(-3,-6+d,7,1,c);r(-4,-5+d,9,1,c)
      r(-4,-4+d,3,2,c);r(2,-4+d,3,2,c);r(1,-2+d,3,1,c)
      r(0,-2+d,3,2,c);r(-1,-1+d,3,2,c)
      r(-1,3+d,3,3,c)
    }
  })
}

/** The rows of a point, from its widest. */
const down=(wide:number):number[]=>Array.from({length:wide+1},(_,i)=>wide-i)
/** The arrow over whoever has their card open, just above what is over their head, or above their head when nothing is. It comes down with a thought that goes. A desktop shows the picture smaller, so there it is drawn larger. */
export function pointer(p:Pen,a:Part,{moon,phone}:Layout):void{
  const wide=phone?4:7
  let [x,y]=thoughtAt(a,moon)
  if(a.bearing==='asking'||(a.unheard&&!a.activity)){
    const at=a.bearing==='asking'?a.asksAt:undefined
    x=at?.[0]??a.x;y=(at?.[1]??a.y)-46-headroom(lookOf(a.id))-(a.bearing==='asking'?11:10)
  }else{
    const cel=isGesture(a.doing?.kind)?2:a.activity?a.replaced?2:Math.floor(a.since*RATE):1-goneFor(a)
    y+=cel>1?-10:cel===1?-3:cel===0?3:14
  }
  p.at(x,y-wide-5,false,()=>{
    shape(p,0,[wide,...down(wide+1)],ink)
    shape(p,1,down(wide),moon?'#9bffff':'#fff4b4')
  })
}
