# Build from the repo root:  docker build -f server/Dockerfile .
FROM node:22-alpine
WORKDIR /app
COPY shared ./shared
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev
COPY server/src ./server/src
WORKDIR /app/server
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "src/index.ts"]
