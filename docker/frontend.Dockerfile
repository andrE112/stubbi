# Frontend image for the production-like laptop demo (ADR-008).
# Build context: the repository root (see compose.prod.yaml).

# ---- Stage 1: build the static app with Node.js and Vite ----
FROM node:24.21.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace @stubbi/frontend
COPY tsconfig.base.json ./
COPY shared shared
COPY frontend frontend
RUN npm run build --workspace @stubbi/frontend

# ---- Stage 2: serve the built files with nginx (no Node.js in the final image) ----
FROM nginx:1.30.5-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
