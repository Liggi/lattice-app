import { type Pen, type Studio, light, random, surface } from '../Quayside/paint'
import { paintSeam } from './hatch'
import { dark, blue, cool, glaze, bone, cream, sun, tide, shadow, guide } from './quarry'

const copper='#de602d',orange='#ff893d',clay='#ad3831',red='#772941',peach='#ffba69'

function engine(p:Pen,x:number,y:number):void{
  p.at(x,y,false,()=>{
    const {r,px,oval,poly,line}=p
    // Landing bells, the bright central intake and the rib behind it.
    poly(dark,-13,-3,14,-7,15,8,10,14,-7,15,-13,10)
    oval(1,10,12,6,dark)
    oval(1,10,10,4,blue)
    oval(1,11,8,3,'#0f1c3d')
    r(-5,12,12,1,'#5293a6')
    poly(dark,-14,-6,0,-13,8,-14,18,-6,17,2,8,10,-6,11,-15,4)
    poly(clay,-13,-5,0,-12,8,-12,16,-6,16,2,8,9,-6,9,-13,4)
    poly(red,-13,0,-6,5,9,4,16,-3,16,3,8,9,-6,9,-13,4)
    poly(orange,-13,-5,0,-12,7,-12,16,-7,14,-3,6,3,-4,4,-12,0)
    oval(-1,-5,13,8,dark)
    oval(-1,-6,12,7,peach)
    oval(-1,-6,11,6,copper)
    oval(-1,-6,9,5,red)
    oval(-1,-5,8,4,blue)
    oval(-1,-5,7,4,dark)
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4
      line(-1,-5,-1+Math.cos(a)*6,-5+Math.sin(a)*3,cool)
    }
    oval(-1,-5,3,2,'#145275')
    oval(-1,-6,2,1,tide)
    light(p,0,-5,8,6,'#51bcff',.44)
    r(-7,5,13,1,'#ee6841')
    r(-4,5,5,1,cream)
    line(14,-2,11,1,peach)
    r(10,4,2,3,cream)
    r(11,3,2,3,cream)
    px(9,4,orange)
    r(-9,3,2,2,'#ffa34d')
  })
}

// A small lifting body. The high fan is behind the fuselage and the low fan
// is cantilevered over the foreground skid, close enough to inspect on foot.
// In the air its legs go up into it, so either can be drawn alone.
type Part='hull'|'legs'
function courier(only?:Part):Pen{
  const p=surface(136,94)
  p.g.translate(71,56)
  const {line,poly,oval,r,px}=p
  if(only!=='hull')for(const [x,y] of [[-34,6],[20,0],[4,18],[41,-3]]){
    line(x,y-5,x-4,y+10,dark,4)
    line(x+2,y-5,x-2,y+10,glaze,2)
    oval(x-4,y+12,9,3,dark)
    r(x-10,y+10,12,2,blue)
    r(x-10,y+10,10,1,bone)
    px(x-8,y+11,orange)
  }
  if(only==='legs')return p
  // Far wing and a swept rudder.
  poly(dark,-30,-4,-44,-26,0,-42,29,-25,34,-13)
  poly(clay,-30,-6,-42,-25,0,-40,28,-24,33,-14)
  poly(orange,-33,-10,-42,-25,0,-40,28,-24,33,-18)
  poly(cream,-39,-25,-31,-27,-21,-12,-28,-11)
  line(-34,-27,0,-40,peach)
  engine(p,-33,-23)
  poly(dark,8,-26,20,-49,31,-52,30,-28,45,-22)
  poly(orange,11,-26,21,-48,29,-50,28,-27,39,-23)
  poly(copper,17,-28,27,-48,27,-29,36,-25)
  poly(cream,19,-43,28,-46,28,-41,16,-38)
  line(20,-48,29,-50,cream)
  // Rear thruster and cowling.
  poly(dark,23,-33,49,-36,55,-29,54,-12,40,-2,20,-7)
  poly(blue,25,-32,48,-35,53,-28,53,-13,40,-4,22,-8)
  for(let i=0;i<4;i++){
    line(35+i*4,-33,37+i*4,-13, dark,2)
    line(36+i*4,-33,38+i*4,-17, glaze)
  }
  poly(dark,32,-23,45,-42,54,-44,53,-21,42,-15)
  poly(clay,34,-24,46,-41,53,-42,51,-22,42,-17)
  poly(orange,34,-24,46,-41,52,-42,46,-22,41,-21)
  poly(cream,42,-36,52,-38,51,-34,39,-31)
  line(45,-41,52,-42,cream)
  // Dorsal shell with two ivory bands.
  poly(dark,-57,2,-51,-9,-30,-23,4,-35,19,-36,35,-28,41,-9,29,5,-6,18,-39,23,-51,19,-57,12)
  poly(red,-55,2,-50,-8,-29,-22,4,-34,19,-34,34,-27,39,-8,28,4,-6,16,-39,21,-50,17,-55,12)
  poly(copper,-55,3,-49,-8,-28,-22,4,-34,19,-34,34,-27,37,-10,10,2,-11,12,-42,18,-52,14)
  poly(orange,-54,2,-49,-8,-28,-22,4,-34,19,-34,34,-27,19,-16,-9,2,-42,12,-52,9)
  poly(peach,-43,-9,-27,-22,4,-34,19,-34,28,-30,11,-23,-11,-20)
  poly(cream,-17,-26,-9,-29,7,-12,-3,-6)
  poly(cream,-6,-30,-3,-31,12,-15,10,-13)
  line(-26,-22,4,-33,cream)
  line(4,-33,17,-33,sun)
  line(18,-33,29,-28,peach)
  poly(dark,3,-27,10,-31,19,-31,25,-27,13,-22,7,-23)
  for(let i=0;i<4;i++)line(7+3*i,-27-i*.6,12+3*i,-24-i*.65,cool)
  poly(dark,-37,15,-8,8,8,-2,10,1,-6,13,-29,17)
  line(-24,12,-9,9,clay,2)
  // Blue-green cockpit, downturned nose and navigation lamps.
  poly(dark,-49,-7,-29,-23,-19,-24,-9,-20,-6,-9,-19,1,-39,7,-52,3)
  poly('#266186',-47,-7,-29,-21,-19,-22,-11,-18,-9,-10,-20,-1,-40,5,-50,2)
  poly('#163457',-44,-8,-29,-20,-19,-21,-11,-18,-10,-11,-20,-2,-36,2)
  poly('#358eaa',-40,-9,-28,-20,-20,-20,-15,-17,-23,-16)
  poly('#98ecde',-41,-9,-28,-20,-24,-20,-35,-12)
  poly('#4799aa',-45,-6,-41,-8,-36,2,-42,3)
  line(-36,-16,-29,1,dark,2)
  line(-37,-15,-30,1,bone)
  line(-44,-8,-39,4,dark,2)
  line(-22,-21,-13,-16,glaze)
  r(-25,-6,2,1,'#ffab67')
  r(-22,-7,1,2,sun)
  line(-51,4,-42,7,peach)
  line(-42,7,-30,5,cream)
  poly(bone,-53,7,-42,11,-19,4,-24,9,-43,15,-53,11)
  line(-51,8,-42,11,sun)
  r(-55,7,5,3,red);r(-54,7,3,2,sun)
  r(-36,11,6,4,dark);r(-35,12,4,2,sun)
  light(p,-33,13,10,6,'#ff9b2b',.68)
  // Near wing and exposed actuator.
  poly(dark,-13,4,14,-17,44,-16,55,-4,48,9,23,23,0,22,-12,16)
  poly(clay,-11,5,14,-15,43,-15,53,-3,46,8,23,22,0,20,-10,15)
  poly(orange,-10,5,14,-15,43,-15,53,-4,45,1,13,15,-9,11)
  poly(cream,-6,2,1,-4,22,11,12,15)
  poly(cream,5,-7,8,-10,28,7,24,9)
  line(-10,5,14,-15,peach)
  line(16,-15,41,-15,peach)
  poly(dark,20,-9,40,-12,46,-7,24,-1)
  for(let j=0;j<5;j++)line(25+j*3,-8-j*.42,29+j*3,-4-j*.6,glaze)
  r(7,17,10,1,cream)
  engine(p,29,13)
  line(-15,8,-12,15,dark,2)
  r(-10,13,6,3,dark);r(-9,13,4,1,cream)
  r(43,-10,3,2,'#ff4841');px(45,-10,sun)
  const R=random(91)
  for(let i=0;i<26;i++){
    const x=-14+R()*23,y=2-x*.6+R()*5
    px(x,y,R()<.5?'#de6f4392':'#ffce8366')
  }
  return p
}

