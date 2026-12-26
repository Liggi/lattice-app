import { type Pen, type Studio, light, random, lattice, noise, mix, rgb, clamp } from '../Quayside/paint'
import { plate, dark, blue, cool, glaze, bone, cream, sun, tide, ochre, shadow } from './quarry'

// Night garden in a glass half sphere. The rings of the frame are drawn last,
// leaving glimpses of foliage, a line of tiny windows and reflections between ribs.
function glass(p:Pen,cx:number,cy:number,radius:number):void{
  p.at(cx,cy,false,()=>{
    const {r,px,oval,line}=p
    const h = Math.round(radius*.69), ar = Math.round(radius*.21)

    function arch(x:number):number{
      return Math.sqrt(Math.max(0,1-x*x/(radius*radius)))
    }
    for(let x=-radius;x<=radius;x++){
      const s=arch(x), a=Math.round(-h*s), b=Math.round(ar*s)
      for(let y=a;y<=b;y++){
        const shine=1-Math.min(1,(y-a)/h)
        const wash=clamp((x/radius+.4)*.6+.18*noise(x/9,y/8))
        const c=mix([21,36,73],[51,169,180],shine*.66+wash*.42)
        const reflect = (x-.34*y)/radius
        const spec=reflect>.55&&reflect<.66?.24:reflect>.69&&reflect<.74?.17:reflect<-.49&&reflect>-.54?.12:0
        let tint=mix(c,[170,253,232],spec+clamp((shine-.76)*2)*wash)
        tint=mix(tint,[255,171,132],clamp((x/radius-.58)*2)*.71*shine)
        px(x,y,rgb(tint))
      }
    }
    const R=random(cx*13)
    for(let i=0;i<54;i++){
      const x=R()*radius*1.86-radius*.93
      const y=ar*arch(x)-3-R()*4
      const z=R()*8+3
      r(x,y-z,1,z+3,'#123453')
      oval(x,y-z,2+R()*2,2+R()*3,'#123453')
      r(x+1,y-z-2,2,2,'#24707b')
      if(R()<.42){
        r(x+1,y-5,1,2,'#ffc67a')
        light(p,x+2,y-4,7,8,'#ff7f3a',.38)
      }
    }
    for(let x=-radius;x<=radius;x++){
      const s=arch(x)
      for(const y of [-.59,.25]){
        const b=Math.round(y*h*s)
        r(x,b-1,1,2,'#142c50')
        px(x,b-1,y<0?'#619da8':'#83c9c0')
      }
    }
    for(const n of [-.92,-.69,-.36,0,.36,.69,.92]) {
      const w=radius*n
      const a=ar*Math.sqrt(1-n*n)
      for(let j=-h;j<=a;j++){
        const x=w*Math.sqrt(Math.max(0,1-((j-a)/(h+a))**2))
        r(x-1,j,3,1,'#172947')
        r(x,j,2,1,'#488797')
        px(x+1,j,n>.5?'#fee1ad':'#89d6cc')
      }
    }
    for(let x=-radius;x<=radius;x++){
      const y=-h*arch(x)
      r(x,y-1,1,2,dark)
      r(x,y,1,2,x>6?cream:glaze)
      px(x,y+1,x>6?'#fff1c4':'#497593')
      if(x>18&&x<35)r(x,y+2,1,1,'#fffac7')
    }
    oval(0,-h,7,2,dark)
    oval(0,-h-1,6,1,bone)
    line(-4,-h-2,3,-h-2,cream)
    for(const [x,y] of [[-26,-15],[7,-13],[22,-22],[15,-18]]){
      px(x,y,'#efffff')
    }
    light(p,radius*.56,-h*.8,35,22,'#ffa36b',.2)
  })
}

