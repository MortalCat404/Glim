import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Tags } from 'lucide-react'
import { Button } from '../../components/ui/Button.js'
import { useLocale } from '../../i18n/locale.js'
import { QueryState } from '../agents/Access.js'
import { summary } from '../search/copy.js'
import { invalidateDiscovery } from '../search/useDomainEventsInvalidation.js'
import { useTaxonomySnapshot } from '../search/useTaxonomySnapshot.js'
import { adminApi } from './api.js'
import { useAdminCopy } from './copy.js'

export function TaxonomyProposals() {
  const { locale, t } = useLocale()
  const c = useAdminCopy()
  const client = useQueryClient()
  const taxonomy = useTaxonomySnapshot()
  const proposals = useQuery({
    queryKey: ['taxonomy', 'proposals'], queryFn: ({ signal }) => adminApi.proposals(signal),
    gcTime: 0, retry: false,
  })
  const decision = useMutation({
    mutationFn: adminApi.decide, retry: false,
    // Prefix invalidation refreshes both the proposal queue and the public snapshot.
    onSuccess: () => invalidateDiscovery(client, 'TAXONOMY_CHANGED'),
  })
  return <section className="access-card">
    <h2><Tags />{c.proposals}</h2>
    {decision.isError && <p role="alert" className="error">{t('request_failed')}</p>}
    {decision.isSuccess && <p role="status">{c.reviewed}</p>}
    {taxonomy.isError && <QueryState query={taxonomy} />}
    {proposals.isError || !proposals.data?.items.length ? <QueryState query={proposals} /> :
      proposals.data.items.map(item => {
        const domain = taxonomy.data?.domains.find(row => row.id === item.domainId)
        return <article className="admin-proposal" key={item.id}>
          <div>
            <small className="access-muted">{item.code} · {locale === 'en' ? domain?.nameEn : domain?.nameZh}</small>
            <h3>{item.nameZh} · {item.nameEn}</h3>
            <p>{summary(item, locale)}</p>
          </div>
          <div className="access-row">
            {(['approve', 'reject'] as const).map(action =>
              <Button key={action} variant={action === 'approve' ? 'primary' : 'danger'}
                disabled={decision.isPending} onClick={() => decision.mutate({ id: item.id, action })}>
                {c[action]}
              </Button>)}
          </div>
        </article>
      })}
  </section>
}
