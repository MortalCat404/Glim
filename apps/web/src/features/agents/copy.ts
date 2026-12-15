import type { AuditAction, AuditLogDto, Locale } from '@glim/contracts'
import { useLocale } from '../../i18n/locale.js'

const zh = {
  connect: '快速连接', endpoint: 'MCP 服务地址', copy: '复制', copied: '已复制',
  instructions: '选择客户端并复制配置。首次连接时，在浏览器中登录并确认权限。Glim 使用 OAuth 2.1 和 PKCE S256，无需静态 API 密钥。',
  client: '客户端', grants: '我的授权', member: '成员', scopes: '权限范围', created: '授权时间', last: '上次使用',
  status: '状态', active: '有效', expired: '已过期', revoked: '已撤销', revoke: '撤销', never: '尚未使用',
  activity: '最近 Agent 活动', time: '时间', tool: '工具', action: '操作', actor: '操作者',
  resource: '资源 / 错误码', outcome: '结果', details: '脱敏详情', empty: '暂无记录', loading: '正在加载…',
  SUCCESS: '成功', DENIED: '已拒绝', FAILED: '失败', confidential: '可读保密素材',
}
const copy = { 'zh-CN': zh, en: {
  connect: 'Quick connect', endpoint: 'MCP endpoint', copy: 'Copy', copied: 'Copied',
  instructions: 'Copy the setup for your client. On first connection, sign in and approve access in your browser. Glim uses OAuth 2.1 with PKCE S256. No static API keys are needed.',
  client: 'Client', grants: 'My grants', member: 'Member', scopes: 'Scopes', created: 'Created', last: 'Last used',
  status: 'Status', active: 'Active', expired: 'Expired', revoked: 'Revoked', revoke: 'Revoke', never: 'Never',
  activity: 'Recent agent activity', time: 'Time', tool: 'Tool', action: 'Action', actor: 'Actor',
  resource: 'Resource / error code', outcome: 'Outcome', details: 'Redacted details', empty: 'No records yet', loading: 'Loading…',
  SUCCESS: 'Success', DENIED: 'Denied', FAILED: 'Failed', confidential: 'Confidential read',
} satisfies typeof zh }
export const useAgentCopy = () => copy[useLocale().locale]

type Label = [string, string]
const actions: Record<AuditAction, Label> = {
  SIGN_IN: ['登录', 'Signed in'], SIGN_OUT: ['退出登录', 'Signed out'],
  INVITE_CREATE: ['创建邀请', 'Created invitation'], INVITE_REVOKE: ['撤销邀请', 'Revoked invitation'],
  INVITE_ACCEPT: ['接受邀请', 'Accepted invitation'],
  PASSWORD_RESET_CREATE: ['生成密码重置链接', 'Created password reset link'],
  PASSWORD_RESET_CONSUME: ['重置密码', 'Reset password'],
  USER_ROLE_CHANGE: ['变更成员角色', 'Changed member role'], USER_STATUS_CHANGE: ['变更成员状态', 'Changed member status'],
  GRANT_CREATE: ['授予 Agent 权限', 'Granted agent access'], GRANT_REVOKE: ['撤销 Agent 授权', 'Revoked agent access'],
  MCP_TOOL_CALL: ['调用 MCP 工具', 'Called MCP tool'], SPACE_UPDATE: ['更新空间', 'Updated space'],
  ASSET_CREATE: ['创建素材', 'Created asset'], ASSET_READ: ['查看素材', 'Viewed asset'],
  ASSET_UPDATE: ['更新素材', 'Updated asset'], ASSET_ARCHIVE: ['归档素材', 'Archived asset'],
  MEDIA_READ: ['读取媒体文件', 'Read media file'], UPLOAD_INIT: ['开始上传', 'Started upload'],
  UPLOAD_COMPLETE: ['完成上传', 'Completed upload'], ANNOTATION_CREATE: ['添加标注', 'Added annotation'],
  ANNOTATION_UPDATE: ['更新标注', 'Updated annotation'], ANNOTATION_CONFIRM: ['确认标注', 'Confirmed annotation'],
  TECHNIQUE_PROPOSE: ['提议新技法', 'Proposed technique'], TECHNIQUE_MERGE: ['合并技法', 'Merged techniques'],
  COLLECTION_UPDATE: ['更新合集', 'Updated collection'], CITATION_RECORD: ['记录引用', 'Recorded citation'],
  PROMPT_COMPILE: ['生成提示词', 'Compiled prompt'], AI_SETTINGS_UPDATE: ['更新 AI 设置', 'Updated AI settings'],
  AI_BACKFILL: ['补全历史素材', 'Ran AI backfill'], AI_INFERENCE: ['运行 AI 推理', 'Ran AI inference'],
  SETTINGS_UPDATE: ['更新系统设置', 'Updated system settings'],
}
type Resource = NonNullable<AuditLogDto['resourceType']>
const resources: Record<Resource, Label> = {
  USER: ['成员', 'Member'], INVITE: ['邀请', 'Invitation'], PASSWORD_RESET: ['密码重置', 'Password reset'],
  GRANT: ['Agent 授权', 'Agent grant'], SPACE: ['空间', 'Space'], ASSET: ['素材', 'Asset'],
  UPLOAD_SESSION: ['上传会话', 'Upload session'], ANNOTATION: ['标注', 'Annotation'], TECHNIQUE: ['技法', 'Technique'],
  COLLECTION: ['合集', 'Collection'], CITATION: ['引用', 'Citation'], SETTINGS: ['设置', 'Settings'],
}
export const auditActionLabel = (action: AuditAction, locale: Locale) => actions[action][locale === 'en' ? 1 : 0]
export const resourceLabel = (type: Resource, locale: Locale) => resources[type][locale === 'en' ? 1 : 0]
