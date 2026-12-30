// Motion Prompt pack "camera" · MIT License — Copyright (c) 2026 Shohei Ohtaki
// Localized to English canvas labels and adapted for Glim's full-bleed dark-studio React/Canvas sandbox.
import { CAMERA_KIT } from './camera-kit.js'
import { buildPackDemo, type SeedMotionDemo } from './stage.js'

interface CameraItem {
  assetNumber: number
  techniqueNumber: number
  primaryDemo?: boolean
  motionPromptId: string
  upstreamId: string
  title: string
  whySaved: string
  useTag: string
  accent: string
  cycleSec: number
  stillU: number
  cellIndex: number
  elementCode: string
}

const ITEMS: readonly CameraItem[] = [
  {
    assetNumber: 1056,
    techniqueNumber: 4,
    motionPromptId: '025',
    upstreamId: 'camera#01',
    title: '城市横摇 · Pan',
    whySaved: '固定三脚架水平转动镜头，远近景物以相同角速度划过画面，平滑扫视宽广环境。',
    useTag: 'camera_movement',
    accent: '#8983ff',
    cycleSec: 4.7,
    stillU: 2.2,
    cellIndex: 0,
    elementCode: `CELLS[0] = shot(camCell((k, w, h, p) => world(k, w, h, cam({ yaw: lerp(-0.32, 0.32, p) }), { person: { x: 0, z: 8 } }),
  p => \`PAN \${fmtDeg(lerp(-0.32, 0.32, p))}\`));`,
  },
  {
    assetNumber: 1057,
    techniqueNumber: 5,
    motionPromptId: '026',
    upstreamId: 'camera#02',
    title: '仰望高塔 · Tilt',
    whySaved: '固定机位高度，垂直仰摇从人物脚下扫至塔尖，用纵向空间凸显建筑高度与仰视压迫感。',
    useTag: 'camera_movement',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.4,
    cellIndex: 1,
    elementCode: `CELLS[1] = shot(camCell((k, w, h, p) => world(k, w, h, cam({ pitch: lerp(-0.06, 0.36, p), y: 1.4 }), { person: { z: 7 }, tower: [0, 26], buildings: false, sun: [7, 13, 40], sunScale: 0.4 }),
  p => \`TILT \${fmtDeg(lerp(-0.06, 0.36, p))}\`));`,
  },
  {
    assetNumber: 1058,
    techniqueNumber: 1,
    motionPromptId: '027',
    upstreamId: 'camera#03',
    title: '前推近景 · Dolly in',
    whySaved: '机位物理向前推进，近处桩柱与岩石向外快速掠过而远山几乎不变，带来真实走入空间的视差感。',
    useTag: 'camera_movement',
    accent: '#ff816c',
    cycleSec: 4.7,
    stillU: 2.35,
    cellIndex: 2,
    elementCode: `CELLS[2] = shot(camCell((k, w, h, p) => world(k, w, h, cam({ z: lerp(0, 5.8, p) }), { person: { z: 8 }, fg: [[-1.5, 3.6], [1.6, 4.8, 'rock']] }),
  p => \`DOLLY \${mm(F0)}\`));`,
  },
  {
    assetNumber: 1059,
    techniqueNumber: 2,
    motionPromptId: '028',
    upstreamId: 'camera#04',
    title: '定机变焦 · Zoom in',
    whySaved: '机位固定不动仅拉长焦距，前景桩石与背景山峰按相同比例放大，远近层次逐渐被压扁。',
    useTag: 'camera_movement',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 2.35,
    cellIndex: 3,
    elementCode: `CELLS[3] = shot(camCell((k, w, h, p) => world(k, w, h, cam({ f: F0 * Math.pow(8 / 2.2, p) }), { person: { z: 8 }, fg: [[-1.5, 3.6], [1.6, 4.8, 'rock']] }),
  p => \`ZOOM \${mm(F0 * Math.pow(8 / 2.2, p))}\`));`,
  },
  {
    assetNumber: 1060,
    techniqueNumber: 6,
    motionPromptId: '029',
    upstreamId: 'camera#05',
    title: '并肩跟拍 · Tracking shot',
    whySaved: '机位随行走主体平行横移，主角稳居画心而近景桩柱高速掠过，节奏动感明快。',
    useTag: 'camera_movement',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.35,
    cellIndex: 4,
    elementCode: `CELLS[4] = shot((k, w, h, u) => {
  const x = (u - CYC / 2) * 1.7;
  const fgp = []; for (let i = -12; i <= 12; i++) fgp.push([i * 1.6, 4]);
  world(k, w, h, cam({ x, y: 1.3 }), { person: { x, z: 7.5, walk: u * 7 }, fg: fgp });
  return '\\u2192 1.7m/s';
});`,
  },
  {
    assetNumber: 1061,
    techniqueNumber: 3,
    motionPromptId: '030',
    upstreamId: 'camera#06',
    title: '弧线环绕 · Orbit shot',
    whySaved: '围绕居中人物沿圆形轨道水平公转，环绕树林与城市背景随视角大幅旋转，气势十足。',
    useTag: 'camera_movement',
    accent: '#8983ff',
    cycleSec: 4.7,
    stillU: 2.2,
    cellIndex: 5,
    elementCode: `CELLS[5] = shot(camCell((k, w, h, p) => {
  const a = lerp(-0.95, 0.95, p), R = 6, P0 = [0, 0, 9];
  const c = cam({ x: P0[0] + Math.sin(a) * R, z: P0[2] - Math.cos(a) * R, yaw: -a, y: 1.7, pitch: -0.07 });
  world(k, w, h, c, {
    person: { z: 9, face: a }, ring: [0, 9, 10], buildings: true, trees: false,
    after: (kk, cc) => {
      kk.strokeStyle = C.blueM; kk.lineWidth = 2; kk.setLineDash([5, 5]); kk.beginPath();
      for (let i = 0; i <= 48; i++) {
        const b = i / 48 * Math.PI * 2, q = proj(cc, Math.sin(b) * 1.3, 0, 9 + Math.cos(b) * 1.3);
        i ? kk.lineTo(q.x, q.y) : kk.moveTo(q.x, q.y);
      }
      kk.stroke(); kk.setLineDash([]);
    }
  });
}, p => \`ORBIT \${fmtDeg(lerp(-0.95, 0.95, p))}\`, 0.5, 3.6));`,
  },
  {
    assetNumber: 1062,
    techniqueNumber: 7,
    motionPromptId: '031',
    upstreamId: 'camera#07',
    title: '摇臂升镜 · Crane up',
    whySaved: '机位沿摇臂大幅垂直抬升并同步下俯，视野从近身人物层层展开至整片街区，适合收尾或开场定调。',
    useTag: 'camera_movement',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.4,
    cellIndex: 6,
    elementCode: `CELLS[6] = shot(camCell((k, w, h, p) => {
  const y = lerp(1.4, 9, p), z = lerp(0, 1.5, p);
  world(k, w, h, cam({ y, z, pitch: -0.86 * Math.atan2(y - 1.0, 8 - z) }), { person: { z: 8 } });
}, p => \`\\u2191 \${lerp(1.4, 9, p).toFixed(1)}m\`));`,
  },
  {
    assetNumber: 1063,
    techniqueNumber: 8,
    motionPromptId: '032',
    upstreamId: 'camera#08',
    title: '推拉变焦 · Dolly zoom',
    whySaved: '机位后拉同时推长焦距，上下虚线标出人物身高始终锁定，唯有背景空间剧烈压缩畸变。',
    useTag: 'camera_movement',
    accent: '#ff816c',
    cycleSec: 4.7,
    stillU: 2.35,
    cellIndex: 7,
    elementCode: `CELLS[7] = shot(camCell((k, w, h, p) => {
  const d = lerp(3.2, 8, p), f = F0 * d / 8;
  const c = cam({ z: 8 - d, f, y: 1.3 });
  world(k, w, h, c, {
    person: { z: 8 }, trees: true,
    after: (kk, cc) => {
      const top = proj(cc, 0, 1.8, 8).y, bot = proj(cc, 0, 0, 8).y;
      kk.strokeStyle = C.blue; kk.lineWidth = 1.6; kk.setLineDash([6, 5]); kk.beginPath();
      kk.moveTo(-80, top); kk.lineTo(80, top); kk.moveTo(-80, bot); kk.lineTo(80, bot); kk.stroke(); kk.setLineDash([]);
    }
  });
}, p => \`ZOLLY \${mm(F0 * lerp(3.2, 8, p) / 8)}\`));`,
  },
  {
    assetNumber: 1064,
    techniqueNumber: 9,
    motionPromptId: '033',
    upstreamId: 'camera#09',
    title: '前后移焦 · Rack focus',
    whySaved: '焦点从极近前景花朵平滑移向远处人物，对焦框与景深虚化同步切换，精准引导视线转移。',
    useTag: 'camera_movement',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 2.4,
    cellIndex: 8,
    elementCode: `CELLS[8] = shot(camCell((k, w, h, p) => {
  world(k, w, h, cam({ y: 1.1 }), {
    person: { x: 0.9, z: 9 }, blurFg: 7 * p, blurBg: 6 * (1 - p),
    extra: [[-0.75, 0, 2.0, (kk) => {
      kk.fillStyle = C.g3; kk.fillRect(-0.025, 0, 0.05, 0.75); kk.fillStyle = C.blueM;
      for (let i = 0; i < 6; i++) { kk.beginPath(); kk.ellipse(Math.cos(i) * 0.09, 0.8 + Math.sin(i) * 0.09, 0.08, 0.05, i, 0, 7); kk.fill(); }
      kk.fillStyle = C.blue; kk.beginPath(); kk.arc(0, 0.8, 0.05, 0, 7); kk.fill();
    }, true]],
    after: (kk, cc) => {
      const a = proj(cc, -0.75, 0.8, 2.0), b = proj(cc, 0.9, 0.9, 9);
      const x = lerp(a.x, b.x, p), y = lerp(a.y, b.y, p), r = lerp(46, 30, p);
      kk.strokeStyle = C.blue; kk.lineWidth = 2; kk.beginPath();
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
        kk.moveTo(x + sx * r, y + sy * r - sy * 9); kk.lineTo(x + sx * r, y + sy * r); kk.lineTo(x + sx * r - sx * 9, y + sy * r);
      });
      kk.stroke();
    }
  });
}, p => \`\\u25CE \${lerp(2, 9, p).toFixed(0)}m\`, 1.0, 2.6));`,
  },
  {
    assetNumber: 1065,
    techniqueNumber: 10,
    motionPromptId: '034',
    upstreamId: 'camera#10',
    title: '手持呼吸 · Handheld',
    whySaved: '多频微幅正弦叠加模拟人工手持的呼吸起伏与细微偏滚，瞬间注入纪实在场感与临场张力。',
    useTag: 'camera_movement',
    accent: '#8983ff',
    cycleSec: 4.7,
    stillU: 1.8,
    cellIndex: 9,
    elementCode: `CELLS[9] = shot((k, w, h, u) => {
  const T = u * 2 * Math.PI / CYC;
  const n = (a, b, c2) => Math.sin(T * a + b) * c2;
  const yaw = n(3, 0, .016) + n(7, 1, .008) + n(13, 2, .004);
  const pitch = n(4, 2, .012) + n(9, .5, .006) + n(17, 1.2, .003);
  const roll = n(5, 1, .02) + n(11, 3, .008);
  world(k, w, h, cam({ yaw, pitch, roll, y: 1.5 + n(6, 0, .03) }), { person: { z: 6.5 } });
  return 'HANDHELD';
});`,
  },
  {
    assetNumber: 1066,
    techniqueNumber: 11,
    motionPromptId: '035',
    upstreamId: 'camera#11',
    title: '林间穿越 · FPV drone',
    whySaved: '第一人称穿越机低空高速穿林，机身大幅压弯侧倾并伴随画幅边缘放射速度线。',
    useTag: 'camera_movement',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 1.15,
    cellIndex: 10,
    elementCode: `CELLS[10] = shot((k, w, h, u) => {
  const sp = 14, z = u * sp, T = u * 2 * Math.PI / CYC;
  const c = cam({ z, y: 1.4 + 0.5 * Math.sin(T * 2), roll: 0.22 * Math.sin(T * 2 + 0.6), yaw: 0.05 * Math.sin(T * 2), x: 0.6 * Math.sin(T * 2 - 0.4), pitch: -0.05 });
  const ex = [], L = 8, base = Math.floor(z / L) * L;
  for (let i = 0; i < 12; i++) {
    const zz = base + i * L;
    ex.push([-3.6, 0, zz, (kk, s) => tree(kk, s, 4.2)]);
    ex.push([3.6, 0, zz + L / 2, (kk, s) => tree(kk, s, 4.2, '#37427a')]);
  }
  world(k, w, h, c, {
    buildings: false, trees: false, extra: ex, gridX: 20, mtnZ: z, sun: [30, 30, z + 170],
    after: (kk) => {
      kk.strokeStyle = 'rgba(105,239,208,.36)'; kk.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const a = i / 10 * Math.PI * 2 + 0.3, ph = mod(u * 2.2 + i * 0.37, 1), r0 = 120 + ph * 160;
        kk.beginPath(); kk.moveTo(Math.cos(a) * r0 * 1.9, Math.sin(a) * r0 * 0.8);
        kk.lineTo(Math.cos(a) * (r0 + 40) * 1.9, Math.sin(a) * (r0 + 40) * 0.8); kk.stroke();
      }
    }
  });
  return \`\${Math.round(sp * 3.6)}km/h\`;
});`,
  },
  {
    assetNumber: 1067,
    techniqueNumber: 12,
    motionPromptId: '036',
    upstreamId: 'camera#12',
    title: '斜角张力 · Dutch angle',
    whySaved: '刻意将水平地平线倾斜约 21°，令建筑竖线斜穿画幅，传达不安、诡谲或失衡张力。',
    useTag: 'camera_movement',
    accent: '#ff816c',
    cycleSec: 4.7,
    stillU: 2.35,
    cellIndex: 11,
    elementCode: `CELLS[11] = shot(camCell((k, w, h, p) => world(k, w, h, cam({ roll: lerp(0, 0.36, p) }), { person: { z: 7 } }),
  p => \`\\u2220 \${Math.round(lerp(0, 0.36, p) * 57.3)}\\u00B0\`, 0.6, 2.2));`,
  },
  {
    assetNumber: 1068,
    techniqueNumber: 62,
    motionPromptId: '037',
    upstreamId: 'camera#13',
    title: '滞空慢放 · Slow motion',
    whySaved: '将高速跃起与落叶飘浮四倍放慢（120fps ×0.25），充分延展腾空动作的抒情与仪式感。',
    useTag: 'editing',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.4,
    cellIndex: 12,
    elementCode: `CELLS[12] = shot((k, w, h, u) => {
  const q = P(u, 0.5, 4.3);
  world(k, w, h, cam({ y: 1.3 }), { person: { z: 7, y: jumpY(q), armUp: q > 0 && q < 1 }, extra: leaves(u, 1) });
  return '120fps \\u00D70.25';
});`,
  },
  {
    assetNumber: 1069,
    techniqueNumber: 63,
    motionPromptId: '038',
    upstreamId: 'camera#14',
    title: '变速曲线 · Speed ramp',
    whySaved: '单镜头内由 ×2.4 快冲丝滑减速至 ×0.25 慢动作腾空，左下角实时速度曲线同步映射倍率变化。',
    useTag: 'editing',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 2.15,
    cellIndex: 13,
    elementCode: `function rampTime(u) {
  const v = x => lerp(2.4, 0.25, eIOs(P(x, 1.2, 1.9)));
  let s = 0; const N = 60;
  for (let i = 0; i < N; i++) { const x = u * (i + 0.5) / N; s += v(x) * u / N; }
  return { s, v: v(u) };
}
CELLS[13] = shot((k, w, h, u) => {
  const uu = Math.min(u, CYC - RESET);
  const draw = (kk, t) => {
    const { s, v } = rampTime(t);
    const x = -6 + s * 2.0, q = P(x, -1.5, 2.5);
    world(kk, w, h, cam({ y: 1.3 }), {
      person: { x, z: 8, walk: s * 9, y: jumpY(q) * 0.9, armUp: q > 0 && q < 1 },
      after: (k2) => {
        const gx = -w / 2 + 26, gy = h / 2 - 22, gw = 120, gh = 40;
        k2.fillStyle = 'rgba(17,21,38,.86)'; rr(k2, gx - 8, gy - gh - 10, gw + 16, gh + 18, 6); k2.fill();
        k2.strokeStyle = C.faint; k2.lineWidth = 1.5; k2.beginPath(); k2.moveTo(gx, gy); k2.lineTo(gx + gw, gy); k2.stroke();
        k2.strokeStyle = C.blue; k2.lineWidth = 2.5; k2.beginPath();
        for (let i = 0; i <= 40; i++) {
          const xx = i / 40 * (CYC - RESET), vv = rampTime(xx).v;
          const X = gx + i / 40 * gw, Y = gy - vv / 2.4 * gh;
          i ? k2.lineTo(X, Y) : k2.moveTo(X, Y);
        }
        k2.stroke();
        const X = gx + t / (CYC - RESET) * gw, Y = gy - v / 2.4 * gh;
        k2.fillStyle = '#69efd0'; k2.beginPath(); k2.arc(X, Y, 5, 0, 7); k2.fill();
      }
    });
    return v;
  };
  const r = P(u, CYC - RESET, CYC); let v = 2.4;
  blend(k, kk => { v = draw(kk, uu); }, kk => draw(kk, 0), eIOs(r));
  return \`\\u00D7\${(r > 0.5 ? 2.4 : v).toFixed(1)}\`;
});`,
  },
  {
    assetNumber: 1070,
    techniqueNumber: 83,
    motionPromptId: '039',
    upstreamId: 'camera#15',
    title: '昼夜延时 · Time-lapse',
    whySaved: '固定机位把十二小时压缩进数秒，太阳划过弧线、流云与人群飞驰、建筑长影随之横扫地面。',
    useTag: 'editing',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 1.9,
    cellIndex: 14,
    elementCode: `CELLS[14] = shot(camCell((k, w, h, p) => {
  const a = lerp(-1.25, 1.25, p);
  const clouds = [[-20 + mod(p * 140, 80) - 10, 18, 90, 2.2], [-50 + mod(p * 140 + 40, 80), 24, 120, 3], [-10 + mod(p * 140 + 20, 80) - 30, 13, 70, 1.6]];
  const ex = [];
  for (let i = 0; i < 7; i++) {
    const ph = mod(p * 6 + i / 7, 1), dir = i % 2 ? 1 : -1;
    ex.push([dir * lerp(-9, 9, ph), 0, 10 + i * 1.3, (kk) => {
      kk.fillStyle = i % 3 ? C.g4 : C.blueM; kk.fillRect(-0.12, 0, 0.24, 0.9); kk.beginPath(); kk.arc(0, 1.05, 0.13, 0, 7); kk.fill();
    }]);
  }
  world(k, w, h, cam({ y: 1.6, pitch: 0.08 }), {
    sun: [Math.sin(a) * 120, Math.cos(a) * 60 - 8, 170], sunCol: '#ffc769', clouds, extra: ex,
    after: (kk, cc) => {
      kk.fillStyle = 'rgba(4,6,16,.55)';
      BLD.slice(0, 6).forEach(([x, bw, bh]) => {
        const L = bh * 0.9;
        const q1 = proj(cc, x - bw / 2, 0, 48), q2 = proj(cc, x + bw / 2, 0, 48);
        const q3 = proj(cc, x + bw / 2 - Math.sin(a) * L, 0, 48 - Math.cos(a) * L * 0.4 - 1);
        const q4 = proj(cc, x - bw / 2 - Math.sin(a) * L, 0, 48 - Math.cos(a) * L * 0.4 - 1);
        kk.beginPath(); kk.moveTo(q1.x, q1.y); kk.lineTo(q2.x, q2.y); kk.lineTo(q3.x, q3.y); kk.lineTo(q4.x, q4.y); kk.fill();
      });
    }
  });
}, p => { const m = Math.round(lerp(6 * 60, 18 * 60, p) / 10) * 10; return \`\${String(Math.floor(m / 60)).padStart(2, '0')}:\${String(m % 60).padStart(2, '0')}\`; }, 0.4, 4.1));`,
  },
  {
    assetNumber: 1071,
    techniqueNumber: 84,
    motionPromptId: '040',
    upstreamId: 'camera#16',
    title: '瞬时定格 · Freeze frame',
    whySaved: '人物跃至最高点瞬间冻结时间 1.4 秒，弹出边框与暂停符号突出定格瞬间，随即恢复播放。',
    useTag: 'editing',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.3,
    cellIndex: 15,
    elementCode: `CELLS[15] = shot((k, w, h, u) => {
  const tj = u < 1.6 ? u : u < 3.0 ? 1.6 : u - 1.4;
  const q = P(tj, 0.6, 2.6);
  const frozen = u >= 1.6 && u < 3.0;
  world(k, w, h, cam({ y: 1.3 }), { person: { z: 7, y: jumpY(q), armUp: q > 0 && q < 1 }, extra: leaves(tj, 1.5) });
  if (frozen) {
    const a = Math.min(1, (u - 1.6) / 0.12, (3.0 - u) / 0.12);
    k.save(); k.globalAlpha = a; k.strokeStyle = C.blue; k.lineWidth = 5; k.strokeRect(2.5, 2.5, w - 5, h - 5);
    k.fillStyle = 'rgba(17,21,38,.88)'; rr(k, w / 2 - 34, h - 58, 68, 40, 8); k.fill();
    k.fillStyle = C.blue; k.fillRect(w / 2 - 12, h - 49, 8, 22); k.fillRect(w / 2 + 4, h - 49, 8, 22); k.restore();
  }
  return frozen ? 'FREEZE' : '';
});`,
  },
  {
    assetNumber: 1072,
    techniqueNumber: 60,
    motionPromptId: '041',
    upstreamId: 'camera#17',
    title: '同框跳切 · Jump cut',
    whySaved: '机位与景别分毫不差，仅让人物位置、动作与时间戳跨段硬跳，紧凑压缩冗长过程。',
    useTag: 'editing',
    accent: '#8983ff',
    cycleSec: 4.7,
    stillU: 2.2,
    cellIndex: 16,
    elementCode: `CELLS[16] = shot((k, w, h, u) => {
  const shots = [[-2.2, 0], [1.4, 1], [-0.4, 0], [2.4, 1], [0.6, 0]];
  const times = ['10:02', '10:17', '10:41', '11:06', '11:30'];
  const i = Math.min(4, Math.floor(u / (CYC / 5)));
  const [x, arm] = shots[i];
  world(k, w, h, cam({ y: 1.4 }), { person: { x, z: 7, armUp: !!arm } });
  return times[i];
});`,
  },
  {
    assetNumber: 1073,
    techniqueNumber: 59,
    motionPromptId: '042',
    upstreamId: 'camera#18',
    title: '圆球接日 · Match cut',
    whySaved: '抛向高空的圆球与下一场景太阳重合于同一画面坐标与半径，借几何一致性自然衔接两幕。',
    useTag: 'editing',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 2.28,
    cellIndex: 17,
    elementCode: `CELLS[17] = shot((k, w, h, u) => {
  const cut = 2.3, BX = 120, BY = -46, BR = 17;
  if (u < cut) {
    const q = eOut(P(u, 0.5, cut));
    world(k, w, h, cam({ y: 1.4 }), {
      person: { x: -1.2, z: 7, armUp: q > 0.05 }, sun: null,
      after: (kk, cc) => {
        const s = proj(cc, -1.2, 2.3, 7);
        const x = lerp(s.x, BX, q), y = lerp(s.y, BY, q) - Math.sin(q * Math.PI) * 30, r = lerp(5, BR, q);
        kk.fillStyle = '#ffc769'; kk.beginPath(); kk.arc(x, y, r, 0, 7); kk.fill();
      }
    });
  } else {
    const q = P(u, cut, CYC);
    world(k, w, h, cam({ y: 1.2 }), {
      buildings: false, sun: null, trees: true,
      after: (kk) => { kk.fillStyle = '#ffc769'; kk.beginPath(); kk.arc(BX, BY + q * 14, BR, 0, 7); kk.fill(); }
    });
  }
  const g = Math.max(0, 1 - Math.abs(u - cut) / 0.7);
  if (g > 0) {
    k.save(); k.translate(w / 2, h / 2); k.globalAlpha = g; k.strokeStyle = '#69efd0'; k.lineWidth = 2; k.setLineDash([5, 4]);
    k.beginPath(); k.arc(BX, BY + (u > cut ? P(u, cut, CYC) * 14 : 0), BR + 9, 0, 7); k.stroke(); k.restore();
  }
  return u < cut ? 'SHOT 1' : 'SHOT 2';
});`,
  },
  {
    assetNumber: 1074,
    techniqueNumber: 61,
    motionPromptId: '043',
    upstreamId: 'camera#19',
    title: '极速甩镜 · Whip pan',
    whySaved: '九帧运动模糊叠合高速横甩，借横向动态拖影隐藏 A/B 两个完整场景之间的硬切并稳稳刹停。',
    useTag: 'editing',
    accent: '#ff816c',
    cycleSec: 9.4,
    stillU: 2.08,
    cellIndex: 18,
    elementCode: `CELLS[18] = shot(abCell((k, w, h, u, A, B) => {
  const t0 = 1.7, t1 = 2.5;
  const at = (kk, s) => {
    if (s < 0.5) world(kk, w, h, cam({ y: 1.4, yaw: eIOs(s * 2) * 0.45 }), A === sceneA ? { person: { x: -0.6, z: 7 } } : SB);
    else world(kk, w, h, cam({ y: 1.4, yaw: -(1 - eIOs((s - 0.5) * 2)) * 0.45 }), B === sceneA ? { person: { x: -0.6, z: 7 } } : SB);
  };
  if (u < t0) return A(k, w, h);
  if (u > t1) return B(k, w, h);
  const s = P(u, t0, t1), ds = 1 / FPS / (t1 - t0);
  mblur(k, at, clamp(s - ds * 1.6), clamp(s + ds * 1.6), 9);
}));`,
  },
  {
    assetNumber: 1075,
    techniqueNumber: 85,
    motionPromptId: '044',
    upstreamId: 'camera#20',
    title: '双景叠化 · Cross dissolve',
    whySaved: '人物郊野场景与都市汽车场景逐帧等量叠化交融，柔和过渡空间切换与时间流逝。',
    useTag: 'editing',
    accent: '#8983ff',
    cycleSec: 9.4,
    stillU: 2.25,
    cellIndex: 19,
    elementCode: `CELLS[19] = shot(abCell((k, w, h, u, A, B) => blend(k, kk => A(kk, w, h), kk => B(kk, w, h), eIOs(P(u, 1.5, 3.0)))));`,
  },
  {
    assetNumber: 1076,
    techniqueNumber: 86,
    motionPromptId: '045',
    upstreamId: 'camera#21',
    title: '横向划像 · Wipe',
    whySaved: '一条清晰亮线自左向右横扫画幅，在分界线两侧同时展示旧场景与推进的新场景。',
    useTag: 'editing',
    accent: '#69efd0',
    cycleSec: 9.4,
    stillU: 2.25,
    cellIndex: 20,
    elementCode: `CELLS[20] = shot(abCell((k, w, h, u, A, B) => {
  const p = eIO(P(u, 1.7, 2.8)), ex = p * (w + 8) - 4;
  A(k, w, h);
  if (p > 0) {
    k.save(); k.beginPath(); k.rect(0, 0, ex, h); k.clip();
    k.fillStyle = C.card; k.fillRect(0, 0, w, h);
    B(k, w, h); k.restore();
  }
  if (p > 0 && p < 1) { k.fillStyle = C.blue; k.fillRect(ex - 2, 0, 4, h); }
}));`,
  },
  {
    assetNumber: 1077,
    techniqueNumber: 64,
    motionPromptId: '046',
    upstreamId: 'camera#22',
    title: '静动突切 · Smash cut',
    whySaved: '安睡飘出 z 字的静谧远景零过渡硬切至大特写呐喊与满格音量柱，借情绪和音量剧烈反差制造冲击。',
    useTag: 'editing',
    accent: '#ff816c',
    cycleSec: 4.7,
    stillU: 2.7,
    cellIndex: 21,
    elementCode: `function meter(k, w, h, lv) {
  const x = 24, y = h - 22, n = 8;
  for (let i = 0; i < n; i++) {
    k.fillStyle = (i + 0.5) / n < lv ? C.blue : C.g2;
    k.fillRect(x + i * 9, y - 6 - i * 2.2, 6, 6 + i * 2.2);
  }
}
CELLS[21] = shot((k, w, h, u) => {
  const cut = 2.4, r = P(u, CYC - RESET, CYC);
  const quiet = (kk, uu) => {
    world(kk, w, h, cam({ y: 1.2 }), {
      buildings: false, sun: [24, 26, 170], sunCol: '#4f5b9e',
      extra: [[0.4, 0, 7, (k2) => {
        k2.fillStyle = C.blue; rr(k2, -0.8, 0, 1.6, 0.34, 0.15); k2.fill();
        k2.beginPath(); k2.arc(-0.95, 0.24, 0.17, 0, 7); k2.fill();
      }]],
      after: (k2, cc) => {
        const p0 = proj(cc, -0.6, 1.0, 7);
        for (let i = 0; i < 3; i++) {
          const ph = mod(uu * 0.35 + i / 3, 1);
          k2.globalAlpha = Math.sin(ph * Math.PI) * 0.85;
          txt(k2, 'z', p0.x - 10 - ph * 20 - i * 4, p0.y - ph * 50, \`600 \${16 + i * 4}px \${EN}\`, '#69efd0', 'center', 'middle');
        }
        k2.globalAlpha = 1;
      }
    });
    meter(kk, w, h, 0.08 + 0.04 * Math.sin(uu * 5));
  };
  const loud = (kk, uu) => {
    const T = uu * 40;
    const c = cam({ y: 1.25, f: F0 * 2.6, roll: -0.12 + Math.sin(T) * 0.03, yaw: Math.sin(T * 1.3) * 0.006 });
    world(kk, w, h, c, {
      buildings: false, trees: false, mountains: false, grid: true, sun: null,
      person: { x: 0, z: 7, armUp: true, walk: 0.6 },
      after: (k2) => {
        k2.strokeStyle = '#ffc769'; k2.lineWidth = 3.5;
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * Math.PI * 2 + 0.1, r0 = 92 + (i % 3) * 14;
          k2.beginPath(); k2.moveTo(Math.cos(a) * r0 * 1.7, Math.sin(a) * r0);
          k2.lineTo(Math.cos(a) * 500, Math.sin(a) * 300); k2.stroke();
        }
      }
    });
    meter(kk, w, h, 0.85 + 0.15 * Math.sin(uu * 31));
  };
  if (u < cut) quiet(k, u);
  else blend(k, kk => loud(kk, u), kk => quiet(kk, 0), eIOs(r));
  return u < cut || r > 0.5 ? '\\u266A QUIET' : '\\u266A LOUD!';
});`,
  },
  {
    assetNumber: 1078,
    techniqueNumber: 65,
    primaryDemo: true,
    motionPromptId: '047',
    upstreamId: 'camera#23',
    title: '先声后画 · J-cut',
    whySaved: '上半屏展示实时 3D 镜头切换，下半双轨时间轴直观标出 B 幕音频早于画面率先入画的声画桥接。',
    useTag: 'editing',
    accent: '#69efd0',
    cycleSec: 4.7,
    stillU: 2.05,
    cellIndex: 22,
    elementCode: `function splitCell(lead) {
  return (k, w, h, u) => {
    const vh = Math.max(126, Math.round(h * 0.63));
    const p = clamp((u - 0.4) / 3.6);
    const r = P(u, CYC - RESET, CYC);
    const X0 = 76, X1 = w - 22, cutV = 0.55, cutA = cutV - lead;
    const draw = (kk, pos) => {
      kk.save(); kk.beginPath(); kk.rect(0, 0, w, vh); kk.clip();
      (pos < cutV ? sceneA : sceneB)(kk, w, vh, { cam: { pitch: pos < cutV ? -0.13 : -0.06 } });
      const aB = pos >= cutA, lab = aB ? '\\u266A AUDIO B' : '\\u266A AUDIO A', f = \`700 13px \${MONO}\`;
      const bw = tw(kk, lab, f) + 22;
      kk.fillStyle = aB ? '#69efd0' : '#3a4270'; rr(kk, w - 36 - bw, vh - 36, bw, 24, 12); kk.fill();
      txt(kk, lab, w - 36 - bw / 2, vh - 23.5, f, aB ? '#111526' : '#f5f4ff', 'center', 'middle');
      const sl = pos < cutV ? 'VIDEO A' : 'VIDEO B', vw2 = tw(kk, sl, f) + 20;
      kk.fillStyle = 'rgba(17,21,38,.88)'; rr(kk, 36, vh - 36, vw2, 24, 12); kk.fill();
      txt(kk, sl, 36 + vw2 / 2, vh - 23.5, f, '#f5f4ff', 'center', 'middle');
      kk.restore();
      kk.fillStyle = '#141930'; kk.fillRect(0, vh, w, h - vh);
      kk.strokeStyle = C.border; kk.lineWidth = 1.5; kk.beginPath(); kk.moveTo(0, vh + 0.5); kk.lineTo(w, vh + 0.5); kk.stroke();
      const th = Math.min(24, Math.max(18, Math.floor((h - vh - 28) / 2)));
      const gap = Math.min(10, Math.max(6, Math.floor((h - vh - th * 2) / 3)));
      const yV = vh + Math.max(10, Math.floor((h - vh - (th * 2 + gap)) / 2)), yA = yV + th + gap;
      const xAt = q => lerp(X0, X1, q);
      [['VIDEO', yV, cutV], ['AUDIO', yA, cutA]].forEach(([name, y, cut]) => {
        txt(kk, name, 16, y + th / 2 + 0.5, \`600 12px \${MONO}\`, name === 'AUDIO' ? '#69efd0' : C.sub, 'left', 'middle');
        kk.fillStyle = '#2d3766'; rr(kk, X0, y, xAt(cut) - X0 - 2, th, 5); kk.fill();
        kk.fillStyle = name === 'AUDIO' ? '#69efd0' : C.blueM; rr(kk, xAt(cut) + 2, y, X1 - xAt(cut) - 2, th, 5); kk.fill();
        txt(kk, 'A', X0 + 9, y + th / 2 + 0.5, \`700 12px \${EN}\`, '#c5cbe8', 'left', 'middle');
        txt(kk, 'B', xAt(cut) + 10, y + th / 2 + 0.5, \`700 12px \${EN}\`, name === 'AUDIO' ? '#111526' : '#ffffff', 'left', 'middle');
        if (name === 'AUDIO') {
          kk.strokeStyle = 'rgba(17,21,38,.55)'; kk.lineWidth = 1.6; kk.beginPath();
          for (let x = X0 + 24; x < X1 - 6; x += 5) {
            if (x < X0 + 24 || (x > xAt(cut) - 4 && x < xAt(cut) + 24)) continue;
            const amp = 2.5 + (th * 0.25) * Math.abs(Math.sin(x * 0.37) * Math.cos(x * 0.11));
            kk.moveTo(x, y + th / 2 - amp); kk.lineTo(x, y + th / 2 + amp);
          }
          kk.stroke();
        }
      });
      const a1 = xAt(Math.min(cutA, cutV)), a2 = xAt(Math.max(cutA, cutV));
      kk.fillStyle = 'rgba(105,239,208,.14)'; kk.fillRect(a1, yV - 4, a2 - a1, th * 2 + gap + 8);
      kk.strokeStyle = '#69efd0'; kk.lineWidth = 1.5; kk.setLineDash([4, 3]); kk.beginPath();
      kk.moveTo(a1, yV - 4); kk.lineTo(a1, yA + th + 4); kk.moveTo(a2, yV - 4); kk.lineTo(a2, yA + th + 4); kk.stroke(); kk.setLineDash([]);
      const hx = xAt(pos); kk.fillStyle = '#ffc769'; kk.fillRect(hx - 1.5, yV - 6, 3, th * 2 + gap + 12);
      kk.beginPath(); kk.moveTo(hx - 5, yV - 8); kk.lineTo(hx + 5, yV - 8); kk.lineTo(hx, yV - 2); kk.fill();
    };
    blend(k, kk => draw(kk, p), kk => draw(kk, 0), eIOs(r));
    return null;
  };
}
CELLS[22] = shot(splitCell(0.2), h => Math.max(126, Math.round(h * 0.63)));`,
  },
  {
    assetNumber: 1079,
    techniqueNumber: 65,
    primaryDemo: false,
    motionPromptId: '048',
    upstreamId: 'camera#24',
    title: '声延画切 · L-cut',
    whySaved: '上半屏画面已提前切入 B 幕城市汽车，下半双轨时间轴标出 A 幕原声持续延留收尾的 L 形错位。',
    useTag: 'editing',
    accent: '#ffc769',
    cycleSec: 4.7,
    stillU: 2.75,
    cellIndex: 23,
    elementCode: `function splitCell(lead) {
  return (k, w, h, u) => {
    const vh = Math.max(126, Math.round(h * 0.63));
    const p = clamp((u - 0.4) / 3.6);
    const r = P(u, CYC - RESET, CYC);
    const X0 = 76, X1 = w - 22, cutV = 0.55, cutA = cutV - lead;
    const draw = (kk, pos) => {
      kk.save(); kk.beginPath(); kk.rect(0, 0, w, vh); kk.clip();
      (pos < cutV ? sceneA : sceneB)(kk, w, vh, { cam: { pitch: pos < cutV ? -0.13 : -0.06 } });
      const aB = pos >= cutA, lab = aB ? '\\u266A AUDIO B' : '\\u266A AUDIO A', f = \`700 13px \${MONO}\`;
      const bw = tw(kk, lab, f) + 22;
      kk.fillStyle = aB ? '#69efd0' : '#ffc769'; rr(kk, w - 36 - bw, vh - 36, bw, 24, 12); kk.fill();
      txt(kk, lab, w - 36 - bw / 2, vh - 23.5, f, '#111526', 'center', 'middle');
      const sl = pos < cutV ? 'VIDEO A' : 'VIDEO B', vw2 = tw(kk, sl, f) + 20;
      kk.fillStyle = 'rgba(17,21,38,.88)'; rr(kk, 36, vh - 36, vw2, 24, 12); kk.fill();
      txt(kk, sl, 36 + vw2 / 2, vh - 23.5, f, '#f5f4ff', 'center', 'middle');
      kk.restore();
      kk.fillStyle = '#141930'; kk.fillRect(0, vh, w, h - vh);
      kk.strokeStyle = C.border; kk.lineWidth = 1.5; kk.beginPath(); kk.moveTo(0, vh + 0.5); kk.lineTo(w, vh + 0.5); kk.stroke();
      const th = Math.min(24, Math.max(18, Math.floor((h - vh - 28) / 2)));
      const gap = Math.min(10, Math.max(6, Math.floor((h - vh - th * 2) / 3)));
      const yV = vh + Math.max(10, Math.floor((h - vh - (th * 2 + gap)) / 2)), yA = yV + th + gap;
      const xAt = q => lerp(X0, X1, q);
      [['VIDEO', yV, cutV], ['AUDIO', yA, cutA]].forEach(([name, y, cut]) => {
        txt(kk, name, 16, y + th / 2 + 0.5, \`600 12px \${MONO}\`, name === 'AUDIO' ? '#ffc769' : C.sub, 'left', 'middle');
        kk.fillStyle = name === 'AUDIO' ? '#ffc769' : '#2d3766'; rr(kk, X0, y, xAt(cut) - X0 - 2, th, 5); kk.fill();
        kk.fillStyle = name === 'AUDIO' ? '#69efd0' : C.blueM; rr(kk, xAt(cut) + 2, y, X1 - xAt(cut) - 2, th, 5); kk.fill();
        txt(kk, 'A', X0 + 9, y + th / 2 + 0.5, \`700 12px \${EN}\`, name === 'AUDIO' ? '#111526' : '#c5cbe8', 'left', 'middle');
        txt(kk, 'B', xAt(cut) + 10, y + th / 2 + 0.5, \`700 12px \${EN}\`, name === 'AUDIO' ? '#111526' : '#ffffff', 'left', 'middle');
        if (name === 'AUDIO') {
          kk.strokeStyle = 'rgba(17,21,38,.55)'; kk.lineWidth = 1.6; kk.beginPath();
          for (let x = X0 + 24; x < X1 - 6; x += 5) {
            if (x < X0 + 24 || (x > xAt(cut) - 4 && x < xAt(cut) + 24)) continue;
            const amp = 2.5 + (th * 0.25) * Math.abs(Math.sin(x * 0.37) * Math.cos(x * 0.11));
            kk.moveTo(x, y + th / 2 - amp); kk.lineTo(x, y + th / 2 + amp);
          }
          kk.stroke();
        }
      });
      const a1 = xAt(Math.min(cutA, cutV)), a2 = xAt(Math.max(cutA, cutV));
      kk.fillStyle = 'rgba(255,199,105,.16)'; kk.fillRect(a1, yV - 4, a2 - a1, th * 2 + gap + 8);
      kk.strokeStyle = '#ffc769'; kk.lineWidth = 1.5; kk.setLineDash([4, 3]); kk.beginPath();
      kk.moveTo(a1, yV - 4); kk.lineTo(a1, yA + th + 4); kk.moveTo(a2, yV - 4); kk.lineTo(a2, yA + th + 4); kk.stroke(); kk.setLineDash([]);
      const hx = xAt(pos); kk.fillStyle = '#ffffff'; kk.fillRect(hx - 1.5, yV - 6, 3, th * 2 + gap + 12);
      kk.beginPath(); kk.moveTo(hx - 5, yV - 8); kk.lineTo(hx + 5, yV - 8); kk.lineTo(hx, yV - 2); kk.fill();
    };
    blend(k, kk => draw(kk, p), kk => draw(kk, 0), eIOs(r));
    return null;
  };
}
CELLS[23] = shot(splitCell(-0.2), h => Math.max(126, Math.round(h * 0.63)));`,
  },
] as const

export const CAMERA_DEMOS: SeedMotionDemo[] = ITEMS.map(item =>
  buildPackDemo({
    ...item,
    pack: 'camera',
    width: 539,
    height: 208,
    fit: 'native',
    surfaceTone: 'dark',
    kitCode: CAMERA_KIT,
  }),
)
