#!/bin/zsh
set -eu
cd -- "${0:A:h:h}"
for app in /Applications/Mira.app "$HOME/Applications/Mira.app" /Applications/Mirasim.app; do
  exe="$app/Contents/MacOS/${app:t:r}"
  if [[ -x "$exe" ]]; then
    export ELECTRON_RUN_AS_NODE=1
    exec "$exe" macos/setup.mjs "$@"
  fi
done
if command -v node >/dev/null; then
  exec node macos/setup.mjs "$@"
fi
echo '未找到 Mira。请把 Mira.app 放到「应用程序」后再试。'
exit 1
