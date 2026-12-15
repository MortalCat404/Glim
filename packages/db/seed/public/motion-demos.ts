import { MOTION_PROMPT, seedId, techniqueFor } from './catalog.js'

// Each generated TSX module includes its own stage. The sandbox pauses CSS
// animations itself, but Canvas must also release its frame callback on pause.
function canvas(header: string, title: string, duration: number, paint: string, extraSetup = '') {
  return `// ${header}
import{useEffect,useRef}from'react'
export default function Demo(){
const ref=useRef(null)
useEffect(()=>{
const el=ref.current,c=el.getContext('2d'),root=document.documentElement,red=matchMedia('(prefers-reduced-motion:reduce)'),pi=Math.PI,sin=Math.sin,cos=Math.cos
c.textAlign='center';c.textBaseline='middle'
const clamp=x=>x<0?0:x>1?1:x,lerp=(a,b,x)=>a+(b-a)*x,prog=(x,a,b)=>clamp((x-a)/(b-a)),ease=x=>.5-.5*cos(pi*clamp(x))
const ink='#111526',white='#f5f4ff',iris='#8983ff',mint='#69efd0',coral='#ff816c',gold='#ffc769'
const box=(x,y,w,h,r,col)=>{if(w>0&&h>0){c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,Math.max(0,r));c.fill()}},dot=(x,y,r,col)=>r>0&&box(x-r,y-r,r*2,r*2,r,col)
const text=(s,x,y,z,col,w=800,f='system-ui')=>{c.font=w+' '+z+'px '+f;c.fillStyle=col;c.fillText(s,x,y)}
${extraSetup ? extraSetup.trim() : ''}
let frame=0,last=0,elapsed=0,pointer=null,tap=false,a=0
function draw(now){
const still=red.matches||root.dataset.reducedMotion==='true',paused=root.dataset.paused==='true'||document.hidden
if(last&&now>last&&!paused&&!still)elapsed+=Math.min(64,now-last);last=now
const t=still||(paused&&!elapsed)?.72:(elapsed/${duration})%1,p=ease(t*1.65),wave=.5-.5*cos(a=2*pi*t),[mx,my]=pointer&&!still?pointer:[320+176*sin(a),180+66*cos(a)]
c.save()
const bg=c.createRadialGradient(320,120,16,320,180,390);bg.addColorStop(0,'#272947');bg.addColorStop(1,ink);c.fillStyle=bg;c.fillRect(0,0,640,360)
${paint.trim()}
c.restore()
if(!still&&!paused)frame=requestAnimationFrame(draw)
}
const sync=()=>{cancelAnimationFrame(frame);last=0;draw(0)},obs=new MutationObserver(sync),ac=new AbortController(),sg={signal:ac.signal}
obs.observe(root,{attributes:true,attributeFilter:['data-paused','data-reduced-motion']})
red.addEventListener('change',sync,sg);document.addEventListener('visibilitychange',sync,sg)
el.onpointermove=e=>{const b=el.getBoundingClientRect();pointer=[640*(e.clientX-b.left)/b.width,360*(e.clientY-b.top)/b.height]}
el.onpointerleave=()=>{pointer=null};el.onclick=()=>{tap=!tap;elapsed=0;sync()};sync()
return()=>{cancelAnimationFrame(frame);obs.disconnect();ac.abort();el.onpointermove=el.onpointerleave=el.onclick=null}
},[])
return <canvas ref={ref} width={640} height={360} aria-label="${title}" style={{width:'100vw',height:'100dvh',objectFit:'contain',background:'#111526'}}/>
}`
}

// Shared compact 3D perspective stage and studio viewfinder HUD for camera moves (#025-#046).
const camStageSetup = `const F0=380,cam=o=>({x:0,y:1.5,z:0,yaw:0,pitch:0,roll:0,f:F0,...o}),P=(k,col,x,y,w,h)=>{k.fillStyle=col;k.fillRect(x,y,w,h)},O=(k,col,x,y,r)=>{k.fillStyle=col;k.beginPath();k.arc(x,y,r,0,2*pi);k.fill()}
const proj=(m,X,Y,Z)=>{const dx=X-m.x,dy=Y-m.y,dz=Z-m.z,cy=cos(m.yaw),sy=sin(m.yaw),x1=dx*cy-dz*sy,z=dx*sy+dz*cy,cp=cos(m.pitch),sp=sin(m.pitch),z2=dy*sp+z*cp,s=m.f/z2;return{x:s*x1,y:s*(z*sp-dy*cp),z:z2,s}}
const seg=(k,m,x1,z1,x2,z2)=>{const p=proj(m,x1,0,z1),q=proj(m,x2,0,z2);p.z>.25&&q.z>.25&&(k.moveTo(p.x,p.y),k.lineTo(q.x,q.y))}
const fig=(k,o={})=>{const sw=.4*sin(o.walk||0),col=o.col||coral,R=(x,y,r,a,b,w,h)=>{k.save();k.translate(x,y);k.rotate(r);P(k,col,a,b,w,h);k.restore()};P(k,col,-.22,.82,.44,.64);O(k,col,0,1.63,.16);for(const s of[-1,1]){R(.08*s,.86,s*sw,-.07,-.86,.14,.86);R(.24*s,1.38,o.armUp?s*2.4:-s*sw,-.06,-.56,.12,.56)}o.face!=null&&cos(o.face)>0&&O(k,white,sin(o.face)*-.09,1.65,.04)}
function world(m,o={},k=c){const{sky,blurBg:B=0,blurFg:G=0,sun:U=[16,24,140],sunCol:S=gold,sunScale:K=1,mtn=1,xs=24,blds=1,trees=1,fg,extra,person:ps,after}=o,sb=b=>(B||G)&&(k.filter=b>.1?'blur('+b.toFixed(1)+'px)':'none'),bp=()=>k.beginPath();k.save();k.translate(320,180);k.rotate(m.roll||0);sky&&P(k,sky,-700,-450,1400,900);sb(B);if(U){const p=proj(m,...U);p.z>.25&&O(k,S,p.x,p.y,Math.max(0,4.8*p.s*K))}if(mtn){k.fillStyle='#22284e';bp();for(const[x,y]of[[-180,0],[-90,21],[-10,8],[52,24],[180,0]]){const q=proj(m,x,y,130);x<-170?k.moveTo(q.x,q.y):k.lineTo(q.x,q.y)}k.fill()}k.strokeStyle='#2d3462';k.lineWidth=1.2;bp();const z0=Math.floor(m.z/4)*4;for(let z=z0+4;z<=z0+52;z+=4)seg(k,m,-xs+m.x,z,xs+m.x,z);for(let x=Math.floor(m.x/4)*4-xs;x<=m.x+xs;x+=4)seg(k,m,x,z0+2,x,z0+52);k.stroke();k.strokeStyle='#4e5791';bp();seg(k,m,m.x-180,m.z+150,m.x+180,m.z+150);k.stroke();const L=[],A=(X,Y,Z,fn,f)=>{const p=proj(m,X,Y,Z);p.z>.25&&L.push([p,fn,f])};if(blds)for(const[x,h,z]of[[-13,11,44],[-8.5,15,46],[10,12,45]])A(x,0,z,()=>{P(k,'#1d2344',-1.5,0,3,h);for(let y=2;y<h-1;y+=3)P(k,'#ffc76988',-1,y,2,.55)});if(trees)for(const[x,z]of[[-6.5,20],[6.5,18],[-9.5,26]])A(x,0,z,()=>{P(k,'#4a527f',-.1,0,.2,2);O(k,'#2b6b6c',0,2.7,1.2)});if(fg)for(const[x,z]of fg)A(x,0,z,()=>{P(k,iris,-.09,0,.18,1.35);P(k,mint,-.16,1.28,.32,.14)},1);if(extra)for(const e of extra)A(...e);ps&&A(ps.x||0,ps.y||0,ps.z||8,()=>fig(k,ps));for(const[p,fn,f]of L.sort((a,b)=>b[0].z-a[0].z)){sb(f?G:B);k.save();k.translate(p.x,p.y);k.scale(p.s,-p.s);fn(p.s);k.restore()}sb(0);after&&after(m,k);k.restore()}
const hud=(s,rec=1)=>{const F='monospace';c.save();c.strokeStyle='#8891c7';c.lineWidth=2;c.beginPath();for(const x of[18,622])for(const y of[18,342]){c.moveTo(x,y+(y<99?18:-18));c.lineTo(x,y);c.lineTo(x+(x<99?18:-18),y)}c.moveTo(311,180);c.lineTo(329,180);c.moveTo(320,171);c.lineTo(320,189);c.stroke();if(rec){dot(42,38,6,'rgba(255,129,108,'+(.45+.55*sin(a*3))+')');text('REC',74,39,15,white,700,F)}if(s){c.font='700 15px '+F;const w=c.measureText(s).width+20;box(606-w,22,w,28,7,ink+'cc');text(s,596-w/2,37,15,mint,700,F)}c.restore()}`

