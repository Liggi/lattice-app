import { type Studio, type Pen, lamp, crate, barrel, post, shadow } from './paint'
import { tuft, pot, blooms, ivy } from './garden'
import { canopy } from './houses'
import { desk, shelf, rack, easel, seat, copies } from './work'
import { stations } from './places'

// The brass pins, the route and the worker's pointer share an origin.
// The survey station on the Moon has the same waypoints.
export function pathBoard(p:Pen,x:number,y:number):void{
  const {r,line,px,oval}=p
  p.at(x,y,false,()=>{
    const ink='#211831'
    oval(21,-1,14,3,shadow)
    for(const col of [10,30]){
      r(col-1,-26,5,26,ink);r(col,-25,2,24,'#a34e39');r(col,-24,1,22,'#f59954')
    }
    r(8,-26,27,20,ink);r(9,-25,25,18,'#733547')
    r(8,-8,26,1,'#c57744');r(7,-28,28,4,ink);r(8,-27,27,2,'#ad4f38')
    r(8,-27,25,1,'#ffb452');r(10,-24,23,14,'#ffdc8e')
    r(11,-24,21,12,'#ffecaf')
    p.poly('#61b6bc',10,-24,19,-24,17,-21,14,-21,12,-18,10,-17)
    p.poly('#61b6bc',20,-10,26,-15,28,-15,33,-20,33,-10)
    for(const i of [0,1,2]){
      r(25+i,-13+i,2+i,1,'#abf1cb')
      r(11+i*2,-23,2,1,'#92ddd3')
    }
    line(14,-16,20,-19,'#97443c');line(20,-19,24,-18,'#97443c')
    line(24,-18,28,-22,'#97443c')
    for(const [a,b] of [[14,-16],[28,-22]]){
      r(a-1,b-1,3,3,ink);r(a-1,b-1,2,2,'#dc5934');px(a-1,b-1,'#fff7cd')
    }
    for(const u of [10,31]){r(u,-25,2,2,ink);px(u,-25,'#ffd281')}
  })
}

export function rug(p:Pen,x:number,y:number,w:number,[edge,field,inner]:readonly [string,string,string]=['#d8814f','#8e3546','#752f4b']):void {
  const {r,px}=p
  r(x-1,y-1,w+4,26,shadow)
  r(x,y,w,24,'#382139')
  r(x+1,y+1,w-2,22,field)
  r(x+2,y+2,w-4,20,edge)
  r(x+3,y+3,w-6,18,inner)
  for(let i=0;i<w-6;i+=4){
    for(const j of [1,22]){
      r(x+3+i,y+j,2,1,'#ffbf6f')
      px(x+5+i,y+(j===1?4:19),'#d06d4e')
    }
  }
  for(let j=1;j<24;j+=3){
    r(x-2,y+j,2,1,'#d68e65')
    r(x+w,y+j,2,1,'#d68e65')
  }
}

/** What they work at. It stays when nobody is there. */
export function furnish({p,phone}:Studio):void {
  // Archive. One person at the shelves, one bringing a stack of books,
  // one by the window and one leaning into the light of an open ledger.
  if(phone){
    shelf(p,-9,119,29)
    copies(p,5,95,2)
    seat(p,133,138)
    desk(p,79,142,25,'read')
    pot(p,12,147,true)
    lamp(p,30,155,13)
  } else {
    shelf(p,6,144,38)
    copies(p,17,119,3)
    pot(p,38,117)
    ivy(p,27,119,12,8)
    seat(p,181,137)
    desk(p,106,150,28,'read')
    pot(p,30,170,true)
    tuft(p,48,170,8,0)
    blooms(p,46,170,14,false)
    lamp(p,66,176,17)
    pot(p,156,176)
    pot(p,168,172)
    lamp(p,115,137)
  }

  // The lower court. A sheet can move between rack, easel and drafting table.
  if(phone){
    canopy(p,-23,205,48)
    rack(p,32,202,29)
    easel(p,49,250)
    desk(p,105,258,32,'chart')
    pot(p,17,267)
    barrel(p,55,285)
    lamp(p,64,285,16)
    pot(p,36,283,true)
  }else{
    canopy(p,6,228,64)
    crate(p,39,227)
    barrel(p,27,235)
    rack(p,91,217,40)
    easel(p,78,256)
    desk(p,181,252,36,'chart')
    copies(p,188,238,2)
    pot(p,107,265)
    pot(p,87,286,true)
    barrel(p,249,220)
    barrel(p,264,226)
    crate(p,247,239)
  }
  // The survey pier. A sighting, a depth reading and a path check all need
  // different edges of the water. Leave the route across the bridge clear.
  const [ax,ay]=stations(phone)[11]
  pathBoard(p,ax,ay)
  if(phone) {
    barrel(p,219,219)
    post(p,211,302)
    crate(p,191,339)
    crate(p,202,346)
    lamp(p,211,350,13)
  }else{
    crate(p,487,219)
    barrel(p,473,220)
    barrel(p,480,234)
    lamp(p,493,246,10)
    post(p,402,233,11)
  }
  // The coordinator can step away from the plan without hiding any of the workers.
  const cy=phone?211:157
  rug(p,phone?73:212,cy-16,phone?64:67)
}
