import { randomUUID } from 'node:crypto'
import { syntaxTree } from '@codemirror/language'
import type { AssetDto, MotionEntryKind } from '@glim/contracts'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../../../i18n/locale.js'
import { ThemeProvider } from '../../../styles/theme.js'
import { captureApi } from '../../capture/api.js'
import { editorState } from '../MotionCodeEditor.js'
import { formatPreviewIssue, MotionStudioWorkbench, prepareMotion } from '../MotionStudioWorkbench.js'
import { curvePoints, uploadRecording } from '../recording.js'

function render(initialMode: MotionEntryKind) {
  return renderToStaticMarkup(<LocaleProvider><ThemeProvider>
    <MotionStudioWorkbench initialMode={initialMode} />
  </ThemeProvider></LocaleProvider>)
}

describe('Motion studio', () => {
  it('uses a TSX CodeMirror state and read-only sandbox fallback when unconfigured', () => {
    vi.stubEnv('VITE_SANDBOX_ORIGIN', '')
    try {
      const html = render('CODE')
      expect(html).toContain('ms-editor')
      expect(html).toContain('data-separator')
      expect(html).toContain('SANDBOX_ORIGIN')
      expect(html).toContain('motion/react')
      expect(html).not.toContain('<iframe')
    } finally { vi.unstubAllEnvs() }
    const code = 'const n: number = 1; export default () => <div>{n}</div>'
    const editor = editorState(code, vi.fn())
    expect(syntaxTree(editor).toString()).toContain('JSXElement')
    expect(prepareMotion('CODE', new FormData(), editor.doc.toString())).toMatchObject({
      input: { motionCode: code, mediaType: 'UI_MOTION', motionKind: 'CODE',
        spaceType: 'PERSONAL_DRAFT', licenseType: 'INTERNAL_ORIGINAL' },
    })
    expect(prepareMotion('CODE', new FormData(), '  ')).toEqual({ error: 'invalidCode' })
  })

  it('serializes recording timing and spring parameters, rejecting invalid curves or missing files', () => {
    expect(render('RECORDING')).toContain('type="file"')
    const file = new File(['data'], 'demo.webm', { type: 'video/webm' })
    const data = new FormData()
    const easing = 'cubic-bezier(0.15, -0.1, 0.7, 1.1)'
    data.set('durationMs', '430')
    data.set('easing', easing)
    data.set('stiffness', '200')
    data.set('damping', '0')
    data.set('mass', '0.8')
    expect(prepareMotion('RECORDING', data, '')).toEqual({ error: 'invalidFile' })
    const result = prepareMotion('RECORDING', data, 'unused', file)
    expect(result.input).toMatchObject({ motionKind: 'RECORDING', mediaType: 'UI_MOTION',
      motionParams: { durationMs: 430, easing, spring: { stiffness: 200, damping: 0, mass: 0.8 } } })
    expect(result.input).not.toHaveProperty('motionCode')
    expect(curvePoints('ease-out')).toHaveLength(4)
    data.set('easing', 'cubic-bezier(0,0,1.2,1)')
    expect(prepareMotion('RECORDING', data, '', file)).toEqual({ error: 'invalidCurve' })
  })

  it('initializes a motion upload, transfers the file and completes the verified session before reuse', async () => {
    const sessionId = randomUUID()
    const file = new File(['data'], 'demo.mp4', { type: 'video/mp4' })
    const now = new Date().toISOString()
    const meta = { spaceType: 'PERSONAL_DRAFT', licenseType: 'CONFIDENTIAL' } as const
    const asset: AssetDto = {
      ...meta, id: randomUUID(), code: 'A-1', ownerId: 'member', mediaType: 'UI_MOTION', origin: 'TEAM', motionKind: 'RECORDING',
      title: null, whySaved: null, licenseInfo: null, sourceUrl: null, sourceDomain: null, spaceId: null,
      motionIdea: null, motionCode: null, motionParams: null, status: 'ACTIVE', processState: 'PENDING',
      processError: null, currentVersion: 1, width: null, height: null, durationMs: null, sha256: null, phash: null,
      thumbHash: null, dominantColors: [], completeness: 0, isFeatured: false, citationCount: 0,
      useTags: [], styleTags: [], annotations: [], createdAt: now, updatedAt: now,
    }
    vi.stubGlobal('location', { origin: 'https://app.example.org' })
    const fetcher = vi.fn(async (url: string | URL, init: RequestInit) => {
      if (String(url).endsWith('/init')) return Response.json({ sessionId, method: 'PUT', headers: {},
        uploadUrl: '/api/v1/uploads/' + sessionId + '/binary', expiresAt: new Date().toISOString() })
      if (init.method === 'PUT') return new Response(null, { status: 204 })
      if (url === '/api/v1/uploads/' + sessionId + '/complete' || url === '/api/v1/assets') {
        return Response.json({ asset, duplicates: [] }, { status: 201 })
      }
      throw new Error('Unexpected request')
    })
    vi.stubGlobal('fetch', fetcher)
    const uploadSessionId = await uploadRecording(file, meta, new AbortController().signal)
    const data = new FormData()
    data.set('licenseType', meta.licenseType)
    data.set('easing', 'ease-out')
    const draft = prepareMotion('RECORDING', data, '', file)
    await captureApi.create({ ...draft.input, uploadSessionId })
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1].body))).toMatchObject({ mediaType: 'UI_MOTION' })
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ method: 'PUT', credentials: 'same-origin', body: file })
    expect(JSON.parse(String(fetcher.mock.calls[2]?.[1].body))).toEqual({ sessionId, ...meta })
    expect(fetcher.mock.calls[3]?.[0]).toBe('/api/v1/assets')
    expect(JSON.parse(String(fetcher.mock.calls[3]?.[1].body))).toMatchObject({
      ...meta, uploadSessionId: sessionId, motionKind: 'RECORDING', mediaType: 'UI_MOTION',
      motionParams: { easing: 'ease-out' },
    })
  })

  it('requires all three trimmed fields, saving only the idea and shared metadata', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'en' })
    expect(render('IDEA')).toContain('Idea note · Non-playable')
    const data = new FormData()
    data.set('trigger', ' Press ')
    data.set('change', 'Lift')
    data.set('endState', '  ')
    expect(prepareMotion('IDEA', data, '')).toEqual({ error: 'incomplete' })
    data.set('endState', 'Rest')
    data.set('durationMs', '200')
    data.set('title', 'Lift button')
    data.set('whySaved', 'Clear feedback')
    data.set('spaceType', 'TEAM_PUBLIC')
    expect(prepareMotion('IDEA', data, 'unused').input).toEqual({
      mediaType: 'UI_MOTION', motionKind: 'IDEA', motionIdea: { trigger: 'Press', change: 'Lift', endState: 'Rest' },
      title: 'Lift button', whySaved: 'Clear feedback', spaceType: 'TEAM_PUBLIC', licenseType: 'INTERNAL_ORIGINAL',
    })
  })

  it('surfaces exact sandbox error reasons and clears on rendered', () => {
    const fakeCopy = {
      errImport: 'Unsupported import', errLocalImport: 'Local component import',
      errNoComponent: 'No exported component',
      errCompile: 'Compile failed', errRuntime: 'Runtime error',
      errTooLarge: 'Too large', errCsp: 'Blocked by CSP', previewError: 'Fallback',
    } as Parameters<typeof formatPreviewIssue>[1]
    expect(formatPreviewIssue({ type: 'rendered', durationMs: 3 }, fakeCopy)).toBeNull()
    expect(formatPreviewIssue({ type: 'error', code: 'DISALLOWED_IMPORT', message: 'Unsupported import: three' }, fakeCopy))
      .toEqual({ code: 'Unsupported import', detail: 'Unsupported import: three' })
    expect(formatPreviewIssue({ type: 'error', code: 'DISALLOWED_IMPORT', message: 'Unsupported import: @/components/ui/receipt-printer' }, fakeCopy))
      .toEqual({ code: 'Local component import', detail: 'Unsupported import: @/components/ui/receipt-printer' })
    expect(formatPreviewIssue({ type: 'error', code: 'NO_COMPONENT', message: 'Export a React component' }, fakeCopy))
      .toEqual({ code: 'No exported component', detail: 'Export a React component' })
    expect(formatPreviewIssue({ type: 'csp-violation', blockedURI: 'https://cdn.invalid', violatedDirective: 'img-src' }, fakeCopy))
      .toEqual({ code: 'Blocked by CSP', detail: 'img-src' })
  })
})
