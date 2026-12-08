# TikDogs API + worker image. Same image runs both:
#   API:    node dist/index.js            (default CMD; with RUN_WORKER=true it also runs the worker)
#   Worker: node dist/queues/worker.js
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# ffmpeg-static downloads a Linux ffmpeg binary during install (video transcoding)
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY docker-entrypoint.sh /usr/local/bin/tikdogs-entrypoint
# tr strips Windows line endings in case the script was checked out with CRLF
RUN tr -d '\r' < /usr/local/bin/tikdogs-entrypoint > /tmp/ep && mv /tmp/ep /usr/local/bin/tikdogs-entrypoint \
  && chmod +x /usr/local/bin/tikdogs-entrypoint \
  && mkdir -p /data/storage && chown -R node:node /data /app
ENV STORAGE_DIR=/data/storage
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Starts as root only to fix the storage folder's owner (mounted disks are root-owned), then runs as "node"
ENTRYPOINT ["tikdogs-entrypoint"]
CMD ["node", "dist/index.js"]
