import { type Studio, type Pen, light, random } from '../Quayside/paint'
import { dark, shadow, cream, bone, sun, ochre, blue, cool, glaze, tide, guide, plate } from './quarry'
import { grove } from './gardens'
import { reflections } from './sky'

export function cargo(p:Pen,x:number,y:number,orange=false):void{
  p.at(x,y,false,()=>{
    const {r,oval}=p
    oval(-2,0,13,4,shadow)
    plate(p,-10,-16,21,18,3,dark)
    plate(p,-9,-15,19,15,2,orange?'#a94934':blue)
    plate(p,-9,-15,19,7,2,orange?'#f4864e':glaze)
    r(-9,-9,19,1,orange?'#ffbc73':cream)
    r(-8,-15,17,1,orange?'#ffd78c':bone)
    for(const x of [-7,5]){
      r(x,-14,3,14,dark);r(x,-14,2,6,orange?'#6f3b42':cool)
      r(x,-7,2,3,orange?'#ffb357':glaze)
    }
    r(-3,-6,6,2,orange?'#ffdf99':glaze)
    r(-2,-5,4,1,dark)
  })
}

export function cell(p:Pen,x:number,y:number):void{
  const {r,oval}=p
  oval(x-1,y+1,9,3,shadow)
  oval(x,y-1,7,3,dark)
  r(x-7,y-16,15,16,dark)
  r(x-6,y-16,13,16,blue)
  r(x-3,y-16,9,16,cool)
  r(x+2,y-16,3,16,bone)
  r(x+4,y-16,1,16,cream)
  for(const dy of [-4,-10]){
    r(x-6,y+dy,13,3,dark)
    r(x-5,y+dy,11,1,ochre)
    r(x+1,y+dy,4,1,cream)
  }
  oval(x,y-15,7,3,dark)
  oval(x,y-16,6,2,glaze)
  oval(x,y-16,4,1,blue)
  r(x-2,y-18,5,2,dark)
  r(x-2,y-19,5,2,ochre)
  r(x-1,y-19,3,1,cream)
}

function cable(p:Pen,x:number,y:number,x2:number,y2:number,sag:number):void {
  const length=Math.round(Math.hypot(x2-x,y2-y))
  for(let i=0;i<=length;i++) {
    const t=i/length, a=x+(x2-x)*t,b=y+(y2-y)*t+t*(1-t)*4*sag
    p.r(a,b+2,2,2,shadow)
    p.r(a,b,2,3,dark)
    p.r(a,b+1,2,1,'#ad5d49')
    if(i%11===4)p.r(a,b,2,2,'#e9955e')
  }
}

// A maintenance crawler is docked to a charging socket beside the survey bay.
export function crawler(p:Pen,x:number,y:number):void{
  p.at(x,y,false,()=>{
    const {r,px,oval,poly,line}=p
    oval(-2,-1,27,7,shadow)
    for(const a of [-13,11]){
      plate(p,a-5,-7,13,10,3,dark)
      plate(p,a-4,-6,11,8,2,blue)
      for(let j=-3;j<=5;j+=3)r(a+j,-4,1,6,dark)
      r(a-2,-2,6,1,cool)
    }
    plate(p,-21,-18,43,16,5,dark)
    plate(p,-20,-17,41,14,4,'#b54232')
    plate(p,-19,-17,39,10,4,'#f17d32')
    r(-17,-14,36,1,'#ffd282')
    r(-19,-8,38,1,'#702a3a')
    for(const a of [-19,-6]){
      r(a,-9,5,5,dark);r(a+1,-8,3,2,sun)
      light(p,a+2,-7,7,7,'#ff8b37',.84)
    }
    poly(dark,-19,-12,-15,-25,-2,-29,9,-27,16,-21,13,-13,0,-9)
    poly('#926061',-17,-13,-14,-24,-2,-28,9,-25,14,-21,12,-14,0,-10)
    poly(cream,-17,-15,-14,-24,-2,-27,8,-25,14,-21,12,-15,-1,-12)
    poly(ochre,-6,-26,0,-27,9,-22,-6,-19,-13,-21)
    r(-15,-20,15,7,dark)
    r(-14,-19,13,5,'#215170')
    r(-13,-18,3,2,tide);r(-6,-18,3,2,tide)
    line(9,-17,10,-30,dark,2);line(10,-20,11,-31,glaze)
    r(9,-32,4,3,dark);r(10,-32,2,2,ochre)
    px(11,-32,sun)
    for(let i=0;i<3;i++)r(4+i*3,-13-i,2,2,blue)
    line(7,-5,17,-5,cream)
    line(8,-7,11,-7,cream)
    light(p,-12,0,18,6,'#ff914a',.19)
  })
}

