/** The native OAuth device flow against mocked endpoints. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizationSession } from '@deepseek-ai/dsh-authorization'
import {
  DEVICE_TOKEN_URL,
  DEVICE_USER_CODE_URL,
  TOKEN_URL,
  deviceNotice,
  loginDeviceFlow,
  pollDeviceAuthorization,
  refreshGrant,
  startDeviceAuthorization,
} from '../src/oauth.ts'

function jsonResponse(payload: unknown, status = 200, statusText = ''): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  })
}

const fetchMock = vi.fn()

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** Stub the global fetch with a per-URL matcher. */
function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response): void {
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : 'href' in input ? input.href : input.url
    return Promise.resolve(handler(url, init))
  })
  vi.stubGlobal('fetch', fetchMock)
}

/** The request body text, when the caller sent a string or form body. */
function bodyOf(init: RequestInit | undefined): string {
  if (typeof init?.body === 'string') return init.body
  if (init?.body instanceof URLSearchParams) return init.body.toString()
  return ''
}

describe('startDeviceAuthorization', () => {
  it('starts a device authorization from the user-code endpoint', async () => {
    stubFetch((url, init) => {
      expect(url).toBe(DEVICE_USER_CODE_URL)
      expect(JSON.parse(bodyOf(init))).toEqual({ client_id: 'app_EMoamEEZ73f0CkXaXp7hrann' })
      return jsonResponse({ device_auth_id: 'da_1', user_code: 'ABCD-1234', interval: '2' })
    })
    const device = await startDeviceAuthorization()
    expect(device).toEqual({ deviceAuthId: 'da_1', userCode: 'ABCD-1234', intervalSeconds: 2 })
  })

  it('startDeviceAuthorization accepts a numeric interval and non-JSON failures', async () => {
    stubFetch((url) => {
      if (url === DEVICE_USER_CODE_URL) {
        return jsonResponse({ device_auth_id: 'da_2', user_code: 'CODE-2', interval: 5 })
      }
      return jsonResponse({}, 502, 'bad gateway')
    })
    const device = await startDeviceAuthorization()
    expect(device.intervalSeconds).toBe(5)
  })

  it('rejects a malformed or failed start', async () => {
    stubFetch(() => jsonResponse({ nope: true }))
    await expect(startDeviceAuthorization()).rejects.toThrow(/Invalid ChatGPT device code response/)
    stubFetch(() => jsonResponse({}, 500))
    await expect(startDeviceAuthorization()).rejects.toThrow(/failed with status 500/)
  })

  it('tolerates a failing body read on a failed start', async () => {
    const broken = new Response(
      new ReadableStream({ start(controller) { controller.error(new Error('boom')) } }),
      { status: 500 },
    )
    stubFetch(() => broken)
    await expect(startDeviceAuthorization()).rejects.toThrow(/failed with status 500/)
  })
})

describe('deviceNotice', () => {
  it('carries the verification url and user code', () => {
    expect(deviceNotice({ deviceAuthId: 'd', userCode: 'CODE-1', intervalSeconds: 2 })).toEqual({
      message: 'Enter this code on the verification page to finish signing in.',
      url: 'https://auth.openai.com/codex/device',
      code: 'CODE-1',
    })
  })
})

