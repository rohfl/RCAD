# SPDX-License-Identifier: GPL-3.0-or-later
"""Collect the macOS runtime dependency closure and rewrite its install names."""

from collections import deque
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys


def inspect(option, binary):
    return subprocess.check_output(['otool', option, str(binary)], text=True)


def install_names(binary):
    return {line.strip() for line in inspect('-D', binary).splitlines()
            if line and not line.endswith(':')}


def run_paths(binary):
    return re.findall(r'\n\s+path (.+?) \(offset \d+\)', inspect('-l', binary))


def writable(path):
    path.chmod(path.stat().st_mode | stat.S_IWUSR)


contents = Path(sys.argv[1]).resolve()
brew_lib = Path(sys.argv[2]).resolve()
frameworks = contents / 'Frameworks'
plugins = contents / 'PlugIns'
engine = contents / 'MacOS/RCadEngine'
local_root = '@executable_path/../Frameworks'
pending = deque((path, path) for path in [
    engine,
    *frameworks.glob('*.dylib'),
    *plugins.rglob('*.dylib'),
] if not path.is_symlink())
visited = set()


def resolve_local(reference, original, rpaths):
    if reference.startswith('@executable_path/../Frameworks/'):
        relative = reference.removeprefix('@executable_path/../Frameworks/')
        candidates = [frameworks / relative, brew_lib / relative]
    elif reference.startswith('@rpath/'):
        relative = reference.removeprefix('@rpath/')
        roots = [frameworks, brew_lib]
        roots.extend(Path(path.replace('@loader_path', str(original.parent))
                          .replace('@executable_path', str(engine.parent))) for path in rpaths)
        candidates = [root / relative for root in roots]
    elif reference.startswith('@loader_path/'):
        candidates = [original.parent / reference.removeprefix('@loader_path/')]
    elif reference.startswith('/'):
        candidates = [Path(reference)]
    else:
        candidates = []
    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()
    raise SystemExit(f'{original.name}: cannot resolve {reference}')


def stage_dependency(source, reference):
    if source.is_relative_to(frameworks):
        return source
    framework_root = next((parent for parent in source.parents if parent.suffix == '.framework'), None)
    if framework_root:
        bundle = frameworks / framework_root.name
        if not bundle.exists():
            shutil.copytree(framework_root, bundle, symlinks=True, ignore=shutil.ignore_patterns(
                'Headers', 'PrivateHeaders', 'Modules', '_CodeSignature', '*.prl',
            ))
        target = bundle / source.relative_to(framework_root)
    else:
        target = frameworks / Path(reference).name
        if not target.exists():
            shutil.copy2(source, target)

    writable(target)
    pending.append((source, target))
    return target


while pending:
    source, target = pending.popleft()
    if target in visited:
        continue
    visited.add(target)

    names = install_names(target)
    existing_rpaths = run_paths(target)
    rpaths = existing_rpaths if source == target else run_paths(source)
    changes = []

    if target.is_relative_to(frameworks):
        own_name = '@rpath/' + target.relative_to(frameworks).as_posix()
        if names != {own_name}:
            changes.extend(['-id', own_name])

    references = {
        line.strip().split(' (compatibility version', 1)[0]
        for line in inspect('-L', target).splitlines() if line.startswith('\t')
    }
    for reference in sorted(references - names):
        if reference.startswith(('/System/Library/', '/usr/lib/')):
            continue
        dependency = stage_dependency(resolve_local(reference, source, rpaths), reference)
        deployed = '@rpath/' + dependency.relative_to(frameworks).as_posix()
        if reference != deployed:
            changes.extend(['-change', reference, deployed])

    for path in dict.fromkeys(existing_rpaths):
        if path.startswith('/'):
            changes.extend(['-delete_rpath', path])
    if target == engine and local_root not in existing_rpaths:
        changes.extend(['-add_rpath', local_root])

    if changes:
        writable(target)
        subprocess.run(['install_name_tool', *changes, str(target)], check=True)

print(f'Deployed {len(visited)} Mach-O files.')
