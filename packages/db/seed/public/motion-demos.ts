import { MOTION_PROMPT, retiredTechniqueFor, seedId, techniqueFor } from './catalog.js'
import { EXTENDED_MOTION_DEMOS, type SeedMotionDemo } from './packs/index.js'
import { canvasPlayback, seedSpecMotionParams } from './packs/stage.js'

// Each generated TSX module fills its host container responsively at capped DPR.
// The sandbox pauses CSS animations itself, and Canvas releases RAF on pause.
function canvas(header: string, title: string, duration: number, paint: string, extraSetup = '') {
  return `// ${header}
import{useEffect,useRef}from'react'
export default function Demo(){
const ref=useRef(null)
useEffect(()=>{
const el=ref.current,c=el.getContext('2d'),pi=Math.PI,sin=Math.sin,cos=Math.cos
const clamp=x=>x<0?0:x>1?1:x,lerp=(a,b,x)=>a+(b-a)*x,prog=(x,a,b)=>clamp((x-a)/(b-a)),ease=x=>.5-.5*cos(pi*clamp(x))
const ink='#111526',white='#f5f4ff',iris='#8983ff',mint='#69efd0',coral='#ff816c',gold='#ffc769'
let _sc=1,_ox=0,_oy=0,vx0=0,vy0=0,vw=640,vh=360
const box=(x,y,w,h,r,col)=>{if(!x&&!y&&w===640&&h===360&&!r){c.fillStyle=col;c.fillRect(vx0,vy0,vw,vh);return}if(w>0&&h>0){c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,Math.max(0,r));c.fill()}},dot=(x,y,r,col)=>r>0&&box(x-r,y-r,r*2,r*2,r,col)
const text=(s,x,y,z,col,w=800,f='system-ui')=>{c.font=w+' '+z+'px '+f;c.fillStyle=col;c.fillText(s,x,y)}
${extraSetup ? extraSetup.trim() : ''}
let pointer=null,tap=false,a=0
function paint(still,paused){
const t=still||(paused&&!elapsed)?.72:(elapsed*1000/${duration})%1,p=ease(t*1.65),wave=.5-.5*cos(a=2*pi*t),[mx,my]=pointer&&!still?pointer:[320+176*sin(a),180+66*cos(a)]
c.save()
c.setTransform(dpr,0,0,dpr,0,0)
const bg=c.createRadialGradient(cssW/2,cssH*.33,16,cssW/2,cssH/2,Math.max(cssW,cssH)*.72);bg.addColorStop(0,'#272947');bg.addColorStop(1,ink);c.fillStyle=bg;c.fillRect(0,0,cssW,cssH)
c.setTransform(dpr*_sc,0,0,dpr*_sc,dpr*_ox,dpr*_oy)
c.textAlign='center';c.textBaseline='middle'
${paint.trim()}
c.restore()
}
${canvasPlayback({
    onResize: `_sc=Math.min(cssW/640,cssH/360);_ox=(cssW-640*_sc)/2;_oy=(cssH-360*_sc)/2
vx0=-_ox/_sc;vy0=-_oy/_sc;vw=cssW/_sc;vh=cssH/_sc`,
    setup: `el.onpointermove=e=>{const b=el.getBoundingClientRect();pointer=[((e.clientX-b.left)-_ox)/_sc,((e.clientY-b.top)-_oy)/_sc]}
el.onpointerleave=()=>{pointer=null};el.onclick=()=>{tap=!tap;elapsed=0;sync()}`,
    cleanup: 'el.onpointermove=el.onpointerleave=el.onclick=null',
  })}
},[])
return <canvas ref={ref} aria-label="${title}" style={{display:'block',width:'100vw',height:'100dvh',background:'#111526'}}/>
}`
}

const featured = [1001, 1004, 1010, 1013, 1015, 1051, 1023, 1283]

interface DemoOptions {
  motionPromptId?: string
  upstreamId?: string
  pack?: string
  setup?: string
  retiredTechnique?: number
  primaryDemo?: boolean
}

