// SPDX-License-Identifier: GPL-3.0-or-later

function rcadLibraryAssets(path) {
    var folder = new QDir(path);
    var files = new QDirIterator(path, ["*.dxf", "*.svg"], QDir.Files | QDir.Readable,
        QDirIterator.Subdirectories);
    var assets = [];
    while (files.hasNext()) {
        var file = new QFileInfo(files.next());
        assets.push({
            name: file.completeBaseName(),
            relativePath: folder.relativeFilePath(file.absoluteFilePath()),
            path: file.absoluteFilePath()
        });
    }
    return assets.sort(function(a, b) { return a.relativePath.localeCompare(b.relativePath); });
}

function rcadAssetThumbnail(path) {
    var doc = new RDocument(new RMemoryStorage(), new RSpatialIndexSimple());
    var di = new RDocumentInterface(doc);
    di.setNotifyListeners(false);
    try {
        if (di.importFile(path, "", false) !== RDocumentInterface.IoErrorNoError ||
                doc.queryAllEntities().length === 0) return null;

        // The interface owns the preview scene and its temporary drawing.
        var scene = new RGraphicsSceneQt(di);
        var image = renderBitmapImage(doc, scene, {
            width: 112, height: 76, margin: 8, noWeightMargin: true,
            backgroundColor: new RColor("#18212b"), colorCorrection: true
        });
        return image && !image.isNull() ? new QIcon(QPixmap.fromImage(image)) : null;
    } finally {
        destr(di);
    }
}

function rcadCopyLibraryAsset(path, folder) {
    var file = new QFileInfo(path);
    if (!file.isFile() || !/^(dxf|svg)$/i.test(file.suffix())) return "";

    var destination = folder.filePath(file.fileName());
    for (var number = 2; new QFileInfo(destination).exists(); ++number) {
        destination = folder.filePath(file.completeBaseName() + " (" + number + ")." + file.suffix());
    }
    return QFile.copy(file.absoluteFilePath(), destination) ? destination : "";
}

