#!/bin/zsh
set -eu
cd -- "${0:A:h}"
if ! command -v node >/dev/null; then
  echo "需要 Node.js 22.4 或更高版本。请先安装 Node.js，再启动终端助手。"
  exit 1
fi
exec node ./companion/start.mjs
