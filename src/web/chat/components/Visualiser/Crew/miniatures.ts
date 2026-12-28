import type { Activity } from './actors'
import type { Pen } from '../Quayside/paint'

// Painted at the same resolution as the faces. Keep a simple outline even
// when the interior of the little objects carries a second colour.
const enamels: Record<string,string> = {
  k:'#19152e', d:'#47203e', o:'#91403e', g:'#ce7041', a:'#ffac57',
  s:'#ffda84', c:'#fff1be', w:'#fffce1', r:'#ee4952', p:'#ff9475',
  t:'#1b737e', e:'#10c8ac', m:'#81ffce', l:'#bcfff4', h:'#b8cce6',
  u:'#3566a7', b:'#4db4f7', j:'#7eeeff',
}

type Drawing = readonly string[]
const treasures: Record<Activity,Drawing> = {
  // Thumbed pages, a folded spine and a ribbon tucked into a red cover.
  read: [
    '.wwww...wwww.',
    'rwcccs.scprwr',
    'rcooocdccprcr',
    'rccccsdccprcr',
    'rcoossdcooocr',
    'rccccsdcscccr',
    'rssssgdssssar',
    'pgrrgaoggrrgp',
    'ooorrrarroooo',
  ],
  // The pink rubber, silver ferrule, two planes of lacquer and a dark point
  // sit over a stroke. Making covers writing, images and editing alike.
  make: [
    '........pp...',
    '.......hprr..',
    '......wuhrrr.',
    '.....cahhoo..',
    '....csgooo...',
    '...csago.....',
    '..csago......',
    '.cwwgo.......',
    '.csg....eeem.',
    'hg...temmte..',
    'kteeeet......',
  ],
  check: [
    '...wwwwl...',
    '....huh....',
    '....luh....',
    '....luj....',
    '...luuuj...',
    '..lmmemub..',
    '.llteemmmb.',
    'hlmeeeemmee',
    'jmmeeeetete',
    'ljetttttttb',
    '.ullllllhu.',
  ],
  look: [
    '..ssss.....',
    '.cuuuua....',
    'csjjbbag...',
    'cullbbug...',
    'sujbbuuo...',
    'abbbuhgg...',
    '.gaauggg...',
    '..oggg.sc..',
    '.......cpr.',
    '........aro',
    '.........ro',
  ],
  // A brass compass with a scarlet needle and a blue counterweight.
  direct: [
    '.....asa.....',
    '....aogoa....',
    '..scwkkwcsg..',
    '.scwwwwwrcsg.',
    '.awwwwwrrwca.',
    'acwwwwrrrwcca',
    'agwwworrwwwga',
    'akwwbukwwwwka',
    'gswubbwwwwwsg',
    '.gubbbwwwwsa.',
    '.gubwwwwwcsg.',
    '..ggskksago..',
    '....gaggg....',
  ],
  weigh: [
    '......s......',
    '.....crg.....',
    '..cssssaaaa..',
    '..h...a...h..',
    '.h.h..s..h.h.',
    '.h.h..s..h.h.',
    'wcccs.a.wcccs',
    '.aga..a..aga.',
    '.....csa.....',
    '...csssaaa...',
    '...ggggggg...',
  ],
  // A brass cog, which goes round for as long as they are at it.
  work: [
    '.....sss.....',
    '.ss..sss..aa.',
    '.sssccccsaaa.',
    '..sccaaassa..',
    '..ccaooogaa..',
    'sscaodddooagg',
    'sscaodddooagg',
    'sscaodddooagg',
    '..ssgooooaa..',
    '..asaoooaag..',
    '.aaaaaaaaggg.',
    '.aa..agg..gg.',
    '.....ggg.....',
  ],
}
/** The cog a third of the way to its next tooth, and two thirds. */
const turned:readonly Drawing[]=[
  [
    '.......ss....',
    '..sss..ss....',
    '...sccccs..a.',
    '...ccaaassaa.',
    'ssccaooogaag.',
    'sscaodddooa..',
    '..caodddooa..',
    '..caodddooagg',
    '.sssgooooaagg',
    '.aasaoooaa...',
    '.a..aaaaag...',
    '....gg..ggg..',
    '....gg.......',
  ],
  [
    '....ss.......',
    '....ss..saa..',
    '.s..ccccsa...',
    '.ssccaaass...',
    '.sccaooogaagg',
    '..caodddooagg',
    '..caodddooa..',
    'sscaodddooa..',
    'ssssgooooaag.',
    '...saoooaagg.',
    '...aaaaaa..g.',
    '..aag..gg....',
    '.......gg....',
  ],
]

