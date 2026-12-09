import type { AnnotateReviewer } from '@reviewjs/annotate'
interface Session {
  reviewer: AnnotateReviewer
  accessCredential: string
  renewalHandle: string
  expiresAt: string
}
export function createSession(hub: string, project: string, signal: AbortSignal) {
  const endpoint = hub + '/api/projects/' + project
  const key = 'pinbrief:session:' + hub + ':' + project
  const base = hub + '/v1/annotate/reviews/' + project
  let active: Session | null = null
  let inflight: Promise<string | null> | undefined
  let rejected = false
  async function exchange(displayName?: string) {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if (!saved && JSON.parse(localStorage.getItem('annotate:queue:' + base) || '[]').length) {
      rejected = true
      throw Error(
        'Queued drafts belong to a previous identity. Retry review to choose how to continue.',
      )
    }
    if (!saved && !displayName) return null
    const res = await fetch(endpoint + '/sessions', {
      method: 'POST',
      credentials: 'omit',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(saved ? { renewalHandle: saved.renewalHandle } : { displayName }),
    })
    if (!res.ok) {
      rejected = !!saved && res.status === 401
      throw Error(
        rejected
          ? 'Session expired. Retry review to choose a new identity.'
          : 'Cannot reach the review project. Retry when connected.',
      )
    }
    const data: Session = await res.json()
    signal.throwIfAborted()
    localStorage.setItem(
      key,
      JSON.stringify({ displayName: data.reviewer.name, renewalHandle: data.renewalHandle }),
    )
    active = data
    rejected = false
    return data.accessCredential
  }
  function getToken(force = false, name?: string): Promise<string | null> {
    if (!force && active && Date.parse(active.expiresAt) > Date.now() + 5000)
      return Promise.resolve(active.accessCredential)
    if (!inflight)
      inflight = exchange(name).finally(() => {
        inflight = undefined
      })
    return inflight
  }
  function reset() {
    if (
      !rejected ||
      !window.confirm(
        'Start a new reviewer identity and discard the previous identity’s cached feedback and queued drafts on this device?',
      )
    )
      return false
    for (const k of [key, 'annotate:queue:' + base, 'annotate:remote:' + base])
      localStorage.removeItem(k)
    active = null
    location.reload()
    return true
  }
  return {
    getToken,
    getReviewer: () => active?.reviewer ?? null,
    identify: (name: string) => getToken(false, name),
    reset,
    async snapshot(format: string, status: string) {
      const request = async (force: boolean) => {
        const token = await getToken(force)
        if (!token) throw Error('Enter a display name to export this project.')
        return fetch(endpoint + '/export?format=' + format + '&status=' + status, {
          signal,
          credentials: 'omit',
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + token },
        })
      }
      let res = await request(false)
      if (res.status === 401) res = await request(true)
      if (!res.ok) throw Error('Export unavailable. Retry when connected.')
      return res.text()
    },
  }
}
