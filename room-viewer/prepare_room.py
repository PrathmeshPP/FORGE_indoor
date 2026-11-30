"""Prepare a self-contained, Y-up GLB room for the static viewer."""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import cv2
import numpy as np

def prepare(path, output):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + size])
    binary = memoryview(raw)[28 + size:]

    def accessor(index):
        a = doc["accessors"][index]
        b = doc["bufferViews"][a["bufferView"]]
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]])
        width = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        return np.ndarray((a["count"], width), dtype=dtype, buffer=binary,
                          offset=b.get("byteOffset", 0) + a.get("byteOffset", 0),
                          strides=(b.get("byteStride", width * dtype.itemsize), dtype.itemsize))

    triangles = []
    def visit(index, parent):
        node = doc["nodes"][index]
        if "matrix" in node:
            local = np.array(node["matrix"]).reshape(4, 4).T
        else:
            local = np.eye(4)
            x, y, z, w = node.get("rotation", [0, 0, 0, 1])
            rotation = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
            local[:3, :3] = rotation @ np.diag(node.get("scale", [1, 1, 1]))
            local[:3, 3] = node.get("translation", [0, 0, 0])
        world = parent @ local
        if "mesh" in node:
            for primitive in doc["meshes"][node["mesh"]]["primitives"]:
                if primitive.get("mode", 4) != 4:
                    continue
                pts = accessor(primitive["attributes"]["POSITION"]) @ world[:3, :3].T + world[:3, 3]
                if "indices" in primitive:
                    pts = pts[accessor(primitive["indices"]).ravel()]
                triangles.append(pts.reshape(-1, 3, 3))
        for child in node.get("children", []):
            visit(child, world)

    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        visit(root, np.eye(4))
    tri = np.concatenate(triangles)
    xyz = tri.reshape(-1, 3)
    # Dominant horizontal surfaces suppress scan fragments below the floor.
    normals = np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])
    horizontal = abs(normals[:, 1]) > .85 * np.linalg.norm(normals, axis=1)
    heights = tri[horizontal, :, 1].mean(axis=1)
    weights, bins = np.histogram(heights, bins=96, weights=abs(normals[horizontal, 1]))
    levels = (bins[:-1]+bins[1:])/2
    midpoint = np.mean(np.quantile(xyz[:, 1], [.03, .97]))
    floor = levels[np.argmax(np.where(levels < midpoint, weights, -1))]
    ceiling = levels[np.argmax(np.where(levels > midpoint, weights, -1))]
    height = ceiling-floor
    cell = height / 96
    origin = xyz[:, [0, 2]].min(axis=0)-cell*4
    width, depth = np.ceil((xyz[:, [0, 2]].max(axis=0)-origin)/cell).astype(int)+5
    grid = (tri[:, :, [0, 2]]-origin)/cell
    y = tri[:, :, 1]
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))

    def slice_at(level):
        mask = np.zeros((depth, width), np.uint8)
        ids = (y.min(axis=1) < level) & (y.max(axis=1) >= level)
        a, ay = grid[ids], y[ids]
        b, by = np.roll(a, -1, axis=1), np.roll(ay, -1, axis=1)
        crosses = (ay < level) != (by < level)
        t = (level-ay[crosses])/(by[crosses]-ay[crosses])
        pairs = np.rint(a[crosses]+(b-a)[crosses]*t[:, None]).astype(np.int32).reshape(-1, 2, 2)
        if len(pairs):
            cv2.polylines(mask, list(pairs), False, 255, 2)
        return cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

    # Select a closed wall loop high above floor-standing furniture.
    candidates = []
    for fraction in [.72, .78, .84, .9]:
        outlines, _ = cv2.findContours(slice_at(floor+height*fraction), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if outlines:
            candidates.append(max(outlines, key=cv2.contourArea))
    contour = max(candidates, key=cv2.contourArea)
    if cv2.contourArea(contour) < width*depth*.07:
        raise ValueError("Could not identify an enclosed room. Check orientation and wall continuity.")
    footprint = np.zeros((depth, width), np.uint8)
    cv2.drawContours(footprint, [contour], -1, 255, -1)
    clearance = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    inside = cv2.erode(footprint, clearance)
    tops = np.zeros_like(inside)
    for band in range(2, 47):
        mask = slice_at(floor+height*band/48)
        contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for c in contours:
            if 12 < cv2.contourArea(c) < .55*cv2.contourArea(contour):
                cv2.drawContours(mask, [c], -1, 255, -1)
        tops[cv2.dilate(mask, clearance) > 0] = int(np.ceil(255*(band+1)/48))
    # Reserve zero for outside and 255 for permanent walls.
    nav = np.where(inside, np.maximum(tops, 1), 0).astype(np.uint8)
    free = ((nav > 0) & (nav < 115)).astype(np.uint8)
    distance = cv2.distanceTransform(free, cv2.DIST_L2, 5)
    if distance.max() < 3:
        raise ValueError("No clear interior spawn found")
    z, x = np.unravel_index(distance.argmax(), distance.shape)
    output.mkdir(parents=True, exist_ok=True)
    # Small static assets also fit hosts with a per-file upload limit.
    parts = []
    for number, offset in enumerate(range(0, len(raw), 8*1024**2)):
        name = f"room-{number}.bin"
        (output/name).write_bytes(raw[offset:offset+8*1024**2])
        parts.append(name)
    (output/"navigation.bin").write_bytes(nav.tobytes())
    data = dict(name=path.stem.replace("_", " ").capitalize(), parts=parts, byteLength=len(raw), sha256=hashlib.sha256(raw).hexdigest(), width=int(width), depth=int(depth),
                cell=cell, origin=origin.tolist(), floor=floor, ceiling=ceiling, triangles=len(tri),
                spawn=[origin[0]+x*cell, floor+height*.55, origin[1]+z*cell])
    (output/"room.json").write_text(json.dumps(data, indent=2))
    print(data)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.model, args.output)
