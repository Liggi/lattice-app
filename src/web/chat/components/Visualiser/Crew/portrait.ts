// Portraits of the crew. All directions are local to the
// actor. The shadow side of a face takes its colour from the evening.
import { surface, type Pen } from '../Quayside/paint'
import { figureOf, firstAs } from '@/utils/cast'
import { wearing } from '../Elsewhere/dress'
import { behindFace, onFace, overFace } from './folk'
import { CLOTH, HAIR, rim, silver, SKIN, type Ramp } from './palette'
export { rim, silver }

export type View = 'forward'|'near'|'side'|'away'
const night='#23213e', frost='#eefffd', sun='#fff1a5', mint='#69ffe1'
const hair:Ramp[]=[
  ['#19152b','#35243b','#653a46','#b36550'],
  ['#41182f','#8e2636','#d94a36','#ff9460'],
  ['#161731','#302953','#60518a','#a879a2'],
  ['#673038','#ac5234','#f19846','#ffe480'],
  ['#261635','#552862','#9750ab','#dc93cc'],
  ['#533749','#986069','#e19480','#fff0c1'],
  ['#17122a','#372042','#683152','#aa5c69'],
]
const skin:Ramp[]=[
  ['#823543','#c86049','#ffae72','#ffdb99'],
  ['#612637','#983a30','#d77543','#ffa265'],
  ['#531e3b','#783048','#bd5745','#fd925f'],
  ['#872840','#df6c53','#ffb984','#ffe49b'],
]
const rain:Ramp=['#8e261f','#d3451a','#ff8218','#ffcf54']
const teal:Ramp=['#1c3557','#146e7f','#22bdad','#8ff8d0']
const red:Ramp=['#681c40','#b42b47','#f65555','#ffb77e']
const moss:Ramp=['#133e49','#247354','#70b362','#cfe771']
const violet:Ramp=['#3f2461','#694497','#a17be5','#d5c8ff']
const rust:Ramp=['#781f36','#ac413a','#de6941','#ffbc77']
const sky:Ramp=['#1c3061','#365d8e','#539fca','#8ff1ec']
const swatches:readonly [hair:number,skin:number,fabric:Ramp,trim:string][]=[
  [0,0,rain,mint],[2,1,teal,sun],[3,3,red,sun],[6,2,sky,'#ffab47'],
  [0,0,moss,'#ffad59'],[1,3,red,mint],[0,1,violet,sun],[6,2,moss,'#ff9980'],
  [5,3,rust,mint],[4,0,violet,mint],[5,2,teal,sun],[0,3,red,'#ffd875'],[3,1,sky,'#ff907a'],
]
export function clothes(id:number):{h:Ramp;s:Ramp;c:Ramp;trim:string}{
  const who=figureOf(id)
  if(who){
    const s=SKIN[who.skin]
    // With no hair, what is behind the face is more of their head.
    return {h:who.hair==='bald'||who.hair==='monk'?[s[1],s[1],s[2],s[3]]:HAIR[who.tint],s,c:CLOTH[who.cloth],trim:CLOTH[who.trim][2]}
  }
  const [h,s,c,trim]=swatches[id]
  return {h:hair[h],s:skin[s],c,trim}
}
export type Look={view:View; blink:boolean; gaze:number; loose:number; smile:boolean; /** How far the mouth is open, from 0 to 2. */ mouth?:number; /** Eyes on something held low, under half-closed lids. */ down?:boolean; /** From behind, but round far enough to the right for a cheek to show. */ round?:boolean}

