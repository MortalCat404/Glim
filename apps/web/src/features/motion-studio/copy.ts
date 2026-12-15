import { useLocale } from '../../i18n/locale.js'

const zh = {
  media: '文件与链接', entry: '动效起点', CODE: '代码', RECORDING: '录屏与曲线', IDEA: '灵感便签',
  editor: '动效代码', run: '运行预览', reset: '恢复示例', preview: '实时预览', starter: '按住试试',
  template: '起步模板', tplSpring: '弹簧按钮', tplPulse: '脉冲波纹', tplCard: '3D 卡片倾斜', tplProgress: '丝滑进度条',
  invalidCode: '请输入有效代码，大小不超过 512 KiB。', previewError: '预览失败，请检查 TSX 和导入项。',
  recording: '选择录屏', curves: '动效参数', optional: '可选', custom: '自定义曲线',
  easing: '缓动曲线', duration: '时长（毫秒）', stiffness: '刚度', damping: '阻尼', mass: '质量',
  invalidCurve: '请检查时长、弹簧参数和曲线。贝塞尔曲线的两个横坐标都应在 0 到 1 之间。',
  invalidFile: '请选择不超过 200 MiB 的 MP4、MOV 或 WebM 录屏。',
  ideaBadge: '灵感便签 · 非可运行动效', trigger: '触发条件', change: '状态变化', endState: '最终落态',
  triggerHint: '按住收藏按钮', changeHint: '图标缩小，松开时轻轻回弹', endHint: '图标恢复原尺寸，保持选中',
  incomplete: '请填写触发条件、状态变化和最终落态。', title: '标题', why: '保存理由',
  titleHint: '给动效起个名字', whyHint: '哪一处交互值得借鉴？', license: '授权类型', destination: '保存位置',
  draft: '个人草稿', team: '团队公开', save: '保存动效', saveNote: '保存便签', saving: '正在保存…', saved: '已保存',
  partial: '录屏已保存，参数尚未写入。重试即可补全，无需重新上传。', open: '查看素材',
}
const copy = { 'zh-CN': zh, en: {
  media: 'Files & links', entry: 'Motion entry', CODE: 'Code', RECORDING: 'Recording & curves', IDEA: 'Idea note',
  editor: 'Motion code', run: 'Run preview', reset: 'Reset starter', preview: 'Live preview', starter: 'Press and hold',
  template: 'Starter template', tplSpring: 'Spring button', tplPulse: 'Pulse rings', tplCard: '3D hover card', tplProgress: 'Smooth progress',
  invalidCode: 'Enter non-empty code up to 512 KiB.', previewError: 'Preview failed. Check the TSX and imports.',
  recording: 'Choose a recording', curves: 'Motion parameters', optional: 'Optional', custom: 'Custom curve',
  easing: 'Easing', duration: 'Duration (ms)', stiffness: 'Stiffness', damping: 'Damping', mass: 'Mass',
  invalidCurve: 'Check the timing and spring values. Both Bézier x coordinates must be between 0 and 1.',
  invalidFile: 'Choose an MP4, MOV or WebM recording up to 200 MiB.',
  ideaBadge: 'Idea note · Non-playable', trigger: 'Trigger', change: 'State change', endState: 'End state',
  triggerHint: 'Hold the save button', changeHint: 'The icon shrinks and springs back on release',
  endHint: 'The icon returns to full size and stays selected', incomplete: 'Fill in all three parts of the idea.',
  title: 'Title', why: 'Why saved', titleHint: 'Name this motion', whyHint: 'What makes this interaction worth saving?',
  license: 'License', destination: 'Destination', draft: 'Personal draft', team: 'Team library', save: 'Save motion',
  saveNote: 'Save note', saving: 'Saving…', saved: 'Saved',
  partial: 'Recording saved. Retry to attach the parameters without uploading again.', open: 'Open reference',
} satisfies typeof zh }

export const useMotionCopy = () => copy[useLocale().locale]
