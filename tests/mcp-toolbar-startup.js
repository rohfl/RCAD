// SPDX-License-Identifier: GPL-3.0-or-later
// Run in offscreen mode with an isolated configuration and temp directory.
var window = RMainWindowQt.getMainWindow();
var toolbar = window.findChild("RCadMcpToolBar");
var start = toolbar.findChild("RCadStartMcpButton");
var stop = toolbar.findChild("RCadEndMcpButton");
var temp = QDir.tempPath();
var wasRunning = new QFileInfo(temp + "/expect-running").exists();

window.show();
QCoreApplication.processEvents();
if (!toolbar.visible || !start.visible || !stop.visible ||
        start.text !== "Start MCP" || stop.text !== "End MCP") {
    throw new Error("Both MCP toolbar buttons must be visible.");
}
if (start.enabled === wasRunning || stop.enabled !== wasRunning) {
    throw new Error("The toolbar did not restore the expected MCP state.");
}
toolbar.grab().save(temp + "/toolbar-" + (wasRunning ? "running" : "stopped") + ".png", "PNG", -1);

(wasRunning ? stop : start).click();
if (start.enabled !== wasRunning || stop.enabled === wasRunning) {
    throw new Error("The buttons did not switch to the expected state.");
}
RSettings.getQSettings().sync();
print("MCP toolbar restored and switched state");