// The three faces, from the brow to under the chin, lit from the right. A digit
// is a step of the skin's own ramp and `k` the outline. Hair, a hat or a visor
// covers the top rows. The eyes are on the same line in all of them, so that a
// head can turn without the face jumping.
const FACES:Record<Exclude<View,'away'>,{x:number;rows:readonly string[]}>={
  forward:{x:-6,rows:[
    '.11222222233.',
    '.11222222233.',
    '.12222222233.',
    '.12222222233.',
    '1122222222332',
    '1122222222331',
    '0122222222321',
    '.11222222221.',
    '.k111222211k.',
    '..kkkkkkkkk..',
  ]},
  near:{x:-3,rows:[
    '01122222233',
    '01122222333',
    '01122222333',
    '01122222233',
    '01122222233',
    '01122232233',
    '01122222232',
    '0k11222221k',
    '.kkkkkkkkk.',
  ]},
  side:{x:0,rows:[
    '01222233',
    '01222333',
    '01222333',
    '01222233',
    '01222233',
    '01222233',
    '01222232',
    '0k11221k',
    '.kkkkkk.',
  ]},
}
/** Each eye's white and pupil, across. The white is on the outside from in front, and behind the pupil from an angle. */
type Eye=readonly [white:number,pupil:number,width:number]
const EYES:Record<Exclude<View,'away'>,readonly Eye[]>={
  forward:[[-4,-3,2],[4,2,2]],
  near:[[-1,0,2],[4,5,1]],
  side:[[3,4,2]],
}
const lash='#2c1530'
function visage(p:Pen,id:number,look:Look,moon:boolean){
  if(look.view==='away')return
  const {r,px,oval}=p
  const {h,s}=clothes(id)
  const {view}=look
  const front=view==='forward'
  const {x:left,rows}=FACES[view]
  if(!front)r(left-1,-5,rows[0].length+2,8,h[0])
  for(const [j,row] of rows.entries())for(let i=0,k=0;i<row.length;i=k){
    while(row[k]===row[i])k++
    if(row[i]!=='.')r(left+i,j-3,k-i,1,row[i]==='k'?rim:s[+row[i]])
  }
  if(!front){
    oval(left-1,1,2,2,h[0]);r(left-2,0,3,3,s[1]);r(left-2,0,2,2,s[2])
    px(left-1,1,s[0]);px(left-1,3,id===5?mint:sun)
    if(view==='side')r(8,0,1,2,rim)
  }
  const eye=look.down?1:look.gaze<0?-1:0
  for(const [white,x,width] of EYES[view]){
    const a=Math.min(white,x)
    r(a,eye-1,width+1,1,s[1])
    if(look.down){
      // The lid follows the eye down.
      if(look.blink)r(a,eye+1,width+1,1,lash)
      else{r(a,eye,width+1,1,lash);r(white,eye+1,1,1,'#fff0bb');r(x,eye+1,width,1,rim)}
      continue
    }
    // Shut a little above the mouth, or the two run together from an angle.
    if(look.blink&&look.smile){
      r(a+1,eye,Math.max(1,width-1),1,lash);px(a,eye+1,lash);px(a+width,eye+1,lash)
    }else if(look.blink)r(a,eye+1,width+1,1,lash)
    else{
      r(white,eye+1,1,2,'#fff0bb');r(x,eye,width,3,rim)
      if(width>1)px(x,eye,moon?'#aae9ff':'#fff6ce')
    }
  }
  if(id in WIRE)glasses(p,id,view,look.blink)
  if(look.mouth){
    const x=front?0:view==='near'?3:5,y=front?4:3,wide=look.mouth>1?1:0
    r(x-1,y,3,1,rim);r(x-1,y+1,3,wide,'#b8434a')
    if(front){px(-2,y,s[0]);px(2,y,s[0])}
  }else if(front){
    // The corners are always up a little, and a smile brings them out.
    const corner=s[look.smile?0:1]
    r(-1,4,3,1,s[0]);px(-2,3,corner);px(2,3,corner)
  }else{
    const x=view==='near'?3:5
    if(look.smile)r(x-1,3,3,1,s[0])
    else r(x,3,2,1,s[0])
  }
}

