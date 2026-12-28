# SPDX-License-Identifier: GPL-3.0-or-later
"""Build and package RCad with the x64 MSVC developer environment."""

import argparse
import json
import os
from pathlib import Path
import platform
import shutil
import stat
import subprocess
import sys
import tempfile
from zipfile import ZipFile


PROJECT = Path(__file__).resolve().parent
REVISIONS = json.loads((PROJECT / "upstream.json").read_text(encoding="utf-8"))
RESOURCE_DIRS = ("scripts", "fonts", "patterns", "linetypes", "libraries", "themes", "ts")
LICENSE_FILES = (
    "LICENSE.txt", "gpl-3.0.txt", "gpl-3.0-exceptions.txt", "lgpl.txt", "cc-by-3.0.txt",
)


def run(*args, env=None):
    subprocess.run([str(arg) for arg in args], check=True, env=env)


def stage_sources(destination, checkouts):
    destination.mkdir(parents=True, exist_ok=True)
    for name, revision in REVISIONS.items():
        source = destination / name
        marker = source / ".rcad-revision"
        if marker.is_file() and marker.read_text().strip() == revision:
            continue
        if source.exists():
            raise RuntimeError(f"Move {source} aside before staging a different source revision.")
        if checkouts:
            repo = checkouts / name
        else:
            repo = destination.parent / "upstream" / name
            repo.mkdir(parents=True, exist_ok=True)
            if not (repo / ".git").is_dir():
                run("git", "-C", repo, "init", "--quiet")
            run("git", "-C", repo, "fetch", "--quiet", "--depth", "1",
                f"https://github.com/qcad/{name}.git", revision)
        with tempfile.TemporaryDirectory(dir=destination) as staging:
            temporary = Path(staging)
            archive = temporary / "source.zip"
            unpacked = temporary / name
            unpacked.mkdir()
            run("git", "-C", repo, "archive", "--format=zip", "-o", archive, revision)
            links = {}
            with ZipFile(archive) as files:
                for entry in files.infolist():
                    if stat.S_ISLNK(entry.external_attr >> 16):
                        links[entry.filename] = files.read(entry).decode()
                    else:
                        files.extract(entry, unpacked)
            (unpacked / ".rcad-links.json").write_text(json.dumps(links), encoding="utf-8")
            (unpacked / marker.name).write_text(revision + "\n", encoding="utf-8")
            unpacked.rename(source)

    # Materialize in-tree links without requiring Windows symlink privileges.
    for name in REVISIONS:
        source = destination / name
        links = json.loads((source / ".rcad-links.json").read_text(encoding="utf-8"))
        for relative, link in links.items():
            location = source / relative
            target = (location.parent / link).resolve()
            if target.is_relative_to(destination) and target.is_file() and not location.exists():
                shutil.copyfile(target, location)


def brand_windows(source):
    run(sys.executable, PROJECT / "src/brand.py", "native", source)
    resource = source / "src/run/qcad.rc"
    original = resource.read_text(encoding="utf-8")
    resource.write_text(original.replace('"qcad.exe"', '"RCad.exe"'), encoding="utf-8")
    for icon in ("qcad.ico", "qcaddoc.ico"):
        shutil.copyfile(PROJECT / "assets/RCad.ico", resource.with_name(icon))
    shared = source / "shared.rc"
    original = shared.read_text(encoding="utf-8")
    branded = original.replace('"QCAD"', '"RCad"').replace('"RibbonSoft, GmbH"', '"RCad Project"')
    branded = branded.replace("R_QCAD_VERSION_MAJOR,R_QCAD_VERSION_MINOR,R_QCAD_VERSION_REV,R_QCAD_VERSION_BUILD",
                              "0,1,1,0").replace("R_QCAD_VERSION_STRING", '"0.1.1"')
    shared.write_text(branded, encoding="utf-8")


def copy_resources(source, destination):
    for directory in RESOURCE_DIRS:
        shutil.copytree(source / directory, destination / directory, ignore_dangling_symlinks=True)
    # This optional manual link in the public source points to a private upstream file.
    (destination / "scripts/Tools/MergeDrawings/doc/mergedrawings.usage").unlink(missing_ok=True)
    for name in LICENSE_FILES:
        shutil.copyfile(source / name, destination / name)
    run(sys.executable, PROJECT / "src/brand.py", "scripts", destination)
    shutil.copyfile(PROJECT / "LICENSE.md", destination / "RCad-LICENSE.txt")
    shutil.copyfile(PROJECT / "src/mcp.mjs", destination / "rcad-mcp.mjs")
    attribution = "\n".join(f"{name} https://github.com/qcad/{name}/tree/{rev}"
                            for name, rev in REVISIONS.items())
    (destination / "Attribution.txt").write_text(
        "RCad is a fork of QCAD Community Edition.\n"
        "RCad code is licensed under GPL-3.0-or-later. See RCad-LICENSE.txt.\n"
        "Upstream and third-party notices are described in LICENSE.txt.\n\n"
        f"{attribution}\n", encoding="utf-8"
    )


