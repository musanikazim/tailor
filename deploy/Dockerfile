# One image definition for the API, the worker and the web app.
#   docker build -f deploy/Dockerfile --target api .
#   docker build -f deploy/Dockerfile --target worker .
#   docker build -f deploy/Dockerfile --target web .

ARG NODE_IMAGE=node:26-alpine

# ---------------------------------------------------------------- build
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN npm install -g pnpm@12.29.0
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
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Production dependencies only, per app.
RUN pnpm deploy --filter @tailor/api --prod --legacy /out/api \
 && pnpm deploy --filter @tailor/worker --prod --legacy /out/worker \
 && pnpm deploy --filter @tailor/database --prod --legacy /out/database

# ---------------------------------------------------------------- api
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/api ./
COPY --from=build /repo/apps/api/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3000/health/live || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------------------------------------------------------------- migrate
# Applies migrations, then loads sample data when SEED_SAMPLE_DATA=true.
FROM ${NODE_IMAGE} AS migrate
WORKDIR /app/database
COPY --from=build /out/database ./
COPY --from=build /repo/database/dist ./dist
COPY --from=build /repo/database/prisma ./prisma
COPY --from=build /repo/database/prisma.config.ts ./
CMD ["sh", "-c", "npx prisma migrate deploy && if [ \"$SEED_SAMPLE_DATA\" = \"true\" ]; then node dist/seed/seed.js; fi"]

# ---------------------------------------------------------------- worker
# Chromium turns receipts into A5 PDFs (TSD "Receipts").
FROM ${NODE_IMAGE} AS worker
ENV NODE_ENV=production
RUN apk add --no-cache chromium
ENV CHROMIUM_PATH=/usr/bin/chromium-browser
WORKDIR /app
COPY --from=build /out/worker ./
COPY --from=build /repo/apps/worker/dist ./dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3001/health/live || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---------------------------------------------------------------- web
FROM nginx:stable-alpine AS web
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/security-headers.conf deploy/nginx/app-csp.conf /etc/nginx/snippets/
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
