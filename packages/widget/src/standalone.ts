import { mountPinBrief } from './index'
const tag = document.currentScript as HTMLScriptElement | null
if (tag)
  mountPinBrief({
    project: tag.dataset.project || '',
    allowHosts: tag.dataset.allowHosts?.split(',') || [],
    hubUrl: tag.dataset.hub,
    excludeSelector: tag.dataset.excludeSelector,
  })