function grate(p:Pen,x:number,y:number):void {
  p.r(x,y,19,6,'#363353')
  p.r(x+1,y+1,17,4,'#252542')
  for(let j=0;j<5;j++)p.line(x+2+j*3,y+5,x+4+j*3,y+1,'#565574')
  p.r(x+1,y+6,17,1,'#a399a86b')
}

// Recessed warm approach lines, a few painted corner marks and strip lights
// sunk into the ground give the walking areas a direction.
export function paving({p,phone}:Studio):void{
  const {r,px,oval,line}=p
  const R=random(207)
  function ring(x:number,y:number,w:number,h:number):void{
    oval(x,y,w+1,h+1,'#30264392')
    oval(x,y,w,h,'#d88a5785')
    oval(x,y,w-1,h-1,'#533f58')
    oval(x,y,w-3,h-2,'#856577')
    oval(x,y,w-4,h-3,'#4e405c')
    oval(x,y,w-6,h-4,'#624d63')
    for(let i=0;i<28;i++){
      const t=i*Math.PI/14
      const a=x+Math.cos(t)*(w-2),b=y+Math.sin(t)*(h-1)
      r(a-1,b,2,1,i%7?'#c88b63':cream)
    }
  }
  function runway(x:number,y:number,w:number):void{
    r(x,y,w,1,'#d49d76a6')
    r(x,y+3,w,1,'#16183469')
    for(let i=2;i<w-5;i+=8){
      line(x+i,y+2,x+i+3,y+2,'#f7c58371')
      if(R()>.77)px(x+i+3,y,'#ffdeaf')
    }
  }
  function inset(x:number,y:number,v=false):void{
    plate(p,x-1,y-1,v?5:12,v?10:4,1,dark)
    r(x,y,v?3:10,v?8:2,'#aa6047')
    r(x+1,y+1,v?1:8,v?6:1,'#ffbe62')
    r(x+1,y+1,v?1:3,v?3:1,sun)
    light(p,x+2,y+1,14,9,'#ff822c',.28)
  }
  if(phone){
    p.poly('#21184140',-49,181,76,181,76,209,-44,254)
    p.poly('#21184445',104,174,145,171,144,200,114,213)
    p.poly('#1618443b',-30,126,83,108,50,138,-27,180)
    ring(94,243,40,15)
    runway(163,148,42)
    grate(p,119,135)
    inset(63,185)
    inset(183,190)
    inset(76,318)
    inset(208,288)
    inset(148,348)
  }else{
    p.poly('#21184149',-15,201,158,187,154,224,-14,259)
    p.poly('#22194840',192,205,287,205,270,222,193,237)
    p.poly('#1d1a4842',-15,108,111,102,84,137,-22,176)
    p.poly('#1316423f',513,132,575,100,567,249,474,235)
    ring(251,181,41,15)
    runway(400,141,126)
    runway(356,259,67)
    runway(164,289,44)
    grate(p,105,135)
    grate(p,235,232)
    grate(p,434,287)
    grate(p,55,288)
    for(const x of [71,126,214,266])inset(x,194)
    for(const x of [424,461,510])inset(x,134)
    inset(113,214)
    inset(267,248,true)
    inset(496,205)
    inset(147,250,true)
    inset(437,252)
    inset(394,285)
  }
}

export function tools({p,phone}:Studio):void{
  if(phone){
    guide(p,39,168,9)
    guide(p,158,184,12)
    guide(p,15,247,10)
    guide(p,55,313,5)
    guide(p,166,360,8)
    cell(p,226,194)
    cargo(p,228,281,true)
    cargo(p,215,353,true)
    cable(p,180,347,206,347,7)
    cell(p,184,347)
    cargo(p,40,314)
    grove(p,-6,312,24,1)
    reflections(p,54,343,62)
    reflections(p,203,383,49)
  }else{
    // A charging bay with the coils, spare batteries and the cart itself.
    cable(p,466,250,452,264,7)
    cable(p,452,264,497,264,12)
    cargo(p,511,240)
    cargo(p,530,246,true)
    cargo(p,518,231,true)
    cell(p,466,250)
    cell(p,479,246)
    crawler(p,512,271)
    // Bundles waiting to be loaded onto the next flight.
    cargo(p,252,243,true)
    cell(p,269,236)
    cargo(p,266,249)
    cargo(p,14,264)
    cargo(p,24,279,true)
    cell(p,6,282)
    cargo(p,3,168,true)
    guide(p,60,183,17)
    guide(p,118,154,12)
    guide(p,284,153,15)
    guide(p,46,230,15)
    guide(p,102,291,13)
    guide(p,238,296,13)
    guide(p,279,276,11)
    guide(p,360,286,14)
    guide(p,457,300,11)
    guide(p,539,214,17)
    guide(p,476,175,11)
    reflections(p,278,314,48)
    reflections(p,359,315,47)
    reflections(p,103,316,50)
    reflections(p,236,315,36)
  }
}
