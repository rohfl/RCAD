# RCad

RCad is a desktop app for 2D drafting and DXF drawings. It is a fork of QCAD Community Edition with a local MCP integration for Codex. The application can inspect layers and geometry, measure lines and circles, add shapes, and move entities in the active drawing. Edits appear in RCad’s undo history.

## Run RCad

| Platform | Application |
| --- | --- |
| Apple Silicon macOS | Open `dist/RCad.app` in Finder. |
| Windows x64 | Extract `dist/RCad-windows-x64.zip` and open `RCad.exe` inside the extracted folder. Keep the other files alongside it. |

Node.js is required for the MCP bridge. The Codex CLI is required to register the bridge from RCad.

1. Choose **MCP → Connect Codex**, then start a new Codex session.
2. Use **Start MCP** and **End MCP** on the toolbar to control whether Codex can access the active drawing.

If the menu cannot locate the Codex executable, register the bridge from a terminal instead. Run the command from the RCad source directory, then click **Start MCP** in the app.

**Windows PowerShell**

```powershell
codex mcp add rcad -- (Get-Command node.exe).Source "$PWD/dist/RCad-windows-x64/rcad-mcp.mjs"
```

**macOS Terminal**

```sh
codex mcp add rcad -- "$(command -v node)" "$PWD/dist/RCad.app/Contents/Resources/rcad-mcp.mjs"
```

Use the actual path to the bridge if you moved the app after building it. The stdio bridge sends requests through a per-user directory, using Local AppData on Windows and a private temporary directory on macOS.

## Build for Windows x64

Install Visual Studio 2022 Build Tools with **Desktop development with C++**, the MSVC x64 toolset and redistributable build files, and a Windows SDK. Install Git, Python 3.12 or later, CMake, and Ninja. Install the **Qt 6.12.1 MSVC 2022 64-bit** kit with Qt 5 Compatibility. The kit includes Qt Tools, which supplies Qt Help and Qt UI Tools. [Qt kit downloads](https://download.qt.io/online/qtsdkrepository/windows_x86/desktop/qt6_6121/qt6_6121_msvc2022_64/qt.qt6.6121.win64_msvc2022_64/)

From an **x64 Native Tools Command Prompt for VS 2022**, run:

```bat
py -3 build-windows.py --qt C:\Qt\6.12.1\msvc2022_64
```

The script fetches the revisions in [upstream.json](upstream.json), builds RCad, and packages `dist\RCad-windows-x64\RCad.exe` and `dist\RCad-windows-x64.zip` with Qt and the Visual C++ runtime DLLs. Use `--checkouts C:\path\to\cad` to build from local copies containing those revisions. The Windows build is unsigned. [Qt deployment documentation](https://doc.qt.io/qt-6.12/windows-deployment.html)

The [Windows x64 workflow](.github/workflows/windows.yml) builds the ZIP, smoke-tests the packaged executable, and uploads it as a CI artifact.

## Build for Apple Silicon macOS

Install the Xcode Command Line Tools and run `brew install cmake ninja qt`. Clone [qcad](https://github.com/qcad/qcad), [qtjsapi](https://github.com/qcad/qtjsapi), and [qcadjsapi](https://github.com/qcad/qcadjsapi) as siblings under `../cad`, then check out the revisions in [upstream.json](upstream.json).

```sh
./build-macos.sh
```

Pass the checkout directory as the first argument if it is elsewhere. The build uses a private source copy under `.build/source` and produces an ad-hoc-signed `dist/RCad.app`.

## Smoke test the packaged app

Use Node.js 22 or later. The smoke test uses a scratch drawing to check MCP start and stop, geometry edits, undo, and DXF save and reopen.

```powershell
node tests/mcp-test.mjs dist/RCad-windows-x64/rcad-mcp.mjs dist/RCad-windows-x64/RCad.exe "$PWD/tests/mcp-desktop.js"
```

```sh
node tests/mcp-test.mjs dist/RCad.app/Contents/Resources/rcad-mcp.mjs dist/RCad.app/Contents/MacOS/RCad "$PWD/tests/mcp-desktop.js"
```

## License and artwork

RCad source changes are licensed under [GPL-3.0-or-later](LICENSE.md). Upstream and third-party materials retain their own notices and licenses. Packaged builds include the project license as `RCad-LICENSE.txt`, alongside upstream attribution and third-party notices.

The [RCad icon](assets/RCad.png) was generated using ImageGen. It depicts a mint drafting monogram on a graphite blueprint grid.
