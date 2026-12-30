# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# The shop's address is on the page and not in the repository: see "gallery" in CLAUDE.md.
RUN --mount=type=secret,id=shop_address,required=true SHOP_ADDRESS="$(cat /run/secrets/shop_address)" pnpm build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 80
