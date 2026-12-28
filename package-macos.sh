#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail

project="$(cd "$(dirname "$0")" && pwd)"
source_dir="${1:-$project/.build/source/qcad}"
output="${2:-$project/dist/RCad.app}"
source_release="$source_dir/release"
source_app="$source_release/QCAD.app"
test -x "$source_app/Contents/MacOS/QCAD"
test -f "$source_dir/plugins/libqcadjsapi.dylib"
test -f "$source_release/libqtjsapi.dylib"
brew_prefix="$(brew --prefix)"

mkdir -p "$(dirname "$output")"
output_parent="$(cd "$(dirname "$output")" && pwd)"
stage="$(mktemp -d "$output_parent/.rcad-stage.XXXXXXXX")"
cleanup() {
    if [ "${RCAD_KEEP_STAGE:-0}" = 1 ]; then
        printf 'Staging directory: %s\n' "$stage" >&2
    else
        rm -rf "$stage"
    fi
}
trap cleanup EXIT
app="$stage/RCad.app"
contents="$app/Contents"
resources="$contents/Resources"
frameworks="$contents/Frameworks"
plugins="$contents/PlugIns"
mkdir -p "$contents/MacOS" "$resources" "$frameworks" "$plugins/designer"

cp -X "$source_app/Contents/MacOS/QCAD" "$contents/MacOS/RCadEngine"
if [ -f "$source_dir/doc/qcad.icns" ]; then
    cp -X "$source_dir/doc/qcad.icns" "$resources/document.icns"
else
    cp -X "$source_dir/src/run/document.icns" "$resources/document.icns"
fi
for folder in scripts fonts patterns linetypes libraries themes ts; do
    cp -RX "$source_dir/$folder" "$resources/$folder"
done
# Only copy the optional usage file when its source is available in this checkout.
usage_link="scripts/Tools/MergeDrawings/doc/mergedrawings.usage"
if [ -L "$resources/$usage_link" ]; then
    rm "$resources/$usage_link"
    if [ -f "$source_dir/$usage_link" ]; then
        cp -LX "$source_dir/$usage_link" "$resources/$usage_link"
    fi
fi
python3 "$project/src/brand.py" scripts "$resources"
cp -X "$source_dir"/{LICENSE.txt,gpl-3.0.txt,gpl-3.0-exceptions.txt,lgpl.txt,cc-by-3.0.txt} "$resources/"
cp -X "$project/LICENSE.md" "$resources/RCad-LICENSE.txt"
cp -X "$project/src/mcp.mjs" "$resources/rcad-mcp.mjs"

{
    printf 'RCad is an open-source fork of QCAD Community Edition.\n'
    printf 'Upstream source: https://github.com/qcad/qcad\n'
    printf 'Qt bindings: https://github.com/qcad/qtjsapi and https://github.com/qcad/qcadjsapi\n'
    if [ -f "$(dirname "$source_dir")/revisions.txt" ]; then
        cat "$(dirname "$source_dir")/revisions.txt"
    fi
    printf '\nRCad code is licensed under GPL-3.0-or-later. See RCad-LICENSE.txt.\n'
    printf 'Upstream and third-party notices are described in LICENSE.txt.\n'
} > "$resources/Attribution.txt"