const featured = [1001, 1004, 1010, 1013, 1015, 1017, 1023, 1024]

interface DemoOptions {
  original?: boolean
  motionPromptId?: string
  upstreamId?: string
  camera?: boolean
  setup?: string
}

function demo(number: number, technique: number, title: string, whySaved: string,
  use: string, durationMs: number, accent: string, paint: string, options: DemoOptions | boolean = false) {
  const opts: DemoOptions = typeof options === 'boolean' ? { original: options } : options
  const code = `A-${number}`
  const item = techniqueFor(`T-${technique}`)
  const source = item.upstreamAttribution
  const mit = !opts.original && typeof source === 'object'
  const upstreamId = opts.upstreamId ?? (typeof source === 'object' ? source.id : undefined)
  const header = mit && upstreamId
    ? `Motion Prompt ${upstreamId} · MIT License — ${source.copyright}`
    : 'Glim Public Seed · Apache-2.0'
  const rank = featured.indexOf(number)
  const extra: Record<string, string | boolean> = { loop: true, replay: 'click' }
  if (opts.motionPromptId) extra.motionPromptId = opts.motionPromptId
  const extraSetup = [opts.camera ? camStageSetup : '', opts.setup ?? ''].filter(Boolean).join('\n')
  return {
    id: seedId(code), code, techniqueCode: item.code, title, whySaved,
    mediaType: 'UI_MOTION' as const, motionKind: 'CODE' as const,
    motionParams: { durationMs, extra },
    motionCode: canvas(header, title, durationMs, paint, extraSetup),
    licenseType: mit ? 'COMMERCIAL' as const : 'INTERNAL_ORIGINAL' as const,
    licenseInfo: mit ? `${header}. React/Canvas adaptation by Glim contributors. See NOTICE.` : header,
    sourceUrl: mit ? MOTION_PROMPT.url : null,
    useTags: [use, item.domainSlug], styleTags: ['geometric', ...item.rhythmTags],
    dominantColors: ['#111526', '#272947', accent], isFeatured: rank !== -1, featuredRank: rank < 0 ? null : rank + 1,
  }
}

