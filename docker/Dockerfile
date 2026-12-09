FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@11.5.2
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY patches/ patches/
COPY packages/widget/package.json packages/widget/
RUN pnpm install --frozen-lockfile
COPY packages/widget/ packages/widget/
COPY THIRD_PARTY_NOTICES.md LICENSE ./
RUN pnpm --filter pinbrief build
FROM node:24-bookworm-slim
ENV PORT=4317 DATA_DIR=/data PROJECTS_CONFIG=/config/projects.json WIDGET_BUNDLE_PATH=/app/widget.js
WORKDIR /app
COPY apps/hub/*.ts apps/hub/*.sql apps/hub/*.mjs apps/hub/package.json ./
COPY --from=build /app/packages/widget/dist/ ./node_modules/pinbrief/dist/
COPY --from=build /app/packages/widget/package.json ./node_modules/pinbrief/package.json
COPY --from=build /app/packages/widget/dist/widget.js ./widget.js
COPY --from=build /app/THIRD_PARTY_NOTICES.md ./
COPY docker/projects.json /config/projects.json
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
