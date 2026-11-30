# AS builder
FROM node:24-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci

# Main
FROM node:24-slim

ARG ACTUAL_CLI_VERSION

ENV NODE_PATH=/usr/local/lib/node_modules

RUN apt update && apt install -y mkvtoolnix vim bash

WORKDIR /app

# Copy node_modules from builder
COPY --from=builder /app/node_modules ./node_modules

# Copy package files first for better layer caching
COPY package*.json ./

# Install dependencies
RUN npm install -g @actual-app/cli@${ACTUAL_CLI_VERSION:?ACTUAL_CLI_VERSION build-arg is required}

# Copy compile/build configs
COPY build*.js *config.json ./

# Copy source code
COPY src ./src

RUN npm run build:docker && \
    chmod +x ./dist/bundled/bundle.js && \
    mv ./dist/bundled/bundle.js /usr/local/bin/dj

ENTRYPOINT ["dj"]

CMD ["--help"]
