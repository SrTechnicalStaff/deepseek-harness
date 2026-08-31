/**
 * One provider card's sign-in control: the dormant/login state beside the
 * editor, and the in-flight attempt panel that renders the flow's notices,
 * puts its prompt to the human, and forwards the answer. Renders nothing on a
 * route no authorization flow registers.
 */

import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { AuthorizationNoticeEvent, AuthorizationPromptEvent } from '@deepseek-ai/dsh-api-authorization-controller/types'
import { providerCredentialKey } from './store.ts'
import type { ProviderOAuthStore } from './store.ts'
import type { en } from './locales.ts'
import styles from './oauth.module.css'

/** The keyed seat this component occupies. */
type ProviderCardSlot = 'settings.models.provider-card'

/** Component props assembled from the registration (owner + inject face). */
export type ProviderCardOAuthProps =
  & PropsRuntime<ProviderCardSlot>
  & Partial<InjectFace<ProviderCardOAuthInjected>>

/** Injected dependencies of {@link ProviderCardOAuth} (slot `inject`). */
export interface ProviderCardOAuthInjected {
  /** The store the card reads and drives. */
  controller: ProviderOAuthStore
  /** Engine: the store's snapshot bound as the `useOauth` hook by the renderer. */
  hooks: {
    oauth: ProviderOAuthStore['store']
  }
  /** Bound section copy. */
  t: (key: keyof typeof en) => string
}

/**
 * Render the sign-in control for one provider card.
 * @param props - slot-delivered props.
 * @returns the control, or null while no flow registers this route.
 */
export function ProviderCardOAuth(props: ProviderCardOAuthProps): ReactNode {
  const { provider, controller, useOauth, t } = props
  const state = useOauth?.(snapshot => snapshot)
  const key = providerCredentialKey(provider.settingsNs, provider.provider)

  useEffect(() => {
    if (controller !== undefined) void controller.refresh(key)
  }, [controller, key])

  if (state === undefined || controller === undefined || t === undefined) return null
  const flow = state.flows.get(key)
  if (flow === undefined) return null
  const attemptId = state.attempts.get(key)
  const inFlight = attemptId !== undefined || flow.inFlight
  const record = state.records.get(key) === true

  if (inFlight) {
    return (
      <AttemptPanel
        t={t}
        prompt={state.prompts.get(key)}
        notices={state.notices.get(key) ?? []}
        failure={state.failures.get(key)}
        onAnswer={(promptId, answer) => { void controller.answer(key, promptId, answer) }}
        onCancel={() => { void controller.cancel(key) }}
      />
    )
  }
  if (record) {
    return (
      <div className={styles['actions']}>
        <span className={styles['signedIn']}>{t('signedIn')}</span>
        <button
          type="button"
          className={styles['secondaryButton']}
          onClick={() => { void controller.signOut(key) }}
        >
          {t('signOut')}
        </button>
      </div>
    )
  }
  const firstMethod = flow.methods[0]?.id
  return (
    <div className={styles['actions']}>
      {flow.methods.length > 1
        ? (
          <MethodPicker
            methods={flow.methods.map(method => method.id)}
            onSignIn={(method) => { void controller.begin(key, method) }}
            t={t}
          />
        )
        : (
          <button
            type="button"
            className={styles['primaryButton']}
            onClick={() => { void controller.begin(key, firstMethod) }}
          >
            {t('signIn')}
          </button>
        )}
    </div>
  )
}

/** A method selector for flows offering more than one login path. */
function MethodPicker(props: {
  readonly methods: readonly string[]
  readonly onSignIn: (method: string) => void
  readonly t: ProviderCardOAuthInjected['t']
}): ReactNode {
  const { methods, onSignIn, t } = props
  // The seat only renders for flows offering at least two methods, so the
  // fallback id is unreachable.
  /* v8 ignore next -- unreachable; the picker renders only for methods.length > 1 */
  const [method, setMethod] = useState(methods[0] ?? '')
  return (
    <span className={styles['actions']}>
      <select
        className={styles['methodSelect']}
        aria-label={t('chooseMethod')}
        value={method}
        onChange={(event) => { setMethod(event.target.value) }}
      >
        {methods.map(candidate => (
          <option key={candidate} value={candidate}>{candidate}</option>
        ))}
      </select>
      <button
        type="button"
        className={styles['primaryButton']}
        onClick={() => { onSignIn(method) }}
      >
        {t('signIn')}
      </button>
    </span>
  )
}

