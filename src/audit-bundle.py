# SPDX-License-Identifier: GPL-3.0-or-later
"""Validate that the deployed Mach-O files resolve without build or Homebrew paths."""

import re
import subprocess
import sys
from pathlib import Path

contents = Path(sys.argv[1])
executables = [contents / 'MacOS/RCadEngine']
for folder in ('Frameworks', 'PlugIns'):
    for path in (contents / folder).rglob('*'):
        if path.is_file() and not path.is_symlink():
            if path.suffix == '.dylib' or ('.framework' in str(path) and path.suffix == '' and
                                           path.name + '.framework' in path.parts):
                executables.append(path)

def inspect(option, path):
    return subprocess.check_output(['otool', option, str(path)], text=True)

for executable in executables:
    rpaths = re.findall(r'\n\s+path (.+?) \(offset \d+\)', inspect('-l', executable))
    absolute = dict.fromkeys(path for path in rpaths if path.startswith('/') and not path.startswith('/System/'))
    if absolute:
        arguments = [argument for path in absolute for argument in ('-delete_rpath', path)]
        subprocess.run(['install_name_tool', *arguments, str(executable)], check=True)

errors = []
for executable in executables:
    install_names = {line.strip() for line in inspect('-D', executable).splitlines()
                     if line and not line.endswith(':')}
    for line in inspect('-L', executable).splitlines()[1:]:
        if not line.startswith('\t'):
            continue
        reference = line.strip().split(' (compatibility version', 1)[0]
        if reference in install_names or reference.startswith(('/usr/lib/', '/System/Library/')):
            continue
        if reference.startswith('@rpath/'):
            existing = (contents / 'Frameworks' / reference.removeprefix('@rpath/')).exists()
        elif reference.startswith('@loader_path/'):
            existing = (executable.parent / reference.removeprefix('@loader_path/')).exists()
        elif reference.startswith('@executable_path/'):
            existing = (contents / 'MacOS' / reference.removeprefix('@executable_path/')).exists()
        else:
            existing = False
        if not existing:
            errors.append(f'{executable.relative_to(contents)} references {reference}')
if errors:
    raise SystemExit('\n'.join(errors))
