# SceneAi API + media worker image (same build, different command).
# The worker needs FFmpeg (libass/harfbuzz), espeak-ng and Ethiopic fonts.
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
# Prisma picks its migration engine by the OpenSSL it detects. Without the
# openssl binary the build fetches the 1.1.x engine, then the runtime asks for
# 3.0.x and tries to download it into root-owned node_modules.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @sceneai/api... --filter @sceneai/shared
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm -F @sceneai/shared build && pnpm -F @sceneai/api build \
 && pnpm deploy --filter @sceneai/api --prod --legacy /out

FROM base AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg espeak-ng fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out ./
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/prisma ./prisma
COPY --from=build /repo/apps/api/prisma.config.ts ./prisma.config.ts
COPY assets/fonts /assets/fonts
# Local storage and the worker's music cache live here; the app runs as `node`.
RUN mkdir -p /app/storage && chown node:node /app/storage
ENV NODE_ENV=production FONTS_DIR=/assets/fonts STORAGE_LOCAL_DIR=/app/storage API_PORT=4000
USER node
EXPOSE 4000
# `node dist/worker.js` for the media worker; run `npx prisma migrate deploy` as a release step.
CMD ["node", "--enable-source-maps", "dist/main.js"]
