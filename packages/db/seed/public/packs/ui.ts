// Motion Prompt pack "ui" · MIT License — Copyright (c) 2026 Shohei Ohtaki
// Localized to English canvas labels and adapted for Glim's full-bleed React/Canvas sandbox.
import { buildPackDemo, type SeedMotionDemo } from './stage.js'

const KIT = "const CW = 542, CH = 191, CYC = 4.5;\nconst C = {\n    bg: \"#f5f3f1\",\n    card: \"#ffffff\",\n    border: \"#dcdbdb\",\n    dot: \"#dddddd\",\n    url: \"#eeeeeb\",\n    sep: \"#ecebe9\",\n    line: \"#e6e4e3\",\n    line2: \"#d6d4d2\",\n    block: \"#f0efed\",\n    ink: \"#111111\",\n    en: \"#7b7975\",\n    hint: \"#868482\",\n    blue: \"#1f5ae8\",\n    lb: \"#eef3fe\",\n    mb: \"#cad9f9\",\n    sb: \"#a3bef7\",\n    scroll: \"#c9c7c5\",\n    dark: \"#26282c\"\n};\nconst JP = \"system-ui,-apple-system,\\\"Segoe UI\\\",\\\"Helvetica Neue\\\",sans-serif\";\nconst NUMF = \"system-ui,-apple-system,\\\"Helvetica Neue\\\",sans-serif\";\nlet X = null;\nconst ui = draw => (k, w, h, u) => { X = k; k.fillStyle = C.card; k.fillRect(0, 0, w, h); draw(w, h, u); };\nconst clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));\nconst seg = (t, a, b) => clamp((t - a) / (b - a));\nconst eo = x => 1 - Math.pow(1 - x, 3);\nconst eio = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;\nconst lerp = (a, b, k) => a + (b - a) * k;\nfunction rr(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); X.beginPath(); X.moveTo(x + r, y); X.arcTo(x + w, y, x + w, y + h, r); X.arcTo(x + w, y + h, x, y + h, r); X.arcTo(x, y + h, x, y, r); X.arcTo(x, y, x + w, y, r); X.closePath(); }\nfunction fillRR(x, y, w, h, r, c) { rr(x, y, w, h, r); X.fillStyle = c; X.fill(); }\nfunction strokeRR(x, y, w, h, r, c, lw = 1.5) { rr(x, y, w, h, r); X.strokeStyle = c; X.lineWidth = lw; X.stroke(); }\nfunction bar(x, y, w, c = C.line, h = 9) { fillRR(x, y, w, h, h / 2, c); }\nfunction text(s, x, y, size, color, weight = 500, align = \"left\", font = JP) { X.font = `${weight} ${size}px ${font}`; X.fillStyle = color; X.textAlign = align; X.textBaseline = \"middle\"; X.fillText(s, x, y); }\nfunction tw(s, size, weight = 500, font = JP) { X.font = `${weight} ${size}px ${font}`; return X.measureText(s).width; }\nfunction circle(x, y, r, c) { X.beginPath(); X.arc(x, y, r, 0, Math.PI * 2); X.fillStyle = c; X.fill(); }\nfunction ring(x, y, r, c, lw = 2) { X.beginPath(); X.arc(x, y, r, 0, Math.PI * 2); X.strokeStyle = c; X.lineWidth = lw; X.stroke(); }\nfunction shadowed(fn, blur = 18, oy = 6, a = 0.14) { X.save(); X.shadowColor = `rgba(20,24,40,${a})`; X.shadowBlur = blur; X.shadowOffsetY = oy; fn(); X.restore(); }\nfunction chevron(x, y, s, rot, c, lw = 2.2) { X.save(); X.translate(x, y); X.rotate(rot); X.beginPath(); X.moveTo(-s, -s / 2); X.lineTo(0, s / 2); X.lineTo(s, -s / 2); X.strokeStyle = c; X.lineWidth = lw; X.lineCap = \"round\"; X.lineJoin = \"round\"; X.stroke(); X.restore(); }\nfunction check(x, y, s, c, lw = 2.6) { X.beginPath(); X.moveTo(x - s, y); X.lineTo(x - s * 0.3, y + s * 0.7); X.lineTo(x + s, y - s * 0.7); X.strokeStyle = c; X.lineWidth = lw; X.lineCap = \"round\"; X.lineJoin = \"round\"; X.stroke(); }\nfunction mountains(x, y, w, h, tint = 0) {\n    X.save();\n    rr(x, y, w, h, 8);\n    X.clip();\n    X.fillStyle = tint ? \"#e3ebfd\" : C.lb;\n    X.fillRect(x, y, w, h);\n    X.fillStyle = C.mb;\n    X.beginPath();\n    X.moveTo(x, y + h);\n    X.lineTo(x + w * 0.28, y + h * 0.42);\n    X.lineTo(x + w * 0.5, y + h * 0.72);\n    X.lineTo(x + w * 0.72, y + h * 0.35);\n    X.lineTo(x + w, y + h * 0.8);\n    X.lineTo(x + w, y + h);\n    X.fill();\n    X.fillStyle = C.sb;\n    X.beginPath();\n    X.moveTo(x + w * 0.3, y + h);\n    X.lineTo(x + w * 0.55, y + h * 0.62);\n    X.lineTo(x + w * 0.8, y + h);\n    X.fill();\n    circle(x + w * 0.82, y + h * 0.26, Math.min(w, h) * 0.09, C.mb);\n    X.restore();\n}\nfunction track(keys, t) {\n    if (t <= keys[0][0])\n        return [keys[0][1], keys[0][2]];\n    for (let i = 1; i < keys.length; i++) {\n        const a = keys[i - 1], b = keys[i];\n        if (t <= b[0]) {\n            const k = eio((t - a[0]) / (b[0] - a[0] || 1));\n            return [lerp(a[1], b[1], k), lerp(a[2], b[2], k)];\n        }\n    }\n    const l = keys[keys.length - 1];\n    return [l[1], l[2]];\n}\nfunction ripple(x, y, clicks, t) {\n    for (const c of clicks) {\n        const k = (t - c) / 0.45;\n        if (k >= 0 && k <= 1) {\n            ring(x, y, 7 + 22 * eo(k), `rgba(31,90,232,${0.75 * (1 - k)})`, 3);\n        }\n    }\n}\nfunction pointer(keys, clicks, t) {\n    const [x, y] = track(keys, t);\n    ripple(x, y, clicks, t);\n    const pressed = clicks.some(c => t >= c - 0.07 && t < c + 0.1);\n    X.save();\n    X.translate(x, y);\n    const s = pressed ? 1 : 1.18;\n    X.scale(s, s);\n    X.beginPath();\n    X.moveTo(0, 0);\n    X.lineTo(0, 22);\n    X.lineTo(5.5, 17);\n    X.lineTo(9.5, 26);\n    X.lineTo(13, 24.5);\n    X.lineTo(9, 15.8);\n    X.lineTo(16, 15.8);\n    X.closePath();\n    X.lineJoin = \"round\";\n    X.strokeStyle = \"#fff\";\n    X.lineWidth = 3;\n    X.stroke();\n    X.fillStyle = \"#111\";\n    X.fill();\n    X.restore();\n}\nfunction finger(keys, downs, t, visible) {\n    if (!visible)\n        return;\n    const [x, y] = track(keys, t);\n    ripple(x, y, downs, t);\n    circle(x, y, 17, \"rgba(17,17,17,.24)\");\n    ring(x, y, 17, \"rgba(255,255,255,.95)\", 2.5);\n}\nfunction pageLines(x, y, w) { bar(x, y, w * 0.45, C.line2, 11); bar(x, y + 24, w, C.line); bar(x, y + 42, w * 0.78, C.line); }\nconst CELLS = [];"