describe('pollDeviceAuthorization', () => {
  it('maps pending, slow_down, and complete states', async () => {
    stubFetch((url, init) => {
      expect(url).toBe(DEVICE_TOKEN_URL)
      const body = JSON.parse(bodyOf(init)) as { device_auth_id: string }
      if (body.device_auth_id === 'pending') return jsonResponse({ error: 'deviceauth_authorization_pending' }, 400)
      if (body.device_auth_id === 'slow') return jsonResponse({ error: 'slow_down' }, 400)
      if (body.device_auth_id === 'denied') return jsonResponse({}, 403)
      return jsonResponse({ authorization_code: 'code', code_verifier: 'verifier' })
    })
    const pending = await pollDeviceAuthorization({ deviceAuthId: 'pending', userCode: 'x', intervalSeconds: 1 })
    expect(pending).toEqual({ status: 'pending' })
    const slow = await pollDeviceAuthorization({ deviceAuthId: 'slow', userCode: 'x', intervalSeconds: 1 })
    expect(slow).toEqual({ status: 'pending', intervalSeconds: 5 })
    const denied = await pollDeviceAuthorization({ deviceAuthId: 'denied', userCode: 'x', intervalSeconds: 1 })
    expect(denied).toEqual({ status: 'pending' })
    const done = await pollDeviceAuthorization({ deviceAuthId: 'done', userCode: 'x', intervalSeconds: 1 })
    expect(done).toEqual({
      status: 'complete',
      value: { authorizationCode: 'code', codeVerifier: 'verifier' },
    })
    stubFetch(() => jsonResponse({ error: 'weird' }, 418))
    const failed = await pollDeviceAuthorization({ deviceAuthId: 'err', userCode: 'x', intervalSeconds: 1 })
    expect(failed).toMatchObject({ status: 'failed' })
  })

  it('reports a poll failure without a body', async () => {
    stubFetch(() => new Response('', { status: 400 }))
    const outcome = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(outcome).toMatchObject({ status: 'failed' })
  })

  it('reads a scalar error string as the code and refuses a code-less object', async () => {
    stubFetch(() => jsonResponse({ error: 'deviceauth_authorization_pending' }, 400))
    const pending = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(pending).toEqual({ status: 'pending' })
    stubFetch(() => jsonResponse({ error: { no_code: true } }, 400))
    const refused = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(refused).toMatchObject({ status: 'failed' })
    stubFetch(() => new Response('not json', { status: 400 }))
    const opaque = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(opaque).toMatchObject({ status: 'failed' })
  })

  it('refuses a complete poll with malformed fields and a failing body read', async () => {
    stubFetch(() => jsonResponse({ authorization_code: 'code' }))
    const incomplete = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(incomplete).toMatchObject({ status: 'failed' })
    const broken = new Response(
      new ReadableStream({ start(controller) { controller.error(new Error('boom')) } }),
      { status: 418 },
    )
    stubFetch(() => broken)
    const opaque = await pollDeviceAuthorization({ deviceAuthId: 'x', userCode: 'x', intervalSeconds: 1 })
    expect(opaque).toMatchObject({ status: 'failed' })
  })
})

