import { useLocale } from '../../i18n/locale.js'

const zh = {
  title: '采集素材', drop: '拖入图片或视频', browse: '选择文件', paste: '也可以粘贴文件或链接',
  url: '来源链接', urlHint: '粘贴网页或媒体链接', why: '为什么想保存它？', whyHint: '记下值得借鉴的细节，稍后也可以补充',
  destination: '保存到', draft: '个人草稿', team: '团队公开', save: '保存素材', saving: '正在保存…',
  saved: '已保存', uploading: '正在上传并查重…', ready: '上传就绪', replace: '更换文件', clear: '移除文件',
  svg: '不支持 SVG，请改用 PNG、JPG 或 WebP。', unsupported: '不支持的格式。可上传 PNG、JPG、WebP、GIF、AVIF、MP4、WebM 或 MOV。',
  tooLarge: '文件过大。图片上限为 20 MB，视频上限为 200 MB。', blocked: '无法访问此地址，请改用公开的 HTTP(S) 链接，避开本机或内网地址。',
  invalidInput: '请检查文件内容、来源链接及素材信息后重试。', denied: '无权执行此操作，请检查目标空间和素材权限。',
  invalid: '请选择图片、视频或有效的 HTTP(S) 链接。', failed: '操作未完成，请检查文件或网络后重试。',
  retry: '重试', duplicate: '发现相似素材', match: '已有素材', merge: '补充我的理由/标注到原素材',
  keep: '仍存为新条', needReason: '填写理由或选择技法后，可补充到团队公开素材。',
  forbidden: '只有团队公开素材可以接收补充。', in: '入点', out: '出点', play: '播放或暂停', preview: '本地预览',
  technique: '为原素材补充技法（可选）', segment: '选择技法，保存这段标注', rangeHint: '入点和出点仅用于预览。选择技法后，区间将作为标注保存，原片保留。',
  partial: '素材已保存，补充信息未完成。请重试。', sha: '文件相同', source: '来源相同', similar: '画面相似',
}
const copy = { 'zh-CN': zh, en: {
  title: 'Capture', drop: 'Drop an image or video', browse: 'Choose file', paste: 'Or paste a file or link',
  url: 'Source URL', urlHint: 'Paste a page or media URL', why: 'Why save this?', whyHint: 'Note what stood out, or come back to it later',
  destination: 'Save to', draft: 'Personal draft', team: 'Team library', save: 'Save asset', saving: 'Saving…',
  saved: 'Saved', uploading: 'Uploading and checking for duplicates…', ready: 'Upload ready', replace: 'Replace file', clear: 'Remove file',
  svg: 'SVG is unsupported. Choose PNG, JPG or WebP.', unsupported: 'Unsupported format. Choose PNG, JPG, WebP, GIF, AVIF, MP4, WebM or MOV.',
  tooLarge: 'Choose an image up to 20 MB or a video up to 200 MB.', blocked: 'Use a public HTTP(S) URL. Private and loopback addresses are blocked.',
  invalidInput: 'Check the file, source URL and asset details and try again.', denied: 'Check your access to this asset and destination space.',
  invalid: 'Choose an image, video or valid HTTP(S) URL.', failed: 'Could not finish. Check your file or connection and try again.',
  retry: 'Retry', duplicate: 'Possible duplicate', match: 'Existing asset', merge: 'Merge contribution',
  keep: 'Save as new', needReason: 'Add a reason or select a technique to contribute to a team asset.',
  forbidden: 'Only team assets can receive contributions.', in: 'In', out: 'Out', play: 'Play or pause', preview: 'Local preview',
  technique: 'Add a technique to the original (optional)', segment: 'Choose a technique to save this range', rangeHint: 'Trim the preview. Choose a technique to save the range as an annotation and keep the original.',
  partial: 'Asset saved. Retry to finish updating its details.', sha: 'Identical file', source: 'Same source', similar: 'Similar image',
} satisfies typeof zh }

export const useCaptureCopy = () => copy[useLocale().locale]
