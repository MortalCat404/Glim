import type { Locale, TechniqueDto } from '@glim/contracts'
import { useLocale } from '../../i18n/locale.js'

export const usePresets = [
  { slug: 'feedback', zh: '反馈交互', en: 'Feedback' },
  { slug: 'button', zh: '按钮', en: 'Button' },
  { slug: 'card', zh: '卡片', en: 'Card' },
  { slug: 'transition', zh: '转场', en: 'Transition' },
  { slug: 'loading', zh: '加载', en: 'Loading' },
  { slug: 'camera_movement', zh: '运镜与剪辑', en: 'Camera & editing' },
]
export const stylePresets = [
  { slug: 'restrained', zh: '克制高级', en: 'Restrained' },
  { slug: 'playful', zh: '轻快灵动', en: 'Playful' },
  { slug: 'punchy', zh: '干脆有力', en: 'Punchy' },
  { slug: 'calm', zh: '平缓沉稳', en: 'Calm' },
  { slug: 'geometric', zh: '几何极简', en: 'Geometric' },
  { slug: 'beat-sync', zh: '卡点节奏', en: 'Beat-sync' },
]
const facetTags = [...usePresets, ...stylePresets,
  { slug: 'interaction', zh: '交互', en: 'Interaction' },
  { slug: 'navigation', zh: '导航', en: 'Navigation' },
  { slug: 'scroll', zh: '滚动', en: 'Scroll' },
  { slug: 'headline', zh: '标题', en: 'Headline' },
  { slug: 'emphasis', zh: '强调', en: 'Emphasis' },
  { slug: 'celebration', zh: '庆祝', en: 'Celebration' },
  { slug: 'data', zh: '数据', en: 'Data' },
  { slug: 'lighting', zh: '摄影光色', en: 'Photo & lighting' },
  { slug: 'color', zh: '色彩', en: 'Color' },
  { slug: 'composition', zh: '构图', en: 'Composition' },
  { slug: 'editing', zh: '剪辑', en: 'Editing' },
  { slug: 'typography', zh: '排版', en: 'Typography' },
  { slug: 'motion', zh: '动态图形', en: 'Motion graphics' },
  { slug: 'web_interaction', zh: '网页交互', en: 'Web & LP effects' },
  { slug: 'ui_component', zh: 'UI 组件', en: 'UI components' },
  { slug: 'art_style', zh: '画风材质', en: 'Art styles & shaders' },
  { slug: 'diagram', zh: '图解图表', en: 'Diagrams & charts' },
  { slug: 'icon', zh: '图标', en: 'Icon' },
  { slug: 'message', zh: '消息', en: 'Message' },
  { slug: 'speed', zh: '速度', en: 'Speed' },
  { slug: 'deliberate', zh: '沉着有序', en: 'Deliberate' },
  { slug: 'energetic', zh: '活力十足', en: 'Energetic' },
  { slug: 'fast', zh: '快速', en: 'Fast' },
  { slug: 'hard-cut', zh: '硬切', en: 'Hard cut' },
  { slug: 'slow', zh: '缓慢', en: 'Slow' },
  { slug: 'smooth', zh: '流畅', en: 'Smooth' },
]
const bySlug = new Map(facetTags.map(item => [item.slug, item]))
const byLabel = new Map(facetTags.flatMap(item => [[item.zh, item.slug], [item.en, item.slug]] as const))
export function parseFacetTags(input: string) {
  return input.split(/[,，]/).map(value => value.trim()).filter(Boolean).map(value => byLabel.get(value) ?? value)
}

export function formatFacetTag(slug: string, locale: Locale) {
  return bySlug.get(slug)?.[locale === 'en' ? 'en' : 'zh'] ?? slug
}

