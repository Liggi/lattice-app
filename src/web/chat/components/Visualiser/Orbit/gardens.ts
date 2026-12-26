import { type Pen, type Studio, light, random, lattice } from '../Quayside/paint'
import { wearing } from '../Elsewhere/dress'
import { plate, dark, blue, cool, glaze, bone, cream, shadow } from './quarry'

// Three crops in the station's gardens. Fan leaves, rosettes and delicate
// hanging stems of luminous seed pods break up the outlines of the parapets.
const LEAVES=[
  ['#121e40','#1c3555','#205261','#247874','#449983','#85ceb0','#e1ecc0'],
  ['#181d40','#2b2857','#534073','#834e87','#ba607f','#f08b87','#ffd497'],
  ['#101e39','#273052','#304471','#33678b','#439fa5','#6bdcd1','#c2f5d2'],
  ['#161838','#29214b','#4a2c57','#883e65','#cd575e','#f49a59','#ffdc7d']
]
const leaves=(c:number):readonly string[]=>wearing()?.moon?.leaves?.[c]??LEAVES[c]
function rosette(p:Pen,x:number,y:number,s:number,c=0,shade=0):void{
  const {poly,line,r,px}=p
  const R=random(Math.trunc(x*52+y*289+s))
  const C=leaves(c)
  for(let i=0;i<11;i++){
    const a=2.4*i
    const dx=Math.cos(a)*s*(1-i/17),dy=(Math.sin(a)*.75-.45)*s*(1-i/19)
    const level=Math.max(1,Math.min(4,Math.round((1.9+R()*1.4)-dy/s+dx/s*.4+shade)))
    const u=dx*.48,v=dy*.58
    const b=dy*.23,d=dx*.29
    poly(C[0],x,y+2,x+u+b-1,y+v-d,x+dx,y+dy-1,x+u-b+1,y+v+d+1)
    poly(C[level],x,y,x+u+b,y+v-d,x+dx,y+dy,x+u-b,y+v+d)
    poly(C[level-1],x,y,x+u+b,y+v-d,x+dx,y+dy)
    line(x+u,y+v,x+dx,y+dy,C[level+1])
    if(R()>.7)px(x+dx,y+dy,C[level+2])
  }
  r(x-2,y-1,4,1,C[3])
  r(x-1,y-3,2,2,C[4])
}

function flower(p:Pen,x:number,y:number,h:number,c:number):void{
  const {r,px,line}=p
  const bend=Math.round(h*.27)*(lattice(x,y)<.5?-1:1)
  const u=x+bend,v=y-h
  line(x,y,x+bend*.3,y-h*.75,'#206064')
  line(x+bend*.3,y-h*.75,u,v,'#5da794')
  r(x+bend*.3-2,y-h*.6,3,1,'#54a995')
  const C=[['#e66846','#ffa548','#ffef95'],['#d0486b','#ff8695','#ffdfbf'],['#328da2','#59e3cf','#eaffcc']][c]
  r(u-2,v-1,5,3,C[0])
  r(u-1,v-2,3,4,C[1])
  r(u,v-2,2,2,C[2]);px(u-2,v-1,C[2])
  light(p,u,v,6,6,C[1],.39)
}

export function spill(p:Pen,x:number,y:number,w:number,h=15):void{
  const R=random(Math.abs(x*284+y))
  const {r,px}=p
  for(let i=0;i<w;i+=2) {
    const length=h*(.14+.86*R()*R())
    for(let j=length;j>=0;j-=2){
      const a=x+i+Math.sin(i+j*.29)*1.6
      const b=y+j
      const level=j<4?3:j<8?2:1
      r(a-1,b,3,3,'#141e3c')
      r(a,b,2,2,leaves(0)[level])
      px(a+1,b,leaves(0)[level+1])
      if(R()<.1)r(a,b,1,2,'#f28977')
    }
  }
}

export function bed(p:Pen,x:number,y:number,w:number,pink=false,trail=false):void{
  const R=random(Math.abs(x*271+y*37))
  const {r,line}=p
  p.oval(x+w/2-1,y,w*.59,4,shadow)
  plate(p,x,y-11,w,12,3,dark)
  plate(p,x+1,y-9,w-2,8,2,blue)
  r(x+3,y-8,w-6,4,glaze)
  r(x+2,y-9,w-4,2,bone)
  r(x+4,y-7,w-8,1,cool)
  line(x+w-3,y-9,x+w-3,y-3,cream)
  for(let i=4;i<w-1;i+=5)rosette(p,x+i,y-8,4+R()*4,R()<.2?2:0)
  for(let i=6;i<w-3;i+=3+R()*4){
    flower(p,x+i,y-9,4+R()*6,pink?1:0)
  }
  if(trail)spill(p,x+2,y-9,w*.54)
}

function fronds(p:Pen,x:number,y:number,s:number,c:number,dim=0):void{
  const {line,poly,r,px}=p,C=leaves(c),R=random(Math.abs(Math.round(x*1417+y*533)))
  for(let j=0;j<10;j++){
    const a=(j%2?1:-1)*(.17+R()*1.3)
    const f=s*(.46+.6*R())
    const u=Math.sin(a)*f,v=-Math.cos(a)*f
    const k=Math.max(1,Math.min(4,Math.round(2.3+(1-j/10)+.42*a+dim+R()*.4)))
    const cx=x+u*.27,cy=y+v*.77
    poly(C[0],x,y+1,cx+v*.25-2,cy-u*.25,x+u,y+v-1,cx-v*.25+1,cy+u*.25)
    poly(C[k],x,y,cx+v*.25,cy-u*.25,x+u,y+v,cx-v*.25,cy+u*.25)
    poly(C[k-1],x,y,cx+v*.25,cy-u*.25,x+u,y+v)
    line(x+u*.18,y+v*.42,x+u,y+v,C[k+1])
    for(let i=2;i<5;i++) {
      const w=i/6,b=x+w*u,d=y+w*v
      line(b,d,b-v*.08,d+u*.09,C[k+1])
      r(b,d,2,1,C[k])
    }
    if(R()<.64)px(x+u,y+v,C[k+1])
  }
}

