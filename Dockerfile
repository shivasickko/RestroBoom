# Multi-stage production Dockerfile for RestroBoom
# Works on AWS App Runner, ECS Fargate, Fly.io, Railway, Render, or any VPS

FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/public ./public
COPY --from=builder /app/db ./db

RUN addgroup -S restro && adduser -S restro -G restro && mkdir -p /app/data && chown -R restro:restro /app/data
USER restro

EXPOSE 8787
CMD ["node", "dist-server/index.js"]
