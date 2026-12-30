// Local development & testing UI_MOTION fixtures (NOT part of the official public seed pack).
// Seeded only on demand with origin='TEAM' via `pnpm --filter @glim/db db:seed:local`.
import { retiredTechniqueFor, seedId, techniqueFor } from '../public/catalog.js'
import { canvasPlayback, type SeedMotionDemo } from '../public/packs/stage.js'

function canvas(title: string, duration: number, paint: string) {
  return `// Glim Local Test Fixture · Apache-2.0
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

export const LOCAL_TEST_MOTION_DEMOS: SeedMotionDemo[] = [
  {
    id: seedId('A-1017'),
    code: 'A-1017',
    techniqueCodes: [],
    retiredTechniqueCode: retiredTechniqueFor('T-66').code,
    primaryDemo: false,
    title: '整版大字 · LOUD',
    whySaved: '只靠单个极粗英文主词与字距缩放呼吸形成海报级封面冲击，底部金线随节拍往返扫光。',
    mediaType: 'UI_MOTION',
    motionKind: 'CODE',
    motionParams: {
      durationMs: 3500,
      easing: 'sine-wave',
      specPoints: [
        '3.5 s 无缝循环；单字超粗无衬线大字（"LOUD"）占据整幅视觉核心，构图极致聚焦。',
        '字距与整体缩放按平滑正弦节拍同步呼吸扩张，后方叠加错相淡影回声轮廓强化视觉声压。',
        '上下细边框线与角标保持静稳对比，深色底衬托高反差浅色字形，减少动态偏好下定格在饱满居中构图。',
      ],
      askAi: '设计整版超大字海报标题：选用超粗无衬线短词撑满 85% 画宽，按 3.5 s 周期轻微呼吸字距与缩放，并在底层叠两层低不透明度描边回声，保持边界克制不晃眼。',
      extra: { loop: true, replay: 'click', localFixture: true },
    },
    motionCode: canvas('整版大字 · LOUD', 3500, `
const tr=lerp(-8,14,wave), sy=1.22+.24*wave, sx=.94+.1*wave
c.save(); c.translate(320,168); c.scale(sx,sy)
c.font='900 162px system-ui'; c.textAlign='center'; c.textBaseline='middle'; c.letterSpacing=tr.toFixed(1)+'px'
c.globalAlpha=.18; c.fillStyle=iris; c.fillText('LOUD',-6*wave,-5*wave,580)
c.globalAlpha=.22; c.fillStyle=gold; c.fillText('LOUD',6*wave,5*wave,580)
c.globalAlpha=1; c.fillStyle=coral; c.fillText('LOUD',0,0,580)
c.letterSpacing='0px'; c.restore()
const bw=lerp(180,536,wave)
box(320-bw/2,278,bw,6,3,gold)
box(320-268,278,536,6,3,'rgba(255,199,105,.22)')`),
    licenseType: 'INTERNAL_ORIGINAL',
    licenseInfo: 'Glim Local Test Fixture · Apache-2.0',
    sourceUrl: null,
    useTags: ['headline', 'typography'],
    styleTags: ['geometric', ...retiredTechniqueFor('T-66').rhythmTags],
    dominantColors: ['#111526', '#272947', '#ff816c'],
    isFeatured: false,
    featuredRank: null,
  },
  {
    id: seedId('A-1024'),
    code: 'A-1024',
    techniqueCodes: [techniqueFor('T-42').code],
    primaryDemo: false,
    title: '引力星环 · Orbit field',
    whySaved: '移动指针牵引多层轨道偏心跟随，点击切换旋向，每周期触发一次柔和的阻尼弹性脉冲扩散。',
    mediaType: 'UI_MOTION',
    motionKind: 'CODE',
    motionParams: {
      durationMs: 6200,
      easing: 'periodic-damped-spring',
      spring: { stiffness: 180, damping: 14, mass: 1 },
      specPoints: [
        '6.2 s 无缝周期；3 条同心引力轨道环绕核心恒星，多枚星体按整数角频稳步公转，首尾零接缝。',
        '核心光晕叠加周期性阻尼弹簧脉冲，每次能量搏动触发外环星体微幅径向过冲回弹，富有物理弹性。',
        '暗蓝星空底配低对比细轨与明快薄荷/暖橙星点，降低动态偏好下定格在均衡对称的星轨瞬间。',
      ],
      askAi: '设计一组深色科技风引力轨道循环动效：多条细同心环按整数周期公转实现无缝循环，核心周期性施加阻尼弹簧脉动，带动轨道星点轻微径向弹回。',
      extra: { loop: true, replay: 'click', localFixture: true },
    },
    motionCode: canvas('引力星环 · Orbit field', 6200, `
const turn=tap?-a:a
const dt=t>.15?t-.15:0, env=Math.sin(pi*clamp((t-.15)/.75))
const bounce=still?0:dt>0&&t<.9?env*Math.exp(-5.5*dt)*sin(24*dt):0
for(let i=5;i>=0;i--){
  const r=54+23*i+i*9*bounce
  c.save()
  c.translate(320+(mx-320)*i*.062,180+(my-180)*i*.052)
  c.rotate(-.58+i*.22+turn)
  c.scale(1,.52)
  c.beginPath(); c.arc(0,0,r,0,2*pi); c.strokeStyle=i%2?'#676c9c':'#4a5080'; c.lineWidth=2.2; c.stroke()
  c.translate(r*cos(turn+i),r*sin(turn+i)); c.scale(1,1/.52)
  dot(0,0,9+i*1.1,[coral,iris,mint,gold,mint,white][i]); c.restore()
}
dot(320,180,22,gold); dot(320,180,9,white)`),
    licenseType: 'INTERNAL_ORIGINAL',
    licenseInfo: 'Glim Local Test Fixture · Apache-2.0',
    sourceUrl: null,
    useTags: ['interaction', 'motion'],
    styleTags: ['geometric', ...techniqueFor('T-42').rhythmTags],
    dominantColors: ['#111526', '#272947', '#69efd0'],
    isFeatured: false,
    featuredRank: null,
  },
]
