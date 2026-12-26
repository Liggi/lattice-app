import { type Pen, random, lattice, shadow, ink, light } from './paint'
import { wearing } from '../Elsewhere/dress'

const tones = [
  ['#171831','#1a2945','#213f58','#2a6063','#3b8472','#86af78'],
  ['#171830','#222648','#343960','#525076','#996481','#fa987b'],
  ['#311c3c','#562542','#853449','#b74e48','#e1754d','#ffbf6c'],
  ['#15192f','#16223c','#19344b','#1d4958','#2a6963','#60977a'],
  ['#171731','#332349','#583357','#865072','#c27083','#ffc2a1'],
  ['#211831','#293148','#454850','#797055','#b7875e','#ffd279']
]

/** A cluster has a silhouette with dark pockets and islands of sunlit leaves.
 * The broad light falls from the upper left. Small reflected edges pick up the water. */
export function tuft(p:Pen,x:number,y:number,s:number,c=0,level=0,seed=7):void {
  const {oval,r,px}=p,C=(wearing()?.tones??tones)[c], R=random(Math.abs(Math.round(x*237+y*59+s*11+seed)))
  const leaves=Math.max(6,Math.floor(s*1.25))
  const lobes=Array.from({length:leaves},(_,i)=>{
    const a=i*2*Math.PI/leaves,size=s*(.2+R()*.25)
    return {ox:x+Math.cos(a)*s*.75,oy:y+Math.sin(a)*s*.58,v:size}
  })
  const shape=(n:number,dy:number,scale:number)=>{
    oval(x,y+dy,s*.88*scale,s*.68*scale,C[n])
    for(const {ox,oy,v} of lobes){
      oval(x+(ox-x)*scale,y+(oy-y)*scale+dy,v*scale,v*scale*.74,C[n])
    }
  }
  shape(0,2,1.03);shape(1,1,1)
  const turn=Math.max(1,Math.min(4,2+level))
  for(const {ox,oy,v} of lobes){
    const l=Math.max(1,Math.min(4,turn+Math.floor((y-oy)*1.3/s+(x-ox)*.55/s+.27+R()*.48)))
    oval(ox,oy,v,v*.71,C[l])
    for(let k=0;k<v*1.55;k++){
      const a=R()*Math.PI*2,dx=Math.cos(a)*v*R(),dy=Math.sin(a)*v*.79*R()
      const shade=dy+dx*.35<-v*.22?Math.min(5,l+1):dy>v*.39?Math.max(0,l-1):l
      r(ox+dx,oy+dy,1+R()*2,1+R(),C[shade])
      if(R()>.32)px(ox+dx+1,oy+dy-1,C[shade])
    }
  }
  for(let i=0;i<s*.69;i++){
    const u=R()*1.4-.8,v=R()*.87-.55
    const l=Math.max(1,Math.min(4,turn+Math.round(-v-.6*u-.2+R())))
    const a=x+u*s,b=y+v*s
    oval(a,b,s*.28,s*.21,C[l])
    for(let k=0;k<s*.55;k++){
      const dx=R()*.55*s,dy=R()*.3*s
      r(a+dx-s*.3,b+dy-s*.25,1+R()*2,1+R(),C[l+(dy<s*.11?1:0)])
    }
  }
}

export function tree(p:Pen,x:number,y:number,s:number,c=0,shade=0):void {
  const {line,oval,poly}=p
  oval(x+3,y,s*.9,s*.31,shadow)
  poly(ink,x-s*.37,y+2,x-4,y-6,x-4,y-s*1.1,x+4,y-s*1.1,x+4,y-7,x+s*.39,y+2,x+2,y-1)
  line(x-2,y-4,x-2,y-s,'#754151',2)
  line(x,y-7,x,y-s,'#462942',3)
  line(x-2,y-s*.37,x-s*.49,y-s,'#422942',3)
  line(x+1,y-s*.48,x+s*.46,y-s,'#38243a',3)
  for(const [dx,dy,size,l] of [[0,-1.37,.77,0],[-.48,-1,.47,0],[.46,-1.06,.53,-1],[-.06,-.86,.44,-1],[.36,-1.56,.56,0],[-.29,-1.56,.56,1],[-.08,-1.99,.42,1]]){
    tuft(p,x+s*dx,y+s*dy,s*size,c,l+shade)
  }
}

export function ivy(p:Pen,x:number,y:number,w:number,height=12,sunset=false):void {
  const {r,px}=p,R=random(222+Math.abs(x*77+y*53)),C=(wearing()?.tones??tones)[sunset?2:0]
  for(let j=0;j<w;j+=2){
    const len=height*R()*R()
    for(let t=-2;t<len;t+=2) {
      const dx=x+j+(R()-.5)*3
      const n=t<-1?4:t<2?3:t<5?2:1
      r(dx,y+t,2,4,C[0])
      r(dx,y+t-1,2,2,C[n])
      px(dx+1,y+t-1,C[n+1])
      if(R()<.16) r(dx,y+t,1,2,sunset?'#ffb85b':'#cf86a7')
    }
  }
}
export function blooms(p:Pen,x:number,y:number,w:number,pink:boolean):void {
  const R=random(528+Math.abs(y+x)*61),dress=wearing()?.blooms
  for(let k=0;k<w;k+=1.4){
    const h=R()*5,q=x+k
    p.line(q,y,q-2+R()*3,y-h-1,'#264052')
    p.r(q,y-h-1,2,2,R()<.5?'#4f966f':'#a49156')
    if(R()<.7) {
      p.r(q,y-h-3,2,2,dress?dress[pink?0:2]:pink?'#c24b65':'#ffad53')
      p.r(q+1,y-h-4,2,2,dress?dress[pink?1:3]:pink?'#ff9792':'#ffe796')
      p.px(q,y-h-4,'#ffe6b1')
    }
  }
}
export function pot(p:Pen,x:number,y:number,pink=false):void {
  const {r,oval}=p
  oval(x,y+1,7,2,shadow)
  r(x-4,y-7,9,8,ink);r(x-5,y-7,11,6,ink)
  r(x-4,y-6,9,5,'#864044');r(x-3,y-4,6,4,'#9d4946')
  r(x-3,y-5,2,4,'#eb8751');r(x-6,y-8,13,3,ink)
  r(x-5,y-8,11,2,'#cb6750');r(x-5,y-8,8,1,'#ffb171')
  tuft(p,x,y-10,5,0,1)
  blooms(p,x-5,y-9,10,pink)
}

/** Fireflies. Each wanders about its own spot, and glows and fades. */
export function glints(p:Pen,x:number,y:number,w:number,h:number,n:number,sec:number|null):void {
  for(let i=0;i<n;i++){
    const own=(sec??0)*(.5+lattice(i,77)*.4)+lattice(i,41)*6.3
    const wander=sec===null?0:3
    const a=x+lattice(i,98)*w+Math.sin(own)*wander,b=y+lattice(i,135)*h+Math.cos(own*1.3)*wander*.7
    const glow=sec===null?1:Math.max(0,Math.min(1,.55+Math.sin(own*2.1)*.8))
    if(glow<.12)continue
    p.g.globalAlpha=glow
    p.px(a,b,'#ffcd7c')
    p.g.globalAlpha=1
    light(p,a,b,4,4,'#ff8922',.42*glow)
  }
}
