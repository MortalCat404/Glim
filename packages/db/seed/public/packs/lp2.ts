// Motion Prompt pack "lp2" · MIT License — Copyright (c) 2026 Shohei Ohtaki
// Localized to English canvas labels and adapted for Glim's full-bleed React/Canvas sandbox.
import { buildPackDemo, type SeedMotionDemo } from './stage.js'

const KIT = "const CW = 511, CH = 168;\nconst CYC = 4.7;\nconst LOOP = CYC * 2;\nconst C = {\n    desk: \"#E7EAF0\",\n    win: \"#FFFFFF\",\n    bar: \"#F3F5F8\",\n    rule: \"#E2E6ED\",\n    ink: \"#1C2333\",\n    sub: \"#7D879B\",\n    faint: \"#DCE1EA\",\n    soft: \"#F3F5F9\",\n    skel: \"#E4E8EF\",\n    acc: '#D43F15',\n    accL: \"#FFE5DB\",\n    blue: \"#3B64E8\",\n    blueL: \"#E1E8FF\"\n};\nconst JP = \"system-ui,-apple-system,\\\"Segoe UI\\\",\\\"Helvetica Neue\\\",sans-serif\";\nconst EN = \"\\\"Avenir Next\\\", \\\"Helvetica Neue\\\", system-ui, sans-serif\";\nconst clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));\nconst lerp = (a, b, x) => a + (b - a) * x;\nconst P = (t, a, b) => clamp((t - a) / (b - a));\nconst eIO = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;\nconst eIOs = x => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;\nconst eOut = x => 1 - Math.pow(1 - x, 3);\nconst eIn = x => x * x * x;\nconst mod = (a, n) => ((a % n) + n) % n;\nconst snapU = u => mod(Math.round(u * 1000000) / 1000000, CYC);\nconst eEl = x => x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x - 0.075) * 2 * Math.PI / 0.3) + 1;\nfunction rr(k, x, y, w, h, r) { k.beginPath(); k.roundRect(x, y, w, h, r); }\nfunction txt(k, s, x, y, font, col, align = \"left\", base = \"alphabetic\", ls = \"0px\") {\n    k.font = font;\n    k.fillStyle = col;\n    k.textAlign = align;\n    k.textBaseline = base;\n    k.letterSpacing = ls;\n    k.fillText(s, x, y);\n    k.letterSpacing = \"0px\";\n}\nfunction steps(keys, u) {\n    u = mod(u, CYC);\n    if (u <= keys[0][0])\n        return keys[0][1];\n    for (let i = 1; i < keys.length; i++)\n        if (u < keys[i][0]) {\n            const [t0, a] = keys[i - 1], [t1, b] = keys[i];\n            return lerp(a, b, eIO((u - t0) / (t1 - t0)));\n        }\n    return keys[keys.length - 1][1];\n}\nfunction path(keys, u) {\n    u = mod(u, CYC);\n    if (u <= keys[0][0])\n        return [keys[0][1], keys[0][2]];\n    for (let i = 1; i < keys.length; i++)\n        if (u < keys[i][0]) {\n            const a = keys[i - 1], b = keys[i], f = eIO((u - a[0]) / (b[0] - a[0]));\n            return [lerp(a[1], b[1], f), lerp(a[2], b[2], f)];\n        }\n    const l = keys[keys.length - 1];\n    return [l[1], l[2]];\n}\nfunction trans(on, u, dur, ease = eOut) {\n    const s = on(u);\n    for (let i = 0, t = u; i < 600; i++, t -= 1 / 120)\n        if (on(t - 1 / 120) !== s) {\n            const q = ease(P(u, t, t + dur));\n            return s ? q : 1 - q;\n        }\n    return s ? 1 : 0;\n}\nconst WIN = { x: 0, y: 0, w: 511, h: 168, r: 0, bar: 0 };\nconst VW = WIN.w, VH = WIN.h - WIN.bar;\nfunction frame(k) {\n    k.fillStyle = C.win;\n    k.fillRect(0, 0, CW, CH);\n}\nfunction view(k, fn, bg = '#fff') {\n    k.save();\n    k.beginPath();\n    k.rect(0, 0, VW, VH);\n    k.clip();\n    k.fillStyle = bg;\n    k.fillRect(0, 0, VW, VH);\n    fn();\n    k.restore();\n}\nfunction sbar(k, pos, ratio = 0.42) { const th = (VH - 8) * ratio; k.fillStyle = \"rgba(28,35,51,.38)\"; rr(k, VW - 9, 4 + (VH - 8 - th) * clamp(pos), 5, th, 2.5); k.fill(); }\nfunction bars(k, x, y, w, n, col = C.faint, hh = 6, gap = 11, last = 0.62) {\n    k.fillStyle = col;\n    for (let i = 0; i < n; i++) {\n        rr(k, x, y + i * gap, i === n - 1 && n > 1 ? w * last : w, hh, hh / 2);\n        k.fill();\n    }\n}\nconst PICS = [\n    { sky: [\"#A9C0FF\", \"#E4EBFF\"], sun: \"#FF5A2C\", sx: 0.74, sy: 0.32, m1: \"#7D9AF4\", m2: \"#4B6BDB\" },\n    { sky: [\"#FFC7B2\", \"#FFEDE5\"], sun: \"#FFFFFF\", sx: 0.28, sy: 0.34, m1: \"#F4977A\", m2: \"#DD5F3B\" },\n    { sky: [\"#3A4884\", \"#7484CC\"], sun: \"#FFE5DB\", sx: 0.6, sy: 0.3, m1: \"#2B3770\", m2: \"#1C2349\" }\n];\nconst M1 = [[0, 0.62], [0.22, 0.4], [0.42, 0.56], [0.66, 0.3], [0.86, 0.5], [1, 0.42]], M2 = [[0, 0.8], [0.28, 0.6], [0.5, 0.76], [0.76, 0.58], [1, 0.74]];\nfunction mount(k, w, h, pts, col, flip) { k.fillStyle = col; k.beginPath(); k.moveTo(flip ? w : 0, h + 1); pts.forEach(([a, b]) => k.lineTo((flip ? 1 - a : a) * w, b * h)); k.lineTo(flip ? 0 : w, h + 1); k.closePath(); k.fill(); }\nfunction pic(k, x, y, w, h, v = 0, r = 6, z = 1) {\n    const p = PICS[v % PICS.length];\n    k.save();\n    rr(k, x, y, w, h, r);\n    k.clip();\n    k.translate(x + w / 2, y + h / 2);\n    k.scale(z, z);\n    k.translate(-w / 2, -h / 2);\n    const g = k.createLinearGradient(0, 0, 0, h);\n    g.addColorStop(0, p.sky[0]);\n    g.addColorStop(1, p.sky[1]);\n    k.fillStyle = g;\n    k.fillRect(-1, -1, w + 2, h + 2);\n    k.fillStyle = p.sun;\n    k.beginPath();\n    k.arc(w * p.sx, h * p.sy, Math.min(w, h) * 0.13, 0, 7);\n    k.fill();\n    mount(k, w, h, M1, p.m1, v % 2);\n    mount(k, w, h, M2, p.m2, (v + 1) % 2);\n    k.restore();\n}\nfunction btn(k, x, y, w, h, label, col = C.acc, tcol = \"#fff\", fs = 12) {\n    k.fillStyle = col;\n    rr(k, x, y, w, h, h / 2);\n    k.fill();\n    txt(k, label, x + w / 2, y + h / 2 + 0.5, `700 ${fs}px ${JP}`, tcol, \"center\", \"middle\");\n}\nfunction logo(k, x, y, col = C.ink) { k.fillStyle = C.acc; rr(k, x, y - 7, 14, 14, 4); k.fill(); txt(k, \"SAMPLE\", x + 20, y + 0.5, `800 12px ${EN}`, col, \"left\", \"middle\", \"1px\"); }\nconst NAVX = [222, 294, 358];\nfunction header(k, y, active = -1) {\n    k.fillStyle = \"#fff\";\n    k.fillRect(0, y, VW, 34);\n    k.fillStyle = C.rule;\n    k.fillRect(0, y + 33, VW, 1);\n    logo(k, 18, y + 17);\n    [\"Features\", \"Pricing\", \"FAQ\"].forEach((s, i) => txt(k, s, NAVX[i], y + 17.5, `600 12px ${JP}`, active === i ? C.acc : C.ink, \"left\", \"middle\"));\n    btn(k, 414, y + 7, 82, 20, 'Try free', C.acc, '#fff', 10.5);\n}\nfunction cursor(k, x, y, press = 0) {\n    const s = 1.2 * (1 - 0.12 * press);\n    k.save();\n    k.translate(x, y);\n    k.scale(s, s);\n    k.beginPath();\n    [[0, 0], [0, 16.5], [4.2, 12.6], [7, 19], [9.8, 17.8], [7.1, 11.6], [12.6, 11.6]].forEach(([a, b], i) => i ? k.lineTo(a, b) : k.moveTo(a, b));\n    k.closePath();\n    k.lineJoin = \"round\";\n    k.lineWidth = 1.6;\n    k.strokeStyle = \"#fff\";\n    k.fillStyle = C.ink;\n    k.fill();\n    k.stroke();\n    k.restore();\n}\nfunction click(k, x, y, u, times) {\n    let press = 0;\n    for (const tc of times) {\n        const d = mod(u - tc + 0.1, CYC) - 0.1;\n        if (d > -0.1 && d < 0.12)\n            press = Math.max(press, 1 - Math.abs(d - 0.01) / 0.11);\n        if (d >= 0 && d < 0.35) {\n            const q = d / 0.35;\n            k.strokeStyle = `rgba(28,35,51,${0.45 * (1 - q)})`;\n            k.lineWidth = 2;\n            k.beginPath();\n            k.arc(x, y, 5 + 13 * eOut(q), 0, 7);\n            k.stroke();\n        }\n    }\n    cursor(k, x, y, clamp(press));\n}\nfunction spinner(k, x, y, r, u, col = C.acc) {\n    const a = u / 0.8 * Math.PI * 2;\n    k.lineCap = \"round\";\n    k.lineWidth = r * 0.28;\n    k.strokeStyle = C.faint;\n    k.beginPath();\n    k.arc(x, y, r, 0, 7);\n    k.stroke();\n    k.strokeStyle = col;\n    k.beginPath();\n    k.arc(x, y, r, a, a + Math.PI * 0.6);\n    k.stroke();\n    k.lineCap = \"butt\";\n}\nfunction enteredAt(sy, top, line, u) {\n    const dt = 1 / 120, y = t => top - sy(t);\n    if (y(u) >= VH)\n        return null;\n    for (let t = u; t > u - CYC; t -= dt) {\n        const a = y(t), b = y(t - dt);\n        if (a >= VH)\n            return null;\n        if (a < line && b >= line)\n            return t - dt + dt * (b - line) / (b - a);\n    }\n    return y(u) < line ? -1000000000 : null;\n}\nfunction hex(c) { if (c[0] === \"r\")\n    return c.match(/\\d+/g).slice(0, 3).map(Number); return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }\nfunction mix(a, b, t) { const A = hex(a), B = hex(b); return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`; }\nfunction heartPath(k, s) { k.beginPath(); k.moveTo(0, s * 0.92); k.bezierCurveTo(-s * 1.75, -s * 0.12, -s * 0.85, -s * 1.2, 0, -s * 0.42); k.bezierCurveTo(s * 0.85, -s * 1.2, s * 1.75, -s * 0.12, 0, s * 0.92); k.closePath(); }\nfunction check(k, x, y, s, col, lw, f = 1) {\n    const pts = [[-0.5, 0.02], [-0.14, 0.38], [0.52, -0.34]], L1 = Math.hypot(0.36, 0.36), L2 = Math.hypot(0.66, 0.72), L = (L1 + L2) * clamp(f);\n    k.save();\n    k.translate(x, y);\n    k.strokeStyle = col;\n    k.lineWidth = lw;\n    k.lineCap = \"round\";\n    k.lineJoin = \"round\";\n    k.beginPath();\n    k.moveTo(pts[0][0] * s, pts[0][1] * s);\n    if (L <= L1) {\n        const q = L / L1;\n        k.lineTo(lerp(pts[0][0], pts[1][0], q) * s, lerp(pts[0][1], pts[1][1], q) * s);\n    }\n    else {\n        const q = (L - L1) / L2;\n        k.lineTo(pts[1][0] * s, pts[1][1] * s);\n        k.lineTo(lerp(pts[1][0], pts[2][0], q) * s, lerp(pts[1][1], pts[2][1], q) * s);\n    }\n    if (L > 0)\n        k.stroke();\n    k.restore();\n}\nfunction lastSwitch(on, u) { const s = on(u); for (let i = 0, t = u; i < 600; i++, t -= 1 / 120)\n    if (on(t - 1 / 120) !== s)\n        return t; return null; }\nconst GREEN = \"#1E9E5A\", RED = \"#E5383B\", HEART = \"#F23D5C\";\nconst CELLS = [];"

