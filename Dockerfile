# 构建前端并预压缩
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build:public --silent

# 运行时只需要服务端源码、ws 和构建产物；Node 24 直接运行 TypeScript
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=5180
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules/ws node_modules/ws
COPY --from=build /app/dist dist
COPY --from=build /app/server server
COPY --from=build /app/shared shared
# 排行榜数据放在 /data，用数据卷挂载才能在更新后保留
RUN mkdir /data && chown node:node /data
ENV DATA_DIR=/data
USER node
EXPOSE 5180
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["node", "-e", "fetch('http://127.0.0.1:5180/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.ts"]
