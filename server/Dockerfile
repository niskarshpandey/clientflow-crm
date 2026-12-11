FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS dependencies
RUN npm ci --no-audit --no-fund
COPY prisma ./prisma
COPY prisma7.config.ts ./

FROM dependencies AS migrate
USER node
ENTRYPOINT ["./node_modules/.bin/prisma", "migrate"]
CMD ["status", "--config", "prisma7.config.ts"]

FROM dependencies AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
STOPSIGNAL SIGTERM

FROM runtime AS worker
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD ["node","dist/modules/calendar/heartbeat.js"]
CMD ["node","dist/modules/calendar/worker.js"]

FROM runtime AS api
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:'+ (process.env.PORT||5000) +'/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","dist/index.js"]