const ITEMS = [
  {
    "assetNumber": 1171,
    "techniqueNumber": 161,
    "motionPromptId": "145",
    "upstreamId": "lp2#01",
    "title": "滚动时间轴 · Timeline on scroll",
    "whySaved": "纵向主干随页面滚动一路向下生长，触及各年份圆点时顺次点亮并浮现历程节点。",
    "useTag": "interaction",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "stillU": 1.15,
    "cellIndex": 0,
    "elementCode": "CELLS[0] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const y = steps([[0.3, 0], [2.3, 190], [3, 190], [4.3, 0]], u);\n    const ROWS = [[72, \"2018\", \"Founded\"], [126, \"2020\", \"First studio\"], [180, \"2022\", \"10k members\"], [234, \"2024\", \"App launch\"], [288, \"2026\", \"Global\"]];\n    const LX = 168, L = y + 126;\n    view(k, () => {\n        k.save();\n        k.translate(0, -y);\n        txt(k, \"HISTORY\", 34, 34, `800 11px ${EN}`, C.acc, \"left\", \"alphabetic\", \"2px\");\n        txt(k, \"Timeline\", 34, 60, `800 20px ${JP}`, C.ink);\n        pic(k, 34, 76, 100, 62, 0, 6);\n        bars(k, 34, 148, 90, 2);\n        k.fillStyle = C.faint;\n        rr(k, LX - 1.5, 52, 3, 248, 1.5);\n        k.fill();\n        k.fillStyle = C.acc;\n        rr(k, LX - 1.5, 52, 3, clamp(L - 52, 0, 248), 1.5);\n        k.fill();\n        for (const [iy, yr, lab] of ROWS) {\n            const q = eOut(clamp((L - iy) / 22));\n            k.fillStyle = \"#fff\";\n            k.beginPath();\n            k.arc(LX, iy, 7.5, 0, 7);\n            k.fill();\n            k.lineWidth = 2.5;\n            k.strokeStyle = q > 0 ? C.acc : C.faint;\n            k.stroke();\n            if (q > 0) {\n                k.fillStyle = C.acc;\n                k.beginPath();\n                k.arc(LX, iy, 4 * q, 0, 7);\n                k.fill();\n            }\n            k.save();\n            k.globalAlpha = q;\n            k.translate(16 * (1 - q), 0);\n            txt(k, yr, LX + 22, iy + 6, `800 18px ${EN}`, C.acc);\n            txt(k, lab, LX + 82, iy + 5, `700 15px ${JP}`, C.ink);\n            bars(k, LX + 82, iy + 15, 190, 1, C.faint, 5);\n            k.restore();\n        }\n        k.restore();\n        sbar(k, y / 190, 0.45);\n    });\n};"
  },
  {
    "assetNumber": 1172,
    "techniqueNumber": 162,
    "motionPromptId": "146",
    "upstreamId": "lp2#02",
    "title": "滚动逐字显现 · Scroll text reveal",
    "whySaved": "整段理念宣言初始呈浅灰底字，随用户向下滚动逐字逐词加深点亮，引导放慢细读。",
    "useTag": "interaction",
    "accent": "#69efd0",
    "cycleSec": 4.7,
    "stillU": 1.45,
    "cellIndex": 1,
    "elementCode": "CELLS[1] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const p = steps([[0.3, 0], [2.6, 1], [3.2, 1], [4.4, 0]], u), y = p * 40;\n    const LINES = [\"Small daily details\", \"quietly reshape\", \"the whole craft.\"], F = `800 27px ${JP}`;\n    const total = LINES.join(\"\").length;\n    view(k, () => {\n        k.save();\n        k.translate(0, -y);\n        txt(k, \"ABOUT US\", 40, 34, `800 11px ${EN}`, C.acc, \"left\", \"alphabetic\", \"2px\");\n        let n = 0;\n        LINES.forEach((s, li) => {\n            let x = 40;\n            k.font = F;\n            for (const ch of s) {\n                const f = clamp(p * (total + 2) - n);\n                txt(k, ch, x, 72 + li * 38, F, mix(\"#D6DBE4\", C.ink, f));\n                k.font = F;\n                x += k.measureText(ch).width;\n                n++;\n            }\n        });\n        bars(k, 40, 168, 300, 3, C.faint, 6, 12, 0.7);\n        k.restore();\n        sbar(k, p, 0.55);\n    });\n};"
  },
  {
    "assetNumber": 1173,
    "techniqueNumber": 163,
    "motionPromptId": "147",
    "upstreamId": "lp2#03",
    "title": "堆叠卡片 · Stacking cards",
    "whySaved": "纵向滚动时后一张大卡片从底部升起压在前卡之上，顶部依次错开露边如整齐索引卡。",
    "useTag": "interaction",
    "accent": "#ff816c",
    "cycleSec": 4.7,
    "cellIndex": 2,
    "elementCode": "CELLS[2] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const s = steps([[0.3, 0], [1.1, 1], [1.6, 1], [2.4, 2], [3.2, 2], [4.4, 0]], u);\n    const CARDS = [[C.blueL, C.ink, C.acc, \"01\", \"Plan\", 0], [C.ink, \"#fff\", C.acc, \"02\", \"Build\", 2], [C.acc, \"#fff\", \"#fff\", \"03\", \"Ship\", 1]];\n    const X = 70, CWD = 371, CHT = 124, STEP = 170;\n    view(k, () => {\n        k.fillStyle = C.soft;\n        k.fillRect(0, 0, VW, VH);\n        CARDS.forEach(([bg, fg, nc, no, ttl, pv], i) => {\n            const top = Math.max(14 + i * 12, 16 + i * STEP - s * STEP);\n            const cov = clamp(s - i), sc = 1 - 0.045 * cov - 0.045 * clamp(s - i - 1);\n            k.save();\n            k.translate(VW / 2, top);\n            k.scale(sc, sc);\n            k.translate(-VW / 2, 0);\n            k.save();\n            k.shadowColor = \"rgba(28,35,51,.22)\";\n            k.shadowBlur = 14;\n            k.shadowOffsetY = -2;\n            k.fillStyle = bg;\n            rr(k, X, 0, CWD, CHT, 12);\n            k.fill();\n            k.restore();\n            txt(k, no, X + 24, 44, `800 26px ${EN}`, nc);\n            txt(k, ttl, X + 24, 78, `800 20px ${JP}`, fg);\n            bars(k, X + 24, 92, 140, 2, i === 0 ? \"#C3CDEA\" : \"rgba(255,255,255,.35)\");\n            pic(k, X + CWD - 160, 14, 144, CHT - 28, pv, 8);\n            if (cov > 0) {\n                k.fillStyle = `rgba(28,35,51,${0.16 * cov})`;\n                rr(k, X, 0, CWD, CHT, 12);\n                k.fill();\n            }\n            k.restore();\n        });\n        sbar(k, s / 2, 0.4);\n    });\n};"
  },
  {
    "assetNumber": 1174,
    "techniqueNumber": 164,
    "motionPromptId": "148",
    "upstreamId": "lp2#04",
    "title": "滚动切换背景色 · Background color change on scroll",
    "whySaved": "不同内容章节拥有专属氛围底色，滚过交界时整页背景丝滑渐变过渡，瞬间切换情绪。",
    "useTag": "interaction",
    "accent": "#ffc769",
    "cycleSec": 4.7,
    "stillU": 1.5,
    "cellIndex": 3,
    "elementCode": "CELLS[3] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const y = steps([[0.3, 0], [1.2, VH], [1.8, VH], [2.7, 2 * VH], [3.3, 2 * VH], [4.4, 0]], u), s = y / VH;\n    const BG = [\"#FFEBD9\", \"#1E2A4A\", \"#DDE6FF\"], DK = [0, 1, 0];\n    const i0 = Math.min(1, Math.floor(s)), t = eIOs(clamp((s - i0 - 0.05) / 0.9));\n    const bg = mix(BG[i0], BG[i0 + 1], t), dk = lerp(DK[i0], DK[i0 + 1], t);\n    const fg = mix(C.ink, \"#FFFFFF\", dk), bc = mix(\"#E3C9B4\", \"#45507A\", dk);\n    view(k, () => {\n        k.fillStyle = bg;\n        k.fillRect(0, 0, VW, VH);\n        k.save();\n        k.translate(0, -y);\n        const S = [[\"01  MORNING\", \"Morning Light\"], [\"02  NIGHT\", \"Night Calm\"], [\"03  HOLIDAY\", \"Weekend Escape\"]];\n        S.forEach(([no, ttl], i) => {\n            const y0 = i * VH;\n            txt(k, no, 40, y0 + 58, `800 12px ${EN}`, C.acc, \"left\", \"alphabetic\", \"2px\");\n            txt(k, ttl, 40, y0 + 92, `800 24px ${JP}`, fg);\n            k.fillStyle = bc;\n            for (let j = 0; j < 2; j++) {\n                rr(k, 40, y0 + 108 + j * 12, j ? 110 : 180, 6, 3);\n                k.fill();\n            }\n        });\n        k.fillStyle = C.acc;\n        k.beginPath();\n        k.arc(380, 84, 34, 0, 7);\n        k.fill();\n        k.strokeStyle = C.acc;\n        k.lineWidth = 4;\n        k.lineCap = \"round\";\n        for (let j = 0; j < 8; j++) {\n            const a = j * Math.PI / 4;\n            k.beginPath();\n            k.moveTo(380 + Math.cos(a) * 44, 84 + Math.sin(a) * 44);\n            k.lineTo(380 + Math.cos(a) * 54, 84 + Math.sin(a) * 54);\n            k.stroke();\n        }\n        k.fillStyle = \"#FFE5DB\";\n        k.beginPath();\n        k.arc(380, VH + 84, 36, 0, 7);\n        k.fill();\n        k.fillStyle = bg;\n        k.beginPath();\n        k.arc(396, VH + 72, 32, 0, 7);\n        k.fill();\n        k.fillStyle = \"#FFE5DB\";\n        [[300, 50], [450, 40], [330, 130], [470, 120]].forEach(([a, b]) => { k.beginPath(); k.arc(a, VH + b, 2.5, 0, 7); k.fill(); });\n        pic(k, 300, 2 * VH + 28, 180, 112, 0, 10);\n        k.restore();\n        sbar(k, s / 2, 0.34);\n    });\n};"
  },
  {
    "assetNumber": 1175,
    "techniqueNumber": 165,
    "motionPromptId": "149",
    "upstreamId": "lp2#05",
    "title": "滚动隐藏页头 · Hide-on-scroll header",
    "whySaved": "向下专注阅读时顶栏向上轻收腾出视野，只要轻轻向上回滚便即刻现身方便跳转。",
    "useTag": "interaction",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "cellIndex": 4,
    "elementCode": "CELLS[4] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const SY = t => steps([[0.3, 0], [1.1, 170], [1.5, 170], [1.9, 100], [2.4, 100], [2.9, 230], [3.3, 230], [4.3, 0]], t), y = SY(u);\n    const hidden = t => { const yt = SY(t); if (yt < 34)\n        return false; for (let i = 0, tt = t; i < 600; i++, tt -= 1 / 120) {\n        const d = SY(tt) - SY(tt - 1 / 120);\n        if (Math.abs(d) > 0.0001)\n            return d > 0;\n    } return false; };\n    const q = trans(hidden, u, 0.3, eIOs);\n    view(k, () => {\n        k.save();\n        k.translate(0, -y);\n        pic(k, 24, 48, 214, 110, 1, 8);\n        txt(k, \"Pack every trip,\", 262, 84, `800 22px ${JP}`, C.ink);\n        txt(k, \"effortlessly.\", 262, 114, `800 22px ${JP}`, C.ink);\n        bars(k, 262, 128, 200, 2);\n        btn(k, 262, 152, 100, 24, \"Learn more\");\n        k.fillStyle = C.soft;\n        k.fillRect(0, 196, VW, 260);\n        txt(k, \"Popular plans\", VW / 2, 232, `800 17px ${JP}`, C.ink, \"center\");\n        for (let r = 0; r < 2; r++)\n            for (let i = 0; i < 3; i++) {\n                const x = 34 + i * 152, y0 = 250 + r * 100;\n                k.fillStyle = \"#fff\";\n                rr(k, x, y0, 136, 88, 8);\n                k.fill();\n                pic(k, x + 8, y0 + 8, 120, 46, (i + r) % 3, 5);\n                bars(k, x + 10, y0 + 64, 100, 2, C.faint, 5, 10);\n            }\n        k.restore();\n        const hy = -36 * q;\n        if (y > 0 && q < 1) {\n            const g = k.createLinearGradient(0, hy + 34, 0, hy + 46);\n            g.addColorStop(0, `rgba(28,35,51,${0.14 * clamp(y / 30)})`);\n            g.addColorStop(1, \"rgba(28,35,51,0)\");\n            k.fillStyle = g;\n            k.fillRect(0, hy + 34, VW, 12);\n        }\n        header(k, hy);\n        sbar(k, y / 230, 0.42);\n    });\n};"
  },
  {
    "assetNumber": 1176,
    "techniqueNumber": 166,
    "motionPromptId": "150",
    "upstreamId": "lp2#06",
    "title": "滚动监听目录 · Scrollspy",
    "whySaved": "侧边或顶部章节目录实时感知当前阅读位置，自动高亮对应标题并平滑移动指示标。",
    "useTag": "interaction",
    "accent": "#69efd0",
    "cycleSec": 4.7,
    "cellIndex": 5,
    "elementCode": "CELLS[5] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const y = steps([[0.3, 0], [0.9, 100], [1.35, 100], [1.95, 200], [2.4, 200], [3, 300], [3.5, 300], [4.4, 0]], u);\n    const NAMES = [\"Intro\", \"Guide\", \"Pricing\", \"FAQ\"], TX = 160;\n    const act = t => { const yy = steps([[0.3, 0], [0.9, 100], [1.35, 100], [1.95, 200], [2.4, 200], [3, 300], [3.5, 300], [4.4, 0]], t); let a = 0; for (let i = 0; i < 4; i++)\n        if (i * 100 <= yy + 40)\n            a = i; return a; };\n    view(k, () => {\n        k.save();\n        k.beginPath();\n        k.rect(TX - 10, 0, VW, VH);\n        k.clip();\n        k.translate(0, -y);\n        NAMES.forEach((s, i) => {\n            const y0 = i * 100 + 14;\n            txt(k, `${i + 1}. ${s}`, TX + 14, y0 + 22, `800 16px ${JP}`, C.ink);\n            bars(k, TX + 14, y0 + 38, 300, 3, C.faint, 6, 12, 0.6);\n        });\n        k.restore();\n        k.fillStyle = C.soft;\n        k.fillRect(0, 0, TX - 10, VH);\n        txt(k, \"Contents\", 20, 30, `800 12px ${JP}`, C.sub);\n        const a = act(u);\n        NAMES.forEach((s, i) => {\n            const q = trans(t => act(t) === i, u, 0.25), iy = 54 + i * 30;\n            if (q > 0) {\n                k.fillStyle = `rgba(255,229,219,${q})`;\n                rr(k, 12, iy - 13, TX - 34, 26, 6);\n                k.fill();\n                k.fillStyle = C.acc;\n                k.globalAlpha = q;\n                rr(k, 12, iy - 13, 4, 26, 2);\n                k.fill();\n                k.globalAlpha = 1;\n            }\n            txt(k, s, 26, iy + 1, `${a === i ? 800 : 600} 13px ${JP}`, mix(\"#7D879B\", C.acc, q), \"left\", \"middle\");\n        });\n        sbar(k, y / 300, 0.36);\n    });\n};"
  },
  {
    "assetNumber": 1177,
    "techniqueNumber": 167,
    "motionPromptId": "151",
    "upstreamId": "lp2#07",
    "title": "回到顶部按钮 · Back-to-top button",
    "whySaved": "翻过首屏后在右下角轻巧浮现的圆形向上按钮，一键将长页面优雅滑回最顶端。",
    "useTag": "interaction",
    "accent": "#ff816c",
    "cycleSec": 4.7,
    "cellIndex": 6,
    "elementCode": "CELLS[6] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const CLK = 2.6, MAX = 300;\n    const y = u < CLK + 0.02 ? steps([[0.2, 0], [1.7, MAX]], u) : MAX * (1 - eIO(P(u, CLK + 0.06, CLK + 0.66)));\n    const cur = t => path([[0, 340, 205], [1.6, 340, 205], [2.35, 472, 138], [2.95, 472, 138], [3.6, 340, 205], [4.7, 340, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        k.save();\n        k.translate(0, -y);\n        txt(k, \"BLOG\", 70, 32, `800 11px ${EN}`, C.acc, \"left\", \"alphabetic\", \"2px\");\n        txt(k, \"A short weekend escape\", 70, 58, `800 19px ${JP}`, C.ink);\n        pic(k, 70, 72, 371, 100, 2, 8);\n        for (let b = 0; b < 3; b++) {\n            const y0 = 192 + b * 82;\n            k.fillStyle = C.ink;\n            rr(k, 70, y0, 150, 9, 4.5);\n            k.fill();\n            bars(k, 70, y0 + 22, 371, 4, C.faint, 6, 12);\n        }\n        k.fillStyle = C.ink;\n        k.fillRect(0, 438, VW, 80);\n        logo(k, 70, 454, \"#fff\");\n        bars(k, 300, 451, 140, 1, \"rgba(255,255,255,.3)\");\n        k.restore();\n        const tb = eOut(clamp((y - 80) / 60));\n        if (tb > 0) {\n            const hov = trans(t => { const [a, b] = cur(t); return Math.hypot(a - 472, b - 138) < 20; }, u, 0.2);\n            k.save();\n            k.globalAlpha = tb;\n            k.translate(0, 10 * (1 - tb));\n            k.save();\n            k.shadowColor = \"rgba(28,35,51,.3)\";\n            k.shadowBlur = 10;\n            k.shadowOffsetY = 3;\n            k.fillStyle = mix(C.acc, \"#D9431C\", hov);\n            k.beginPath();\n            k.arc(472, 138, 19, 0, 7);\n            k.fill();\n            k.restore();\n            k.strokeStyle = \"#fff\";\n            k.lineWidth = 2.6;\n            k.lineCap = \"round\";\n            k.lineJoin = \"round\";\n            k.beginPath();\n            k.moveTo(465, 142);\n            k.lineTo(472, 134.5);\n            k.lineTo(479, 142);\n            k.stroke();\n            k.restore();\n        }\n        sbar(k, y / MAX, 0.34);\n        click(k, cx, cy, u, [CLK]);\n    });\n};"
  },
  {
    "assetNumber": 1178,
    "techniqueNumber": 168,
    "motionPromptId": "152",
    "upstreamId": "lp2#08",
    "title": "滚动放大满屏 · Zoom on scroll",
    "whySaved": "居中带圆角的小画框随用户向下滚动流畅放大至铺满整个视口，定格后淡入主标题。",
    "useTag": "interaction",
    "accent": "#ffc769",
    "cycleSec": 4.7,
    "cellIndex": 7,
    "elementCode": "CELLS[7] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const p = steps([[0.3, 0], [2.3, 1], [3, 1], [4.4, 0]], u);\n    const x = lerp(178, 0, p), y = lerp(58, 0, p), ww = lerp(155, VW, p), hh = lerp(90, VH, p);\n    view(k, () => {\n        const a = 1 - clamp(p * 2.2);\n        k.save();\n        k.globalAlpha = a;\n        txt(k, \"Into the view\", VW / 2, 38, `800 19px ${JP}`, C.ink, \"center\");\n        bars(k, 34, 66, 120, 4, C.faint, 6, 14);\n        bars(k, 357, 66, 120, 4, C.faint, 6, 14);\n        k.restore();\n        pic(k, x, y, ww, hh, 0, lerp(8, 0, p));\n        const b = clamp((p - 0.7) / 0.3);\n        if (b > 0) {\n            k.save();\n            k.globalAlpha = b;\n            txt(k, \"Open horizon\", VW / 2, VH / 2 + 2, `800 26px ${JP}`, \"#fff\", \"center\", \"middle\", \"2px\");\n            k.restore();\n        }\n        sbar(k, p * 0.6, 0.4);\n    });\n};"
  },
  {
    "assetNumber": 1179,
    "techniqueNumber": 169,
    "motionPromptId": "154",
    "upstreamId": "lp2#10",
    "title": "聚光灯悬停 · Spotlight hover",
    "whySaved": "深色卡片网格中仅在指针周围亮起柔和径向光晕并顺带勾亮相邻细边框，极具科技高级感。",
    "useTag": "interaction",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "fit": "matte",
    "matteBg": "#121828",
    "surfaceTone": "dark",
    "cellIndex": 9,
    "elementCode": "CELLS[9] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const cx = 255 + 190 * Math.sin(2 * Math.PI * u / CYC), cy = 92 + 40 * Math.sin(4 * Math.PI * u / CYC);\n    view(k, () => {\n        k.fillStyle = \"#121828\";\n        k.fillRect(0, 0, VW, VH);\n        txt(k, \"FEATURES\", VW / 2, 26, `800 11px ${EN}`, \"rgba(255,255,255,.45)\", \"center\", \"alphabetic\", \"3px\");\n        const LAB = [\"Simple\", \"Reliable\", \"Fast\"];\n        for (let i = 0; i < 3; i++) {\n            const x = 22 + i * 160, y = 40, cw = 147, ch = 116;\n            k.fillStyle = \"#1C2335\";\n            rr(k, x, y, cw, ch, 10);\n            k.fill();\n            k.save();\n            rr(k, x, y, cw, ch, 10);\n            k.clip();\n            const g = k.createRadialGradient(cx, cy, 0, cx, cy, 115);\n            g.addColorStop(0, \"rgba(255,255,255,.34)\");\n            g.addColorStop(1, \"rgba(255,255,255,0)\");\n            k.fillStyle = g;\n            k.fillRect(x, y, cw, ch);\n            k.restore();\n            k.lineWidth = 1.5;\n            k.strokeStyle = \"rgba(255,255,255,.08)\";\n            rr(k, x + 0.75, y + 0.75, cw - 1.5, ch - 1.5, 10);\n            k.stroke();\n            const sg = k.createRadialGradient(cx, cy, 0, cx, cy, 120);\n            sg.addColorStop(0, \"rgba(255,122,82,1)\");\n            sg.addColorStop(1, \"rgba(255,122,82,0)\");\n            k.lineWidth = 2;\n            k.strokeStyle = sg;\n            rr(k, x + 1, y + 1, cw - 2, ch - 2, 10);\n            k.stroke();\n            k.strokeStyle = \"rgba(255,255,255,.75)\";\n            k.lineWidth = 2;\n            k.beginPath();\n            k.arc(x + 30, y + 32, 12, 0, 7);\n            k.stroke();\n            txt(k, LAB[i], x + 18, y + 72, `800 16px ${JP}`, \"rgba(255,255,255,.9)\");\n            bars(k, x + 18, y + 86, 110, 2, \"rgba(255,255,255,.16)\", 5, 10);\n        }\n        cursor(k, cx, cy);\n    });\n};"
  },
  {
    "assetNumber": 1180,
    "techniqueNumber": 170,
    "motionPromptId": "155",
    "upstreamId": "lp2#11",
    "title": "悬停切换图片 · Image swap on hover",
    "whySaved": "列表商品图在指针悬停时轻柔叠化切换为背面、细节或上身图，无需点进详情就能多角度挑看。",
    "useTag": "interaction",
    "accent": "#69efd0",
    "cycleSec": 4.7,
    "cellIndex": 10,
    "elementCode": "function tee(k, x, y, s, col, back) {\n    k.save();\n    k.translate(x, y);\n    k.scale(s, s);\n    k.fillStyle = col;\n    k.beginPath();\n    k.moveTo(-0.36, -0.5);\n    k.quadraticCurveTo(0, back ? -0.44 : -0.3, 0.36, -0.5);\n    [[0.66, -0.3], [0.52, -0.08], [0.38, -0.18], [0.38, 0.56], [-0.38, 0.56], [-0.38, -0.18], [-0.52, -0.08], [-0.66, -0.3]].forEach(([a, b]) => k.lineTo(a, b));\n    k.closePath();\n    k.fill();\n    k.strokeStyle = \"rgba(28,35,51,.18)\";\n    k.lineWidth = 0.025;\n    k.beginPath();\n    k.moveTo(-0.36, -0.5);\n    k.quadraticCurveTo(0, back ? -0.44 : -0.3, 0.36, -0.5);\n    k.stroke();\n    k.restore();\n}\nCELLS[10] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const CX = [44, 271], CY = 10, CWD = 196, IH = 112;\n    const PRODS = [[\"Classic Tee\", \"$38\", \"#FFFFFF\", C.blueL, C.blue], [\"Studio Tee\", \"$42\", C.acc, C.accL, \"#fff\"]];\n    const cur = t => path([[0, 60, 200], [0.4, 150, 70], [1.6, 160, 80], [2, 370, 70], [3.3, 380, 82], [3.8, 470, 200], [4.7, 60, 200]], t);\n    view(k, () => {\n        for (let i = 0; i < 2; i++) {\n            const [nm, pr, col, bg, mark] = PRODS[i], x = CX[i];\n            const inside = t => { const [a, b] = cur(t); return a > x && a < x + CWD && b > CY && b < CY + IH + 40; };\n            const q = trans(inside, u, 0.3, eIOs);\n            k.save();\n            rr(k, x, CY, CWD, IH, 8);\n            k.clip();\n            k.fillStyle = bg;\n            k.fillRect(x, CY, CWD, IH);\n            k.globalAlpha = 1 - q;\n            tee(k, x + CWD / 2, CY + IH / 2 + 4, 108, col, false);\n            k.fillStyle = mark;\n            k.beginPath();\n            k.arc(x + CWD / 2 + 18, CY + IH / 2 - 16, 7, 0, 7);\n            k.fill();\n            k.globalAlpha = q;\n            tee(k, x + CWD / 2, CY + IH / 2 + 4, 108, col, true);\n            {\n                const sx = x + CWD / 2, sy = CY + IH / 2 + 12;\n                k.fillStyle = mark;\n                k.beginPath();\n                for (let j = 0; j < 10; j++) {\n                    const r = j % 2 ? 8 : 19, a = -Math.PI / 2 + j * Math.PI / 5;\n                    j ? k.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r) : k.moveTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);\n                }\n                k.closePath();\n                k.fill();\n            }\n            k.globalAlpha = 1;\n            k.restore();\n            for (let j = 0; j < 2; j++) {\n                k.fillStyle = (j ? q : 1 - q) > 0.5 ? C.ink : C.faint;\n                k.beginPath();\n                k.arc(x + CWD / 2 - 6 + j * 12, CY + IH - 10, 3, 0, 7);\n                k.fill();\n            }\n            txt(k, nm, x + 4, CY + IH + 22, `800 14px ${JP}`, C.ink);\n            txt(k, pr, x + CWD - 4, CY + IH + 22, `800 14px ${EN}`, C.ink, \"right\");\n            bars(k, x + 4, CY + IH + 32, 90, 1, C.faint, 5);\n        }\n        const [cx, cy] = cur(u);\n        cursor(k, cx, cy);\n    });\n};"
  },
  {
    "assetNumber": 1181,
    "techniqueNumber": 171,
    "motionPromptId": "156",
    "upstreamId": "lp2#12",
    "title": "悬停文字翻滚 · Text roll on hover",
    "whySaved": "指针掠过菜单链接时原文字逐字向上滚出裁切框，底部同步滚入同字强调色版本，爽脆灵动。",
    "useTag": "interaction",
    "accent": "#ff816c",
    "cycleSec": 4.7,
    "cellIndex": 11,
    "elementCode": "CELLS[11] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const LINKS = [\"WORKS\", \"ABOUT\", \"CONTACT\"], F = `800 30px ${EN}`, GAP = 44, LY = 100, LH = 40;\n    const cur = t => path([[0, 110, 200], [0.4, 120, 92], [1.25, 140, 96], [1.5, 252, 92], [2.35, 268, 96], [2.6, 380, 92], [3.45, 400, 96], [3.9, 450, 200], [4.7, 110, 200]], t);\n    view(k, () => {\n        k.fillStyle = \"#FFF3EA\";\n        k.fillRect(0, 0, VW, VH);\n        logo(k, 24, 28);\n        txt(k, \"MENU\", VW - 26, 28.5, `800 11px ${EN}`, C.sub, \"right\", \"middle\", \"2px\");\n        k.font = F;\n        k.letterSpacing = \"1px\";\n        const ws = LINKS.map(s => k.measureText(s).width);\n        k.letterSpacing = \"0px\";\n        let x = (VW - ws.reduce((a, b) => a + b, 0) - GAP * (LINKS.length - 1)) / 2;\n        LINKS.forEach((s, i) => {\n            const x0 = x, x1 = x + ws[i], inside = t => { const [a, b] = cur(t); return a > x0 - 6 && a < x1 + 6 && b > LY - 30 && b < LY + 10; };\n            const on = inside(u), tc = lastSwitch(inside, u);\n            k.save();\n            k.beginPath();\n            k.rect(x0 - 4, LY - 31, ws[i] + 8, 39);\n            k.clip();\n            let cxp = x0;\n            [...s].forEach((ch, j) => {\n                const f = tc === null ? (on ? 1 : 0) : eIO(P(u, tc + 0.035 * j, tc + 0.035 * j + 0.36)), q = on ? f : 1 - f;\n                k.font = F;\n                k.letterSpacing = \"1px\";\n                const cw = k.measureText(ch).width;\n                k.letterSpacing = \"0px\";\n                txt(k, ch, cxp, LY - LH * q, F, C.ink, \"left\", \"alphabetic\", \"1px\");\n                txt(k, ch, cxp, LY + LH - LH * q, F, C.acc, \"left\", \"alphabetic\", \"1px\");\n                cxp += cw;\n            });\n            k.restore();\n            x += ws[i] + GAP;\n        });\n        bars(k, VW / 2 - 110, 132, 220, 1, \"#F1D9C9\", 6);\n        const [cx, cy] = cur(u);\n        cursor(k, cx, cy);\n    });\n};"
  },
  {
    "assetNumber": 1182,
    "techniqueNumber": 172,
    "motionPromptId": "157",
    "upstreamId": "lp2#13",
    "title": "悬停列表浮图预览 · Hover image reveal",
    "whySaved": "极简纯文字目录保持轻盈排面，指针停在某行时在光标旁灵巧浮现对应实景缩略图并随动微倾。",
    "useTag": "interaction",
    "accent": "#ffc769",
    "cycleSec": 4.7,
    "cellIndex": 12,
    "elementCode": "CELLS[12] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const NAMES = [\"Aurora Hill\", \"Lakeside Cabin\", \"Coastal Villa\", \"Starry Terrace\"], RT = 6, RH = 39;\n    const cur = t => path([[0, 140, 200], [0.4, 150, 26], [1.15, 190, 28], [1.4, 205, 65], [2.15, 230, 67], [2.4, 245, 104], [3.15, 265, 106], [3.4, 280, 143], [3.9, 292, 144], [4.3, 150, 200], [4.7, 140, 200]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        NAMES.forEach((s, i) => {\n            const top = RT + i * RH, inside = t => { const [a, b] = cur(t); return b > top && b < top + RH && a > 20 && a < 490; };\n            const q = trans(inside, u, 0.25);\n            txt(k, \"0\" + (i + 1), 30, top + 25, `800 12px ${EN}`, C.sub);\n            txt(k, s, 64 + 8 * q, top + 26, `800 17px ${JP}`, mix(C.ink, C.acc, q));\n            txt(k, \"\\u2192\", 476, top + 25, `700 15px ${EN}`, mix(\"#B7BFCC\", C.acc, q), \"right\");\n            k.fillStyle = C.rule;\n            k.fillRect(24, top + RH, VW - 48, 1);\n        });\n        NAMES.forEach((s, i) => {\n            const top = RT + i * RH, q = trans(t => { const [a, b] = cur(t); return b > top && b < top + RH && a > 20 && a < 490; }, u, 0.25);\n            if (q <= 0)\n                return;\n            const iw = 132, ih = 84, px = cx + 26, py = clamp(cy - 46, 4, VH - ih - 4), sc = 0.85 + 0.15 * q;\n            k.save();\n            k.globalAlpha = q;\n            k.translate(px + iw / 2, py + ih / 2);\n            k.scale(sc, sc);\n            k.shadowColor = \"rgba(28,35,51,.25)\";\n            k.shadowBlur = 12;\n            k.shadowOffsetY = 4;\n            k.fillStyle = \"#fff\";\n            rr(k, -iw / 2, -ih / 2, iw, ih, 6);\n            k.fill();\n            k.shadowColor = \"transparent\";\n            pic(k, -iw / 2, -ih / 2, iw, ih, [0, 2, 1, 2][i], 6);\n            k.restore();\n        });\n        cursor(k, cx, cy);\n    });\n};"
  },
  {
    "assetNumber": 1183,
    "techniqueNumber": 173,
    "motionPromptId": "158",
    "upstreamId": "lp2#14",
    "title": "浮动标签 · Floating label",
    "whySaved": "输入前像占位提示安静卧在框内，聚焦或输入瞬间缩小上浮贴住顶边，既省空间又不丢字段名。",
    "useTag": "interaction",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "cellIndex": 13,
    "elementCode": "CELLS[13] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const TEXT = \"hello@example.com\", F = { x: 106, y: 58, w: 300, h: 46 };\n    const len = t => { t = mod(t, CYC); return t < 1 ? 0 : t < 3.2 ? Math.min(TEXT.length, Math.floor((t - 1) / 0.075)) : Math.max(0, TEXT.length - Math.floor((t - 3.2) / 0.03)); };\n    const focused = t => { t = mod(t, CYC); return t >= 0.65 && t < 3.95; };\n    const q = trans(t => focused(t) || len(t) > 0, u, 0.24, eOut), fo = trans(focused, u, 0.15);\n    const cur = t => path([[0, 445, 205], [0.45, 262, 82], [0.85, 262, 82], [1.4, 452, 142], [3.5, 452, 142], [3.85, 470, 26], [4.05, 470, 26], [4.6, 445, 205], [4.7, 445, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        k.fillStyle = C.soft;\n        k.fillRect(0, 0, VW, VH);\n        k.save();\n        k.shadowColor = \"rgba(28,35,51,.1)\";\n        k.shadowBlur = 12;\n        k.shadowOffsetY = 3;\n        k.fillStyle = \"#fff\";\n        rr(k, 80, 12, 352, 148, 12);\n        k.fill();\n        k.restore();\n        txt(k, \"Create account\", F.x, 40, `800 15px ${JP}`, C.ink);\n        k.lineWidth = lerp(1.5, 2.2, fo);\n        k.strokeStyle = mix(\"#C9D0DC\", C.acc, fo);\n        rr(k, F.x, F.y, F.w, F.h, 8);\n        k.stroke();\n        const s = TEXT.slice(0, len(u));\n        txt(k, s, F.x + 14, F.y + 30, `600 15px ${EN}`, C.ink);\n        if (focused(u) && (mod(u, 0.9) < 0.5 || (u > 1 && u < 2.4))) {\n            k.font = `600 15px ${EN}`;\n            const xw = k.measureText(s).width;\n            k.fillStyle = C.ink;\n            k.fillRect(F.x + 14 + xw + 1, F.y + 14, 1.6, 20);\n        }\n        const fs = lerp(15, 11.5, q), ly = lerp(F.y + F.h / 2, F.y, q), lx = F.x + lerp(14, 10, q), LAB = \"Email address\";\n        k.font = `600 ${fs}px ${JP}`;\n        const lw = k.measureText(LAB).width;\n        if (q > 0) {\n            k.fillStyle = \"#fff\";\n            k.fillRect(lx - 4, ly - 3, lw + 8, 6);\n        }\n        txt(k, LAB, lx, ly + 0.5, `600 ${fs}px ${JP}`, mix(\"#8B94A6\", C.acc, fo), \"left\", \"middle\");\n        btn(k, F.x, 118, F.w, 30, \"Continue\", C.ink, \"#fff\", 12);\n        click(k, cx, cy, u, [0.65, 3.95]);\n    });\n};"
  },
  {
    "assetNumber": 1184,
    "techniqueNumber": 174,
    "motionPromptId": "159",
    "upstreamId": "lp2#15",
    "title": "实时表单校验 · Inline validation",
    "whySaved": "无需等到点击提交报错，输入过程中即时在字段旁以清晰色彩与短语反馈格式对错。",
    "useTag": "interaction",
    "accent": "#69efd0",
    "cycleSec": 4.7,
    "cellIndex": 14,
    "elementCode": "CELLS[14] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const TEXT = \"hana@example.com\", F = { x: 106, y: 56, w: 300, h: 44 };\n    const len = t => { t = mod(t, CYC); return t < 0.75 ? 0 : t < 3.6 ? Math.min(TEXT.length, Math.floor((t - 0.75) / 0.115)) : Math.max(0, TEXT.length - Math.floor((t - 3.6) / 0.03)); };\n    const err = t => { const n = len(t); return mod(t, CYC) < 3.6 && n >= 2 && n < TEXT.length; };\n    const ok = t => mod(t, CYC) < 3.6 && len(t) === TEXT.length;\n    const focused = t => { t = mod(t, CYC); return t >= 0.45 && t < 4.2; };\n    const qe = trans(err, u, 0.15), qo = trans(ok, u, 0.25), fo = trans(focused, u, 0.15);\n    const cur = t => path([[0, 445, 205], [0.3, 262, 80], [0.6, 262, 80], [1.1, 455, 146], [3.8, 455, 146], [4.1, 470, 26], [4.3, 470, 26], [4.65, 445, 205], [4.7, 445, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        txt(k, \"Contact\", F.x, 26, `800 15px ${JP}`, C.ink);\n        txt(k, \"Email address\", F.x, 47, `700 12px ${JP}`, C.ink);\n        k.fillStyle = mix(\"#FFFFFF\", \"#FFF1F1\", qe);\n        rr(k, F.x, F.y, F.w, F.h, 8);\n        k.fill();\n        const bc = mix(mix(mix(\"#C9D0DC\", C.ink, fo), RED, qe), GREEN, qo);\n        k.lineWidth = lerp(1.5, 2.2, Math.max(fo, qe, qo));\n        k.strokeStyle = bc;\n        rr(k, F.x, F.y, F.w, F.h, 8);\n        k.stroke();\n        const s = TEXT.slice(0, len(u));\n        txt(k, s, F.x + 14, F.y + 28, `600 15px ${EN}`, C.ink);\n        if (focused(u) && !ok(u) && (mod(u, 0.9) < 0.5 || (u > 0.75 && u < 2.6))) {\n            k.font = `600 15px ${EN}`;\n            const xw = k.measureText(s).width;\n            k.fillStyle = C.ink;\n            k.fillRect(F.x + 14 + xw + 1, F.y + 12, 1.6, 20);\n        }\n        if (qe > 0) {\n            k.save();\n            k.globalAlpha = qe;\n            k.fillStyle = RED;\n            k.beginPath();\n            k.arc(F.x + 7, F.y + F.h + 20, 7, 0, 7);\n            k.fill();\n            txt(k, \"!\", F.x + 7, F.y + F.h + 20.5, `800 11px ${EN}`, \"#fff\", \"center\", \"middle\");\n            txt(k, \"Invalid email format\", F.x + 20, F.y + F.h + 20.5, `700 13px ${JP}`, RED, \"left\", \"middle\");\n            k.restore();\n        }\n        if (qo > 0) {\n            k.save();\n            k.globalAlpha = qo;\n            k.fillStyle = GREEN;\n            k.beginPath();\n            k.arc(F.x + F.w - 22, F.y + F.h / 2, 11 * eEl(qo), 0, 7);\n            k.fill();\n            check(k, F.x + F.w - 22, F.y + F.h / 2, 12, \"#fff\", 2.4);\n            k.fillStyle = GREEN;\n            k.beginPath();\n            k.arc(F.x + 7, F.y + F.h + 20, 7, 0, 7);\n            k.fill();\n            check(k, F.x + 7, F.y + F.h + 20, 8, \"#fff\", 1.8);\n            txt(k, \"OK\", F.x + 20, F.y + F.h + 20.5, `800 13px ${EN}`, GREEN, \"left\", \"middle\");\n            k.restore();\n        }\n        click(k, cx, cy, u, [0.45, 4.2]);\n    });\n};"
  },
  {
    "assetNumber": 1185,
    "techniqueNumber": 175,
    "motionPromptId": "160",
    "upstreamId": "lp2#16",
    "title": "加载状态按钮 · Loading button",
    "whySaved": "点击后按钮自身流畅收窄成圆展示加载环，请求完成后顺滑展开为带勾的成功态。",
    "useTag": "interaction",
    "accent": "#ff816c",
    "cycleSec": 4.7,
    "cellIndex": 15,
    "elementCode": "CELLS[15] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const CLK = 0.8, BY = 110, BHT = 34;\n    const shr = eIO(P(u, CLK + 0.05, CLK + 0.35)), done = eOut(P(u, 2.25, 2.45)), grow = eIO(P(u, 2.45, 2.8)), fade = P(u, 3.9, 4.1), back = eOut(P(u, 4.1, 4.4));\n    const bw = fade >= 1 ? 220 : grow > 0 ? lerp(BHT, 150, grow) : lerp(220, BHT, shr);\n    const cur = t => path([[0, 430, 205], [0.55, 290, 136], [1.1, 290, 136], [1.6, 440, 205], [4.7, 430, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        k.fillStyle = C.blueL;\n        k.fillRect(0, 0, VW, VH);\n        k.save();\n        k.shadowColor = \"rgba(28,35,51,.1)\";\n        k.shadowBlur = 12;\n        k.shadowOffsetY = 3;\n        k.fillStyle = \"#fff\";\n        rr(k, 126, 8, 259, 152, 12);\n        k.fill();\n        k.restore();\n        txt(k, 'Request info', VW / 2, 29, `800 15px ${JP}`, C.ink, \"center\");\n        for (let i = 0; i < 2; i++) {\n            k.strokeStyle = \"#D5DBE6\";\n            k.lineWidth = 1.5;\n            rr(k, 150, 45 + i * 30, 211, 22, 6);\n            k.stroke();\n            bars(k, 160, 53 + i * 30, i ? 90 : 120, 1, \"#AEB6C5\", 6);\n        }\n        const col = fade >= 1 ? '#C93B12' : mix('#C93B12', '#157A42', done), ba = fade >= 1 ? back : 1 - fade;\n        k.save();\n        k.globalAlpha = ba;\n        k.translate(0, fade >= 1 ? 6 * (1 - back) : 0);\n        k.save();\n        k.shadowColor = \"rgba(28,35,51,.18)\";\n        k.shadowBlur = 8;\n        k.shadowOffsetY = 3;\n        k.fillStyle = col;\n        rr(k, VW / 2 - bw / 2, BY, bw, BHT, BHT / 2);\n        k.fill();\n        k.restore();\n        const idleA = fade >= 1 ? 1 : 1 - clamp(shr * 3);\n        if (idleA > 0) {\n            k.save();\n            k.globalAlpha = idleA * ba;\n            txt(k, \"Submit\", VW / 2, BY + BHT / 2 + 0.5, `800 14px ${JP}`, \"#fff\", \"center\", \"middle\");\n            k.restore();\n        }\n        if (u > CLK + 0.3 && u < 2.3) {\n            k.save();\n            k.globalAlpha = clamp((u - CLK - 0.3) / 0.1) * (1 - clamp((u - 2.2) / 0.08));\n            k.lineCap = \"round\";\n            k.lineWidth = 3;\n            k.strokeStyle = \"rgba(255,255,255,.35)\";\n            k.beginPath();\n            k.arc(VW / 2, BY + BHT / 2, 10, 0, 7);\n            k.stroke();\n            const a = u / 0.7 * Math.PI * 2;\n            k.strokeStyle = \"#fff\";\n            k.beginPath();\n            k.arc(VW / 2, BY + BHT / 2, 10, a, a + Math.PI * 0.7);\n            k.stroke();\n            k.restore();\n        }\n        if (u >= 2.25 && fade < 1) {\n            k.save();\n            const ox = lerp(0, -26, grow);\n            check(k, VW / 2 + ox, BY + BHT / 2, 16, \"#fff\", 3, P(u, 2.25, 2.5));\n            if (grow > 0.5) {\n                k.globalAlpha = ba * P(grow, 0.5, 1);\n                txt(k, \"Done\", VW / 2 + 12, BY + BHT / 2 + 0.5, `800 14px ${JP}`, \"#fff\", \"center\", \"middle\");\n            }\n            k.restore();\n        }\n        k.restore();\n        click(k, cx, cy, u, [CLK]);\n    });\n};"
  },
  {
    "assetNumber": 1186,
    "techniqueNumber": 176,
    "motionPromptId": "162",
    "upstreamId": "lp2#18",
    "title": "灯箱大图 · Lightbox",
    "whySaved": "点击网格中的缩略图后压暗整页并居中优雅放大原图，配左右切图箭头与关闭键。",
    "useTag": "interaction",
    "accent": "#ffc769",
    "cycleSec": 4.7,
    "cellIndex": 17,
    "elementCode": "CELLS[17] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const e = u < 2 ? eOut(P(u, 0.85, 1.3)) : 1 - eIO(P(u, 3.05, 3.4));\n    const TX = [24, 142, 260, 378], TY = 72, TW = 108, THt = 72, PV = [2, 0, 1, 0];\n    const B = { x: 125, y: 12, w: 261, h: 128 };\n    const cur = t => path([[0, 430, 205], [0.5, 318, 110], [0.95, 318, 110], [1.6, 445, 120], [2.5, 445, 120], [2.85, 487, 19], [3.15, 487, 19], [3.8, 430, 205], [4.7, 430, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        header(k, 0);\n        txt(k, \"Gallery\", 24, 60, `800 15px ${JP}`, C.ink);\n        for (let i = 0; i < 4; i++)\n            pic(k, TX[i], TY, TW, THt, PV[i], 6);\n        bars(k, 24, 154, 300, 1, C.faint, 6);\n        if (e > 0) {\n            k.fillStyle = `rgba(14,18,28,${0.82 * e})`;\n            k.fillRect(0, 0, VW, VH);\n            const x = lerp(TX[2], B.x, e), y = lerp(TY, B.y, e), ww = lerp(TW, B.w, e), hh = lerp(THt, B.h, e);\n            pic(k, x, y, ww, hh, 1, 6);\n            k.save();\n            k.globalAlpha = clamp((e - 0.5) / 0.5);\n            txt(k, \"3 / 4\", VW / 2, 156, `700 12px ${EN}`, \"rgba(255,255,255,.85)\", \"center\", \"middle\", \"1px\");\n            k.strokeStyle = \"#fff\";\n            k.lineWidth = 2.4;\n            k.lineCap = \"round\";\n            k.lineJoin = \"round\";\n            k.beginPath();\n            k.moveTo(481, 13);\n            k.lineTo(493, 25);\n            k.moveTo(493, 13);\n            k.lineTo(481, 25);\n            k.stroke();\n            k.beginPath();\n            k.moveTo(98, 66);\n            k.lineTo(90, 76);\n            k.lineTo(98, 86);\n            k.stroke();\n            k.beginPath();\n            k.moveTo(413, 66);\n            k.lineTo(421, 76);\n            k.lineTo(413, 86);\n            k.stroke();\n            k.restore();\n        }\n        click(k, cx, cy, u, [0.75, 3]);\n    });\n};"
  },
  {
    "assetNumber": 1187,
    "techniqueNumber": 177,
    "motionPromptId": "163",
    "upstreamId": "lp2#19",
    "title": "图片热点标注 · Hotspots",
    "whySaved": "在产品图或空间平面图的关键部位放置呼吸脉冲圆点，点按即贴身展开局部工艺说明卡。",
    "useTag": "interaction",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "cellIndex": 18,
    "elementCode": "CELLS[18] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const D1 = [186, 52], D2 = [150, 122];\n    const o1 = t => { t = mod(t, CYC); return t >= 0.9 && t < 2.4; }, o2 = t => { t = mod(t, CYC); return t >= 2.4 && t < 3.8; };\n    const q1 = trans(o1, u, 0.25), q2 = trans(o2, u, 0.25);\n    const cur = t => path([[0, 280, 205], [0.6, D1[0], D1[1]], [1.15, D1[0], D1[1]], [2.05, D2[0], D2[1]], [3.95, D2[0], D2[1]], [4.45, 280, 205], [4.7, 280, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        k.fillStyle = \"#EEF1F6\";\n        k.fillRect(0, 0, 300, VH);\n        k.strokeStyle = C.ink;\n        k.lineWidth = 6;\n        k.lineCap = \"round\";\n        k.beginPath();\n        k.arc(150, 30, 16, Math.PI, 0);\n        k.stroke();\n        k.fillStyle = \"#3B64E8\";\n        rr(k, 92, 26, 116, 134, 28);\n        k.fill();\n        k.fillStyle = \"#2E50C2\";\n        rr(k, 108, 92, 84, 56, 14);\n        k.fill();\n        k.strokeStyle = \"#FFD9C9\";\n        k.lineWidth = 2.5;\n        k.beginPath();\n        k.moveTo(116, 104);\n        k.lineTo(184, 104);\n        k.stroke();\n        k.fillStyle = C.acc;\n        rr(k, 140, 54, 20, 8, 4);\n        k.fill();\n        txt(k, \"Travel Pack\", 322, 58, `800 16px ${JP}`, C.ink);\n        txt(k, \"$128\", 322, 88, `800 19px ${EN}`, C.acc);\n        bars(k, 322, 104, 160, 3);\n        [D1, D2].forEach(([x, y], i) => {\n            for (let r = 0; r < 2; r++) {\n                const f = mod(u / (CYC / 3) + r * 0.5, 1);\n                k.strokeStyle = `rgba(255,255,255,${0.75 * (1 - f)})`;\n                k.lineWidth = 2;\n                k.beginPath();\n                k.arc(x, y, 8 + 12 * f, 0, 7);\n                k.stroke();\n            }\n            k.save();\n            k.shadowColor = \"rgba(28,35,51,.3)\";\n            k.shadowBlur = 6;\n            k.shadowOffsetY = 2;\n            k.fillStyle = \"#fff\";\n            k.beginPath();\n            k.arc(x, y, 8, 0, 7);\n            k.fill();\n            k.restore();\n            k.fillStyle = C.acc;\n            k.beginPath();\n            k.arc(x, y, 4, 0, 7);\n            k.fill();\n        });\n        const tip = (x, y, q, title, left) => {\n            if (q <= 0)\n                return;\n            k.save();\n            k.globalAlpha = q;\n            k.translate(x, y + 6 * (1 - q));\n            const L = left ? 0 : 1;\n            const bx = L ? 0 : -136;\n            k.save();\n            k.shadowColor = \"rgba(28,35,51,.22)\";\n            k.shadowBlur = 12;\n            k.shadowOffsetY = 4;\n            k.fillStyle = \"#fff\";\n            rr(k, bx, -24, 136, 48, 8);\n            k.fill();\n            k.beginPath();\n            if (L) {\n                k.moveTo(0, -6);\n                k.lineTo(-8, 0);\n                k.lineTo(0, 6);\n            }\n            else {\n                k.moveTo(0, -6);\n                k.lineTo(8, 0);\n                k.lineTo(0, 6);\n            }\n            k.fill();\n            k.restore();\n            txt(k, title, bx + 12, -6, `800 13px ${JP}`, C.ink);\n            bars(k, bx + 12, 6, 100, 1, C.faint, 5);\n            k.restore();\n        };\n        tip(D1[0] - 16, D1[1], q1, \"Waterproof shell\", true);\n        tip(D2[0] + 16, D2[1], q2, \"16\\\" laptop sleeve\", false);\n        click(k, cx, cy, u, [0.9, 2.4, 3.8]);\n    });\n};"
  },
  {
    "assetNumber": 1188,
    "techniqueNumber": 178,
    "motionPromptId": "164",
    "upstreamId": "lp2#20",
    "title": "滚动倒计时 · Countdown timer",
    "whySaved": "以时、分、秒等宽数字实时递减剩余时间，每次跳秒时新数字从下方利落滚入替换。",
    "useTag": "urgency",
    "accent": "#69efd0",
    "cycleSec": 9.4,
    "fit": "native",
    "cellIndex": 19,
    "elementCode": "CELLS[19] = (k, w, h, u) => {\n    const tp = mod(Math.round(u * 1000000) / 1000000, LOOP);\n    const oy = Math.round((h - 168) / 2);\n    const T0 = 0.4, START = 2 * 3600 + 15 * 60 + 4;\n    const n = clamp(Math.floor(tp - T0) + 1, 0, 9), fp = n === 0 ? 1 : clamp((tp - T0 - (n - 1)) / 0.32);\n    const dg = v => { const hh = Math.floor(v / 3600), mm = Math.floor(v / 60) % 60, ss = v % 60; return [hh, mm, ss].map(x => String(x).padStart(2, \"0\")).join(\"\"); };\n    const now = dg(START - n), was = dg(START - Math.max(0, n - 1));\n    const TW = 34, TH = 50, TY = 50, GW = 2 * TW + 4, SEP = 30, X0 = (w - (3 * GW + 2 * SEP)) / 2;\n    const tile = (x, d, clipHalf) => {\n        k.save();\n        k.beginPath();\n        if (clipHalf === 0)\n            k.rect(x, TY, TW, TH / 2);\n        else if (clipHalf === 1)\n            k.rect(x, TY + TH / 2, TW, TH / 2);\n        else\n            k.rect(x, TY, TW, TH);\n        k.clip();\n        k.fillStyle = C.ink;\n        rr(k, x, TY, TW, TH, 6);\n        k.fill();\n        txt(k, String(d), x + TW / 2, TY + TH / 2 + 1.5, `800 32px ${EN}`, \"#fff\", \"center\", \"middle\");\n        k.restore();\n    };\n    const flip = (x, a, b, f) => {\n        k.fillStyle = C.ink;\n        rr(k, x, TY, TW, TH, 6);\n        k.fill();\n        k.save();\n        rr(k, x, TY, TW, TH, 6);\n        k.clip();\n        const o = eIO(clamp(f)) * TH;\n        txt(k, String(a), x + TW / 2, TY + TH / 2 + 1.5 - o, `800 32px ${EN}`, \"#fff\", \"center\", \"middle\");\n        txt(k, String(b), x + TW / 2, TY + TH / 2 + 1.5 + TH - o, `800 32px ${EN}`, \"#fff\", \"center\", \"middle\");\n        k.restore();\n    };\n    const g = k.createLinearGradient(0, 0, w, h);\n    g.addColorStop(0, \"#FF6A3D\");\n    g.addColorStop(1, \"#FF4A2C\");\n    k.fillStyle = g;\n    k.fillRect(0, 0, w, h);\n    k.save();\n    k.translate(0, oy);\n    txt(k, \"Offer ends in\", w / 2, 34, `800 15px ${JP}`, \"#fff\", \"center\");\n    [\"HRS\", \"MIN\", \"SEC\"].forEach((lab, gi) => {\n        const x = X0 + gi * (GW + SEP);\n        for (let j = 0; j < 2; j++) {\n            const p = gi * 2 + j, xx = x + j * (TW + 4);\n            if (was[p] !== now[p])\n                flip(xx, was[p], now[p], fp);\n            else\n                tile(xx, now[p], 2);\n        }\n        txt(k, lab, x + GW / 2, TY + TH + 16, `700 11px ${JP}`, \"rgba(255,255,255,.9)\", \"center\", \"middle\");\n        if (gi < 2)\n            txt(k, \":\", x + GW + SEP / 2, TY + TH / 2, `800 26px ${EN}`, \"#fff\", \"center\", \"middle\");\n    });\n    btn(k, w / 2 - 75, 132, 150, 28, \"Claim now\", \"#fff\", C.acc, 12);\n    k.restore();\n};"
  },
  {
    "assetNumber": 1189,
    "techniqueNumber": 179,
    "motionPromptId": "165",
    "upstreamId": "lp2#21",
    "title": "动态波浪分隔线 · Animated shape divider",
    "whySaved": "区块衔接处以两层半透明柔和波浪反向低速漂移，打破生硬直线分割营造呼吸感。",
    "useTag": "ambient",
    "accent": "#ff816c",
    "cycleSec": 4.7,
    "cellIndex": 20,
    "elementCode": "CELLS[20] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const a = 2 * Math.PI * u / CYC;\n    const wave = (base, A1, L1, p1, A2, L2, p2) => { k.beginPath(); k.moveTo(0, VH + 1); for (let x = 0; x <= VW + 4; x += 4)\n        k.lineTo(x, base + A1 * Math.sin(2 * Math.PI * x / L1 + p1) + A2 * Math.sin(2 * Math.PI * x / L2 + p2)); k.lineTo(VW, VH + 1); k.closePath(); };\n    view(k, () => {\n        const g = k.createLinearGradient(0, 0, 0, 120);\n        g.addColorStop(0, \"#3B64E8\");\n        g.addColorStop(1, \"#8FA9F7\");\n        k.fillStyle = g;\n        k.fillRect(0, 0, VW, VH);\n        k.fillStyle = \"rgba(255,255,255,.9)\";\n        k.beginPath();\n        k.arc(430, 44, 22, 0, 7);\n        k.fill();\n        txt(k, \"Summer Edition\", 34, 42, `800 22px ${JP}`, \"#fff\");\n        btn(k, 34, 56, 96, 24, \"Learn more\", \"#fff\", C.blue, 11);\n        k.fillStyle = \"rgba(255,255,255,.45)\";\n        wave(100, 8, 260, a + 1, 4, 130, -2 * a);\n        k.fill();\n        k.fillStyle = \"#fff\";\n        wave(110, 9, 300, -a, 3.5, 110, 2 * a + 0.5);\n        k.fill();\n        txt(k, \"Featured plans\", 34, 146, `800 15px ${JP}`, C.ink);\n        bars(k, 170, 140, 290, 1, C.faint, 6);\n        bars(k, 34, 156, 200, 1, C.faint, 5);\n    });\n};"
  },
  {
    "assetNumber": 1190,
    "techniqueNumber": 180,
    "motionPromptId": "166",
    "upstreamId": "lp2#22",
    "title": "点赞微交互 · Like button animation",
    "whySaved": "点击瞬间爱心填红并弹性放大至 1.45 倍，四周绽开细碎欢呼粒子同时计数顺滑加一。",
    "useTag": "interaction",
    "accent": "#ffc769",
    "cycleSec": 4.7,
    "cellIndex": 21,
    "elementCode": "CELLS[21] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const ON = 0.9, OFF = 3.3, HX = 266, HY = 118;\n    const liked = u >= ON && u < OFF, d = u - ON, d2 = u - OFF;\n    let sc = 1;\n    if (d >= 0 && d < 1.2)\n        sc = d < 0.12 ? lerp(0.78, 1.45, eOut(d / 0.12)) : 1 + 0.45 * Math.exp(-7 * (d - 0.12)) * Math.cos((d - 0.12) * 15);\n    else if (d < 0 && d > -0.1)\n        sc = 1 - 0.22 * (1 + d / 0.1);\n    if (d2 >= -0.1 && d2 < 0.3)\n        sc = 1 - 0.16 * Math.sin(Math.PI * clamp((d2 + 0.1) / 0.4));\n    const cur = t => path([[0, 430, 205], [0.5, 276, 130], [1.25, 276, 130], [1.8, 430, 160], [2.75, 430, 160], [3.1, 276, 130], [3.55, 276, 130], [4.1, 430, 205], [4.7, 430, 205]], t);\n    const [cx, cy] = cur(u);\n    view(k, () => {\n        k.fillStyle = C.soft;\n        k.fillRect(0, 0, VW, VH);\n        k.fillStyle = \"#fff\";\n        rr(k, 16, 12, 479, 144, 12);\n        k.fill();\n        pic(k, 28, 24, 200, 120, 1, 8);\n        k.fillStyle = C.blueL;\n        k.beginPath();\n        k.arc(258, 40, 11, 0, 7);\n        k.fill();\n        txt(k, \"sample_trip\", 276, 44.5, `700 13px ${EN}`, C.ink);\n        bars(k, 248, 62, 220, 2, C.faint, 6, 12, 0.7);\n        if (d >= 0.08 && d < 0.6) {\n            const f = (d - 0.08) / 0.5;\n            k.strokeStyle = `rgba(242,61,92,${0.5 * (1 - f)})`;\n            k.lineWidth = 2;\n            k.beginPath();\n            k.arc(HX, HY, 15 + 18 * eOut(f), 0, 7);\n            k.stroke();\n            for (let i = 0; i < 6; i++) {\n                const an = -Math.PI / 2 + i * Math.PI / 3, r = 24 + 13 * eOut(f);\n                k.fillStyle = [HEART, \"#FFB020\", C.acc][i % 3];\n                k.globalAlpha = 1 - f;\n                k.beginPath();\n                k.arc(HX + Math.cos(an) * r, HY + Math.sin(an) * r, 2.4 * (1 - 0.5 * f), 0, 7);\n                k.fill();\n            }\n            k.globalAlpha = 1;\n        }\n        k.save();\n        k.translate(HX, HY + 2);\n        k.scale(sc, sc);\n        heartPath(k, 14.5);\n        if (liked) {\n            k.fillStyle = HEART;\n            k.fill();\n        }\n        else {\n            k.lineWidth = 2.4;\n            k.strokeStyle = C.ink;\n            k.lineJoin = \"round\";\n            k.stroke();\n        }\n        k.restore();\n        const nf = liked ? eOut(P(d, 0.05, 0.35)) : eOut(P(d2, 0.05, 0.35)), up = liked;\n        k.save();\n        k.beginPath();\n        k.rect(292, HY - 13, 60, 26);\n        k.clip();\n        const A = up ? \"128\" : \"129\", Bn = up ? \"129\" : \"128\", dir = up ? -1 : 1, sh = 26 * nf * dir;\n        const fA = `800 18px ${EN}`;\n        if (u < ON || (d2 >= 0 && nf >= 1) || (liked && nf >= 1))\n            txt(k, liked ? \"129\" : \"128\", 294, HY + 1, fA, liked ? HEART : C.ink, \"left\", \"middle\");\n        else {\n            txt(k, A, 294, HY + 1 + sh, fA, up ? C.ink : HEART, \"left\", \"middle\");\n            txt(k, Bn, 294, HY + 1 + sh - 26 * dir, fA, up ? HEART : C.ink, \"left\", \"middle\");\n        }\n        k.restore();\n        click(k, cx, cy, u, [ON, OFF]);\n    });\n};"
  },
  {
    "assetNumber": 1191,
    "techniqueNumber": 181,
    "motionPromptId": "167",
    "upstreamId": "lp2#23",
    "title": "向下滚动提示 · Scroll-down cue",
    "whySaved": "满屏首视觉底端一抹克制的循环微动效——鼠标滚轮小点或双箭头缓缓下落，礼貌引导下滑。",
    "useTag": "navigation",
    "accent": "#8983ff",
    "cycleSec": 4.7,
    "cellIndex": 22,
    "elementCode": "CELLS[22] = (k, w, h, u) => {\n    u = snapU(u);\n    frame(k);\n    const T = CYC / 3, f = mod(u, T) / T;\n    view(k, () => {\n        k.fillStyle = \"#FFF4EA\";\n        k.fillRect(0, 0, VW, VH);\n        txt(k, \"Welcome to\", 40, 40, `800 22px ${JP}`, C.ink);\n        txt(k, \"the summit lodge.\", 40, 70, `800 22px ${JP}`, C.ink);\n        bars(k, 40, 84, 170, 2, \"#EAD9CB\");\n        pic(k, 286, 10, 200, 92, 1, 10);\n        const mx = VW / 2;\n        txt(k, \"SCROLL\", mx, 116, `800 11px ${EN}`, C.ink, \"center\", \"middle\", \"3px\");\n        k.strokeStyle = C.ink;\n        k.lineWidth = 2.2;\n        rr(k, mx - 12, 126, 24, 38, 12);\n        k.stroke();\n        const dy = eIOs(clamp(f / 0.7)) * 14, da = 1 - clamp((f - 0.45) / 0.3);\n        k.fillStyle = `rgba(255,90,44,${da})`;\n        rr(k, mx - 2.5, 133 + dy, 5, 9, 2.5);\n        k.fill();\n        [mx - 40, mx + 40].forEach(x => { for (let j = 0; j < 2; j++) {\n            const ff = mod(f + j * 0.5, 1), yy = 128 + ff * 24, al = Math.sin(Math.PI * ff);\n            k.strokeStyle = `rgba(28,35,51,${0.8 * al})`;\n            k.lineWidth = 2.5;\n            k.lineCap = \"round\";\n            k.lineJoin = \"round\";\n            k.beginPath();\n            k.moveTo(x - 8, yy);\n            k.lineTo(x, yy + 8);\n            k.lineTo(x + 8, yy);\n            k.stroke();\n        } });\n    });\n};"
  },
  {
    "assetNumber": 1192,
    "techniqueNumber": 182,
    "motionPromptId": "168",
    "upstreamId": "lp2#24",
    "title": "首屏背景视频 · Background video",
    "whySaved": "首屏铺满静音无缝循环的氛围实拍视频，左侧压一层柔和暗渐变确保大标题始终锐利易读。",
    "useTag": "ambient",
    "accent": "#69efd0",
    "cycleSec": 4.7,
    "fit": "native",
    "cellIndex": 23,
    "elementCode": "function cloud(k, x, y, s, a) { k.fillStyle = `rgba(255,255,255,${a})`; k.beginPath(); k.ellipse(x, y, 30 * s, 10 * s, 0, 0, 7); k.ellipse(x - 12 * s, y - 6 * s, 14 * s, 11 * s, 0, 0, 7); k.ellipse(x + 8 * s, y - 10 * s, 17 * s, 14 * s, 0, 0, 7); k.fill(); }\nCELLS[23] = (k, w, h, u) => {\n    u = snapU(u);\n    const f = u / CYC, dy = (h - 168) * 0.62, oy = (h - 168) * 0.5;\n    const g = k.createLinearGradient(0, 0, 0, 120 + dy);\n    g.addColorStop(0, \"#7C9EF4\");\n    g.addColorStop(1, \"#DCE5FF\");\n    k.fillStyle = g;\n    k.fillRect(0, 0, w, h);\n    k.fillStyle = \"rgba(255,240,230,.95)\";\n    k.beginPath();\n    k.arc(400, 66 + dy * 0.45, 20, 0, 7);\n    k.fill();\n    for (let x = -170; x < w + 170; x += 170) {\n        const xx = x + mod(f * 170, 170);\n        cloud(k, xx + 40, 30 + dy * 0.3, 0.7, 0.75);\n        cloud(k, xx + 120, 58 + dy * 0.4, 0.55, 0.6);\n    }\n    for (let x = -340; x < w + 340; x += 340) {\n        const xx = x + mod(f * 340, 340);\n        cloud(k, xx + 90, 44 + dy * 0.35, 1.15, 0.95);\n        cloud(k, xx + 260, 86 + dy * 0.5, 0.9, 0.9);\n    }\n    k.save();\n    k.translate(0, dy);\n    mount(k, w, 132, [[0, 0.78], [0.18, 0.66], [0.36, 0.76], [0.6, 0.62], [0.82, 0.74], [1, 0.68]], \"#6E8CEB\", 0);\n    k.restore();\n    const sea = (y0, A, L, ph, col) => { k.fillStyle = col; k.beginPath(); k.moveTo(0, h + 1); for (let x = 0; x <= w + 4; x += 4)\n        k.lineTo(x, y0 + dy + A * Math.sin(2 * Math.PI * x / L + ph)); k.lineTo(w, h + 1); k.closePath(); k.fill(); };\n    sea(118, 2.5, 90, -2 * Math.PI * f, \"#4B6BDB\");\n    sea(130, 3, 60, 2 * Math.PI * f * 2, \"#3B5CCF\");\n    sea(146, 2.5, 120, -2 * Math.PI * f, \"#2E4DB8\");\n    k.fillStyle = \"rgba(28,35,51,.12)\";\n    k.fillRect(0, 0, w, h);\n    {\n        const sg = k.createLinearGradient(0, 0, 300, 0);\n        sg.addColorStop(0, \"rgba(20,28,64,.45)\");\n        sg.addColorStop(1, \"rgba(20,28,64,0)\");\n        k.fillStyle = sg;\n        k.fillRect(0, 0, 300, h);\n    }\n    k.save();\n    k.translate(0, oy);\n    k.save();\n    k.shadowColor = \"rgba(16,24,60,.55)\";\n    k.shadowBlur = 10;\n    k.shadowOffsetY = 2;\n    txt(k, \"Set out now.\", 34, 60, `800 28px ${JP}`, \"#fff\", \"left\", \"alphabetic\", \"1px\");\n    k.restore();\n    bars(k, 34, 74, 160, 1, \"rgba(255,255,255,.85)\");\n    btn(k, 34, 92, 96, 26, \"Book now\");\n    k.restore();\n    const py = h - 34;\n    k.fillStyle = \"rgba(14,18,28,.5)\";\n    rr(k, w - 91, py, 76, 24, 12);\n    k.fill();\n    k.fillStyle = \"#fff\";\n    k.fillRect(w - 76, py + 6, 3.5, 12);\n    k.fillRect(w - 69, py + 6, 3.5, 12);\n    k.beginPath();\n    k.moveTo(w - 49, py + 9);\n    k.lineTo(w - 45, py + 9);\n    k.lineTo(w - 40, py + 5);\n    k.lineTo(w - 40, py + 19);\n    k.lineTo(w - 45, py + 15);\n    k.lineTo(w - 49, py + 15);\n    k.closePath();\n    k.fill();\n    k.strokeStyle = \"#fff\";\n    k.lineWidth = 1.6;\n    k.lineCap = \"round\";\n    k.beginPath();\n    k.moveTo(w - 35, py + 9);\n    k.lineTo(w - 29, py + 15);\n    k.moveTo(w - 29, py + 9);\n    k.lineTo(w - 35, py + 15);\n    k.stroke();\n};"
  }
] as const