// Round frames, clear of the pupils, with one arm back to the ear. Dark ones on
// the darker face read as shadows round the eyes, so those are steel blue.
const WIRE:Record<number,string>={4:'#4a3557',10:'#4d7288'}
function glasses(p:Pen,id:number,view:Exclude<View,'away'>,shut:boolean){
  const {r,px}=p,wire=WIRE[id]
  for(const [white,x,width] of EYES[view]){
    const a=Math.min(white,x),b=a+width
    r(a,-1,width+1,1,wire);r(a,3,width+1,1,wire)
    if(view!=='near'||a<0)r(a-1,0,1,3,wire)
    r(b+1,0,1,3,wire)
    if(!shut)px(white,0,'#aff7ea')
  }
  if(view==='forward')px(0,0,wire)
  else if(view==='near'){px(3,0,wire);r(-4,0,2,1,wire)}
  else r(-1,0,3,1,wire)
}

function knot(p:Pen,x:number,y:number,h:Ramp,light:string,loose:number){
  const {oval,r,line,px}=p
  oval(x,y,5,5,rim);oval(x,y,4,4,h[0]);oval(x,y-1,4,3,h[1])
  oval(x+1,y-2,3,2,h[2]);r(x,y-4,3,1,h[3]);r(x+2,y-3,2,1,h[3])
  line(x-3,y-2,x-2,y-3,h[2]);r(x-3,y,2,1,h[2])
  r(x+1,y,3,1,h[1]);px(x+2,y-1,h[3])
  line(x-2,y+3,x+2,y+2,rim,2);line(x-2,y+3,x+2,y+2,light)
  // The tied end lags the head on stops and turns.
  line(x-1,y+3,x-5,y+5+loose,rim,2)
  line(x-1,y+3,x-5,y+5+loose,light)
}

function locks(p:Pen,id:number,look:Look):void{
  const {r,oval,line,px}=p
  const {h,trim}=clothes(id)
  const front=look.view==='forward',side=look.view==='side',back=look.view==='away'
  const a=front?0:side?4:2
  if(id===5)knot(p,front?-4:-6,-8+look.loose,h,trim,look.loose)
  if(id===7)for(const x of [-6,5])knot(p,x,-6+look.loose,h,trim,-look.loose)
  if(id===3){
    for(const [x,y] of [[-6,-5],[-3,-8],[2,-8],[6,-5],[-7,-1],[7,-2]]){
      oval(x,y,4,4,rim);oval(x,y,3,3,h[0]);oval(x+1,y-1,2,2,h[1])
      r(x+1,y-3,2,1,h[2]);px(x+2,y-2,h[3])
    }
  }
  if(id===9||id===11||id===6){
    r(-8,-4,15,10,rim);r(-7,-2,13,8,h[1]);r(-6,3,9,4,h[0])
    r(5,1,4,5,rim);r(6,0,2,5,h[2])
    r(-8,3,5,4,rim);r(-7,2,4,4,h[1]);r(-6,2,1,4,h[2])
  }
  if(id===2||id===8){
    for(let i=0;i<5;i++){
      const x=-6-(i%2)-Math.round(i*look.loose*.46)
      oval(x,1+i*2,3,2,rim);oval(x,1+i*2,2,1,h[i%2+1]);px(x+1,i*2,h[3])
    }
    r(-9,8,5,2,trim)
  }
  oval(0,-2,8,8,rim);oval(0,-2,7,7,h[0]);oval(1,-4,6,5,h[1])
  oval(2,-5,5,4,h[2]);r(0,-9,4,1,h[3]);r(4,-8,2,1,h[3])
  line(-6,-5,-4,-7,h[2]);r(-5,-4,2,2,h[1])
  if(back){
    // From the crown down to the nape, with the light still from the upper right.
    r(-6,0,12,4,h[1]);r(-5,3,10,2,h[0])
    for(const [x,u,a,b,c] of [[-5,-6,-5,3,0],[-3,-6,-4,3,1],[-2,-7,-2,4,0],[0,-7,0,3,2],[2,-7,2,4,1],[4,-6,4,3,2],[5,-4,5,2,0]])line(x,a,u,b,h[c])
    r(-1,-8,3,1,h[2]);r(1,-9,4,1,h[3]);r(3,-7,2,2,h[3]);px(-3,-7,h[2]);px(5,-5,h[2])
    r(-3,5,6,1,h[0]);return
  }
  // Ears, sideburns and the sweep of the fringe are layered after the face.
  if(a>=2){
    r(-6,-2,4,4,h[1]);r(-7,-1,3,2,h[2])
    line(-7,2,-4,4,h[0],2);px(-6,-1,h[3])
  }
}

