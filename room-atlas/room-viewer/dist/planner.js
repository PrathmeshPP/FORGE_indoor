'use strict';

// The camera and planner share this swept-volume query. The occupancy map
// supplies the room envelope and point-cloud column heights. Meshes also
// contribute their actual triangles, including door lintels and tabletops.
function createIndoorNavigation(room, occupancy, surfaces) {
  const h = room.ceiling - room.floor;
  const radius = Math.min(0.19, h * 0.035);
  const minY = room.floor + Math.max(radius, h * 0.045);
  const maxY = room.ceiling - Math.max(radius, h * 0.045);
  const cell = room.cell;
  const left = room.origin[0] - cell / 2, top = room.origin[1] - cell / 2;
  const right = left + cell * room.width, bottom = top + cell * room.depth;

  const limits=room.bounds || {minX:left,maxX:right,minZ:top,maxZ:bottom};
  const insideLeft=Math.max(left,limits.minX), insideRight=Math.min(right,limits.maxX);
  const insideTop=Math.max(top,limits.minZ), insideBottom=Math.min(bottom,limits.maxZ);

  // Segment against a cell expanded by camera clearance, in all three axes.
  function hitsCell(a, b, x, z, ceiling) {
    let enter = 0, exit = 1;
    function slab(start, end, min, max) {
      const delta = end - start;
      if (Math.abs(delta) < 1e-12) return start >= min && start <= max;
      const t0 = (min - start) / delta, t1 = (max - start) / delta;
      enter = Math.max(enter, Math.min(t0,t1));
      exit = Math.min(exit, Math.max(t0,t1));
      return enter <= exit;
    }
    return slab(a.x,b.x,left+x*cell-radius,left+(x+1)*cell+radius) &&
           slab(a.z,b.z,top+z*cell-radius,top+(z+1)*cell+radius) &&
           slab(a.y,b.y,-Infinity,ceiling);
  }
  function obstruction(a, b) {
    if (Math.min(a.y,b.y)<minY || Math.max(a.y,b.y)>maxY ||
        Math.min(a.x,b.x)-radius<insideLeft || Math.max(a.x,b.x)+radius>insideRight ||
        Math.min(a.z,b.z)-radius<insideTop || Math.max(a.z,b.z)+radius>insideBottom) return 'Room boundary';
    const x0 = Math.max(0, Math.floor((Math.min(a.x,b.x)-radius-left)/cell));
    const x1 = Math.min(room.width-1, Math.floor((Math.max(a.x,b.x)+radius-left)/cell));
    const z0 = Math.max(0, Math.floor((Math.min(a.z,b.z)-radius-top)/cell));
    const z1 = Math.min(room.depth-1, Math.floor((Math.max(a.z,b.z)+radius-top)/cell));
    for (let z=z0; z<=z1; z++) for (let x=x0; x<=x1; x++) {
      const level = occupancy[z*room.width+x];
      if (level===1 || (level && surfaces.hasMesh)) continue;
      const ceiling = level ? room.floor + h * level / 255 + radius : Infinity;
      if (hitsCell(a,b,x,z,ceiling)) return level ? 'Obstacle' : 'Room boundary';
    }
    return surfaces.intersects(a,b,radius) ? 'Obstacle' : '';
  }

  const step = Math.max(cell, Math.max(right-left,bottom-top)/72);
  const nx = Math.max(1, Math.ceil((right-left)/step));
  const nz = Math.max(1, Math.ceil((bottom-top)/step));
  const ny = Math.max(1, Math.ceil((maxY-minY)/step));
  const dx=(right-left)/nx, dz=(bottom-top)/nz, dy=(maxY-minY)/ny;
  const total=nx*nz*ny;
  const nodes = new Array(total);
  const idAt = (x,y,z) => (y*nz+z)*nx+x;
  function nodeAt(id) {
    if (!nodes[id]) {
      const x = id%nx, z = Math.floor(id/nx)%nz, y = Math.floor(id/(nz*nx));
      nodes[id] = new THREE.Vector3(left+(x+.5)*dx,minY+(y+.5)*dy,top+(z+.5)*dz);
    }
    return nodes[id];
  }
  function neighbours(x,y,z,visit) {
    for (let j=Math.max(0,y-1); j<=Math.min(ny-1,y+1); j++)
      for (let k=Math.max(0,z-1); k<=Math.min(nz-1,z+1); k++)
        for (let i=Math.max(0,x-1); i<=Math.min(nx-1,x+1); i++) visit(idAt(i,j,k));
  }
  function attachments(p) {
    const ids=[];
    neighbours(Math.floor((p.x-left)/dx), Math.floor((p.y-minY)/dy), Math.floor((p.z-top)/dz), id=>{
      if (!obstruction(p,nodeAt(id))) ids.push(id);
    });
    return ids;
  }
  // Local repair for a noisy scan whose estimated spawn intersects furniture.
  function clearSpawn(p) {
    p.y = Math.max(minY,Math.min(maxY,p.y));
    if (!obstruction(p,p)) return p;
    const ids = Array.from({length:total},(_,i)=>i);
    ids.sort((a,b)=>nodeAt(a).distanceToSquared(p)-nodeAt(b).distanceToSquared(p));
    for (const id of ids) {const q=nodeAt(id); if (!obstruction(q,q)) return q.clone();}
    return null;
  }

  // Shortest Euclidean-length route on the 26-neighbour 3D lattice with
  // collision-tested arbitrary endpoint connections. Euclidean distance is
  // a consistent lower bound, so the first settled goal has optimal cost.
  async function route(start, goal, cancelled = () => false) {
    const a=start.clone(), b=goal.clone();
    if (obstruction(a,a) || obstruction(b,b)) return null;
    if (!obstruction(a,b)) return {points:[a,b],distance:a.distanceTo(b)};
    const ends = new Set(attachments(b)), starts=attachments(a);
    if (!ends.size || !starts.length) return null;
    const cost = new Float64Array(total+1).fill(Infinity);
    const parent = new Int32Array(total+1).fill(-1);
    const settled = new Uint8Array(total);
    const queue = new RouteHeap();
    function relax(id, prev, g) {
      if (g >= cost[id]) return;
      cost[id]=g; parent[id]=prev;
      queue.push(id, g+(id===total ? 0 : nodeAt(id).distanceTo(b)));
    }
    for (const id of starts) relax(id,-1,nodeAt(id).distanceTo(a));
    let nextYield=performance.now()+12;
    while (queue.items.length) {
      if (cancelled()) return null;
      if (performance.now() >= nextYield) {
        await new Promise(resolve=>setTimeout(resolve,0));
        if (cancelled()) return null;
        nextYield=performance.now()+12;
      }
      const id=queue.pop();
      if (id===total) {
        const points=[b];
        for (let i=parent[id]; i!==-1; i=parent[i]) points.push(nodeAt(i));
        points.push(a);
        return {points:points.reverse(),distance:cost[id]};
      }
      if (settled[id]) continue;
      settled[id]=1;
      const p=nodeAt(id);
      if (ends.has(id)) relax(total,id,cost[id]+p.distanceTo(b));
      neighbours(id%nx,Math.floor(id/(nx*nz)),Math.floor(id/nx)%nz,to=>{
        if (settled[to]) return;
        const q=nodeAt(to), g=cost[id]+p.distanceTo(q);
        if (g<cost[to] && !obstruction(p,q)) relax(to,id,g);
      });
    }
    return null;
  }
  return {obstruction,route,clearSpawn,radius,step,minY,maxY};
}

class RouteHeap {
  items=[];
  push(id,priority) {
    const entry={id,priority}, heap=this.items;
    let i=heap.length;
    heap.push(entry);
    while (i>0) {
      const p=(i-1)>>1;
      if (heap[p].priority<=priority) break;
      heap[i]=heap[p]; i=p;
    }
    heap[i]=entry;
  }
  pop() {
    const heap=this.items, first=heap[0], tail=heap.pop();
    if (heap.length) {
      let i=0;
      while (i*2+1<heap.length) {
        let c=i*2+1;
        if (c+1<heap.length && heap[c+1].priority<heap[c].priority) c++;
        if (heap[c].priority>=tail.priority) break;
        heap[i]=heap[c]; i=c;
      }
      heap[i]=tail;
    }
    return first.id;
  }
}
