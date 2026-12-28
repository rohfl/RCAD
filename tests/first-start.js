// SPDX-License-Identifier: GPL-3.0-or-later
// Run as the startup script with an empty config directory and the offscreen platform.
var probe = new QTimer(qApp);
probe.timeout.connect(function() {
    var dialog = QApplication.activeModalWidget();
    if (isNull(dialog) || dialog.windowTitle !== "RCad First Start") return;
    probe.stop();

    try {
        var button = dialog.findChild("Icon");
        var expected = new QIcon(RSettings.getApplicationPath() + "/scripts/rcad_icon.png");
        var actualImage = button.icon.pixmap(button.iconSize).toImage();
        var expectedImage = expected.pixmap(button.iconSize).toImage();
        if (actualImage.isNull() || expectedImage.isNull() ||
                actualImage.width() !== expectedImage.width() ||
                actualImage.height() !== expectedImage.height()) {
            throw new Error("The first-run icon did not load at its expected size.");
        }
        for (var y = 0; y < actualImage.height(); y += 8) {
            for (var x = 0; x < actualImage.width(); x += 8) {
                var actual = actualImage.pixelColor(x, y);
                var expectedColor = expectedImage.pixelColor(x, y);
                if (actual.name() !== expectedColor.name() || actual.alpha() !== expectedColor.alpha()) {
                    throw new Error("The first-run icon differs from the RCad artwork.");
                }
            }
        }
        print("RCad first-run icon matches the bundled artwork");
    } catch (error) {
        print(String(error));
    } finally {
        dialog.grab().save(QDir.tempPath() + "/first-start.png", "PNG", -1);
        dialog.accept();
    }
});
probe.start(50);
include("scripts/autostart.js");
