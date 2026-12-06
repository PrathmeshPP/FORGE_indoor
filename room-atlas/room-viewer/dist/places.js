'use strict';

function createPlaces() {
  const panel=el('placesPanel'), query=el('placeQuery'), results=el('placeResults');
  const status=el('routeInfo');
  let places=[], saved=[], storageKey='', selection=null, path=null, waypoint=0;
  let following=false, generation=0, pin=null, picking=false;

  function add(name, position, type) {
    const place={name,position,type};
    places.push(place);
    return place;
  }
  function load(roomKey, objects) {
    close();
    places=[];
    storageKey=roomKey && 'room-atlas.places.v1.'+roomKey;
    const start=new THREE.Vector3().fromArray(room.spawn);
    add('Starting position',start,'Viewpoint');
    // Walk each ray until the first obstruction. These map-relative viewpoints
    // are reachable from the spawn even in a scan with no semantic labels.
    for (const [name,x,z] of [['North',0,-1],['East',1,0],['South',0,1],['West',-1,0]]) {
      let last=start;
      const stride=Math.max(navigation.step*.5,navigation.radius);
      for (let i=1; i*stride<=32; i++) {
        const point=new THREE.Vector3(start.x+x*i*stride,start.y,start.z+z*i*stride);
        if (navigation.obstruction(last,point)) break;
        last=point;
      }
      if (last!==start) add(name+' viewpoint',last,'Floor plan');
    }
    const labels=new Map();
    function objectPlace(label,box,type) {
      const target=box.getCenter(new THREE.Vector3());
      const candidates=[];
      for (const direction of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const [x,z]=direction;
        const point=target.clone();
        point.x=x>0 ? box.max.x : x<0 ? box.min.x : target.x;
        point.z=z>0 ? box.max.z : z<0 ? box.min.z : target.z;
        point.y=Math.max(navigation.minY,Math.min(navigation.maxY,start.y));
        point.x+=x*(navigation.radius*2+navigation.step*.5);
        point.z+=z*(navigation.radius*2+navigation.step*.5);
        if (!navigation.obstruction(point,point)) candidates.push(point);
      }
      if (!candidates.length) return;
      candidates.sort((a,b)=>a.distanceToSquared(start)-b.distanceToSquared(start));
      const count=(labels.get(label)||0)+1;
      labels.set(label,count);
      add(label+' '+count,candidates[0],type);
    }
    for (const obj of objects) {
      objectPlace(obj.label,new THREE.Box3(new THREE.Vector3(obj.minX,obj.minY,obj.minZ),
        new THREE.Vector3(obj.maxX,obj.maxY,obj.maxZ)),'Estimated object');
    }
    modelRoot.traverse(node=>{
      if (!node.isMesh || !node.name || /^(mesh|object|node|room_photographic_model)([_.\s\d-]|$)/i.test(node.name)) return;
      const box=new THREE.Box3().setFromObject(node);
      if (!box.isEmpty()) objectPlace(node.name.replace(/_/g,' '),box,'Model object');
    });
    saved=[];
    try {
      const data=JSON.parse(localStorage.getItem(storageKey)||'[]');
      if (storageKey && Array.isArray(data)) saved=data.filter(p=>typeof p.name==='string' && p.name.trim() &&
        Array.isArray(p.xyz) && p.xyz.length===3 && p.xyz.every(Number.isFinite));
    } catch {}
    for (const p of saved) add(p.name,new THREE.Vector3().fromArray(p.xyz),'Saved place');
    query.value=''; render();
  }
  function render() {
    const words=query.value.toLowerCase().trim().split(/\s+/).filter(w=>w && !['nearby','nearest'].includes(w));
    const shown=places.filter(p=>words.every(w=>(p.name+' '+p.type).toLowerCase().includes(w)));
    shown.sort((a,b)=>a.position.distanceToSquared(camera.position)-b.position.distanceToSquared(camera.position));
    results.replaceChildren();
    for (const place of shown) {
      const li=document.createElement('li'), button=document.createElement('button'), detail=document.createElement('small');
      button.type='button';
      button.textContent=place.name;
      detail.textContent=place.type+' · '+place.position.distanceTo(camera.position).toFixed(1)+' units away';
      button.append(detail);
      if (selection===place) button.setAttribute('aria-current','true');
      button.onclick=()=>plan(place);
      li.append(button); results.append(li);
    }
    if (!shown.length) {
      const li=document.createElement('li');li.textContent='No matching places in this model.';results.append(li);
    }
  }
  function clear(message='') {
    generation++; path=null; following=false; waypoint=0; selection=null;
    el('routeInfo').textContent=message;
    el('routeActions').hidden=true;
    if (ready) drawMap();
  }
  async function plan(place) {
    clear(); selection=place; drawMap();
    stopMovement(); render();
    const request=generation;
    status.textContent='Finding a route to '+place.name+'…';
    try {
      const result=await navigation.route(camera.position,place.position,()=>generation!==request);
      if (request!==generation) return;
      if (!result) {status.textContent='No clear route to '+place.name+' on the navigation grid.';return;}
      if (result.distance<1e-5) {status.textContent='You are at '+place.name+'.';return;}
      path=result.points; waypoint=1;
      status.textContent=place.name+' · '+result.distance.toFixed(1)+' model units. Route shown on the floor plan.';
      el('routeFollow').textContent='Follow route'; el('routeActions').hidden=false;
      if (el('planBody').hidden) el('planToggle').click();
      drawMap();
    } catch (error) {
      if (request===generation) status.textContent='Could not plan this route. '+error.message;
    }
  }
  function tick(dt) {
    if (!following || !path) return false;
    let remaining=dt*height()*.72;
    while (remaining>0 && waypoint<path.length) {
      const dest=path[waypoint], p=camera.position, distance=p.distanceTo(dest);
      const next=distance<=remaining ? dest : new THREE.Vector3().lerpVectors(p,dest,remaining/distance);
      if (navigation.obstruction(p,next)) {clear('Route stopped at an obstruction.'); return true;}
      const dx=dest.x-p.x, dz=dest.z-p.z;
      if (Math.hypot(dx,dz)>1e-6) yaw=Math.atan2(-dx,-dz);
      camera.rotation.set(pitch,yaw,0,'YXZ');
      p.copy(next); remaining-=distance;
      if (next===dest) waypoint++;
    }
    if (waypoint===path.length) {
      const name=selection.name;
      clear('Arrived at '+name+'.'); el('state').textContent='Arrived at '+name+'.';
      render();
    }
    drawMap(); return true;
  }
  function draw(ctx,left,top,scale) {
    if (!selection) return;
    const projectX=x=>left+((x-room.origin[0])/room.cell+.5)*scale;
    const projectZ=z=>top+((z-room.origin[1])/room.cell+.5)*scale;
    ctx.save();
    if (path) {
      ctx.strokeStyle='#8ad8ff';ctx.lineJoin='round';ctx.lineWidth=3;ctx.beginPath();
      ctx.moveTo(projectX(camera.position.x),projectZ(camera.position.z));
      for(let i=waypoint;i<path.length;i++) ctx.lineTo(projectX(path[i].x),projectZ(path[i].z));
      ctx.stroke();
    }
    const p=selection.position;
    ctx.fillStyle='#ffd280';ctx.strokeStyle='#242a23';ctx.lineWidth=2;
    ctx.beginPath(); ctx.arc(projectX(p.x),projectZ(p.z),5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();
  }
  function edit(active) {
    picking=active; pin=null;
    el('placeSearch').hidden=active; el('placeForm').hidden=!active;
    el('pinSave').disabled=true; el('placeName').value='';
    el('pinHint').textContent='Click a surface in the model or use your current position.';
    panel.classList.toggle('picking',active);document.body.classList.toggle('placing',active);
    if (active) el('placeName').focus();
  }
  function pick(ray) {
    if (!picking) return false;
    ray.params.Points.threshold=navigation.radius;
    const hit=ray.intersectObject(modelRoot,true)[0];
    if (!hit) {el('pinHint').textContent='No surface at this point. Pick another point.';return true;}
    // Store the approach point on the picked side of the surface, outside the
    // camera clearance radius, so the destination itself can be occupied.
    const view=ray.ray.direction, max=Math.min(hit.distance,Math.max(navigation.step*3,navigation.radius*6));
    pin=null;
    const aim=hit.point.clone().addScaledVector(view,-.0001);
    for (let distance=navigation.radius*1.15; distance<=max; distance+=navigation.radius*.4) {
      const point=hit.point.clone().addScaledVector(view,-distance);
      if (!navigation.obstruction(point,point) && !surfaceGeometry.intersects(point,aim,0)) {pin=point;break;}
    }
    el('pinSave').disabled=!pin;
    el('pinHint').textContent=pin?'Point selected. Enter a name and save.':'No clear approach here. Pick another surface or use your position.';
    return true;
  }
  function close() {
    edit(false); clear(); panel.hidden=true; el('placesToggle').setAttribute('aria-expanded','false');
  }
  function interrupt() {
    if (selection) {clear('Route cleared. Select a place to plan from here.'); render();}
  }
  el('placesToggle').onclick=()=>{
    exitLook(); stopMovement(); panel.hidden=false; el('placesToggle').setAttribute('aria-expanded','true'); render();query.focus();
  };
  el('placesClose').onclick=()=>{edit(false);panel.hidden=true;el('placesToggle').setAttribute('aria-expanded','false');canvas.focus();};
  query.oninput=render;
  el('placeAdd').onclick=()=>{clear();edit(true);};
  el('pinCancel').onclick=()=>edit(false);
  el('pinHere').onclick=()=>{
    const p=camera.position;pin=navigation.obstruction(p,p)?null:p.clone();
    el('pinSave').disabled=!pin;
    el('pinHint').textContent=pin?'Current position selected. Enter a name and save.':'This position is obstructed.';
  };
  el('placeForm').onsubmit=e=>{
    e.preventDefault(); const name=el('placeName').value.trim();
    if (!pin || !name) return;
    const place=add(name,pin.clone(),'Saved place');
    saved.push({name,xyz:pin.toArray()});
    let persisted=false;
    if(storageKey) try {localStorage.setItem(storageKey,JSON.stringify(saved));persisted=true;} catch {}
    query.value=name;edit(false);render();
    status.textContent=persisted?'Saved '+place.name+' for this model.':'Saved '+place.name+' for this session.';
  };
  el('routeClear').onclick=()=>{clear();render();};
  el('routeFollow').onclick=()=>{
    if (!path) return;
    following=!following; stopMovement(); el('routeFollow').textContent=following?'Pause route':'Resume route';
    status.textContent=(following?'Following route to ':'Route paused on the way to ')+selection.name+'.';
    if(following) canvas.focus();
  };
  return {load,draw,pick,tick,clear,close,interrupt,get picking(){return picking;}};
}
