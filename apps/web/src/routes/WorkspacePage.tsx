import { Link, useLocation } from '@tanstack/react-router'
import { ArrowRight, Bookmark, Bot, ChevronRight, Folder, Images, Inbox, Shield, Sparkles } from 'lucide-react'
import { useLocale } from '../i18n/locale.js'
import { domains, mediaLabels, validateFilters, type Page } from '../layouts/navigation.js'
import { DomainArtwork } from './DomainArtwork.js'

const icons = { discover: Sparkles, library: Images, inbox: Inbox, favorites: Bookmark, collections: Folder,
  agents: Bot, admin: Shield }

export function WorkspacePage({ page }: { page: Page }) {
  const { t } = useLocale()
  const { media, domain, view } = validateFilters(useLocation().search)
  const section = page === 'collections' && view === 'favorites' ? view : page
  const filter = page === 'library' && (domain ?? (media && mediaLabels[media]))
  const Icon = icons[section]
  const discover = page === 'discover'
  return (
    <div className={discover ? 'page discover' : 'page'}>
      <h1>{t(section)}{filter && <><ChevronRight />{t(filter)}</>}</h1>
      <section className="empty-state">
        <div className="empty-symbol"><Icon /></div>
        <h2>{t(`${section}_title`)}</h2>
        <p>{t(`${section}_copy`)}</p>
        {(discover || filter || section === 'favorites' || section === 'collections' || page === 'inbox') && (
          <Link className={`btn ${discover ? 'primary' : 'secondary'}`} to="/library" search={{}}>
            {t('browse_library')}<ArrowRight />
          </Link>
        )}
      </section>
      {discover && (
        <section className="domain-section">
          <h2>{t('explore_domains')}</h2>
          <div className="domain-grid">
            {domains.map(item => (
              <Link className="domain-card" key={item.label} to={item.to} search={item.search}>
                <DomainArtwork domain={item.label} />
                <span>{t(item.label)}<ChevronRight /></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
