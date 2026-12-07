# 构建上下文是仓库根目录（要带上前端 dist），见 docker-compose.yml 的 build.context
FROM node:22-alpine
WORKDIR /app

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/src ./src
COPY server/sql ./sql
# 前端打包产物：由服务端一起发出去，一个域名就能打开 App
COPY dist ./dist

ENV NODE_ENV=production
ENV PORT=8787
ENV STATIC_DIR=/app/dist
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.ts"]