function airlock(p:Pen,x:number,y:number):void{
  p.at(x,y,false,()=>{
    const {r,px,line,poly}=p
    plate(p,-21,-30,43,28,6,dark)
    plate(p,-20,-30,41,27,6,'#6a6981')
    plate(p,-17,-33,35,34,7,bone)
    plate(p,-16,-31,33,34,7,'#917883')
    plate(p,-14,-29,29,34,6,dark)
    plate(p,-12,-27,25,30,6,'#4c455d')
    plate(p,-11,-26,23,27,6,'#bf6442')
    // The door is open. A floor recedes into the warm room beyond.
    r(-9,-22,19,19,'#fd9d47')
    r(-8,-21,17,15,'#ffda7c')
    r(-6,-20,13,15,'#ffe397')
    r(-5,-17,10,7,'#ffefb3')
    r(-5,-16,3,9,'#f9b05a')
    r(1,-15,2,10,'#ffc467')
    r(-9,-7,19,4,'#f99147')
    poly('#ffce70',-6,-8,6,-8,10,0,-10,0)
    for(const a of [-11,8]){
      r(a,-20,4,21,'#482f49')
      r(a+1,-20,2,18,'#a85039')
      r(a+2,-20,1,17,'#ffac57')
      r(a,-19,3,2,'#4a3044')
    }
    r(-14,0,29,2,dark)
    for(let j=0;j<3;j++){
      r(-15-j,1+j*3,31+2*j,3,blue)
      r(-15-j,1+j*3,31+2*j,1,cream)
    }
    plate(p,-22,-35,45,12,4,dark)
    plate(p,-21,-34,43,9,3,'#ac5038')
    plate(p,-20,-34,41,6,2,ochre)
    r(-18,-34,37,1,'#ffbc71')
    r(-15,-32,28,1,'#ff9050')
    r(-15,-29,30,1,'#cb5735')
    r(-11,-25,23,1,'#ffdb78')
    for(let j=0;j<3;j++)line(-13+j*4,-34,-16+j*4,-29,cream,2)
    r(16,-14,4,8,dark)
    r(17,-12,2,3,tide)
    px(17,-8,ochre)
    light(p,0,-13,25,28,'#ff8722',.62)
    light(p,0,3,31,15,'#ff8d35',.43)
    for(let i=0;i<9;i++)r(-10+i*.5,10+i,20-i,1,'#ffb45d1a')
  })
}

