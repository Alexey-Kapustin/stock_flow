FROM oven/bun:1.3.13
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile
USER bun
CMD ["sh", "-c", "exec bun apps/$SERVICE/main.ts"]
