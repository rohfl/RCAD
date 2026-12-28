#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
project="$(cd "$(dirname "$0")" && pwd)"
checkouts="${1:-}"
qt="${RCAD_QT_PREFIX:-$(brew --prefix qt)}"
jobs="${RCAD_BUILD_JOBS:-$(getconf _NPROCESSORS_ONLN)}"
build="$project/.build"
sources="$build/source"
upstream="$build/upstream"

for tool in cmake ninja clang git python3; do
    command -v "$tool" >/dev/null || { printf 'Missing build tool: %s\n' "$tool" >&2; exit 1; }
done
stage_source() (
    name="$1"
    revision="$2"
    destination="$sources/$name"
    if [ -f "$destination/.rcad-revision" ] &&
        [ "$(cat "$destination/.rcad-revision")" = "$revision" ]; then
        exit 0
    fi
    if [ -e "$destination" ]; then
        printf 'Move .build aside to stage the pinned source revision for %s.\n' "$name" >&2
        exit 1
    fi

    if [ -n "$checkouts" ]; then
        repo="$checkouts/$name"
    else
        repo="$upstream/$name"
        if [ ! -d "$repo/objects" ]; then
            git init --bare --quiet "$repo"
        fi
        if ! git -C "$repo" cat-file -e "$revision^{commit}" 2>/dev/null; then
            git -C "$repo" fetch --quiet --depth 1 "https://github.com/qcad/$name.git" "$revision"
        fi
    fi

    staging="$(mktemp -d "$sources/.$name.XXXXXXXX")"
    trap 'rm -rf "$staging"' EXIT
    git -C "$repo" archive "$revision" | tar -xf - -C "$staging"
    printf '%s\n' "$revision" > "$staging/.rcad-revision"
    mv "$staging" "$destination"
)

mkdir -p "$sources"
revisions="$(python3 - "$project/upstream.json" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as manifest:
    for name, revision in json.load(manifest).items():
        print(name, revision)
PY
)"
while read -r name revision; do
    stage_source "$name" "$revision"
done <<< "$revisions"

printf '%s\n' "$revisions" > "$sources/revisions.txt"

python3 "$project/src/brand.py" native "$sources/qcad"
for name in qcad qtjsapi qcadjsapi; do
    cmake -S "$sources/$name" -B "$build/$name" -G Ninja \
        -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH="$qt" -DCMAKE_OSX_ARCHITECTURES=arm64 \
        -DBUILD_QT6=ON -DCMAKE_DISABLE_FIND_PACKAGE_Qt6Location=ON
    cmake --build "$build/$name" --parallel "$jobs"
done
"$project/package-macos.sh" "$sources/qcad"