export const PUBLIC_MOTION_DEMOS = [
  demo(1001, 42, '越线回弹 · Spring dial', '观察指针冲过刻度后每次回摆的距离。', 'feedback', 3000, '#69efd0', `
const tg=pointer&&!still?clamp((mx-140)/360):.75
const q=still||pointer?tg:1-Math.exp(-8*t)*cos(19*t)
for(let i=0;i<=40;i++){
  const b=pi*(1+i/40)
  c.save(); c.translate(320,226); c.rotate(b)
  box(137,-2,i%5?9:20,4,2,i<=q*40?mint:'#555678'); c.restore()
}
const b=pi*(1+q)
c.save(); c.translate(320,226); c.rotate(b); box(-16,-4,138,8,4,coral); c.restore()
dot(320,226,18,white); dot(320,226,8,ink)
text('SPRING   /   '+String(Math.round(q*100)).padStart(3,'0'),320,288,16,mint,600,'monospace')`, { motionPromptId: '010' }),

  demo(1002, 43, '双轨滑块 · Ease in-out', '上下两条轨道同时出发，对比匀速与缓入缓出。', 'navigation', 3200, '#8983ff', `
const u=pointer&&!still?clamp((mx-105)/430):1-Math.abs(2*t-1)
;[u,ease(u)].forEach((v,i)=>{
  const y=125+116*i
  text(i?'EASE IN OUT':'LINEAR',320,y-39,15,white,600,'monospace')
  box(105,y-3,430,6,3,'#484a74')
  dot(105+430*v,y,20,i?mint:iris)
})`, { motionPromptId: '009' }),

  demo(1003, 44, '七拍上扬 · Cascade', '复制同一上浮曲线，只错开每根柱子的起点。', 'data', 2400, '#ffc769', `
;[66,110,88,160,125,205,172].forEach((h,i)=>{
  const u=ease((t-i*.025)*3)*(1-ease((t-.82)*6))
  const x=106+63*i, lift=pointer&&!still?Math.max(0,1-Math.abs(mx-(x+21))/90)*18:0
  box(x,278-h*u-lift,43,h*u+3,16,[iris,mint,coral,gold][i%4])
  if(lift>4) dot(x+21.5,278-h*u-lift-14,5,white)
})
box(95,300,450,2,1,'#494961')`, { motionPromptId: '002' }),

  demo(1004, 45, '暮色山谷 · Parallax', '指针横移时，近岭比远山走得更远。', 'scroll', 6500, '#ff816c', `
const dx=(mx-320)/220
dot(365-12*dx,130,72,coral)
for(let j=0;j<4;j++){
  c.beginPath(); c.moveTo(0,360)
  for(let x=0;x<=640;x+=2){
    const u=x+(j+1)**2*8*dx
    c.lineTo(x,166+j*44+28*sin(.013*u+j*3)+12*cos(.029*u+j))
  }
  c.lineTo(640,360); c.fillStyle=['#8a7aec','#534d9a','#353668','#181d35'][j]; c.fill()
}
for(let i=1;i<23;i++) dot((i*137)%640,24+(i*49)%82,1+i%2,white)`, { motionPromptId: '016', upstreamId: 'motion#16' }),

  demo(1005, 46, '确认印章 · Pop-in', '整体等比弹出，短暂停留让确认符号可读。', 'feedback', 2100, '#ff816c', `
const k=(1-Math.exp(-13*t)*cos(20*t))*(1-ease((t-.82)*6))
const col=tap?iris:coral
c.translate(320,180); c.scale(k,k)
for(let i=0;i<12;i++) { c.rotate(pi/6); dot(72,0,30,col) }
dot(0,0,80,col); text(tap?'★':'✓',0,-2,92,ink)`, { motionPromptId: '001' }),

  demo(1006, 47, '生长曲线 · Line draw', '线头与终点标记保持同速，便于跟读走势。', 'data', 3200, '#69efd0', `
for(let i=0;i<5;i++) box(96,90+i*46,448,1,0,'#454766')
const q=pointer&&!still?clamp((mx-96)/448):p
const y=x=>260-154*x+23*sin(14*x)
c.strokeStyle=mint; c.lineWidth=7; c.lineCap='round'; c.beginPath()
for(let i=0;i<=q*448;i++) c.lineTo(96+i,y(i/448))
c.stroke(); dot(96+448*q,y(q),12,white)`, { motionPromptId: '004' }),

  demo(1007, 48, '越过基线 · Mask reveal', '留意字形先被水平边界截住，再完整露出。', 'headline', 2600, '#ff816c', `
box(108,239,424,3,1,coral)
c.beginPath(); c.rect(108,96,424,142); c.clip()
text(tap?'GLIM':'RISE',320,310-138*p+148*ease((t-.8)*5),122,white,900)`, { motionPromptId: '005' }),

  demo(1008, 49, '软糖落地 · Squash & stretch', '观察着地时横向变宽，腾空时纵向拉长。', 'feedback', 1600, '#ffc769', `
const height=156*sin(pi*t)**2
const sy=1-.38*Math.exp(-height/12)+.22*Math.abs(sin(a))
const cx=pointer&&!still?320+(mx-320)*.5:320
box(130,286,380,3,1,iris)
box(cx-68+height*.23,279,136-height*.46,11,6,ink)
c.translate(cx,285-height); c.scale(1/sy,sy)
dot(0,-48,48,gold); dot(-14,-52,6,ink); dot(14,-52,6,ink)`, { motionPromptId: '011' }),

  demo(1009, 50, '方圆之间 · Morph', '沿同一组采样方向改变轮廓，中心和尺寸保持稳定。', 'icon', 3400, '#8983ff', `
const u=pointer&&!still?clamp((mx-120)/400):wave
for(let j=0;j<5;j++){
  const n=2+7*u, r=112-j*20
  c.beginPath()
  for(let i=0;i<240;i++){
    const b=i*pi/120, k=r/(Math.abs(cos(b))**n+Math.abs(sin(b))**n)**(1/n)
    c.lineTo(320+k*cos(b),180+k*sin(b))
  }
  c.closePath(); c.lineWidth=6; c.strokeStyle=j%2?mint:iris; c.stroke()
}`, { motionPromptId: '012' }),

  demo(1010, 51, '水滴相融 · Liquid bridge', '两滴水靠近时先长出细颈，再合成一团。', 'transition', 3900, '#69efd0', `
// Solve the two inverse-square fields at their common isocontour.
const d=pointer&&!still?clamp(Math.abs(mx-320)/180)*132:132*wave, r=61
c.beginPath()
for(const sign of [1,-1]) for(let i=-220;i<=220;i++){
  const x=i*sign, y2=r*r+Math.sqrt(r**4+4*x*x*d*d)-x*x-d*d
  c.lineTo(320+x,180+sign*Math.sqrt(Math.max(0,y2)))
}
const g=c.createLinearGradient(180,90,430,270)
g.addColorStop(0,white); g.addColorStop(.45,mint); g.addColorStop(1,iris)
c.fillStyle=g; c.fill()`, { motionPromptId: '013' }),

  demo(1011, 52, '斜光通行证 · Light sweep', '扫光在卡面边缘消失，避免高光溢出。', 'card', 2800, '#8983ff', `
box(137,74,366,212,24,'#665bda'); c.clip()
dot(193,136,27,gold); text('STUDIO',264,226,44,white)
text('04',450,130,23,white,500,'monospace')
const x=still?250:pointer?mx-80:-60+760*p, g=c.createLinearGradient(x,0,x+160,60)
g.addColorStop(0,'#ffffff00'); g.addColorStop(.55,'#ffffff97'); g.addColorStop(1,'#ffffff00')
c.fillStyle=g; c.fillRect(0,0,640,360)`, { motionPromptId: '022' }),

  demo(1012, 53, '靠近一点 · Magnetic button', '在按钮附近移动指针，观察吸附半径和回位距离。', 'button', 4300, '#69efd0', `
const dx=mx-320, dy=my-180, k=.36*(1-ease((Math.hypot(dx,dy)-96)/124))
const x=320+k*dx,y=180+k*dy
box(x-105,y-42,210,84,42,mint)
text('Explore  ↗',x,y,28,ink)
dot(mx,my,10,white); dot(mx,my,6,iris)`),

  demo(1013, 54, '偏转唱片 · Hover tilt', '沿卡面移动指针，看近边放大、远边收窄。', 'card', 5200, '#ff816c', `
const u=(mx-320)/620,v=(my-180)/400
function point(x,y){
  const depth=x*sin(u)*cos(v)+y*sin(v)
  const k=460/(460-depth)
  c.lineTo(320+x*cos(u)*k,180+(y*cos(v)-x*sin(u)*sin(v))*k)
}
c.beginPath()
point(-154,-108); point(154,-108); point(154,108); point(-154,108)
c.fillStyle=coral; c.fill()
for(const r of [89,78,76,66,64,54,52,28,6]){
  c.beginPath()
  for(let i=0;i<120;i++) point(r*cos(pi*i/60),r*sin(pi*i/60))
  c.fillStyle=r===28?gold:[78,66,54].includes(r)?'#434367':ink
  c.fill()
}
dot(mx,my,6,white)`),

  demo(1014, 55, '封面展开 · Shared cover', '点击切换方向，跟住从列表进入详情的同一张封面。', 'navigation', 4800, '#ffc769', `
const u=tap?1-wave:wave
c.globalAlpha=1-u
for(let i=0;i<3;i++){
  box(115,54+90*i,84,72,12,'#414566')
  box(222,69+90*i,275-39*i,12,6,white)
  box(222,97+90*i,144,7,4,iris)
}
c.globalAlpha=1
c.translate(157+163*u,90+90*u); c.scale(1+2.5*u,1+2.5*u)
box(-42,-36,84,72,9,iris); c.clip()
dot(13,-9,16,gold); dot(-16,45,47,ink); dot(34,49,42,mint)`),

  demo(1015, 56, '波峰工具栏 · Dock', '指针扫过时，相邻图标也会按距离轻微放大。', 'navigation', 5100, '#ffc769', `
let x=320
const widths=[-2,-1,0,1,2].map(i=>60+50*Math.exp(-(((mx-320-i*86)/88)**2)))
x-=widths.reduce((s,w)=>s+w,0)/2+24
box(59,239,522,5,2,'#474866')
widths.forEach((w,i)=>{
  box(x,222-w,w,w,w*.26,[iris,gold,mint,coral,white][i])
  text(['✳','◒','✦','↗','◉'][i],x+w/2,222-w/2,w*.54,ink)
  x+=w+12
})
dot(mx,268,6,white)`),

  demo(1016, 57, '等候来信 · Skeleton', '头像、标题与正文共用同一条低反差微光。', 'loading', 2200, '#8983ff', `
box(107,67,426,226,26,'#171c32')
const x=800*t-120,g=c.createLinearGradient(x,0,x+160,28)
g.addColorStop(0,'#353958'); g.addColorStop(.5,'#686b97'); g.addColorStop(1,'#353958')
dot(179,141,34,g); box(237,116,224,18,9,g); box(237,148,146,13,6,g)
box(145,210,347,12,6,g); box(145,238,263,12,6,g)`),

  demo(1017, 66, '整版大字 · LOUD', '只靠一个强词和收紧的边距形成封面。', 'headline', 3500, '#ff816c', `
c.translate(320,180); c.scale(1+.045*wave,1.38+.085*wave)
c.font='900 187px system-ui'; c.textAlign='center'; c.textBaseline='middle'
c.fillStyle=coral; c.fillText('LOUD',0,-6,572)
box(-273,95,546,4,2,gold)`, true),

  demo(1018, 67, '逐字便笺 · Typewriter', '看句子如何逐字出现，末尾保留一次阅读停顿。', 'message', 3600, '#69efd0', `
const str=tap?'Ship with craft.':'Make it move.'
const s=str.slice(0,Math.floor(str.length*p))
box(54,111,532,138,24,ink)
c.font='600 42px monospace'; c.fillStyle=mint; c.fillText(s,102,195)
if(still || p<1 || sin(a*5)>0) box(106+c.measureText(s).width,152,4,50,2,white)`, { motionPromptId: '006' }),

  demo(1019, 68, '里程表 · Count-up', '数值与进度条共用一条缓出曲线，末帧准确落点。', 'data', 3200, '#ffc769', `
const q=pointer&&!still?clamp((mx-126)/388):1-(1-clamp(t*1.55))**3
text(Math.round(2480*q).toLocaleString('en-US'),320,164,114,white,800,'monospace')
box(126,248,388,11,6,'#414565'); box(126,248,388*q,11,6,gold)`, { motionPromptId: '007' }),

  demo(1020, 69, '重音排版 · ONE TWO GO', '每个重音换一次姿态，末拍放大主词。', 'headline', 2100, '#ff816c', `
const i=Math.floor(t*3), k=ease((t*3-i)*4)
c.translate(320,180); c.rotate([-.12,.09,0][i])
c.scale(.76+.24*k,.76+.24*k)
text(['ONE','TWO','GO!'][i],0,-4,i===2?204:154,[iris,mint,coral][i],900)`, { motionPromptId: '008' }),

  demo(1021, 70, '逐位解码 · Scramble', '每个格子在自己的时间点锁定，已经读到的字符不再跳动。', 'headline', 2800, '#69efd0', `
const s='SIGNAL',noise='*?/X#&0+!'
for(let i=0;i<s.length;i++){
  const done=t>.12+.096*i
  box(91+i*78,126,68,108,12,done?mint:'#373957')
  text(done?s[i]:noise[(i*7+Math.floor(t*48))%noise.length],125+i*78,180,64,done?ink:white,700,'monospace')
}`),

  demo(1022, 71, '字重呼吸 · Pulse', '观察笔画粗细的连续变化，文字中心保持不动。', 'headline', 4200, '#8983ff', `
const weight=Math.round(200+600*wave)
text('Pulse',320,158,130,white,weight)
c.strokeStyle=white; c.lineWidth=.25+wave*4; c.strokeText('Pulse',320,158)
text('wght  '+weight,320,266,21,iris,600,'monospace')`),

  demo(1023, 72, '字里的潮汐 · Text mask', '海浪只在字形内部运动，字的轮廓始终不动。', 'headline', 4800, '#69efd0', `
c.clearRect(0,0,640,360)
text('TIDE',320,180,203,white,950)
c.globalCompositeOperation='source-in'
const g=c.createLinearGradient(0,82,0,260)
g.addColorStop(0,white); g.addColorStop(1,iris)
c.fillStyle=g; c.fillRect(0,0,640,360)
c.globalCompositeOperation='source-atop'
for(let j=0;j<3;j++){
  c.beginPath(); c.moveTo(0,360)
  for(let x=0;x<=640;x+=2) c.lineTo(x,151+32*j+20*sin(x*.023+a+2*j))
  c.lineTo(640,360); c.fillStyle=[iris,mint,'#338aaa'][j]; c.fill()
}`),

  demo(1024, 42, '引力星环 · Orbit field', '移动指针牵动星环，点击反转旋向，留意外圈的回弹。', 'interaction', 6200, '#69efd0', `
const turn=tap?-a:a
const bounce=still?0:Math.exp(-7*t)*sin(22*t)
for(let i=5;i>=0;i--){
  const r=42+19*i+i*6*bounce
  c.save()
  c.translate(320+(mx-320)*i*.066,180+(my-180)*i*.055)
  c.rotate(-.6+i*.24+turn)
  c.scale(1,.52)
  c.beginPath(); c.arc(0,0,r,0,2*pi); c.strokeStyle='#676c9c'; c.lineWidth=2; c.stroke()
  c.translate(r*cos(turn+i),r*sin(turn+i)); c.scale(1,1/.52)
  dot(0,0,8+i,[coral,iris,mint,gold,mint,white][i]); c.restore()
}
dot(320,180,18,gold)`, true),

  // Remaining Motion Prompt #01-#24 (motion pack)
  demo(1046, 73, '心形爆发 · Burst', '图标回弹点亮的瞬间，环形波与放射短线向四周散开。', 'feedback', 2400, '#ff816c', `
const u=still?.34:t, fire=.22, dt=u-fire
const cx=pointer&&!still?320+(mx-320)*.18:320, cy=pointer&&!still?180+(my-180)*.18:180
const sc=dt<0?1-.28*ease(u/fire):1-.3*Math.exp(-8*dt)*cos(18*dt)
if(dt>0&&dt<.55){
  const q=1-(1-clamp(dt/.55))**3, fade=1-prog(dt,.25,.55)
  c.strokeStyle=gold; c.lineWidth=Math.max(.5,14*(1-q)); c.beginPath(); c.arc(cx,cy,44+68*q,0,2*pi); c.stroke()
  c.lineCap='round'
  for(let i=0;i<10;i++){
    const ang=i/10*2*pi-pi/2, r1=64+78*q, len=36*(1-prog(dt,.15,.52))
    if(len>1){c.strokeStyle=i%2?mint:gold;c.lineWidth=8;c.beginPath();c.moveTo(cx+cos(ang)*(r1-len),cy+sin(ang)*(r1-len)*.86);c.lineTo(cx+cos(ang)*r1,cy+sin(ang)*r1*.86);c.stroke()}
    c.globalAlpha=fade; dot(cx+cos(ang+pi/10)*(62+104*q)*1.3,cy+sin(ang+pi/10)*(62+104*q)*.82,7*(1-q*.4),i%2?coral:iris); c.globalAlpha=1
  }
}
c.save(); c.translate(cx,cy); c.scale(sc,sc)
c.beginPath(); c.moveTo(0,46); c.bezierCurveTo(-82,-6,-42,-58,0,-20); c.bezierCurveTo(42,-58,82,-6,0,46); c.closePath()
c.lineWidth=7; c.strokeStyle=tap?mint:coral; c.stroke()
if(dt>=0){c.globalAlpha=1-prog(dt,.55,.76);c.fillStyle=tap?mint:coral;c.fill();c.globalAlpha=1}
c.restore()`, { motionPromptId: '003' }),

  demo(1047, 74, '残影轨迹 · Motion trail', '圆球沿八字轨道高速穿行，身后保留渐隐缩小残影。', 'speed', 4200, '#ffc769', `
const dir=tap?-1:1
const pt=s=>pointer&&!still?[lerp(320,mx,clamp(1-s*.8)),lerp(180,my,clamp(1-s*.8))]:[320+196*sin(dir*(a-s)),180+74*sin(2*dir*(a-s))]
for(let i=14;i>=1;i--){
  const [x,y]=pt(i*.11), f=i/14
  c.globalAlpha=.85*(1-f)+.05
  dot(x,y,lerp(24,6,f),f<.5?coral:f<.8?gold:iris)
}
c.globalAlpha=1; const [x,y]=pt(0)
dot(x,y,27,coral); dot(x,y,11,white)`, { motionPromptId: '014' }),

  demo(1048, 75, '礼花粒子 · Particles', '四色几何粒子从底部喷出，受重力散落后淡出。', 'celebration', 4600, '#69efd0', `
const ex=pointer&&!still?mx:320, cols=[iris,coral,gold,mint], g=460
for(let i=0;i<42;i++){
  const seed=(i*97+13)%100/100, ph=(t+seed)%1, lt=ph*1.45
  if(lt>1.35) continue
  const vx=((i*53%100)/100-.5)*360, vy=-(280+(i*37%100)*1.6)
  const x=ex+vx*lt, y=320+vy*lt+.5*g*lt*lt, alpha=clamp(lt/.08)*(1-prog(lt,.95,1.35))
  c.save(); c.globalAlpha=alpha; c.translate(x,y); c.rotate(lt*((i%2?1:-1)*(4+i%5)))
  c.fillStyle=cols[i%4]
  if(i%3===0) dot(0,0,7,cols[i%4])
  else if(i%3===1) c.fillRect(-7,-7,14,14)
  else {c.beginPath();c.moveTo(0,-9);c.lineTo(8,7);c.lineTo(-8,7);c.closePath();c.fill()}
  c.restore()
}
box(ex-66,326,132,18,9,'#353966'); box(ex-28,314,56,22,10,white)`, { motionPromptId: '015' }),

  demo(1049, 76, '昼夜圆窗 · Mask transition', '圆形或星形窗口自焦点放大，在边界内揭示下一幕。', 'transition', 4700, '#ffc769', `
const b=t>=.5, lt=(t*2)%1, p0=ease(prog(lt,.16,.76))
const day=()=>{box(0,0,640,360,0,'#fff1d6');dot(160,180,68,'#ffd099');dot(160,180,46,coral);text('DAY',390,184,116,ink,900)}
const night=()=>{box(0,0,640,360,0,'#172356');for(let i=0;i<16;i++)dot((i*131+40)%600,(i*73+30)%310,2+i%2,white);dot(480,176,48,gold);dot(502,162,40,'#172356');text('NIGHT',230,184,104,white,900)}
b?night():day()
if(p0>0){
  const cx=pointer&&!still?mx:b?480:160, cy=pointer&&!still?my:180
  c.save(); c.beginPath(); c.arc(cx,cy,760*p0,0,2*pi); c.clip()
  b?day():night(); c.restore()
  if(p0<1){c.strokeStyle=white;c.lineWidth=8;c.beginPath();c.arc(cx,cy,760*p0,0,2*pi);c.stroke()}
}`, { motionPromptId: '017' }),

  demo(1050, 77, '斜带切幕 · Shape transition', '四条斜向色带错峰扫过画幅，揭开下一屏视图。', 'transition', 4600, '#8983ff', `
const b=t>=.5, lt=(t*2)%1, p1=prog(lt,.1,.48), p2=prog(lt,.42,.82), cols=[iris,coral,gold,mint]
const sc=s=>{box(0,0,640,360,0,s?'#182557':ink);dot(320,180,96,s?mint:iris);text(s?'02':'01',320,184,84,ink,900)}
sc(p1>=1?!b:b)
for(let i=0;i<4;i++){
  const d=i*.14, e1=ease(clamp((p1-d)/.58)), e2=ease(clamp((p2-d)/.58))
  if(e1<=0||e2>=1) continue
  const sk=88, y=i*90, xa=-sk-10+e2*740, xb=-sk-10+e1*740
  c.save(); if(b){c.translate(640,0);c.scale(-1,1)}
  c.fillStyle=cols[i]; c.beginPath(); c.moveTo(xa+sk,y); c.lineTo(xb+sk,y); c.lineTo(xb,y+91); c.lineTo(xa,y+91); c.closePath(); c.fill(); c.restore()
}`, { motionPromptId: '018' }),

  demo(1051, 78, '流墨转场 · Liquid transition', '带垂滴波浪的色幕从顶部流下铺满画面并完成换场。', 'transition', 4700, '#69efd0', `
const b=t>=.5, lt=(t*2)%1, p1=ease(prog(lt,.1,.52)), p2=ease(prog(lt,.28,.76)), ph=pointer&&!still?(mx-320)*.015:0
const sc=s=>{box(0,0,640,360,0,s?'#1a2b5e':'#131936');box(150,96,340,168,28,s?coral:mint);text(s?'WAVE':'FLOW',320,182,78,ink,900)}
const pour=(p,col,off)=>{
  const base=lerp(-95,430,p), amp=sin(pi*clamp(p*1.1))
  c.beginPath(); c.moveTo(-10,-10)
  for(let x=0;x<=640;x+=16) c.lineTo(x,base+amp*(18*sin(x*.022+a+off+ph)+10*cos(x*.045-a)))
  for(let i=0;i<6;i++){const dx=55+i*106,dl=(26+38*((i*7)%3)/2)*amp,y0=base+10;c.moveTo(dx+18,y0);c.arc(dx,y0+dl,18,0,2*pi)}
  c.lineTo(650,-10); c.closePath()
  if(typeof col==='string'){c.fillStyle=col;c.fill()} else {c.save();c.clip();col();c.restore()}
}
sc(b); if(p1>0&&p2<1) pour(p1,tap?coral:iris,0); if(p2>=1) sc(!b); else if(p2>0) pour(p2,()=>sc(!b),2)`, { motionPromptId: '019' }),

  demo(1052, 79, '穿过字母 O · Zoom through', '加速放大穿过粗体字母 O 的孔洞，无缝进入下一幕。', 'transition', 4600, '#ffc769', `
const b=t>=.5, lt=(t*2)%1, p0=prog(lt,.12,.76)**2.2, ox=b?344:262, oy=180, r=31, Smax=18
const ox0=pointer&&!still?(mx-320)*.03:0
const scA=()=>{box(0,0,640,360,0,gold);text('Z',150,184,128,ink,900);c.strokeStyle=ink;c.lineWidth=22;c.beginPath();c.arc(262,180,42,0,2*pi);c.stroke();c.beginPath();c.arc(384,180,42,0,2*pi);c.stroke();text('M',504,184,128,ink,900)}
const scB=()=>{box(0,0,640,360,0,iris);text('G',216,184,128,white,900);c.strokeStyle=white;c.lineWidth=22;c.beginPath();c.arc(344,180,42,0,2*pi);c.stroke();text('!',444,184,128,gold,900)}
const A=b?scB:scA, B=b?scA:scB
if(p0>=.99){B();return}
const s=Smax**p0
c.save(); c.translate(ox+ox0,oy); c.scale(s,s); c.translate(-ox,-oy); A()
c.beginPath(); c.arc(ox,oy,r,0,2*pi); c.clip()
c.translate(ox,oy); c.scale(1/Smax,1/Smax); c.translate(-ox,-oy); B(); c.restore()`, { motionPromptId: '020' }),

  demo(1053, 80, '卡片翻面 · Flip', '卡片轻抬并沿竖轴回弹翻转 180°，清晰切换正反两面。', 'card', 4600, '#8983ff', `
const b=t>=.5, lt=(t*2)%1, pr=prog(lt,.12,.68), bu=pr-1, th=pi*(1+2.45*bu*bu*bu+1.45*bu*bu), cs=cos(th), sn=sin(th)
const tilt=pointer&&!still?(mx-320)*.0006:0, front=cs>=0, showA=b?!front:front
const lift=sin(pi*pr), sc=1+.08*lift, sx=Math.max(.02,Math.abs(cs))*sc
dot(320,296,Math.max(24,140*Math.abs(cs)),'#090c18')
c.save(); c.translate(320,174-10*lift); c.transform(sx,tilt*sn,.08*sn*(front?1:-1),sc,0,0)
box(-150,-92,300,184,24,showA?iris:gold)
c.strokeStyle=showA?'#ffffff44':'#11152630'; c.lineWidth=4; c.beginPath(); c.roundRect(-138,-80,276,160,16); c.stroke()
text(showA?'Q':'A',-74,4,108,showA?white:ink,900)
box(4,-34,110,16,8,showA?white:ink); box(4,-4,84,12,6,showA?'#ffffff88':'#11152677'); box(4,20,96,12,6,showA?'#ffffff66':'#11152655')
c.restore()`, { motionPromptId: '021' }),

  demo(1054, 81, '分色故障 · Glitch', '短促时间窗内错位绘制红青分色与横向切片，不闪屏。', 'headline', 4200, '#ff816c', `
const u=still?.26:t, on=(u>.18&&u<.38)||(u>.66&&u<.86), k=Math.floor(u*28)
const dist=pointer&&!still?1.4-clamp(Math.hypot(mx-320,my-180)/260)*.8:1
const drawWord=(ox,oy,col)=>text('GLITCH',320+ox,182+oy,112,col,900)
if(!on){drawWord(0,0,white);return}
const off=(7+k%5*2)*dist
drawWord(-off,2,coral); drawWord(off,-2,'#22d3ee'); drawWord(0,0,white)
for(let i=0;i<3;i++){
  const sy=112+((k*37+i*41)%108), sh=14+((k+i)%3)*6, dx=((i%2?1:-1)*(16+((k*19+i*11)%24)))*dist
  c.save(); c.beginPath(); c.rect(0,sy,640,sh); c.clip()
  c.fillStyle=ink; c.fillRect(0,sy,640,sh)
  drawWord(dx-off,2,coral); drawWord(dx+off,-2,'#22d3ee'); drawWord(dx,0,white); c.restore()
}
box(90+((k*73)%320),128+((k*29)%90),64,6,3,mint); box(160+((k*53)%260),140+((k*41)%80),48,5,2,coral)`, { motionPromptId: '023' }),

  demo(1055, 82, '落地震屏 · Impact shake', '重磅铭牌高速砸落基准线，触发整屏衰减震动与尘雾。', 'emphasis', 2600, '#ffc769', `
const u=still?.34:t, hit=.26, tau=u-hit, cx=pointer&&!still?320+(mx-320)*.35:320
const y=u<.1? -120:u<hit?lerp(-120,210,((u-.1)/(hit-.1))**3):u<.8?210:lerp(210,-120,((u-.8)/.2)**2)
const dx=tau>0&&tau<.5?14*Math.exp(-8*tau)*sin(38*tau):0, dy=tau>0&&tau<.5?10*Math.exp(-8*tau)*cos(44*tau):0
c.save(); c.translate(dx,dy)
for(const [px,pw,ph,dl] of [[68,74,88,.04],[152,54,56,.02],[434,54,68,.02],[502,70,102,.04]]){
  const ht=tau-dl, hop=ht>0&&ht<.28?-22*sin(pi*ht/.28)*(1-ht):0
  box(px,300-ph+hop,pw,ph,10,'#262c56'); box(px+12,300-ph+14+hop,pw-24,8,4,iris)
}
box(32,300,576,5,2,'#50588f')
if(tau>0&&tau<.34){
  const q=1-(1-clamp(tau/.34))**3; c.strokeStyle=white; c.lineCap='round'; c.lineWidth=6*(1-q)
  for(let i=0;i<6;i++){const s=i%2?1:-1,ang=-.15-Math.floor(i/2)*.35,r0=140+50*q;c.beginPath();c.moveTo(cx+s*cos(ang)*r0,296+sin(ang)*r0);c.lineTo(cx+s*cos(ang)*(r0+28),296+sin(ang)*(r0+28));c.stroke()}
}
const sq=tau>0&&tau<.18?1-.22*sin(pi*tau/.18):u<hit&&u>.1?1.14:1
c.translate(cx,y+90); c.scale(2-sq,sq); box(-125,-90,250,90,18,tap?coral:gold); text(tap?'BOOM':'SLAM!',0,-44,64,tap?white:ink,900)
c.restore()`, { motionPromptId: '024' }),

  // Camera pack (#025-#048)
  demo(1056, 4, '城市横摇 · Pan', '固定机位水平转动镜头，远近景物以相同角速度划过。', 'camera_movement', 4700, '#8983ff', `
const u=pointer&&!still?clamp((mx-60)/520):ease(prog(t,.1,.72))*(1-ease(prog(t,.88,1)))
const yaw=lerp(-.34,.34,u)
world(cam({yaw}),{person:{x:0,z:8}})
hud('PAN '+(yaw>=0?'+':'')+Math.round(yaw*57.3)+'°')`, { motionPromptId: '025', camera: true }),

  demo(1057, 5, '仰望高塔 · Tilt', '固定机位高度，垂直仰摇从人物脚下扫至塔尖。', 'camera_movement', 4700, '#69efd0', `
const u=pointer&&!still?1-clamp((my-30)/300):ease(prog(t,.1,.72))*(1-ease(prog(t,.88,1)))
const pitch=lerp(-.08,.4,u)*(tap?-1:1)
world(cam({pitch,y:1.4}),{person:{z:7},blds:false,sun:[8,14,42],sunScale:.5,extra:[[0,0,26,()=>{c.fillStyle='#242a52';c.fillRect(-2.4,0,4.8,9.5);c.fillStyle=iris;c.fillRect(-.1,9.5,.2,2.4);c.fillStyle=mint;c.beginPath();c.arc(0,12,.35,0,2*pi);c.fill()}]]})
hud('TILT '+(pitch>=0?'+':'')+Math.round(pitch*57.3)+'°')`, { motionPromptId: '026', camera: true }),

  demo(1058, 1, '前推近景 · Dolly in', '机位物理向前推进，近处桩柱向外快速掠过而远山稳定。', 'camera_movement', 4700, '#ff816c', `
const u=pointer&&!still?1-clamp((my-30)/300):ease(prog(t,.1,.72))*(1-ease(prog(t,.88,1)))
const z=lerp(0,4.8,u)
world(cam({z}),{person:{z:8},fg:[[-1.5,4.2],[1.5,5.2]]})
hud('DOLLY '+lerp(8,3.2,u).toFixed(1)+'m')`, { motionPromptId: '027', camera: true }),

  demo(1059, 2, '定机变焦 · Zoom in', '机位固定不动，焦距连续拉长使前景与背景同比例放大。', 'camera_movement', 4700, '#ffc769', `
const u=pointer&&!still?1-clamp((my-30)/300):ease(prog(t,.1,.72))*(1-ease(prog(t,.88,1)))
const f=F0*3.2**u
world(cam({f}),{person:{z:8},fg:[[-1.5,4.2],[1.5,5.2]]})
hud('ZOOM '+Math.round(f/F0*24)+'mm')`, { motionPromptId: '028', camera: true }),

  demo(1060, 6, '并肩跟拍 · Tracking shot', '机位随行走主体平行横移，近景桩柱产生明显视差掠过。', 'camera_movement', 4700, '#69efd0', `
const dir=tap?-1:1, x=pointer&&!still?(mx-320)*.018:dir*(t-.5)*7.5, posts=[]
for(let i=-12;i<=12;i++) posts.push([i*1.6,4.2])
world(cam({x,y:1.3}),{person:{x,z:7.5,walk:t*24},fg:posts})
hud('TRACK → 1.7m/s')`, { motionPromptId: '029', camera: true }),

  demo(1061, 3, '弧线环绕 · Orbit shot', '围绕居中主体画弧线公转，背景街景随视角快速旋转。', 'camera_movement', 4700, '#8983ff', `
const u=pointer&&!still?clamp((mx-60)/520):ease(prog(t,.08,.78))*(1-ease(prog(t,.88,1)))
const ang=lerp(-.92,.92,u)*(tap?-1:1), R=6.2
const m=cam({x:sin(ang)*R,z:9-cos(ang)*R,yaw:-ang,y:1.7,pitch:-.07})
world(m,{person:{z:9,face:ang},after:mm=>{
  c.strokeStyle=mint;c.lineWidth=2;c.setLineDash([5,5]);c.beginPath()
  for(let i=0;i<=40;i++){const b=i/40*2*pi,q=proj(mm,sin(b)*1.3,0,9+cos(b)*1.3);i?c.lineTo(q.x,q.y):c.moveTo(q.x,q.y)}
  c.stroke();c.setLineDash([])
}})
hud('ORBIT '+(ang>=0?'+':'')+Math.round(ang*57.3)+'°')`, { motionPromptId: '030', camera: true }),

  demo(1062, 7, '航拍升镜 · Crane up', '机位垂直抬升并轻微下俯，视野从人物展开至整片街区。', 'camera_movement', 4700, '#69efd0', `
const u=pointer&&!still?1-clamp((my-30)/300):ease(prog(t,.1,.72))*(1-ease(prog(t,.88,1)))
const y=lerp(1.4,8.6,u), z=lerp(0,1.5,u)
world(cam({y,z,pitch:-.85*Math.atan2(y-1,8-z)}),{person:{z:8}})
hud('CRANE ↑ '+y.toFixed(1)+'m')`, { motionPromptId: '031', camera: true }),

  demo(1063, 8, '推拉变焦 · Dolly zoom', '向前推近同时反向拉广焦距，人物高度锁定而空间拉伸。', 'camera_movement', 4700, '#ff816c', `
const u=pointer&&!still?clamp((mx-60)/520):ease(prog(t,.1,.74))*(1-ease(prog(t,.88,1)))
const d=lerp(8,3.2,tap?1-u:u), f=F0*d/8
world(cam({z:8-d,f,y:1.3}),{person:{z:8},after:mm=>{
  const top=proj(mm,0,1.85,8).y, bot=proj(mm,0,0,8).y
  c.strokeStyle=mint;c.lineWidth=1.8;c.setLineDash([6,5]);c.beginPath()
  c.moveTo(-76,top);c.lineTo(76,top);c.moveTo(-76,bot);c.lineTo(76,bot);c.stroke();c.setLineDash([])
}})
hud('ZOLLY '+Math.round(f/F0*24)+'mm')`, { motionPromptId: '032', camera: true }),

  demo(1064, 9, '前后移焦 · Rack focus', '景深焦点从近景花朵平滑移向远方人物，对焦框同步跟随。', 'camera_movement', 4700, '#ffc769', `
const m=cam({y:1.1}),u=pointer&&!still?clamp((mx-80)/480):ease(prog(t,.16,.58))*(1-ease(prog(t,.86,1))),f1=proj(m,-.75,.85,2.2),f2=proj(m,.9,1,9),fx=lerp(f1.x,f2.x,u),fy=lerp(f1.y,f2.y,u),fr=lerp(42,26,u)
world(m,{person:{x:.9,z:9},blurFg:5.5*u,blurBg:5*(1-u),extra:[[-.75,0,2.2,()=>{P(c,mint,-.03,0,.06,.78);for(let i=0;i<6;i++){c.fillStyle=iris;c.beginPath();c.ellipse(cos(i)*.09,.82+sin(i)*.09,.08,.05,i,0,2*pi);c.fill()}O(c,gold,0,.82,.05)},true]],after:()=>{c.strokeStyle=mint;c.lineWidth=2.5;c.beginPath();for(const[sx,sy]of[[-1,-1],[1,-1],[-1,1],[1,1]]){c.moveTo(fx+sx*fr,fy+sy*(fr-10));c.lineTo(fx+sx*fr,fy+sy*fr);c.lineTo(fx+sx*(fr-10),fy+sy*fr)}c.stroke()}})
hud('◎ '+lerp(2,9,u).toFixed(1)+'m')`, { motionPromptId: '033', camera: true }),

  demo(1065, 10, '手持呼吸 · Handheld', '多频正弦叠加出自然呼吸起伏，赋予纪实在场感。', 'camera_movement', 4700, '#8983ff', `
const amp=tap?.45:1, px=pointer&&!still?(mx-320)*.0004:0, py=pointer&&!still?(my-180)*.0004:0
const yaw=amp*(.02*sin(3*a)+.01*sin(7*a+1))+px, pitch=amp*(.015*sin(4*a+2)+.007*sin(9*a))+py, roll=amp*(.024*sin(5*a+1))
world(cam({yaw,pitch,roll,y:1.5+.035*sin(6*a)}),{person:{z:6.5}})
hud(tap?'HANDHELD STAB':'HANDHELD')`, { motionPromptId: '034', camera: true }),

  demo(1066, 11, '林间穿越 · FPV drone', '第一人称高速低空穿行并压弯侧倾，边缘飞掠速度线。', 'camera_movement', 4700, '#69efd0', `
const sp=tap?20:14,z=t*4.7*sp,bank=pointer&&!still?(mx-320)/420:.24*sin(2*a+.6),m=cam({z,y:1.45+.45*sin(2*a),roll:bank,yaw:bank*.22,x:.7*sin(2*a-.4),pitch:pointer&&!still?(180-my)/900:-.05}),base=Math.floor(z/7)*7,ex=[],T=cl=>()=>{P(c,'#4a527f',-.14,0,.28,2.4);O(c,cl,0,3.3,1.4)}
for(let i=1;i<11;i++){const zz=base+i*7;ex.push([-4.2,0,zz,T('#2b6b6c')],[4.2,0,zz+3.5,T('#3c4782')])}
world(m,{blds:0,trees:0,extra:ex,xs:16,after:()=>{c.strokeStyle='#69efd066';c.lineWidth=2.5;c.beginPath();for(let i=0;i<10;i++){const ang=i/10*2*pi+.3,ph=(t*4+i*.37)%1,r0=110+ph*140;c.moveTo(cos(ang)*r0*1.7,sin(ang)*r0*.75);c.lineTo(cos(ang)*(r0+42)*1.7,sin(ang)*(r0+42)*.75)}c.stroke()}})
hud('FPV '+Math.round(sp*3.6)+'km/h')`, { motionPromptId: '035', camera: true }),

  demo(1067, 12, '斜角张力 · Dutch angle', '地平线倾斜至对角张力角度，建筑竖线随之斜穿画幅。', 'camera_movement', 4700, '#ff816c', `
const u=pointer&&!still?(mx-320)/260:ease(prog(t,.12,.52))*(1-ease(prog(t,.86,1)))
const roll=lerp(0,.36,pointer&&!still?u:u)*(tap?-1:1)
world(cam({roll}),{person:{z:7}})
hud('∠ '+Math.round(roll*57.3)+'°')`, { motionPromptId: '036', camera: true }),

  demo(1068, 62, '滞空慢放 · Slow motion', '高速动作四倍放慢，清晰定格跃起与落叶飘浮瞬间。', 'editing', 4700, '#69efd0', `
const q=pointer&&!still?clamp((mx-60)/520):prog(t,.1,.92), jy=4*q*(1-q)*1.15, ex=[]
for(let i=0;i<8;i++){const ph=(t+i/8)%1;ex.push([-3.2+i*.9,3.5-ph*3.5,6.5+i%3,()=>{c.fillStyle=i%2?mint:gold;c.rotate(ph*5+i);c.beginPath();c.ellipse(0,0,.1,.05,0,0,2*pi);c.fill()}])}
world(cam({y:1.3}),{person:{z:7,y:jy,armUp:q>.05&&q<.95},extra:ex})
hud('120fps ×0.25')`, { motionPromptId: '037', camera: true }),

  demo(1069, 63, '变速曲线 · Speed ramp', '同一镜头内先快冲后在跃起顶点放慢，附带实时速率曲线。', 'editing', 4700, '#ffc769', `
const u=pointer&&!still?clamp((mx-60)/520):clamp(t*1.12),spd=x=>lerp(2.4,.25,ease(prog(x,.26,.44)))
let s=0;for(let i=0;i<24;i++)s+=spd(u*(i+.5)/24)*u*4.2/24
const px=-5.5+s*2.1,q=prog(px,-1.5,2.5)
world(cam({y:1.3}),{person:{x:px,z:8,walk:s*9,y:4*q*(1-q)*.95,armUp:q>0&&q<1},after:()=>{const gx=-294,gy=154,gw=126,gh=44;c.fillStyle='#111526cc';c.beginPath();c.roundRect(gx-10,gy-gh-12,gw+20,gh+22,8);c.fill();c.strokeStyle=mint;c.lineWidth=2.5;c.beginPath();for(let i=0;i<=30;i++){const xi=i/30,vx=gx+xi*gw,vy=gy-spd(xi)/2.4*gh;i?c.lineTo(vx,vy):c.moveTo(vx,vy)}c.stroke();O(c,gold,gx+u*gw,gy-spd(u)/2.4*gh,5)}})
hud('×'+spd(u).toFixed(1))`, { motionPromptId: '038', camera: true }),

  demo(1070, 83, '昼夜延时 · Time-lapse', '数小时天光与建筑长影快进掠过，日落后窗灯依次亮起。', 'editing', 4700, '#ffc769', `
const u=pointer&&!still?clamp((mx-60)/520):ease(prog(t,.06,.88)),ang=lerp(-1.25,1.25,u),dusk=clamp((Math.abs(ang)-.6)/.65),ex=[]
for(let i=0;i<6;i++){const q=(u*6+i/6)%1;ex.push([(i%2*2-1)*(16*q-8),0,10+i,()=>fig(c,{col:i%2?mint:iris,walk:u*36})])}
world(cam({y:1.6,pitch:.08}),{sky:dusk>.5?'#141936':'#252c5a',sun:[sin(ang)*110,cos(ang)*55-6,160],sunCol:dusk>.5?coral:gold,extra:ex,after:mm=>{for(const[cx,cy,cz,cr]of[[(u*110)%64-34,17,90,2.4],[(u*90)%64-12,22,115,3]]){const p=proj(mm,cx,cy,cz);if(p.z>.25){c.fillStyle='#ffffff22';c.beginPath();c.ellipse(p.x,p.y,cr*2.4*p.s,cr*p.s,0,0,2*pi);c.fill()}}}})
const m=Math.round(lerp(36,126,u))*10,pd=n=>(n+'').padStart(2,0)
hud(pd(m/60|0)+':'+pd(m%60))`, { motionPromptId: '039', camera: true }),

  demo(1071, 84, '瞬时定格 · Freeze frame', '在跃至最高点瞬间锁死时间轴，框出暂停标记后再恢复。', 'editing', 4700, '#69efd0', `
const u=still?.5:t, frozen=tap?true:(u>=.34&&u<.66)
const tj=tap?.34:u<.34?u:u<.66?.34:u-.32, q=prog(tj,.12,.56)
world(cam({y:1.3}),{person:{z:7,y:4*q*(1-q)*1.15,armUp:q>0&&q<1}})
if(frozen){
  c.strokeStyle=mint; c.lineWidth=6; c.strokeRect(4,4,632,352)
  box(282,290,76,44,10,'#111526dd'); box(306,301,9,22,2,mint); box(325,301,9,22,2,mint)
}
hud(frozen?'FREEZE':'PLAY')`, { motionPromptId: '040', camera: true }),

  demo(1072, 60, '定格跳切 · Jump cut', '保持完全相同的机位与构图，角色姿态与时刻连续跳跃。', 'editing', 4700, '#8983ff', `
const shots=[[-2.1,0,'10:02'],[1.3,1,'10:17'],[-.4,0,'10:41'],[2.3,1,'11:06'],[.5,0,'11:30']]
const idx=Math.max(0,Math.min(4,Math.floor((pointer&&!still?clamp((mx-60)/520):clamp(t))*5)))
const [px,arm,tm]=shots[(idx+(tap?2:0))%5]
world(cam({y:1.4}),{person:{x:px,z:7,armUp:!!arm}})
hud(tm)`, { motionPromptId: '041', camera: true }),

  demo(1073, 59, '圆球接日 · Match cut', '将抛向空中同一坐标与尺寸的圆球，无缝硬切为另一场景太阳。', 'editing', 4700, '#ffc769', `
const u=pointer&&!still?clamp((mx-60)/520):t,cut=.5,bx=440,by=108,br=21
if(u<cut){const q=1-(1-prog(u,.08,cut))**3;world(cam({y:1.4}),{person:{x:-1.3,z:7,armUp:q>.05},sun:null,after:mm=>{const s=proj(mm,-1.3,2.3,7);O(c,gold,lerp(320+s.x,bx,q)-320,lerp(180+s.y,by,q)-sin(pi*q)*34-180,lerp(6,br,q))}})}
else{const q=prog(u,cut,1);world(cam({y:1.2}),{blds:false,sun:null,after:()=>O(c,gold,bx-320,by-180+q*12,br)})}
const ring=Math.max(0,1-Math.abs(u-cut)/.16)
if(ring>0){c.save();c.globalAlpha=ring;c.strokeStyle=mint;c.lineWidth=2.5;c.setLineDash([6,5]);c.beginPath();c.arc(bx,by+(u>cut?prog(u,cut,1)*12:0),br+11,0,2*pi);c.stroke();c.restore()}
hud(u<cut?'SHOT 1':'SHOT 2')`, { motionPromptId: '042', camera: true }),

  demo(1074, 61, '极速甩镜 · Whip pan', '高速横摇产生的横向动态拖影隐藏换景切点，随即稳稳刹停。', 'editing', 4700, '#ff816c', `
const u=still?.44:t, b=u>=.5, lt=(u*2)%1, t0=.32, t1=.62
const scene=(isB,yaw)=>world(cam({y:1.4,yaw}),isB?{blds:true,trees:false,sun:[-18,24,120],person:{x:1.1,z:7,col:mint}}:{person:{x:-.8,z:7}})
if(lt<t0) scene(b,0)
else if(lt>t1) scene(!b,0)
else {
  const s=prog(lt,t0,t1)
  c.save(); for(let i=-3;i<=3;i++){
    const si=clamp(s+i*.03); c.globalAlpha=.22
    if(si<.5) scene(b,ease(si*2)*.55); else scene(!b,-(1-ease((si-.5)*2))*.55)
  }
  c.restore()
}
hud(b?'B → A':'A → B')`, { motionPromptId: '043', camera: true }),

  demo(1075, 85, '昼夜叠化 · Cross dissolve', '前一景逐帧淡出的同时后一景渐显，平稳衔接时间跨度。', 'editing', 4700, '#8983ff', `
const alpha=pointer&&!still?clamp((mx-60)/520):ease(prog((t*2)%1,.18,.78)),b=pointer&&!still?false:t>=.5,scA=k=>world(cam({y:1.4}),{sky:'#243061',sun:[16,22,120],person:{x:-.6,z:7}},k),scB=k=>world(cam({y:1.5,pitch:.08}),{sky:'#111428',sun:[-20,28,130],sunCol:iris,trees:false,person:{x:1.2,z:7,col:mint}},k);(b?scB:scA)(c)
if(alpha>.01){bk.clearRect(0,0,640,360);(b?scA:scB)(bk);c.save();c.globalAlpha=alpha;c.drawImage(buf,0,0);c.restore()}
hud('DISSOLVE '+Math.round(alpha*100)+'%')`, {
  motionPromptId: '044', camera: true,
  setup: "const buf=document.createElement('canvas');buf.width=640;buf.height=360;const bk=buf.getContext('2d')",
}),

  demo(1076, 86, '横向划像 · Wipe', '清晰分界线横扫画幅，干净地用新画面逐段替换旧画面。', 'editing', 4700, '#69efd0', `
const u=pointer&&!still?clamp((mx-40)/560):ease(prog((t*2)%1,.18,.74)), b=pointer&&!still?false:t>=.5
const cut=640*(b?1-u:u)
world(cam({y:1.4}),{sky:'#232d5c',person:{x:-.7,z:7}})
c.save(); c.beginPath(); c.rect(0,0,cut,360); c.clip()
box(0,0,640,360,0,ink); world(cam({y:1.5,pitch:.08}),{sky:'#131c3d',trees:false,sun:[-22,26,120],sunCol:iris,person:{x:1.2,z:7,col:mint}})
c.restore()
if(cut>2&&cut<638) box(cut-2,0,4,360,0,mint)
hud('WIPE '+Math.round(cut/6.4)+'%')`, { motionPromptId: '045', camera: true }),

  demo(1077, 64, '静动突切 · Smash cut', '平静微声片段零渐变硬切至高能特写强音，制造剧烈反差。', 'editing', 4700, '#ff816c', `
const loud=tap^t>=.48,lv=loud?7+.8*sin(a*9):1+.3*sin(a*3)
if(!loud){world(cam({y:1.2}),{sky:'#141831',blds:0,sun:[18,22,140],sunCol:iris,person:{z:7.5,col:iris}});for(let i=3;i--;){const q=(t*1.5+i/3)%1;c.globalAlpha=sin(pi*q)*.85;text('z',295-q*22-i*8,124-q*44,22+i*4,mint,700)}c.globalAlpha=1}
else world(cam({y:1.28,f:912,roll:-.1+.03*sin(a*12),yaw:.008*sin(a*15)}),{sky:'#271c42',blds:0,trees:0,mtn:0,sun:null,person:{z:7,armUp:1,col:coral},after:()=>{c.strokeStyle=gold;c.lineWidth=3.5;c.beginPath();for(let i=16;i--;){const g=i*.393+.1,r=86+i%3*12;c.moveTo(cos(g)*r*1.7,sin(g)*r);c.lineTo(cos(g)*440,sin(g)*260)}c.stroke()}})
for(let i=8;i--;)box(26+i*10,332-i*3,7,8+i*3,2,i<lv?(loud?coral:mint):'#343a63')
hud(loud?'♪ LOUD!':'♪ QUIET',!loud)`, { motionPromptId: '046', camera: true }),

  // J-cut and L-cut split timeline previews (#047 & #048)
  demo(1078, 65, '先声后画 · J-cut', '下一幕声音在视频切点之前提前入画，形成自然的声画桥梁。', 'editing', 4700, '#69efd0', `
const u=pointer&&!still?clamp((mx-92)/516):clamp(t*1.12), cutV=.56, cutA=.34
const vidB=u>=cutV, audB=u>=cutA
box(24,18,592,190,18,vidB?'#1e2956':'#171c36')
dot(vidB?478:162,92,38,vidB?mint:gold)
box(vidB?110:330,136,164,44,12,vidB?iris:coral)
box(42,160,96,32,16,'#111526cc'); text(vidB?'VIDEO B':'VIDEO A',90,176,14,white,700,'monospace')
box(462,160,136,32,16,audB?mint:'#424770'); text(audB?'♪ AUDIO B':'♪ AUDIO A',530,176,14,audB?ink:white,700,'monospace')
const x0=96, x1=596, ax=lerp(x0,x1,cutA), vx=lerp(x0,x1,cutV), px=lerp(x0,x1,u)
box(ax,224,vx-ax,112,8,'#69efd022')
c.strokeStyle=mint; c.lineWidth=2; c.setLineDash([5,4]); c.beginPath(); c.moveTo(ax,224); c.lineTo(ax,336); c.moveTo(vx,224); c.lineTo(vx,336); c.stroke(); c.setLineDash([])
text('VIDEO',56,252,14,white,700,'monospace'); box(x0,236,vx-x0-3,32,8,'#3a406b'); box(vx+3,236,x1-vx-3,32,8,iris)
text('AUDIO',56,304,14,mint,700,'monospace'); box(x0,288,ax-x0-3,32,8,'#3a406b'); box(ax+3,288,x1-ax-3,32,8,mint)
c.strokeStyle='#ffffffaa'; c.lineWidth=2; c.beginPath(); for(let x=x0+10;x<x1-6;x+=8){const h=4+8*Math.abs(sin(x*.19));c.moveTo(x,304-h);c.lineTo(x,304+h)} c.stroke()
box(px-1.5,222,3,116,1.5,gold); dot(px,222,6,gold)`, { motionPromptId: '047', upstreamId: 'camera#23' }),

  demo(1079, 65, '声延画切 · L-cut', '画面切入新镜头后，上一幕对白声音仍继续延留收尾。', 'editing', 4700, '#ffc769', `
const u=pointer&&!still?clamp((mx-92)/516):clamp(t*1.12), cutV=.38, cutA=.64
const vidB=u>=cutV, audB=u>=cutA
box(24,18,592,190,18,vidB?'#1e2956':'#171c36')
dot(vidB?478:162,92,38,vidB?mint:gold)
box(vidB?110:330,136,164,44,12,vidB?iris:coral)
box(42,160,96,32,16,'#111526cc'); text(vidB?'VIDEO B':'VIDEO A',90,176,14,white,700,'monospace')
box(462,160,136,32,16,audB?mint:gold); text(audB?'♪ AUDIO B':'♪ AUDIO A',530,176,14,ink,700,'monospace')
const x0=96, x1=596, vx=lerp(x0,x1,cutV), ax=lerp(x0,x1,cutA), px=lerp(x0,x1,u)
box(vx,224,ax-vx,112,8,'#ffc76922')
c.strokeStyle=gold; c.lineWidth=2; c.setLineDash([5,4]); c.beginPath(); c.moveTo(vx,224); c.lineTo(vx,336); c.moveTo(ax,224); c.lineTo(ax,336); c.stroke(); c.setLineDash([])
text('VIDEO',56,252,14,white,700,'monospace'); box(x0,236,vx-x0-3,32,8,'#3a406b'); box(vx+3,236,x1-vx-3,32,8,iris)
text('AUDIO',56,304,14,gold,700,'monospace'); box(x0,288,ax-x0-3,32,8,gold); box(ax+3,288,x1-ax-3,32,8,mint)
c.strokeStyle='#111526aa'; c.lineWidth=2; c.beginPath(); for(let x=x0+10;x<x1-6;x+=8){const h=4+8*Math.abs(sin(x*.19));c.moveTo(x,304-h);c.lineTo(x,304+h)} c.stroke()
box(px-1.5,222,3,116,1.5,white); dot(px,222,6,white)`, { motionPromptId: '048', upstreamId: 'camera#24' }),
]
