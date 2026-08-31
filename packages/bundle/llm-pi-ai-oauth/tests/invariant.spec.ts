import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as BundleInvariant from '../src/invariant.ts'

describe('llm-pi-ai-oauth bundle invariant companion', () => {
  it('reserves the package name against duplicate registration', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    await ctx.plugin(BundleInvariant)

    expect(() => {
      ctx.invariants.register('@deepseek-ai/dsh-llm-pi-ai-oauth', () => {})
    }).toThrow(/already registered/)
  })
})
