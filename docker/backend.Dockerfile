# Backend image for the production-like laptop demo (ADR-008).
# Build context: the repository root (see compose.prod.yaml).
# Node.js runs the TypeScript files directly, so there is no compile step.

# ---- Stage 1: install dependencies and generate the Prisma client ----
FROM node:24.21.0-bookworm-slim AS deps
# Prisma's migration engine needs OpenSSL.
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Copy only what npm needs first, so this layer is cached until dependencies change.
COPY package.json package-lock.json .npmrc ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
# Installs the backend workspace (and the shared workspace it links to), then runs `prisma generate`.
RUN npm ci --workspace @stubbi/backend

# ---- Stage 2: the image that runs ----
FROM node:24.21.0-bookworm-slim
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
# npm would ask the internet for a newer npm on every start; the demo must work offline.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules node_modules
COPY --from=deps --chown=node:node /app/backend/src/generated backend/src/generated
COPY --chown=node:node package.json ./
COPY --chown=node:node shared shared
COPY --chown=node:node backend backend
# The folder for uploaded files (UPLOAD_DIR). compose.prod.yaml mounts a volume here; a
# new volume takes over this folder's owner, so the node user can write to it.
RUN mkdir -p /app/backend/uploads && chown node:node /app/backend/uploads
# Don't run as root inside the container.
USER node
WORKDIR /app/backend
EXPOSE 3000
# On every start: apply pending database migrations, load the demo data if the database is
# still empty (the first start; later starts keep their data), then start the API.
CMD ["sh", "-c", "npm run db:deploy && npm run db:seed:demo -- --if-empty && exec node src/server.ts"]
