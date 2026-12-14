import { MOTION_PROMPT, seedId, techniqueFor } from './catalog.js'

// Each generated TSX module includes its own stage. The sandbox pauses CSS
// animations itself, but Canvas must also release its frame callback on pause.
function canvas(header: string, title: string, duration: number, paint: string) {
  return `// ${header}
import { useEffect, useRef } from 'react'

export default function Demo() {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current, c = el.getContext('2d')
    const root = document.documentElement
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const pi = Math.PI, sin = Math.sin, cos = Math.cos
    const clamp = x => Math.min(1,Math.max(0,x))
    const ease = x => .5-.5*cos(pi*clamp(x))
    const ink='#111526', white='#f5f4ff', iris='#8983ff', mint='#69efd0', coral='#ff816c', gold='#ffc769'
    const box = (x,y,w,h,r,color) => {
      c.fillStyle=color; c.beginPath(); c.roundRect(x,y,w,h,r); c.fill()
    }
    const dot = (x,y,r,col) => box(x-r,y-r,r*2,r*2,r,col)
    function text(s,x,y,size,col,weight=800,font='system-ui') {
      c.font=weight+' '+size+'px '+font
      c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=col; c.fillText(s,x,y)
    }
    let frame=0, last=0, elapsed=0, pointer=null, tap=false
    function draw(now) {
      const still=reduce.matches || root.dataset.reducedMotion==='true'
      const paused=root.dataset.paused==='true' || document.hidden
      if(last && !paused && !still) elapsed+=Math.min(64,now-last)
      last=now
      const t=still || (paused && elapsed===0) ? .72 : (elapsed/${duration})%1
      const a=2*pi*t, p=ease(t*1.65), wave=.5-.5*cos(a)
      const [mx,my]=pointer && !still ? pointer : [320+176*sin(a),180+66*cos(a)]
      c.save()
      const bg=c.createRadialGradient(320,120,16,320,180,390)
      bg.addColorStop(0,'#272947'); bg.addColorStop(1,ink)
      c.fillStyle=bg; c.fillRect(0,0,640,360)
      ${paint.trim().replaceAll('\n', '\n      ')}
      c.restore()
      if(!still && !paused) frame=requestAnimationFrame(draw)
    }
    function sync() {
      cancelAnimationFrame(frame); last=0; draw(performance.now())
    }
    const observer=new MutationObserver(sync)
    observer.observe(root,{attributes:true,attributeFilter:['data-paused','data-reduced-motion']})
    reduce.addEventListener('change',sync)
    document.addEventListener('visibilitychange',sync)
    el.onpointermove=e=>{
      const b=el.getBoundingClientRect()
      pointer=[640*(e.clientX-b.left)/b.width,360*(e.clientY-b.top)/b.height]
    }
    el.onpointerleave=()=>{pointer=null}
    el.onclick=()=>{tap=!tap;elapsed=0}
    sync()
    return ()=>{
      cancelAnimationFrame(frame); observer.disconnect()
      reduce.removeEventListener('change',sync)
      document.removeEventListener('visibilitychange',sync)
      el.onpointermove=el.onpointerleave=el.onclick=null
    }
  },[])
  return <canvas ref={ref} width={640} height={360} aria-label="${title}" style={{width:'100vw',height:'100dvh',objectFit:'contain',background:'#111526'}}/>
}`
}

const featured = [1001, 1004, 1010, 1013, 1015, 1017, 1023, 1024]

