FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY api/package.json ./api/package.json
COPY web/package.json ./web/package.json
RUN npm ci
COPY web ./web
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
COPY api/package.json ./api/package.json
COPY web/package.json ./web/package.json
RUN npm ci --omit=dev
COPY --chown=node:node api ./api
COPY --chown=node:node scripts ./scripts
COPY --from=build --chown=node:node /app/web/dist ./web/dist
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
ENV NODE_ENV=production PORT=8787 UPLOAD_DIR=/app/uploads
EXPOSE 8787
CMD ["node","scripts/start.mjs"]