const zh = {
  all: '全部', standard: '标准', pure: '简约看图', filters: '筛选', reset: '清空',
  uses: '用途', styles: '风格', license: '授权', origin: '来源',
  allOrigins: '全部来源', seedOrigin: '官方种子库', teamOrigin: '团队素材',
  showAllMedia: '不限载体查看', tagsHint: '自定义标签，逗号分隔',
  featured: '精选优先', citations: '引用最多', newest: '最近加入', relevance: '相关度', sort: '排序',
  results: '条灵感', loading: '正在加载…', open: '查看详情', copy: '复制提示词',
  moreFailed: '下一页加载失败', allShown: (count: number) => `已展示全部 ${count} 条素材`,
  backToTop: '回到顶部', newAssets: '有新素材 · 回到顶部刷新',
  save: '收藏', basket: '加入或移出引用篮', preview: '预览', pending: '处理中', failed: '预览暂不可用',
  draft: '待完善', featuredBadge: '精选', cites: '引用', liveSandbox: '交互示范', concept: '构想',
  techniques: '视觉技法', matches: '相关技法', noMatches: '没有找到匹配的灵感',
  tryAgain: '试试描述画面，例如「镜头慢慢靠近」，或去掉一个筛选条件。', browse: '查看全部灵感',
  filterResults: '在当前结果中筛选…', searchAll: '搜索全部结果', clear: '清空搜索',
  recentSearches: '最近搜索', quickActions: '快捷操作', done: '完成',
  spotlight: '本周主推', weekCuration: '团队策展', inboxPending: '条待确认 · 收件箱', inboxClear: '收件箱 · 已清空',
  picks: '本周精选', allLibrary: '全部灵感', frequent: '常用技法', frequentHint: '拖曳浏览 · 点开直看实战片段',
  browseDomains: '按维度浏览', teamExamples: '团队实例',
  activity: '团队近况', explore: '常搜灵感', globalSearch: '全局搜索',
  dictTitle: '视觉技法词典', dictUnit: '项智能知识条', dictDesc: '查看团队共用的受控词表、易混技法对比与实拍/代码提示词。',
  specMedia: '媒介与规格', specMoodUse: '风格与用途', specDefault: '团队精选参考',
  inspiration: ['镜头慢慢靠近', '柔和的侧光', '按钮轻轻回弹', '匹配剪辑', '胶片颗粒'],
  usePresets, stylePresets,
  today: '今天', yesterday: '昨天', daysAgo: '天前',
  propose: '提议新技法', submit: '提交提案', submitted: '提案已提交，等待审核', nameZh: '中文名称',
  nameEn: '英文名称', description: '简要描述', languageHint: '中英文名称至少填写一项',
  compare: '易混技法对比', guide: '实现方法与提示词', prompt: '复制技法提示词', related: '相关技法',
  merge: '合并技法', destination: '合并到', mergeHint: '所有标注和别名将移至目标技法，当前技法将停止使用。',
  confirm: '确认合并', copied: '已复制', examples: '团队示例', missing: '待补充', exclude: '排除',
  include: '取消排除', searchHelp: '可使用中英文名称、别名或日常描述。', close: '关闭',
  paletteHintNav: '选择', paletteHintOpen: '打开',
  trigger: '触发', change: '变化', endState: '结束态',
}
const en: typeof zh = {
  all: 'All', standard: 'Standard', pure: 'Gallery', filters: 'Filter', reset: 'Reset',
  uses: 'Use', styles: 'Mood', license: 'License', origin: 'Source',
  allOrigins: 'All Sources', seedOrigin: 'Official Seed', teamOrigin: 'Team Assets',
  showAllMedia: 'Show All Media', tagsHint: 'Custom tags, comma-separated',
  featured: 'Featured', citations: 'Most cited', newest: 'Newest', relevance: 'Relevance', sort: 'Sort by',
  results: 'references', loading: 'Loading…', open: 'View details', copy: 'Copy prompt',
  moreFailed: 'Couldn’t load the next page', allShown: count => count === 1 ? '1 item shown' : `All ${count} items shown`,
  backToTop: 'Back to top', newAssets: 'New assets · Refresh at top',
  save: 'Save', basket: 'Toggle reference basket', preview: 'Preview', pending: 'Processing', failed: 'Preview unavailable',
  draft: 'Needs review', featuredBadge: 'Featured', cites: 'cites', liveSandbox: 'Live Sandbox', concept: 'Concept',
  techniques: 'Techniques', matches: 'Matching techniques', noMatches: 'No matching references',
  tryAgain: 'Try describing the scene, like “camera slowly moves closer”, or remove a filter.', browse: 'Browse all references',
  filterResults: 'Filter current results…', searchAll: 'Search all results for', clear: 'Clear search',
  recentSearches: 'Recent searches', quickActions: 'Quick actions', done: 'Done',
  spotlight: 'Weekly Spotlight', weekCuration: 'Team Curation', inboxPending: 'to review · Inbox', inboxClear: 'Inbox · All clear',
  picks: 'Featured This Week', allLibrary: 'All Library', frequent: 'Popular Techniques', frequentHint: 'Drag to browse · Open real clips',
  browseDomains: 'Browse Dimensions', teamExamples: 'team examples',
  activity: 'Team Activity', explore: 'Quick Searches', globalSearch: 'Command Search',
  dictTitle: 'Visual Taxonomy', dictUnit: 'smart tag entries', dictDesc: 'Explore controlled techniques, confusable comparisons & reusable prompt specs.',
  specMedia: 'Media & Specs', specMoodUse: 'Mood & Use', specDefault: 'Team curated spotlight',
  inspiration: ['Camera slowly moves closer', 'Soft side lighting', 'Button springs back', 'Match cut', 'Film grain'],
  usePresets, stylePresets,
  today: 'Today', yesterday: 'Yesterday', daysAgo: 'd ago',
  propose: 'Propose a technique', submit: 'Submit proposal', submitted: 'Submitted for review', nameZh: 'Chinese name',
  nameEn: 'English name', description: 'Short description', languageHint: 'Enter a name in at least one language.',
  compare: 'Compare similar techniques', guide: 'Implementation and prompts', prompt: 'Copy tag prompt', related: 'Related',
  merge: 'Merge technique', destination: 'Merge into', mergeHint: 'All annotations and aliases will move to the selected technique. The current technique will be retired.',
  confirm: 'Confirm merge', copied: 'Copied', examples: 'Team examples', missing: 'Not documented yet', exclude: 'Exclude',
  include: 'Remove exclusion', searchHelp: 'Try Chinese or English names, aliases or a description.', close: 'Close',
  paletteHintNav: 'Navigate', paletteHintOpen: 'Open',
  trigger: 'Trigger', change: 'Change', endState: 'End state',
}

export function useCopy() {
  const { locale, t } = useLocale()
  return { locale, t, copy: locale === 'zh-CN' ? zh : en }
}
export function names(item: TechniqueDto, locale: Locale) {
  return locale === 'zh-CN' ? [item.nameZh, item.nameEn] as const : [item.nameEn, item.nameZh] as const
}
export function summary(item: TechniqueDto, locale: Locale) {
  return locale === 'zh-CN' ? item.summaryZh || item.summaryEn : item.summaryEn || item.summaryZh
}
