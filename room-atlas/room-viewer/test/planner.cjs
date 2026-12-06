const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const dist = path.resolve(__dirname,'../dist');
const THREE = require(path.join(dist,'vendor/three/three.min.js'));
const world = vm.createContext({THREE, performance, setTimeout});
for (const file of ['surfaces.js','planner.js']) vm.runInContext(fs.readFileSync(path.join(dist,file),'utf8'),world);

const p=(x,y,z)=>new THREE.Vector3(x,y,z);
function navigation(objects=[],mask=new Uint8Array(100).fill(1)) {
  const root=new THREE.Group();
  for (const object of objects) root.add(object);
  root.updateMatrixWorld(true);
  const bounds=new THREE.Box3(p(0,0,0),p(10,4,10));
  return world.createIndoorNavigation({origin:[.5,.5],width:10,depth:10,cell:1,floor:0,ceiling:4},mask,
    world.buildSurfaceIndex(root,bounds));
}
function box(x,y,z,w,h,d) {
  const object=new THREE.Mesh(new THREE.BoxGeometry(w,h,d));
  object.position.set(x,y,z);
  return object;
}
function checkPath(nav,result,a,b) {
  assert.ok(result);
  assert.ok(result.points[0].equals(a));
  assert.ok(result.points.at(-1).equals(b));
  let length=0;
  result.points.slice(1).forEach((to,i)=>{
    const from=result.points[i];
    assert.equal(nav.obstruction(from,to),'');
    length+=from.distanceTo(to);
  });
  assert.ok(Math.abs(length-result.distance)<1e-8);
}

test('unobstructed route has Euclidean length and exact 3D endpoints',async()=>{
  const nav=navigation(), a=p(2,1,3), b=p(8,3,7);
  const result=await nav.route(a,b);checkPath(nav,result,a,b);
  assert.equal(result.distance,a.distanceTo(b));
});
test('thin partition cannot be crossed, including between clear endpoints',async()=>{
  const nav=navigation([box(5,2,5,.005,4,10)]), a=p(1,2,5), b=p(8,2,5);
  assert.equal(nav.obstruction(a,b),'Obstacle');assert.equal(await nav.route(a,b),null);
});
test('partition has a usable doorway beneath a lintel',async()=>{
  const nav=navigation([box(5,2,2,.02,4,4),box(5,2,8,.02,4,4),box(5,3.5,5,.02,1,2)]);
  const a=p(2,2,2), b=p(8,2,2);
  assert.equal(nav.obstruction(a,b),'Obstacle');
  assert.equal(nav.obstruction(p(2,1.5,5),p(8,1.5,5)),'');
  assert.equal(nav.obstruction(p(2,3.6,5),p(8,3.6,5)),'Obstacle');
  const result=await nav.route(a,b);checkPath(nav,result,a,b);
  assert.ok(result.distance>a.distanceTo(b));
});
test('route climbs over a low object spanning the full room width',async()=>{
  const nav=navigation([box(5,.9,5,.1,1.8,10)]), a=p(1,1,5), b=p(9,1,5);
  const result=await nav.route(a,b);checkPath(nav,result,a,b);
  assert.ok(result.points.some(point=>point.y>1.8+nav.radius));
  assert.equal(nav.obstruction(p(2,3,5),p(8,3,5)),'');
});
test('diagonal cannot clip the corner of an excluded floor-plan cell',()=>{
  const mask=new Uint8Array(100).fill(1);mask[3*10+3]=0;
  const nav=navigation([],mask);
  assert.equal(nav.obstruction(p(2.6,2,3.5),p(3.5,2,2.6)),'Room boundary');
  assert.equal(nav.obstruction(p(2.5,2,3.5),p(-1,2,3.5)),'Room boundary');
});
test('point clouds check measured points and estimated height columns',()=>{
  const mask=new Uint8Array(100).fill(1);mask[55]=127;
  const cloud=new THREE.Points(new THREE.BufferGeometry().setFromPoints([p(2,2,2)]));
  const nav=navigation([cloud],mask);
  assert.equal(nav.obstruction(p(1,2,2),p(3,2,2)),'Obstacle');
  assert.equal(nav.obstruction(p(4,1,5.5),p(7,1,5.5)),'Obstacle');
  assert.equal(nav.obstruction(p(4,3,5.5),p(7,3,5.5)),'');
});
test('A* agrees with independent Dijkstra on an obstructed 3D grid',async()=>{
  const nav=navigation([box(5,.9,5,.1,1.8,10)]), a=p(2.3,1,4.9), b=p(8.1,1.3,5.4);
  const nodes=[];const ny=4;
  for(let y=0;y<ny;y++)for(let z=0;z<10;z++)for(let x=0;x<10;x++)
    nodes.push(p(x+.5,nav.minY+(y+.5)*(nav.maxY-nav.minY)/ny,z+.5));
  function coords(q){return [Math.floor(q.x),Math.floor((q.y-nav.minY)*ny/(nav.maxY-nav.minY)),Math.floor(q.z)];}
  function adjacent(u,v){return coords(u).every((c,i)=>Math.abs(c-coords(v)[i])<=1);}
  nodes.push(a,b);
  const dist=Array(nodes.length).fill(Infinity),done=new Set();
  dist[nodes.length-2]=0;
  while(done.size<nodes.length) {
    let best=-1;
    for(let i=0;i<nodes.length;i++) if(!done.has(i) && (best<0||dist[i]<dist[best])) best=i;
    if(best===nodes.length-1 || !Number.isFinite(dist[best]))break;
    done.add(best);const u=nodes[best];
    nodes.forEach((v,i)=>{
      if(done.has(i) || !adjacent(u,v))return;
      const cost=dist[best]+u.distanceTo(v);
      if(cost<dist[i]&&!nav.obstruction(u,v))dist[i]=cost;
    });
  }
  const result=await nav.route(a,b);checkPath(nav,result,a,b);
  assert.ok(Math.abs(dist.at(-1)-result.distance)<1e-8);
});
