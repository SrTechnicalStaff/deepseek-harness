/**
 * Provider-card sign-in store: one snapshot of the authorization namespace
 * joined with the live attempt state, kept current by the forwarded
 * `authorization/*` events and by refetches after each mutation. The Host stays
 * the single fact source; the store only composes wire results and events.
 *
 * Every mutation is computed from the committed snapshot and then committed as
 * a plain patch — the engine loads no immer MapSet plugin, so draft-valued
 * maps are never read or written in place.
 */

import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  AuthorizationFlowView,
  AuthorizationNoticeEvent,
  AuthorizationPromptEvent,
} from '@deepseek-ai/dsh-api-authorization-controller/types'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'

/** The authorization Remote methods this surface reads and drives. */
export type ProviderOAuthWire = Pick<
  ClientRemote['authorization'],
  'begin' | 'cancel' | 'list' | 'respond' | 'signOut' | 'status'
>

/** The credential record one provider card signs in for. */
export function providerCredentialKey(settingsNs: string, provider: string): string {
  return `${settingsNs}/${provider}`
}

/** Per-card sign-in state, keyed by the credential record `<scope>/<id>`. */
export interface ProviderOAuthState {
  /** Ready once any refresh settled; the seat renders nothing before it. */
  status: 'idle' | 'loading' | 'ready'
  /** Registered flows by credential key; absence means the route cannot sign in. */
  flows: ReadonlyMap<string, AuthorizationFlowView>
  /** Stored-record presence by credential key. */
  records: ReadonlyMap<string, boolean>
  /** In-flight attempt ids by credential key (only this tab's own attempts). */
  attempts: ReadonlyMap<string, string>
  /** The latest prompt awaiting an answer, by credential key. */
  prompts: ReadonlyMap<string, AuthorizationPromptEvent>
  /** Notices of this tab's own attempt, by credential key. */
  notices: ReadonlyMap<string, readonly AuthorizationNoticeEvent[]>
  /** Last failure text per key, cleared on the next successful mutation. */
  failures: ReadonlyMap<string, string>
  /** Epoch millis of the last `authorized` settlement, by credential key. */
  authorizedAt: ReadonlyMap<string, number>
}

const EMPTY_NOTICES: readonly AuthorizationNoticeEvent[] = []

/**
 * The provider-card sign-in store (one per settings surface). Event handlers
 * accept only events whose attempt id matches the attempt this tab started, so
 * a second tab running the same attempt never joins the conversation.
 */
export class ProviderOAuthStore {
  /** The snapshot the card renders from (uSES-safe store). */
  readonly store: SnapshotStore<ProviderOAuthState> = createSnapshotStore<ProviderOAuthState>({
    status: 'idle',
    flows: new Map(),
    records: new Map(),
    attempts: new Map(),
    prompts: new Map(),
    notices: new Map(),
    failures: new Map(),
    authorizedAt: new Map(),
  })

  /** Latest refresh wins; an older response never overwrites a newer one. */
  private generation = 0

  /**
   * @param wire - the authorization Remote face.
   */
  constructor(private readonly wire: ProviderOAuthWire) {}

  /**
   * Commit one patch derived from the committed snapshot. The compose function
   * reads `store.getSnapshot()` state only, so map values are never drafted.
   * @param compose - patch to commit.
   */
  private change(compose: (state: ProviderOAuthState) => Partial<ProviderOAuthState>): void {
    const patch = compose(this.store.getSnapshot())
    this.store.update((draft) => { Object.assign(draft, patch) })
  }

  /**
   * Refetch one card's flow and stored-record state.
   * @param key - the credential record to ask about.
   */
  async refresh(key: string): Promise<void> {
    const generation = ++this.generation
    this.store.update((state) => { state.status = 'loading' })
    const response = await this.wire.status(key)
    if (generation !== this.generation) return
    if (!response.ok) {
      this.change((state) => {
        const failures = new Map(state.failures)
        failures.set(key, response.error.message)
        return { status: 'ready', failures }
      })
      return
    }
    this.change((state) => {
      const flows = new Map(state.flows)
      if (response.value.flow === undefined) flows.delete(key)
      else flows.set(key, response.value.flow)
      const records = new Map(state.records)
      records.set(key, response.value.recordConfigured)
      const failures = new Map(state.failures)
      failures.delete(key)
      return { status: 'ready', flows, records, failures }
    })
  }

