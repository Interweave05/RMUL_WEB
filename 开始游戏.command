#!/bin/zsh
# 双击启动：首次会安装依赖并构建，然后打开浏览器。关掉这个窗口就停止服务。
#   ./开始游戏.command 5190     换端口
cd -- "$(dirname -- "$0")" || exit 1
PORT="${1:-5180}"
fail() { echo "\n$1"; read -k 1 "?按任意键关闭"; exit 1; }
command -v node >/dev/null || fail "没有找到 Node.js，请先安装 22.18 或更新的版本：https://nodejs.org"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' || fail "Node.js 版本太旧（$(node -v)），需要 22.18 或更新"
if curl -fs "http://localhost:$PORT/healthz" 2>/dev/null | grep -q '"rooms"'; then echo "游戏已经在运行"; open "http://localhost:$PORT"; exit 0; fi
[[ -d node_modules ]] || { echo "首次运行，安装依赖"; npm install --no-fund --no-audit || fail "依赖安装失败，检查网络后重试"; }
echo "正在构建"; npm run build --silent -- --logLevel warn || fail "构建失败，错误信息见上"
( for _ in {1..50}; do curl -fs "http://localhost:$PORT/healthz" >/dev/null 2>&1 && { open "http://localhost:$PORT"; break; }; sleep 0.2; done ) &
node server/index.ts --port "$PORT" || fail "服务没有启动，原因见上"