/** Where the shuttle stands, how large it is drawn, and where its middle is in the picture of it. */
export function padAt(phone:boolean):{x:number;y:number;k:number;left:number;top:number;middle:{x:number;y:number}} {
  const k=phone?.72:1
  return {x:phone?180:470,y:phone?105:100,k,left:Math.round(-71*k),top:Math.round(-68*k),middle:{x:Math.round(71*k),y:Math.round(56*k)}}
}

/** The ship as it stands on its pad, at the size it has there. */
export function shipFor(phone:boolean,only?:Part):Pen {
  const {k,middle}=padAt(phone),ship=courier(only),p=surface(Math.round(ship.w*k),Math.round(ship.h*k))
  p.g.drawImage(ship.canvas,0,0,p.w,p.h)
  if(only!=='legs')p.at(middle.x,middle.y,false,()=>paintSeam(p,phone))
  return p
}

function pad(p:Pen,phone:boolean,empty:boolean):void {
  const {x,y,k,left,top}=padAt(phone)
  const {oval,px,line}=p
  const a=Math.round(76*k),b=Math.round(33*k)
  p.at(x,y,false,()=>{
    oval(0,4,a,b,dark)
    oval(0,3,a,b,blue)
    oval(0,0,a,b,dark)
    oval(0,-1,a-2,b-1,cool)
    oval(0,-2,a-3,b-2,'#303453')
    oval(0,-2,a-5,b-4,'#585679')
    oval(0,-2,a-8,b-6,'#d29678')
    oval(0,-2,a-10,b-7,'#474664')
    for(let i=0;i<12;i++){
      const t=i*Math.PI/6
      line(0,-2,(a-7)*Math.cos(t),-2+(b-5)*Math.sin(t),'#29294875')
      const u=(a-3)*Math.cos(t),v=-2+(b-2)*Math.sin(t)
      p.r(u-1,v,4,2,dark)
      p.r(u,v,3,1,cream)
      px(u+1,v,sun)
      light(p,u+1,v,6,6,'#ff8530',.52)
    }
    if(empty)return
    oval(-6,2,a*.72,b*.68,shadow)
    oval(-10,3,a*.6,b*.48,shadow)
    p.add(shipFor(phone),left,top)
    light(p,-35*k,8*k,25*k,11*k,'#ffa147',.2)
  })
}

/** The pad and what stands round it. It is empty while the shuttle is up. */
export function landing({p,phone}:Studio,empty:boolean):void {
  pad(p,phone,empty)
  if(phone){
    guide(p,220,136,10)
  }else{
    guide(p,535,142,10)
  }
}
