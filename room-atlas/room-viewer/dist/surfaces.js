'use strict';

// Query whole camera movements against the mesh. A swept sphere can touch a
// face, an edge or a vertex even when both endpoints are in free space.
function buildSurfaceIndex(root, bounds) {
  const cell = 0.65;
  const width = Math.ceil((bounds.max.x - bounds.min.x) / cell) + 1;
  const depth = Math.ceil((bounds.max.z - bounds.min.z) / cell) + 1;
  const col = x => Math.max(0, Math.min(width - 1, Math.floor((x - bounds.min.x) / cell)));
  const row = z => Math.max(0, Math.min(depth - 1, Math.floor((z - bounds.min.z) / cell)));
  const buckets = new Map();
  function insert(shape, minX, maxX, minZ, maxZ) {
    for (let z = row(minZ); z <= row(maxZ); z++) {
      for (let x = col(minX); x <= col(maxX); x++) {
        const key = z * width + x;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(shape);
      }
    }
  }

  let hasMesh = false;
  root.traverse(node => {
    const geometry = node.geometry;
    const pos = geometry?.attributes.position;
    if (!pos || (!node.isMesh && !node.isPoints)) return;
    if (node.isPoints) {
      for (let i = 0; i < pos.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
        insert({point, low: point.y, high: point.y}, point.x, point.x, point.z, point.z);
      }
      return;
    }
    const index = geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const triangle = new THREE.Triangle();
      [triangle.a,triangle.b,triangle.c].forEach((v,k) =>
        v.fromBufferAttribute(pos, index ? index.getX(i+k) : i+k).applyMatrix4(node.matrixWorld));
      const {a,b,c} = triangle;
      insert({triangle, low: Math.min(a.y,b.y,c.y), high: Math.max(a.y,b.y,c.y)},
        Math.min(a.x,b.x,c.x), Math.max(a.x,b.x,c.x), Math.min(a.z,b.z,c.z), Math.max(a.z,b.z,c.z));
      hasMesh = true;
    }
  });

  const ray = new THREE.Ray(), nearest = new THREE.Vector3();
  const edge = new THREE.Vector3(), offset = new THREE.Vector3();
  const clamp = x => Math.min(1, Math.max(0, x));
  // Closest pair on two finite segments (s and t are clamped parameters).
  function edgeDistanceSq(start, delta, len2, a, b) {
    edge.subVectors(b,a);
    offset.subVectors(start,a);
    const e = edge.lengthSq(), f = edge.dot(offset), c = delta.dot(offset), d = delta.dot(edge);
    let s = 0, t = 0;
    if (e < 1e-18) s = clamp(-c / len2);
    else {
      const det = len2 * e - d * d;
      if (det > 1e-14 * len2 * e) s = clamp((d * f - c * e) / det);
      t = (d * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / len2); }
      if (t > 1) { t = 1; s = clamp((d - c) / len2); }
    }
    return offset.addScaledVector(delta,s).addScaledVector(edge,-t).lengthSq();
  }

  let serial = 0;
  const delta = new THREE.Vector3();
  function intersects(start, end, radius) {
    const low = Math.min(start.y,end.y)-radius, high = Math.max(start.y,end.y)+radius;
    const xMin=col(Math.min(start.x,end.x)-radius), xMax=col(Math.max(start.x,end.x)+radius);
    const zMin=row(Math.min(start.z,end.z)-radius), zMax=row(Math.max(start.z,end.z)+radius);
    const len2=delta.subVectors(end,start).lengthSq(), r2=radius*radius;
    if (len2) ray.set(start, nearest.copy(delta).normalize());
    serial++;
    for (let z=zMin; z<=zMax; z++) for (let x=xMin; x<=xMax; x++) {
      const shapes=buckets.get(z*width+x);
      if (!shapes) continue;
      for (const shape of shapes) {
        if (shape.low>high || shape.high<low || shape.seen===serial) continue;
        shape.seen=serial;
        if (shape.point) {
          const t=len2 ? clamp(offset.subVectors(shape.point,start).dot(delta)/len2) : 0;
          if (nearest.copy(start).addScaledVector(delta,t).distanceToSquared(shape.point)<=r2) return true;
          continue;
        }
        const tri=shape.triangle;
        tri.closestPointToPoint(start,nearest);
        if (nearest.distanceToSquared(start)<=r2) return true;
        if (!len2) continue;
        tri.closestPointToPoint(end,nearest);
        if (nearest.distanceToSquared(end)<=r2) return true;
        if (ray.intersectTriangle(tri.a,tri.b,tri.c,false,nearest) && nearest.distanceToSquared(start)<=len2) return true;
        if (edgeDistanceSq(start,delta,len2,tri.a,tri.b)<=r2 ||
            edgeDistanceSq(start,delta,len2,tri.b,tri.c)<=r2 ||
            edgeDistanceSq(start,delta,len2,tri.c,tri.a)<=r2) return true;
      }
    }
    return false;
  }
  return {intersects, hasMesh};
}