// Individually painted in-betweens keep the silhouettes readable as the
// thought forms. There is no subpixel interpolation on the way in.
const small:Record<Activity,Drawing>={
  read:[
    'wwc.cww',
    'cscdrcc',
    'cgcdcgc',
    'asacoaa',
    'rrrgrrr',
  ],
  make:[
    '.....pr',
    '....thr',
    '...cah.',
    '..cag..',
    '.cag...',
    'cs..tem',
    'ktme...',
  ],
  check:[
    '..wlw..',
    '...h...',
    '..huh..',
    '..mmj..',
    '.lmeme.',
    'jmtttej',
    '.ljjjl.',
  ],
  look:[
    '.cca...',
    'cwubg..',
    'sjbug..',
    'gbuuo..',
    '.aggc..',
    '.....p.',
    '......r',
  ],
  direct:[
    '..aaa..',
    '.scccr.',
    'acccrrg',
    'gcwkrwg',
    'gubbccg',
    '.bucca.',
    '..ggg..',
  ],
  weigh:[
    '...a...',
    '.ssass.',
    '.h.a.h.',
    'cscacsc',
    '.g.a.g.',
    '...a...',
    '.caaag.',
  ],
  work:[
    '..s.a..',
    '.sccsa.',
    'scaogaa',
    '.sodoa.',
    'aagogag',
    '.aaaag.',
    '..a.g..',
  ],
}

type Nudge=readonly [dx:number,dy:number]
const STILL:Nudge=[0,0]
/** What each of the others does in the bubble while its work goes on: a line written, a page looked down, the flask swirled, the glass moved over something, the needle and the scales settling. */
const stirs:Record<Exclude<Activity,'work'>,readonly Nudge[]>={
  make:[[-1,0],[0,-1],[1,0],[0,0]],read:[[0,-1],[0,-1],[0,1],[0,1]],check:[[1,0],[0,1],[-1,0],[0,0]],
  look:[[1,0],[1,1],[0,1],[-1,0]],direct:[[1,0],[-1,0],[1,0],[0,0]],weigh:[[0,1],[0,0],[0,-1],[0,0]],
}
/** Drawings in a second, and how many of them the others move for before they rest as long. */
const RATE=6,STIRS=8

/** `small` is also what someone holds in their hand. With `t`, in seconds, it moves as the work does. */
export function miniature(p:Pen,id:Activity,size:'full'|'small',t=0):void{
  const cel=t<Infinity?Math.floor(t*RATE):0,turn=cel%3
  const art=size==='small'?small[id]:id==='work'&&turn?turned[turn-1]:treasures[id]
  const [dx,dy]=id==='work'||cel===0||cel%(STIRS*2)>=STIRS?STILL:stirs[id][cel%4]
  const x=dx-Math.floor(art[0].length/2),y=dy-Math.floor(art.length/2)
  for(let row=0;row<art.length;row++)for(let col=0;col<art[row].length;col++)
    if(art[row][col]!=='.')p.r(x+col,y+row,1,2,enamels.k)
  for(let row=0;row<art.length;row++)for(let col=0;col<art[row].length;col++) {
    const tint=art[row][col]
    if(tint!=='.')p.px(x+col,y+row,enamels[tint])
  }
}
