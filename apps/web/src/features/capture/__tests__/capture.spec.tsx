import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { captureApi } from '../api.js'
import { CaptureWorkbench } from '../CaptureWorkbench.js'
import { DuplicateNotice } from '../DuplicateNotice.js'
import { trimShortcut } from '../FilmstripTrimmer.js'
import { readTransfer, validLink } from '../shortcuts.js'

describe('capture workbench', () => {
  it('moves I and O independently, prevents inverted ranges, and toggles playback with Space', () => {
    const media = { paused: true, play: vi.fn(async () => {}), pause: vi.fn() }
    const initial = { startMs: 0, endMs: 9000 }
    const markedIn = trimShortcut('I', 1700.2, 9000, initial, media)
    const markedOut = trimShortcut('o', 5600, 9000, markedIn, media)
    expect(markedOut).toEqual({ startMs: 1700, endMs: 5600 })
    expect(trimShortcut('i', 6050, 9000, markedOut, media).startMs).toBe(5599)
    expect(trimShortcut('O', 0, 9000, markedOut, media).endMs).toBe(1701)
    trimShortcut(' ', 0, 9000, initial, media)
    media.paused = false
    trimShortcut(' ', 0, 9000, initial, media)
    expect(media.play).toHaveBeenCalledOnce()
    expect(media.pause).toHaveBeenCalledOnce()
  })

  it('prioritizes pasted files and ignores non-HTTP or credential-bearing links', () => {
    const file = new File(['mock'], 'cover.png', { type: 'image/png' })
    const paste = (files: File[], text: string) => readTransfer({ files, getData: () => text } as unknown as DataTransfer)
    expect(paste([file], 'https://example.org')).toBe(file)
    expect(paste([], ' https://example.org/v ')).toBe('https://example.org/v')
    expect(paste([], 'not a link')).toBeNull()
    expect(validLink('javascript:alert(1)')).toBe(false)
    expect(validLink('https://user:pass@example.org')).toBe(false)
  })

  it('renders private defaults and separate merge and save-new actions', () => {
    const html = renderToStaticMarkup(<LocaleProvider>
      <CaptureWorkbench initialSource="https://example.org" />
      <DuplicateNotice matches={[{ assetId: randomUUID(), code: 'A-7', matchType: 'SOURCE_URL', hammingDistance: null }]}
        canMerge busy={false} onMerge={vi.fn()} onSaveNew={vi.fn()} />
    </LocaleProvider>)
    expect(html).toContain('data-license="EXTERNAL_INSPIRATION"')
    expect(html).toContain('data-value="PERSONAL_DRAFT"')
    expect(html).toContain('value="PERSONAL_DRAFT"')
    expect(html).toContain('个人草稿')
    expect(html).toContain('A-7')
    expect(html).toContain('补充我的理由/标注到原素材')
    expect(html).toContain('仍存为新条')
    expect(html).not.toContain('required=""')
  })

  it('stages bytes and checks their SHA before a duplicate decision without completing an unwanted asset', async () => {
    const sessionId = randomUUID()
    vi.stubGlobal('location', { origin: 'https://glim.example.org' })
    const fetcher = vi.fn(async (url: string | URL, init: RequestInit) => {
      if (String(url).endsWith('/init')) return Response.json({ sessionId, method: 'PUT', headers: {},
        uploadUrl: '/api/v1/uploads/' + sessionId + '/binary', expiresAt: new Date().toISOString() })
      if (init.method === 'PUT') return new Response(null, { status: 204 })
      return Response.json({ duplicates: [] })
    })
    vi.stubGlobal('fetch', fetcher)
    const file = new File(['abc'], 'file.png', { type: 'image/png' })
    expect(await captureApi.stage(file, new AbortController().signal)).toEqual({ sessionId, duplicates: [] })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT', body: file, credentials: 'same-origin' })
    expect(fetcher.mock.calls[2]?.[1].body).toBe(JSON.stringify({
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }))
  })
})

it('stages a file without reading it into memory or prechecking SHA on an insecure LAN', async () => {
  const sessionId = randomUUID()
  const file = new File(['abc'], 'photo.png', { type: 'image/png' })
  const read = vi.spyOn(file, 'arrayBuffer')
  vi.stubGlobal('location', { origin: 'http://lan.example.org' })
  vi.stubGlobal('crypto', {})
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => init.method === 'PUT'
    ? new Response(null, { status: 204 })
    : Response.json({ sessionId, method: 'PUT', headers: {}, expiresAt: new Date().toISOString(),
      uploadUrl: '/api/v1/uploads/' + sessionId + '/binary' }))
  vi.stubGlobal('fetch', fetcher)
  expect(await captureApi.stage(file, new AbortController().signal)).toEqual({ sessionId, duplicates: [] })
  expect(read).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls[1]![1].body).toBe(file)
})

it.each([['art.svg', 'image/png'], ['art.png', 'image/svg+xml'], ['art.html', 'text/html']])(
  'rejects unsafe initial files before staging or previewing %s (%s)', (name, type) => {
    const markup = renderToStaticMarkup(<LocaleProvider>
      <CaptureWorkbench initialSource={new File(['bytes'], name, { type })} />
    </LocaleProvider>)
    expect(markup).toContain('role="alert"')
    expect(markup).toContain('不支持')
    expect(markup).not.toContain('capture-name')
    expect(markup).toContain('name="licenseType"')
  })
