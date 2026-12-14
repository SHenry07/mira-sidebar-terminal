#!/bin/zsh
set -eu
cd -- "${0:A:h}"
echo '移除 sunheng 右栏终端的按需任务及配套程序，已打开的终端不受影响。'
printf '确认移除请按回车，取消请按 Ctrl+C。'
read -r
exec /bin/zsh macos/run.zsh remove "$@"
