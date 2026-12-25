FROM oven/bun:1.4.5-slim

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

RUN bun run build

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

CMD ["sh", "-c", "bun run db:migrate && bun src/db/seed.ts && bun .output/server/index.mjs"]