function demo(number: number, technique: number, title: string, whySaved: string,
  use: string, durationMs: number, accent: string, paint: string, original = false) {
  const code = `A-${number}`
  const item = techniqueFor(`T-${technique}`)
  const source = item.upstreamAttribution
  const mit = !original && typeof source === 'object'
  const header = mit ? `Motion Prompt ${source.id} · MIT License — ${source.copyright}` : 'Glim Public Seed · Apache-2.0'
  const rank = featured.indexOf(number)
  return {
    id: seedId(code), code, techniqueCode: item.code, title, whySaved,
    mediaType: 'UI_MOTION' as const, motionKind: 'CODE' as const,
    motionParams: { durationMs, extra: { loop: true, replay: 'click' } },
    motionCode: canvas(header, title, durationMs, paint),
    licenseType: mit ? 'COMMERCIAL' as const : 'INTERNAL_ORIGINAL' as const,
    licenseInfo: mit ? `${header}. React/Canvas adaptation by Glim contributors. See NOTICE.` : header,
    sourceUrl: mit ? MOTION_PROMPT.url : null,
    useTags: [use, item.domainSlug], styleTags: ['geometric', ...item.rhythmTags],
    dominantColors: ['#111526', '#272947', accent], isFeatured: rank !== -1, featuredRank: rank < 0 ? null : rank + 1,
  }
}