const ITEMS = [
  {
    "assetNumber": 1080,
    "techniqueNumber": 87,
    "motionPromptId": "049",
    "upstreamId": "ui#01",
    "title": "模态对话框 · Modal dialog",
    "whySaved": "屏幕中央弹出浮窗并压暗背景，要求用户先完成确认或填写再回到原界面。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 0,
    "elementCode": "CELLS[0] = ui((w, h, t) => {\n    pageLines(24, 18, 494);\n    fillRR(24, 92, 120, 36, 8, C.blue);\n    text(\"Open\", 84, 110, 16, \"#fff\", 600, \"center\");\n    fillRR(170, 92, 348, 36, 8, C.block);\n    fillRR(24, 142, 494, 38, 8, C.block);\n    const a = eo(seg(t, 1, 1.32)) * (1 - eio(seg(t, 3.3, 3.58)));\n    if (a > 0) {\n        X.fillStyle = `rgba(18,20,28,${0.42 * a})`;\n        X.fillRect(0, 0, w, h);\n        X.save();\n        X.globalAlpha = a;\n        X.translate(271, 97);\n        const s = 0.9 + 0.1 * a;\n        X.scale(s, s);\n        shadowed(() => fillRR(-140, -70, 280, 140, 12, \"#fff\"), 24, 8, 0.25);\n        bar(-116, -48, 120, C.ink, 11);\n        bar(-116, -20, 232);\n        bar(-116, -2, 180);\n        fillRR(28, 26, 88, 30, 7, C.blue); text(\"OK\", 72, 41, 12, \"#fff\", 700, \"center\");\n        X.strokeStyle = \"#9a9896\";\n        X.lineWidth = 2.2;\n        X.lineCap = \"round\";\n        X.beginPath();\n        X.moveTo(110, -54);\n        X.lineTo(120, -44);\n        X.moveTo(120, -54);\n        X.lineTo(110, -44);\n        X.stroke();\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 86, 114], [1.5, 86, 114], [3, 389, 50], [3.5, 389, 50], [4.2, w + 30, h + 30]], [1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1081,
    "techniqueNumber": 88,
    "motionPromptId": "050",
    "upstreamId": "ui#02",
    "title": "抽屉面板 · Drawer (Off-canvas)",
    "whySaved": "从屏幕左侧或右侧平滑滑出的辅助面板，收纳导航、详情或筛选器且不离开当前页。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 1,
    "elementCode": "CELLS[1] = ui((w, h, t) => {\n    strokeRR(24, 14, 110, 34, 8, C.line2, 1.5);\n    text(\"Menu\", 79, 31, 15, \"#555\", 600, \"center\");\n    bar(160, 26, 140, C.line2, 11);\n    pageLines(24, 70, 494);\n    fillRR(24, 138, 494, 42, 8, C.block);\n    const a = eo(seg(t, 1, 1.38)) * (1 - eio(seg(t, 3.3, 3.65)));\n    if (a > 0) {\n        X.fillStyle = `rgba(18,20,28,${0.36 * a})`;\n        X.fillRect(0, 0, w, h);\n        const pw = 210, px = -pw + pw * a;\n        shadowed(() => { X.fillStyle = \"#fff\"; X.fillRect(px, 0, pw, h); }, 22, 0, 0.25);\n        circle(px + 34, 32, 14, C.mb);\n        bar(px + 58, 27, 100, C.line2, 10);\n        for (let i = 0; i < 4; i++) {\n            const y = 62 + i * 32;\n            if (i === 0)\n                fillRR(px + 12, y - 2, pw - 24, 28, 6, C.lb);\n            fillRR(px + 22, y + 5, 14, 14, 3, i === 0 ? C.blue : C.line2);\n            bar(px + 46, y + 7, 90 + (i % 2) * 30, i === 0 ? C.sb : C.line);\n        }\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 70, 34], [1.6, 70, 34], [3, 420, 120], [3.6, 420, 120], [4.2, w + 30, h + 30]], [1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1082,
    "techniqueNumber": 89,
    "motionPromptId": "051",
    "upstreamId": "ui#03",
    "title": "底部面板 · Bottom sheet",
    "whySaved": "自屏幕底部圆角升起的交互抽屉，适配单手拇指操作，并支持向下拖拽顺手关闭。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 2,
    "elementCode": "CELLS[2] = ui((w, h, t) => {\n    pageLines(24, 16, 494);\n    fillRR(24, 76, 239, 54, 8, C.block);\n    fillRR(279, 76, 239, 54, 8, C.block);\n    fillRR(186, 144, 170, 36, 18, C.blue);\n    text(\"View details\", 271, 162, 15, \"#fff\", 600, \"center\");\n    const open = eo(seg(t, 1.05, 1.45));\n    const drag = eio(seg(t, 3, 3.6));\n    const a = open * (1 - drag);\n    if (open > 0 && a > 0.001) {\n        X.fillStyle = `rgba(18,20,28,${0.36 * a})`;\n        X.fillRect(0, 0, w, h);\n        const sh = 136, sy = h - sh * a;\n        shadowed(() => { rr(0, sy, w, sh + 20, 18); X.fillStyle = \"#fff\"; X.fill(); }, 22, -4, 0.2);\n        fillRR(w / 2 - 26, sy + 10, 52, 6, 3, C.line2);\n        bar(28, sy + 30, 160, C.ink, 11);\n        for (let i = 0; i < 2; i++) {\n            const y = sy + 56 + i * 36;\n            fillRR(28, y, 26, 26, 6, i ? C.mb : C.blue);\n            bar(66, y + 4, 220, C.line);\n            bar(66, y + 17, 140, C.line, 7);\n        }\n    }\n    const sy = h - 136 * a;\n    finger([[0.3, 271, 162], [1.6, 271, 162], [2.75, w / 2, h - 136 + 13], [3, w / 2, h - 136 + 13], [3.6, w / 2, h + 10]], [1, 3], t, (t > 0.6 && t < 1.6) || (t > 2.75 && t < 3.6));\n});"
  },
  {
    "assetNumber": 1083,
    "techniqueNumber": 90,
    "motionPromptId": "052",
    "upstreamId": "ui#04",
    "title": "折叠面板 · Accordion",
    "whySaved": "点击标题行就地平滑展开或收起隐藏正文，最适合长问答或分组设置项快速浏览。",
    "useTag": "ui_component",
    "accent": "#ffc769",
    "cycleSec": 4.5,
    "cellIndex": 3,
    "elementCode": "CELLS[3] = ui((w, h, t) => {\n    const ex = eio(seg(t, 1, 1.35)) * (1 - eio(seg(t, 3.3, 3.62)));\n    let y = 12;\n    const H0 = 34, EX = 58;\n    for (let i = 0; i < 3; i++) {\n        const extra = i === 0 ? EX * ex : 0;\n        strokeRR(24, y, 494, H0 + extra, 8, i === 0 && ex > 0.05 ? C.sb : C.line2, 1.5);\n        bar(42, y + 12, [180, 220, 150][i], i === 0 && ex > 0.05 ? C.blue : C.line2, 10);\n        chevron(494, y + 17, 6, i === 0 ? Math.PI * ex : 0, i === 0 && ex > 0.05 ? C.blue : \"#9a9896\");\n        if (i === 0 && ex > 0) {\n            X.save();\n            rr(24, y, 494, H0 + extra, 8);\n            X.clip();\n            X.globalAlpha = ex;\n            bar(42, y + H0 + 6, 420);\n            bar(42, y + H0 + 24, 320);\n            X.restore();\n        }\n        y += H0 + extra + 6;\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 300, 31], [1.6, 300, 31], [3, 300, 31], [3.55, 300, 31], [4.2, w + 30, h + 30]], [1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1084,
    "techniqueNumber": 91,
    "motionPromptId": "053",
    "upstreamId": "ui#05",
    "title": "下拉选择框 · Dropdown (select)",
    "whySaved": "点击输入框向下轻盈展开定长选项浮层，点选条目后回填文本并干脆收起。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 4,
    "elementCode": "CELLS[4] = ui((w, h, t) => {\n    bar(24, 14, 90, C.line2, 10);\n    const open = eo(seg(t, 1, 1.25)) * (1 - eio(seg(t, 2.3, 2.45)));\n    const chosen = seg(t, 2.32, 2.42) * (1 - seg(t, 3.9, 4.08));\n    const ph = (1 - seg(t, 2.2, 2.3)) + seg(t, 4.1, 4.3);\n    strokeRR(24, 34, 260, 38, 8, open > 0.1 || (chosen > 0 && t < 2.9) ? C.blue : C.line2, open > 0.1 ? 2 : 1.5);\n    if (ph > 0) {\n        X.globalAlpha = clamp(ph);\n        text(\"Select a city\", 40, 53, 15, \"#9a9896\", 500);\n        X.globalAlpha = 1;\n    }\n    if (chosen > 0) {\n        X.globalAlpha = chosen;\n        text(\"Kyoto\", 40, 53, 16, C.ink, 600);\n        X.globalAlpha = 1;\n    }\n    chevron(262, 52, 5, Math.PI * open, \"#777\");\n    fillRR(310, 34, 208, 70, 8, C.block);\n    bar(310, 120, 208);\n    bar(310, 138, 160);\n    bar(24, 150, 200);\n    bar(24, 168, 150);\n    if (open > 0) {\n        X.save();\n        X.globalAlpha = open;\n        const oy = 78 - 6 * (1 - open);\n        shadowed(() => fillRR(24, oy, 260, 112, 8, \"#fff\"), 18, 6, 0.18);\n        strokeRR(24, oy, 260, 112, 8, C.border, 1);\n        const hi = seg(t, 1.55, 1.75) > 0 ? (t < 1.95 ? 1 : 2) : -1;\n        [\"Tokyo\", \"Osaka\", \"Kyoto\", \"Sapporo\"].forEach((s, i) => { const yy = oy + 4 + i * 26; if (i === hi + (hi === 1 ? 0 : 0) && hi >= 0)\n            fillRR(28, yy, 252, 26, 5, C.lb); text(s, 40, yy + 13, 15, i === hi ? C.blue : \"#444\", i === hi ? 600 : 500); });\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 200, 56], [1.25, 200, 56], [1.6, 170, 121], [2, 170, 147], [2.45, 170, 147], [3.2, 170, 147], [4.2, w + 30, h + 30]], [1, 2.3], t);\n});"
  },
  {
    "assetNumber": 1085,
    "techniqueNumber": 92,
    "motionPromptId": "054",
    "upstreamId": "ui#06",
    "title": "文字提示 · Tooltip",
    "whySaved": "指针悬停在图标或缩写上方时轻巧浮现的一行短提示，移开即刻消失不占版面。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 5,
    "elementCode": "CELLS[5] = ui((w, h, t) => {\n    pageLines(24, 16, 494);\n    bar(24, 116, 150, C.line2, 11);\n    ring(196, 121, 13, C.blue, 2.2);\n    text(\"?\", 196, 122, 16, C.blue, 700, \"center\", NUMF);\n    fillRR(24, 146, 494, 34, 8, C.block);\n    const a = eo(seg(t, 1.15, 1.35)) * (1 - seg(t, 3.25, 3.45));\n    if (a > 0) {\n        X.save();\n        X.globalAlpha = a;\n        const yy = 64 + 6 * (1 - a);\n        fillRR(196 - 92, yy, 184, 36, 8, C.dark);\n        X.beginPath();\n        X.moveTo(196 - 8, yy + 36);\n        X.lineTo(196, yy + 44);\n        X.lineTo(196 + 8, yy + 36);\n        X.fillStyle = C.dark;\n        X.fill();\n        text(\"Short helpful hint\", 196, yy + 18, 15, \"#fff\", 600, \"center\");\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [1.05, 200, 126], [3.15, 200, 126], [4.1, w + 30, h + 30]], [], t);\n});"
  },
  {
    "assetNumber": 1086,
    "techniqueNumber": 93,
    "motionPromptId": "055",
    "upstreamId": "ui#07",
    "title": "气泡卡片 · Popover",
    "whySaved": "点击触发元素后贴身弹出的轻量交互小面板，可承载简短说明、开关或确认操作。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 6,
    "elementCode": "CELLS[6] = ui((w, h, t) => {\n    pageLines(24, 16, 494);\n    strokeRR(24, 112, 108, 36, 8, C.blue, 2);\n    text(\"Details\", 78, 130, 15, C.blue, 600, \"center\");\n    fillRR(24, 160, 494, 22, 6, C.block);\n    const a = eo(seg(t, 1, 1.28)) * (1 - eio(seg(t, 3.3, 3.5)));\n    if (a > 0) {\n        X.save();\n        X.globalAlpha = a;\n        X.translate(6 * (1 - a), 0);\n        const px = 156, py = 62, pw = 300, ph = 120;\n        shadowed(() => { fillRR(px, py, pw, ph, 10, \"#fff\"); }, 22, 6, 0.2);\n        strokeRR(px, py, pw, ph, 10, C.border, 1);\n        X.beginPath();\n        X.moveTo(px + 1, 122);\n        X.lineTo(px - 10, 130);\n        X.lineTo(px + 1, 138);\n        X.fillStyle = \"#fff\";\n        X.fill();\n        X.beginPath();\n        X.moveTo(px, 122);\n        X.lineTo(px - 10, 130);\n        X.lineTo(px, 138);\n        X.strokeStyle = C.border;\n        X.lineWidth = 1;\n        X.stroke();\n        bar(px + 18, py + 18, 130, C.ink, 11);\n        bar(px + 18, py + 42, 250);\n        bar(px + 18, py + 60, 200);\n        strokeRR(px + 130, py + 82, 70, 26, 6, C.line2, 1.5);\n        fillRR(px + 210, py + 82, 72, 26, 6, C.blue);\n        text(\"OK\", px + 246, py + 95, 14, \"#fff\", 700, \"center\", NUMF);\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 84, 134], [1.6, 84, 134], [3, 402, 157], [3.5, 402, 157], [4.2, w + 30, h + 30]], [1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1087,
    "techniqueNumber": 94,
    "motionPromptId": "056",
    "upstreamId": "ui#08",
    "title": "轻提示 · Toast notification",
    "whySaved": "操作完成后从角落轻滑入场、停留两秒并自动退场的非阻塞反馈条。",
    "useTag": "ui_component",
    "accent": "#ffc769",
    "cycleSec": 4.5,
    "cellIndex": 7,
    "elementCode": "CELLS[7] = ui((w, h, t) => {\n    bar(24, 16, 90, C.line2, 10);\n    strokeRR(24, 34, 300, 34, 7, C.line2, 1.5);\n    bar(24, 82, 90, C.line2, 10);\n    strokeRR(24, 100, 300, 34, 7, C.line2, 1.5);\n    fillRR(24, 146, 110, 36, 8, C.blue);\n    text(\"Save\", 79, 164, 16, \"#fff\", 600, \"center\");\n    const tin = eo(seg(t, 1.05, 1.4)), tout = eio(seg(t, 3.2, 3.55));\n    if (tin > 0 && tout < 1) {\n        const tw0 = 214, th = 52, tx = w - 18 - tw0 + (1 - tin) * 240 + tout * 240, ty = h - 16 - th;\n        shadowed(() => fillRR(tx, ty, tw0, th, 10, C.dark), 18, 6, 0.25);\n        circle(tx + 26, ty + 24, 11, C.blue);\n        check(tx + 26, ty + 24, 5, \"#fff\", 2.4);\n        text(\"Saved\", tx + 46, ty + 24, 15, \"#fff\", 600);\n        const life = 1 - seg(t, 1.4, 3.2);\n        fillRR(tx + 10, ty + th - 7, (tw0 - 20) * life, 3, 1.5, C.sb);\n    }\n    pointer([[0.3, -30, h + 30], [0.95, 84, 168], [1.5, 84, 168], [2.2, -40, h + 40]], [1], t);\n});"
  },
  {
    "assetNumber": 1088,
    "techniqueNumber": 95,
    "motionPromptId": "057",
    "upstreamId": "ui#09",
    "title": "标签页 · Tabs",
    "whySaved": "点击同级标签时底部高亮下划线平滑追随，下方内容区轻量叠化切换视图。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 8,
    "elementCode": "CELLS[8] = ui((w, h, t) => {\n    const labs = [\"Overview\", \"Pricing\", \"Reviews\"], xs = [24, 128, 214], ws = [80, 62, 72];\n    const c1 = eio(seg(t, 1, 1.25)), c2 = eio(seg(t, 2.2, 2.45)), c3 = eio(seg(t, 3.4, 3.65));\n    const pos = c1 + c2 - 2 * c3;\n    const fi = Math.floor(pos), fr = pos - fi, gi = Math.min(2, fi + 1);\n    const ux = lerp(xs[fi], xs[gi], fr), uw = lerp(ws[fi], ws[gi], fr);\n    const act = t < 1.1 ? 0 : t < 2.3 ? 1 : t < 3.5 ? 2 : 0;\n    labs.forEach((s, i) => text(s, xs[i] + ws[i] / 2, 28, 17, i === act ? C.blue : \"#8a8886\", i === act ? 700 : 500, \"center\"));\n    X.fillStyle = C.line;\n    X.fillRect(0, 50, w, 2);\n    fillRR(ux, 48, uw, 4, 2, C.blue);\n    const tabAlpha = [\n        1 - seg(t, 1, 1.2) + seg(t, 3.45, 3.65),\n        seg(t, 1.1, 1.3) - seg(t, 2.2, 2.4),\n        seg(t, 2.3, 2.5) - seg(t, 3.4, 3.6)\n    ];\n    tabAlpha.forEach((a, i) => {\n        a = clamp(a);\n        if (a <= 0)\n            return;\n        X.save();\n        X.globalAlpha = a;\n        X.translate(0, 8 * (1 - a));\n        if (i === 0) {\n            bar(24, 70, 220, C.line2, 11);\n            bar(24, 94, 494);\n            bar(24, 112, 400);\n            fillRR(24, 134, 494, 46, 8, C.block);\n        }\n        if (i === 1) {\n            for (let k = 0; k < 3; k++) {\n                const x = 24 + k * 168;\n                fillRR(x, 68, 158, 112, 10, k === 1 ? C.lb : \"#f6f5f3\");\n                strokeRR(x, 68, 158, 112, 10, k === 1 ? C.sb : C.line, 1.5);\n                bar(x + 16, 84, 60, k === 1 ? C.blue : C.line2, 10);\n                text([\"$0\", \"$9\", \"$19\"][k], x + 16, 118, 22, k === 1 ? C.blue : \"#555\", 700, \"left\", NUMF);\n                bar(x + 16, 148, 110);\n            }\n        }\n        if (i === 2) {\n            for (let k = 0; k < 3; k++) {\n                const y = 70 + k * 38;\n                circle(40, y + 14, 14, k === 0 ? C.mb : C.line);\n                bar(64, y + 4, 120, C.line2, 10);\n                bar(64, y + 20, 360);\n            }\n        }\n        X.restore();\n    });\n    pointer([[0.3, w + 30, h + 30], [0.95, 159, 34], [1.6, 159, 34], [2.15, 250, 34], [2.8, 250, 34], [3.35, 64, 34], [3.7, 64, 34], [4.25, w + 30, h + 30]], [1, 2.2, 3.4], t);\n});"
  },
  {
    "assetNumber": 1089,
    "techniqueNumber": 96,
    "motionPromptId": "058",
    "upstreamId": "ui#10",
    "title": "轮播图 · Carousel",
    "whySaved": "横向排列的多张卡片在有限视口内左右滑动轮换，配左右箭头与底部位置圆点。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 9,
    "elementCode": "CELLS[9] = ui((w, h, t) => {\n    const p = eio(seg(t, 1, 1.4)) + eio(seg(t, 2.1, 2.5)) + eio(seg(t, 3.2, 3.6));\n    const sw = 330, gap = 18, cx = w / 2;\n    X.save();\n    X.beginPath();\n    X.rect(0, 0, w, 160);\n    X.clip();\n    for (let j = Math.floor(p) - 2; j <= Math.floor(p) + 2; j++) {\n        const x = cx - sw / 2 + (j - p) * (sw + gap), idx = ((j % 3) + 3) % 3;\n        if (idx === 0)\n            mountains(x, 14, sw, 138);\n        if (idx === 1) {\n            fillRR(x, 14, sw, 138, 8, \"#e3ebfd\");\n            circle(x + 90, 83, 34, C.mb);\n            circle(x + 165, 83, 34, C.sb);\n            circle(x + 240, 83, 34, C.mb);\n        }\n        if (idx === 2) {\n            fillRR(x, 14, sw, 138, 8, C.lb);\n            for (let k = 0; k < 5; k++) {\n                const bh = [40, 70, 55, 95, 80][k];\n                fillRR(x + 60 + k * 46, 132 - bh, 30, bh, 4, k === 3 ? C.blue : C.mb);\n            }\n        }\n    }\n    X.restore();\n    [[30, 83, Math.PI / 2], [w - 30, 83, -Math.PI / 2]].forEach(([x, y, r]) => { shadowed(() => circle(x, y, 18, \"#fff\"), 10, 3, 0.2); chevron(x, y, 5, r, \"#555\"); });\n    const act = Math.round(p) % 3;\n    for (let k = 0; k < 3; k++) {\n        const on = k === act;\n        fillRR(w / 2 - 30 + k * 22 - (on ? 4 : 0), 172, on ? 16 : 8, 8, 4, on ? C.blue : C.line2);\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, w - 28, 88], [3.4, w - 28, 88], [4.2, w + 30, h + 30]], [1, 2.1, 3.2], t);\n});"
  },
  {
    "assetNumber": 1090,
    "techniqueNumber": 97,
    "motionPromptId": "059",
    "upstreamId": "ui#11",
    "title": "开关 · Toggle switch",
    "whySaved": "用于即时生效的二元开关，白色圆钮轻快滑向另一端的同时轨道颜色柔和切换。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 10,
    "elementCode": "CELLS[10] = ui((w, h, t) => {\n    const st = [eo(seg(t, 1, 1.2)) * (1 - eo(seg(t, 3, 3.2))), eo(seg(t, 1.8, 2)) * (1 - eo(seg(t, 3.6, 3.8))), 0];\n    for (let i = 0; i < 3; i++) {\n        const y = 14 + i * 60;\n        bar(24, y + 10, [170, 140, 190][i], C.line2, 11);\n        bar(24, y + 30, [260, 220, 240][i], C.line, 8);\n        if (i < 2) {\n            X.fillStyle = C.line;\n            X.fillRect(24, y + 52, 494, 1.5);\n        }\n        const k = st[i], tx = 450, ty = y + 10;\n        fillRR(tx, ty, 64, 34, 17, k > 0.5 ? C.blue : \"#d9d7d5\");\n        if (k > 0 && k < 1) {\n            X.globalAlpha = k;\n            fillRR(tx, ty, 64, 34, 17, C.blue);\n            X.globalAlpha = 1;\n        }\n        shadowed(() => circle(tx + 17 + 30 * k, ty + 17, 13, \"#fff\"), 4, 1, 0.25);\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 486, 30], [1.35, 486, 30], [1.75, 486, 90], [2.5, 486, 90], [2.95, 486, 30], [3.25, 486, 30], [3.55, 486, 90], [3.85, 486, 90], [4.3, w + 30, h + 30]], [1, 1.8, 3, 3.6], t);\n});"
  },
  {
    "assetNumber": 1091,
    "techniqueNumber": 98,
    "motionPromptId": "060",
    "upstreamId": "ui#12",
    "title": "分段控制器 · Segmented control",
    "whySaved": "一排紧贴的胶囊选项共享一块白色滑动底托，用于 2–4 个并列视图间瞬时切换。",
    "useTag": "ui_component",
    "accent": "#ffc769",
    "cycleSec": 4.5,
    "cellIndex": 11,
    "elementCode": "CELLS[11] = ui((w, h, t) => {\n    const pos = eio(seg(t, 1, 1.25)) + eio(seg(t, 2.1, 2.35)) - 2 * eio(seg(t, 3.3, 3.55));\n    const sx = 121, sy = 12, sw = 300, sh = 40, cw = sw / 3;\n    fillRR(sx, sy, sw, sh, 10, \"#efedeb\");\n    shadowed(() => fillRR(sx + 4 + pos * cw, sy + 4, cw - 8, sh - 8, 8, C.blue), 6, 2, 0.2);\n    [\"Day\", \"Week\", \"Month\"].forEach((s, i) => { const near = 1 - clamp(Math.abs(pos - i)); text(s, sx + cw * i + cw / 2, sy + sh / 2 + 1, 17, near > 0.5 ? \"#fff\" : \"#6d6b69\", 700, \"center\"); });\n    const sets = [[30, 55, 40, 70, 50, 85, 60], [60, 40, 90, 75, 100, 55, 80], [95, 70, 110, 60, 85, 115, 100]];\n    const fi = Math.floor(pos), fr = pos - fi, gi = Math.min(2, fi + 1);\n    X.fillStyle = C.line;\n    X.fillRect(60, 182, 422, 1.5);\n    for (let k = 0; k < 7; k++) {\n        const bh = lerp(sets[fi][k], sets[gi][k], eio(fr));\n        fillRR(72 + k * 58, 180 - bh, 34, bh, 5, k === 5 ? C.blue : C.mb);\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, 276, 36], [1.6, 276, 36], [2.05, 376, 36], [2.8, 376, 36], [3.25, 176, 36], [3.7, 176, 36], [4.25, w + 30, h + 30]], [1, 2.1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1092,
    "techniqueNumber": 99,
    "motionPromptId": "061",
    "upstreamId": "ui#13",
    "title": "筛选标签 · Filter chips",
    "whySaved": "一排轻巧可多选的小胶囊，点中后亮色加勾并即时收窄下方列表结果。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 12,
    "elementCode": "CELLS[12] = ui((w, h, t) => {\n    const chips = [\"All\", \"New\", \"Top\", \"Free\"];\n    let x = 24;\n    const pos = [];\n    const on = [0, eo(seg(t, 0.95, 1.1)) * (1 - eo(seg(t, 3, 3.15))), 0, eo(seg(t, 1.75, 1.9)) * (1 - eo(seg(t, 3.6, 3.75)))];\n    chips.forEach((s, i) => {\n        const k = on[i], cw0 = tw(s, 15, 600) + 32 + (k > 0 ? 18 * k : 0);\n        fillRR(x, 12, cw0, 34, 17, k > 0.5 ? C.lb : \"#fff\");\n        strokeRR(x, 12, cw0, 34, 17, k > 0.5 ? C.blue : C.line2, 1.5);\n        if (k > 0) {\n            X.globalAlpha = k;\n            check(x + 18, 29, 5, C.blue, 2.4);\n            X.globalAlpha = 1;\n        }\n        text(s, x + 16 + 18 * k, 30, 15, k > 0.5 ? C.blue : \"#555\", 600);\n        pos.push(x + cw0 / 2);\n        x += cw0 + 10;\n    });\n    const vis = [1, 1 - Math.max(on[1], on[3]), 1 - on[3], 1];\n    for (let i = 0; i < 4; i++) {\n        const cx = 24 + (i % 2) * 252, cy = 60 + Math.floor(i / 2) * 64, a = clamp(0.12 + 0.88 * vis[i]);\n        X.save();\n        X.globalAlpha = a;\n        strokeRR(cx, cy, 242, 54, 8, C.line2, 1.5);\n        fillRR(cx + 10, cy + 10, 34, 34, 6, i === 0 ? C.mb : C.line);\n        bar(cx + 54, cy + 14, 120, C.line2, 10);\n        bar(cx + 54, cy + 32, 150, C.line, 7);\n        X.restore();\n    }\n    const w0 = tw(\"All\", 15, 600) + 32, w1 = tw(\"New\", 15, 600) + 32, w2 = tw(\"Top\", 15, 600) + 32, w3 = tw(\"Free\", 15, 600) + 32;\n    const p1a = 24 + w0 + 10 + w1 / 2 + 4, p1b = p1a + 9;\n    const p3a = 24 + w0 + 10 + w1 + 18 + 10 + w2 + 10 + w3 / 2 + 4, p3b = p3a - 14;\n    pointer([[0.3, w + 30, h + 30], [0.9, p1a, 32], [1.3, p1b, 32], [1.7, p3a, 32], [2.5, p3a + 9, 32], [2.95, p1b, 32], [3.2, p1a, 32], [3.55, p3b, 32], [3.85, p3b - 4, 32], [4.3, w + 30, h + 30]], [0.95, 1.75, 3, 3.6], t);\n});"
  },
  {
    "assetNumber": 1093,
    "techniqueNumber": 100,
    "motionPromptId": "062",
    "upstreamId": "ui#14",
    "title": "双头范围滑块 · Range slider",
    "whySaved": "同一轨道上的左右双滑块分别定界最小与最大值，高亮夹心区段并实时浮显读数。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 13,
    "elementCode": "CELLS[13] = ui((w, h, t) => {\n    const LO = tt => 0.1 + 0.2 * eio(seg(tt, 1, 1.6)) - 0.2 * eio(seg(tt, 3.55, 3.9));\n    const HI = tt => 1 - 0.2 * eio(seg(tt, 2.1, 2.6)) + 0.2 * eio(seg(tt, 2.95, 3.3));\n    const x0 = 54, x1 = 488, ty = 120, X_ = v => lerp(x0, x1, v);\n    const lo = LO(t), hi = HI(t), lx = X_(lo), hx = X_(hi);\n    const yen = v => \"$\" + (Math.round(v * 100) * 100).toLocaleString(\"en-US\");\n    text(\"Price\", 24, 26, 16, \"#555\", 700);\n    text(yen(lo) + \" \\u2013 \" + yen(hi), w - 24, 26, 17, C.blue, 700, \"right\", NUMF);\n    fillRR(x0, ty - 4, x1 - x0, 8, 4, \"#e3e1df\");\n    fillRR(lx, ty - 4, hx - lx, 8, 4, C.blue);\n    const loAct = (t > 1 && t < 1.7) || (t > 3.55 && t < 3.95), hiAct = t > 2.1 && t < 3.3;\n    [[lx, lo, loAct], [hx, hi, hiAct]].forEach(([kx, v, act]) => {\n        if (act)\n            circle(kx, ty, 24, \"rgba(31,90,232,.14)\");\n        shadowed(() => circle(kx, ty, act ? 15 : 13, \"#fff\"), 6, 2, 0.25);\n        ring(kx, ty, act ? 15 : 13, C.blue, 3);\n        const val = yen(v), bw = tw(val, 15, 700, NUMF) + 18, bx = clamp(kx - bw / 2, 4, w - 4 - bw);\n        fillRR(bx, ty - 60, bw, 28, 7, act ? C.blue : C.lb);\n        X.beginPath();\n        X.moveTo(kx - 6, ty - 32);\n        X.lineTo(kx, ty - 26);\n        X.lineTo(kx + 6, ty - 32);\n        X.fillStyle = act ? C.blue : C.lb;\n        X.fill();\n        text(val, bx + bw / 2, ty - 46, 15, act ? \"#fff\" : C.blue, 700, \"center\", NUMF);\n    });\n    text(\"$0\", x0, 154, 14, \"#9a9896\", 500, \"center\", NUMF);\n    text(\"$10,000\", x1 - 14, 154, 14, \"#9a9896\", 500, \"center\", NUMF);\n    bar(24, 174, 220, C.line, 8);\n    const off = [w + 30, h + 30], L = tt => [X_(LO(tt)), ty + 4], Hh = tt => [X_(HI(tt)), ty + 4];\n    const mv = (a, b, ta, tb) => track([[ta, a[0], a[1]], [tb, b[0], b[1]]], t);\n    let pos;\n    if (t < 1)\n        pos = mv(off, L(1), 0.3, 0.95);\n    else if (t < 1.7)\n        pos = L(t);\n    else if (t < 2.1)\n        pos = mv(L(1.7), Hh(2.1), 1.7, 2.05);\n    else if (t < 3.3)\n        pos = Hh(t);\n    else if (t < 3.55)\n        pos = mv(Hh(3.3), L(3.55), 3.3, 3.52);\n    else if (t < 3.95)\n        pos = L(t);\n    else\n        pos = mv(L(3.95), off, 3.95, 4.3);\n    pointer([[0, pos[0], pos[1]]], [1, 2.1, 2.95, 3.55], t);\n});"
  },
  {
    "assetNumber": 1094,
    "techniqueNumber": 101,
    "motionPromptId": "063",
    "upstreamId": "ui#15",
    "title": "步进器 · Stepper (+/−)",
    "whySaved": "紧凑的减号、数字与加号三联控件，适合小范围整数逐一微调，每次点按数字轻弹确认。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 14,
    "elementCode": "CELLS[14] = ui((w, h, t) => {\n    bar(171, 24, 90, C.line2, 10);\n    const plus = [0.9, 1.35, 1.8], minus = [2.8, 3.25, 3.7];\n    let n = 1;\n    plus.forEach(c => { if (t >= c)\n        n++; });\n    minus.forEach(c => { if (t >= c)\n        n--; });\n    const last = [...plus, ...minus].filter(c => t >= c).pop();\n    const pop = last !== undefined ? 1 - seg(t, last, last + 0.25) : 0;\n    const bx = 171, by = 52, bw = 200, bh = 60;\n    strokeRR(bx, by, bw, bh, 12, C.line2, 1.8);\n    const pressP = plus.some(c => t >= c - 0.05 && t < c + 0.15), pressM = minus.some(c => t >= c - 0.05 && t < c + 0.15);\n    if (pressM)\n        fillRR(bx + 2, by + 2, 58, bh - 4, 10, C.lb);\n    if (pressP)\n        fillRR(bx + bw - 60, by + 2, 58, bh - 4, 10, C.lb);\n    X.fillStyle = C.line2;\n    X.fillRect(bx + 60, by + 10, 1.5, bh - 20);\n    X.fillRect(bx + bw - 61, by + 10, 1.5, bh - 20);\n    text(\"\\u2212\", bx + 30, by + bh / 2, 30, \"#555\", 500, \"center\", NUMF);\n    text(\"+\", bx + bw - 30, by + bh / 2, 30, C.blue, 500, \"center\", NUMF);\n    X.save();\n    X.translate(bx + bw / 2, by + bh / 2 + 1);\n    X.scale(1 + 0.18 * pop, 1 + 0.18 * pop);\n    text(String(n), 0, 0, 30, pop > 0.05 ? C.blue : C.ink, 700, \"center\", NUMF);\n    X.restore();\n    bar(171, 136, 200, C.line);\n    bar(171, 154, 140, C.line);\n    pointer([[0.3, w + 30, h + 30], [0.85, 342, 86], [2.3, 342, 86], [2.75, 202, 86], [3.75, 202, 86], [4.3, w + 30, h + 30]], [...plus, ...minus], t);\n});"
  },
  {
    "assetNumber": 1095,
    "techniqueNumber": 102,
    "motionPromptId": "064",
    "upstreamId": "ui#16",
    "title": "分页导航 · Pagination",
    "whySaved": "用简洁数字页码与上下页箭头切分长列表，让用户明确所处页位并快速跳页。",
    "useTag": "ui_component",
    "accent": "#ffc769",
    "cycleSec": 4.5,
    "cellIndex": 15,
    "elementCode": "CELLS[15] = ui((w, h, t) => {\n    const page = t < 1.05 ? 0 : t < 2.15 ? 1 : t < 3.35 ? 2 : 0;\n    const fade = Math.min(...[1.05, 2.15, 3.35].map(c => Math.abs(t - c) < 0.2 ? Math.abs(t - c) / 0.2 : 1));\n    X.save();\n    X.globalAlpha = fade;\n    for (let k = 0; k < 3; k++) {\n        const y = 10 + k * 40;\n        fillRR(24, y, 52, 32, 6, (k + page) % 3 === 0 ? C.mb : C.line);\n        bar(90, y + 4, [200, 160, 240, 180][(k + page) % 4], C.line2, 10);\n        bar(90, y + 20, [320, 280, 360][(k + 2 * page) % 3], C.line, 7);\n    }\n    X.restore();\n    const items = [\"\\u2039\", \"1\", \"2\", \"3\", \"4\", \"5\", \"\\u203A\"], d = 36, g = 8, total = items.length * d + (items.length - 1) * g, x0 = (w - total) / 2;\n    const pos = eio(seg(t, 1, 1.2)) + eio(seg(t, 2.1, 2.3)) - 2 * eio(seg(t, 3.3, 3.5));\n    circle(x0 + (1 + pos) * (d + g) + d / 2, 160, d / 2, C.blue);\n    items.forEach((s, i) => { const cx = x0 + i * (d + g) + d / 2; const on = i >= 1 && i <= 5 && Math.abs(pos - (i - 1)) < 0.5; text(s, cx, 161, i === 0 || i === 6 ? 22 : 16, on ? \"#fff\" : \"#666\", 700, \"center\", NUMF); });\n    const px = i => x0 + i * (d + g) + d / 2 + 4;\n    pointer([[0.3, w + 30, h + 30], [0.95, px(2), 166], [1.6, px(2), 166], [2.05, px(3), 166], [2.8, px(3), 166], [3.25, px(1), 166], [3.65, px(1), 166], [4.25, w + 30, h + 30]], [1, 2.1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1096,
    "techniqueNumber": 103,
    "motionPromptId": "065",
    "upstreamId": "ui#17",
    "title": "汉堡菜单 · Hamburger menu",
    "whySaved": "窄屏右上角的三横线图标点击后平滑变形为关闭叉号，同时展开主导航列表。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 16,
    "elementCode": "CELLS[16] = ui((w, h, t) => {\n    const a = eio(seg(t, 1, 1.3)) * (1 - eio(seg(t, 3.3, 3.6)));\n    pageLines(24, 66, 494);\n    fillRR(24, 134, 494, 46, 8, C.block);\n    if (a > 0) {\n        X.save();\n        X.beginPath();\n        X.rect(0, 44, w, h);\n        X.clip();\n        const mh = 140, my = 44 - mh + mh * a;\n        shadowed(() => { X.fillStyle = \"#fff\"; X.fillRect(0, my, w, mh); }, 16, 6, 0.16);\n        for (let k = 0; k < 4; k++) {\n            const y = my + 14 + k * 32;\n            bar(24, y + 6, [110, 150, 90, 130][k], k === 0 ? C.blue : C.line2, 11);\n            if (k < 3) {\n                X.fillStyle = C.line;\n                X.fillRect(24, y + 26, w - 48, 1);\n            }\n        }\n        X.restore();\n    }\n    X.fillStyle = \"#fff\";\n    X.fillRect(0, 0, w, 44);\n    X.fillStyle = C.line;\n    X.fillRect(0, 44, w, 1.5);\n    fillRR(24, 15, 76, 16, 4, C.mb);\n    const hx = w - 42, hy = 22;\n    X.save();\n    X.translate(hx, hy);\n    X.strokeStyle = a > 0.02 ? C.blue : \"#333\";\n    X.lineWidth = 3;\n    X.lineCap = \"round\";\n    X.save();\n    X.translate(0, -8 * (1 - a));\n    X.rotate(Math.PI / 4 * a);\n    X.beginPath();\n    X.moveTo(-12, 0);\n    X.lineTo(12, 0);\n    X.stroke();\n    X.restore();\n    X.globalAlpha = 1 - a;\n    X.beginPath();\n    X.moveTo(-12, 0);\n    X.lineTo(12, 0);\n    X.stroke();\n    X.globalAlpha = 1;\n    X.save();\n    X.translate(0, 8 * (1 - a));\n    X.rotate(-Math.PI / 4 * a);\n    X.beginPath();\n    X.moveTo(-12, 0);\n    X.lineTo(12, 0);\n    X.stroke();\n    X.restore();\n    X.restore();\n    pointer([[0.3, w + 30, h + 30], [0.95, w - 38, 26], [3.5, w - 38, 26], [4.2, w + 30, h + 30]], [1, 3.3], t);\n});"
  },
  {
    "assetNumber": 1097,
    "techniqueNumber": 104,
    "motionPromptId": "066",
    "upstreamId": "ui#18",
    "title": "面包屑导航 · Breadcrumbs",
    "whySaved": "一行用分隔符串联的层级路径，直白交代当前页面所处站点深度并支持一键逐级返回。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 17,
    "elementCode": "CELLS[17] = ui((w, h, t) => {\n    const up = eio(seg(t, 1, 1.25)) * (1 - eio(seg(t, 2.7, 2.95)));\n    let x = 24;\n    const y = 24;\n    text(\"Home\", x, y, 17, C.blue, 600);\n    x += tw(\"Home\", 17, 600) + 10;\n    text(\"\\u203A\", x, y, 17, \"#aaa\", 500);\n    x += 18;\n    const kx = x, kw = tw(\"Courses\", 17, 700);\n    const hoverK = t > 0.9 && t < 1.2;\n    text(\"Courses\", x, y, 17, up > 0.5 ? C.ink : C.blue, up > 0.5 ? 700 : 600);\n    if (hoverK) {\n        X.fillStyle = C.blue;\n        X.fillRect(x, y + 12, kw, 2);\n    }\n    x += kw + 10;\n    X.globalAlpha = 1 - up;\n    text(\"\\u203A\", x, y, 17, \"#aaa\", 500);\n    text(\"Web Design\", x + 18, y, 17, C.ink, 700);\n    X.globalAlpha = 1;\n    X.fillStyle = C.line;\n    X.fillRect(24, 46, 494, 1.5);\n    if (up < 1) {\n        X.save();\n        X.globalAlpha = 1 - up;\n        bar(24, 64, 200, C.ink, 13);\n        bar(24, 92, 494);\n        bar(24, 110, 420);\n        fillRR(24, 132, 494, 48, 8, C.block);\n        X.restore();\n    }\n    if (up > 0) {\n        X.save();\n        X.globalAlpha = up;\n        for (let k = 0; k < 3; k++) {\n            const cx = 24 + k * 168, hov = k === 0 && t > 2.45 && t < 2.8;\n            strokeRR(cx, 62, 158, 118, 8, hov ? C.blue : C.line2, hov ? 2 : 1.5);\n            mountains(cx + 10, 72, 138, 58, k % 2);\n            bar(cx + 10, 142, 90, k === 0 ? C.sb : C.line2, 10);\n            bar(cx + 10, 160, 120, C.line, 7);\n        }\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, kx + kw / 2, 30], [1.6, kx + kw / 2, 30], [2.4, 104, 120], [3.1, 104, 120], [3.9, w + 30, h + 30]], [1, 2.7], t);\n});"
  },
  {
    "assetNumber": 1098,
    "techniqueNumber": 105,
    "motionPromptId": "067",
    "upstreamId": "ui#19",
    "title": "巨型菜单 · Mega menu",
    "whySaved": "悬停或点击主导航后向下展开的全宽多列分组面板，可同屏陈列分类链接与精选推荐卡。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 18,
    "elementCode": "CELLS[18] = ui((w, h, t) => {\n    const a = eo(seg(t, 1.05, 1.3)) * (1 - eio(seg(t, 3.15, 3.4)));\n    pageLines(24, 62, 494);\n    fillRR(24, 130, 494, 50, 8, C.block);\n    X.fillStyle = \"#fff\";\n    X.fillRect(0, 0, w, 42);\n    X.fillStyle = C.line;\n    X.fillRect(0, 42, w, 1.5);\n    fillRR(24, 14, 70, 16, 4, C.mb);\n    const nav = [[\"Products\", 148], [\"Pricing\", 264], [\"Support\", 360]];\n    nav.forEach(([s, x], i) => { const on = i === 0 && a > 0.3; text(s, x, 22, 16, on ? C.blue : \"#555\", on ? 700 : 600); if (on)\n        fillRR(x, 36, tw(s, 16, 700), 3, 1.5, C.blue); chevron(x + tw(s, 16, 700) + 10, 22, 3.5, 0, on ? C.blue : \"#999\", 1.8); });\n    if (a > 0) {\n        X.save();\n        X.globalAlpha = a;\n        X.beginPath();\n        X.rect(0, 43, w, h);\n        X.clip();\n        const py = 43 - 12 * (1 - a);\n        shadowed(() => { X.fillStyle = \"#fff\"; X.fillRect(0, py, w, 146); }, 18, 8, 0.16);\n        for (let c = 0; c < 3; c++) {\n            const cx = 24 + c * 130;\n            bar(cx, py + 16, 80, C.blue, 10);\n            for (let k = 0; k < 3; k++) {\n                const hov = c === 1 && k === 1 && t > 1.75 && t < 2.9;\n                if (hov)\n                    fillRR(cx - 6, py + 34 + k * 26, 112, 22, 5, C.lb);\n                bar(cx, py + 40 + k * 26, [90, 70, 100][(k + c) % 3], hov ? C.sb : C.line2, 9);\n            }\n        }\n        mountains(414, py + 14, 104, 112);\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [1, 184, 26], [1.4, 184, 26], [1.8, 196, 98], [2.9, 196, 98], [3.2, 300, 200], [3.9, w + 30, h + 30]], [], t);\n});"
  },
  {
    "assetNumber": 1099,
    "techniqueNumber": 106,
    "motionPromptId": "068",
    "upstreamId": "ui#20",
    "title": "步骤指示器 · Step indicator",
    "whySaved": "横向串联圆点节点与进度横线，清晰标示注册或结账流程中已完成、当前与剩余步骤。",
    "useTag": "ui_component",
    "accent": "#ffc769",
    "cycleSec": 4.5,
    "cellIndex": 19,
    "elementCode": "CELLS[19] = ui((w, h, t) => {\n    const clicks = [0.9, 1.7, 2.5];\n    let step = 0;\n    clicks.forEach(c => { if (t >= c)\n        step++; });\n    const reset = seg(t, 3.75, 4.05), back = seg(t, 4.05, 4.3);\n    const showStep = reset >= 1 ? 0 : step;\n    const xs = [80, 207, 334, 461], labs = [\"Details\", \"Review\", \"Payment\", \"Done\"];\n    const prog = clicks.reduce((s, c) => s + eio(seg(t, c, c + 0.3)), 0);\n    X.save();\n    X.globalAlpha = reset < 1 ? 1 - reset : back;\n    const pr = reset >= 1 ? 0 : prog;\n    fillRR(xs[0], 33, xs[3] - xs[0], 4, 2, \"#e3e1df\");\n    fillRR(xs[0], 33, (xs[1] - xs[0]) * pr, 4, 2, C.blue);\n    xs.forEach((x, i) => {\n        const done = i < showStep || (showStep === 3 && i === 3), cur = i === showStep && showStep < 3;\n        circle(x, 35, 17, done || cur ? C.blue : \"#fff\");\n        if (!(done || cur))\n            ring(x, 35, 16, C.line2, 2);\n        if (done)\n            check(x, 35, 7, \"#fff\", 2.6);\n        else\n            text(String(i + 1), x, 36, 16, cur ? \"#fff\" : \"#9a9896\", 700, \"center\", NUMF);\n        text(labs[i], x, 70, 14, done || cur ? C.blue : \"#9a9896\", 600, \"center\");\n    });\n    X.restore();\n    strokeRR(24, 96, 494, 30, 7, C.line2, 1.5);\n    bar(36, 106, 160, C.line);\n    bar(24, 148, 200, C.line);\n    fillRR(w - 24 - 110, 142, 110, 38, 8, C.blue);\n    text(\"Next\", w - 24 - 55, 161, 16, \"#fff\", 600, \"center\");\n    pointer([[0.3, w + 30, h + 30], [0.85, w - 74, 166], [2.6, w - 74, 166], [3.3, w + 30, h + 30]], clicks, t);\n});"
  },
  {
    "assetNumber": 1016,
    "techniqueNumber": 57,
    "motionPromptId": "069",
    "upstreamId": "ui#21",
    "title": "骨架屏 · Skeleton screen",
    "whySaved": "点击刷新按钮后列表暂化为浅灰圆角占位块并扫过低反差微光，数据就绪再柔和淡回图文。",
    "useTag": "loading",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "stillU": 2.38,
    "cellIndex": 20,
    "elementCode": "CELLS[20] = ui((w, h, t) => {\n    const sk = seg(t, 1.05, 1.2) * (1 - seg(t, 3, 3.3));\n    ring(w - 40, 26, 14, C.line2, 1.8);\n    X.beginPath();\n    X.arc(w - 40, 26, 7, -Math.PI * 0.1, Math.PI * 1.4);\n    X.strokeStyle = \"#666\";\n    X.lineWidth = 2.2;\n    X.stroke();\n    bar(24, 20, 160, C.line2, 12);\n    for (let k = 0; k < 2; k++) {\n        const y = 56 + k * 66;\n        X.save();\n        X.globalAlpha = 1 - sk;\n        mountains(24, y, 96, 56, k);\n        bar(136, y + 6, 200, C.ink, 11);\n        bar(136, y + 26, 340);\n        bar(136, y + 42, 260);\n        X.restore();\n        if (sk > 0) {\n            X.save();\n            X.globalAlpha = sk;\n            const g = \"#e9e7e5\";\n            fillRR(24, y, 96, 56, 8, g);\n            fillRR(136, y + 4, 200, 14, 7, g);\n            fillRR(136, y + 26, 340, 10, 5, g);\n            fillRR(136, y + 42, 260, 10, 5, g);\n            const phase = (((t - 1.1) % 0.9) + 0.9) % 0.9;\n            const sx = -200 + (phase / 0.9) * (w + 400);\n            X.globalCompositeOperation = \"source-atop\";\n            const gr = X.createLinearGradient(sx - 80, 0, sx + 80, 0);\n            gr.addColorStop(0, \"rgba(255,255,255,0)\");\n            gr.addColorStop(0.5, \"rgba(255,255,255,.78)\");\n            gr.addColorStop(1, \"rgba(255,255,255,0)\");\n            X.fillStyle = gr;\n            X.fillRect(0, y - 2, w, 64);\n            X.restore();\n        }\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, w - 38, 30], [1.4, w - 38, 30], [2.1, w + 30, h + 30]], [1], t);\n});"
  },
  {
    "assetNumber": 1100,
    "techniqueNumber": 107,
    "motionPromptId": "070",
    "upstreamId": "ui#22",
    "title": "加载转圈 · Spinner",
    "whySaved": "匀速旋转的开口圆环表达未知时长的短暂等待，任务完成后平滑切换为成功对勾。",
    "useTag": "ui_component",
    "accent": "#8983ff",
    "cycleSec": 4.5,
    "cellIndex": 21,
    "elementCode": "CELLS[21] = ui((w, h, t) => {\n    const load = seg(t, 1.05, 1.2) * (1 - seg(t, 2.95, 3.05));\n    const done = seg(t, 2.95, 3.15) * (1 - seg(t, 3.75, 4));\n    pageLines(24, 18, 494);\n    strokeRR(24, 90, 494, 34, 7, C.line2, 1.5);\n    fillRR(w / 2 - 60, 140, 120, 40, 8, C.blue);\n    text(\"Send\", w / 2, 160, 16, \"#fff\", 600, \"center\");\n    const ov = Math.max(load, done);\n    if (ov > 0) {\n        X.fillStyle = `rgba(255,255,255,${0.78 * ov})`;\n        X.fillRect(0, 0, w, h);\n        if (load > 0) {\n            X.save();\n            X.globalAlpha = load;\n            ring(w / 2, 92, 26, \"#e3e8f5\", 6);\n            X.beginPath();\n            const a0 = t * Math.PI * 2 * 1.3;\n            X.arc(w / 2, 92, 26, a0, a0 + Math.PI * 1.35);\n            X.strokeStyle = C.blue;\n            X.lineWidth = 6;\n            X.lineCap = \"round\";\n            X.stroke();\n            X.restore();\n        }\n        if (done > 0) {\n            X.save();\n            X.globalAlpha = done;\n            const s = 0.7 + 0.3 * eo(seg(t, 2.95, 3.2));\n            X.translate(w / 2, 92);\n            X.scale(s, s);\n            circle(0, 0, 28, C.blue);\n            check(0, 0, 11, \"#fff\", 4);\n            X.restore();\n        }\n    }\n    pointer([[0.3, w + 30, h + 30], [0.95, w / 2 + 6, 166], [1.5, w / 2 + 6, 166], [2.2, w + 30, h + 30]], [1], t);\n});"
  },
  {
    "assetNumber": 1101,
    "techniqueNumber": 108,
    "motionPromptId": "071",
    "upstreamId": "ui#23",
    "title": "数字徽标 · Badge",
    "whySaved": "贴在图标右上角的小圆点或数字角标，有新消息时轻弹提示，查阅后干脆归零消失。",
    "useTag": "ui_component",
    "accent": "#69efd0",
    "cycleSec": 4.5,
    "cellIndex": 22,
    "elementCode": "CELLS[22] = ui((w, h, t) => {\n    X.fillStyle = \"#fff\";\n    X.fillRect(0, 0, w, 54);\n    X.fillStyle = C.line;\n    X.fillRect(0, 54, w, 1.5);\n    fillRR(24, 19, 76, 16, 4, C.mb);\n    const bx = w - 60, by = 27;\n    X.save();\n    X.translate(bx, by);\n    X.beginPath();\n    X.moveTo(-12, 8);\n    X.quadraticCurveTo(-11, -12, 0, -13);\n    X.quadraticCurveTo(11, -12, 12, 8);\n    X.lineTo(15, 11);\n    X.lineTo(-15, 11);\n    X.closePath();\n    X.strokeStyle = \"#333\";\n    X.lineWidth = 2.4;\n    X.lineJoin = \"round\";\n    X.stroke();\n    X.beginPath();\n    X.arc(0, 14, 4, 0, Math.PI);\n    X.stroke();\n    X.restore();\n    const arr = [0.7, 1.3, 1.9];\n    let n = 0;\n    arr.forEach(c => { if (t >= c)\n        n++; });\n    const clear = eio(seg(t, 3, 3.25));\n    if (n > 0 && clear < 1) {\n        const last = arr.filter(c => t >= c).pop(), pop = 1 - seg(t, last, last + 0.3);\n        const s = (n === 1 ? eo(seg(t, 0.7, 0.9)) : 1) * (1 + 0.3 * pop) * (1 - clear);\n        const k = seg(t, last, last + 0.5);\n        if (k > 0 && k < 1)\n            ring(bx + 12, by - 12, 12 + 16 * k, `rgba(31,90,232,${0.5 * (1 - k)})`, 2.5);\n        X.save();\n        X.translate(bx + 12, by - 12);\n        X.scale(s, s);\n        circle(0, 0, 12, C.blue);\n        ring(0, 0, 12, \"#fff\", 2.5);\n        text(String(n), 0, 1, 14, \"#fff\", 800, \"center\", NUMF);\n        X.restore();\n    }\n    bar(24, 76, 220, C.line2, 12);\n    bar(24, 102, 494);\n    bar(24, 120, 400);\n    fillRR(24, 140, 494, 40, 8, C.block);\n    pointer([[0.3, w + 30, h + 30], [2.3, w + 30, h + 30], [2.95, bx + 2, by + 4], [3.4, bx + 2, by + 4], [4.1, w + 30, h + 30]], [3], t);\n});"
  },
  {
    "assetNumber": 1102,
    "techniqueNumber": 109,
    "motionPromptId": "072",
    "upstreamId": "ui#24",
    "title": "空状态 · Empty state",
    "whySaved": "列表尚无数据或搜索无结果时展示的友好缺省界面，用简练图标、说明与行动按钮指明下一步。",
    "useTag": "ui_component",
    "accent": "#ff816c",
    "cycleSec": 4.5,
    "cellIndex": 23,
    "elementCode": "CELLS[23] = ui((w, h, t) => {\n    const r1 = eio(seg(t, 0.95, 1.25)), r2 = eio(seg(t, 1.65, 1.95));\n    const back = eo(seg(t, 3.35, 3.7));\n    const empty = seg(t, 1.95, 2.3) * (1 - seg(t, 3.25, 3.45));\n    bar(24, 14, 130, C.line2, 11);\n    const rows = [[r1, 0], [r2, 1]];\n    rows.forEach(([g, i]) => {\n        const gone = back > 0 ? 1 - back : g;\n        if (gone >= 1)\n            return;\n        const y = 40 + i * 58 - (i === 1 ? 58 * (back > 0 ? 0 : r1) : 0);\n        X.save();\n        X.globalAlpha = 1 - gone;\n        X.translate(-60 * gone, 0);\n        strokeRR(24, y, 494, 48, 8, C.line2, 1.5);\n        ring(48, y + 24, 9, C.line2, 2);\n        bar(70, y + 12, 200, C.line2, 10);\n        bar(70, y + 28, 140, C.line, 7);\n        X.strokeStyle = \"#888\";\n        X.lineWidth = 2;\n        X.lineJoin = \"round\";\n        X.strokeRect(476, y + 18, 16, 18);\n        X.beginPath();\n        X.moveTo(472, y + 17);\n        X.lineTo(496, y + 17);\n        X.moveTo(480, y + 13);\n        X.lineTo(488, y + 13);\n        X.stroke();\n        X.restore();\n    });\n    if (empty > 0) {\n        X.save();\n        X.globalAlpha = empty;\n        const cy = 70 + 8 * (1 - empty);\n        X.strokeStyle = C.blue;\n        X.lineWidth = 2.6;\n        X.lineJoin = \"round\";\n        X.beginPath();\n        X.moveTo(w / 2 - 26, cy - 4);\n        X.lineTo(w / 2 - 18, cy - 22);\n        X.lineTo(w / 2 + 18, cy - 22);\n        X.lineTo(w / 2 + 26, cy - 4);\n        X.lineTo(w / 2 + 26, cy + 16);\n        X.lineTo(w / 2 - 26, cy + 16);\n        X.closePath();\n        X.stroke();\n        X.beginPath();\n        X.moveTo(w / 2 - 26, cy - 4);\n        X.lineTo(w / 2 - 9, cy - 4);\n        X.lineTo(w / 2 - 6, cy + 3);\n        X.lineTo(w / 2 + 6, cy + 3);\n        X.lineTo(w / 2 + 9, cy - 4);\n        X.lineTo(w / 2 + 26, cy - 4);\n        X.stroke();\n        text(\"Nothing here yet\", w / 2, cy + 40, 16, \"#555\", 600, \"center\");\n        fillRR(w / 2 - 56, cy + 62, 112, 34, 8, C.blue);\n        text(\"Add item\", w / 2, cy + 79, 15, \"#fff\", 600, \"center\");\n        X.restore();\n    }\n    pointer([[0.3, w + 30, h + 30], [0.9, 486, 67], [1.25, 486, 67], [1.6, 486, 67], [2.4, 486, 67], [3.2, w / 2 + 4, 156], [3.5, w / 2 + 4, 156], [4.2, w + 30, h + 30]], [0.95, 1.65, 3.3], t);\n});"
  }
] as const

