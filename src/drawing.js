// SPDX-License-Identifier: GPL-3.0-or-later
/* RCad tools run on the CAD application's UI thread. */

function rcadNumber(value, label) {
    if (typeof value !== "number" || !isFinite(value) || Math.abs(value) > 1e12) {
        throw new Error(label + " must be a finite number between -1e12 and 1e12.");
    }
    return value;
}

function rcadPoint(value, label) {
    if (!Array.isArray(value) || value.length !== 2) {
        throw new Error(label + " must be an array of two numbers.");
    }
    return new RVector(rcadNumber(value[0], label), rcadNumber(value[1], label));
}

function rcadXY(vector) {
    return [vector.x, vector.y];
}

function rcadEntity(entity) {
    var result = {id: entity.getId(), layer: entity.getLayerName(), entityType: entity.getType()};
    var bounds = entity.getBoundingBox();
    if (bounds.isValid()) {
        result.bounds = {min: rcadXY(bounds.getMinimum()), max: rcadXY(bounds.getMaximum())};
    }
    if (entity.getType() === RS.EntityLine) {
        result.type = "line";
        result.start = rcadXY(entity.getStartPoint());
        result.end = rcadXY(entity.getEndPoint());
        result.length = entity.getLength();
    } else if (entity.getType() === RS.EntityCircle) {
        result.type = "circle";
        result.center = rcadXY(entity.getCenter());
        result.radius = entity.getRadius();
        result.length = entity.getLength();
    }
    return result;
}

function rcadDrawingRequest(di, request) {
    if (isNull(di)) {
        throw new Error("Open a drawing in RCad first.");
    }
    var doc = di.getDocument();
    var args = request.arguments || {};
    if (request.name === "drawing_info") {
        var layers = doc.queryAllLayers().map(function(id) {
            return doc.getLayerName(id);
        });
        return {fileName: new QFileInfo(doc.getFileName()).fileName(), unitCode: doc.getUnit(),
            entityCount: doc.queryAllEntities().length, layers: layers.sort()};
    }
    if (request.name === "list_entities") {
        var afterId = args.afterId === undefined ? -1 : args.afterId;
        var limit = args.limit === undefined ? 50 : args.limit;
        if (!Number.isSafeInteger(afterId) || afterId < -1 ||
                !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
            throw new Error("Use afterId >= -1 and a limit between 1 and 200.");
        }
        var ids = doc.queryAllEntities().filter(function(id) {
            return id > afterId;
        }).sort(function(a, b) { return a - b; });
        return {entities: ids.slice(0, limit).map(function(id) {
            return rcadEntity(doc.queryEntity(id));
        }), nextAfterId: ids.length > limit ? ids[limit - 1] : null};
    }

    if (request.name === "move_entity") {
        if (!Number.isSafeInteger(args.id) || args.id < 0 || !doc.queryAllEntities().includes(args.id)) {
            throw new Error("Use the ID of an entity in the active drawing block.");
        }
        var original = doc.queryEntity(args.id);
        rcadRequireEditableLayer(doc.queryLayer(original.getLayerId()));
        var delta = rcadPoint(args.offset, "offset");
        if (delta.getMagnitude() <= 1e-9 || !original.move(delta)) {
            throw new Error("RCad could not move the entity by that offset.");
        }
        var move = new RModifyObjectOperation(original);
        move.setText("MCP: Move Entity");
        if (di.applyOperation(move).isFailed()) {
            throw new Error("RCad rejected the move.");
        }
        return rcadEntity(doc.queryEntity(args.id));
    }

    if (request.name !== "add_line" && request.name !== "add_circle") {
        throw new Error("Unknown RCad tool.");
    }
    rcadRequireEditableLayer(doc.queryLayer(doc.getCurrentLayerId()));
    var entity;
    if (request.name === "add_line") {
        var start = rcadPoint(args.start, "start");
        var end = rcadPoint(args.end, "end");
        if (start.getDistanceTo(end) <= 1e-9) {
            throw new Error("The line endpoints must be distinct.");
        }
        entity = new RLineEntity(doc, new RLineData(start, end));
    } else {
        var center = rcadPoint(args.center, "center");
        var radius = rcadNumber(args.radius, "radius");
        if (radius <= 1e-9) {
            throw new Error("The radius must be greater than 1e-9.");
        }
        entity = new RCircleEntity(doc, new RCircleData(center, radius));
    }
    var type = entity.getType();
    var operation = new RAddObjectOperation(entity, request.name === "add_line" ? "MCP: Add Line" : "MCP: Add Circle");
    var transaction = di.applyOperation(operation);
    if (transaction.isFailed()) {
        throw new Error("RCad rejected the drawing operation.");
    }
    var ids = transaction.getAffectedObjects();
    for (var i = 0; i < ids.length; i++) {
        var created = doc.queryEntity(ids[i]);
        if (!isNull(created) && created.getType() === type) {
            return rcadEntity(created);
        }
    }
    throw new Error("RCad did not report the new entity. Inspect the drawing before retrying.");
}


function rcadRequireEditableLayer(layer) {
    if (isNull(layer) || layer.isLocked() || layer.isFrozen() || layer.isOff()) {
        throw new Error("The entity must be on a visible and unlocked layer.");
    }
}
