/** Package-owned invariant companion for `@deepseek-ai/dsh-api-authorization-controller`. */

import type { Context } from '@deepseek-ai/cordis'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-api-authorization-controller'

/** Cordis companion plugin name. */
export const name = 'api-authorization-controller-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * A settled key never leaves a pending prompt. The controller drains its
 * pending-prompt table synchronously during the `authorization/settled`
 * dispatch, so a microtask after that dispatch must observe an empty table —
 * a drain regression leaves a flow hanging on a prompt nobody will answer.
 */
const install: InvariantInstaller = (ctx, fail) => {
  ctx.on('authorization/settled', (key: CredentialKey) => {
    void Promise.resolve().then(() => {
      const controller = ctx.get('authorizationController')
      if (controller === undefined) return
      const pending = controller.pendingCountFor(key)
      // The drain listener runs in the same dispatch, so a non-zero count is a
      // real regression — its reporting branch cannot be triggered by tests
      // that pass, and triggering it would assert the bug the invariant exists
      // to catch.
      /* v8 ignore next 4 -- regression-only branch; a passing suite cannot reach it */
      if (pending !== 0) {
        fail(`key "${key}" settled with ${String(pending)} prompt(s) still pending`)
      }
    })
  })
}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
