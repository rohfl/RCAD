// SPDX-License-Identifier: GPL-3.0-or-later
if (qApp.applicationName !== "RCad") {
    throw new Error("RCad did not load its branded startup scripts.");
}
var window = RMainWindowQt.getMainWindow();
var directory = rcadMcpDirectory() + "/";
var manual = new QFileInfo(directory + "smoke-manual-start").exists();
var menuBar = window.menuBar();
var menus = menuBar.actions();
for (var i = 0; i < menus.length; i++) {
    if (!manual && menus[i].text === "MCP") {
        var connect = menus[i].menu().actions().filter(function(action) {
            return action.text === "Connect Codex";
        })[0];
        connect.trigger();
    }
}
var toolbar = window.findChild("RCadMcpToolBar");
var start = toolbar.findChild("RCadStartMcpButton");
var stop = toolbar.findChild("RCadEndMcpButton");
if (!toolbar.visible && !window.isHidden()) throw new Error("The MCP toolbar is hidden.");
if (start.text !== "Start MCP" || stop.text !== "End MCP") {
    throw new Error("The MCP toolbar controls are missing.");
}
if (manual) start.click();
function marker(name) {
    var f = new QFile(directory + name);
    f.open(QIODevice.WriteOnly);
    f.close();
}
var ready = false;
var watch = new QTimer(window);
watch.timeout.connect(function() {
    if (!ready && stop.enabled) {
        marker("smoke-ready");
        ready = true;
    }
    var toggle = new QFile(directory + "smoke-stop");
    if (toggle.exists() && toggle.remove()) {
        stop.click();
        if (start.enabled && !stop.enabled) marker("smoke-stopped");
    }
    toggle = new QFile(directory + "smoke-start");
    if (toggle.exists() && toggle.remove()) {
        start.click();
        if (!start.enabled && stop.enabled) marker("smoke-started");
    }
    var request = new QFile(directory + "smoke-undo");
    if (request.exists() && request.remove()) {
        window.getDocumentInterface().undo();
        marker("smoke-undone");
    }
    var save = new QFile(directory + "smoke-save");
    if (save.exists() && save.remove()) {
        var path = directory + "smoke.dxf";
        var di = window.getDocumentInterface();
        if (!di.exportFile(path, "R15 [2000/LT2000] DXF Drawing [dxflib] (*.dxf)", false)) {
            marker("smoke-save-failed");
            return;
        }
        var reopened = new RDocument(new RMemoryStorage(), new RSpatialIndexSimple());
        var reopenedInterface = new RDocumentInterface(reopened);
        if (reopenedInterface.importFile(path) !== RDocumentInterface.IoErrorNoError ||
                reopened.queryAllEntities().length !== 2) {
            marker("smoke-save-failed");
            return;
        }
        marker("smoke-saved");
    }
});
watch.start(75);