function fringe(p:Pen,id:number,view:View){
  const {r,line,px}=p
  const {h}=clothes(id)
  const d=view==='forward'?0:view==='side'?4:2
  const k= d?d-4:-5
  r(-6,-6,12,3,h[1]);r(-5,-5,12,3,h[0])
  line(-4,-6,k,-2,h[1],2)
  line(k,-3,k-1,0,h[0],2)
  line(k+1,-3,k,0,h[2])
  if(id===3||id===7){
    r(-5,-6,12,4,h[0]);r(-4,-5,4,4,h[1]);r(2,-4,3,3,h[1])
    r(-3,-5,2,1,h[2]);r(3,-4,2,1,h[2]);return
  }
  const m=id===5||id===9?1:0
  r(0,-6,7,3,h[2]);r(5,-4,2,2,h[1]);r(7,-4,1,3,h[0])
  line(0,-6,3+m,-3,h[1],2)
  line(0,-6,3+m,-3,h[2]);r(2,-6,2,1,h[3]);px(5,-5,h[3])
  line(k,-5,k+2,-4,h[2]);px(k+1,-5,h[3])
  if(id===5){r(k-2,-4,3,1,mint);px(k-1,-3,frost)}
}

// What sits on the head stops at the brow. Without this its round underside comes down between the eyes.
function crown(p:Pen,view:View,draw:()=>void):void{
  if(view==='away'){draw();return}
  p.g.save();p.g.beginPath();p.g.rect(-20,-20,40,19);p.g.clip()
  draw()
  p.g.restore()
}

function headwear(p:Pen,id:number,look:Look):void{
  const {r,oval,line,px}=p
  const {c,trim}=clothes(id)
  const front=look.view==='forward',d=front?0:2,back=look.view==='away'
  if(id===1){
    // Cable-knit stocking cap and a soft, trailing pom.
    const x=-7-look.loose,y=-9+look.loose
    oval(x,y,4,4,rim);oval(x,y,3,3,'#bb7754');oval(x+1,y-1,2,2,sun)
    crown(p,look.view,()=>{oval(-1,-6,8,6,rim);oval(-1,-6,7,5,c[0])})
    oval(0,-7,6,4,c[1]);oval(2,-7,4,3,c[2])
    line(-3,-10,-4,-7,c[2]);r(1,-10,3,1,c[3]);px(4,-8,c[3])
    r(-8,-6,17,4,rim);r(-7,-6,15,3,c[1]);r(-3,-6,11,2,c[2])
    r(-6,-6,13,1,c[3]);r(-7,-5,3,2,c[0]);r(4,-5,3,2,trim)
  }else if(id===0||id===4||id===11||id===12){
    const wide=id===0||id===4
    const h=id===11?6:5
    crown(p,look.view,()=>{oval(0,-6,8,h,rim);oval(0,-6,7,h-1,c[0]);oval(1,-7,6,h-2,c[1])})
    oval(2,-8,4,h-3,c[2]);r(-1,-10,5,1,c[3]);r(4,-9,2,1,sun)
    r(-7,-7,14,3,c[0]);r(-4,-7,10,1,c[2])
    if(wide){
      line(-9,-4,-6,-6,rim,3);line(6,-6,9,-4,rim,3)
      r(-10,-4,21,3,rim);r(-9,-4,19,2,c[1]);r(-6,-5,14,2,c[2])
      r(-6,-5,12,1,c[3]);r(6,-4,3,1,sun);r(-9,-4,4,1,c[2])
      if(id===0){
        const q=back?-4:d+1
        r(q-2,-8,5,4,c[0]);r(q-1,-8,3,3,'#ffd75b')
        px(q,-7,rim);r(q,-8,2,1,sun)
        r(-9,-2,3,2,c[1]);r(-8,0,2,1,c[0])
      }
    }else if(id===12){
      r(d-5,-5,13,3,rim);r(d-4,-5,11,2,c[1]);r(d+2,-5,5,1,c[3])
    }else{
      r(-8,-7,4,3,c[1]);r(-6,-6,10,2,c[2]);r(0,-10,2,2,trim)
    }
  }else if(id===9&&back){
    // Only the strap goes round the back.
    line(-7,-4,6,-4,rim,3);line(-6,-4,6,-4,'#a45537');r(-1,-5,3,3,'#ef9140');px(0,-4,rim)
  }else if(id===9){
    // Two pieces of sea glass set in an aged brass goggle frame.
    line(-7,-4,2,-6,'#67334c',3)
    for(const x of [d-4,d+3]){
      oval(x,-6,4,3,rim);oval(x,-6,3,2,'#ef9140');oval(x,-6,2,2,'#194269')
      r(x-2,-7,4,1,'#1baca7');r(x-1,-7,2,1,'#82fff6');px(x-1,-8,frost)
    }
  }
}

