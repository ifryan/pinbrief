# Operating PinBrief Hub

Use Node.js 24 LTS or the image built from `docker/Dockerfile`. Run one Hub per SQLite volume. The image runs as the unprivileged `node` user. A bind-mounted data directory must be writable by that user (UID 1000). Keep the project file read-only.

| Variable | Container default | Purpose |
| --- | --- | --- |
| PORT | 4317 | HTTP listener |
| DATA_DIR | /data | SQLite database, WAL and shared-memory files |
| PROJECTS_CONFIG | /config/projects.json | Project slugs and exact HTTP(S) preview origins |
| WIDGET_BUNDLE_PATH | /app/widget.js | Standalone browser bundle |

Restart after editing the project configuration. Changing a slug creates a separate review space. Origins under one slug share every route and thread. Place the Hub behind TLS. An Origin check and a public slug do not authenticate people. Protect both endpoints with a private network or an access proxy for confidential previews. The Hub uses the socket peer as its rate-limit source. A reverse proxy pools users into that source.

## Backup and restore

Create a consistent live backup with the SQLite online backup API. Replace the dated filename on each run. The backup includes all feedback and credential digests. Keep it in protected storage.

```sh
docker exec pinbrief-hub node --input-type=module -e "import { DatabaseSync, backup } from 'node:sqlite'; const db = new DatabaseSync('/data/pinbrief.sqlite', { readOnly: true }); await backup(db, '/data/review-backup.sqlite'); db.close()"
docker cp pinbrief-hub:/data/review-backup.sqlite ./review-backup.sqlite
```

For restore, stop the old Hub. Create a fresh named volume and restore into it so stale WAL files cannot be replayed. Verify the backup first and retain the previous volume until the restored project has been checked.

```sh
docker stop pinbrief-hub
docker volume create pinbrief-restored
docker run --rm -u 0 --entrypoint sh -v pinbrief-restored:/data -v "$PWD/review-backup.sqlite:/restore:ro" pinbrief-hub:v1 -c 'cp /restore /data/pinbrief.sqlite && chown -R node:node /data'
docker run --rm -v pinbrief-restored:/data --entrypoint node pinbrief-hub:v1 --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/data/pinbrief.sqlite'); console.log(db.prepare('PRAGMA integrity_check').get())"
```

Use the README run command with the restored volume and a new container name. Check `/healthz` and export a known thread before resuming traffic.

## Retention, revocation and removal

V1 retains discussions and replay results until project removal. Comment deletes keep tombstones to reject delayed offline writes. Backups and offline browser caches have their own retention schedules. Remove the slug from the configuration and restart to disable access immediately. To revoke every session without removing feedback, run the maintenance command with `revoke`. To permanently remove the disabled project's reviews, sessions, replay results and tombstones, back up first and use `remove`.

```sh
docker exec pinbrief-hub node maintain.mjs revoke storefront
docker exec pinbrief-hub node maintain.mjs remove storefront
```

Browsers with expired or revoked identities can keep queued drafts on the device. The widget asks before starting a new identity and discarding the previous queue. Clearing the preview site's storage deletes its local-only reviews.

## Browser integration

Mount once in a persistent app shell. `excludeSelector` (script attribute `data-exclude-selector`) adds sensitive areas to the built-in form and editable-field exclusions. The widget captures a selector, a short text context for highlights, geometric coordinates and creation viewport. It strips query strings and fragments from stored page URLs. Use pathname routing. Hash routers need an application adapter to reserve the `#an=` fragment.

The maintained patch for `@reviewjs/annotate@1.6.0` is applied by pnpm before bundling the ESM engine. It adds a panel extension and local snapshot, preserves creation metadata, scopes the queue and cache by Hub, gates authoring on identity, waits for deep-linked threads, and enforces the matching UI permissions. Upstream still owns the overlay, tools, persistence, FIFO write queue, conditional polls and teardown. Both browser distributions include the MIT notice. Recheck the patch and browser suites when upgrading.