// UI component assets are retained in the asset library & curated pack-ui collection,
// re-tagged to atomic motion techniques where applicable (static controls stay unannotated).
const UI_ATOMIC_TECHNIQUES: Record<number, readonly number[]> = {
  1080: [46],  // Modal dialog -> Pop-in
  1081: [43],  // Drawer -> Ease in-out
  1082: [42],  // Bottom sheet -> Spring overshoot
  1083: [43],  // Accordion -> Ease in-out
  1084: [48],  // Dropdown -> Mask reveal
  1085: [46],  // Tooltip -> Pop-in
  1086: [46],  // Popover -> Pop-in
  1087: [43],  // Toast notification -> Ease in-out
  1088: [55],  // Tabs -> Shared element view transition
  1089: [153], // Carousel -> Push transition
  1090: [42],  // Toggle switch -> Spring overshoot
  1091: [55],  // Segmented control -> Shared element view transition
  1092: [46],  // Filter chips -> Pop-in
  1093: [],    // Range slider (control only)
  1094: [46],  // Stepper -> Pop-in
  1095: [],    // Pagination (static navigation control)
  1096: [50],  // Hamburger menu -> Shape morph
  1097: [],    // Breadcrumbs (static navigation control)
  1098: [48],  // Mega menu -> Mask reveal
  1099: [47],  // Step indicator -> Line draw
  1016: [52],  // Skeleton screen -> Light sweep
  1100: [50],  // Spinner -> Shape morph
  1101: [46],  // Badge -> Pop-in
  1102: [],    // Empty state (static layout)
}

const UI_FRAME_ASSETS = new Set([1080, 1081, 1082, 1087, 1096, 1098])

export const UI_DEMOS: SeedMotionDemo[] = ITEMS.map(({ techniqueNumber, ...item }) => {
  const isFrame = UI_FRAME_ASSETS.has(item.assetNumber)
  return buildPackDemo({
    ...item,
    techniqueNumbers: UI_ATOMIC_TECHNIQUES[item.assetNumber] ?? [],
    retiredTechniqueNumber: techniqueNumber,
    primaryDemo: false,
    pack: "ui",
    width: 542,
    height: 191,
    stillU: 'stillU' in item ? item.stillU : 2.15,
    fit: isFrame ? "frame" : "matte",
    matteBg: isFrame ? "#F1F0EE" : "#ffffff",
    surfaceTone: "light",
    kitCode: KIT,
  })
})