  /**
   * Start one attempt from a card.
   * @param key - the credential record to authorize.
   * @param method - the chosen method id, or the flow's most preferred one.
   */
  async begin(key: string, method: string | undefined): Promise<void> {
    const attemptId = randomUUID()
    this.change((state) => {
      const attempts = new Map(state.attempts)
      attempts.set(key, attemptId)
      const failures = new Map(state.failures)
      failures.delete(key)
      return { attempts, failures }
    })
    const response = await this.wire.begin(key, method, attemptId)
    if (response.ok) return
    this.change((state) => {
      const attempts = new Map(state.attempts)
      if (attempts.get(key) === attemptId) attempts.delete(key)
      const failures = new Map(state.failures)
      failures.set(key, response.error.message)
      return { attempts, failures }
    })
  }

  /**
   * Withdraw this tab's running attempt for one key. A fresh attempt id is
   * recorded so late events of the withdrawing attempt stop matching.
   * @param key - the credential record whose attempt should stop.
   */
  async cancel(key: string): Promise<void> {
    this.change((state) => {
      const attempts = new Map(state.attempts)
      attempts.set(key, randomUUID())
      return { attempts }
    })
    const response = await this.wire.cancel(key)
    if (!response.ok) {
      this.change((state) => {
        const failures = new Map(state.failures)
        failures.set(key, response.error.message)
        return { failures }
      })
    }
  }

  /**
   * Submit the card's answer to the prompt it is showing.
   * @param key - the credential record the attempt is authorizing.
   * @param promptId - the prompt id the card received.
   * @param answer - the typed text or chosen option id, or null to decline.
   */
  async answer(key: string, promptId: string, answer: string | null): Promise<void> {
    const response = await this.wire.respond(key, promptId, answer)
    if (!response.ok) {
      this.change((state) => {
        const failures = new Map(state.failures)
        failures.set(key, response.error.message)
        return { failures }
      })
    }
  }

  /**
   * Forget the stored credential record for one key ('sign out'). The issuer
   * is not told; the card refetches once the delete lands.
   * @param key - the credential record to delete.
   */
  async signOut(key: string): Promise<void> {
    const response = await this.wire.signOut(key)
    if (!response.ok) {
      this.change((state) => {
        const failures = new Map(state.failures)
        failures.set(key, response.error.message)
        return { failures }
      })
      return
    }
    await this.refresh(key)
  }

  /**
   * Fold one forwarded notice into a card, for this tab's own attempt only.
   * @param event - the forwarded notice.
   */
  notice(event: AuthorizationNoticeEvent): void {
    const snapshot = this.store.getSnapshot()
    if (snapshot.attempts.get(event.key) !== event.attemptId) return
    this.change((state) => {
      const notices = [...(state.notices.get(event.key) ?? EMPTY_NOTICES), event].slice(-5)
      const map = new Map(state.notices)
      map.set(event.key, notices)
      return { notices: map }
    })
  }

  /**
   * Fold one forwarded prompt into a card, for this tab's own attempt only.
   * @param event - the forwarded prompt.
   */
  prompt(event: AuthorizationPromptEvent): void {
    const snapshot = this.store.getSnapshot()
    if (snapshot.attempts.get(event.key) !== event.attemptId) return
    this.change((state) => {
      const prompts = new Map(state.prompts)
      prompts.set(event.key, event)
      return { prompts }
    })
  }

  /**
   * Fold an attempt settlement: drop the attempt, its prompts and notices,
   * and refetch the card so the stored-record state is fresh.
   * @param key - the credential record whose attempt finished.
   * @param settlement - how it ended.
   */
  settled(key: string, settlement: 'authorized' | 'cancelled' | 'failed'): void {
    this.change((state) => {
      const attempts = new Map(state.attempts)
      attempts.delete(key)
      const prompts = new Map(state.prompts)
      prompts.delete(key)
      const notices = new Map(state.notices)
      notices.delete(key)
      const patch: Partial<ProviderOAuthState> = { attempts, prompts, notices }
      if (settlement === 'authorized') {
        const authorizedAt = new Map(state.authorizedAt)
        authorizedAt.set(key, Date.now())
        patch.authorizedAt = authorizedAt
      }
      return patch
    })
    void this.refresh(key)
  }
}
