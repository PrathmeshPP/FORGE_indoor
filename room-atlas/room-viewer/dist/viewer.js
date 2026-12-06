'use strict';
const el = id => document.getElementById(id);
const canvas = el('scene');
const keys = new Set();
let renderer, camera, room, occupancy, mapLayer, pitch = 0, yaw = 0, ready = false;
let modelRoot, surfaceGeometry, navigation, busy=false, freeLook=false;
const velocity=new THREE.Vector3();
const scene = new THREE.Scene();
const places = createPlaces();
const height = () => room.ceiling - room.floor;
function stopMovement() {
  keys.clear();
  velocity.set(0,0,0);
}
function reset() {
  if (!ready) return;
  places.clear();
  camera.position.fromArray(room.spawn);
  // Look toward the center of the accessible space on entry.
  let x=0, z=0, count=0;
  occupancy.forEach((v,i) => {
    if (v && v<125) {x+=i%room.width; z+=Math.floor(i/room.width); count++;}
  });
  if(!count){count=1;x=(room.width-1)/2;z=(room.depth-1)/2;}
  yaw=Math.atan2(camera.position.x-room.origin[0]-x/count*room.cell,camera.position.z-room.origin[1]-z/count*room.cell);
  pitch=-.04;
  camera.rotation.set(pitch,yaw,0,'YXZ');
  keys.clear(); velocity.set(0,0,0);
  el('state').textContent='';
  drawMap();
}
function createMap() {
  mapLayer=document.createElement('canvas');
  mapLayer.width=room.width; mapLayer.height=room.depth;
  const ctx=mapLayer.getContext('2d'), img=ctx.createImageData(room.width,room.depth);
  occupancy.forEach((v,i) => {
    if (v) img.data.set(v<12?[89,103,81,255]:[132,146,121,255],i*4);
  });
  ctx.putImageData(img,0,0);
}
function drawMap() {
  if (el('planBody').hidden) return;
  const map=el('map'), ctx=map.getContext('2d');
  const scale=Math.min((map.width-14)/room.width,(map.height-12)/room.depth);
  const left=(map.width-room.width*scale)/2, top=(map.height-room.depth*scale)/2;
  ctx.clearRect(0,0,map.width,map.height);
  ctx.drawImage(mapLayer,left,top,room.width*scale,room.depth*scale);
  places.draw(ctx,left,top,scale);
  ctx.save();
  ctx.translate(left+((camera.position.x-room.origin[0])/room.cell+.5)*scale,top+((camera.position.z-room.origin[1])/room.cell+.5)*scale);
  ctx.rotate(-yaw); ctx.fillStyle='#d9f59d'; ctx.strokeStyle='#202820';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
}
function move(dt) {
  if (places.tick(dt)) return;
  const held=(...codes)=>Number(codes.some(code=>keys.has(code)));
  const f=held('KeyW','ArrowUp')-held('KeyS','ArrowDown');
  const s=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft');
  const u=held('KeyE','Space')-held('KeyQ','KeyC','ShiftLeft','ShiftRight');
  const target=new THREE.Vector3(s*Math.cos(yaw)-f*Math.sin(yaw),u,-f*Math.cos(yaw)-s*Math.sin(yaw));
  target.normalize().multiplyScalar(height()*.72);
  velocity.lerp(target,1-Math.exp(-18*dt));
  if(velocity.lengthSq()<1e-7)return;
  const delta=velocity.clone().multiplyScalar(dt);
  const radius=navigation.radius;
  const steps=Math.max(1,Math.ceil(delta.length()/Math.min(room.cell*.4,radius*.5)));
  const p=camera.position, probe=new THREE.Vector3();
  let blocked='';
  for(let i=0;i<steps;i++){
    for(const axis of ['y','x','z']){
      if (!delta[axis]) continue;
      const next=p[axis]+delta[axis]/steps;
      probe.copy(p);
      probe[axis]=next;
      const hit=navigation.obstruction(p,probe);
      if(hit) blocked=hit;
      else p[axis]=next;
    }
  }
  el('state').textContent=blocked;
  drawMap();
}
function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
}
async function fetchAsset(name, type){
  const res=await fetch('models/'+name);
  if(!res.ok)throw Error('Could not load '+name);
  return res[type]();
}
function setup(){
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.outputEncoding=THREE.sRGBEncoding;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  camera=new THREE.PerspectiveCamera(68,1,.01,150);
  resize();new ResizeObserver(resize).observe(canvas);
  scene.add(new THREE.HemisphereLight(0xffffff,0xb9b9b9,1.1));
  // Give PBR surfaces light to reflect, including metallic glTF materials.
  const studio=new THREE.Scene();
  studio.background=new THREE.Color(0xdadada);
  const panel=new THREE.Mesh(new THREE.PlaneGeometry(6,4),new THREE.MeshBasicMaterial({color:0xffffff}));
  panel.position.set(2,3,4);panel.lookAt(0,0,0);studio.add(panel);
  const generator=new THREE.PMREMGenerator(renderer);
  scene.environment=generator.fromScene(studio).texture;
  generator.dispose();panel.geometry.dispose();panel.material.dispose();
  const sun=new THREE.DirectionalLight(0xffffff,1);sun.position.set(2,4,1);scene.add(sun);
  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    if(ready && el('chooser').hidden){
      move(Math.min(.05,(now-last)/1000));
      renderer.render(scene,camera);
    }
    last=now;
  });
}
function dispose(root){
  root.traverse(node=>{
    node.geometry?.dispose();
    for(const m of [].concat(node.material||[])){
      for(const v of Object.values(m))if(v?.isTexture)v.dispose();
      m.map?.source?.data?.close?.();
      m.dispose();
    }
  });
}
function mount(object,name,prepared,roomKey){
  const root=new THREE.Group();root.add(object);
  const box=new THREE.Box3().setFromObject(root);
  const size=box.getSize(new THREE.Vector3()), center=box.getCenter(new THREE.Vector3());
  const extent=Math.max(size.x,size.y,size.z);
  if(!Number.isFinite(extent)||extent<=0)throw Error('The file contains no usable 3D geometry.');
  const scale=30/extent;
  root.scale.setScalar(scale);root.position.copy(center).multiplyScalar(-scale);root.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(root);
  const detection=detectBigObjectsAndBuildGrid(root,bounds);
  const surface=buildSurfaceIndex(root,bounds);
  const g=detection.grid;
  let data,nav;
  if(prepared){
    const {meta,grid}=prepared;
    data={...meta,cell:meta.cell*scale,
      origin:[(meta.origin[0]-center.x)*scale,(meta.origin[1]-center.z)*scale],
      floor:(meta.floor-center.y)*scale,ceiling:(meta.ceiling-center.y)*scale,
      spawn:new THREE.Vector3().fromArray(meta.spawn).sub(center).multiplyScalar(scale).toArray()};
    // OpenCV supplies the watertight outline. Use the same grounded-object
    // detector as uploads for the floor plan, then confirm movement in 3D.
    nav=grid.map((value,i)=>{
      if(!value || !g)return value;
      const x=data.origin[0]+(i%data.width)*data.cell;
      const z=data.origin[1]+Math.floor(i/data.width)*data.cell;
      const gx=Math.floor((x-g.xmin)/g.cell),gz=Math.floor((z-g.zmin)/g.cell);
      const top=g.data[gz*g.nx+gx];
      return Number.isFinite(top)?Math.max(2,Math.min(255,Math.ceil(255*(top-data.floor)/(data.ceiling-data.floor)))):1;
    });
  }else{
    const cell=g?.cell||.5;
    const width=g?.nx||Math.max(1,Math.ceil(size.x*scale/cell)), depth=g?.nz||Math.max(1,Math.ceil(size.z*scale/cell));
    const floor=g?.floorY??bounds.min.y, ceiling=Math.max(floor+1,g?.ceilY??bounds.max.y);
    data={width,depth,cell,origin:[bounds.min.x+cell/2,bounds.min.z+cell/2],floor,ceiling,spawn:detection.spawn.toArray()};
    nav=new Uint8Array(width*depth).fill(1);
    if(g)for(let i=0;i<nav.length;i++){
      if(g.enclosedRoom && g.boundary[i])nav[i]=0;
      else if(Number.isFinite(g.data[i]))nav[i]=Math.max(2,Math.min(255,Math.ceil(255*(g.data[i]-floor)/(ceiling-floor))));
    }
    if(!g)data.spawn=[0,(floor+ceiling)/2,0];
  }
  root.traverse(node=>{
    for(const mat of [].concat(node.material||[])){
      mat.side=THREE.DoubleSide;
      if(mat.map)mat.map.anisotropy=renderer.capabilities.getMaxAnisotropy();
    }
    if(node.isPoints)node.material.size=.07/scale;
  });
  data.bounds={minX:bounds.min.x,maxX:bounds.max.x,minZ:bounds.min.z,maxZ:bounds.max.z};
  const navEngine=createIndoorNavigation(data,nav,surface);
  const spawn=navEngine.clearSpawn(new THREE.Vector3().fromArray(data.spawn));
  if (spawn) data.spawn=spawn.toArray();
  if(modelRoot){scene.remove(modelRoot);dispose(modelRoot);}
  modelRoot=root;surfaceGeometry=surface;navigation=navEngine;room=data;occupancy=nav;
  scene.add(root);createMap();ready=true;
  document.querySelector('.identity h1').textContent=name;
  el('chooser').hidden=true;document.body.classList.remove('choosing');el('library').hidden=false;
  reset();places.load(roomKey,detection.objects);canvas.focus();
}
async function fingerprint(files, result) {
  if (!globalThis.crypto?.subtle) return '';
  const digest=async buffer=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),
    v=>v.toString(16).padStart(2,'0')).join('');
  if (result.buffer && files.length===1) return digest(result.buffer);
  const parts=[];
  for (const file of Array.from(files).sort((a,b)=>a.name.localeCompare(b.name))) {
    parts.push([file.name,await digest(await file.arrayBuffer())]);
  }
  return digest(new TextEncoder().encode(JSON.stringify(parts)));
}
async function matchingRoom(buffer, hash){
  if(!buffer || !hash)return;
  const meta=await fetchAsset('room.json','json');
  if(buffer.byteLength===meta.byteLength && hash===meta.sha256)
    return {meta,grid:new Uint8Array(await fetchAsset('navigation.bin','arrayBuffer'))};
}
async function openModel(files, preset){
  if(busy)return;
  busy=true; setChoicesDisabled(true);
  el('message').textContent=preset ? 'Opening '+preset.name+'…' : 'Opening model…';
  const urls=[];
  try{
    if(!renderer)setup();
    if(files){
      const result=await new Promise((resolve,reject)=>parseFiles(files,(object,name,buffer)=>resolve({object,name,buffer}),
        (message,error)=>{el('message').textContent=message;if(error)reject(Error(message));},urls));
      const key=await fingerprint(files,result);
      mount(result.object,result.name,await matchingRoom(result.buffer,key),key);
    }else if(preset){
      const chunks=await Promise.all(preset.parts.map(part=>fetchAsset(preset.slug+'/'+part,'arrayBuffer')));
      const data=await new Blob(chunks).arrayBuffer();
      if(data.byteLength!==preset.bytes)throw Error('Incomplete download for '+preset.name);
      const asset=await parseGltf(data);
      mount(asset.scene,preset.name,null,preset.sha256);
    }else{
      const meta=await fetchAsset('room.json','json');
      const [grid,...chunks]=await Promise.all([fetchAsset('navigation.bin','arrayBuffer'),...meta.parts.map(n=>fetchAsset(n,'arrayBuffer'))]);
      const buffer=await new Blob(chunks).arrayBuffer();
      const asset=await parseGltf(buffer);
      mount(asset.scene,'Room 04',{meta,grid:new Uint8Array(grid)},meta.sha256);
    }
  }catch(error){el('message').textContent=error.message||'Could not open model.';}
  finally{busy=false;setChoicesDisabled(false);
    // Material sidecars can finish decoding after the geometry callback.
    // Release their URLs when the next model is opened.
    oldUrls.forEach(url=>URL.revokeObjectURL(url));oldUrls=urls;}
}
let oldUrls=[];
el('upload').onclick=()=>el('files').click();
el('files').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';if(files.length)openModel(files);};
el('shared').onclick=()=>openModel();
el('chooser').ondragover=e=>{e.preventDefault();el('chooser').classList.add('over');};
el('chooser').ondragleave=()=>el('chooser').classList.remove('over');
el('chooser').ondrop=e=>{e.preventDefault();el('chooser').classList.remove('over');if(e.dataTransfer.files.length)openModel(e.dataTransfer.files);};
function setLook(active){
  freeLook=active;el('aim').hidden=!active;el('exitLook').hidden=!active||document.pointerLockElement===canvas;
}
function exitLook(){if(document.pointerLockElement===canvas)document.exitPointerLock();setLook(false);}
el('library').onclick=()=>{
  exitLook();places.close();stopMovement();el('message').textContent='';el('library').hidden=true;
  document.body.classList.add('choosing');el('chooser').hidden=false;el('upload').focus();
};
let drag=null,startX=0,startY=0,dragged=false;
function rotate(dx,dy){
  yaw-=dx*.003;pitch=Math.max(-1.52,Math.min(1.52,pitch-dy*.003));
  camera.rotation.set(pitch,yaw,0,'YXZ');drawMap();
}
canvas.onpointerdown=e=>{
  if(!ready||drag!==null||e.button!==0||document.pointerLockElement===canvas)return;
  drag=e.pointerId;startX=e.clientX;startY=e.clientY;dragged=false;
  canvas.setPointerCapture(drag);canvas.focus();
};
canvas.onpointermove=e=>{
  if(document.pointerLockElement===canvas)return;
  if(drag===e.pointerId && Math.hypot(e.clientX-startX,e.clientY-startY)>4)dragged=true;
  if((drag===e.pointerId&&dragged)||(freeLook&&e.pointerType==='mouse'))rotate(e.movementX,e.movementY);
};
canvas.onpointerup=e=>{
  if(e.pointerId!==drag||dragged||freeLook)return;
  const rect=canvas.getBoundingClientRect();
  const ray=new THREE.Raycaster();
  camera.updateMatrixWorld();
  ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera);
  if (places.pick(ray)) return;
  const d=ray.ray.direction;yaw=Math.atan2(-d.x,-d.z);pitch=Math.asin(d.y);rotate(0,0);
  setLook(true);
  if(e.pointerType==='mouse'){try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}}
};
canvas.onlostpointercapture=()=>{drag=null;};
document.addEventListener('mousemove',e=>{if(document.pointerLockElement===canvas)rotate(e.movementX,e.movementY);});
document.onpointerlockchange=()=>setLook(document.pointerLockElement===canvas);
el('exitLook').onclick=exitLook;
window.addEventListener('keydown',e=>{
  if(e.code==='Escape'){exitLook();places.interrupt();if(!el('placesPanel').hidden)el('placesClose').click();return;}
  if (e.target.closest?.('input, textarea, [contenteditable]')) return;
  if(e.ctrlKey||e.metaKey||e.altKey||!ready||!el('chooser').hidden)return;
  if(e.target!==canvas && e.target!==document.body && ['Space','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.code))return;
  if(['KeyW','KeyA','KeyS','KeyD','KeyE','KeyQ','KeyC','Space','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.code)){e.preventDefault();places.interrupt();keys.add(e.code);}
  if(e.code==='KeyR')reset();
});
window.addEventListener('keyup',e=>{keys.delete(e.code);if(!keys.size)el('state').textContent='';});
window.onblur=()=>{keys.clear();velocity.set(0,0,0);};
document.querySelectorAll('[data-key]').forEach(button=>{
  button.onpointerdown=e=>{button.setPointerCapture(e.pointerId);places.interrupt();keys.add(button.dataset.key);};
  button.onlostpointercapture=()=>{keys.delete(button.dataset.key);el('state').textContent='';};
});
el('light').oninput=e=>{const value=e.target.value;canvas.style.filter='brightness('+value+'%)';el('amount').value=value+'%';};
el('reset').onclick=reset;
el('planToggle').onclick=e=>{const hide=!el('planBody').hidden;el('planBody').hidden=hide;e.target.textContent=hide?'+':'−';e.target.setAttribute('aria-expanded',String(!hide));e.target.setAttribute('aria-label',(hide?'Expand':'Collapse')+' floor plan');if(ready)drawMap();};
el('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{el('state').textContent='Full screen unavailable';}};
document.onfullscreenchange=()=>{el('fullscreen').textContent=document.fullscreenElement?'Exit full screen':'Full screen';};

function setChoicesDisabled(disabled){
  document.querySelectorAll('.choice').forEach(button=>{button.disabled=disabled;});
}
async function loadCatalog(){
  const models=await fetchAsset('catalog.json','json');
  const choices=document.querySelector('.choices');
  for(const model of models){
    const button=document.createElement('button');
    button.className='choice';
    const label=document.createElement('strong');
    label.textContent=model.name;
    const detail=document.createElement('span');
    detail.textContent=Math.round(model.bytes/1000000)+' MB · GLB';
    button.append(label,detail);
    button.disabled=busy;
    button.onclick=()=>openModel(null,model);
    choices.append(button);
  }
}
loadCatalog().catch(()=>{el('message').textContent='Could not load the model list. Refresh to try again.';});
