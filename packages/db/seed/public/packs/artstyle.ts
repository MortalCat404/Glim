import { readFileSync } from 'node:fs'
import { buildArtStyleDemo, type SeedMotionDemo } from './stage.js'

// Reads local MIT WebP reference plates (packages/db/seed/public/assets/artstyle) once per file.
const cache = new Map<string, string>()
function b64(file: string) {
  const hit = cache.get(file)
  if (hit) return hit
  const data = readFileSync(new URL('../assets/artstyle/' + file, import.meta.url)).toString('base64')
  cache.set(file, data)
  return data
}

const SPECS = [
  {
    "assetNumber": 1217,
    "techniqueNumber": 200,
    "motionPromptId": "193",
    "upstreamId": "artstyle#01",
    "title": "水彩画 · Watercolor",
    "whySaved": "通透淡色随水迹自然晕开并保留纸面留白，营造轻盈温柔的手绘氛围。",
    "accent": "#8983ff",
    "badgeLabel": "WATERCOLOR",
    "baseFile": "base.webp",
    "styleFile": "style-01.webp"
  },
  {
    "assetNumber": 1218,
    "techniqueNumber": 201,
    "motionPromptId": "194",
    "upstreamId": "artstyle#02",
    "title": "厚涂油画 · Impasto oil painting",
    "whySaved": "浓稠油彩层层堆叠出清晰可见的笔触与刮刀棱脊，质感厚重充满手作张力。",
    "accent": "#69efd0",
    "badgeLabel": "IMPASTO OIL PAINTING",
    "baseFile": "base.webp",
    "styleFile": "style-02.webp"
  },
  {
    "assetNumber": 1219,
    "techniqueNumber": 202,
    "motionPromptId": "195",
    "upstreamId": "artstyle#03",
    "title": "水墨画 · Ink wash painting (sumi-e)",
    "whySaved": "仅凭单一墨色的焦浓重淡清与宣纸晕染，在大量留白中勾勒静谧意境。",
    "accent": "#ff816c",
    "badgeLabel": "INK WASH PAINTING (SUMI-E)",
    "baseFile": "base.webp",
    "styleFile": "style-03.webp"
  },
  {
    "assetNumber": 1220,
    "techniqueNumber": 203,
    "motionPromptId": "196",
    "upstreamId": "artstyle#04",
    "title": "浮世绘木版画 · Ukiyo-e woodblock print",
    "whySaved": "纤细墨线勾勒轮廓搭配平涂色块与手工渐淡天际，呈现经典江户版画韵味。",
    "accent": "#ffc769",
    "badgeLabel": "UKIYO-E WOODBLOCK PRINT",
    "baseFile": "base.webp",
    "styleFile": "style-04.webp"
  },
  {
    "assetNumber": 1221,
    "techniqueNumber": 204,
    "motionPromptId": "197",
    "upstreamId": "artstyle#05",
    "title": "点彩画 · Pointillism",
    "whySaved": "放弃轮廓线与平涂，完全由密布的独立纯色小圆点靠视觉混合出明快光色。",
    "accent": "#8983ff",
    "badgeLabel": "POINTILLISM",
    "baseFile": "base.webp",
    "styleFile": "style-05.webp"
  },
  {
    "assetNumber": 1222,
    "techniqueNumber": 205,
    "motionPromptId": "198",
    "upstreamId": "artstyle#06",
    "title": "彩色铅笔画 · Colored pencil drawing",
    "whySaved": "细腻彩铅笔触反复叠排，纸面颗粒纹路自然透出，流露温暖亲切的绘本手感。",
    "accent": "#69efd0",
    "badgeLabel": "COLORED PENCIL DRAWING",
    "baseFile": "base.webp",
    "styleFile": "style-06.webp"
  },
  {
    "assetNumber": 1223,
    "techniqueNumber": 206,
    "motionPromptId": "199",
    "upstreamId": "artstyle#07",
    "title": "麻胶版画 · Linocut print",
    "whySaved": "纯粹黑白两色毫无中间灰，粗犷刻刀留白与不规则刀痕赋予画面极强海报张力。",
    "accent": "#ff816c",
    "badgeLabel": "LINOCUT PRINT",
    "baseFile": "base.webp",
    "styleFile": "style-07.webp"
  },
  {
    "assetNumber": 1224,
    "techniqueNumber": 207,
    "motionPromptId": "200",
    "upstreamId": "artstyle#08",
    "title": "彩绘玻璃 · Stained glass",
    "whySaved": "粗黑铅条将画面切割成几何彩片，光线穿透彩色玻璃散发出瑰丽通透的宝石光泽。",
    "accent": "#ffc769",
    "badgeLabel": "STAINED GLASS",
    "baseFile": "base-08.webp",
    "styleFile": "style-08.webp"
  },
  {
    "assetNumber": 1225,
    "techniqueNumber": 208,
    "motionPromptId": "201",
    "upstreamId": "artstyle#09",
    "title": "波普艺术 · Pop art",
    "whySaved": "高饱和红黄蓝原色平涂、利落粗黑描边配局部印刷网点，一眼抓人眼球。",
    "accent": "#8983ff",
    "badgeLabel": "POP ART",
    "baseFile": "base.webp",
    "styleFile": "style-09.webp"
  },
  {
    "assetNumber": 1226,
    "techniqueNumber": 209,
    "motionPromptId": "202",
    "upstreamId": "artstyle#10",
    "title": "霓虹灯招牌 · Neon sign",
    "whySaved": "深暗砖墙上只用弯折发光玻璃灯管勾勒简练轮廓，溢出的霓虹光晕点亮夜色。",
    "accent": "#69efd0",
    "badgeLabel": "NEON SIGN",
    "baseFile": "base.webp",
    "styleFile": "style-10.webp"
  },
  {
    "assetNumber": 1227,
    "techniqueNumber": 210,
    "motionPromptId": "203",
    "upstreamId": "artstyle#11",
    "title": "装饰艺术 · Art Deco",
    "whySaved": "深黑底配璀璨金线、放射直线与严谨中轴对称，尽显 1920 年代典雅奢华气度。",
    "accent": "#ff816c",
    "badgeLabel": "ART DECO",
    "baseFile": "base.webp",
    "styleFile": "style-11.webp"
  },
  {
    "assetNumber": 1228,
    "techniqueNumber": 211,
    "motionPromptId": "204",
    "upstreamId": "artstyle#12",
    "title": "新艺术运动 · Art Nouveau",
    "whySaved": "柔美流动的藤蔓花卉曲线环绕构图，配合低饱和橄榄绿与暖赭色，优雅而浪漫。",
    "accent": "#ffc769",
    "badgeLabel": "ART NOUVEAU",
    "baseFile": "base.webp",
    "styleFile": "style-12.webp"
  },
  {
    "assetNumber": 1229,
    "techniqueNumber": 212,
    "motionPromptId": "205",
    "upstreamId": "artstyle#13",
    "title": "孔版印刷 · Risograph print",
    "whySaved": "两三种专色油墨以细腻颗粒叠印并刻意保留微小套版错位，充满独立志温度。",
    "accent": "#8983ff",
    "badgeLabel": "RISOGRAPH PRINT",
    "baseFile": "base.webp",
    "styleFile": "style-13.webp"
  },
  {
    "assetNumber": 1230,
    "techniqueNumber": 213,
    "motionPromptId": "206",
    "upstreamId": "artstyle#14",
    "title": "层叠纸雕 · Layered paper art",
    "whySaved": "多层手工裁切彩纸错落叠放，靠每层边缘真实的柔和投影构筑温暖纵深空间。",
    "accent": "#69efd0",
    "badgeLabel": "LAYERED PAPER ART",
    "baseFile": "base.webp",
    "styleFile": "style-14.webp"
  },
  {
    "assetNumber": 1231,
    "techniqueNumber": 214,
    "motionPromptId": "207",
    "upstreamId": "artstyle#15",
    "title": "扁平插画 · Flat illustration",
    "whySaved": "彻底舍弃描边、投影与复杂渐变，只凭克制配色与干练几何剪影直达主题。",
    "accent": "#ff816c",
    "badgeLabel": "FLAT ILLUSTRATION",
    "baseFile": "base.webp",
    "styleFile": "style-15.webp"
  },
  {
    "assetNumber": 1232,
    "techniqueNumber": 215,
    "motionPromptId": "208",
    "upstreamId": "artstyle#16",
    "title": "单色线稿 · Line art",
    "whySaved": "不施任何填色与阴影块，仅凭利落单色线条的疏密与留白呈现精致结构美。",
    "accent": "#ffc769",
    "badgeLabel": "LINE ART",
    "baseFile": "base.webp",
    "styleFile": "style-16.webp"
  },
  {
    "assetNumber": 1233,
    "techniqueNumber": 216,
    "motionPromptId": "209",
    "upstreamId": "artstyle#17",
    "title": "像素画 · Pixel art",
    "whySaved": "在低分辨率方格网格中逐粒点绘而成，保留锐利锯齿与经典掌机游戏的怀旧魅力。",
    "accent": "#8983ff",
    "badgeLabel": "PIXEL ART",
    "baseFile": "base.webp",
    "styleFile": "style-17.webp"
  },
  {
    "assetNumber": 1234,
    "techniqueNumber": 217,
    "motionPromptId": "210",
    "upstreamId": "artstyle#18",
    "title": "体素艺术 · Voxel art",
    "whySaved": "万物皆由等大迷你立方体堆砌而成的 3D 微缩世界，自带积木般的秩序感与童趣。",
    "accent": "#69efd0",
    "badgeLabel": "VOXEL ART",
    "baseFile": "base.webp",
    "styleFile": "style-18.webp"
  },
  {
    "assetNumber": 1235,
    "techniqueNumber": 218,
    "motionPromptId": "211",
    "upstreamId": "artstyle#19",
    "title": "低多边形 · Low poly",
    "whySaved": "以少量平直三角面无缝拼接立体形体，每一折面呈现独立明暗，现代且利落。",
    "accent": "#ff816c",
    "badgeLabel": "LOW POLY",
    "baseFile": "base.webp",
    "styleFile": "style-19.webp"
  },
  {
    "assetNumber": 1236,
    "techniqueNumber": 219,
    "motionPromptId": "212",
    "upstreamId": "artstyle#20",
    "title": "立体纸模型 · Papercraft",
    "whySaved": "彩色卡纸裁切折叠并粘贴成立体模型，保留清晰折痕、接缝与柔和实拍影调。",
    "accent": "#ffc769",
    "badgeLabel": "PAPERCRAFT",
    "baseFile": "base.webp",
    "styleFile": "style-20.webp"
  },
  {
    "assetNumber": 1237,
    "techniqueNumber": 220,
    "motionPromptId": "213",
    "upstreamId": "artstyle#21",
    "title": "黏土动画风 · Clay animation style",
    "whySaved": "软糯圆润的彩色橡皮泥造型，保留细腻指纹与手工揉捏肌理，亲切幽默。",
    "accent": "#8983ff",
    "badgeLabel": "CLAY ANIMATION STYLE",
    "baseFile": "base.webp",
    "styleFile": "style-21.webp"
  },
  {
    "assetNumber": 1238,
    "techniqueNumber": 221,
    "motionPromptId": "214",
    "upstreamId": "artstyle#22",
    "title": "织物刺绣 · Embroidery",
    "whySaved": "一针一线彩色丝线绣入粗织底布，针脚走向与棉麻经纬纹路触手可及。",
    "accent": "#69efd0",
    "badgeLabel": "EMBROIDERY",
    "baseFile": "base.webp",
    "styleFile": "style-22.webp"
  },
  {
    "assetNumber": 1239,
    "techniqueNumber": 41,
    "motionPromptId": "215",
    "upstreamId": "artstyle#23",
    "title": "合成器浪潮 · Synthwave",
    "whySaved": "粉紫霓虹和透视网格营造复古未来感，适合电子乐片头。",
    "accent": "#ff816c",
    "badgeLabel": "SYNTHWAVE",
    "baseFile": "base-23.webp",
    "styleFile": "style-23.webp"
  },
  {
    "assetNumber": 1240,
    "techniqueNumber": 222,
    "motionPromptId": "216",
    "upstreamId": "artstyle#24",
    "title": "工程蓝图 · Blueprint",
    "whySaved": "深邃普鲁士蓝底衬以精密白色细线、网格与尺寸标注，散发严谨专业的设计感。",
    "accent": "#ffc769",
    "badgeLabel": "BLUEPRINT",
    "baseFile": "base.webp",
    "styleFile": "style-24.webp"
  }
] as const

export const ARTSTYLE_DEMOS: SeedMotionDemo[] = SPECS.map(({ baseFile, styleFile, ...spec }) =>
  buildArtStyleDemo({ ...spec, baseB64: b64(baseFile), styleB64: b64(styleFile) }),
)
