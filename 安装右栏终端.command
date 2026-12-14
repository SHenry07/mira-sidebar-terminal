#!/bin/zsh
set -eu
cd -- "${0:A:h}"
echo '右栏终端 1.2 · sunheng'
echo '请先打开 Mira 本机的「会话」页，关闭旧版终端助手。'
echo '本次将安装或更新插件，尝试固定右栏入口，并为当前 Mac 用户注册按需任务。'
echo '仅在插件目录发生变化时唤起，空闲后自动退出。卸载可双击「移除按需任务.command」。'
printf '同意安装请按回车，取消请按 Ctrl+C。'
read -r
exec /bin/zsh macos/run.zsh install "$@"
