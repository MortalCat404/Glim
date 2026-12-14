import type { Locale } from '@glim/contracts'
import { useLocale } from '../../i18n/locale.js'

const labels = {
  retry: ['重试', 'Retry'], close: ['关闭', 'Close'], cancel: ['取消', 'Cancel'], loading: ['正在加载…', 'Loading…'],
  error: ['操作失败，请重试。', 'Could not complete the action. Try again.'],
  unavailable: ['素材不可用或没有访问权限。', 'This reference is unavailable.'],
  blocked: ['保密素材不能导出提示词。', 'Confidential assets cannot be exported as prompts.'],
  manual: ['手动复制', 'Copy manually'], select: ['文本已选中，请按 ⌘C 或 Ctrl+C。', 'Text selected. Press ⌘C or Ctrl+C.'],
  copy: ['复制', 'Copy'], copied: ['已复制：借鉴 ', 'Copied reference for '],
  linkCopied: ['链接已复制', 'Link copied'], quick: ['快速复制提示词', 'Quick copy prompt'],
  citeFailed: ['已复制，部分引用记录未保存。', 'Copied, but some citations could not be saved.'],
  details: ['素材详情', 'Reference details'], why: ['收藏理由', 'Why saved'], whole: ['完整视频', 'Full video'],
  prompt: ['提示词', 'Prompt'], preview: ['提示词预览', 'Prompt preview'], compiling: ['正在生成预览…', 'Preparing preview…'],
  purpose: ['用途', 'Purpose'], defaultPurpose: ['为新作品提炼视觉技法', 'Adapt visual techniques for a new work'],
  purposeRequired: ['请填写用途。', 'Enter a purpose.'], target: ['输出目标', 'Target'],
  borrow: ['借鉴维度', 'Borrow'], avoid: ['不借鉴', 'Do not borrow'], automatic: ['按标注自动选择', 'Use annotated dimensions'],
  subject: ['主体形象', 'Subject'], branding: ['品牌标识', 'Branding'], text: ['原文案', 'Original copy'],
  md: ['复制 .md 链接', 'Copy .md link'], add: ['加入参考篮', 'Add to basket'], added: ['已加入参考篮', 'Added to basket'],
  clips: ['相同技法的团队素材', 'Team references using this technique'], history: ['最近引用', 'Recent citations'],
  none: ['暂无记录', 'No entries yet'], annotations: ['已确认标注', 'Confirmed annotations'],
  archive: ['归档', 'Archive'], confirm: ['确认归档', 'Confirm archive'], reason: ['归档原因', 'Reason for archiving'],
  explainArchive: ['归档后，素材将从素材库和共享收藏集中移除。原链接只显示归档记录。',
    'Archiving hides the asset from libraries and shared collections. Existing links will show the archive record.'],
  archived: ['素材已归档', 'Asset archived'], archivedAt: ['归档于', 'Archived on'],
  basket: ['参考篮', 'Reference basket'], empty: ['选择素材后，即可组合提示词。', 'Add references to compose a prompt.'],
  full: ['参考篮最多容纳 20 项。', 'The basket holds up to 20 references.'],
  filtered: ['已过滤不可用的参考项', 'Unavailable references filtered'],
  combined: ['复制组合提示词', 'Copy combined prompt'], shareLink: ['复制分享链接', 'Copy share link'],
  task: ['任务描述', 'Task description'], saveAs: ['保存为收藏集', 'Save as collection'],
  saved: ['已保存到收藏集', 'Saved to collection'], partial: ['部分素材未保存，可在收藏集中查看。', 'Some items were not saved. Check the collection.'],
  remove: ['移除', 'Remove'], clear: ['清空', 'Clear'], save: ['保存', 'Save'],
  favorite: ['收藏', 'Favorite'], unfavorite: ['取消收藏', 'Remove from favorites'],
  favorites: ['我的收藏', 'My favorites'], mine: ['我的收藏集', 'My collections'], shared: ['共享收藏集', 'Shared collections'],
  collections: ['收藏集', 'Collections'], choose: ['管理收藏集', 'Manage collections'],
  create: ['新建收藏集', 'New collection'], rename: ['重命名', 'Rename'], name: ['收藏集名称', 'Collection name'],
  share: ['与团队共享', 'Share with team'], unshare: ['停止共享', 'Stop sharing'], sharedLabel: ['已共享', 'Shared'],
  delete: ['删除收藏集', 'Delete collection'], deleteHint: ['只删除收藏集，保留原素材。', 'Original assets will be kept.'],
  noItems: ['暂无可见素材', 'No visible references'], noFolders: ['暂无收藏集', 'No collections yet'],
  inspiration: ['含外部参考，仅可借鉴技法，请勿复刻原作。', 'External inspiration only. Borrow techniques without copying the original.'],
  VIDEO_GEN: ['视频生成', 'Video generation'], IMAGE_GEN: ['图像生成', 'Image generation'],
  CODE_AGENT: ['编程助手', 'Code agent'], GENERAL_CHAT: ['通用对话', 'General chat'], COLLEAGUE: ['同事沟通', 'Colleague'],
  camera_movement: ['运镜', 'Camera movement'], lighting: ['光线', 'Lighting'], composition: ['构图', 'Composition'],
  color: ['色彩', 'Color'], motion: ['动效', 'Motion'], editing: ['剪辑', 'Editing'], typography: ['排版', 'Typography'],
  WEB_COPY: ['复制提示词', 'Prompt copy'], WEB_BASKET: ['参考篮', 'Basket'], MCP_AGENT: ['智能体', 'Agent'],
  COLLECTION: ['收藏集', 'Collection'],
} satisfies Record<string, [string, string]>

export type CopyKey = keyof typeof labels
export function copy(locale: Locale, key: CopyKey) {
  return labels[key][locale === 'en' ? 1 : 0]
}

export function useCopy() {
  const { locale } = useLocale()
  return { locale, t: (key: CopyKey) => copy(locale, key) }
}