export const PUBLIC_MOTION_DEMOS = [
  demo(1001, 42, '越线回弹 · Spring dial', '观察指针冲过刻度后每次回摆的距离。', 'feedback', 3000, '#69efd0', `
const q=still?1:1-Math.exp(-8*t)*cos(19*t)
for(let i=0;i<=40;i++){
  const b=pi*(1+i/40)
  c.save(); c.translate(320,226); c.rotate(b)
  box(137, -2,i%5?9:20,4,2,i<=q*30?mint:'#555678'); c.restore()
}
const b=pi*(1+.75*q)
c.save(); c.translate(320,226); c.rotate(b); box(-16,-4,138,8,4,coral); c.restore()
dot(320,226,18,white); dot(320,226,8,ink)
text('SPRING   /   075',320,288,16,mint,600,'monospace')`),
  demo(1002, 43, '双轨滑块 · Ease in-out', '上下两条轨道同时出发，对比匀速与缓入缓出。', 'navigation', 3200, '#8983ff', `
const u=1-Math.abs(2*t-1)
;[u,ease(u)].forEach((v,i)=>{
  const y=125+116*i
  text(i?'EASE IN OUT':'LINEAR',320,y-39,15,white,600,'monospace')
  box(105,y-3,430,6,3,'#484a74')
  dot(105+430*v,y,20,i?mint:iris)
})`),
  demo(1003, 44, '七拍上扬 · Cascade', '复制同一上浮曲线，只错开每根柱子的起点。', 'data', 2400, '#ffc769', `
;[66,110,88,160,125,205,172].forEach((h,i)=>{
  const u=ease((t-i*.025)*3)*(1-ease((t-.82)*6))
  box(106+63*i,278-h*u,43,h*u+3,16,[iris,mint,coral,gold][i%4])
})
box(95,300,450,2,1,'#494961')`),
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
for(let i=1;i<23;i++) dot((i*137)%640,24+(i*49)%82,1+i%2,white)`),
  demo(1005, 46, '确认印章 · Pop-in', '整体等比弹出，短暂停留让确认符号可读。', 'feedback', 2100, '#ff816c', `
const k=(1-Math.exp(-13*t)*cos(20*t))*(1-ease((t-.82)*6))
c.translate(320,180); c.scale(k,k)
for(let i=0;i<12;i++) { c.rotate(pi/6); dot(72,0,30,coral) }
dot(0,0,80,coral); text('✓',0,-2,100,ink)`),
  demo(1006, 47, '生长曲线 · Line draw', '线头与终点标记保持同速，便于跟读走势。', 'data', 3200, '#69efd0', `
for(let i=0;i<5;i++) box(96,90+i*46,448,1,0,'#454766')
const y=x=>260-154*x+23*sin(14*x)
c.strokeStyle=mint; c.lineWidth=7; c.lineCap='round'; c.beginPath()
for(let i=0;i<=p*448;i++) c.lineTo(96+i,y(i/448))
c.stroke(); dot(96+448*p,y(p),12,white)`),
  demo(1007, 48, '越过基线 · Mask reveal', '留意字形先被水平边界截住，再完整露出。', 'headline', 2600, '#ff816c', `
box(108,239,424,3,1,coral)
c.beginPath(); c.rect(108,96,424,142); c.clip()
text('RISE',320,310-138*p+148*ease((t-.8)*5),122,white,900)`),
  demo(1008, 49, '软糖落地 · Squash & stretch', '观察着地时横向变宽，腾空时纵向拉长。', 'feedback', 1600, '#ffc769', `
const height=156*sin(pi*t)**2
const sy=1-.38*Math.exp(-height/12)+.22*Math.abs(sin(a))
box(130,286,380,3,1,iris)
box(252+height*.23,279,136-height*.46,11,6,ink)
c.translate(320,285-height); c.scale(1/sy,sy)
dot(0,-48,48,gold); dot(-14,-52,6,ink); dot(14,-52,6,ink)`),
  demo(1009, 50, '方圆之间 · Morph', '沿同一组采样方向改变轮廓，中心和尺寸保持稳定。', 'icon', 3400, '#8983ff', `
for(let j=0;j<5;j++){
  const n=2+7*wave, r=112-j*20
  c.beginPath()
  for(let i=0;i<240;i++){
    const b=i*pi/120, k=r/(Math.abs(cos(b))**n+Math.abs(sin(b))**n)**(1/n)
    c.lineTo(320+k*cos(b),180+k*sin(b))
  }
  c.closePath(); c.lineWidth=6; c.strokeStyle=j%2?mint:iris; c.stroke()
}`),
  demo(1010, 51, '水滴相融 · Liquid bridge', '两滴水靠近时先长出细颈，再合成一团。', 'transition', 3900, '#69efd0', `
// Solve the two inverse-square fields at their common isocontour.
const d=132*wave, r=61
c.beginPath()
for(const sign of [1,-1]) for(let i=-220;i<=220;i++){
  const x=i*sign, y2=r*r+Math.sqrt(r**4+4*x*x*d*d)-x*x-d*d
  c.lineTo(320+x,180+sign*Math.sqrt(Math.max(0,y2)))
}
const g=c.createLinearGradient(180,90,430,270)
g.addColorStop(0,white); g.addColorStop(.45,mint); g.addColorStop(1,iris)
c.fillStyle=g; c.fill()`),
  demo(1011, 52, '斜光通行证 · Light sweep', '扫光在卡面边缘消失，避免高光溢出。', 'card', 2800, '#8983ff', `
box(137,74,366,212,24,'#665bda'); c.clip()
dot(193,136,27,gold); text('STUDIO',264,226,44,white)
text('04',450,130,23,white,500,'monospace')
const x=-60+760*p, g=c.createLinearGradient(x,0,x+160,60)
g.addColorStop(0,'#ffffff00'); g.addColorStop(.55,'#ffffff97'); g.addColorStop(1,'#ffffff00')
c.fillStyle=g; c.fillRect(0,0,640,360)`),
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
box(-273,95,546,4,2,gold)`),
  demo(1018, 67, '逐字便笺 · Typewriter', '看句子如何逐字出现，末尾保留一次阅读停顿。', 'message', 3600, '#69efd0', `
const s='Make it move.'.slice(0,Math.floor(13*p))
box(54,111,532,138,24,ink)
c.font='600 44px monospace'; c.fillStyle=mint; c.fillText(s,112,195)
if(still || p<1 || sin(a*5)>0) box(116+c.measureText(s).width,152,4,50,2,white)`),
  demo(1019, 68, '里程表 · Count-up', '数值与进度条共用一条缓出曲线，末帧准确落点。', 'data', 3200, '#ffc769', `
const q=1-(1-clamp(t*1.55))**3
text(Math.round(2480*q).toLocaleString('en-US'),320,164,114,white,800,'monospace')
box(126,248,388,11,6,'#414565'); box(126,248,388*q,11,6,gold)`),
  demo(1020, 69, '重音排版 · ONE TWO GO', '每个重音换一次姿态，末拍放大主词。', 'headline', 2100, '#ff816c', `
const i=Math.floor(t*3), k=ease((t*3-i)*4)
c.translate(320,180); c.rotate([-.12,.09,0][i])
c.scale(.76+.24*k,.76+.24*k)
text(['ONE','TWO','GO!'][i],0,-4,i===2?204:154,[iris,mint,coral][i],900)`),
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
]