/** One forwarded notice, rendered as text plus its open-this-page link and code. */
function NoticeRow(props: {
  readonly notice: AuthorizationNoticeEvent['notice']
  readonly t: ProviderCardOAuthInjected['t']
}): ReactNode {
  const { notice, t } = props
  return (
    <li className={styles['notice']}>
      <span className={styles['noticeText']}>{notice.message}</span>
      {notice.url === undefined
        ? null
        : (
          <a className={styles['noticeLink']} href={notice.url} target="_blank" rel="noreferrer">
            {t('openPage')}
          </a>
        )}
      {notice.code === undefined
        ? null
        : <code className={styles['noticeCode']}>{notice.code}</code>}
    </li>
  )
}

/** The in-flight panel: progress, notices, the current prompt, and cancel. */
function AttemptPanel(props: {
  readonly prompt: AuthorizationPromptEvent | undefined
  readonly notices: readonly AuthorizationNoticeEvent[]
  readonly failure: string | undefined
  readonly onAnswer: (promptId: string, answer: string | null) => void
  readonly onCancel: () => void
  readonly t: ProviderCardOAuthInjected['t']
}): ReactNode {
  const { prompt, notices, failure, onAnswer, onCancel, t } = props
  const [draft, setDraft] = useState('')
  if (prompt === undefined) {
    return (
      <PanelFrame notices={notices} failure={failure} onCancel={onCancel} t={t} />
    )
  }
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (prompt.prompt.kind === 'select') return
    onAnswer(prompt.promptId, draft)
    setDraft('')
  }
  const wire = prompt.prompt
  return (
    <PanelFrame notices={notices} failure={failure} onCancel={onCancel} t={t}>
      <form className={styles['prompt']} onSubmit={submit}>
        <span className={styles['promptMessage']}>{wire.message}</span>
        {wire.kind === 'select'
          ? (
            <span className={styles['selectOptions']}>
              {wire.options.map(option => (
                <button
                  key={option.id}
                  type="button"
                  className={styles['secondaryButton']}
                  onClick={() => { onAnswer(prompt.promptId, option.id) }}
                >
                  {option.label}
                </button>
              ))}
            </span>
          )
          : (
            <input
              className={styles['promptInput']}
              type={wire.kind === 'secret' ? 'password' : 'text'}
              placeholder={wire.placeholder}
              value={draft}
              onChange={(event) => { setDraft(event.target.value) }}
            />
          )}
        {wire.kind === 'select'
          ? null
          : (
            <span className={styles['actions']}>
              <button type="submit" className={styles['primaryButton']}>{t('send')}</button>
              <button
                type="button"
                className={styles['secondaryButton']}
                onClick={() => { onAnswer(prompt.promptId, null) }}
              >
                {t('dismiss')}
              </button>
            </span>
          )}
      </form>
    </PanelFrame>
  )
}

/** The shared panel chrome: progress line, notices, failure, and cancel. */
function PanelFrame(props: {
  readonly notices: readonly AuthorizationNoticeEvent[]
  readonly failure: string | undefined
  readonly onCancel: () => void
  readonly t: ProviderCardOAuthInjected['t']
  readonly children?: ReactNode
}): ReactNode {
  const { notices, failure, onCancel, t, children } = props
  return (
    <div className={styles['panel']}>
      <span className={styles['signingIn']}>{t('signingIn')}</span>
      {notices.map((entry, index) => (
        <NoticeRow key={index} notice={entry.notice} t={t} />
      ))}
      {children}
      {failure === undefined
        ? null
        : <p className={styles['error']}>{t('attemptFailed')} {failure}</p>}
      <button type="button" className={styles['secondaryButton']} onClick={onCancel}>
        {t('cancel')}
      </button>
    </div>
  )
}