# Link the runtime and plug-ins that were built from the public source trees.
for library in "$source_release"/*.dylib; do
    if [ ! -L "$library" ]; then
        cp -X "$library" "$frameworks/"
    else
        cp -P "$library" "$frameworks/"
    fi
done
for name in qcaddxf qcadscripts qcadjsapi; do
    cp -X "$source_dir/plugins/lib$name.dylib" "$plugins/"
done
cp -X "$source_dir/plugins/designer/libqcadcustomwidgets.dylib" "$plugins/designer/"

iconset="$stage/RCad.iconset"
mkdir "$iconset"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$project/assets/RCad.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
    retina=$((size * 2))
    sips -z "$retina" "$retina" "$project/assets/RCad.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
python3 - "$iconset" "$resources/RCad.icns" <<'PYICON'
import struct
import sys
from pathlib import Path

iconset, output = map(Path, sys.argv[1:])
chunks = []
for name, size in [('icp4', 16), ('icp5', 32), ('ic07', 128), ('ic08', 256), ('ic09', 512)]:
    image = (iconset / f'icon_{size}x{size}.png').read_bytes()
    chunks.append(struct.pack('>4sI', name.encode(), len(image) + 8) + image)
for name, size in [('ic11', 16), ('ic12', 32), ('ic13', 128), ('ic14', 256), ('ic10', 512)]:
    image = (iconset / f'icon_{size}x{size}@2x.png').read_bytes()
    chunks.append(struct.pack('>4sI', name.encode(), len(image) + 8) + image)
payload = b''.join(chunks)
output.write_bytes(struct.pack('>4sI', b'icns', len(payload) + 8) + payload)
PYICON

# The temporary engine name identifies the binary whose dependency closure is deployed.
python3 - "$contents/Info.plist" <<'PY'
import plistlib
import sys

data = {
    'CFBundleDevelopmentRegion': 'en',
    'CFBundleDisplayName': 'RCad',
    'CFBundleName': 'RCad',
    'CFBundleExecutable': 'RCadEngine',
    'CFBundleIdentifier': 'org.rcad.desktop',
    'CFBundleIconFile': 'RCad.icns',
    'CFBundleInfoDictionaryVersion': '6.0',
    'CFBundlePackageType': 'APPL',
    'CFBundleShortVersionString': '0.1.1',
    'CFBundleVersion': '2',
    'NSPrincipalClass': 'NSApplication',
    'CFBundleDocumentTypes': [{
        'CFBundleTypeExtensions': ['dxf'],
        'CFBundleTypeIconFile': 'document.icns',
        'CFBundleTypeName': 'DXF drawing',
        'CFBundleTypeRole': 'Editor',
        'LSHandlerRank': 'Alternate',
    }],
}
with open(sys.argv[1], 'wb') as f:
    plistlib.dump(data, f)
PY

qt_plugins="$brew_prefix/share/qt/plugins"
for plugin in \
    platforms/libqcocoa.dylib platforms/libqoffscreen.dylib \
    styles/libqmacstyle.dylib sqldrivers/libqsqlite.dylib \
    iconengines/libqsvgicon.dylib tls/libqsecuretransportbackend.dylib \
    imageformats/libqgif.dylib imageformats/libqicns.dylib imageformats/libqico.dylib \
    imageformats/libqjpeg.dylib imageformats/libqsvg.dylib imageformats/libqtiff.dylib \
    imageformats/libqwebp.dylib; do
    mkdir -p "$plugins/$(dirname "$plugin")"
    cp -LX "$qt_plugins/$plugin" "$plugins/$plugin"
    chmod u+w "$plugins/$plugin"
done

python3 "$project/src/deploy-libraries.py" "$contents" "$brew_prefix/lib"
python3 "$project/src/audit-bundle.py" "$contents"

clang -arch arm64 -Wall -Wextra -Werror -O2 "$project/src/launcher.c" -o "$contents/MacOS/RCad"
plutil -replace CFBundleExecutable -string RCad "$contents/Info.plist"
printf '[Paths]\nPlugins = PlugIns\n' > "$resources/qt.conf"
printf 'Signing RCad.\n'
codesign --force --deep --sign - "$app"
printf 'Verifying RCad signature.\n'
codesign --verify --deep --strict --verbose=2 "$app"

# Keep a prior build intact if deployment or signing fails.
if [ -e "$output" ]; then
    mv "$output" "$stage/previous.app"
fi
if ! mv "$app" "$output"; then
    if [ -e "$stage/previous.app" ]; then mv "$stage/previous.app" "$output"; fi
    exit 1
fi
printf '%s\n' "$output"
