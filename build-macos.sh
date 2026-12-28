#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail
project="$(cd "$(dirname "$0")" && pwd)"
checkouts="${1:-$(dirname "$project")/cad}"
qt="${RCAD_QT_PREFIX:-$(brew --prefix qt)}"
jobs="${RCAD_BUILD_JOBS:-$(getconf _NPROCESSORS_ONLN)}"
build="$project/.build"
sources="$build/source"

for tool in cmake ninja clang git python3; do
    command -v "$tool" >/dev/null || { printf 'Missing build tool: %s\n' "$tool" >&2; exit 1; }
done
mkdir -p "$sources"
for name in qcad qtjsapi qcadjsapi; do
    revision="$(git -C "$checkouts/$name" rev-parse HEAD)"
    destination="$sources/$name"
    if [ ! -f "$destination/.rcad-revision" ]; then
        mkdir -p "$destination"
        git -C "$checkouts/$name" archive "$revision" | tar -xf - -C "$destination"
        printf '%s\n' "$revision" > "$destination/.rcad-revision"
    fi
    if [ "$(cat "$destination/.rcad-revision")" != "$revision" ]; then
        printf 'Source revision changed for %s. Move .build aside to make a fresh build.\n' "$name" >&2
        exit 1
    fi
done
for name in qcad qtjsapi qcadjsapi; do
    printf '%s %s\n' "$name" "$(cat "$sources/$name/.rcad-revision")"
done > "$sources/revisions.txt"

python3 "$project/src/brand.py" native "$sources/qcad"
for name in qcad qtjsapi qcadjsapi; do
    cmake -S "$sources/$name" -B "$build/$name" -G Ninja \
        -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH="$qt" -DCMAKE_OSX_ARCHITECTURES=arm64 \
        -DBUILD_QT6=ON -DCMAKE_DISABLE_FIND_PACKAGE_Qt6Location=ON
    cmake --build "$build/$name" --parallel "$jobs"
done
"$project/package-macos.sh" "$sources/qcad"
