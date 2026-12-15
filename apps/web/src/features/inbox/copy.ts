import { useLocale } from '../../i18n/locale.js'

const zh = {
  queue: '草稿队列', edit: '编辑', remove: '删除', cancel: '取消', apply: '保存标注', styleTags: '风格标签（逗号分隔）',
  inbox: '收件箱', empty: '收件箱已整理完毕', include: '包含我的未完善团队素材', draft: '个人草稿', team: '团队公开',
  loading: '正在加载…', loadMore: '加载更多', prev: '上一条', next: '下一条', complete: '完整度',
  title: '标题', why: '收藏理由', titleHint: '给素材起个名字', whyHint: '哪一处值得再看？',
  save: '保存并下一条', saveChanges: '保存更改', publish: '发布到团队', saved: '已保存', published: '已发布到团队', failed: '媒体处理失败，原文件和记录已保留。',
  retry: '重试', processing: '媒体处理中', error: '操作失败，请重试。', source: '来源链接',
  notes: '技法标注', confirm: '确认', reject: '拒绝', confirmed: '已确认', suggested: '建议',
  add: '添加标注', segment: '添加片段', technique: '选择技法', unavailable: '暂无可用技法', note: '补充说明（可选）',
  whole: '整条素材', range: '时间区间', region: '画面区域', start: '起点（毫秒）', end: '终点（毫秒）',
  invalid: '请检查区间或区域边界。', cuts: '镜头吸附', width: '宽度', height: '高度', left: '左侧', top: '顶部',
  annotationsHint: '实线为已确认，虚线为待确认建议。', refresh: '刷新', useTags: '用途标签（逗号分隔）',
}
const copy = { 'zh-CN': zh, en: {
  queue: 'Draft queue', edit: 'Edit', remove: 'Delete', cancel: 'Cancel', apply: 'Save annotation', styleTags: 'Style tags (comma separated)',
  inbox: 'Inbox', empty: 'All caught up', include: 'Include my incomplete team assets', draft: 'Personal draft', team: 'Team library',
  loading: 'Loading…', loadMore: 'Load more', prev: 'Previous', next: 'Next', complete: 'Completeness',
  title: 'Title', why: 'Why saved', titleHint: 'Name this asset', whyHint: 'What would you revisit?',
  save: 'Save & Next', saveChanges: 'Save changes', publish: 'Publish to Team', saved: 'Saved', published: 'Published to team', failed: 'Processing failed. The file and notes are preserved.',
  retry: 'Retry', processing: 'Processing media', error: 'Could not finish. Try again.', source: 'Source link',
  notes: 'Technique annotations', confirm: 'Confirm', reject: 'Reject', confirmed: 'Confirmed', suggested: 'Suggested',
  add: 'Add annotation', segment: 'Add segment', technique: 'Choose technique', unavailable: 'No techniques available', note: 'Note (optional)',
  whole: 'Whole asset', range: 'Time range', region: 'Image region', start: 'Start (ms)', end: 'End (ms)',
  invalid: 'Check the time range or region boundaries.', cuts: 'Snap to shots', width: 'Width', height: 'Height', left: 'Left', top: 'Top',
  annotationsHint: 'Solid ranges are confirmed. Dashed ranges are suggestions.', refresh: 'Refresh', useTags: 'Use tags (comma separated)',
} satisfies typeof zh }
export const useInboxCopy = () => copy[useLocale().locale]
