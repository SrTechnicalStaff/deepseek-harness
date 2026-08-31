/** The vendored catalog and account-id extraction. */

import { describe, expect, it } from 'vitest'
import { CODEX_CATALOG, CODEX_CATALOG_BY_ID } from '../src/catalog.ts'
import { accountIdOf } from '../src/account.ts'

describe('catalog', () => {
  it('carries every codex model with its capacities and reasoning map', () => {
    expect(CODEX_CATALOG.map(model => model.id)).toEqual([
      'gpt-5.3-codex-spark',
      'gpt-5.4',
      'gpt-5.4-mini',
      'gpt-5.5',
      'gpt-5.6-luna',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
    ])
    const spark = CODEX_CATALOG_BY_ID.get('gpt-5.3-codex-spark')
    expect(spark?.contextWindow).toBe(128000)
    expect(spark?.maxTokens).toBe(128000)
    expect(spark?.input).toEqual(['text'])
    expect(CODEX_CATALOG_BY_ID.get('gpt-5.4')?.input).toEqual(['text', 'image'])
    expect(CODEX_CATALOG_BY_ID.get('gpt-5.6-sol')?.reasoningMap).toEqual({
      minimal: 'low', xhigh: 'xhigh', max: 'max',
    })
  })
})

describe('accountIdOf', () => {
  it('extracts the ChatGPT account id from the JWT claim', () => {
    const payload = Buffer.from(JSON.stringify({
      'https://api.openai.com/auth': { chatgpt_account_id: 'acct_123' },
    })).toString('base64url')
    expect(accountIdOf(`header.${payload}.sig`)).toBe('acct_123')
  })

  it('answers undefined for malformed or claim-less tokens', () => {
    expect(accountIdOf('not-a-jwt')).toBeUndefined()
    // Two segments: no payload to read.
    expect(accountIdOf('header.sig')).toBeUndefined()
    // A payload that is not JSON.
    const notJson = Buffer.from('not-json').toString('base64url')
    expect(accountIdOf(`h.${notJson}.s`)).toBeUndefined()
    // A claim path that carries a non-string account id.
    const badClaim = Buffer.from(JSON.stringify({
      'https://api.openai.com/auth': { chatgpt_account_id: 7 },
    })).toString('base64url')
    expect(accountIdOf(`h.${badClaim}.s`)).toBeUndefined()
    const noClaim = Buffer.from(JSON.stringify({ sub: 'x' })).toString('base64url')
    expect(accountIdOf(`h.${noClaim}.s`)).toBeUndefined()
    const emptyClaim = Buffer.from(JSON.stringify({
      'https://api.openai.com/auth': { chatgpt_account_id: '' },
    })).toString('base64url')
    expect(accountIdOf(`h.${emptyClaim}.s`)).toBeUndefined()
    const bad = Buffer.from('{').toString('base64url')
    expect(accountIdOf(`h.${bad}.s`)).toBeUndefined()
  })
})
