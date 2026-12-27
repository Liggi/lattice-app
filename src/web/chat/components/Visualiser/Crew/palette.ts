// The colours people are painted in. Each ramp is lit from the right.
export type Ramp = readonly [shadow:string,body:string,sun:string,shine:string]
export const rim='#15122c'
export const silver:Ramp=['#384065','#7e90b7','#d7dce8','#fffce9']

export const SKIN={
  pale:['#a45862','#e59a8a','#ffd3b8','#fff1da'],
  fair:['#872840','#df6c53','#ffb984','#ffe49b'],
  olive:['#6d3b34','#b0774a','#e0aa6c','#fbd796'],
  tan:['#612637','#983a30','#d77543','#ffa265'],
  brown:['#4a1b34','#743740','#ae5f47','#e8935f'],
  umber:['#38162d','#60303a','#93503f','#cc7c52'],
  deep:['#28122a','#472436','#74403d','#a9654c'],
} as const satisfies Record<string,Ramp>

export const HAIR={
  black:['#19152b','#2b2140','#4a3a63','#8071a0'],
  brown:['#2a1730','#53303f','#8a5147','#c98a62'],
  auburn:['#41182f','#84293a','#bd4a3a','#f08a5c'],
  ginger:['#6b2430','#c24f2c','#f58a3c','#ffc878'],
  blonde:['#7a4238','#c98444','#f5c45e','#fff0a8'],
  grey:['#34344f','#646884','#9da4b8','#dde2ea'],
  white:['#6e7596','#b3bbd0','#e9ecf2','#ffffff'],
  blue:['#1a2560','#2a4fa8','#4a8fe0','#a4e0ff'],
  pink:['#6a1f56','#c23d82','#f573a8','#ffc0d4'],
  green:['#123c40','#1f7a5a','#4fc06e','#c0f28a'],
  purple:['#2c1a55','#5a35a0','#9462dc','#d6b2ff'],
} as const satisfies Record<string,Ramp>

export const CLOTH={
  rain:['#8e261f','#d3451a','#ff8218','#ffcf54'],
  teal:['#1c3557','#146e7f','#22bdad','#8ff8d0'],
  red:['#681c40','#b42b47','#f65555','#ffb77e'],
  moss:['#133e49','#247354','#70b362','#cfe771'],
  violet:['#3f2461','#694497','#a17be5','#d5c8ff'],
  sky:['#1c3061','#365d8e','#539fca','#8ff1ec'],
  mustard:['#6b3a2c','#b87426','#eeb235','#ffe887'],
  navy:['#161a42','#26336e','#40569c','#7f9fdc'],
  cream:['#7d5f68','#c4a58e','#f3e0ba','#fffbe6'],
  rose:['#7a2a55','#c4507c','#f58aa4','#ffcbc8'],
  coal:['#1d1b33','#363450','#5a5a78','#9698b4'],
  sand:['#5a3a3e','#96694e','#cf9f6a','#f5d79a'],
  leaf:['#26402c','#4c7a2e','#94c23c','#e2f27a'],
  white:['#5d6a90','#a9b6d2','#e6ecf5','#ffffff'],
  plum:['#35143f','#6a2560','#a8437e','#e88aa8'],
} as const satisfies Record<string,Ramp>
