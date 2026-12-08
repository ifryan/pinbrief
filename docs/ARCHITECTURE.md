# PinBrief V1 architecture

V1 lets visitors to a preview site annotate pages and discuss changes with teammates without creating accounts. A reviewer can hand the entire project's feedback to a coding agent as Markdown or JSON. A site can also run the widget without a server for individual review. This document specifies the planned implementation and acceptance criteria.

## Workspace and packages

```text
packages/
  widget/                # pinbrief, standalone widget.js, export schema and renderer
  react/                 # @pinbrief/react, React lifecycle adapter
apps/
  hub/                   # Node.js HTTP service, SQLite migrations and project config
examples/
  static-html/           # Two preview pages with shared and local script-tag setups
  nextjs/                # Preview and production entries with the build-time alias
docker/                  # Image definition and sample project configuration
```

Use a pnpm workspace. The standalone bundle and ESM package share the same entry logic. Keep the schema, normalization, and rendering code in a DOM-free `pinbrief/export` entry so the widget and Hub produce the same export format. Keep React a peer dependency of the adapter. The Hub serves the standalone widget at `/widget.js` and stores its state under `/data` in the container.

## Browser widget

### Initialization and page lifecycle

1. Parse one configuration from script attributes or the ESM/React entry. Require `project` and an explicit `allowHosts` list. A missing or invalid list disables initialization. Validate and match the hostname before loading the annotation engine or contacting the Hub. `data-project`, `data-hub` and `data-allow-hosts` map to `project`, `hubUrl`, and `allowHosts`. The script attribute accepts comma-separated hostnames.
2. Mount the engine in browse mode so ordinary page interactions keep working. The standalone bundle mounts automatically on its script tag. `mountPinBrief(config)` returns an unmount function for framework integrations. `<PinBrief>` mounts from a React effect and tears down observers, listeners, requests, and the engine on cleanup. Mount once per page shell, including in Next.js App Router layouts.
3. Wrap [`@reviewjs/annotate` v1.6.0](https://github.com/reviewjs/annotate/tree/v1.6.0). Initialize with `spa: true` to follow History API changes and `popstate`. Use pathnames as V1 route keys and keep the route separate from the on-page `#an=<id>` fragment. After navigation, focus the thread once both the route and its annotations are ready. If the anchor no longer matches the DOM, still open the discussion and show the recorded location. Hash-based application routers need a route and deep-link adapter before they can use this behavior.
4. In shared mode set the engine's `api` to the Hub origin and `reviewId` to the configured project slug. Send cross-origin requests with `credentials: 'omit'`. Configure a 3-second poll interval for visible pages. Reuse upstream conditional polling, write queue, and retry behavior. Suspend polling in hidden tabs and refresh on return. Display pending and offline states so reviewers can tell what the Hub has received.

### Nicknames and session lifecycle

The first review action asks for a display name. In shared mode, `POST /api/projects/:project/sessions` accepts exactly one of `{ "displayName": "Maya" }` and `{ "renewalHandle": "<browser handle>" }`. It returns `reviewer` (`id`, `name`, `role`), `accessCredential`, `expiresAt`, and `renewalHandle`. The access credential is valid for 15 minutes and accompanies authorized requests in `Authorization: Bearer …`. The revocable renewal handle is valid for 30 days. The widget keeps the access credential in memory and keeps the nickname and renewal handle in `localStorage`, keyed by Hub origin and project within the preview origin. Existing browsers exchange their renewal handle on reload and when the access credential expires. The server stores only credential digests. A reviewer who clears their browser storage starts a new identity on the next visit.

The engine's `auth.getToken` reads or renews the in-memory access credential when the engine starts a session or retries after `401`. `getReviewer` supplies the server identity with the `reviewer` role, and `onUnauthorized` exposes a retry or renewal action while preserving unsent edits. The export action uses the same session manager. Await identity setup before enabling shared authoring. Retrying a renewal keeps the same reviewer identity. If re-enrollment would create a new identity, hold the old queue until the reviewer explicitly chooses what to do with those drafts. In local mode the widget stores only the name needed for local authoring and skips session requests entirely.

### Engine integration and export panel

Pin the upstream version. Prefer supported entry points, including lifecycle methods and the `annotate:sync` event. The published API provides a download action for local site-wide export but no structured accessor for that snapshot or panel extension slot. It also does not preserve a viewport and selector for every comment type. Add a small, versioned engine patch or upstream contribution for a panel action slot, a read-only local project snapshot, and capture of creation-time viewport and anchoring metadata. Preserve the extra metadata through serialization, merges, and server reads. Keep upstream notices with distributed copies.

Place **Export for Agent** in the comment panel. Offer **Copy Markdown**, **Download Markdown**, and **Download JSON**, with an all/unresolved filter. In shared mode fetch the Hub's project-wide snapshot, including routes the reviewer has never opened. If this browser has pending writes, offer a retry and disclose that only synchronized feedback is in the shared export. A Hub outage keeps queued edits in the shared cache. It does not silently switch the project to local mode. With no Hub configured, export this browser's local project snapshot through the same renderer, identify its local scope, and surface any storage persistence failure.

### Build and hostname gates

- **Build gate.** Route the app-owned `@site/review` alias to a preview integration only when `PINBRIEF_RELEASE_TARGET=preview` is set at build time. Use Vite `resolve.alias`, Next.js `turbopack.resolveAlias` for a Turbopack build, or the Next.js `webpack` config callback for a webpack build. For every other target, make the alias point to a module exposing the same interface that returns `null` in React or a no-op cleanup in a vanilla app. The production import graph must never reference the real adapter, engine, styles, or widget assets. Keep all PinBrief imports inside the preview entry. Static HTML builds omit the script tag from production output. [Vite aliases](https://vite.dev/config/shared-options.html#resolve-alias) · [Next.js Turbopack configuration](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack) · [Next.js webpack configuration](https://nextjs.org/docs/app/api-reference/config/next-config-js/webpack)
- **Runtime gate.** Compare `location.hostname` against exact, normalized `allowHosts` values before initializing. An external script tag already downloads a bootstrap, so the static template condition is what guarantees zero production transfer for that integration. The Hub also checks the full request origin, including scheme and port, independently of the browser gate.
- **Release check.** Build the example in explicit preview mode and with the default production target. Inspect client/server module reports, build manifests, reachable chunks, generated HTML, CSS, maps and copied public assets. Production must contain zero PinBrief widget payload and make zero widget or Hub requests. The separately built preview must have a working review flow on the allowlisted host and make no Hub requests on a disallowed host. Verify the actual production build engine used by the host application.

## Shared Hub

### Deployment, project boundaries and storage

Run one non-root Node.js service with SQLite in a Docker container. Mount the persistent database directory at `/data` and the operator-managed project list at `/config/projects.json`. The service binds to port `4317`. A TLS reverse proxy exposes the dedicated Hub origin `https://review.example.com`. Keep the Hub on a different origin from the preview pages so browser API requests carry `Origin`. The service applies migrations before serving traffic, provides a health check, and uses the SQLite backup API for backups while writes are active.

Each project configuration binds a unique slug to one or more exact preview origins. Treat the slug as a public identifier. Resolve it to an internal project ID at request entry and scope every query, credential, cache key, and mutation to that ID. The same pathname and annotation ID may exist in different projects. Multiple origins in one project deliberately share a route namespace, so use different slugs for independent sites. Derive each stored reproduction origin from the request's validated origin and accept only matching canonical URLs.

| Table | Key and purpose |
| --- | --- |
| `projects`, `project_origins` | Stable project IDs and exact origins from the mounted config. |
| `reviewers`, `sessions` | Project-scoped reviewer IDs and names; hashed, expiring access and renewal credentials bound to a preview origin. |
| `comments` | `(project_id, id)`, route, sanitized page URL, author, status, anchor/geometry, captured viewport and timestamps. Deleted records retain a tombstone according to retention policy. |
| `replies`, `activity` | Project and comment foreign keys, ordered discussion and compatible history events. Reply IDs deduplicate retries within a thread. |
| `idempotency_keys`, `page_revisions` | Replay outcomes scoped to reviewer and project; one revision per project and route for ETags. |

Enable foreign keys and WAL mode. Apply writes, activity records, idempotency outcomes, and page revision updates in a short transaction. Use the cached idempotency result before evaluating a retried operation. Index comments by project and route, index the unresolved export filter by project and status, and index replies by project and thread. Use the route revision to return unchanged reads without materializing discussions. At a three-second interval, 100 active tabs produce about 33 page polls per second before backoff. Check this workload with realistic thread sizes before increasing the supported project size. Generate exports from a consistent SQLite read snapshot, with ordered batched reads for comments and replies to avoid per-thread queries.

### Client protocol and permissions

Pin the [upstream wire protocol](https://github.com/reviewjs/annotate/blob/v1.6.0/docs/backlog/wire-protocol.md). With programmatic auth, the widget uses PinBrief's session endpoint instead of an upstream invite exchange. The Hub serves the engine's `/v1/annotate/reviews/:project` resource shape.

| Endpoint | V1 behavior |
| --- | --- |
| `POST /api/projects/:project/sessions` | Enroll with a nickname or renew a browser session. Verify origin before either operation. |
| `GET /v1/annotate/reviews/:project/comments?page=:path` | Return that route's shared comments and replies, using `ETag` and `If-None-Match`. |
| `PUT` / `DELETE /v1/annotate/reviews/:project/comments/:id` | Write or tombstone a comment. Preserve wire-compatible idempotency and stale-edit responses. |
| `POST /v1/annotate/reviews/:project/comments/:id/replies` | Append a reply and return the updated thread, including on retry. |
| `DELETE /v1/annotate/reviews/:project/comments/:id/replies/:replyId` | Remove a reply owned by the caller and return `204`. |
| `GET /v1/annotate/reviews/:project/comments/:id/activity` | Return ordered activity for a thread the caller can read. |
| `GET /api/projects/:project/export?format=md\|json&status=open\|all` | Return a complete cross-route export. Default to `format=md` and `status=all`. Reject unsupported filter values with `400`. |

V1 keeps the upstream route shapes and responses while changing the permissions for shared comments. Upstream reviewers see their own submissions. PinBrief reviewers in the same project can read shared threads, reply, and export the project. Only the creator can edit, resolve, reopen, or delete the comment, and only the reply author can remove their reply. Private annotations stay in the browser. Keep the anonymous engine role as `reviewer`. Align the controls with the Hub permissions in the engine adapter so teammates cannot take actions the server would reject. Enforce the permissions on the server and derive author IDs, names and timestamps from the session and server clock. Reject cross-project access, return the current permitted record for `409` stale updates, and keep `410` tombstone responses so queued writes cannot resurrect deleted threads.

### Security and privacy

- Require a configured `Origin` on API requests, including preflight and session enrollment. Reflect only that origin in CORS and add `Vary: Origin`. Allow the protocol's `Authorization`, `Content-Type`, `Idempotency-Key`, and `If-None-Match` headers. Expose `ETag`, `Retry-After`, and `Content-Disposition`. Skip cookie credentials. Apply project and source rate limits to enrollment, writes, and export, returning `429` with `Retry-After` when appropriate.
- Origin checks constrain browsers. Non-browser clients can set their own `Origin` header, and a project slug grants no confidentiality. Put access-controlled preview sites and their Hub behind the same private network or access proxy when feedback is private. The project-wide export shares the same read permissions as shared comments. Reviewers of an openly reachable project should be able to read that project's shared feedback.
- Do not collect site login credentials, request headers, cookies, form values, DOM snapshots, or screenshots. Store only the selected text and anchor context needed to reproduce the issue, reviewer names, comments and geometry. Strip URL query strings and fragments before persistence. Exclude editable fields and offer a host-configurable selector exclusion for sensitive areas. Shared drafts and a revocable project-scoped renewal handle are accessible to scripts on the preview origin. Access credentials remain in memory, and neither credential belongs in exports or logs. Use HTTPS, enforce expirations, and support project-level revocation.
- Validate input at API entry, including request size, comment/reply length, URL origin, valid route, and metadata bounds. Render reviewer text as plain text in the widget. In Markdown, quote and escape reviewer text and anchor fields so a comment cannot create headings, executable markup, or remote images. Use `Cache-Control: no-store` for export responses. Document SQLite backups, retention, and removal of a project and its feedback in V1 operations instructions.

## Export contract

Export files are a PinBrief contract versioned independently of upstream's wire record. JSON uses UTF-8 `application/json`. Markdown uses UTF-8 `text/markdown`, with downloadable files named `pinbrief-<project>-YYYY-MM-DD.json` or `.md`. The Hub provides a `Content-Disposition` filename. Copy uses the same Markdown bytes as the download. `status=open` includes `open` and `in_progress`, and `status=all` also includes `resolved` and `wont_fix`. Both shared filters exclude deleted or private records. A local export contains only the browser's own records explicitly selected for export. An empty result has an empty `pages` array in JSON and a short empty-state line in Markdown.

### JSON Schema outline

Use JSON Schema 2020-12. The object shape below defines the V1 fields and constraints. The implementation will ship the machine-readable schema with the shared export code.

| Object | Required V1 fields |
| --- | --- |
| `Export` | `schemaVersion` (constant `1`), `project` (slug), `exportedAt` (UTC date-time), `scope` (`shared` or `local`), `statusFilter` (`open` or `all`), `pages` (array of `Page`). |
| `Page` | `path` (normalized absolute pathname), `threads` (array of `Thread`). |
| `Thread` | `id`, `type` (`pin`, `highlight`, `shape`, `pen`, `block`, `note`), `status`, `author` (`Author`), `createdAt`, `updatedAt`, `pageUrl`, `deepLink`, `viewport` (`Viewport` or `null`), `anchor` (`Anchor` or `null`), `body` (plain text), `replies` (array of `Reply`). |
| `Author` | `displayName` (string). Session IDs and renewal handles are never exported. |
| `Viewport` | `width`, `height` (positive integer CSS pixels), `dpr` (positive number or `null` for imported data). Capture at annotation creation, independently of export time. |
| `Anchor` | `selector` (CSS selector or `null`), `text` (`exact`, `prefix`, `suffix` or `null` for the whole object), `geometry` (tagged geometry object or `null`). |
| `Geometry` | `kind` (`pin`, `rect`, `circle`, `pen`), `space` (`anchor-box` or `document-box`). A pin has `x` and `y`, a shape also has `width` and `height`, and a pen stroke has `points`, an array of `[x, y]` pairs. Coordinates are finite fractions of the reference box. Strokes and drawn shapes can extend beyond the box. |
| `Reply` | `id`, `author` (`Author`), `body` (plain text), `createdAt` (UTC date-time). |

Omit identifying and storage metadata that the schema does not enumerate. Older input without capture metadata uses `null` where applicable. Never replace missing creation-time values with the exporting browser's viewport. Construct `deepLink` from the validated `pageUrl` with the `#an=<id>` fragment. Sort pages by path and threads and replies by creation timestamp, then ID as a tie-breaker.

### Markdown template

Use a project heading and include export scope, filter, and date once. Give every route an H2 and every thread an H3 with ID, tool type, and status. Render author and viewport, selector and exact/prefix/suffix anchor when available, geometry with its coordinate space, and an absolute deep link. Follow with the original comment and ordered replies as attributed block quotes. Use the same normalized snapshot as JSON. Keep stable field labels and plain Markdown so the output can be pasted directly into an agent prompt. See the [README export example](../README.md#agent-ready-export).

## Implementation milestones

| Milestone | Deliverable and acceptance |
| --- | --- |
| **M1 — Widget and local integration** | Pin and integrate the engine, implement the static and React entries, local cross-page storage, shared export renderer, and lightweight Hub development setup. Verify that two anonymous browser profiles on one allowed project see and reply to each other's synced threads, deep links open the correct SPA route and comment, and exports include feedback from a route absent from the exporting browser's cache. Confirm an identical route and annotation ID in a different project stay isolated. Verify local export without any Hub requests. |
| **M2 — Shared Docker release** | Publish the image and planned packages, ship project config and backup instructions, and complete static and Next.js examples. Confirm a restart preserves discussions, unauthorized origins and sessions are denied, retries keep one reply per ID, concurrent replies survive, and production builds satisfy the zero-widget-payload checks. Validate performance for expected active tabs and feedback volume. |
| **M3 — Ecosystem adapters (V2)** | Add signed webhooks and issue tracker connectors, MCP and CLI retrieval with scoped credentials, and resolved-status write-back against stable thread IDs. |
