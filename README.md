[English](README.md) | [简体中文](README.zh-CN.md)

# PinBrief

**Put a visual review widget on any preview site. Give your coding agent the entire review in one click.**

Deploy a redesign to staging and drop the link into your team chat. Teammates open the page, enter a display name once, then highlight text, circle an area, or drop a pin and leave a comment. Everyone in the review can see and reply to each other's feedback as it syncs. When you're ready to make changes, export **all pages in the project** as Agent-ready Markdown or JSON. Paste the Markdown into Codex, Claude Code, or Cursor so it can find the right route, element, viewport, and discussion without piecing together screenshots and chat messages.

## Run the demo

Use Node.js 24 LTS and pnpm 11. From the checkout:

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm demo
```

Open [the shared preview](http://localhost:4318/) and [the local-only review](http://localhost:4318/local). The demo serves the Hub on port 4317. Open another browser profile to review as a teammate. Stop both servers with Ctrl+C.

Run `pnpm e2e` for the Chromium acceptance suite and `pnpm release` for the Next.js production and preview build checks. Install Chromium with `pnpm exec playwright install chromium` or set `CHROMIUM_PATH` to an existing binary. The Next.js example uses webpack. To run its shared preview with the demo Hub, build with `PINBRIEF_RELEASE_TARGET=preview pnpm --filter demo-next build` and run `pnpm --filter demo-next exec next start -p 4319`.

## How it fits together

```text
Any preview website
        |
        v
PinBrief widget (<script> or React / Vite / Next.js integration)
        |
        +-- Shared mode --> pinbrief-hub (one Docker container: Node.js + SQLite)
        |                         |
        |                         v
        |                   One-click project-wide export (Markdown / JSON)
        |
        +-- Local mode  --> localStorage --> Export this browser's feedback
```

One Hub can serve multiple preview sites. Each `project` has an independent set of allowed origins and comments. Without a Hub, the widget can still collect and export comments across pages visited in the same browser on the same origin.

## Quick Start

### A. Add one script tag

Add this line to the **preview** HTML before `</body>`. It works with static HTML, Vue, React, and legacy sites that can serve a script tag.

```html
<script defer src="https://review.example.com/widget.js" data-hub="https://review.example.com" data-project="storefront" data-allow-hosts="staging.example.com"></script>
```

For local-only review, serve the standalone `widget.js` with your preview, use `src="/widget.js"`, and omit `data-hub`. For template-based deployments, emit the tag only on preview builds.

### B. Add it to a React, Vite, or Next.js project

Use the workspace package `@pinbrief/react` for React and Next.js. For a non-React Vite app, use `pinbrief` and call `mountPinBrief()` from its preview entry. The packages can also be packed locally from their directories after building.

```sh
pnpm --filter @pinbrief/react pack
pnpm --filter pinbrief pack
```

```tsx
// review.preview.tsx (for Next.js, make this a client component)
'use client';

import { PinBrief } from '@pinbrief/react';

export function Review() {
  return (
    <PinBrief
      hubUrl="https://review.example.com"
      project="storefront"
      allowHosts={['staging.example.com']}
    />
  );
}
```

Import `Review` from your app's `@site/review` alias. In Vite or Next.js, resolve that alias to `review.preview.tsx` only for an explicit preview build. Resolve it to `review.noop.tsx`, which exports `Review` returning `null` and has no PinBrief imports, for production and any unspecified build target. `allowHosts` checks the browser's hostname before the widget initializes. The build gate keeps **zero bytes of widget JavaScript and CSS** in production, while the hostname gate protects against a preview build being served on the wrong host. See the [build and hostname gates](docs/ARCHITECTURE.md#build-and-hostname-gates).

### C. Run one shared Hub for your team

Save the following as `projects.json`. Add an entry for each preview site that needs its own review space.

```json
{
  "projects": {
    "storefront": { "origins": ["https://staging.example.com"] },
    "help-center": { "origins": ["https://help-preview.example.com"] }
  }
}
```

```sh
docker build -f docker/Dockerfile -t pinbrief-hub:v1 .
docker run -d --name pinbrief-hub \
  -p 127.0.0.1:4317:4317 \
  -v pinbrief-data:/data \
  -v "$PWD/projects.json:/config/projects.json:ro" \
  pinbrief-hub:v1
```

Serve the Hub over HTTPS at `review.example.com` with a reverse proxy to port `4317`. Keep the SQLite volume across updates. Use the same Hub URL in every preview, with a different `project` for each review space.

Read the [operations guide](docs/OPERATIONS.md) for SQLite backup, restore, revocation and project removal.

## Agent-ready export

In the comment panel, select **Export for Agent** and choose **Copy Markdown**, **Download Markdown**, or **Download JSON**. Choose all threads or unresolved threads only. A shared export includes synced comments from every route in that project, even routes you haven't opened on this device.

```markdown
# PinBrief review — storefront

Scope: shared · Filter: open · 2026-12-01

## /checkout

### pb-014 · pin · open

- Author: Maya
- Viewport: 390 × 844 CSS px · DPR 3
- Selector: ` [data-testid="place-order"] `
- Geometry: ` {"kind":"pin","space":"anchor-box","x":0.92,"y":0.48} `
- Reproduce: <https://staging.example.com/checkout#an=pb-014>

> Maya: Keep the order summary clear of the checkout button.

> Leo: Reproduced at 390 CSS pixels.

## /pricing

### pb-021 · highlight · in_progress

- Author: Leo
- Viewport: 1440 × 900 CSS px · DPR 1
- Selector: ` #team-plan p.billing-note `
- exact: ` Billed monthly `
- prefix: ` Team plan.  `
- suffix: ` . Cancel anytime. `
- Reproduce: <https://staging.example.com/pricing#an=pb-021>

> Leo: Update this text when annual billing is selected.
```

## Why PinBrief?

| Review workflow | Where PinBrief helps |
| --- | --- |
| Browser-only annotations | Use local mode for personal notes or add a Hub so the team can see the same threads and export them together. |
| Cloud review suites with account setup or Google sign-in | Reviewers enter a display name and stay on the preview page. A self-hosted Hub can run on a private network with no external account provider. |
| Mixed stacks and older projects | A single script tag works across frameworks. Bundled apps can limit it to preview builds. |
| Teams that need to control their data | Store feedback in your own SQLite volume and choose what to export and share. |

## Roadmap

- **V1** — Login-free multiplayer annotations and replies, one shared SQLite Hub, project-wide Markdown and JSON export from the page, build and hostname gates for production, and a browser-local mode without a Hub.
- **V2** — Webhooks and issue tracker adapters, pull-based access via MCP and CLI, and resolved-status write-back from an agent or issue tracker.

See the [V1 architecture and milestones](docs/ARCHITECTURE.md).

## License & acknowledgments

PinBrief is licensed under the [MIT License](LICENSE). The bundled annotation engine is [`@reviewjs/annotate`](https://github.com/reviewjs/annotate), also MIT-licensed. Thanks to the annotate.js contributors. See [third-party notices](THIRD_PARTY_NOTICES.md) for the upstream copyright and license.
