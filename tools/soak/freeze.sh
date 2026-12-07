#!/bin/sh
# Снимок кода для раунда обкатки: правки src во время раунда его не затронут.
# sh tools/soak/freeze.sh <папка>  → потом: node <папка>/tools/soak/batch.mjs ...
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DST=$1
mkdir -p "$DST"
rm -rf "$DST/src" "$DST/tools"
cp -r "$ROOT/src" "$ROOT/tools" "$ROOT/package.json" "$ROOT/tsconfig.json" "$DST/"
[ -e "$DST/node_modules" ] || ln -s "$ROOT/node_modules" "$DST/node_modules"
[ -e "$DST/public" ] || ln -s "$ROOT/public" "$DST/public"
(cd "$ROOT" && git rev-parse --short HEAD; git status --short src | wc -l) > "$DST/FROZEN"
echo "снимок в $DST"
