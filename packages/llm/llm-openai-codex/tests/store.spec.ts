/** The grant store over the harness credential seam. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CODEX_RECORD_KEY, deleteGrant, grantRecord, hasGrant, resolveAccessToken, storeGrant } from '../src/store.ts'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'

const GRANT = {
  accessToken: 'at-1',
  refreshToken: 'rt-1',
  expiresAt: Date.now() + 3600_000,
  issuedAt: Date.now(),
}

async function harness(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(MemoryCredentials)
  return ctx
}

describe('grant store', () => {
  it('stores, reads fresh, and deletes the grant', async () => {
    const ctx = await harness()
    expect(await hasGrant(ctx)).toBe(false)
    await storeGrant(ctx, GRANT)
    expect(await hasGrant(ctx)).toBe(true)
    const record = await ctx.credentials.readRecord(CODEX_RECORD_KEY)
    expect(record?.kind).toBe('grant')
    await deleteGrant(ctx)
    expect(await hasGrant(ctx)).toBe(false)
  })

  it('answers the access token without refresh while fresh', async () => {
    const ctx = await harness()
    await storeGrant(ctx, GRANT)
    const refresh = (): Promise<{ accessToken: string; refreshToken: string; expiresAt: number; issuedAt: number } | undefined> => {
      throw new Error('must not refresh a fresh grant')
    }
    expect(await resolveAccessToken(ctx, refresh)).toBe('at-1')
  })

  it('rotates an expired grant through the locked mutation', async () => {
    const ctx = await harness()
    const expired = { ...GRANT, expiresAt: Date.now() - 1000 }
    await storeGrant(ctx, expired)
    let refreshedWith: string | undefined
    const refresh = async (_refreshToken: string) => {
      refreshedWith = _refreshToken
      return { ...GRANT, accessToken: 'at-2', refreshToken: 'rt-2', expiresAt: Date.now() + 3600_000, issuedAt: Date.now() }
    }
    expect(await resolveAccessToken(ctx, refresh)).toBe('at-2')
    expect(refreshedWith).toBe('rt-1')
    // The rotated grant is durable.
    const record = await ctx.credentials.readRecord(CODEX_RECORD_KEY)
    expect(record?.kind === 'grant' ? (record.payload as { accessToken?: string }).accessToken : undefined).toBe('at-2')
  })

  it('answers undefined when the refresh refuses and keeps the old record', async () => {
    const ctx = await harness()
    const expired = { ...GRANT, expiresAt: Date.now() - 1000 }
    await storeGrant(ctx, expired)
    expect(await resolveAccessToken(ctx, () => Promise.resolve(undefined))).toBeUndefined()
    const record = await ctx.credentials.readRecord(CODEX_RECORD_KEY)
    expect(record?.kind).toBe('grant')
  })

  it('answers undefined while no grant is stored', async () => {
    const ctx = await harness()
    expect(await resolveAccessToken(ctx, () => Promise.resolve(undefined))).toBeUndefined()
    const bare = new Context()
    expect(await resolveAccessToken(bare, () => Promise.resolve(undefined))).toBeUndefined()
    expect(await hasGrant(bare)).toBe(false)
  })

  it('fails loud on a write without the credentials service', async () => {
    const bare = new Context()
    await expect(storeGrant(bare, GRANT)).rejects.toThrow(/nowhere to store the sign-in grant/)
    await expect(deleteGrant(bare)).rejects.toThrow(/nowhere to store the sign-in grant/)
  })

  it('answers undefined when only a foreign record kind exists', async () => {
    const ctx = await harness()
    await ctx.credentials.modifyRecord(CODEX_RECORD_KEY, () => Promise.resolve({ kind: 'key', payload: 'sk-something' } as never))
    expect(await resolveAccessToken(ctx, () => Promise.resolve(undefined))).toBeUndefined()
  })

  it('lets concurrent rotations settle on a fresh grant', async () => {
    const ctx = await harness()
    const expired = { ...GRANT, expiresAt: Date.now() - 1000 }
    await storeGrant(ctx, expired)
    let refreshes = 0
    const refresh = async (_refreshToken: string) => {
      refreshes += 1
      return { ...GRANT, accessToken: `at-${refreshes}`, refreshToken: `rt-${refreshes}`, expiresAt: Date.now() + 3600_000, issuedAt: Date.now() }
    }
    const [first, second] = await Promise.all([
      resolveAccessToken(ctx, refresh),
      resolveAccessToken(ctx, refresh),
    ])
    // The seam's lock allows at most one rotation; even the unlocked test
    // double yields usable tokens and a fresh durable record either way.
    expect(refreshes).toBeGreaterThanOrEqual(1)
    expect([first, second].every(token => token !== undefined && token.startsWith('at-'))).toBe(true)
    const record = await ctx.credentials.readRecord(CODEX_RECORD_KEY)
    const fresh = record?.kind === 'grant' ? (record.payload as { expiresAt?: number }).expiresAt : undefined
    expect(fresh ?? 0).toBeGreaterThan(Date.now())
  })

  it('wraps a grant as a storable record', () => {
    expect(grantRecord(GRANT)).toEqual({ kind: 'grant', payload: GRANT })
  })
})


