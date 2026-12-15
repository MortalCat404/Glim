import type { AssetDto, DuplicateMatchDto } from '@glim/contracts'
import { CopyPlus, GitMerge } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button.js'
import { Select } from '../../components/ui/Select.js'
import { captureApi } from './api.js'
import { useCaptureCopy } from './copy.js'

interface Props {
  matches: DuplicateMatchDto[]
  busy: boolean
  canMerge: boolean
  onMerge: (id: string) => void
  onSaveNew: () => void
}

export function DuplicateNotice({ matches, busy, canMerge, onMerge, onSaveNew }: Props) {
  const t = useCaptureCopy()
  const [selected, select] = useState('')
  const options = [...new Map(matches.map(m => [m.assetId, m])).values()]
  const match = options.find(m => m.assetId === selected) ?? options[0]
  const [detail, setDetail] = useState<AssetDto>()
  const id = match?.assetId
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void captureApi.existing(id, controller.signal).then(asset => {
      if (!controller.signal.aborted) setDetail(asset)
    }).catch(() => { if (!controller.signal.aborted) setDetail(undefined) })
    return () => controller.abort()
  }, [id])
  if (!match) return null
  const asset = detail?.id === id ? detail : undefined
  const restricted = asset && asset.spaceType !== 'TEAM_PUBLIC'
  return <section className="capture-match" aria-label={t.duplicate}>
    <strong>{t.duplicate}</strong>
    <div className="capture-row">
      {options.length === 1 ? <code>{match.code}</code> :
        <Select size="sm" value={match.assetId} aria-label={t.match} disabled={busy}
          onChange={e => select(e.target.value)}>
          {options.map(item => <option key={item.assetId} value={item.assetId}>{item.code}</option>)}
        </Select>}
      <span>{match.matchType === 'SHA256' ? t.sha : match.matchType === 'SOURCE_URL' ? t.source : t.similar}</span>
    </div>
    {asset && <div className="capture-row">
      {asset.sha256 && asset.processState === 'READY' &&
        <img width="64" height="48" src={`/media/${asset.id}/thumb_480/${asset.currentVersion}`} alt="" />}
      <p>{asset.title ?? asset.sourceDomain ?? asset.whySaved}</p>
    </div>}
    {restricted ? <p>{t.forbidden}</p> : !canMerge && <p>{t.needReason}</p>}
    <Button variant="primary" disabled={busy || !canMerge || !!restricted} onClick={() => onMerge(match.assetId)}>
      <GitMerge />{t.merge}
    </Button>
    <Button disabled={busy} onClick={onSaveNew}><CopyPlus />{t.keep}</Button>
  </section>
}
