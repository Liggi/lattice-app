import { type Studio, type Pen, light } from '../Quayside/paint'
import { book, chart, copies } from '../Quayside/work'
import { plate, shadow, dark, blue, cool, glaze, bone, cream, ochre, sun, tide } from './quarry'
import { stations } from './places'

export function readingRack(p:Pen,x:number,y:number,w:number):void {
  const {r}=p
  r(x-2,y-7,w+4,10,shadow)
  plate(p,x,y-29,w,30,3,dark)
  r(x+2,y-26,w-4,24,'#303350')
  for(let i=0;i<3;i++){
    const b=y-i*7-4
    r(x+1,b,w-2,2,'#626584')
    r(x+1,b,w-2,1,glaze)
    for(let j=3;j<w-4;j+=3){
      const c=[ochre,'#74cab9','#d99767','#e0ce91','#b87288','#418bab'][Math.floor(j/3+i*3+j*i)%6]
      const h=(i+j)%4===0?3:5
      r(x+j,b-h,2,h,c)
      r(x+j,b-h+1,2,1,'#ffde9f88')
    }
  }
  r(x+3,y-27,w-6,1,cream)
  r(x+4,y-25,w-8,1,'#ffb46c')
  light(p,x+w/2,y-18,22,13,'#fe7429',.33)
}

export function desk(p:Pen,x:number,y:number,w:number,kind:'ledger'|'ink'|'empty'):void{
  const a=x-Math.trunc(w/2)
  const {r,oval,line}=p
  oval(x-1,y,w*.65,5,shadow)
  for(const leg of [a+2,a+w-6]){
    r(leg,y-8,5,9,dark)
    r(leg+1,y-5,2,5,cool)
    r(leg+3,y-6,1,5,bone)
  }
  plate(p,a-1,y-20,w+2,17,3,dark)
  plate(p,a,y-19,w,15,3,blue)
  plate(p,a+1,y-19,w-2,12,2,bone)
  r(a+2,y-7,w-4,1,'#ffac65')
  r(x-3,y-5,7,1,tide)
  if(kind==='ledger') {
    r(a+3,y-17,w-6,9,'#955e5c')
    book(p,x-5,y-12)
    copies(p,x+6,y-11,3)
    r(a+3,y-19,12,1,sun)
    light(p,x,y-12,26,20,'#ff9942',.32)
  } else if(kind==='ink'){
    chart(p,a+3,y-18,w-7,10)
    r(a+w-6,y-13,5,5,dark)
    line(a+w-4,y-12,a+w-1,y-20,cream)
    line(a+w-4,y-12,a+w-4,y-19,ochre)
    r(a+2,y-18,2,11,sun)
    light(p,x,y-10,25,20,'#ffb552',.17)
  }else{
    // Dark until the coordinator brings up the model on it.
    plate(p,a+2,y-18,w-4,10,3,'#243860')
    oval(x,y-13,w/2-4,4,'#36728a')
    oval(x,y-13,w/2-6,3,'#213e63')
  }
}

export function display(p:Pen,x:number,y:number,w:number,easel=false):void{
  const {r,line}=p
  p.oval(x,y,w*.58,3,shadow)
  for(const side of [-1,1]){
    const b=side*(w/2-4)
    line(x+b,y-14,x+b+2*side,y,dark,3)
    line(x+b+1,y-14,x+b+2*side+1,y,glaze)
  }
  const a=x-Math.floor(w/2)
  plate(p,a,y-26,w,21,3,dark)
  plate(p,a+1,y-25,w-2,18,2,blue)
  r(a+4,y-25,w-8,1,bone)
  r(a+2,y-8,w-4,1,'#ad7a69')
  chart(p,a+4,y-22,easel?w-8:w-18,12)
  if(!easel) {
    r(a+w-12,y-22,9,12,'#8cdcd3')
    r(a+w-11,y-21,7,2,blue)
    for(let i=0;i<3;i++)r(a+w-11,y-17+2*i,6-i,1,'#49798e')
  }
  light(p,x,y-16,w*.7,16,'#70f1ef',.21)
}

// Access checks a path against a relief scan on a pivoting monitor. The other
// large screen is a paper proof, so no two groups repeat the same activity.
export function scan(p:Pen,x:number,y:number):void {
  p.at(x,y,false,()=>{
    const {r,oval,line,px}=p
    oval(0,0,14,3,shadow)
    plate(p,-11,-6,22,7,2,dark)
    r(-8,-5,16,2,cool)
    r(-3,-14,6,11,dark)
    r(-2,-10,3,7,glaze)
    plate(p,-13,-26,27,19,4,dark)
    plate(p,-12,-25,25,16,3,cool)
    plate(p,-11,-24,23,14,3,'#144763')
    for(const dy of [0,3,6]){
      for(let k=0;k<18;k++) {
        const a=k-9,b=-20+dy+Math.sin(k*.36+dy*.12)*1.8-k*.14
        px(a,b,'#36899b')
      }
    }
    line(-8,-15,-2,-18,tide)
    line(-2,-18,2,-17,tide)
    line(2,-17,6,-21,tide)
    r(5,-23,3,3,'#ffb94e');px(6,-22,sun)
    r(-8,-16,2,2,sun);r(-10,-8,4,1,ochre)
    r(-4,-13,9,1,'#3186a3')
    light(p,1,-17,22,18,'#49e1de',.28)
  })
}

export function bench(p:Pen,x:number,y:number):void {
  p.oval(x-1,y,14,3,shadow)
  plate(p,x-12,y-15,24,11,3,dark)
  plate(p,x-11,y-14,22,8,2,'#a85a4d')
  p.r(x-10,y-13,20,1,cream)
  p.r(x-10,y-10,20,1,'#784452')
  p.r(x-10,y-8,20,2,'#ffa565')
  for(const a of [x-11,x+8]){
    p.r(a,y-9,4,10,dark)
    p.r(a+1,y-8,2,7,blue)
    p.r(a+1,y-8,2,2,glaze)
  }
}

/** What they work at. It stays when nobody is there. What moves is drawn with the people who use it. */
export function furnish({p,phone}:Studio):void {
  const at=stations(phone)
  readingRack(p,phone?-12:1,phone?151:153,phone?33:35)
  const rx=phone?50:78,ry=phone?175:166
  desk(p,rx+23,ry+1,28,'ledger')
  const bx=at[4][0],by=at[4][1]
  bench(p,bx,by)
  display(p,at[5][0]+21,at[5][1],24,true)
  display(p,phone?23:98,phone?213:224,40)
  desk(p,at[7][0]+27,at[7][1],36,'ink')
  scan(p,at[11][0]+22,at[11][1]-1)
  desk(p,at[0][0]+(phone?-31:30),at[0][1]+1,40,'empty')
}
