/**
 * Authorization Controller events forwarded unchanged through the Remote Event
 * carrier. The seam's own `authorization/settled` stays with
 * `@deepseek-ai/dsh-authorization`; this list names the two the controller
 * emits mid-attempt.
 */
export const AUTHORIZATION_CONTROLLER_REMOTE_EVENTS = [
  'authorization/notice',
  'authorization/prompt',
] as const

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteEventSelection extends
    Record<typeof AUTHORIZATION_CONTROLLER_REMOTE_EVENTS[number], true> {}
}
