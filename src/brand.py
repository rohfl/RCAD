# SPDX-License-Identifier: GPL-3.0-or-later
"""Apply RCad branding to a private upstream source tree or app resources."""

import shutil
import sys
from pathlib import Path


def replace(path, changes):
    content = path.read_text()
    for old, new in changes:
        if old not in content:
            if new in content:
                continue
            raise SystemExit(f"Could not apply branding to {path}: {old}")
        content = content.replace(old, new)
    path.write_text(content)


root = Path(sys.argv[2])
project = Path(__file__).resolve().parents[1]

if sys.argv[1] == 'native':
    replace(root / 'src/run/main.cpp', [
        ('setApplicationName("QCAD")', 'setApplicationName("RCad")'),
        ('setOrganizationName("QCAD")', 'setOrganizationName("RCad")'),
        ('setOrganizationDomain("QCAD.org")', 'setOrganizationDomain("rcad.local")'),
        ('setApplicationNameOverride("QCAD3")', 'setApplicationNameOverride("RCad")'),
        ('QString appId = "QCAD";', 'QString appId = "org.rcad.desktop";'),
        ('"QCAD version: "', '"RCad engine version: "'),
    ])
    replace(root / 'src/core/RSettings.cpp', [
        ('setApplicationName("QCAD")', 'setApplicationName("RCad")'),
    ])
elif sys.argv[1] == 'scripts':
    scripts = root / 'scripts'
    replace(scripts / 'autostart.js', [
        ('function main() {\n    var i;', '''function main() {
    qApp.applicationName = "RCad";
    qApp.organizationName = "RCad";
    qApp.organizationDomain = "rcad.local";
    RSettings.setApplicationNameOverride("RCad");
    var i;'''),
        ('RSettings.setApplicationNameOverride("QCAD3");', 'RSettings.setApplicationNameOverride("RCad");'),
        ('RSettings.getBoolValue("Startup/EnableSplashScreen", true)', 'RSettings.getBoolValue("Startup/EnableSplashScreen", false)'),
        ('    setUpDragAndDrop(appWin);', '''    setUpDragAndDrop(appWin);
    include("scripts/RCad/asset-library.js");
    rcadInstallAssetLibrary(appWin);'''),
        ('    // execute scripts given on command line:\n    execScripts(args);', '''    include("scripts/RCad/desktop-mcp.js");
    rcadInstallMcp(appWin);

    // execute scripts given on command line:
    execScripts(args);'''),
        ('QCAD is not started', 'RCad is not started'),
        ('after staring QCAD', 'after starting RCad'),
        ('restarting QCAD', 'restarting RCad'),
        ('behavior when using QCAD', 'behavior when using RCad'),
        ("starts QCAD in German", "starts RCad in German"),
        ("Quits QCAD,", "Quits RCad,"),
        ('scripts/qcad_icon.png', 'scripts/rcad_icon.png'),
    ])
    replace(scripts / 'Help/About/About.js', [
        ('scripts/qcad_icon.png', 'scripts/rcad_icon.png'),
    ])
    replace(scripts / 'Widgets/FirstStart/FirstStart.js', [
        ('    this.widgets = getWidgets(this.dialog);', """    this.widgets = getWidgets(this.dialog);
    this.widgets["Icon"].setIcon(new QIcon(RSettings.getApplicationPath() + "/scripts/rcad_icon.png"));"""),
    ])
    replace(scripts / 'Help/About/AboutInit.js', [
        ('basePath + "/../../qcad_icon.png"', 'RSettings.getApplicationPath() + "/scripts/rcad_icon.png"'),
    ])
    replace(scripts / 'File/NewFile/NewFile.js', [
        ('autoPath("scripts/qcad_icon.png")', 'RSettings.getApplicationPath() + "/scripts/rcad_icon.png"'),
    ])
    about = scripts / 'Help/About/About.js'
    original = about.read_text()
    start = original.index('About.prototype.initAboutApp = ')
    end = original.index('About.prototype.initAboutPlugins = ', start)
    summary = """About.prototype.initAboutApp = function(textBrowser) {
    textBrowser.setHtml("<html>" + this.head
        + "<body><h1>RCad 0.1.1</h1><p>2D drafting with local MCP tools.</p>"
        + "<p>RCad is an open-source fork of QCAD Community Edition."
        + " See the Credits and Licenses tabs for attribution and license details.</p>"
        + "</body></html>");
};

"""
    about.write_text(original[:start] + summary + original[end:])
    for path in [scripts / 'Help/About/AboutDialog.ui', scripts / 'Widgets/FirstStart/FirstStartDialog.ui']:
        replace(path, [('QCAD application icon', 'RCad application icon')])
        path.write_text(path.read_text().replace('qcad_icon.png', 'rcad_icon.png'))
    replace(scripts / 'Edit/AbstractPreferences.js', [('Please restart QCAD', 'Please restart RCad')])
    replace(scripts / 'Misc/MiscIO/DrawFromCSV/DrawFromCSV.js', [
        ('Rounding polylines requires QCAD Professional, ignored.', 'Polyline rounding is unavailable and was skipped.'),
        ('Unsupported QCAD Professional feature.', 'Unsupported spline operation.'),
    ])
    replace(scripts / 'Edit/AppPreferences/LayerCompatibility/PreferencesPage.ui', [
        ('Layer 0 behaves like a regular layer (QCAD)', 'Layer 0 behaves like a regular layer'),
    ])
    replace(scripts / 'Misc/MiscDevelopment/EcmaScriptShell/EcmaScriptShellDialog.ui', [
        ('QCAD Simple API', 'Simple API documentation'),
    ])
    for action in ['CheckForUpdates', 'Website', 'ReportBug', 'ReportTranslationError']:
        (scripts / f'Help/{action}/{action}Init.js').write_text('function init() {}\n')
    (scripts / 'Help/CheckForUpdates/CheckForUpdatesPostInit.js').write_text('function postInit() {}\n')
    for pattern in (root / 'patterns').glob('*/qcad-logo.pat'):
        pattern.unlink()
    for name in ['splashscreen.png', 'splashscreen@2x.png', 'rcad_icon.png', 'qcad_icon.png']:
        shutil.copyfile(project / 'assets/RCad.png', scripts / name)
    if (scripts / 'doc/qcad_icon.png').exists():
        shutil.copyfile(project / 'assets/RCad.png', scripts / 'doc/qcad_icon.png')
    (scripts / 'RCad').mkdir(exist_ok=True)
    for name in ['asset-library.js', 'asset-library.ui', 'desktop-mcp.js', 'drawing.js']:
        shutil.copyfile(project / 'src' / name, scripts / 'RCad' / name)
else:
    raise SystemExit('Expected native or scripts.')
