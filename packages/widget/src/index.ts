import type { AnnotateAPI, AnnotateConfig } from '@reviewjs/annotate'
import { normalizeExport, renderJSON, renderMarkdown, type WireComment } from './export'
import { createSession } from './session'

export interface PinBriefConfig {
  project: string
  allowHosts: readonly string[]
  hubUrl?: string
  excludeSelector?: string
}
type Engine = AnnotateAPI & { localSnapshot(): WireComment[] }
const host = (value: string) => value.trim().toLowerCase().replace(/\.$/, '')
export function mountPinBrief(config: PinBriefConfig): () => void {
  const noop = () => {}
  if (
    typeof window === 'undefined' ||
    !config ||
    typeof config.project !== 'string' ||
    config.project.length > 64 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.project) ||
    !Array.isArray(config.allowHosts) ||
    !config.allowHosts.length ||
    !config.allowHosts.every(
      (h) =>
        typeof h === 'string' &&
        /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)*[a-z\d](?:[a-z\d-]*[a-z\d])?$|^\[[a-f0-9:]+\]$/.test(
          host(h),
        ),
    ) ||
    !config.allowHosts.some((h) => host(h) === host(location.hostname))
  )
    return noop
  const exclusions = [
    'input',
    'textarea',
    'select',
    '[contenteditable]:not([contenteditable="false"])',
    config.excludeSelector,
  ]
    .filter(Boolean)
    .join(',')
  document.querySelector(exclusions)
  const lifecycle = new AbortController()
  const signal = lifecycle.signal
  let hub: string | undefined
  if (config.hubUrl !== undefined) {
    const url = new URL(config.hubUrl)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.href !== url.origin + '/'
    )
      throw Error('hubUrl must be an HTTP(S) origin')
    hub = url.origin
  }
  const session = hub ? createSession(hub, config.project, signal) : null
  let engine: Engine | undefined
  let status: 'all' | 'open' = 'all'
  const urls = new Set<string>()
  function panelAction() {
    const section = document.createElement('section')
    section.setAttribute('aria-label', 'Export for Agent')
    section.style.cssText = 'display:grid;gap:8px;padding-top:8px;border-top:1px solid #ddd'
    const heading = document.createElement('strong')
    heading.textContent = 'Export for Agent'
    const filter = document.createElement('select')
    filter.setAttribute('aria-label', 'Export status')
    filter.add(new Option('All threads', 'all'))
    filter.add(new Option('Unresolved only', 'open'))
    filter.value = status
    filter.onchange = () => {
      status = filter.value as typeof status
    }
    section.append(heading, filter)
    const actions = document.createElement('div')
    actions.className = 'an-footrow'
    section.append(actions)
    function action(label: string, run: () => Promise<void>) {
      const button = document.createElement('button')
      button.className = 'an-fbtn'
      button.textContent = label
      button.onclick = () => {
        button.disabled = true
        run()
          .catch((err) => {
            if (!signal.aborted) engine?.toast(err.message, { kind: 'error' })
          })
          .finally(() => {
            button.disabled = false
          })
      }
      actions.append(button)
    }
    async function output(format: 'md' | 'json', copy = false) {
      if (!engine) return
      let contents: string
      if (session) {
        if (
          engine.syncState().pending &&
          !confirm('Writes are pending. Export synchronized feedback only? Cancel to retry sync.')
        ) {
          await engine.submit()
          return
        }
        contents = await session.snapshot(format, status)
      } else {
        const snapshot = normalizeExport(
          { project: config.project, scope: 'local', statusFilter: status },
          engine.localSnapshot(),
        )
        contents = format === 'md' ? renderMarkdown(snapshot) : renderJSON(snapshot)
      }
      signal.throwIfAborted()
      if (copy) {
        await navigator.clipboard.writeText(contents)
        engine.toast('Markdown copied')
        return
      }
      const url = URL.createObjectURL(
        new Blob([contents], { type: format === 'md' ? 'text/markdown' : 'application/json' }),
      )
      urls.add(url)
      const a = document.createElement('a')
      a.href = url
      a.download =
        'pinbrief-' + config.project + '-' + new Date().toISOString().slice(0, 10) + '.' + format
      a.click()
      setTimeout(() => {
        URL.revokeObjectURL(url)
        urls.delete(url)
      }, 1000)
    }
    action('Copy Markdown', () => output('md', true))
    action('Download Markdown', () => output('md'))
    action('Download JSON', () => output('json'))
    if (
      session &&
      engine &&
      (engine.syncState().pending || ['offline', 'error'].includes(engine.syncState().state))
    )
      action('Retry sync', async () => {
        if (!session.reset()) {
          engine!.refresh()
          await engine!.submit()
        }
      })
    return section
  }
  void import('@reviewjs/annotate').then(({ default: api }) => {
    if (signal.aborted) return
    const settings: AnnotateConfig & Record<string, unknown> = {
      project: config.project,
      api: hub,
      reviewId: config.project,
      credentials: 'omit',
      spa: true,
      pollInterval: 3000,
      exclusions,
      panelAction,
    }
    if (session)
      Object.assign(settings, {
        recoverSession: session.reset,
        auth: {
          getToken: session.getToken,
          getReviewer: session.getReviewer,
          onUnauthorized: () =>
            engine?.toast('Session unavailable. Retry sync to reconnect.', { kind: 'error' }),
        },
        identify: session.identify,
      })
    engine = api.init(settings) as Engine
  })
  return () => {
    lifecycle.abort()
    engine?.destroy()
    for (const url of urls) URL.revokeObjectURL(url)
  }
}
