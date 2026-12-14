import { EventEmitter } from 'node:events'
import type { ClientRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudPost } from '../ai.js'

vi.mock('node:https', async importOriginal => ({
  ...await importOriginal<typeof import('node:https')>(), request: vi.fn(),
}))

const request = (protocol = 'https') => new Request(protocol + '://93.184.216.34/v1/chat/completions', {
  method: 'POST', body: 'grid',
})

afterEach(() => vi.clearAllMocks())

describe('pinned cloud AI dispatch', () => {
  it('rejects HTTP before dispatch, including public IP literals', async () => {
    const dispatch = vi.fn()
    await expect(cloudPost(request('http'), dispatch)).rejects.toThrow('SSRF_BLOCKED')
    expect(dispatch).not.toHaveBeenCalled()
    expect(httpsRequest).not.toHaveBeenCalled()
  })

  it('opens no socket if the final guard denies dispatch', async () => {
    await expect(cloudPost(request(), async () => { throw new Error('CONFIDENTIAL_BLOCKED') }))
      .rejects.toThrow('CONFIDENTIAL_BLOCKED')
    expect(httpsRequest).not.toHaveBeenCalled()
  })

  it('waits for the upload finish event under lock, then releases before the provider response', async () => {
    let locked = false
    const socket = Object.assign(new EventEmitter(), { end: vi.fn() })
    vi.mocked(httpsRequest).mockImplementationOnce(() => {
      expect(locked).toBe(true)
      return socket as unknown as ClientRequest
    })
    const result = cloudPost(request(), async send => {
      locked = true
      await send(new AbortController().signal)
      locked = false
    })
    await vi.waitFor(() => expect(socket.end).toHaveBeenCalledWith(Buffer.from('grid')))
    expect(locked).toBe(true)
    socket.emit('finish')
    await vi.waitFor(() => expect(locked).toBe(false))
    socket.emit('response', Object.assign(Readable.from([Buffer.from('{}')]), { statusCode: 200, headers: {} }))
    expect(await (await result).json()).toEqual({})
    expect(httpsRequest).toHaveBeenCalledExactlyOnceWith(new URL(request().url), expect.objectContaining({
      method: 'POST', agent: false, family: 4, lookup: expect.any(Function),
    }))
  })
})
