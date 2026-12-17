#!/usr/bin/env bash
# Run from the repository root on Linux after pnpm build.
set -euo pipefail
root="$PWD"
stage=$(mktemp -d)
cache=${WINDOWS_CACHE:-"$root/dist/windows-cache"}
out="$stage/current"
mkdir -p "$out"/{postgres,redis} "$cache" dist
fetch() {
  local path="$cache/$1"
  if ! test -s "$path"; then curl --retry 3 -fLsS "$3" -o "$path"; fi
  echo "$2  $path" | sha256sum --check
}
fetch node.exe 833569f1bb586ea2e7547383f02b5f1fc3fb70fd9204399c40625603c3794588 https://nodejs.org/dist/v26.15.0/win-x64/node.exe
fetch service.exe 05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe
fetch redis.zip bcbfda1dda027beaea4d616f8992f9b6353613c1b1f4d0e4a6776940bb036347 https://github.com/redis-windows/redis-windows/releases/download/7.2.16/Redis-7.2.16-Windows-x64-msys2.zip
fetch pg.tar.gz 11c843939c303aceb70ad79d4c3c27da4b7dec2ffb2d5022ec8edd501517b21b https://github.com/theseus-rs/postgresql-binaries/releases/download/17.12.0/postgresql-17.12.0-x86_64-pc-windows-msvc.tar.gz
cp "$cache"/{node,service}.exe "$out/"
tar -xzf "$cache/pg.tar.gz" --strip-components=1 -C "$out/postgres"
unzip -jq "$cache/redis.zip" -d "$out/redis"
# Avoid NTFS junctions and deep pnpm store paths on customer machines.
for app in api worker; do
  CI=false pnpm --config.node-linker=hoisted --filter "@tailor/$app" deploy --prod --legacy "$stage/$app"
  mkdir "$out/$app"
  mv "$stage/$app/node_modules" "$out/$app/"
  cp -r "apps/$app/dist" "apps/$app/package.json" "$out/$app/"
  cp -r database/dist/. "$out/$app/node_modules/@tailor/database/dist/"
  modules="$out/$app/node_modules"
  find "$modules" -type l -delete
  # The CLI, admin studio and non-Postgres engines are development-only.
  for dir in prisma @prisma/studio-core @prisma/dev @prisma/engines; do
    if test -d "$modules/$dir"; then mv "$modules/$dir" "$stage/$app/$(basename "$dir")"; fi
  done
  find "$modules" -name '*.map' -delete
  find "$modules/@prisma/client/runtime" -name 'query_compiler_*' ! -name '*postgresql*' -delete
  test -f "$modules/argon2/prebuilds/win32-x64/argon2.glibc.node" || find "$modules/argon2/prebuilds/win32-x64" -name '*.node' | grep .
done
cp -r apps/web/dist "$out/web"
cp deploy/postgres/init-roles.sql deploy/windows/{service.xml,*.mjs,*.ps1} "$out/"
cp deploy/windows/first.mjs "$out/api/"
cp deploy/windows/NOTICE.txt "$out/"
echo "Staging $stage"
(cd "$stage" && zip -q -r -1 package.zip current)
makensis -V2 "-DPAYLOAD=$stage/package.zip" "-DOUTPUT=$root/dist/Fintizan-Tailor-Setup.exe" deploy/windows/setup.nsi
sha256sum dist/Fintizan-Tailor-Setup.exe
