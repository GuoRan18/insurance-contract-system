# ============================================
# 阶段一：构建
# ============================================
FROM node:20-alpine AS builder

WORKDIR /app

# 先复制依赖描述文件，利用 Docker 缓存层
COPY package.json package-lock.json ./
# 使用 npm install（而非 npm ci），可由 npm 自动解析并补齐缺失的 peer 依赖
# （如 tailwindcss 内置 postcss-load-config 的 yaml@^2.4.2 peer），
# 避免因 lock 文件不完整 / npm 版本差异导致构建失败。
# 使用国内镜像源加速飞牛环境的依赖安装。
RUN npm install --registry=https://registry.npmmirror.com --no-audit --no-fund

# 复制源码并构建
COPY . .
RUN npm run build

# ============================================
# 阶段二：运行
# ============================================
FROM nginx:1.27-alpine

# 复制自定义 Nginx 配置
COPY nginx.conf /etc/nginx/conf.d/default.conf

# 从构建阶段复制产物
COPY --from=builder /app/dist /usr/share/nginx/html

# 健康检查
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:80/ || exit 1

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