function facade(p:Pen,x:number,y:number,w:number,dome:boolean):void{
  p.at(x,y,false,()=>{
    const {r,oval,line,px}=p
    const radius=Math.floor(w/2)
    oval(-6,1,radius+8,11,shadow)
    // The corners of the terminal turn away. Bands wrap over the nose.
    const roof= dome?-49:-35
    const lip=dome?10:8
    const R=random(x+128)
    const depth=(k:number)=>Math.round(Math.sqrt(Math.max(0,1-(k/radius)**2))*lip)-lip
    for(let i=-radius;i<=radius;i++){
      const a=depth(i), b=roof+a
      const m=(i/radius+1)/2
      const front=rgb(mix([95,97,130],[217,189,168],m))
      const cap=rgb(mix([159,161,177],[255,219,176],m))
      const high=rgb(mix([139,149,172],[235,206,181],m))
      r(i,b,1,-roof+1,dark)
      r(i,b+2,1,-roof-4,front)
      r(i,b+4,1,6,'#453e5d')
      r(i,b+6,1,2,'#99645e')
      r(i,b+9,1,6,high)
      r(i,b+10,1,1,cap)
      r(i,a-8,1,5,high)
      r(i,a-6,1,1,cap)
      r(i,a-3,1,3,'#393653')
      r(i,a-2,1,1,cool)
      if(dome){
        r(i,b+13,1,5,front)
        r(i,b+18,1,3,i%24<10?'#d76844':'#ac5647')
        r(i,b+20,1,1,'#623748')
      }
      // Banks of inset lamps separated by ribs.
      const module=dome?18:15
      const s=((i+radius-3)%module)
      if(Math.abs(i)<radius-3&&s>1&&s<module-1){
        r(i,a-26,1,18,'#332a46')
        r(i,a-24,1,15,'#683642')
        if(s>3&&s<module-2){
          r(i,a-23,1,13,'#e78042')
          r(i,a-22,1,10,'#ffc260')
          r(i,a-21,1,7,'#ffdc89')
          if(s%5===0)r(i,a-23,1,12,'#a9573c')
          px(i,a-19,'#995040')
          if(R()<.38)r(i,a-12,1+R()*2,2+R()*2,'#6a3e4c')
          px(i,a-24,'#3f2947')
        }
        r(i,a-9,1,1,'#87483c')
      }
      if(s===0){
        r(i,b+10,1,-b+a-13,'#6b5468')
        r(i+1,b+10,1,-b+a-13,cap)
        r(i-1,a-10,4,2,'#64536b')
      }
      if(R()<.19)r(i,a-7,2,1,'#5f456051')
      if(R()<.06)r(i,b+8,2,4,'#93483a46')
    }
    for(let i=-radius+9;i<radius;i+=17){
      light(p,i,depth(i)-18,24,19,'#ff7525',.43)
    }
    const rr=dome?radius-10:radius-5
    if(!dome){
      oval(0,roof-lip-2,rr+5,16,dark)
      oval(0,roof-lip-2,rr+4,15,'#a6999c')
      oval(0,roof-lip-3,rr-1,13,bone)
      for(let i=-rr;i<=rr;i++){
        const a=Math.sqrt(Math.max(0,1-(i/rr)**2))
        const b=roof-lip-9*a
        r(i,b,1,10*a+1,'#8c7a90')
        px(i,b,cream)
      }
      plate(p,-33,roof-21,58,13,5,dark)
      plate(p,-32,roof-20,56,11,4,glaze)
      plate(p,-28,roof-19,47,9,3,blue)
      for(let j=0;j<8;j++){
        line(-25+j*5,roof-17,-28+j*5,roof-12,'#1c2c50',2)
        line(-24+j*5,roof-17,-27+j*5,roof-12,cool)
      }
    }else{
      oval(0,roof-lip,radius,lip+7,dark)
      oval(0,roof-lip,radius-1,lip+5,glaze)
      oval(0,roof-lip-1,radius-2,lip+5,bone)
      oval(0,roof-lip-1,radius-6,lip+2,'#4e506e')
      oval(0,roof-lip-1,radius-8,lip,cool)
      glass(p,0,roof-lip-5,rr-9)
    }
    for(let i=-radius-2;i<=radius+2;i++){
      const a=depth(i)+roof
      r(i,a-4,1,10,dark)
      r(i,a-3,1,6,i<-radius*.64?glaze:i>radius*.7?cream:bone)
      px(i,a-3,cream)
      r(i,a+2,1,2,cool)
      if(i%16===0)r(i,a-3,1,6,'#6d6175')
      if(i%16===1)r(i,a-3,1,6,cream)
      if(lattice(i,7)<.14)r(i,a-1,2,1,'#91647a7a')
    }
    if(dome)airlock(p,0,0)
  })
}

function mast(p:Pen,x:number,y:number,h:number):void{
  const {r,px,line}=p
  r(x-2,y-h,5,h,dark)
  r(x,y-h+1,2,h-2,bone)
  for(let j=0;j<h-12;j+=8)r(x-1,y-j-4,3,4,ochre)
  for(const k of [-1,1]){
    line(x+10*k,y,x+2*k,y-h+16,dark,2)
    line(x+10*k,y,x+2*k,y-h+16,cool)
  }
  r(x-7,y-h+11,15,3,dark)
  r(x-6,y-h+11,13,1,cream)
  r(x-4,y-h,9,4,dark)
  r(x-3,y-h,7,1,glaze)
  r(x-2,y-h-6,5,6,'#923640')
  r(x-1,y-h-5,3,5,ochre)
  r(x-1,y-h-5,2,3,sun)
  light(p,x,y-h-3,16,16,'#ff6114',.88)
  light(p,x,y-h-3,7,7,'#ff6213',.97)
  px(x,y-h-3,'#fffadd')
}

export function terminal({p,phone}:Studio):void{
  if(phone){
    mast(p,8,80,58)
    facade(p,47,116,132,true)
  } else {
    mast(p,309,94,70)
    facade(p,48,118,150,false)
    facade(p,242,117,162,true)
  }
}
