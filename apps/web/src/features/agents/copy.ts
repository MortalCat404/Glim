import { useLocale } from '../../i18n/locale.js'

const zh = {
  connect: '快速连接', endpoint: 'MCP 服务地址', copy: '复制', copied: '已复制',
  instructions: '选择客户端并复制配置。首次连接时，在浏览器中登录并确认权限。Glim 使用 OAuth 2.1 和 PKCE S256，无需静态 API 密钥。',
  client: '客户端', grants: '我的授权', member: '成员', scopes: '权限范围', created: '授权时间', last: '上次使用',
  status: '状态', active: '有效', expired: '已过期', revoked: '已撤销', revoke: '撤销', never: '尚未使用',
  activity: '最近的智能体活动', time: '时间', tool: '工具', action: '操作', actor: '操作者',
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
