import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
const bundle = new URL('../../packages/widget/dist/widget.js', import.meta.url)
/** @type {Record<string, string[]>} */
const pages = {
  '/': [
    'Field Notes',
    'Tools for a day outside.',
    'A pocket guide, a durable cover, and a place to write down what you find.',
    'View editions',
    '/pricing',
  ],
  '/pricing': [
    'Editions',
    'Choose your field kit.',
    'Each edition ships with three stitched notebooks. Pick a kit for your next trip.',
    'Continue to checkout',
    '/checkout',
  ],
  '/checkout': [
    'Checkout',
    'Your field kit.',
    'Trail edition · Three notebooks and a waxed canvas sleeve.',
    'Back to editions',
    '/pricing',
  ],
  '/local': [
    'Local review',
    'A notebook of your own.',
    'Feedback on this edition stays in this browser. Open the review panel to export it.',
    'Back to Field Notes',
    '/',
  ],
}
export function createSite(hub = 'http://localhost:4317', target = 'preview') {
  return createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (path === '/widget.js' && target === 'preview') {
      res.setHeader('Content-Type', 'text/javascript')
      res.end(readFileSync(bundle))
      return
    }
    if (!Object.hasOwn(pages, path)) {
      res.writeHead(404)
      res.end()
      return
    }
    const [section, title, body, cta, href] = pages[path]
    const tag =
      target === 'preview'
        ? '<script defer src="/widget.js" data-project="storefront" data-allow-hosts="localhost" ' +
          (path === '/local' ? '' : 'data-hub="' + hub + '"') +
          '></script>'
        : ''
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${section} · Field Notes</title><style>
    *{box-sizing:border-box}body{margin:0;background:#f6f3e9;color:#24392f;font:16px system-ui}header,main,footer{max-width:1120px;margin:auto;padding:24px 6vw}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #a7b1a4}header strong{font:700 26px Georgia}nav{display:flex;gap:16px}a{color:inherit;text-underline-offset:4px}main{padding-top:10vh}h1{max-width:13ch;font:normal clamp(54px,8vw,110px)/.97 Georgia;margin:20px 0 26px;letter-spacing:-.05em}p{max-width:40ch;line-height:1.6}.cta{display:inline-block;background:#24392f;color:white;padding:12px 18px;margin-top:10px;text-decoration:none}footer{margin-top:9vh;border-top:1px solid #a7b1a4;font-size:13px}
    </style><header><strong>Field Notes</strong><nav><a href="/">Home</a><a href="/pricing">Editions</a><a href="/checkout">Checkout</a><a href="/local">Local</a></nav></header><main id="edition"><small>${section}</small><h1>${title}</h1><p>${body}</p><a class="cta" href="${href}">${cta}</a></main><footer>Field Notes / Independent stationery</footer>${tag}</html>`)
  })
}
