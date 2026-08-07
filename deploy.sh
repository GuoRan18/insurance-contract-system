#!/bin/bash
set -e

# 飞牛OS 一键部署脚本
# 用法：
#   1) 把 insurance-src.tar.gz 传到飞牛并解压到本目录（或 git clone 本项目）
#   2) cd 到项目目录，执行： bash deploy.sh
#   3) 浏览器访问 http://<飞牛IP>:8080

IMAGE=insurance-contract-system
PORT=8080

# ---- 可选：首次部署配置 Docker 镜像加速（国内拉取 Docker Hub 基础镜像更快）----
# 如需启用，取消下面注释后重新跑一次（需 sudo 权限）
# sudo tee /etc/docker/daemon.json <<'EOF'
# {
#   "registry-mirrors": ["https://docker.m.daocloud.io", "https://hub-mirror.c.163.com"]
# }
# EOF
# sudo systemctl restart docker

echo "==> 构建镜像 $IMAGE"
docker build -t "$IMAGE" .

echo "==> 停止旧容器（如有）"
docker rm -f "$IMAGE" 2>/dev/null || true

echo "==> 启动容器（端口 $PORT -> 80）"
docker run -d -p "$PORT:80" --name "$IMAGE" --restart unless-stopped "$IMAGE"

echo "==> 部署完成！访问 http://<飞牛IP>:$PORT"