function rcadInstallAssetLibrary(window) {
    var dock = new RDockWidget("Asset Library", window);
    dock.objectName = "RCadAssetLibraryDock";
    var panel = WidgetFactory.createWidget(RSettings.getApplicationPath() + "/scripts/RCad",
        "asset-library.ui", dock);
    if (isNull(panel)) {
        dock.deleteLater();
        return;
    }
    dock.setWidget(panel);
    window.addDockWidget(Qt.LeftDockWidgetArea, dock);

    var menu = window.menuBar().addMenu("Library");
    var browse = menu.addAction("Browse Assets…");
    browse.objectName = "RCadBrowseAssets";
    browse.triggered.connect(function() {
        dock.show();
        dock.raise();
        panel.findChild("RCadAssetSearch").setFocus();
    });

    var bundled = RSettings.getApplicationPath() + "/libraries/default";
    var personal = RSettings.getPath() + "/Asset Library";
    var folderSetting = "RCad/AssetLibraryFolder";
    var sourceSetting = "RCad/AssetLibrarySource";
    var linked = RSettings.getStringValue(folderSetting, "");
    var assets = [];
    var visibleAssets = [];

    var source = panel.findChild("RCadAssetSource");
    source.addItem("Bundled assets", "bundled");
    source.addItem("My assets", "personal");
    if (linked) source.addItem("Linked folder", "linked");
    var savedSource = source.findData(RSettings.getStringValue(sourceSetting, "bundled"));
    if (savedSource >= 0) source.currentIndex = savedSource;
    var search = panel.findChild("RCadAssetSearch");
    var list = panel.findChild("RCadAssetList");
    var status = panel.findChild("RCadAssetStatus");
    var insert = panel.findChild("RCadInsertAsset");
    var remove = panel.findChild("RCadDeleteAsset");
    var thumbnailTimer = new QTimer(dock);
    thumbnailTimer.setSingleShot(true);

    function folderPath() {
        var kind = source.currentData;
        if (kind === "bundled") return bundled;
        return kind === "personal" ? personal : linked;
    }

    function selectedAsset() {
        return visibleAssets[list.currentRow];
    }

    function updateSelection() {
        var selected = Boolean(selectedAsset());
        insert.enabled = selected && !isNull(window.getDocumentInterface());
        remove.enabled = selected && source.currentData === "personal";
    }

    function scheduleThumbnails() {
        if (dock.visible && !thumbnailTimer.isActive()) thumbnailTimer.start(15);
    }

    thumbnailTimer.timeout.connect(function() {
        if (!dock.visible) return;
        var viewport = list.viewport();
        var bounds = new QRect(0, 0, viewport.width, viewport.height);
        for (var i = 0; i < visibleAssets.length; i++) {
            var asset = visibleAssets[i];
            var item = list.item(i);
            if (asset.icon !== undefined || !list.visualItemRect(item).intersects(bounds)) continue;

            try {
                include("scripts/File/BitmapExport/BitmapExportWorker.js");
                asset.icon = rcadAssetThumbnail(asset.path);
            } catch (error) {
                asset.icon = null;
                qWarning("Could not preview asset " + asset.path + ": " + error);
            }
            if (asset.icon) item.setIcon(asset.icon);
            else item.setToolTip(asset.relativePath + "\nPreview unavailable");
            scheduleThumbnails();
            return;
        }
    });

    function filterAssets() {
        var query = search.text.trim().toLowerCase();
        list.clear();
        visibleAssets = assets.filter(function(asset) {
            return asset.relativePath.toLowerCase().indexOf(query) !== -1;
        });
        visibleAssets.forEach(function(asset) {
            var item = new QListWidgetItem(asset.name, list);
            item.setSizeHint(new QSize(112, 104));
            item.setToolTip(asset.icon === null ? asset.relativePath + "\nPreview unavailable" : asset.relativePath);
            if (asset.icon) item.setIcon(asset.icon);
        });

        status.text = visibleAssets.length ? "" :
            assets.length ? "No assets match your search." :
            source.currentData === "personal" ? "Use Import Assets to add DXF or SVG files." :
            !new QDir(folderPath()).exists() ? "The library folder is unavailable." :
            "This folder has no DXF or SVG assets.";
        status.visible = status.text.length > 0;
        updateSelection();
        scheduleThumbnails();
    }

    function loadSource() {
        source.toolTip = source.currentData === "bundled" ? "" : QDir.toNativeSeparators(folderPath());
        assets = rcadLibraryAssets(folderPath());
        filterAssets();
    }

    function selectSource(kind) {
        var index = source.findData(kind);
        if (source.currentIndex === index) loadSource();
        else source.currentIndex = index;
    }

    panel.findChild("RCadChooseAssetFolder").clicked.connect(function() {
        var path = QFileDialog.getExistingDirectory(dock, "Link Asset Folder", linked || QDir.homePath());
        if (!path) return;
        linked = QDir.fromNativeSeparators(path);
        RSettings.setValue(folderSetting, linked);
        if (source.findData("linked") < 0) source.addItem("Linked folder", "linked");
        selectSource("linked");
    });

    panel.findChild("RCadImportAssets").clicked.connect(function() {
        var paths = QFileDialog.getOpenFileNames(dock, "Import Assets", QDir.homePath(),
            "CAD assets (*.dxf *.svg *.DXF *.SVG)");
        if (!paths.length) return;
        if (!new QDir().mkpath(personal)) {
            window.handleUserWarning("RCad could not create your asset library.");
            return;
        }

        var folder = new QDir(personal);
        var added = [];
        var failed = [];
        paths.forEach(function(path) {
            var destination = rcadCopyLibraryAsset(path, folder);
            if (destination) added.push(destination);
            else failed.push(new QFileInfo(path).fileName());
        });
        if (added.length) {
            search.clear();
            selectSource("personal");
            list.currentRow = visibleAssets.findIndex(function(asset) { return asset.path === added[0]; });
        }
        if (failed.length) window.handleUserWarning("Could not import: " + failed.join(", "));
    });

    remove.clicked.connect(function() {
        var asset = selectedAsset();
        if (!asset || source.currentData !== "personal") return;
        var buttons = QMessageBox.Yes | QMessageBox.Cancel;
        if (QMessageBox.question(dock, "Delete Asset",
                "Remove the library copy of “" + asset.relativePath + "”?", buttons,
                QMessageBox.Cancel) !== QMessageBox.Yes) return;
        if (!QFile.remove(asset.path)) window.handleUserWarning("Could not delete: " + asset.relativePath);
        loadSource();
    });

    insert.clicked.connect(function() {
        var asset = selectedAsset();
        if (!asset || isNull(window.getDocumentInterface())) return;
        var file = new QFileInfo(asset.path);
        if (!file.isFile() || !file.isReadable()) {
            loadSource();
            window.handleUserWarning("That asset is no longer accessible.");
            return;
        }
        var action = RGuiAction.getByScriptFile("scripts/Block/InsertBlockItem/InsertBlockItem.js");
        action.setData(QUrl.fromLocalFile(asset.path));
        action.slotTrigger();
        var view = EAction.getGraphicsView();
        if (!isNull(view)) view.giveFocus();
    });

    source.currentIndexChanged.connect(function() {
        RSettings.setValue(sourceSetting, source.currentData);
        loadSource();
    });
    search.textChanged.connect(filterAssets);
    list.currentRowChanged.connect(updateSelection);
    list.itemActivated.connect(function() { if (insert.enabled) insert.click(); });
    list.verticalScrollBar().valueChanged.connect(scheduleThumbnails);
    list.verticalScrollBar().rangeChanged.connect(scheduleThumbnails);
    dock.visibilityChanged.connect(scheduleThumbnails);
    window.getMdiArea().subWindowActivated.connect(updateSelection);
    loadSource();
}
