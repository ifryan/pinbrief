[English](README.md) | [简体中文](README.zh-CN.md)

# PinBrief

**Put a visual review widget on any preview site. Give your coding agent the entire review in one click.**

Deploy a redesign to staging and drop the link into your team chat. Teammates open the page, enter a display name once, then highlight text, circle an area, or drop a pin and leave a comment. Everyone in the review can see and reply to each other's feedback as it syncs. When you're ready to make changes, export **all pages in the project** as Agent-ready Markdown or JSON. Paste the Markdown into Codex, Claude Code, or Cursor so it can find the right route, element, viewport, and discussion without piecing together screenshots and chat messages.

PinBrief is in the planning stage. The packages, Docker image, and interfaces below describe the intended V1 release.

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

Install `@pinbrief/react` for React and Next.js. For a non-React Vite app, install `pinbrief` and call `mountPinBrief()` from its preview entry.

```sh
pnpm add @pinbrief/react
# Non-React apps: pnpm add pinbrief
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
docker run -d --name pinbrief-hub \
  -p 127.0.0.1:4317:4317 \
  -v pinbrief-data:/data \
  -v "$PWD/projects.json:/config/projects.json:ro" \
  ghcr.io/ifryan/pinbrief-hub:1.0.0
```

Serve the Hub over HTTPS at `review.example.com` with a reverse proxy to port `4317`. Keep the SQLite volume across updates. Use the same Hub URL in every preview, with a different `project` for each review space.

## Agent-ready export

In the comment panel, select **Export for Agent** and choose **Copy Markdown**, **Download Markdown**, or **Download JSON**. Choose all threads or unresolved threads only. A shared export includes synced comments from every route in that project, even routes you haven't opened on this device.

```markdown
# PinBrief review — storefront
- Scope: Shared · All routes · Unresolved only · 2026-12-01

## /checkout
### pb-014 · Pin · Open
- Author: Maya · Viewport: 390 × 844 CSS px · DPR 3
- Selector: `[data-testid="place-order"]`
- Position: x=0.92, y=0.48 relative to the selected element (0–1)
- Reproduce: <https://staging.example.com/checkout#an=pb-014>

> Maya: The sticky order summary covers the right side of “Place order” on mobile. Keep the entire button visible when the summary is expanded.
>
> Leo: Reproduced at 390 px with two items. The button is fully visible at 430 px.

## /pricing
### pb-021 · Text highlight · In progress
- Author: Leo · Viewport: 1440 × 900 CSS px · DPR 1
- Selector: `#team-plan p.billing-note`
- Text anchor: exact `Billed monthly` · prefix `Team plan. ` · suffix `. Cancel anytime.`
- Reproduce: <https://staging.example.com/pricing#an=pb-021>

> Leo: The annual plan shows monthly billing copy after switching the billing toggle. Update the note when the billing period changes.
>
> Maya: Confirmed. The price changes to the annual amount as expected.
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

PinBrief is licensed under the [MIT License](LICENSE). The planned annotation engine is [`@reviewjs/annotate`](https://github.com/reviewjs/annotate), also MIT-licensed. Thanks to the annotate.js contributors. See [third-party notices](THIRD_PARTY_NOTICES.md) for the upstream copyright and license.
