# syntax=docker/dockerfile:1
# Stage 1: run the tests, so a broken build never makes an image.
FROM node:20-alpine AS test
WORKDIR /app
COPY . .
RUN npm test

# Stage 2: only what the server needs. No packages to install: there are none.
FROM node:20-alpine
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
WORKDIR /app
COPY --from=test /app/package.json /app/server.js /app/jobs.json ./
COPY --from=test /app/lib ./lib
COPY --from=test /app/src ./src
COPY --from=test /app/public ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