function demo(
  number: number,
  technique: number | readonly number[] | null,
  title: string,
  whySaved: string,
  use: string,
  durationMs: number,
  accent: string,
  paint: string,
  options: DemoOptions = {},
): SeedMotionDemo {
  const opts: DemoOptions = options
  const code = `A-${number}`
  const techNums = technique == null ? [] : (Array.isArray(technique) ? technique : [technique])
  const attached = techNums.map(n => techniqueFor(`T-${n}`))
  const retired = opts.retiredTechnique != null ? retiredTechniqueFor(`T-${opts.retiredTechnique}`) : undefined
  const meta = retired ?? attached[0]
  const source = meta?.upstreamAttribution
  const upstreamId = opts.upstreamId ?? (typeof source === 'object' ? source.id : undefined)
  if (!upstreamId) throw new Error(`Official public demo ${code} requires a Motion Prompt upstream attribution`)
  const copyright = typeof source === 'object' ? source.copyright : MOTION_PROMPT.copyright
  const header = `Motion Prompt ${upstreamId} · MIT License — ${copyright}`
  const rank = featured.indexOf(number)
  const extra: Record<string, string | boolean> = { loop: true, replay: 'click' }
  if (opts.motionPromptId) extra.motionPromptId = opts.motionPromptId
  const pack = opts.pack ?? upstreamId.split('#')[0]
  if (pack) extra.pack = pack
  const useTags = [...new Set([use, ...(meta ? [meta.domainSlug] : [])])]
  const styleTags = [...new Set(['geometric', ...(meta?.rhythmTags ?? [])])]
  return {
    id: seedId(code), code,
    techniqueCodes: attached.map(item => item.code),
    ...(retired ? { retiredTechniqueCode: retired.code } : {}),
    primaryDemo: opts.primaryDemo ?? (retired === undefined && attached.length === 1),
    title, whySaved,
    mediaType: 'UI_MOTION' as const, motionKind: 'CODE' as const,
    motionParams: { durationMs, ...seedSpecMotionParams(code), extra },
    motionCode: canvas(header, title, durationMs, paint, opts.setup ?? ''),
    licenseType: 'COMMERCIAL' as const,
    licenseInfo: `${header}. React/Canvas adaptation by Glim contributors. See NOTICE.`,
    sourceUrl: MOTION_PROMPT.url,
    useTags, styleTags,
    dominantColors: ['#111526', '#272947', accent],
    isFeatured: rank !== -1,
    featuredRank: rank < 0 ? null : rank + 1,
  }
}