// Retired ui_component items in lp2 (#14-#16, #18-#20) stay in assets/collections and re-tag to atomic techniques.
const LP2_RETIRED_UI_TECHNIQUES: Record<number, readonly number[]> = {
  1183: [43],      // Floating label -> Ease in-out
  1184: [],        // Inline validation (form logic feedback)
  1185: [50, 46],  // Loading button -> Shape morph + Pop-in
  1186: [55],      // Lightbox -> Shared element view transition
  1187: [144],     // Hotspots -> Pulse
  1188: [260],     // Countdown timer -> Split-flap display
}

const LP2_MATTE_BG: Record<number, string> = {
  1180: "#ffffff",
  1181: "#FFF3EA",
  1182: "#ffffff",
  1183: "#F3F5F9",
  1184: "#ffffff",
  1185: "#E1E8FF",
  1190: "#F3F5F9",
  1191: "#FFF4EA",
}

export const LP2_DEMOS: SeedMotionDemo[] = ITEMS.map(item => {
  const retagged = LP2_RETIRED_UI_TECHNIQUES[item.assetNumber]
  const explicitMatte = LP2_MATTE_BG[item.assetNumber]
  const fit = 'fit' in item ? item.fit : explicitMatte ? "matte" : "frame"
  return buildPackDemo({
    ...item,
    ...(retagged
      ? { techniqueNumber: null, techniqueNumbers: retagged, retiredTechniqueNumber: item.techniqueNumber, primaryDemo: false }
      : {}),
    pack: "lp2",
    width: 511,
    height: 168,
    stillU: 'stillU' in item ? item.stillU : 2.2,
    fit,
    matteBg: 'matteBg' in item ? item.matteBg : (explicitMatte ?? "#E9EDF4"),
    surfaceTone: 'surfaceTone' in item ? item.surfaceTone : "light",
    kitCode: KIT,
  })
})
