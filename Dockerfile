# 6767 小广场 —— 后端容器
# 只用 Node 内置模块，没有任何 npm 依赖，所以不需要 build 阶段
FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY server ./server
COPY assets ./assets
COPY index.html admin.html README.md ./

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
# 数据目录：在云主机上挂一个持久卷到这个路径，重新部署才不会丢账号
ENV DATA_DIR=/data
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 8080

# 记得设置 ADMIN_KEY，否则后台用默认密钥
CMD ["node", "server/index.js"]
