# syntax=docker/dockerfile:1
#
# Build (from this directory):
#   docker build \
#     --build-context intentcompiler=../product-app/packages/intentcompiler \
#     -t morpheum-mcp .
#
# Run:
#   docker run --rm -p 8080:8080 \
#     -e MORPHEUM_PUBLIC_URL=http://localhost:8080 \
#     morpheum-mcp

FROM oven/bun:1.3 AS build

WORKDIR /src/morpheum-mcp

COPY package.json bun.lock ./
# Sibling package linked via file:../product-app/packages/intentcompiler
COPY --from=intentcompiler . /src/product-app/packages/intentcompiler

RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src

RUN bun build ./src/index.ts --outfile=./dist/server.js --target=bun

FROM oven/bun:1.3-alpine AS runtime

WORKDIR /app

COPY --from=build --chown=bun:bun /src/morpheum-mcp/dist/server.js ./server.js

ENV MORPHEUM_HOST=0.0.0.0 \
    MORPHEUM_PORT=8080

EXPOSE 8080

USER bun

CMD ["bun", "run", "server.js"]
