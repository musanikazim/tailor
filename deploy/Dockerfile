# One image definition for the API, the worker and the web app.
#   docker build -f deploy/Dockerfile --target api .
#   docker build -f deploy/Dockerfile --target worker .
#   docker build -f deploy/Dockerfile --target web .

ARG NODE_IMAGE=node:26-trixie-slim

# ---------------------------------------------------------------- build
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN --mount=type=secret,id=ca NODE_EXTRA_CA_CERTS=/run/secrets/ca npm install -g pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/contract/package.json packages/contract/
COPY packages/rules/package.json packages/rules/
COPY packages/receipts/package.json packages/receipts/
COPY packages/ui/package.json packages/ui/
COPY database/package.json database/
COPY tests/package.json tests/
COPY prototypes/offline-sync/package.json prototypes/offline-sync/
RUN --mount=type=secret,id=ca NODE_EXTRA_CA_CERTS=/run/secrets/ca pnpm install --frozen-lockfile
COPY . .
# Client generation uses the bundled WebAssembly compiler. Deploy uses
# PostgreSQL directly, so no external schema engine is needed.
RUN PRISMA_SCHEMA_ENGINE_BINARY=/bin/false pnpm build

# Production dependencies only, per app.
RUN --mount=type=secret,id=ca export NODE_EXTRA_CA_CERTS=/run/secrets/ca && pnpm deploy --filter @tailor/api --prod --legacy /out/api \
 && pnpm deploy --filter @tailor/worker --prod --legacy /out/worker \
 && pnpm deploy --filter @tailor/database --prod --legacy /out/database

# ---------------------------------------------------------------- api
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=1000:1000 /out/api ./
COPY --from=build /repo/apps/api/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/health/ready').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------------------------------------------------------------- migrate
# Applies migrations, then loads sample data when SEED_SAMPLE_DATA=true.
FROM ${NODE_IMAGE} AS migrate
WORKDIR /app/database
COPY --from=build /out/database ./
COPY --from=build /repo/database/dist ./dist
COPY --from=build /repo/database/prisma ./prisma
COPY --from=build /repo/database/prisma.config.ts ./
CMD ["sh", "-c", "node dist/deploy.js && if [ \"$SEED_SAMPLE_DATA\" = \"true\" ]; then node dist/seed/seed.js; fi"]

# ---------------------------------------------------------------- worker
# Chromium turns receipts into A5 PDFs (TSD "Receipts").
FROM chromedp/headless-shell:stable@sha256:d37e2e4618c3c2616e71c17a22df2689c5c22ce526972fb759b60d009251832b AS worker
COPY --from=build /usr/lib/*/libatomic.so.1.* /usr/local/lib/libatomic.so.1
ENV LD_LIBRARY_PATH=/usr/local/lib
COPY --from=build /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production CHROMIUM_PATH=/headless-shell/headless-shell HOME=/tmp
ENTRYPOINT []
WORKDIR /app
COPY --from=build --chown=1000:1000 /out/worker ./
COPY --from=build /repo/apps/worker/dist ./dist
USER 1000:1000
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD node -e "fetch('http://127.0.0.1:3001/health/ready').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------------------------------------------------------------- web
FROM nginx:stable-alpine AS web
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/security-headers.conf deploy/nginx/app-csp.conf /etc/nginx/snippets/
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
RUN chmod -R a+rX /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=6 CMD wget -Y off -qO- http://127.0.0.1:8080/health/ready || exit 1
