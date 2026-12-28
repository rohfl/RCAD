# RCad

RCad is a desktop app for 2D drafting and DXF drawings. It is a fork of QCAD Community Edition with a local MCP integration for Codex. The application can inspect layers and geometry, measure lines and circles, add shapes, and move entities in the active drawing. Edits appear in RCad’s undo history.

![RCad on macOS showing a dimensioned motor mounting plate, the layer list, and the MCP toolbar](assets/screenshots/workspace-macos.png)

## Build and run RCad

Clone the repository and run the build for your platform from the project directory.

```sh
git clone https://github.com/rohfl/RCAD.git RCad
cd RCad
```

On both platforms, the build fetches the QCAD source revisions pinned in [upstream.json](upstream.json) into the project's `.build/` directory. The packaged app goes in `dist/`. Git ignores both directories.

### Windows x64

Install Visual Studio 2022 Build Tools with **Desktop development with C++**, the MSVC x64 toolset and redistributable build files, and a Windows SDK. Install Git, Python 3.12 or later, CMake, and Ninja. Install the **Qt 6.12.1 MSVC 2022 64-bit** kit with Qt 5 Compatibility. The kit includes Qt Tools, which supplies Qt Help and Qt UI Tools. [Qt kit downloads](https://download.qt.io/online/qtsdkrepository/windows_x86/desktop/qt6_6121/qt6_6121_msvc2022_64/qt.qt6.6121.win64_msvc2022_64/)

In an **x64 Native Tools Command Prompt for VS 2022**, go to the cloned project and run the build. Substitute your Qt installation path if it differs.

```bat
py -3 build-windows.py --qt C:\Qt\6.12.1\msvc2022_64
```

Open `dist\RCad-windows-x64\RCad.exe` after the build completes. To run the portable ZIP on another Windows x64 machine, extract all of `dist\RCad-windows-x64.zip` and open `RCad.exe` inside its `RCad` folder. Keep the DLLs and resource folders alongside the executable. The Windows build is unsigned.

### Apple Silicon macOS

Install the Xcode Command Line Tools and install CMake, Ninja, and Qt with Homebrew.

```sh
xcode-select --install
brew install cmake ninja qt
```

Build the app and open it in Finder or from Terminal.

```sh
./build-macos.sh && open dist/RCad.app
```

The build produces an ad-hoc-signed `dist/RCad.app`.

On first launch, RCad lets you set the defaults for new drawings.

![RCad first-launch dialog for choosing the language, units, paper size, decimal format, and background color](assets/screenshots/first-start-macos.png)

## Insert library assets

Browse the thumbnails in the **Asset Library** sidebar. If the panel is closed, reopen it with **Library → Browse Assets**.

- **Import Assets** copies DXF and SVG files into **My assets**, where they remain available after you restart RCad.
- **Delete Asset** removes the selected copy from **My assets**. The original file and any blocks already placed in drawings are kept.
- **Link Folder** lets you browse a folder and its subfolders in place.

Select a thumbnail and click **Insert into Drawing**, then click on the canvas to place the block. The insertion toolbar lets you adjust the scale and rotation. Press **Esc** when you finish placing copies.

## Connect Codex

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

Use the actual path to the bridge if you extracted the Windows ZIP or moved the app. The stdio bridge sends requests through a per-user directory, using Local AppData on Windows and a private temporary directory on macOS.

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