function shell(p:Pen,id:number,look:Look):void{
  const {r,line,oval,px}=p
  const {c}=clothes(id)
  const front=look.view==='forward',d=front?0:2
  const open=id===5||id===3||id===7||id===8||id===6
  if(!open){
    // Hard shell with a raised glass visor and a ceramic chin guard.
    const paint=id===0||id===1||id===9||id===12?c:silver
    crown(p,look.view,()=>{r(-8,-5,17,4,rim);oval(0,-6,8,6,rim);oval(0,-6,7,5,paint[1]);oval(1,-7,6,4,paint[2])})
    r(-2,-11,5,1,paint[3]);r(3,-10,2,1,frost)
    r(-5,-9,2,3,paint[0]);r(-4,-10,3,1,paint[3])
    if(id===0||id===12){r(-1,-11,3,5,silver[2]);r(0,-11,2,4,frost)}
    if(look.view==='away'){r(-5,-8,11,2,silver[1]);r(0,-8,5,1,c[2]);return}
    r(d-7,-7,14,5,rim);r(d-6,-6,12,3,'#12315a');r(d-5,-6,10,1,'#287da6')
    r(d-3,-6,4,1,'#52dbe4');line(d+1,-4,d+3,-6,frost);r(d+4,-6,2,1,'#81d0ed')
    // The guard follows the jaw round, under the chin and clear of the mouth.
    if(front){
      r(-8,-2,2,7,rim);r(7,-2,2,7,rim);r(-5,7,11,1,rim)
      r(-7,-2,1,6,silver[0]);r(6,-2,2,6,silver[2]);r(7,-1,1,4,frost)
      r(-6,3,1,3,silver[0]);r(-5,5,2,1,silver[0]);r(6,3,1,3,silver[2]);r(4,5,2,1,silver[2])
      r(-5,6,11,1,silver[1]);r(-2,6,5,1,silver[3]);r(3,6,3,1,c[2])
    }else{
      line(-7,-2,-6,4,silver[0],2);line(-7,-1,-5,4,silver[2]);r(-4,5,9,2,rim)
      r(-4,5,7,1,silver[1]);r(-2,5,5,1,silver[3]);r(2,5,3,1,c[2])
    }
  }else if(look.view==='away'){
    // The band of the headset, and an ear on each side.
    line(-7,-4,6,-5,rim,3);line(-7,-4,6,-5,silver[2]);r(-2,-6,4,3,silver[1]);r(-1,-6,2,1,frost)
    for(const x of [-8,7]){oval(x,-1,3,4,rim);oval(x,-1,2,3,silver[1]);r(x-1,-3,2,3,silver[2]);px(x,-1,mint)}
    return
  }else{
    // No dome over the bun. A smoked blue flip-up lens in a bright rim.
    const k=id===5?3:1
    line(-6,-4,5,-7,rim,3);line(-6,-4,5,-7,silver[2])
    r(k-4,-7,9,4,rim);r(k-3,-6,7,2,'#1b7794');r(k,-6,3,1,mint)
    line(k-2,-5,k,-7,frost);r(k+3,-6,1,1,sky[2])
  }
  const ear=front?-9:-6
  r(ear-2,-8,2,9,rim);r(ear-2,-9,2,2,mint)
  oval(ear,-1,4,4,rim);oval(ear,-1,3,3,silver[1]);oval(ear,-2,3,2,silver[2])
  r(ear-2,-3,3,1,frost);r(ear-1,-2,3,3,c[0]);r(ear,-2,2,2,c[2]);px(ear,-1,mint)
  if(open){
    if(front){
      line(ear,2,ear+2,4,night,2);r(ear+3,4,2,1,night);r(ear+4,4,2,2,mint)
      oval(8,-1,2,4,rim);r(7,-3,2,5,silver[1]);r(7,-3,2,3,silver[2]);r(8,-3,1,2,frost);r(7,1,1,1,c[2])
    }
    else{line(ear,2,ear+2,4,night,2);r(ear+3,4,4,1,night);r(ear+6,3,2,2,mint)}
  }
}

