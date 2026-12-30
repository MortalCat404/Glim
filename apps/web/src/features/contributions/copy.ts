import type { ContributionCitationDto, Locale } from '@glim/contracts'
import { copy as referenceCopy } from '../detail/copy.js'

const zh = {
  published: '已发布素材', total: '累计被引用', weekly: '近 7 天新增引用', pending: '待整理收件箱',
  assets: '我的素材', assetsSub: '已排除官方种子库', feed: '引用动态', sort: '素材排序', citations: '按引用次数', newest: '最新发布',
  emptyAssets: '还没有发布素材', review: '整理收件箱',
  emptyFeed: '当团队成员或 Agent 引用你的素材时，动态会显示在这里。',
  stale: (count: number) => `有 ${count} 条草稿超过 7 天未整理`,
  limit: (count: number) => `仅显示前 ${count} 条素材`,
}

const en: typeof zh = {
  published: 'Published Assets', total: 'Total Citations', weekly: 'Citations (7d)', pending: 'Inbox Pending',
  assets: 'My Assets', assetsSub: 'Official seed excluded', feed: 'Citation Feed', sort: 'Sort assets', citations: 'Most cited', newest: 'Newest',
  emptyAssets: 'No published assets yet', review: 'Review inbox',
  emptyFeed: 'When teammates or agents use your references, their citations will appear here.',
  stale: count => `${count} ${count === 1 ? 'draft' : 'drafts'} unreviewed for 7+ days`,
  limit: count => `Showing the first ${count} assets`,
}

export const contributionsCopy = { 'zh-CN': zh, en }

export function citationCopy(item: ContributionCitationDto, locale: Locale) {
  const english = locale === 'en'
  const title = item.assetTitle ? (english ? `“${item.assetTitle}”` : `「${item.assetTitle}」`) : '#' + item.assetCode
  const actor = item.actorName
  switch (item.source) {
    case 'MCP_AGENT': {
      const client = item.agentClientName ?? referenceCopy(locale, 'mcpAgent')
      return english
        ? { subject: `${actor}’s ${client}`, action: ` cited ${title}` }
        : { subject: `${actor} 的 ${client}`, action: ` 引用了${title}` }
    }
    case 'WEB_COPY': {
      const target = item.target && referenceCopy(locale, item.target)
      return { subject: actor, action: english
        ? ` copied the prompt for ${title}${target ? ' (' + target + ')' : ''}`
        : ` 复制了${title}的提示词${target ? '，用于' + target : ''}` }
    }
    case 'WEB_BASKET':
      return { subject: actor, action: english ? ` added ${title} to the reference basket` : ` 将${title}加入引用篮` }
    case 'COLLECTION':
      return { subject: actor, action: english ? ` saved ${title} to a collection` : ` 将${title}收入合集` }
  }
}