function spire(p:Pen,x:number,y:number,size:number,scale:number):void{
  const {poly,r,line}=p
  const R=random(Math.round(215*x+61*y))
  const w=size*.48,h=size*scale
  const t=x+R()*w*.48, a=t-w*.45, b=y-h, c=x+w*.65, d=y-h*.61
  poly('#121735',x-w-2,y-1,x-w+2,d+2,a,b-2,t+2,b-1,c+3,d+2,x+w+1,y,x,y+w*.3)
  poly('#282750',x-w,y-2,x-w+4,d,a,b,t,b,c,d,x+w,y-1,x,y+w*.25)
  poly('#1a1c40',x-w,y-2,x-w+4,d,a,b,t-2,b+5,x-3,y-6,x,y+w*.2)
  poly('#383260',t,b,t+1,b+8,c,d,x+w*.7,y-9,x+w-1,y-1,x+w,y-1,c+2,d)
  poly('#5d496c',a,b+1,t,b,c,d,t+1,b+5,x-w+4,d)
  line(t,b,c,d,'#916077')
  line(a,b,t,b,'#d1837e')
  for(let i=0;i<size*.26;i++){
    const u=R()*w*.61,v=R()*h*.52
    r(x-u,y-v-5,R()*3+1,R()*2+1,'#24244a')
  }
}

export function grove(p:Pen,x:number,y:number,s:number,flowers=0):void{
  const R=random(Math.abs(x*123+y*741))
  p.oval(x-4,y,s*1.1,s*.33,shadow)
  fronds(p,x+s*.1,y-4,s*1.27,flowers===1?3:2)
  fronds(p,x-s*.24,y-3,s*.92,0)
  for(let j=0;j<8;j++){
    const a=x+s*1.78*(R()-.5), b=y-R()*s*.3
    rosette(p,a,b,s*(.23+.31*R()),R()>.63?2:0)
    if(R()>.4)flower(p,a,b,s*(.35+R()*.5),flowers)
  }
}

function bank(p:Pen,x:number,y:number,s:number,reverse:boolean):void{
  p.at(x,y,reverse,()=>{
    spire(p,-18,8,s*.82,1.85)
    spire(p,4,5,s,1.38)
    spire(p,24,10,s*.71,1.28)
    grove(p,36,-5,s*.64,reverse?2:1)
    fronds(p,10,6,s,reverse?1:3,-1)
    fronds(p,1,8,s*.95,2,-1)
    fronds(p,47,8,s*.77,reverse?0:1,-1)
    rosette(p,27,4,s*.68,0,-1)
    rosette(p,16,11,s*.53,3,-1)
    for(let i=0;i<4;i++)flower(p,29+i*5,5,7+lattice(i,y)*15,i===3?0:reverse?2:1)
  })
}

export function greenery({p,phone,padX,width,height}:Studio):void{
  const own=wearing()?.country
  if(phone){
    bed(p,-13,121,35,true)
    bed(p,74,122,34,false,true)
    bed(p,1,185,36,true,true)
    bed(p,128,192,23)
    bed(p,2,322,43,false,true)
    grove(p,-5,259,18,2)
    grove(p,234,257,16,2)
    grove(p,236,341,20,1)
    spill(p,58,316,18,17)
    spill(p,206,362,14,12)
  }else{
    bed(p,16,120,44,true,true)
    bed(p,175,122,39,false,true)
    bed(p,268,123,40,true)
    bed(p,12,202,41,false,true)
    bed(p,197,202,20,true,true)
    bed(p,287,199,29,false,true)
    bed(p,239,295,39,false,true)
    bed(p,114,296,34,true,true)
    bed(p,461,300,53,false,true)
    grove(p,112,127,20,1)
    grove(p,136,120,17,0)
    grove(p,313,128,16,0)
    grove(p,0,236,25,1)
    grove(p,556,196,24,2)
    grove(p,555,232,21,1)
    spill(p,63,198,20)
    spill(p,376,301,18)
    spill(p,512,299,20,14)
    for(let x=-padX;x<12;x+=29)grove(p,x,159+34*lattice(x,73),22,2)
    for(let x=560;x<width+padX;x+=28)grove(p,x,174+37*lattice(x,50),21,0)
  }
  for(const side of [0,1]){
    const edge=phone?11:16
    for(let a=-padX;a<edge;a+=39){
      const x=side?width-a:a
      // Seen from further back there are many of them, so no two are alike.
      if(own){bank(p,x,height+4+lattice(x,3)*20,(phone?24:34)+lattice(x,8)*17,lattice(x,5)<.5);grove(p,x+lattice(x,11)*22,height+(phone?7:3)+lattice(x,3)*20,13+lattice(x,9)*9,Math.floor(lattice(x,2)*3));continue}
      bank(p,x,height+7+lattice(x,3)*17,phone?30:45,!!side)
    }
    bank(p,side?width+13:-8,height+(phone?2:-3)-(side?0:5),phone?35:48,!!side)
  }
}
