FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production APP_MODE=production HOST=0.0.0.0 PORT=4310 DATA_DIR=/data
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY --from=build /app/seed ./seed
COPY --from=build /app/src/server/schema.sql ./src/server/schema.sql
COPY --from=build /app/public/manifest.webmanifest ./public/manifest.webmanifest
USER node
VOLUME ["/data"]
EXPOSE 4310
CMD ["node","dist/src/server/index.js"]
