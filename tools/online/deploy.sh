#!/bin/sh
# Выложить онлайн-версию на VDS: сборка клиента (VITE_ONLINE=1), сервер одним файлом (bun build), rsync, перезапуск.
# Перезапуск обрывает идущие партии (комнаты живут в памяти) — выкладывать, когда никто не играет.
set -e
cd "$(dirname "$0")/../.."
VDS=${VDS:-claude@92.38.49.67}
APP=/var/www/worldofwar
export PATH="$HOME/.bun/bin:$PATH"
npm run build:online
bun build server/online.ts --target=bun --outfile=build/online.js
ssh "$VDS" "mkdir -p $APP/dist $APP/logs"
rsync -az --delete dist/ "$VDS:$APP/dist/"
rsync -az build/online.js tools/online/run.sh "$VDS:$APP/"
ssh "$VDS" "$APP/run.sh restart && sleep 2 && curl -fsS http://127.0.0.1:8787/api/status"
echo