describe('loginDeviceFlow', () => {
  it('runs the whole flow and stores nothing itself — the grant comes back', async () => {
    let polled = 0
    stubFetch((url) => {
      if (url === DEVICE_USER_CODE_URL) {
        return jsonResponse({ device_auth_id: 'da', user_code: 'CODE-9', interval: '1' })
      }
      if (url === DEVICE_TOKEN_URL) {
        polled += 1
        if (polled === 1) return jsonResponse({ error: 'deviceauth_authorization_pending' }, 400)
        return jsonResponse({ authorization_code: 'auth-code', code_verifier: 'verifier' })
      }
      if (url === TOKEN_URL) {
        return jsonResponse({
          access_token: 'at', refresh_token: 'rt', expires_in: 3600,
        })
      }
      throw new Error(`unexpected url ${url}`)
    })
    const notices: string[] = []
    const session = {
      signal: new AbortController().signal,
      notify: (notice: { message: string }) => { notices.push(notice.message) },
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    const grant = await loginDeviceFlow(session)
    expect(polled).toBe(2)
    expect(notices).toEqual(['Enter this code on the verification page to finish signing in.'])
    expect(grant.accessToken).toBe('at')
    expect(grant.refreshToken).toBe('rt')
    expect(grant.expiresAt).toBeGreaterThan(Date.now())
  })

  it('fails loud when the exchange refuses', async () => {
    stubFetch((url) => {
      if (url === DEVICE_USER_CODE_URL) return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 1 })
      if (url === DEVICE_TOKEN_URL) return jsonResponse({ authorization_code: 'code', code_verifier: 'v' })
      return jsonResponse({ error: 'invalid_grant' }, 400)
    })
    const session = {
      signal: new AbortController().signal,
      notify: () => {},
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    await expect(loginDeviceFlow(session)).rejects.toThrow(/token exchange failed/)
  })

  it('fails when the token response lacks fields', async () => {
    stubFetch((url) => {
      if (url === DEVICE_USER_CODE_URL) return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 1 })
      if (url === DEVICE_TOKEN_URL) return jsonResponse({ authorization_code: 'code', code_verifier: 'v' })
      return jsonResponse({ access_token: 'at' })
    })
    const session = {
      signal: new AbortController().signal,
      notify: () => {},
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    await expect(loginDeviceFlow(session)).rejects.toThrow(/missing fields/)
  })

  it('fails the flow when a poll reports a hard failure', async () => {
    stubFetch((url) => {
      if (url === DEVICE_USER_CODE_URL) return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 1 })
      return jsonResponse({ error: 'denied' }, 418)
    })
    const session = {
      signal: new AbortController().signal,
      notify: () => {},
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    await expect(loginDeviceFlow(session)).rejects.toThrow(/device authorization failed with status 418/)
  })

  it('times out a device flow the human never approves', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
    try {
      let polled = 0
      stubFetch((url) => {
        if (url === DEVICE_TOKEN_URL) {
          polled += 1
          if (polled === 1) return jsonResponse({ error: 'slow_down' }, 400)
          return jsonResponse({ error: 'deviceauth_authorization_pending' }, 400)
        }
        return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: '1' })
      })
      const session = {
        signal: undefined,
        notify: () => {},
        prompt: vi.fn(),
      } as unknown as AuthorizationSession
      const pending = loginDeviceFlow(session)
      // Pre-attach so the rejection during the timer advance is never
      // unhandled; the assertion below still verifies the message.
      void pending.catch(() => {})
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000 + 5000)
      await expect(pending).rejects.toThrow(/timed out after repeated slow_down/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('times out a flow with no slow_down steps', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
    try {
      stubFetch((url) => {
        if (url === DEVICE_TOKEN_URL) return jsonResponse({}, 403)
        return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 1 })
      })
      const session = {
        signal: undefined,
        notify: () => {},
        prompt: vi.fn(),
      } as unknown as AuthorizationSession
      const pending = loginDeviceFlow(session)
      void pending.catch(() => {})
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000 + 5000)
      await expect(pending).rejects.toThrow(/device flow timed out/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels the flow when the session signal aborts', async () => {
    let polled = 0
    stubFetch((url) => {
      if (url === DEVICE_TOKEN_URL) {
        polled += 1
        return jsonResponse({ error: 'deviceauth_authorization_pending' }, 400)
      }
      return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 0 })
    })
    const controller = new AbortController()
    const session = {
      signal: controller.signal,
      notify: () => {},
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    const pending = loginDeviceFlow(session)
    void pending.catch(() => {})
    // Wait for the first poll to resolve, then abort while the flow sleeps.
    while (polled < 2) await new Promise(resolve => setTimeout(resolve, 5))
    controller.abort()
    await expect(pending).rejects.toThrow(/login cancelled/)
  })

  it('rejects immediately when the session signal is already aborted', async () => {
    stubFetch((url) => {
      if (url === DEVICE_TOKEN_URL) return jsonResponse({ error: 'deviceauth_authorization_pending' }, 400)
      return jsonResponse({ device_auth_id: 'da', user_code: 'c', interval: 1 })
    })
    const controller = new AbortController()
    controller.abort()
    const session = {
      signal: controller.signal,
      notify: () => {},
      prompt: vi.fn(),
    } as unknown as AuthorizationSession
    const pending = loginDeviceFlow(session)
    void pending.catch(() => {})
    await expect(pending).rejects.toThrow(/login cancelled/)
  })
})

describe('refreshGrant', () => {
  it('returns the next grant from the token endpoint', async () => {
    stubFetch((url, init) => {
      expect(url).toBe(TOKEN_URL)
      const body = new URLSearchParams(bodyOf(init))
      expect(body.get('grant_type')).toBe('refresh_token')
      expect(body.get('refresh_token')).toBe('old-rt')
      return jsonResponse({ access_token: 'new-at', refresh_token: 'new-rt', expires_in: 7200 })
    })
    const grant = await refreshGrant('old-rt')
    expect(grant?.accessToken).toBe('new-at')
    expect(grant?.refreshToken).toBe('new-rt')
  })

  it('answers undefined when the provider refuses the refresh', async () => {
    stubFetch(() => jsonResponse({ error: 'invalid_grant' }, 400))
    expect(await refreshGrant('old-rt')).toBeUndefined()
  })
})



