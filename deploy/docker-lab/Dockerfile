# Total Soccer Manager — one image for web (SvelteKit adapter-node), API (Hono +
# Socket.IO, run with tsx because workspace packages export TS sources),
# launch bots and migrations. Built on bosgame (amd64), see deploy/docker-lab/README.md.
FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @smt/web build
ENV NODE_ENV=production
