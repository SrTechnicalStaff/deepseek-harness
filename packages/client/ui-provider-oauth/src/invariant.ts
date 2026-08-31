/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-provider-oauth`.
 * @module @deepseek-ai/dsh-client-ui-provider-oauth/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-provider-oauth'

/** Cordis companion plugin name. */
export const name = 'client-ui-provider-oauth-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: this is a browser-side settings surface whose node half
 * owns no event stream or mutable runtime data; the attempt lifecycle and the
 * pending-prompt discipline are Host contracts covered by the authorization
 * seam, its controller, and their invariant companions.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
