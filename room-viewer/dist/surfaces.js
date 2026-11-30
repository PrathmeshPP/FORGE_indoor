'use strict';
// Spatial hash of mesh triangles in normalized world coordinates. Test the
// camera sphere against local faces, retaining the open volume under lintels.
function buildSurfaceIndex(root, bounds) {
  const cell = 1;
  const width = Math.ceil((bounds.max.x-bounds.min.x)/cell)+1;
  const depth = Math.ceil((bounds.max.z-bounds.min.z)/cell)+1;
  const bucket = new Map();
  const col = x => Math.max(0,Math.min(width-1,Math.floor((x-bounds.min.x)/cell)));
  const row = z => Math.max(0,Math.min(depth-1,Math.floor((z-bounds.min.z)/cell)));
  let hasMeshes = false;
  root.traverse(node => {
    if (!node.isMesh || !node.geometry.attributes.position) return;
    const geometry = node.geometry, pos = geometry.attributes.position, indices = geometry.index;
    const count = indices ? indices.count : pos.count;
    for(let i=0;i+2<count;i+=3){
      const triangle = new THREE.Triangle();
      [triangle.a,triangle.b,triangle.c].forEach((v,k)=>v.fromBufferAttribute(pos,indices?indices.getX(i+k):i+k).applyMatrix4(node.matrixWorld));
      const {a,b,c}=triangle;
      const x0=col(Math.min(a.x,b.x,c.x)),x1=col(Math.max(a.x,b.x,c.x));
      const z0=row(Math.min(a.z,b.z,c.z)),z1=row(Math.max(a.z,b.z,c.z));
      const face={triangle,low:Math.min(a.y,b.y,c.y),high:Math.max(a.y,b.y,c.y)};
      for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
        const key=z*width+x;
        if(!bucket.has(key))bucket.set(key,[]);
        bucket.get(key).push(face);
      }
      hasMeshes=true;
    }
  });
  const nearest=new THREE.Vector3();
  return hasMeshes ? function touchesSurface(point,radius){
    for(let z=row(point.z-radius);z<=row(point.z+radius);z++){
      for(let x=col(point.x-radius);x<=col(point.x+radius);x++){
        const faces=bucket.get(z*width+x);
        if(!faces)continue;
        for(const face of faces){
          if(point.y+radius<face.low||point.y-radius>face.high)continue;
          face.triangle.closestPointToPoint(point,nearest);
          if(nearest.distanceToSquared(point)<radius*radius)return true;
        }
      }
    }
    return false;
  } : null;
}