/** What shows of a face from behind somebody who is turned a little to the right: an ear, a cheek and the end of a nose. */
function cheek(p:Pen,id:number,moon:boolean,look:Look):void{
  const {r,px}=p,{h,s}=clothes(id)
  const wrapped=moon&&!(id===5||id===3||id===7||id===8||id===6)
  r(4,-4,5,10,rim);r(4,-4,4,9,s[2]);r(7,-3,1,6,s[3]);r(4,4,3,1,s[1]);px(8,1,rim);px(8,0,s[3])
  if(!look.blink)r(7,-1,1,2,rim);else px(7,0,lash)
  if(look.smile)px(7,3,s[0])
  // The hair comes forward of the ear.
  r(3,-5,2,5,h[1]);px(4,-1,h[2]);r(3,0,3,3,s[1]);r(4,0,1,2,s[3])
  if(wrapped){r(5,-7,4,4,rim);r(5,-6,3,3,'#12315a');px(7,-6,'#52dbe4');r(3,3,5,3,rim);r(3,4,4,1,silver[2])}
}

export function portrait(p:Pen,id:number,moon:boolean,look:Look):void{
  const who=figureOf(id)
  if(who){
    behindFace(p,who,look,moon)
    if(look.view==='away'&&look.round)cheek(p,id,false,look)
    visage(p,id,look,moon)
    onFace(p,who,look,moon)
    overFace(p,who,look,moon)
    return
  }
  locks(p,id,look)
  if(look.view==='away'&&look.round)cheek(p,id,moon,look)
  if(look.view!=='away'){
    visage(p,id,look,moon)
    fringe(p,id,look.view)
  }
  const wardrobe=wearing()?.wardrobe
  if(wardrobe)wardrobe.headwear?.(p,firstAs(id),look)
  else if(moon)shell(p,id,look)
  else headwear(p,id,look)
}

const rooms=new Map<number,number>()
/** How much higher than most heads the top of theirs is, for what is shown over it. The first thirteen are allowed for by hand. */
export function headroom(id:number):number{
  const who=figureOf(id)
  if(!who)return 0
  let room=rooms.get(id)
  if(room===undefined){
    const p=surface(48,30)
    p.at(24,24,false,()=>portrait(p,id,false,{view:'forward',blink:false,gaze:0,loose:0,smile:false}))
    const {data}=p.g.getImageData(0,0,48,30),top=Math.floor(data.findIndex((n,i)=>i%4===3&&n>0)/4/48)
    // Twelve pixels from the middle of a face is a head of hair with nothing on it.
    rooms.set(id,room=Math.max(0,12-top+(who.height??0)))
  }
  return room
}
