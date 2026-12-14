import type { Locale, TechniqueDto } from '@glim/contracts'
import { useLocale } from '../../i18n/locale.js'

const zh = {
  all: '全部', standard: '标准', pure: '纯净', filters: '更多筛选', reset: '清空筛选',
  uses: '用途', styles: '风格', license: '授权', tagsHint: '多个标签用逗号分隔',
  featured: '精选优先', citations: '引用最多', newest: '最近加入', relevance: '相关度', sort: '排序',
  results: '条灵感', more: '加载更多', loading: '正在加载…', open: '查看详情', copy: '快速复制提示词',
  save: '收藏', basket: '加入或移出参考篮', preview: '预览', pending: '处理中', failed: '预览暂不可用',
  techniques: '视觉技法', matches: '相关技法', noMatches: '没有找到匹配的灵感',
  tryAgain: '试试描述画面，例如「镜头慢慢靠近」，或去掉一个筛选条件。', browse: '查看全部灵感',
  search: '描述画面、技法或素材…', searchAll: '在灵感库中搜索', clear: '清空搜索',
  spotlight: '今日推荐', picks: '团队精选', frequent: '常用技法', activity: '团队最近更新',
  explore: '从一句话开始', inspiration: ['镜头慢慢靠近', '柔和的侧光', '按钮轻轻回弹'],
  propose: '提议新技法', submit: '提交提案', submitted: '提案已提交，等待审核', nameZh: '中文名称',
  nameEn: '英文名称', description: '简要描述', languageHint: '中英文名称至少填写一项',
  compare: '易混技法对比', guide: '实现方法与提示词', prompt: '复制技法提示词', related: '相关技法',
  merge: '合并技法', destination: '合并到', mergeHint: '所有标注和别名将移至目标技法，当前技法将停止使用。',
  confirm: '确认合并', copied: '已复制', examples: '团队示例', missing: '待补充', exclude: '排除',
  include: '取消排除', searchHelp: '可使用中英文名称、别名或日常描述。', close: '关闭',
}
const en: typeof zh = {
  all: 'All', standard: 'Standard', pure: 'Pure', filters: 'Filters', reset: 'Reset filters',
  uses: 'Use', styles: 'Style', license: 'License', tagsHint: 'Separate tags with commas',
  featured: 'Featured', citations: 'Most cited', newest: 'Newest', relevance: 'Relevance', sort: 'Sort by',
  results: 'references', more: 'Load more', loading: 'Loading…', open: 'View details', copy: 'Quick copy prompt',
  save: 'Favorite', basket: 'Toggle reference basket', preview: 'Preview', pending: 'Processing', failed: 'Preview unavailable',
  techniques: 'Techniques', matches: 'Matching techniques', noMatches: 'No matching references',
  tryAgain: 'Try describing the scene, like “camera slowly moves closer”, or remove a filter.', browse: 'Browse all references',
  search: 'Describe a scene, technique or reference…', searchAll: 'Search the library', clear: 'Clear search',
  spotlight: 'Spotlight', picks: 'Team picks', frequent: 'Popular techniques', activity: 'Recent team updates',
  explore: 'Start with a phrase', inspiration: ['Camera slowly moves closer', 'Soft side lighting', 'Button springs back'],
  propose: 'Propose a technique', submit: 'Submit proposal', submitted: 'Submitted for review', nameZh: 'Chinese name',
  nameEn: 'English name', description: 'Short description', languageHint: 'Enter a name in at least one language.',
  compare: 'Compare similar techniques', guide: 'Implementation and prompts', prompt: 'Copy tag prompt', related: 'Related',
  merge: 'Merge technique', destination: 'Merge into', mergeHint: 'All annotations and aliases will move to the selected technique. The current technique will be retired.',
  confirm: 'Confirm merge', copied: 'Copied', examples: 'Team examples', missing: 'Not documented yet', exclude: 'Exclude',
  include: 'Remove exclusion', searchHelp: 'Try Chinese or English names, aliases or a description.', close: 'Close',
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
