// SPDX-License-Identifier: GPL-3.0-or-later
include("scripts/RCad/drawing.js");

function rcadMcpDirectory() {
    if (RS.getSystemId() === "win") {
        var local = QProcessEnvironment.systemEnvironment().value("LOCALAPPDATA", "");
        return local ? QDir.fromNativeSeparators(local) + "/RCad/mcp-v1" : null;
    }
    return QDir.tempPath().replace(/\/$/, "") + "/rcad-mcp-v1";
}

function rcadInstallMcp(window) {
    var folder = rcadMcpDirectory();
    if (!folder || !new QDir().mkpath(folder)) {
        qWarning("RCad could not create its MCP directory.");
        return;
    }
    var queue = new QDir(folder);
    var timer = new QTimer(window);
    var startedAt = 0;
    var menu = window.menuBar().addMenu("MCP");
    var start = menu.addAction("Start MCP");
    var stop = menu.addAction("End MCP");
    menu.addSeparator();
    var connect = menu.addAction("Connect Codex");

    var toolbar = new QToolBar("MCP", window);
    toolbar.objectName = "RCadMcpToolBar";
    var startButton = new QToolButton(toolbar);
    startButton.objectName = "RCadStartMcpButton";
    startButton.setToolButtonStyle(Qt.ToolButtonTextOnly);
    startButton.setDefaultAction(start);
    toolbar.addWidget(startButton);

    var stopButton = new QToolButton(toolbar);
    stopButton.objectName = "RCadEndMcpButton";
    stopButton.setToolButtonStyle(Qt.ToolButtonTextOnly);
    stopButton.setDefaultAction(stop);
    toolbar.addWidget(stopButton);
    window.addToolBar(Qt.TopToolBarArea, toolbar);

    function setRunning(running) {
        start.enabled = !running;
        stop.enabled = running;
        RSettings.setValue("RCad/EnableMcp", running);
        if (running) {
            if (!timer.isActive()) {
                startedAt = Date.now();
                timer.start(150);
            }
        } else {
            timer.stop();
        }
    }

    start.triggered.connect(function() { setRunning(true); });
    stop.triggered.connect(function() { setRunning(false); });
    connect.triggered.connect(function() {
        rcadConnectCodex(window, connect, function() { setRunning(true); });
    });

    timer.timeout.connect(function() {
        var names = queue.entryList(["*.request"], QDir.Files | QDir.NoSymLinks, QDir.Time);
        for (var i = 0; i < Math.min(names.length, 12); i++) {
            rcadHandleRequest(queue, names[i], window, startedAt);
        }
    });
    setRunning(RSettings.getBoolValue("RCad/EnableMcp", false));
}

function rcadFindExecutable(name, directories) {
    for (var i = 0; i < directories.length; i++) {
        var directory = directories[i].replace(/^"|"$/g, "");
        if (!new QFileInfo(directory).isAbsolute()) continue;
        var file = new QFileInfo(directory + "/" + name);
        if (file.isFile() && file.isExecutable()) return file.absoluteFilePath();
    }
    return null;
}

function rcadConnectCodex(window, connectAction, startMcp) {
    var environment = QProcessEnvironment.systemEnvironment();
    var windows = RS.getSystemId() === "win";
    var separator = windows ? ";" : ":";
    var directories = environment.value("PATH", "").split(separator);
    if (windows) {
        var roaming = environment.value("APPDATA", "");
        if (roaming) {
            var npm = QDir.fromNativeSeparators(roaming) + "/npm/node_modules/@openai/codex";
            directories.push(npm + "/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/codex");
            directories.push(npm + "/vendor/x86_64-pc-windows-msvc/codex");
        }
    } else {
        directories.push(QDir.homePath() + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin");
    }
    var codex = rcadFindExecutable(windows ? "codex.exe" : "codex", directories);
    var node = rcadFindExecutable(windows ? "node.exe" : "node", directories);
    var bridge = RSettings.getApplicationPath() + "/rcad-mcp.mjs";
    if (codex === null || node === null || !new QFileInfo(bridge).isFile()) {
        window.handleUserWarning("Connecting Codex requires the Codex CLI and Node.js.");
        return;
    }
    environment.insert("PATH", directories.join(separator));

    var process = new QProcess(window);
    process.setProcessEnvironment(environment);
    connectAction.enabled = false;
    process.errorOccurred.connect(function(error) {
        if (error !== QProcess.FailedToStart) return;
        connectAction.enabled = true;
        window.handleUserWarning("RCad could not start the Codex CLI.");
        process.deleteLater();
    });
    process.finished.connect(function(exitCode) {
        connectAction.enabled = true;
        if (exitCode === 0) {
            startMcp();
            window.handleUserMessage("RCad is registered. Open a new Codex session to load its tools.");
        } else {
            window.handleUserWarning("Codex setup failed. " + process.readAllStandardError());
        }
        process.deleteLater();
    });
    process.start(codex, ["mcp", "add", "rcad", "--", node, bridge]);
}

function rcadHandleRequest(queue, name, window, startedAt) {
    if (!/^[0-9a-f-]{36}\.request$/.test(name)) return;

    var input = new QFile(queue.filePath(name));
    if (!input.open(QIODevice.ReadOnly)) return;
    var stream = new QTextStream(input);
    var raw = stream.read(65537);
    input.close();

    // Removing a request before applying it lets only one application instance claim it.
    if (!input.remove()) return;

    var reply;
    try {
        if (raw.length > 65536) return;
        var request = JSON.parse(raw);
        var now = Date.now();
        if (!Number.isFinite(request.expires) || request.expires < now || request.expires > now + 15000) return;
        // Earlier versions of the bridge supplied only the deadline.
        var queuedAt = Number.isFinite(request.queuedAt) ? request.queuedAt : request.expires - 4500;
        if (queuedAt < startedAt) {
            throw new Error("This request was queued before MCP started. Send it again.");
        }
        reply = {ok: true, data: rcadDrawingRequest(window.getDocumentInterface(), request)};
    } catch (error) {
        reply = {ok: false, message: String(error)};
    }
    var base = name.slice(0, -8);
    var output = new QFile(queue.filePath(base + ".writing"));
    if (output.open(QIODevice.WriteOnly | QIODevice.Truncate)) {
        var writer = new QTextStream(output);
        writer.writeString(JSON.stringify(reply));
        writer.flush();
        output.close();
        if (!output.rename(queue.filePath(base + ".reply"))) output.remove();
    }
}
