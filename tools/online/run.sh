#!/bin/sh
# Сторож онлайн-сервера World of War на VDS (Bun + Hono, server/online.ts → online.js).
# cron пользователя: @reboot и каждые 2 минуты — запускает сервер, если тот не отвечает.
# `run.sh restart` — перезапуск (после выкладки новой версии).
APP=$(cd "$(dirname "$0")" && pwd)
PORT=${PORT:-8787}
BUN=${BUN:-$HOME/.bun/bin/bun}
cd "$APP" || exit 1
mkdir -p logs

if [ "$1" != "restart" ] && curl -fsS -m 5 "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1; then exit 0; fi

# старый процесс (завис или перезапуск)
if [ -f logs/online.pid ]; then kill "$(cat logs/online.pid)" 2>/dev/null; sleep 1; kill -9 "$(cat logs/online.pid)" 2>/dev/null; fi
# журнал не больше ~5 МБ
if [ -f logs/online.log ] && [ "$(wc -c < logs/online.log)" -gt 5000000 ]; then mv logs/online.log logs/online.log.old; fi

echo "$(date -Is) запуск ($1)" >> logs/online.log
PORT=$PORT HOST=127.0.0.1 DIST="$APP/dist" MAX_ROOMS=${MAX_ROOMS:-3} nohup setsid nice -n 5 "$BUN" --smol "$APP/online.js" >> logs/online.log 2>&1 < /dev/null &
echo $! > logs/online.pid