const CUSTOM_MOTION_DEMOS: SeedMotionDemo[] = [
  demo(1013, 54, '偏转唱片 · 3D hover tilt', '沿卡面移动指针，观察近边透视放大、高光反光层随光斑滑移与底部投影反向偏移。', 'card', 5200, '#ff816c', `
const u=(mx-320)/540, v=(my-180)/360
function projPt(x,y){
  const depth=x*sin(u)*cos(v)+y*sin(v), k=460/(460-depth)
  return [320+x*cos(u)*k, 174+(y*cos(v)-x*sin(u)*sin(v))*k]
}
function point(x,y){ const q=projPt(x,y); c.lineTo(q[0],q[1]) }
c.fillStyle='rgba(5,7,18,.52)'; c.beginPath(); c.ellipse(320-u*42, 314-v*12, 148, 15, 0, 0, 2*pi); c.fill()
const cardPath=()=>{
  const w=156, h=108, r=18, corners=[[w-r,-h+r,-pi/2,0],[w-r,h-r,0,pi/2],[-w+r,h-r,pi/2,pi],[-w+r,-h+r,pi,1.5*pi]]
  c.beginPath()
  corners.forEach(([cx,cy,a0,a1],ci)=>{
    for(let i=0;i<=8;i++){ const ang=lerp(a0,a1,i/8), q=projPt(cx+r*cos(ang),cy+r*sin(ang)); ci===0&&i===0?c.moveTo(q[0],q[1]):c.lineTo(q[0],q[1]) }
  })
  c.closePath()
}
c.save(); cardPath(); c.fillStyle=coral; c.fill(); c.clip()
for(const r of [89,78,76,66,64,54,52,28,6]){
  c.beginPath()
  for(let i=0;i<120;i++) point(r*cos(pi*i/60),r*sin(pi*i/60))
  c.closePath(); c.fillStyle=r===28?gold:[78,66,54].includes(r)?'#434367':ink; c.fill()
}
const gx=320+(mx-320)*.82, gy=174+(my-180)*.82
const gl=c.createRadialGradient(gx,gy,8,gx,gy,215)
gl.addColorStop(0,'rgba(255,255,255,.46)'); gl.addColorStop(.45,'rgba(255,255,255,.12)'); gl.addColorStop(1,'rgba(255,255,255,0)')
c.fillStyle=gl; c.fillRect(0,0,640,360); c.restore()
cardPath(); c.strokeStyle='rgba(255,255,255,.32)'; c.lineWidth=2; c.stroke()
dot(mx,my,8,'rgba(255,255,255,.92)'); dot(mx,my,4,ink)`, { motionPromptId: '153', upstreamId: 'lp2#09' }),

  demo(1014, 55, '封面展开 · Shared element transition', '点击切换往返方向，跟住列表第一张封面如何不间断形变为详情页顶部主视觉并顺势滑出正文。', 'navigation', 4800, '#ffc769', `
const u=still?.76:(tap?1-wave:wave)
const listA=clamp(1-u*1.8), detA=clamp((u-.45)*2.1)
if(listA>0){
  c.save(); c.globalAlpha=listA
  for(let i=0;i<3;i++){
    box(102,48+92*i,436,78,16,'#1b2142')
    if(i>0) box(114,56+92*i,96,62,10,i===1?'#3b4276':'#2d3564')
    box(228,68+92*i,250-38*i,13,6,white); box(228,94+92*i,154,8,4,iris)
  }
  c.restore()
}
if(detA>0){
  c.save(); c.globalAlpha=detA; c.translate(0,(1-detA)*22)
  box(96,214,448,118,18,'#1b2142')
  box(118,236,196,15,7,white); box(118,266,380,9,4,'#8891c7'); box(118,286,336,9,4,'#5c6596'); box(118,306,240,9,4,'#5c6596')
  c.restore()
}
const hx=lerp(114,96,u), hy=lerp(56,28,u), hw=lerp(96,448,u), hh=lerp(62,172,u), hr=lerp(10,20,u)
c.save(); c.beginPath(); c.roundRect(hx,hy,hw,hh,hr); c.fillStyle=iris; c.fill(); c.clip()
const sx=hx+hw*.68, sy=hy+hh*.34, sc=hh/62
dot(sx,sy,15*sc,gold); dot(hx+hw*.28,hy+hh*1.08,42*sc,ink); dot(hx+hw*.74,hy+hh*1.12,38*sc,mint)
c.restore()
if(detA>0){
  c.save(); c.globalAlpha=detA
  box(114,44,86,28,14,'rgba(17,21,38,.78)'); text('← Back',157,58,13,white,700)
  c.restore()
}`, { motionPromptId: '161', upstreamId: 'lp2#17' }),

  demo(1015, 56, '波峰工具栏 · Dock magnification', '指针掠过悬浮工具栏时，靠近光标的图标连同底座胶囊按高斯曲线平滑放大并浮现名称气泡。', 'navigation', 5100, '#ffc769', `
const labels=['Spark','Theme','Craft','Launch','Focus'], icons=['✳','◒','✦','↗','◉'], cols=[iris,gold,mint,coral,white]
const widths=[-2,-1,0,1,2].map(i=>58+48*Math.exp(-(((mx-320-i*84)/86)**2)))
const totalW=widths.reduce((s,w)=>s+w,0)+48
let x=320-totalW/2
box(x-20,174,totalW+40,72,26,'rgba(255,255,255,.09)')
c.strokeStyle='rgba(255,255,255,.18)'; c.lineWidth=1.5; c.beginPath(); c.roundRect(x-20,174,totalW+40,72,26); c.stroke()
let bestI=0, bestW=0, bestX=320
widths.forEach((w,i)=>{
  const lift=(w-58)*.32, top=228-w-lift
  if(w>bestW){ bestW=w; bestI=i; bestX=x+w/2 }
  box(x,top,w,w,w*.26,cols[i])
  text(icons[i],x+w/2,top+w/2,w*.52,ink)
  x+=w+12
})
const tipA=clamp((bestW-74)/24)
if(tipA>0){
  c.save(); c.globalAlpha=tipA
  box(bestX-44,96-(bestW-58)*.32,88,28,14,'rgba(17,21,38,.88)')
  text(labels[bestI],bestX,110-(bestW-58)*.32,13,white,700)
  c.restore()
}
dot(mx,272,6,white)`, { motionPromptId: '249', upstreamId: 'lp3#09' }),
]

export const PUBLIC_MOTION_DEMOS: SeedMotionDemo[] = [
  ...CUSTOM_MOTION_DEMOS,
  ...EXTENDED_MOTION_DEMOS,
].sort((a, b) => Number(a.code.slice(2)) - Number(b.code.slice(2)))