def package(source, qt, redist, output, env):
    with tempfile.TemporaryDirectory(dir=output.parent) as staging:
        staging = Path(staging)
        app = staging / "RCad"
        plugins = app / "plugins"
        (plugins / "designer").mkdir(parents=True)
        copy_resources(source, app)
        executable = app / "RCad.exe"
        shutil.copyfile(source / "release/qcad.exe", executable)
        for library in (source / "release").glob("*.dll"):
            shutil.copyfile(library, app / library.name)
        (app / "qtjsapi.dll").stat()
        for name in ("qcaddxf.dll", "qcadscripts.dll", "qcadjsapi.dll", "designer/qcadcustomwidgets.dll"):
            shutil.copyfile(source / "plugins" / name, plugins / name)

        # Include dynamically loaded scripting and Designer plugins in Qt's dependency scan.
        binaries = [executable, app / "qtjsapi.dll", *plugins.rglob("*.dll")]
        run(qt / "bin/windeployqt.exe", "--release", "--no-compiler-runtime",
            "--dir", app, "--plugindir", plugins, *binaries, env=env)
        (plugins / "platforms/qwindows.dll").stat()
        # The packaged smoke test runs with the offscreen platform plugin.
        shutil.copyfile(qt / "plugins/platforms/qoffscreen.dll", plugins / "platforms/qoffscreen.dll")
        for library in redist.glob("*.dll"):
            shutil.copyfile(library, app / library.name)
        (app / "vcruntime140.dll").stat()
        (app / "qt.conf").write_text("[Paths]\nPrefix = .\nPlugins = plugins\n", encoding="ascii")

        archive = Path(shutil.make_archive(str(staging / "RCad-windows-x64"), "zip", staging, "RCad"))
        previous = staging / "previous"
        if output.exists():
            output.rename(previous)
        try:
            app.rename(output)
        except OSError:
            if previous.exists():
                previous.rename(output)
            raise
        archive.replace(output.with_suffix(".zip"))
    print(f"Executable: {output / 'RCad.exe'}")
    print(f"Archive: {output.with_suffix('.zip')}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qt", type=Path, default=os.environ.get("QT_ROOT_DIR"),
                        help="Path to the Qt 6.12 MSVC x64 kit (default: QT_ROOT_DIR)")
    parser.add_argument("--checkouts", type=Path,
                        help="Directory with the three pinned upstream checkouts. Otherwise Git fetches them.")
    parser.add_argument("--build-dir", type=Path, default=PROJECT / ".build/windows")
    parser.add_argument("--jobs", type=int, default=min(os.cpu_count() or 2, 6))
    args = parser.parse_args()
    if (sys.platform != "win32" or platform.machine().lower() not in {"amd64", "x86_64"}
            or os.environ.get("VSCMD_ARG_TGT_ARCH", "").lower() != "x64" or not shutil.which("cl.exe")):
        parser.error("Run on x64 Windows from an x64 Native Tools Command Prompt for Visual Studio.")
    if args.qt is None or not (args.qt / "bin/windeployqt.exe").is_file():
        parser.error("Pass --qt with the path to the Qt MSVC x64 kit.")
    if args.jobs < 1:
        parser.error("--jobs must be at least 1.")
    for tool in ("cmake", "ninja", "git"):
        if not shutil.which(tool):
            parser.error(f"Missing {tool} on PATH.")
    redist_root = os.environ.get("VCToolsRedistDir")
    redist = next((p for p in (Path(redist_root) / "x64").glob("Microsoft.VC*.CRT")
                   if (p / "vcruntime140.dll").is_file()), None) if redist_root else None
    if redist is None:
        parser.error("Install the x64 Visual C++ redistributable build files with the MSVC toolset.")

    qt = args.qt.resolve()
    env = {**os.environ, "PATH": str(qt / "bin") + os.pathsep + os.environ["PATH"]}
    build = args.build_dir.resolve()
    sources = build / "source"
    stage_sources(sources, args.checkouts.resolve() if args.checkouts else None)
    brand_windows(sources / "qcad")
    for name in REVISIONS:
        project = sources / name
        build_tree = build / name
        run("cmake", "-S", project, "-B", build_tree, "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release",
            f"-DCMAKE_PREFIX_PATH={qt}", "-DBUILD_QT6=ON", "-DCMAKE_DISABLE_FIND_PACKAGE_Qt6Location=ON", env=env)
        targets = ("--target", "qcad", "qcaddxf", "qcadscripts", "qcadcustomwidgets") if name == "qcad" else ()
        run("cmake", "--build", build_tree, "--parallel", args.jobs, *targets, env=env)

    output = PROJECT / "dist/RCad-windows-x64"
    output.parent.mkdir(exist_ok=True)
    package(sources / "qcad", qt, redist, output, env)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from error
