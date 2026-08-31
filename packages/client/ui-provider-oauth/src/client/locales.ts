/** Locale bundles for the provider-card sign-in surface. */

/** Locale keys this surface renders. */
export type ProviderOAuthKey =
  | 'signIn'
  | 'signOut'
  | 'signingIn'
  | 'signedIn'
  | 'cancel'
  | 'send'
  | 'dismiss'
  | 'openPage'
  | 'attemptFailed'
  | 'chooseMethod'

/** English copy. */
export const en: Record<ProviderOAuthKey, string> = {
  signIn: 'Sign in',
  signOut: 'Sign out',
  signingIn: 'Signing in…',
  signedIn: 'Signed in',
  cancel: 'Cancel',
  send: 'Send',
  dismiss: 'Dismiss',
  openPage: 'Open page',
  attemptFailed: 'The sign-in did not complete:',
  chooseMethod: 'Method',
}

/** 中文文案. */
export const zh: Record<ProviderOAuthKey, string> = {
  signIn: '登录',
  signOut: '退出登录',
  signingIn: '正在登录…',
  signedIn: '已登录',
  cancel: '取消',
  send: '发送',
  dismiss: '忽略',
  openPage: '打开页面',
  attemptFailed: '登录未完成：',
  chooseMethod: '登录方式',
}
