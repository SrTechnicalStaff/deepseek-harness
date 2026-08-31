/**
 * Wire-safe authorization-controller types, free of cordis/service imports so
 * browser type chains can consume them without loading this package's Remote
 * service. The browser-facing payloads and the forwarded attempt events live
 * here; the seam's own settled event stays with
 * `@deepseek-ai/dsh-authorization/types`.
 * @module @deepseek-ai/dsh-api-authorization-controller/types
 */

import type { CredentialKey } from '@deepseek-ai/dsh-credentials/types'
import type {
  AuthorizationMethod,
  AuthorizationNotice,
  AuthorizationPromptOption,
} from '@deepseek-ai/dsh-authorization/types'

/** One registered authorization flow as a configuration surface sees it. */
export interface AuthorizationFlowView {
  /** The credential record this flow writes, as the wire spellings it. */
  readonly key: CredentialKey
  /** User-facing name of what is being authorized. */
  readonly label: string
  /** The methods this flow offers, most preferred first. */
  readonly methods: readonly AuthorizationMethod[]
  /** Whether an attempt for this key is running right now. */
  readonly inFlight: boolean
}

/** One provider route's sign-in state join. */
export interface AuthorizationStatusView {
  /** The registered flow for the key, when any. */
  readonly flow?: AuthorizationFlowView
  /** Whether a credential record for the key is confirmed present. */
  readonly recordConfigured: boolean
}

/** The attempt-acknowledgement answer to one `begin` call. */
export interface AuthorizationBeginView {
  /** Always `true`: an attempt was started and settles asynchronously. */
  readonly started: true
}

/** One notice a running attempt forwarded to the browser. */
export interface AuthorizationNoticeEvent {
  /** The credential record the attempt is authorizing. */
  readonly key: CredentialKey
  /**
   * Opaque attempt id minted by the page that started the attempt; a surface
   * renders only the notices whose id matches its own in-flight attempt.
   */
  readonly attemptId?: string
  /** The notice the flow reported. */
  readonly notice: AuthorizationNotice
}

/**
 * The wire projection of one prompt. `AuthorizationPrompt.signal` never
 * crosses: the host owns it, and the browser answers (or declines) through
 * `respond`, while the flow withdraws the losing prompt of a race on its own.
 */
export type AuthorizationWirePrompt =
  | {
    readonly kind: 'text'
    readonly message: string
    readonly placeholder?: string
  }
  | {
    readonly kind: 'secret'
    readonly message: string
    readonly placeholder?: string
  }
  | {
    readonly kind: 'select'
    readonly message: string
    readonly options: readonly AuthorizationPromptOption[]
  }

/** One prompt awaiting the browser's answer. */
export interface AuthorizationPromptEvent {
  /** The credential record the attempt is authorizing. */
  readonly key: CredentialKey
  /** The starting page's attempt id, echoed for render filtering. */
  readonly attemptId?: string
  /** The id the answer must echo back through `respond`. */
  readonly promptId: string
  /** The question to put to the human. */
  readonly prompt: AuthorizationWirePrompt
}

/** The answer to one `respond` call. */
export interface AuthorizationRespondView {
  /**
   * Whether the answer reached a live prompt; `false` when the prompt was
   * already withdrawn or settled, which the caller may safely ignore.
   */
  readonly answered: boolean
}

/** Stable failure codes the namespace raises. */
export type AuthorizationRemoteErrorCode =
  | 'bad-request'
  | 'no-flow'
  | 'unknown-method'
  | 'already-in-flight'
  | 'cancelled'
  | 'internal'

/** Stable failure details returned by the `authorization` namespace. */
export interface AuthorizationErrorDetailsMap {
  /** A malformed key, method, prompt id, or attempt id. */
  'bad-request': { readonly issues?: readonly unknown[] }
  /** No plugin registers a flow for the key. */
  'no-flow': Record<string, never>
  /** The named method is not one the flow offers. */
  'unknown-method': Record<string, never>
  /** An attempt for the key is already running. */
  'already-in-flight': Record<string, never>
  /** The caller withdrew the attempt through `cancel`. */
  'cancelled': Record<string, never>
  /** A required service is absent, or a sign-out delete failed. */
  'internal': Record<string, never>
}

/** Authorization business failure carried by a rejected Remote call. */
export type AuthorizationError = {
  [Code in keyof AuthorizationErrorDetailsMap]: {
    readonly code: Code
    readonly message: string
    readonly details: AuthorizationErrorDetailsMap[Code]
  }
}[keyof AuthorizationErrorDetailsMap]

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * One running authorization attempt reported progress the initiating page
     * should render: what is happening, or a page and code the human must act
     * on. Broadcast to every Client; a page renders only the attempt it
     * started.
     * @mode emit
     * @param event - the key, the attempt id, and the notice.
     */
    'authorization/notice'(event: AuthorizationNoticeEvent): void
    /**
     * One running authorization attempt asked a question only the human can
     * answer. The initiating page renders the prompt and submits the answer
     * through the `authorization.respond` Remote method, or declines with a
     * null answer.
     * @mode emit
     * @param event - the key, the attempt id, the prompt id, and the wire prompt.
     */
    'authorization/prompt'(event: AuthorizationPromptEvent): void
  }
}
