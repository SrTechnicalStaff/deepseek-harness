/** The pending-prompt table and prompt settlement contracts, in isolation. */

import { describe, expect, it } from 'vitest'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { AuthorizationDeclinedError } from '@deepseek-ai/dsh-authorization'
import { PendingPrompt } from '../src/interaction.ts'
import { PendingPromptRegistry } from '../src/index.ts'

const KEY = credentialKey('llm-pi-ai', 'openai-codex')

describe('PendingPrompt', () => {
  it('settles with the submitted answer', async () => {
    const prompt = new PendingPrompt()
    prompt.submit('verified')
    await expect(prompt.promise).resolves.toBe('verified')
  })

  it('settles as declined with an AuthorizationDeclinedError', async () => {
    const prompt = new PendingPrompt()
    prompt.withdraw('the browser closed')
    await expect(prompt.promise).rejects.toBeInstanceOf(AuthorizationDeclinedError)
    await expect(prompt.promise).rejects.toThrow(/the browser closed/)
  })
})

describe('PendingPromptRegistry', () => {
  it('tracks, claims, and counts prompts per key', async () => {
    const registry = new PendingPromptRegistry()
    expect(registry.has(KEY)).toBe(false)
    expect(registry.count(KEY)).toBe(0)
    const first = new PendingPrompt()
    const second = new PendingPrompt()
    registry.register(KEY, 'p1', first)
    registry.register(KEY, 'p2', second)
    expect(registry.has(KEY)).toBe(true)
    expect(registry.count(KEY)).toBe(2)
    expect(registry.take(KEY, 'p1')).toBe(first)
    // A second take of the same id finds nothing.
    expect(registry.take(KEY, 'p1')).toBeUndefined()
    expect(registry.take(KEY, 'unknown')).toBeUndefined()
    expect(registry.count(KEY)).toBe(1)
    registry.take(KEY, 'p2')
    expect(registry.has(KEY)).toBe(false)
  })

  it('drains every pending prompt for a key as declined', async () => {
    const registry = new PendingPromptRegistry()
    const first = new PendingPrompt()
    const second = new PendingPrompt()
    registry.register(KEY, 'p1', first)
    registry.register(KEY, 'p2', second)
    registry.drain(KEY, 'the attempt ended')
    await expect(first.promise).rejects.toThrow(/the attempt ended/)
    await expect(second.promise).rejects.toThrow(/the attempt ended/)
    expect(registry.has(KEY)).toBe(false)
    // Draining a key with nothing pending is a no-op.
    registry.drain(KEY, 'again')
  })
})
