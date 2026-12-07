/* LOOTY RUN — local single-player game. World units are meters, yaw zero is +Z. */
function launchLooty() {
'use strict';
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(57,1,.12,720);
const canvas=document.getElementById('street-view');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false});
renderer.shadowMap.enabled=true;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.outputEncoding=THREE.sRGBEncoding;
const sun=new THREE.DirectionalLight(0xfff5e4,1.8), skyLight=new THREE.HemisphereLight(0x5ca4ea,0x8d877e,1.1);
sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-46,right:46,top:46,bottom:-46,near:5,far:220});
sun.shadow.normalBias=.035;sun.shadow.bias=-.00028;sun.shadow.camera.updateProjectionMatrix();
scene.add(sun,sun.target,skyLight);
scene.fog=new THREE.Fog(0xc9e4f6,105,390);
// The sky plate is the upper hemisphere of a photographed, sun-aligned panorama.
const skyPlate=new THREE.Texture(document.getElementById('coastal-sky'));
skyPlate.wrapS=THREE.RepeatWrapping;skyPlate.needsUpdate=true;
const skyUniforms={plate:{value:skyPlate},solarAltitude:{value:.84},topColor:{value:new THREE.Color()},horizon:{value:new THREE.Color()},lower:{value:new THREE.Color()},night:{value:0},twilight:{value:0},sunDir:{value:new THREE.Vector3(-60,83,46).normalize()}};
const sky=new THREE.Mesh(new THREE.SphereGeometry(540,36,20),new THREE.ShaderMaterial({
  side:THREE.BackSide,depthWrite:false,fog:false,uniforms:skyUniforms,
  vertexShader:`varying vec3 ray;varying vec2 photoUV;uniform vec3 sunDir;uniform float solarAltitude;
    void main(){
      ray=position;float e=max(0.,(uv.y-.5)*3.141593);
      float mapped=e<solarAltitude?e*.837554/solarAltitude:.837554+(e-solarAltitude)*(.733242/(1.570796-solarAltitude));
      photoUV=vec2(1.-uv.x-atan(sunDir.z,sunDir.x)*.159155,mapped*.636620);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`varying vec3 ray;varying vec2 photoUV;uniform vec3 topColor,horizon,lower,sunDir;
  uniform float night,twilight;uniform sampler2D plate;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.545);}
  void main(){
    vec3 d=normalize(ray);float h=clamp(d.y,0.,1.);
    vec3 photo=texture2D(plate,photoUV).rgb;
    photo=pow(photo,vec3(2.2));
    vec3 clear=mix(horizon,topColor,pow(h,.39));
    vec3 c=mix(clear,photo,.91);
    float density=smoothstep(.11,.82,dot(photo,vec3(.28,.63,.09)));
    float facing=max(dot(d,sunDir),0.);
    vec3 dusk=mix(clear*.78,vec3(.96,.55,.32)*(.55+.45*facing),density*.64);
    c=mix(c,dusk,twilight);c=mix(c,clear*(.80+density*.36),night);
    c=mix(horizon,c,smoothstep(-.015,.067,d.y));
    c=mix(c,lower,clamp(-d.y*4.,0.,1.));
    c+=(1.-night)*vec3(1.,.79,.48)*(smoothstep(.99982,.99996,facing)+twilight*.39*pow(facing,38.));
    if(night>.5){vec2 p=d.xz/max(.08,h)*170.;c+=step(.998,hash(floor(p)))*(1.-smoothstep(.08,.42,length(fract(p)-.5)))*smoothstep(0.,.22,h)*.8;}
    gl_FragColor=vec4(c,1.);
  #include <encodings_fragment>
  }`}));
sky.frustumCulled=false;sky.renderOrder=90;scene.add(sky);
const city=buildCity(scene), audio=new StreetAudio(), hud=window.hud;
const resizeSunFilter=installSunFilter(renderer,sun,scene);
city.installStreetShadowCulling(renderer,sun);
const clamp=THREE.MathUtils.clamp,TAU=Math.PI*2,dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const angle=(a)=>Math.atan2(Math.sin(a),Math.cos(a)), toward=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z);
const turn=(a,b,t)=>a+angle(b-a)*Math.min(t,1), vec=(x,y,z)=>new THREE.Vector3(x,y,z);
let seed=719321;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const timePresets=[
  {clock:'16:00',sun:0xffe1b9,p:[-79,59,37],intensity:2.10,hemi:.86,top:0x227ac9,horizon:0xc3d9e0,ground:0xb9c5c9,expo:.84},
  {clock:'12:00',sun:0xfff9ec,p:[-24,100,28],intensity:2.05,hemi:1.25,top:0x237cc8,horizon:0xc8e8f6,ground:0xcedae1,expo:1.0},
  {clock:'19:15',sun:0xffb278,p:[-97,39,30],intensity:1.6,hemi:.95,top:0x7082b1,horizon:0xffc995,ground:0xcb9a88,expo:.91},
  {clock:'23:30',sun:0xc5d9ff,p:[-52,85,21],intensity:.38,hemi:.57,top:0x111e43,horizon:0x415575,ground:0x354054,expo:.83}];
let day=0;
function setTime(i) {
  day=i;const t=timePresets[i];sun.color.setHex(t.sun);sun.intensity=t.intensity;skyLight.intensity=t.hemi;
  skyLight.color.setHex(i===3?0x93b9ff:0x91b7dc);skyLight.groundColor.setHex(i===3?0x544d61:0x9c8e7e);
  for(const [u,color] of [['topColor',t.top],['horizon',t.horizon],['lower',t.ground]])skyUniforms[u].value.setHex(color).convertSRGBToLinear();
  skyUniforms.night.value=i===3?1:0;skyUniforms.sunDir.value.fromArray(t.p).normalize();
  scene.fog.color.setHex(i===0?0xc9e4f6:t.horizon);renderer.toneMappingExposure=t.expo;
  skyUniforms.solarAltitude.value=Math.asin(skyUniforms.sunDir.value.y);skyUniforms.twilight.value=i===2?1:0;
  scene.fog.color.convertSRGBToLinear();scene.fog.near=80;scene.fog.far=i===3?300:345;
  city.setNight(i===3);
}
const goodsCatalog=new Map(city.targets.filter(t=>t.type==='goods').map(t=>[t.item,t]));
const guns={
  pistol:{name:'手枪',size:12,reserveCap:48,roundPrice:5,delay:.29,reload:1.05,range:42,impact:44},
  smg:{name:'冲锋枪',size:24,reserveCap:96,roundPrice:4,delay:.105,reload:1.5,range:46,impact:25}
};
function ammoCount(value,fallback,max){return Number.isSafeInteger(value)?clamp(value,0,max):fallback;}
const storageKey='looty-run.pacific.v1';
let savedRevision=null;
function loadAccount() {
  let a={};try{savedRevision=localStorage.getItem(storageKey);a=JSON.parse(savedRevision||'{}')||{}}catch(_){}
  if(!a||typeof a!=='object')a={};
  const list=(v)=>Array.isArray(v)?v:[];
  const piece=p=>p&&goodsCatalog.has(p.item)&&Number.isInteger(p.grade)&&p.grade>=0&&p.grade<=2?{item:p.item,grade:p.grade,...(typeof p.reservedFor==='string'?{reservedFor:p.reservedFor}:{})}:null;
  const kept=list(a.kept).map(piece).filter(Boolean);
  const storage=city.homes.map((_,i)=>{
    const bin={};
    for(const [kind,size] of Object.entries(city.storageCapacity)){
      bin[kind]=Array.from({length:size},(_,slot)=>{
        const p=piece(a.storage?.[i]?.[kind]?.[slot]);
        return p&&((p.item==='gold')===(kind==='safe'))?p:null;
      });
    }
    return bin;
  });
  const marketDay=Number.isInteger(a.marketDay)&&a.marketDay>0&&a.marketDay<=3000000?a.marketDay:1;
  const buyerOrders=[];
  for(const r of list(a.buyerOrders)){
    if(!r||!Number.isInteger(r.issued)||r.issued<1||r.issued<marketDay-2||r.issued>marketDay||
      !['supply','bullion','mixed'].includes(r.desk)||!Number.isSafeInteger(r.paid)||r.paid<0||
      buyerOrders.some(other=>other.issued===r.issued&&other.desk===r.desk))continue;
    const order={issued:r.issued,desk:r.desk,paid:r.paid};
    if(Array.isArray(r.received)){
      order.received=r.received.filter(p=>piece(p)&&Number.isInteger(p.day)&&p.day>=r.issued&&p.day<=marketDay&&
        Number.isSafeInteger(p.price)&&p.price>0).map(p=>({...piece(p),day:p.day,price:p.price}));
    }
    if(r.expired===true)order.expired=true;
    buyerOrders.push(order);
  }
  const liveKeys=new Set(buyerOrders.filter(r=>!r.paid&&!r.expired&&marketDay<=r.issued+(r.desk==='bullion'?0:1)).map(orderKey));
  for(const p of [...kept,...storage.flatMap(b=>[...b.rack,...b.safe])]){
    if(p?.reservedFor&&!liveKeys.has(p.reservedFor))delete p.reservedFor;
  }
  const waypoint=a.stockRoute;
  const stockRoute=waypoint&&liveKeys.has(waypoint.key)&&Number.isInteger(waypoint.home)&&
    (waypoint.home===-1||city.homes[waypoint.home]&&(waypoint.home===0||list(a.homes).includes(waypoint.home)))?
    {key:waypoint.key,home:waypoint.home}:null;
  const v=a.visit&&typeof a.visit==='object'?a.visit:{};
  const visit={sites:[],role:'civilian',cash:0,stars:0,streak:0,serial:0,counter:0,counterWait:12,washing:0,washLeft:0,receipts:[],opened:!!(a.bank||a.earned),...v};
  if(!['police','civilian','criminal'].includes(visit.role))visit.role='civilian';
  const magazines={},reserveAmmo={};
  const gear=[...new Set(['crowbar',...list(a.gear),...(a.starterSidearm?[]:['pistol'])])];
  for(const [key,spec] of Object.entries(guns)){
    magazines[key]=ammoCount(a.magazines?.[key],spec.size,spec.size);
    reserveAmmo[key]=ammoCount(a.reserveAmmo?.[key],gear.includes(key)?spec.size:0,spec.reserveCap);
  }
  visit.serviceRounds=ammoCount(v.serviceRounds,guns.pistol.size,guns.pistol.size);
  visit.serviceReserve=ammoCount(v.serviceReserve,guns.pistol.size,guns.pistol.reserveCap);
  visit.trunkStock=ammoCount(v.trunkStock,48,48);
  return {starterSidearm:true,magazines,reserveAmmo,visit,kept,storage,marketDay,buyerOrders,stockRoute,bank:Math.max(0,Math.floor(Number(a.bank)||0)),earned:Math.max(0,Math.floor(Number(a.earned)||0)),
    gear,homes:[...new Set([0,...list(a.homes)])],
    weapon:['crowbar','pistol','smg'].includes(a.weapon)&&list(a.gear).includes(a.weapon)?a.weapon:'crowbar',muted:!!a.muted};
}
const account=loadAccount();audio.mute(account.muted);let saveWarned=false;
function save(){try{
  if(localStorage.getItem(storageKey)!==savedRevision){
    if(!saveWarned){saveWarned=true;hud.toast('另一窗口已更新存档，刷新以载入最新进度');}
    return false;
  }
  const next=JSON.stringify(account);localStorage.setItem(storageKey,next);savedRevision=next;return true;}catch(_){if(!saveWarned){saveWarned=true;hud.toast('浏览器存储不可用，本局进度仅保留到关闭页面')}return false;}}
const civilianPlayer=createPerson('player',0x2c765e);let player=civilianPlayer;scene.add(player.mesh);
const P={x:-7.95,z:11.65,yaw:-2.12,masked:false,hp:100,stamina:100,cash:0,get loot(){return this.cash+goodsValue},stars:0,seen:false,lastSeen:-100,
  unmask:0,removing:false,lock:null,progress:0,extract:0,arrest:0,lastHit:-99,attack:0,attackAt:-100,
  jamUntil:0,jamReady:0,vehicle:null,move:0,sprinting:false,exhausted:false,needsSprintRelease:false,runBlend:0,stridePhase:0,shake:0,weapon:account.weapon,faceMasked:false,maskClip:null,transfer:null,terminalWeight:0};
const lootCap=()=>account.gear.includes('pack')?12000:6500;
const multiplier=()=>1+Math.min(.8,Math.floor(P.cash/1000)*.10);
const keys=new Set(), officers=[],cars=[],crowd=[],barriers=[],particles=[];
let mode='play',time=0,simTick=0,camYaw=-2.12,camPitch=-.04,zoom=5.15,aimHold=0,fireHeld=false,lastNoise=-100,unseenClock=0,incidentAt=-99,failTime=0,failType='',doorGuard=0,stepClock=0,hudClock=0,drillClock=0,alertClock=0,claimClock=0,heartClock=0,inspectClock=0,reinforceClock=0,mouseSeenAt=-99;
let pointerWanted=false,lastMouse=null,lightingAnchor={x:1e5,z:1e5};
function syncEquipment(){player.equip(P.faceMasked,P.loot,P.weapon)}
function owns(i){return account.homes.includes(i)}
function updateHomes(){city.homes.forEach((h,i)=>{if(h.beacon)h.beacon.visible=owns(i)})}
function cancelPickup(){
  P.lock?.raise?.(0);P.lock?.dispense?.(0);P.lock=null;P.progress=0;
}
function clearHold(){cancelGunAction();cancelPickup();keys.clear();fireHeld=false;P.removing=false;P.unmask=0;lastMouse=null}
function blocked(x,z,r=.38){
  return Math.abs(x)>109-r||Math.abs(z)>109-r||city.blocks.some(b=>Math.abs(x-b.x)<b.w/2+r&&Math.abs(z-b.z)<b.d/2+r);
}
function walk(e,dx,dz,r=.38){
  const oldX=e.x,oldZ=e.z;
  if(!blocked(e.x+dx,e.z,r))e.x+=dx;
  if(!blocked(e.x,e.z+dz,r))e.z+=dz;
  return Math.hypot(e.x-oldX,e.z-oldZ);
}
// Liang–Barsky clipping in the horizontal plane; buildings occlude observation and camera follow.
function segmentHit(a,b,pad=0,eyeHeight=0){
  const dx=b.x-a.x,dz=b.z-a.z,invX=dx?1/dx:0,invZ=dz?1/dz:0;
  const minX=Math.min(a.x,b.x)-pad,maxX=Math.max(a.x,b.x)+pad,minZ=Math.min(a.z,b.z)-pad,maxZ=Math.max(a.z,b.z)+pad;
  let nearest=1;
  for(const k of city.blocks){
    if(k.height<eyeHeight)continue;
    const hw=k.w*.5,hd=k.d*.5;
    if(k.x+hw<minX||k.x-hw>maxX||k.z+hd<minZ||k.z-hd>maxZ)continue;
    const xl=(k.x-hw-pad-a.x)*invX,xh=(k.x+hw+pad-a.x)*invX;
    const zl=(k.z-hd-pad-a.z)*invZ,zh=(k.z+hd+pad-a.z)*invZ;
    const enter=Math.max(0,dx?Math.min(xl,xh):0,dz?Math.min(zl,zh):0);
    const exit=Math.min(1,dx?Math.max(xl,xh):1,dz?Math.max(zl,zh):1);
    if(enter<=exit)nearest=Math.min(nearest,enter);
  }
  return nearest;
}
const clearLine=(a,b)=>segmentHit(a,b)>.998;
function inCone(observer,target,radius,half){
  const d=dist(observer,target);return d<=radius&&(d<2.6||Math.abs(angle(toward(observer,target)-observer.yaw))<=half)&&clearLine(observer,target);
}
function jammed(e){return P.jamUntil>time&&dist(P,e)<=30}
function vantage(){return !!observedBy()||air.visible;}
function markAlert(level,atPlayer=true){
  if(onDuty()||visit.passage)return;
  if(level>P.stars){incidentAt=time;P.stars=clamp(level,1,5);audio.cue('whistle');hud.toast(['','巡警已接警','巡逻车已出动','特警增援 · 路口封锁','全区追捕','最高通缉'][P.stars]);reinforceClock=0;}
  if(atPlayer)recordContact(P,'incident');
}
const lastKnown={x:P.x,z:P.z};
function soundIncident(rad,level=1){lastNoise=time;if(officers.some(o=>o.active&&dist(o,P)<rad)||P.seen)markAlert(Math.max(level,P.stars));}
function maskKey(){
  if(P.vehicle||P.transfer||mode!=='play')return;
  if(!P.masked){if(['duty','patrol'].includes(visit.lesson))visit.lesson='free';P.masked=true;visit.role='criminal';recordVisit();startMaskClip();crowd.forEach(p=>{if(dist(p,P)<19&&clearLine(p,P))frighten(p,6);});if(vantage())markAlert(Math.max(1,P.stars));else hud.toast('1 撬棍 · 2 手枪 · 3 冲锋枪');}
  else hud.toast('本趟已是劫匪 · 从南部郡界出城可恢复平民身份');
}
function nearest(list,e,filter=()=>true){
  let best=null,bestDist=Infinity;for(const a of list){if(!filter(a))continue;const d=dist(a,e);if(d<bestDist){bestDist=d;best=a}}
  return {a:best,d:bestDist};
}

/* Compact street navigation grid. Searches are throttled and only run around occluding blocks. */
const navSize=73,cell=3,navMin=-108,walkable=new Uint8Array(navSize*navSize);
const toCell=(v)=>clamp(Math.round((v-navMin)/cell),0,navSize-1);
for(let j=0;j<navSize;j++)for(let i=0;i<navSize;i++)walkable[j*navSize+i]=!blocked(navMin+i*cell,navMin+j*cell,.55);
function nodeFor(v){const cx=toCell(v.x),cz=toCell(v.z);
  for(let r=0;r<4;r++)for(let z=cz-r;z<=cz+r;z++)for(let x=cx-r;x<=cx+r;x++){
    const k=z*navSize+x;if(x>=0&&z>=0&&x<navSize&&z<navSize&&walkable[k])return k;
  }return -1;
}
function searchPath(a,b){
  let s=nodeFor(a),end=nodeFor(b);if(s<0||end<0)return [];
  const parent=new Int16Array(navSize*navSize).fill(-1),queue=new Int16Array(navSize*navSize);
  let head=0,tail=1;queue[0]=s;parent[s]=s;
  while(head<tail&&parent[end]===-1){
    const k=queue[head++];for(const n of [k-1,k+1,k-navSize,k+navSize]){
      if(n<0||n>=walkable.length||Math.abs(n%navSize-k%navSize)>1||!walkable[n]||parent[n]!==-1)continue;
      parent[n]=k;queue[tail++]=n;
    }
  }
  if(parent[end]===-1)return [];
  const path=[];for(let k=end;k!==s;k=parent[k])path.push({x:navMin+k%navSize*cell,z:navMin+Math.floor(k/navSize)*cell});
  return path.reverse();
}
function steerWalker(e,goal,speed,dt){
  let waypoint=goal;
  if(segmentHit(e,goal,.42)<.998) {
    if(time>(e.nextPath||0)||!e.path){e.path=searchPath(e,goal);e.nextPath=time+.9+random()*.4;}
    if(e.path.length&&dist(e,e.path[0])<.9)e.path.shift();
    if(e.path.length)waypoint=e.path[0];
  }else{e.path=null;}
  e.yaw=turn(e.yaw,toward(e,waypoint),dt*8);
  const n=Math.min(speed*dt,dist(e,waypoint));
  return walk(e,Math.sin(e.yaw)*n,Math.cos(e.yaw)*n);
}
function groundLevel(x,z){return Math.abs(x-roadNear(x))>7.55&&Math.abs(z-roadNear(z))>7.55?.123:.036;}
function place(e){e.model.mesh.position.set(e.x,groundLevel(e.x,e.z)+(e.lift||0),e.z);e.model.mesh.rotation.y=e.yaw+Math.PI}
function newWalker(kind,x,z,yaw,color,route) {
  const model=createPerson(kind,color), e={kind,x,z,yaw,route,model,point:1,phase:random()*10,fear:0,
    active:true,stun:0,hp:kind==='swat'?135:78,nextShot:time+2+random()*2,animSpeed:0,kickX:0,kickZ:0,search:0};
  scene.add(model.mesh);place(e);if(kind==='police'||kind==='swat')model.equip(false,0,kind==='swat'?'smg':'pistol');model.pose(0,0,false,0);return e;
}
function sidewalkLoop(x,z,side=1){
  const off=9.15;return [{x:x+off,z:z+off},{x:x+48-off,z:z+off},{x:x+48-off,z:z+48-off},{x:x+off,z:z+48-off}][side<0?'reverse':'slice']();
}
function spawnCrowd() {
  const colors=[0xc66336,0x287594,0xd3aa49,0x588a76,0x966985,0x49578a,0xede1c8];
  for(let i=0;i<18;i++){
    const x=[-48,0,-48,0,-96,48][i%6],z=[0,0,-48,-48,0,0,48,-96][i%8];
    const route=sidewalkLoop(x,z,i%2?-1:1),k=i%4,r=route[k],n=route[(k+1)%4],t=.08+random()*.8;
    const e=newWalker('civilian',r.x+(n.x-r.x)*t,r.z+(n.z-r.z)*t,toward(r,n),colors[i%colors.length],route);
    e.point=(k+1)%4;
    if(i===0){e.x=-9.35;e.z=17.9;e.point=1;e.yaw=Math.PI;place(e);}
    crowd.push(e);
  }
}
function spawnCop(x,z,kind='police',yaw=Math.PI){
  const gx=clamp(Math.floor(x/48)*48,-96,48),gz=clamp(Math.floor(z/48)*48,-96,48);
  const route=sidewalkLoop(gx,gz);
  let o=officers.find(p=>p.reserve&&p.kind===kind);
  if(o){Object.assign(o,{x,z,yaw,route,active:true,reserve:false,stun:0,hp:kind==='swat'?135:78,nextShot:time+2.5,path:null,checkPoint:null});o.model.mesh.visible=true;place(o);}
  else{o=newWalker(kind,x,z,yaw,kind==='swat'?0x344451:0x293c54,route);officers.push(o);}
  o.point=route.indexOf(nearest(route,o).a);o.brain='patrol';return o;
}
function trafficLoop(x1,z1,x2,z2,clockwise){
  const lane=2.65;
  const route=clockwise?[[x1-lane,z1-lane],[x2+lane,z1-lane],[x2+lane,z2+lane],[x1-lane,z2+lane]]:
    [[x1+lane,z1+lane],[x1+lane,z2-lane],[x2-lane,z2-lane],[x2-lane,z1+lane]];
  return route.map(([x,z])=>({x,z}));
}
function newCar(kind,color,x,z,yaw,route=null,unit=null){
  const model=createCar(unit==='duty'?'serviceCruiser':unit==='swat'?'swatVan':unit==='collector'?'collector':kind,color),c={kind,unit,color,x,z,yaw,model,route,point:1,speed:0,vx:0,vz:0,door:0,
    cruise:5+random()*3,disabled:0,steer:0,roll:0,lift:0,impact:0,driven:false,doorSide:-1,bodyPitch:0,bodyRoll:0,pitchRate:0,rollRate:0,slip:0,throttle:0,policeMode:"patrol"};
  scene.add(model.mesh);place(c);cars.push(c);return c;
}
function vehiclePopulation(){
  const paint=[0xda432e,0xe9b636,0xe4e7df,0x498aa0,0x2b6e6e,0xb0b4b3,0x8f3d4d];
  newCar('sport',0xdf5834,-5.9,15.7,Math.PI);
  newCar('sedan',0xf1d494,5.9,-13.8,0);
  newCar('suv',0x486f6d,-6.1,-31,Math.PI);
  newCar('sport',0xe3b12f,54,-21,0);
  newCar('sedan',0x447c78,18,-42.1,-Math.PI/2);
  const luxury=city.targets.find(t=>t.type==='car'||t.type==='luxury');
  if(luxury){const c=newCar('sport',0xcd403b,luxury.x,luxury.z,Math.PI,null,'collector');c.lootTarget=luxury;collectorJob.car=c;collectorJob.origin={x:c.x,z:c.z,yaw:c.yaw};c.model.showCash(true);}
  const routes=[[-48,-48,0,48,1],[0,-48,48,48,0],[-48,0,48,48,1],[-48,-96,0,0,0],[0,-48,96,0,1],[-96,-48,-48,48,1],[0,0,48,96,0],[-48,0,0,96,0]];
  routes.forEach(([x1,z1,x2,z2,d],i)=>{
    const r=trafficLoop(x1,z1,x2,z2,d),k=(i+1)%4,a=r[k],b=r[(k+1)%4],t=.12+random()*.65;
    const c=newCar(['sedan','suv','sport'][i%3],paint[i%7],a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t,toward(a,b),r);
    c.point=(k+1)%4;
  });
  const patrol=trafficLoop(0,-96,48,0,true);
  const c=newCar('police',0x14191d,2.65,-69,0,patrol);c.point=3;
}
function carFits(x,z,yaw){
  const fx=Math.sin(yaw),fz=Math.cos(yaw);
  return [-1.52,0,1.52].every(n=>!blocked(x+fx*n,z+fz*n,.84));
}
function toggleCar(){
  if(mode!=='play'||P.transfer||time<doorGuard)return;
  const c=P.vehicle||nearest(cars,P,c=>(onDuty()?c===patrolCar:c.kind!=='police')&&!c.disabled&&clearLine(P,c)).a;
  if(!c||(!P.vehicle&&dist(c,P)>4)){hud.toast('靠近轿车或跑车，然后按 G');return;}
  if(P.vehicle&&Math.abs(c.speed)>8){hud.toast('先减速再下车');return;}
  if(!P.vehicle&&isCollectorCar(c)){
    if(collectorJob.mode==='cooldown'){hud.toast('这辆车的委托已经结束');return;}
    if(collectorJob.mode==='ready'&&!P.masked){hud.toast('戴上面具，再选择车内现钞或整车委托');return;}
  }
  beginTransfer(c,!!P.vehicle);
}
function crash(c,amount=1){
  if(time<c.impact)return;c.impact=time+.55;
  if(!isCollectorCar(c)||collectorJob.mode!=='delivery')audio.cue('crash');
  P.shake=Math.max(P.shake,.22*amount);
  burst(c.x+Math.sin(c.yaw)*1.8,.65,c.z+Math.cos(c.yaw)*1.8,'spark',12);
}
function displaceCar(c,dx,dz,dt){
  const nx=c.x+dx,nz=c.z+dz;
  if(!clearCrewForCar(c,nx,nz)){c.speed=c.vx=c.vz=0;return;}
  if(c===P.vehicle)for(const b of barriers){
    if(!hitsBoard(c,nx,nz,b))continue;
    if(Math.abs(c.speed)<=5){
      if(!hitsBoard(c,c.x,c.z,b)||dist({x:nx,z:nz},b)<=dist(c,b)){c.speed=c.vx=c.vz=0;return;}
    }else{
      collectorHit(c,b,Math.abs(c.speed),'路障冲撞');b.broken=true;b.fall=0;b.fallYaw=c.yaw;b.baseQuat=b.mesh.quaternion.clone();crash(c);c.speed*=.9;
    }
  }
  if(carFits(nx,nz,c.yaw)){c.x=nx;c.z=nz;return;}
  if(Math.abs(c.speed)>5&&P.vehicle===c)crash(c);
  const slideX=carFits(nx,c.z,c.yaw),slideZ=carFits(c.x,nz,c.yaw);
  const normal=slideX&&!slideZ?Math.abs(c.vz):slideZ&&!slideX?Math.abs(c.vx):Math.hypot(c.vx,c.vz);
  collectorHit(c,'wall',normal,'车身碰擦建筑');
  if(slideX)c.x=nx;
  if(carFits(c.x,nz,c.yaw))c.z=nz;
  c.speed*=Math.exp(-dt*12);c.vx*=.5;c.vz*=.5;
}
const chassis={
  sport:{top:35,accel:15.2,brake:26,lock:.48,grip:8.8,weight:.77,wheelbase:2.56},
  sedan:{top:28,accel:10.9,brake:20.6,lock:.50,grip:6.1,weight:1,wheelbase:2.76},
  suv:{top:24,accel:9.4,brake:18.7,lock:.47,grip:5.4,weight:1.24,wheelbase:2.90}
};
function suspension(c,pitch,roll,dt){
  c.pitchRate+=((pitch-c.bodyPitch)*91-c.pitchRate*14)*dt;
  c.rollRate+=((roll-c.bodyRoll)*77-c.rollRate*12)*dt;
  c.bodyPitch+=c.pitchRate*dt;c.bodyRoll+=c.rollRate*dt;
}
function drive(c,dt){
  const f=chassis[c.kind]||chassis.sedan;
  const throttle=Number(keys.has('KeyW'))-Number(keys.has('KeyS'));
  const steer=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));
  const handbrake=keys.has('Space')||keys.has('ShiftLeft')||keys.has('ShiftRight');
  const prev=c.speed;c.throttle=throttle;
  if(throttle){
    const brake=throttle*c.speed<-.15;
    const force=brake?f.brake:f.accel*(1-.57*clamp(Math.abs(c.speed)/f.top,0,1));
    c.speed+=throttle*force*dt;
  }else c.speed*=Math.exp(-dt*(handbrake?1.8:.62));
  c.speed=clamp(c.speed,-9,f.top);
  c.steer+=(steer-c.steer)*(1-Math.exp(-dt*(c.kind==='sport'?9:6)));
  const atSpeed=clamp(Math.abs(c.speed)/f.top,0,1);
  const wheelAngle=c.steer*f.lock/(1+atSpeed*1.50);
  const yawRate=clamp(c.speed/f.wheelbase*Math.tan(wheelAngle)*(handbrake?1.39:1),-2.12,2.12);
  const yaw=c.yaw-yawRate*dt;
  if(carFits(c.x,c.z,yaw))c.yaw=yaw;
  const fx=Math.sin(c.yaw),fz=Math.cos(c.yaw),rightX=-fz,rightZ=fx;
  const forward=c.vx*fx+c.vz*fz,side=c.vx*rightX+c.vz*rightZ;
  const lateral=side*Math.exp(-dt*(handbrake?1.2:f.grip));
  const speed=forward+(c.speed-forward)*(1-Math.exp(-dt*12));
  c.vx=fx*speed+rightX*lateral;c.vz=fz*speed+rightZ*lateral;
  c.slip+=(Math.abs(lateral)-c.slip)*(1-Math.exp(-dt*9));
  displaceCar(c,c.vx*dt,c.vz*dt,dt);
  const acceleration=(c.speed-prev)/dt;
  suspension(c,clamp(acceleration*.0037*f.weight,-.125,.092),clamp(yawRate*c.speed*.0055*f.weight,-.17,.17),dt);
  for(const prop of city.props){
    if(prop.broken||dist(c,prop)>(prop.r||.4)+1.48)continue;
    if(Math.abs(c.speed)>5){collectorHit(c,prop,Math.abs(c.speed)*.76,'碰撞街边设施');prop.broken=true;prop.fall=0;prop.fallYaw=c.yaw;prop.baseQuat=prop.mesh.quaternion.clone();crash(c);c.speed*=.9;}
    else c.speed*=.96;
  }
  for(const other of cars){
    if(other===c||dist(c,other)>2.65)continue;
    const h=toward(c,other),push=Math.max(.045,Math.abs(c.speed)*dt*.8);
    const closing=(c.vx-other.vx)*Math.sin(h)+(c.vz-other.vz)*Math.cos(h);
    collectorHit(c,other,closing,other.kind==='police'?'警车碰撞':'车辆碰撞');
    if(carFits(other.x+Math.sin(h)*push,other.z+Math.cos(h)*push,other.yaw)){other.x+=Math.sin(h)*push;other.z+=Math.cos(h)*push;}
    if(Math.abs(c.speed)>7&&time>=c.impact){crash(c);other.disabled=2.6;other.roll=.28;other.speed=0;c.speed*=.68;if(other.kind==='police')markAlert(Math.max(2,P.stars));}
  }
  P.x=c.x;P.z=c.z;P.yaw=c.yaw;P.move=Math.abs(c.speed);
  if(c.lootTarget){c.lootTarget.x=c.x;c.lootTarget.z=c.z}
}
function roadNear(v){return city.streets.reduce((a,n)=>Math.abs(n-v)<Math.abs(a-v)?n:a)}
function tickCars(dt){
  updateTeam();
  for(const c of cars){
    c.roll*=Math.exp(-dt*3);c.disabled=Math.max(0,c.disabled-dt);
    const boarding=P.transfer?.car===c;
    if(boarding){
      const brake=Math.min(Math.abs(c.speed),dt*24);
      c.speed-=Math.sign(c.speed)*brake;
      c.vx=Math.sin(c.yaw)*c.speed;c.vz=Math.cos(c.yaw)*c.speed;
      displaceCar(c,c.vx*dt,c.vz*dt,dt);
      suspension(c,brake>0?-.05:0,0,dt);
      transferPose(dt);
    }else if(c===P.vehicle){drive(c,dt);seatPlayer(c);}
    else if(!c.disabled&&c.kind==='police'&&P.stars&&(P.stars>=2||dispatch.vehicle)&&!jammed(c)){
      drivePursuit(c,dt);
    }
    else if(c===getawayCar&&visit.incident?.state==='braking'){brakeEscapeCar(c,dt);}
    else if(c.route&&!c.disabled){
      c.policeMode='patrol';c.roadPath=null;c.searchPoint=null;
      let goal=c.route[c.point];if(dist(c,goal)<1.9){c.point=(c.point+1)%c.route.length;goal=c.route[c.point]}
      const h=toward(c,goal);c.yaw=turn(c.yaw,h,dt*3);
      let desired=c.cruise;if(!P.vehicle&&dist(c,P)<4&&Math.abs(angle(toward(c,P)-c.yaw))<.8)desired=0;
      if(cars.some(o=>o!==c&&dist(c,o)<4.6&&Math.abs(angle(toward(c,o)-c.yaw))<.57))desired=0;
      c.speed+=(desired-c.speed)*Math.min(1,dt*3);
      displaceCar(c,Math.sin(c.yaw)*c.speed*dt,Math.cos(c.yaw)*c.speed*dt,dt);
    }else if(c!==P.vehicle){c.speed*=Math.exp(-dt*5);}
    place(c);c.model.mesh.rotation.z=c.roll;
    if(c===patrolCar)c.model.supplyLocker(besideDutyTrunk(),visit.trunkStock,dt);
    c.model.animate(time,c.speed,c.steer,(c===patrolCar&&visit.siren)||(c.kind==='police'&&P.stars&&(P.stars>=2||dispatch.vehicle)&&!jammed(c)),day===3,c.door,c.doorSide,{pitch:c.bodyPitch,roll:c.bodyRoll,alarmFlash:collectorLampPulse(c)});
    if(c.lootTarget){c.lootTarget.x=c.x;c.lootTarget.z=c.z;}
  }
  tickJointCrew(dt);
}
function reinforcements(){
  if(!P.stars)return;
  const active=officers.filter(o=>o.active).length,desired=[0,2,3,4,6,8][P.stars];
  const spawnPoints=[];
  for(const x of city.streets)for(const z of city.streets)for(const side of [-1,1]){
    const p={x:x+side*8.2,z:z+8.2};const d=dist(lastKnown,p);if(d>29&&d<74&&!blocked(p.x,p.z,.5))spawnPoints.push(p);
  }
  const p=nearest(spawnPoints,lastKnown).a||{x:0,z:48};
  const needSwat=P.stars>=3&&!officers.some(o=>o.active&&o.kind==='swat');
  const kind=P.stars>=3?'swat':'police';
  if((active<desired||needSwat)&&(officers.length<12||officers.some(o=>o.reserve&&o.kind===kind)))spawnCop(p.x,p.z,kind,toward(p,lastKnown));
  if(P.stars>=2&&cars.filter(c=>c.kind==='police'&&c.unit!=='swat').length<(P.stars>=4?3:2)){
    let arrival=null,score=-Infinity;
    for(const x of city.streets)for(const z of city.streets){
      const v={x:x+2.7,z},d=dist(lastKnown,v);if(d<36||d>73)continue;
      const hidden=!clearLine(P,v)||Math.abs(angle(toward(P,v)-camYaw))>1.1;
      const rank=(hidden?45:0)-Math.abs(d-53);
      if(rank>score){score=rank;arrival=v;}
    }
    const v=arrival||{x:roadNear(p.x)+2.7,z:roadNear(p.z)};
    const c=newCar('police',0x161b1e,v.x,v.z,toward(v,lastKnown),trafficLoop(-48,-48,48,48,true));c.point=0;c.unitSide=-1;
  }
  if(P.stars>=3&&!barriers.length&&!dispatch.vehicle){
    const j={x:roadNear(lastKnown.x),z:roadNear(lastKnown.z)};
    j.z+=j.z>=48?-48:48;
    roadblock(j,true,Math.sign(j.z-lastKnown.z)||1);
  }
}
function patrol(e,dt,speed){
  const goal=e.route[e.point];if(dist(e,goal)<1)e.point=(e.point+1)%e.route.length;
  return steerWalker(e,e.route[e.point],speed,dt)/dt;
}
function frighten(e,seconds){
  if(e.fear<=0){e.startle=.78;e.refuge=null;}
  e.fear=Math.max(e.fear,seconds);
}
function updateCrowd(dt){
  for(const e of crowd){
    if(P.masked&&dist(P,e)<12&&clearLine(P,e))frighten(e,3.5);e.fear=Math.max(0,e.fear-dt);
    let speed,gesture=null;
    if(e.startle>0){
      const phase=1-e.startle/.78;e.startle=Math.max(0,e.startle-dt);
      e.yaw=turn(e.yaw,toward(e,P),dt*8);
      const back=ease(.2,.62,phase)*.96*dt;
      speed=walk(e,-Math.sin(e.yaw)*back,-Math.cos(e.yaw)*back)/dt;
      gesture={type:'startle',phase,weight:1};
    }else if(e.fear>0){
      if(!e.refuge||time>e.rethink){e.refuge=e.route.reduce((a,b)=>dist(b,P)>dist(a,P)?b:a);e.rethink=time+1.2}
      speed=steerWalker(e,e.refuge,3.85,dt)/dt;
    }else speed=patrol(e,dt,1.03);
    place(e);e.model.pose(time+e.phase,Math.min(1,speed/3),e.fear>0&&e.startle<=0,0,gesture);
  }
}
function damage(n){
  if(mode!=='play')return;P.hp=Math.max(0,P.hp-n);P.lastHit=time;P.shake=.15;
  if(P.hp<=0)fail('WASTED');
}
function updateOfficers(dt){
  let touched=false;
  for(const o of officers){
    if(!o.active){if(!o.reserve&&time>o.returnAt&&dist(o,P)>20&&officers.filter(other=>other.active).length<Math.max(2,P.stars+2)){o.active=true;o.hp=o.kind==='swat'?135:78;o.model.mesh.visible=true;}continue}
    if(o.cordonDuty)continue;
    o.stun=Math.max(0,o.stun-dt);let v=0;
    if(o.stun>0){walk(o,o.kickX*dt,o.kickZ*dt);o.kickX*=.9;o.kickZ*=.9;}
    else if(P.stars){
      const los=inCone(o,P,o.kind==='swat'?31:24,.9);
      o.brain=los?'chase':'search';let goal=los?P:lastKnown;
      if(!los&&dispatch.phase==='search')goal=footSearch(o);
      else {o.searchId=-1;o.searchTimeout=Infinity;}
      const d=dist(o,P);
      if(!los||d>1.25)v=policeWalk(o,goal,o.kind==='swat'?4.0:3.65,dt);
      else o.yaw=toward(o,P);
      if(los&&d<1.65&&!P.vehicle)touched=true;
      if(los&&d<19&&d>2&&time>o.nextShot){
        o.nextShot=time+(P.stars>=3?1.75:3.5)+random()*1.4;
        if((o.kind==='swat'||P.stars>=2||P.weapon!=='crowbar')&&(P.vehicle||clearShot(o,P))){beam(o,P,0xf9b773);if(random()<.62)damage(P.vehicle?2:3+P.stars);audio.cue('shot');}
      }
    }else{
      o.brain='patrol';const room=city.roomAt(o.x,o.z);
      v=room?.people?roomWalk(o,room,room.porch,1.35,dt):patrol(o,dt,1.23);
    }
    if(o.fromVan)separateReleasedCrew(o);
    place(o);o.model.pose(time+o.phase,Math.min(1,v/3.6),v>2.3,time>o.nextShot-.2?.5:0);
  }
  P.arrest=touched?P.arrest+dt:Math.max(0,P.arrest-dt*2);
  if(P.arrest>=2.8)fail('BUSTED');
}

function standDown(){
  clearJoint();airOff();team.plan=team.stage=null;team.retry=0;resetWitnesses();dispatch.vehicle=null;dispatch.vx=dispatch.vz=0;dispatch.phase='quiet';
  for(const c of cars)if(c.kind==='police'){c.roadPath=null;c.searchPoint=null;c.policeMode='patrol';}
  for(const o of officers){o.checkPoint=null;o.searchId=-1;o.fromVan=false;}
  for(const b of barriers)removeBoard(b);
  barriers.length=0;
  for(const o of officers.slice(2)){o.active=false;o.reserve=true;o.model.mesh.visible=false;}
}

/* All units share one dispatch record. Only observations and incident reports write it. */
const dispatch={vehicle:null,vx:0,vz:0,source:'',searchId:0,phase:'quiet'};
function recordContact(point,source,car){
  lastKnown.x=point.x;lastKnown.z=point.z;P.lastSeen=time;unseenClock=0;
  dispatch.source=source;dispatch.vx=car?.vx||0;dispatch.vz=car?.vz||0;
  const handoff=car&&dispatch.vehicle!==car;
  if(car!==undefined)dispatch.vehicle=car;
  if(handoff){
    markAlert(Math.max(2,P.stars),false);audio.cue('dispatch');
    hud.toast('目击车辆 · 巡逻车接手追击');
  }
}
function observedBy(){
  if(officers.some(o=>o.active&&!o.cordonDuty&&o.stun<=0&&inCone(o,P,o.kind==='swat'?31:24,.90)))return 'foot';
  if(cars.some(c=>c.kind==='police'&&!c.disabled&&!jammed(c)&&inCone(c,P,P.stars&&P.vehicle?42:30,.88)))return 'cruiser';
  if(city.cameras.some(c=>!jammed(c)&&inCone(c,P,15,.51)))return 'camera';
  return '';
}
function pursuitPhase(){
  const phase=!P.stars?'quiet':time-P.lastSeen>.85?'search':dispatch.vehicle?'vehicle':'foot';
  if(phase!==dispatch.phase){
    if(phase==='search'){
      dispatch.searchId++;
      if(joint.active||P.stars===5){
        joint.searchFix={...lastKnown};joint.sectors=searchSectors(joint.searchFix);
        let slot=0;for(const c of cars)if(c.kind==='police')c.searchSlot=slot++;
      }
    }else joint.searchFix=null;
    dispatch.phase=phase;
  }
}
function footSearch(o){
  if(o.searchId!==dispatch.searchId){
    o.searchId=dispatch.searchId;o.searchStep=0;o.searchWait=0;o.searchTimeout=time+Math.max(6,dist(o,lastKnown)/3+3);o.checkPoint={...lastKnown};
  }
  if(dist(o,o.checkPoint)<1.15||time>o.searchTimeout){
    if(!o.searchWait)o.searchWait=time+1.05;
    if(time<o.searchWait){o.yaw+=.65/60;return o;}
    o.searchWait=0;o.searchTimeout=time+5;
    for(let i=0;i<8;i++){
      const a=o.phase+(++o.searchStep)*2.40,r=3+(o.searchStep%3)*2.5;
      const p={x:lastKnown.x+Math.sin(a)*r,z:lastKnown.z+Math.cos(a)*r};
      if(!blocked(p.x,p.z,.42)){o.checkPoint=p;break;}
    }
  }
  return o.checkPoint;
}
function streetProjection(p){
  const x=roadNear(p.x),z=roadNear(p.z);
  const ns=Math.abs(p.x-x)<Math.abs(p.z-z);
  return {ns,axis:ns?x:z,x:ns?x:clamp(p.x,-96,96),z:ns?clamp(p.z,-96,96):z};
}
function cornersOn(p){
  const v=p.ns?p.z:p.x,lo=clamp(Math.floor(v/48)*48,-96,96),hi=clamp(Math.ceil(v/48)*48,-96,96);
  return (lo===hi?[lo]:[lo,hi]).map(k=>p.ns?{x:p.axis,z:k}:{x:k,z:p.axis});
}
// A route starts and ends on road segments; intermediate turns are actual intersections.
function cruiserRoute(c,goal){
  const a=streetProjection(c),b=streetProjection(goal);
  if(a.ns===b.ns&&a.axis===b.axis)return [b];
  let best=null,cost=Infinity;
  for(const from of cornersOn(a))for(const to of cornersOn(b)){
    for(const elbow of [{x:from.x,z:to.z},{x:to.x,z:from.z}]){
      let prev=c,len=0;const path=[];
      for(const p of [from,elbow,to,b]){
        const d=dist(prev,p);if(d<1.4)continue;
        if(!path.length)len+=Math.abs(angle(toward(c,p)-c.yaw))*1.4;
        len+=d;path.push(p);prev=p;
      }
      if(len<cost){cost=len;best=path;}
    }
  }
  return best?.length?best:[b];
}
function cruiserSearch(c){
  if(c.searchId!==dispatch.searchId||!c.searchPoint){
    c.searchId=dispatch.searchId;c.searchLeg=0;c.searchPoint=joint.searchFix?sectorSearchPoint(c):streetProjection(lastKnown);c.searchWait=0;
  }
  if(dist(c,c.searchPoint)<3){
    if(!c.searchWait)c.searchWait=time+.75;
    if(time>c.searchWait){
      if(joint.searchFix){
        c.searchLeg++;c.searchPoint=sectorSearchPoint(c);c.searchWait=0;return c.searchPoint;
      }
      const a=streetProjection(lastKnown),offset=[15,-12,23,-19][(c.searchLeg++)%4]*(c.unitSide||1);
      c.searchPoint={x:a.x+(a.ns?0:offset),z:a.z+(a.ns?offset:0)};
      c.searchPoint.x=clamp(c.searchPoint.x,-96,96);c.searchPoint.z=clamp(c.searchPoint.z,-96,96);c.searchWait=0;
    }
  }
  return c.searchPoint;
}
function drivePursuit(c,dt){
  const viaAir=dispatch.source==='air'&&air.lastReport&&air.lastReport.time===P.lastSeen;
  const fix=viaAir?air.lastReport:lastKnown;
  if(viaAir)c.lastAirReport=fix;
  const searching=dispatch.phase==='search',tracked=!!dispatch.vehicle;
  c.policeMode=searching?'search':tracked?'chase':'respond';
  let point=searching?cruiserSearch(c):{x:fix.x+clamp(dispatch.vx*.36,-7,7),z:fix.z+clamp(dispatch.vz*.36,-7,7)};
  const plan=team.plan;
  if(!searching&&joint.order&&joint.van===c){
    c.policeMode=joint.order.deployed===null?'dispatchVan':'holdGate';
    point=joint.order.edge;
    if(joint.order.arrived!==null){c.speed=c.vx=c.vz=0;return;}
  }else if(!searching&&plan?.car===c){
    if(dist(c,plan.feed)<3.6)plan.approaching=false;
    c.policeMode='intercept';point=plan.approaching?plan.feed:plan.edge;
  }else if(!searching&&plan?.tail===c){
    // Follow the observed car from behind while the partner covers its front.
    const speed=Math.hypot(dispatch.vx,dispatch.vz);
    const gap=speed>1?Math.min(6,speed*.42)/speed:0;
    point={x:lastKnown.x-dispatch.vx*gap,z:lastKnown.z-dispatch.vz*gap};
  }else if(!searching&&team.stage?.car===c){c.policeMode='stage';point=team.stage.feed;}
  if(!searching&&P.stars===2){
    const tail=collectorTailGoal(c);
    if(tail){c.policeMode='collectorTail';point=tail;}
  }
  const end=streetProjection(point);
  if(!c.roadPath||!c.roadEnd||dist(end,c.roadEnd)>6||c.roadMode!==c.policeMode){
    c.roadPath=cruiserRoute(c,end);c.roadEnd=end;c.roadMode=c.policeMode;
  }
  while(c.roadPath.length>1&&dist(c,c.roadPath[0])<3.2)c.roadPath.shift();
  const next=c.roadPath.length===1?end:c.roadPath[0];c.destination=next;
  const d=dist(c,next),h=toward(c,next),delta=angle(h-c.yaw);
  const turnLimit=Math.abs(delta)>1.1?5:Math.abs(delta)>.55?9:30;
  const covering=c.policeMode==='intercept'||c.policeMode==='dispatchVan'||c.policeMode==='holdGate';
  const stopSpeed=c.roadPath.length===1?Math.max(0,(d-(covering?.45:1.6))*(covering?2:1.6)):Math.max(7,d*1.3);
  // The lead cruiser closes first. A trailing unit leaves room for turns and braking.
  const chaseLimit=16+P.stars*1.5+(c.unitSide===-1?0:1);
  const max=covering?23:searching?8:tracked?Math.min(chaseLimit,14+Math.hypot(dispatch.vx,dispatch.vz)*.60):12;
  let desired=Math.min(max,turnLimit,stopSpeed);
  for(const ahead of cars){
    if(ahead===c||ahead.kind!=='police'||ahead.disabled)continue;
    const gap=dist(c,ahead);
    if(gap<8&&Math.abs(angle(toward(c,ahead)-c.yaw))<.57&&Math.abs(angle(ahead.yaw-c.yaw))<.9)
      desired=Math.min(desired,Math.max(0,ahead.speed+(gap-5.4)*1.9));
  }
  c.speed+=clamp(desired-c.speed,-14*dt,7*dt);
  if(d>.8)c.yaw=turn(c.yaw,h,Math.min(1,dt*(c.speed<8?4:2.4)));
  c.vx=Math.sin(c.yaw)*c.speed;c.vz=Math.cos(c.yaw)*c.speed;
  displaceCar(c,c.vx*dt,c.vz*dt,dt);
}

// One cruiser stays with the last sighting. The other can commit to a cross street.
const team={plan:null,stage:null,next:0,retry:0};
const gateInner=3.25,gateOuter=7.35;
function crossPoint(j,ns,side,offset){
  return {x:j.x+(ns?side*offset:0),z:j.z+(ns?0:side*offset)};
}
function gatePositions(j,ns,sign){
  const line={x:j.x+(ns?0:sign*4.6),z:j.z+(ns?sign*4.6:0)};
  return [-1,1].map(side=>crossPoint(line,ns,side,(gateOuter+gateInner)/2));
}
function gateSiteClear(pieces){
  return pieces.every(p=>!blocked(p.x,p.z,.8)&&dist(p,P)>=11&&!cars.some(c=>dist(p,c)<3.5));
}
function roadblock(j,ns,sign,unit='patrol',delivered=null){
  if(barriers.some(b=>b.jx===j.x&&b.jz===j.z))return false;
  const pieces=gatePositions(j,ns,sign);
  if(!gateSiteClear(pieces))return false;
  if(barriers.length>=8){
    const old=barriers.find(b=>dist(P,b)>78&&dist(j,b)>60);
    if(!old)return;
    for(let i=barriers.length-1;i>=0;i--){
      const b=barriers[i];if(b.jx!==old.jx||b.jz!==old.jz)continue;
      removeBoard(b);barriers.splice(i,1);
    }
  }
  const width=gateOuter-gateInner;
  for(const [i,p] of pieces.entries()){
    const mesh=delivered?delivered[i]:StreetModels.makeGate(unit,width);
    mesh.position.set(p.x,0,p.z);mesh.rotation.set(0,ns?0:Math.PI/2,0);
    mesh.scale.set(1,1,1);scene.add(mesh);
    barriers.push({...p,mesh,ns,unit,jx:j.x,jz:j.z,width,broken:false});
  }
  return true;
}
function removeBoard(b){scene.remove(b.mesh);}
// Separating axes for the car and the two individual rectangular boards.
function hitsBoard(c,x,z,b){
  if(b.broken||Math.abs(x-b.x)>5||Math.abs(z-b.z)>5)return false;
  const dx=x-b.x,dz=z-b.z,s=Math.sin(c.yaw),k=Math.cos(c.yaw);
  const bx=b.ns?b.width/2:.38,bz=b.ns?.38:b.width/2;
  return Math.abs(dx)<bx+2.15*Math.abs(s)+.99*Math.abs(k)
      && Math.abs(dz)<bz+2.15*Math.abs(k)+.99*Math.abs(s)
      && Math.abs(dx*s+dz*k)<2.15+bx*Math.abs(s)+bz*Math.abs(k)
      && Math.abs(dx*k-dz*s)<.99+bx*Math.abs(k)+bz*Math.abs(s);
}
function nearbyStage(units){
  const j={x:roadNear(lastKnown.x),z:roadNear(lastKnown.z)};
  if(dist(j,lastKnown)>27)return null;
  if(team.stage&&dist(team.stage.j,j)<1&&units.includes(team.stage.car))return team.stage;
  let best=null,cost=Infinity;
  for(const c of units){
    const dx=c.x-j.x,dz=c.z-j.z,ns=Math.abs(dx)>Math.abs(dz);
    const side=Math.sign(ns?dx:dz)||1,feed=crossPoint(j,ns,side,12);
    const score=dist(c,feed)+Math.abs(angle(toward(c,feed)-c.yaw));
    if(score<cost){best={j,car:c,ns,side,feed};cost=score;}
  }
  return best;
}
function interceptPlan(units,ns,sign,speed){
  const along=ns?'z':'x',across=ns?'x':'z',axis=roadNear(lastKnown[across]);
  let best=null,bestScore=Infinity;
  for(const k of city.streets){
    const lead=(k-lastKnown[along])*sign;
    if(lead<Math.max(12,speed*1.25)||lead>112)continue;
    const j={[along]:k,[across]:axis};
    for(const c of units)for(const side of [-1,1]){
      const feed=crossPoint(j,ns,side,12),edge=crossPoint(j,ns,side,5.3);
      const route=cruiserRoute(c,feed);
      let length=0,prev=c;for(const wp of route){length+=dist(prev,wp);prev=wp;}
      // Approach from the cross street, never double back through the target junction.
      if(dist(c,feed)>8&&route.some((wp,i)=>i<route.length-1&&dist(wp,j)<3))continue;
      const eta=length/19+dist(feed,edge)/9+Math.abs(angle(toward(c,feed)-c.yaw))*.22;
      const playerEta=lead/Math.max(9,speed);
      if(eta>playerEta+1.4)continue;
      const score=lead*.045+Math.max(0,eta-playerEta)*4+eta*.36;
      if(score<bestScore){bestScore=score;best={car:c,j,ns,side,sign,feed,edge,approaching:dist(c,feed)>3.5};}
    }
  }
  return best;
}
function updateTeam(){
  if(time<team.next)return;team.next=time+.14;
  updateJoint();
  if(P.stars===5){team.plan=team.stage=null;return;}
  if(P.stars<3||dispatch.phase==='search'){team.plan=team.stage=null;return;}
  const units=cars.filter(c=>c.kind==='police'&&c.unit!=='swat'&&!c.disabled&&!jammed(c));
  if(units.length<2){team.plan=team.stage=null;return;}
  if(!dispatch.vehicle){team.plan=null;team.stage=nearbyStage(units);return;}
  const speed=Math.hypot(dispatch.vx,dispatch.vz);
  if(speed<2.4&&!team.plan)return;
  const ns=Math.abs(dispatch.vz)>Math.abs(dispatch.vx),sign=Math.sign(ns?dispatch.vz:dispatch.vx);
  if(team.plan){
    const p=team.plan,remaining=((p.ns?p.j.z:p.j.x)-(p.ns?lastKnown.z:lastKnown.x))*p.sign;
    if(units.includes(p.car)&&units.includes(p.tail)&&remaining>-6&&(speed<4||(p.ns===ns&&p.sign===sign)))return;
    team.plan=null;team.retry=time+.45;
  }
  team.stage=null;
  if(speed<2.4||time<team.retry)return;
  team.retry=time+.5;const plan=interceptPlan(units,ns,sign,speed);
  if(plan){
    plan.tail=nearest(units,lastKnown,c=>c!==plan.car).a;
    team.plan=plan;roadblock(plan.j,ns,sign);hud.toast('前方路口出现围堵');
  }
}

// Local +Z is the nose. Body panels share the fuselage section profile.
function makeAirUnit(){
  const root=new THREE.Group(),body=new THREE.Group();root.add(body);scene.add(root);
  root.name='Pacific Police / Air 01';root.visible=false;
  const paint=c=>new THREE.MeshLambertMaterial({color:c});
  const white=paint(0xe2e7e5),navy=paint(0x1d3240),metal=paint(0x53646b),glass=paint(0x43697d),tip=paint(0xe2b356);
  const lamp=new THREE.MeshBasicMaterial({color:0xffdf9d});
  function part(parent,geo,mat,x=0,y=0,z=0){
    const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
  }
  function rod(from,to,r,mat,r2=r){
    const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to),dir=b.clone().sub(a);
    const m=part(body,new THREE.CylinderGeometry(r2,r,dir.length(),8),mat);
    m.position.copy(a).lerp(b,.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());return m;
  }
  const sections=[[-2.65,.22,.31,.16],[-1.85,.87,.93,.08],[-.85,1.04,1.10,.05],[.68,1.05,1.08,.04],[1.72,.92,.90,-.03],[2.46,.55,.57,-.21],[2.82,.05,.13,-.24]];
  function hullPoint(i,a,expand=1){
    const [z,w,h,y]=sections[i];return [Math.sin(a)*w*expand,y+Math.cos(a)*h*expand,z];
  }
  function panels(i0,i1,a0,a1,count,mat,expand=1){
    const pos=[];for(let i=i0;i<i1;i++)for(let k=0;k<count;k++){
      const a=a0+(a1-a0)*k/count,b=a0+(a1-a0)*(k+1)/count;
      const A=hullPoint(i,a,expand),B=hullPoint(i,b,expand),C=hullPoint(i+1,b,expand),D=hullPoint(i+1,a,expand);
      pos.push(...A,...D,...B,...B,...D,...C);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();part(body,g,mat);
  }
  panels(0,6,-Math.PI,Math.PI,24,white);
  panels(0,6,1.83,Math.PI*2-1.83,14,navy,1.022);
  for(const s of [-1,1]){
    for(const [i,a,b] of [[2,.54,1.48],[3,.36,1.54],[4,.12,1.55],[5,.09,1.42]]){
      panels(i,i+1,s<0?-b:a,s<0?-a:b,6,glass,1.045);
    }
    for(const i of [2,3,4,5]){
      const top=i>=4?.28:.48,base=i>=4?1.55:1.47;
      for(let j=0;j<4;j++)rod(hullPoint(i,s*(top+(base-top)*j/4),1.052),
        hullPoint(i,s*(top+(base-top)*(j+1)/4),1.052),.028,navy);
    }
    rod([s*1.055,-.08,-.70],[s*1.055,-.08,-.45],.035,metal);
    rod([s*.40,1.19,-.98],[s*.51,1.27,-1.72],.19,metal,.21);
    rod([s*.51,1.27,-1.72],[s*.515,1.273,-1.75],.153,navy);
    rod([s*.85,-.56,-1.36],[s*1.13,-1.42,-1.45],.073,metal);
    rod([s*.88,-.52,1.09],[s*1.13,-1.42,1.15],.073,metal);
    rod([s*1.13,-1.42,-2.10],[s*1.13,-1.42,1.99],.082,navy);
    rod([s*1.13,-1.42,1.99],[s*1.12,-1.18,2.35],.082,navy);
  }
  rod([0,.18,-2.05],[0,.77,-6.18],.43,navy,.13);
  rod([0,.69,-5.61],[0,1.97,-6.17],.22,white,.11);
  const fin=new THREE.Shape();
  fin.moveTo(-5.36,.66);fin.lineTo(-5.94,2.26);fin.lineTo(-6.48,2.38);fin.lineTo(-6.29,.56);fin.closePath();
  const rudder=part(body,new THREE.ExtrudeGeometry(fin,{depth:.10,bevelEnabled:false}),white,-.05);
  rudder.rotation.y=-Math.PI/2;
  part(body,new THREE.BoxGeometry(2.18,.08,.49),white,0,.69,-4.78);
  const engine=part(body,new THREE.SphereGeometry(1,12,8),navy,0,.93,-.61);engine.scale.set(.63,.48,1.33);
  rod([0,1.10,-.26],[0,1.72,-.26],.12,metal);
  const rotor=new THREE.Group();rotor.position.set(0,1.69,-.26);body.add(rotor);
  for(let i=0;i<4;i++){
    const blade=new THREE.Group();blade.rotation.y=i*Math.PI/2;rotor.add(blade);
    part(blade,new THREE.BoxGeometry(.19,.045,4.59),navy,0,0,2.54);
    part(blade,new THREE.BoxGeometry(.19,.047,.43),tip,0,0,5.05);
  }
  const tail=new THREE.Group();tail.position.set(.21,1.28,-5.99);body.add(tail);
  for(let i=0;i<2;i++)part(tail,new THREE.BoxGeometry(.06,1.61,.13),navy).rotation.x=i*Math.PI/2;
  const scope=part(body,new THREE.SphereGeometry(.28,10,8),metal,0,-.92,1.08);
  part(scope,new THREE.SphereGeometry(.15,8,6),lamp,0,-.13,.13);
  const sign=document.createElement('canvas');sign.width=256;sign.height=64;
  const g=sign.getContext('2d');g.fillStyle='#233b4b';g.fillRect(0,0,256,64);g.fillStyle='#edf4ef';g.font='bold 42px Arial';g.textAlign='center';g.fillText('POLICE',128,46);
  const tex=new THREE.CanvasTexture(sign);tex.encoding=THREE.sRGBEncoding;
  const signMat=new THREE.MeshLambertMaterial({map:tex});
  for(const s of [-1,1])part(body,new THREE.PlaneGeometry(1.48,.37),signMat,s*1.06,-.17,-.12).rotation.y=s*Math.PI/2;
  const beacon=part(body,new THREE.SphereGeometry(.12,8,6),new THREE.MeshBasicMaterial({color:0xff3c36}),0,1.99,-6.18);
  const beam=part(root,new THREE.CylinderGeometry(1,.025,1,24,1,true),new THREE.MeshBasicMaterial({color:0xffe6a9,transparent:true,opacity:.055,depthWrite:false,side:THREE.DoubleSide}));
  beam.castShadow=false;
  const glow=document.createElement('canvas');glow.width=glow.height=64;
  const ctx=glow.getContext('2d'),grad=ctx.createRadialGradient(32,32,0,32,32,32);
  grad.addColorStop(0,'rgba(255,247,203,.85)');grad.addColorStop(.64,'rgba(255,231,163,.50)');grad.addColorStop(1,'rgba(255,231,163,0)');
  ctx.fillStyle=grad;ctx.fillRect(0,0,64,64);
  const pool=part(root,new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(glow),transparent:true,opacity:.54,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));
  pool.rotation.x=-Math.PI/2;pool.castShadow=false;
  return {root,body,rotor,tail,beacon,beam,pool};
}
const air={mode:'off',view:null,x:0,y:32,z:0,vx:0,vz:0,angle:0,clock:0,visible:false,fix:{x:0,z:0},radioAt:0,reports:0,reason:'',ground:''};
const airRay=new THREE.Ray(),airHit=new THREE.Vector3(),airAim=new THREE.Vector3(),airUp=new THREE.Vector3(0,1,0);
function airBlock(origin,target){
  airRay.origin.copy(origin);airRay.direction.subVectors(target,origin);
  let closest=airRay.direction.lengthSq(),hit=null;airRay.direction.normalize();
  for(const volume of city.airVolumes){
    if(!airRay.intersectBox(volume.box,airHit))continue;
    const d=airHit.distanceToSquared(origin);if(d<closest){closest=d;hit=volume;}
  }
  return hit;
}
function airOff(){
  air.mode='off';air.visible=false;if(air.view)air.view.root.visible=false;
}
function tickAir(dt){
  if(P.stars<4){if(air.mode!=='off')airOff();return;}
  if(air.mode==='off'){
    air.view??=makeAirUnit();air.view.root.visible=true;air.mode='acquire';air.visible=false;
    Object.assign(air.fix,lastKnown);air.x=clamp(lastKnown.x-33,-112,112);air.z=clamp(lastKnown.z-24,-112,112);
    air.y=35;air.angle=Math.atan2(air.x-air.fix.x,air.z-air.fix.z);air.vx=air.vz=0;air.clock=air.radioAt=air.reports=0;
    air.reason='';air.lastReport=null;air.lastVisual=-1;hud.toast('警航 01 已到场');audio.cue('dispatch');
  }
  const v=air.view;air.clock+=dt;
  const origin=v.body.position;origin.set(air.x,air.y,air.z);airAim.set(P.x,P.vehicle?1.45:1.55,P.z);
  // Test visual contact every physics tick so a roof immediately stops radio updates and extraction gating.
  const cover=city.airVolumes.find(o=>o.shelter&&P.x>=o.box.min.x&&P.x<=o.box.max.x&&P.z>=o.box.min.z&&P.z<=o.box.max.z);
  const sweepX=air.fix.x+8*Math.sin(air.angle*2),sweepZ=air.fix.z+8*Math.cos(air.angle*2);
  const inSweep=air.mode==='track'||(air.mode==='acquire'?dist(P,air.fix)<60:Math.hypot(P.x-sweepX,P.z-sweepZ)<16);
  const far=dist(air,P)>67;
  const obstruction=(!cover&&!far&&inSweep)?airBlock(origin,airAim):null;
  air.blockHeight=obstruction?.box.max.y||0;
  air.reason=cover?.kind||(obstruction?'building':far?'range':!inSweep?'outside':'');
  air.visible=!air.reason;
  if(air.visible){
    air.mode='track';air.lastVisual=time;air.fix.x=P.x;air.fix.z=P.z;
  }else if(air.mode==='track'||air.mode==='acquire'){
    air.mode='search';air.clock=0;
    air.angle=Math.atan2(air.x-air.fix.x,air.z-air.fix.z);
  }
  const search=air.mode==='search';air.angle+=dt*(search?.43:.18);
  const radius=search?Math.min(27,16+air.clock*.8):23;
  const tx=clamp(air.fix.x+radius*Math.sin(air.angle),-112,112),tz=clamp(air.fix.z+radius*Math.cos(air.angle),-112,112);
  const dx=tx-air.x,dz=tz-air.z,k=Math.min(1,19/Math.max(1,Math.hypot(dx,dz)));
  air.vx+=(dx*k-air.vx)*(1-Math.exp(-2.8*dt));air.vz+=(dz*k-air.vz)*(1-Math.exp(-2.8*dt));air.x+=air.vx*dt;air.z+=air.vz*dt;
  let height=26;for(const o of city.airVolumes){
    const b=o.box;if(air.x>b.min.x-12&&air.x<b.max.x+12&&air.z>b.min.z-12&&air.z<b.max.z+12)height=Math.max(height,b.max.y+6);
  }
  air.y+=clamp(height-air.y,-3*dt,10*dt);origin.set(air.x,air.y+.15*Math.sin(time*2),air.z);
  v.body.rotation.order='YXZ';v.body.rotation.y=turn(v.body.rotation.y,toward(air,air.fix),dt*2.1);
  v.body.rotation.z=.045*Math.sin(air.angle);v.body.rotation.x=.04;v.rotor.rotation.y+=dt*30;v.tail.rotation.x+=dt*48;
  v.beacon.visible=time%1.16<.15;
  const sweep=search?8:0;
  airAim.set(air.fix.x+Math.sin(air.angle*2)*sweep,.16,air.fix.z+Math.cos(air.angle*2)*sweep);
  const stop=airBlock(origin,airAim);
  if(stop){airRay.intersectBox(stop.box,airHit);airAim.copy(airHit);}
  const len=origin.distanceTo(airAim),r=len*.079;
  v.pool.visible=!stop||Math.abs(airAim.y-stop.box.max.y)<.03;v.pool.position.copy(airAim);v.pool.position.y+=.03;v.pool.scale.set(2*r,2*r,1);
  v.beam.position.copy(origin).lerp(airAim,.5);v.beam.scale.set(r,len,r);
  v.beam.quaternion.setFromUnitVectors(airUp,airAim.sub(origin).normalize());v.beam.material.opacity=day===3?.12:.046;
}

// A five-star roadblock is an assignment to a physical vehicle.
// Only an airborne sighting can issue it. Ground sightings can still continue a pursuit.
const joint={active:false,van:null,order:null,retry:0,searchFix:null,sectors:[],crew:[],spent:false};
function clearJoint(){
  releaseCrew();joint.crew=[];joint.spent=false;
  if(joint.active&&joint.van){
    const index=cars.indexOf(joint.van);if(index>=0)cars.splice(index,1);
    joint.van.model.mesh.visible=false;
  }
  joint.active=false;joint.order=null;joint.searchFix=null;joint.sectors=[];joint.retry=0;
}
function jointOrder(report){
  const dx=Math.sin(report.heading),dz=Math.cos(report.heading),ns=Math.abs(dz)>Math.abs(dx);
  const along=ns?'z':'x',across=ns?'x':'z',sign=Math.sign(ns?dz:dx),axis=roadNear(report[across]);
  const corners=city.streets.map(k=>({j:{[along]:k,[across]:axis},lead:(k-report[along])*sign}))
    .filter(a=>a.lead>=Math.max(28,report.speed*2.7)&&a.lead<=132).sort((a,b)=>a.lead-b.lead);
  for(const {j,lead} of corners){
    if(barriers.some(b=>b.jx===j.x&&b.jz===j.z))continue;
    let best=null,bestCost=Infinity;
    for(const side of [-1,1]){
      const edge=crossPoint(j,ns,side,8),start=crossPoint(j,ns,side,report.speed>16?25:37);
      const from=joint.active?joint.van:start;
      if(!joint.active&&(Math.abs(start.x)>101||Math.abs(start.z)>101||dist(start,P)<40||cars.some(c=>dist(c,start)<5)))continue;
      let len=0,prev=from;
      for(const p of cruiserRoute(from,edge)){len+=dist(prev,p);prev=p;}
      if(report.speed>5&&len/19+2.7>lead/report.speed+.3)continue;
      const cost=len+(!joint.active&&clearLine(P,start)?10:0);
      if(cost<bestCost){best={j,edge,start,ns,sign,report,issued:time,arrived:null,deployed:null};bestCost=cost;}
    }
    if(best)return best;
  }
  return null;
}
function dispatchVan(order){
  const p=order.start,yaw=toward(p,order.edge);
  if(!joint.van)joint.van=newCar('police',0x343f44,p.x,p.z,yaw,null,'swat');
  else{
    const c=joint.van;
    Object.assign(c,{x:p.x,z:p.z,yaw,speed:0,vx:0,vz:0,disabled:0,roll:0,impact:0,roadPath:null,searchPoint:null,searchId:-1,lastAirReport:null});
    c.model.mesh.visible=true;place(c);cars.push(c);
  }
  joint.active=true;
}
function updateJoint(){
  const report=air.lastReport;
  if(P.stars!==5||!air.visible||!report||report.level!==5||time-report.time>1){
    cancelJointOrder();return;
  }
  const van=joint.van;
  if(joint.active&&(van.disabled||jammed(van))){cancelJointOrder();return;}
  const order=joint.order;
  if(order){
    const along=order.ns?'z':'x',across=order.ns?'x':'z';
    const remaining=(order.j[along]-report[along])*order.sign;
    const heading=order.ns?Math.cos(report.heading):Math.sin(report.heading);
    if(remaining < -11||Math.abs(order.j[across]-report[across])>15||(report.speed>4&&heading*order.sign<.5)){
      cancelJointOrder();joint.retry=time+.45;return;
    }
    if(order.arrived===null&&dist(van,order.edge)<1.2&&van.speed<1.3&&gateSiteClear(gatePositions(order.j,order.ns,order.sign)))startCrew(order);
    return;
  }
  if(joint.spent||time<joint.retry)return;
  joint.retry=time+.65;const next=jointOrder(report);if(!next)return;
  if(!joint.active)dispatchVan(next);
  joint.order=next;joint.van.lastAirReport=report;
  hud.toast('警航报点 · 特警车驶向前方路口');
}
// Choose real street segments once per loss of contact, including at the map boundary.
function searchSectors(fix){
  const center=streetProjection(fix),junction={x:roadNear(fix.x),z:roadNear(fix.z)};
  const points=[center];
  function add(x,z){
    if(Math.abs(x)<=96&&Math.abs(z)<=96&&points.every(p=>Math.hypot(p.x-x,p.z-z)>3))points.push({x,z});
  }
  if(dist(center,junction)<16){
    for(const step of [13,21,7,26])for(const sign of [-1,1]){
      add(junction.x+sign*step,junction.z);
      add(junction.x,junction.z+sign*step);
    }
  }else{
    for(const delta of [10,-10,19,-19,25,-25,5,-5])
      add(center.x+(center.ns?0:delta),center.z+(center.ns?delta:0));
  }
  return points;
}
function sectorSearchPoint(c){
  if(c.searchSlot===undefined)c.searchSlot=cars.filter(car=>car.kind==='police').indexOf(c);
  const count=cars.reduce((n,car)=>n+(car.kind==='police'?1:0),0);
  const slot=c.searchSlot%joint.sectors.length;
  const available=1+Math.floor((joint.sectors.length-1-slot)/count);
  return joint.sectors[slot+(c.searchLeg%available)*count];
}
// The driver stays with the van. The two passengers become regular foot units
// when the checkpoint is passed or their assignment is called off.
function crewSnapshot(){
  return joint.crew.map(m=>({side:m.side,phase:m.phase,x:m.actor.x,z:m.actor.z,yaw:m.actor.yaw,
    active:m.actor.active,insideCar:m.phase!=='exit'&&cars.some(c=>crewHull(c,m.actor.x,m.actor.z)),board:m.board?.visible?{x:m.board.position.x,y:m.board.position.y,z:m.board.position.z,extension:m.board.scale.x}:null}));
}
function releaseCrew(){
  const van=joint.van;if(van){van.door=0;van.doorSide=-1;}
  for(const m of joint.crew){
    if(!m.actor.cordonDuty)continue;
    if(m.phase==='exit'){
      // The order can be cancelled while a passenger still occupies a seat.
      m.actor.x=m.stand.x;m.actor.z=m.stand.z;m.actor.lift=0;place(m.actor);
    }
    if(m.board&&!m.installed){scene.remove(m.board);m.board=null;}
    m.actor.cordonDuty=false;m.actor.nextShot=time+1.4;
    m.phase='released';m.actor.path=null;m.actor.searchId=-1;
  }
}
function cancelJointOrder(){
  if(joint.order)releaseCrew();
  joint.order=null;
}
function startCrew(order){
  const van=joint.van,positions=gatePositions(order.j,order.ns,order.sign);
  const face=order.ns?Math.atan2(0,-order.sign):Math.atan2(-order.sign,0);
  // Use the two separate front door hinges. Each carrier walks past a bumper
  // before crossing to the other side of the vehicle, if necessary.
  const root={x:van.x,y:0,z:van.z};
  const plans=positions.map((p,i)=>{
    const goal={x:p.x-.37*Math.sin(face),z:p.z-.37*Math.cos(face)};
    const local=localPoint({...goal,y:0},root,van.yaw+Math.PI);
    return {p,goal,local,index:i};
  });
  const sorted=plans.slice().sort((a,b)=>a.local.x-b.local.x);
  for(const [i,plan] of sorted.entries()){
    const side=i?1:-1,a=van.model.anchors(side);
    const seat=carWorld(van,{...a.seat,x:side*Math.abs(a.seat.x)}),stand=carWorld(van,a.stand);
    const actor=spawnCop(seat.x,seat.z,'swat',van.yaw);
    actor.cordonDuty=true;actor.fromVan=true;actor.brain='deploy';actor.nextShot=Infinity;
    const board=StreetModels.makeGate('swat',gateOuter-gateInner);
    board.visible=false;scene.add(board);
    const path=[];
    if(plan.local.x*side<1.22){
      const end=plan.local.z>=0?2.7:-2.7;
      path.push(carWorld(van,{x:side*1.53,y:0,z:end}));
      if(plan.local.x*side<-.9)path.push(carWorld(van,{x:-side*1.40,y:0,z:end}));
    }
    path.push(plan.goal);
    joint.crew[plan.index]={actor,side,seat,stand,path,goal:plan.goal,target:plan.p,face,board,installed:false,phase:'exit',started:time};
  }
  van.doorSide=0;van.speed=van.vx=van.vz=0;order.arrived=time;joint.spent=true;
  if(dist(P,van)<43)audio.cue('latch');
}
function tickJointCrew(dt){
  const van=joint.van,order=joint.order;
  if(!order||order.arrived===null)return;
  if(order.deployed!==null){
    if(joint.crew.some(m=>!m.actor.active||m.actor.stun>0))releaseCrew();
    return;
  }
  if(joint.crew.some(m=>!m.actor.active||m.actor.stun>0)||dist(van,order.edge)>3.0){
    cancelJointOrder();return;
  }
  const elapsed=time-order.arrived;
  van.door=ease(0,.35,elapsed)*(1-ease(.92,1.32,elapsed));
  let ready=true;
  for(const m of joint.crew){
    const a=m.actor;let lower=0,speed=0,gesture;
    if(elapsed<1.05){
      const t=clamp(elapsed/1.05,0,1),p=ease(.23,.82,t);
      a.x=m.seat.x+(m.stand.x-m.seat.x)*p;a.z=m.seat.z+(m.stand.z-m.seat.z)*p;
      a.yaw=turn(van.yaw,van.yaw-m.side*Math.PI/2,ease(.20,.82,t));
      a.lift=(m.seat.y-groundLevel(van.x,van.z))*(1-ease(.30,.77,t));
      gesture={type:'exit',side:m.side,phase:t,weight:1};
    }else{
      a.lift=0;
      if(m.phase==='exit'){m.phase='carry';m.board.visible=true;}
      if(m.phase==='carry'){
        const next=m.path[0];speed=walkCarrier(a,next,dt);
        if(dist(a,next)<.23){m.path.shift();if(!m.path.length){m.phase='place';m.started=time;}}
      }
      if(m.phase==='place'||m.phase==='ready'){
        const t=ease(0,.74,time-m.started);lower=t;
        a.yaw=turn(a.yaw,m.face,dt*10);
        a.x+=(m.goal.x-a.x)*dt*12;a.z+=(m.goal.z-a.z)*dt*12;
        if(t===1)m.phase='ready';
      }
      gesture={type:'gate',phase:lower,weight:1};
      const mesh=m.board;
      const carriedX=a.x+.37*Math.sin(a.yaw),carriedZ=a.z+.37*Math.cos(a.yaw);
      mesh.position.set(carriedX+(m.target.x-carriedX)*lower,.40*(1-lower),carriedZ+(m.target.z-carriedZ)*lower);
      mesh.rotation.y=turn(a.yaw,order.ns?0:Math.PI/2,lower);
      mesh.scale.x=.24+.76*lower;
    }
    place(a);a.model.pose(time+a.phase,Math.min(1,speed/3.85),.32,0,gesture);
    if(m.phase!=='ready')ready=false;
  }
  if(ready&&roadblock(order.j,order.ns,order.sign,'swat',joint.crew.map(m=>m.board))){
    for(const m of joint.crew){m.phase='guard';m.installed=true;m.actor.model.pose(time,0,0,0);}
    order.deployed=time;hud.toast('特警已布好路障 · 留意挡板间的空隙');audio.cue('dispatch');
  }else if(elapsed>11||joint.crew.some(m=>dist(m.target,P)<8)){
    if(P.vehicle&&dist(P,order.j)<15)hud.toast('抢先通过 · 特警未能封住路口');
    cancelJointOrder();
  }
}

// Floor footprint, in game metres, with a small clearance for a carrier's torso.
function crewHull(c,x,z,cx=c.x,cz=c.z){
  const dx=x-cx,dz=z-cz;
  if(Math.abs(dx)>2.9||Math.abs(dz)>2.9)return false;
  const sin=Math.sin(c.yaw),cos=Math.cos(c.yaw);
  return Math.abs(dx*cos-dz*sin)<1.17&&Math.abs(dx*sin+dz*cos)<2.42;
}
function walkCarrier(actor,target,dt){
  // Move on the preplanned path while the upper body turns towards the next leg.
  // This keeps the inside foot from cutting through a van corner at low speed.
  const distance=dist(actor,target),stride=Math.min(3.85*dt,distance);
  if(distance<.001)return 0;
  const dx=(target.x-actor.x)*stride/distance,dz=(target.z-actor.z)*stride/distance;
  actor.yaw=turn(actor.yaw,toward(actor,target),dt*10);
  if(cars.some(c=>crewHull(c,actor.x+dx,actor.z+dz)))return 0;
  return walk(actor,dx,dz)/dt;
}
function clearCrewForCar(c,nx,nz){
  if(!joint.order||joint.order.arrived===null||c===joint.van)return true;
  const hit=joint.crew.find(m=>m.actor.cordonDuty&&m.actor.active&&crewHull(c,m.actor.x,m.actor.z,nx,nz));
  if(!hit)return true;
  if(c===P.vehicle&&Math.abs(c.speed)>3){
    cancelJointOrder();hit.actor.stun=.65;hit.actor.kickX=c.vx*.22;hit.actor.kickZ=c.vz*.22;return true;
  }
  return false;
}

// Officers handed to the regular foot pursuit can be squeezed between two cars.
// Project to the closest unoccupied edge before posing them, including during hit stun.
function separateReleasedCrew(a){
  const vehicle=cars.find(c=>crewHull(c,a.x,a.z));
  if(!vehicle)return;
  const local=localPoint({x:a.x,y:0,z:a.z},vehicle,vehicle.yaw+Math.PI);
  const candidates=[];
  for(const side of [-1,1]){
    candidates.push([side*1.27,local.z],[local.x,side*2.54]);
    for(const end of [-1,1])candidates.push([side*1.33,end*2.56]);
  }
  let best=null,cost=Infinity;
  for(const [x,z] of candidates){
    const point=carWorld(vehicle,{x,y:0,z});
    const distance=dist(point,a);
    if(distance>=cost||blocked(point.x,point.z,.34)||cars.some(c=>crewHull(c,point.x,point.z)))continue;
    best=point;cost=distance;
  }
  if(best){a.x=best.x;a.z=best.z;}
}

/* Room navigation uses the same wall and furnishing footprints as player movement.
   The street grid is deliberately coarser; switch at the sidewalk apron. */
const groceryRoomName='24/7 便利店';
const occupiedRooms=city.rooms.filter(room=>room.people);
const roomRadius=.33, roomStep=.46;
const residentModels=new Map();
let dispatchUntil=0;

function roomGrid(room){
  const gate=room.name==='太平洋银行'?Math.round(city.vaultDoor.amount*4):0;
  if(room.grid?.gate===gate)return room.grid;
  const left=room.x-room.w*.5-5,top=room.z-room.d*.5-5;
  const cols=Math.ceil((room.w+10)/roomStep)+1,rows=Math.ceil((room.d+10)/roomStep)+1;
  const coords=new Array(cols*rows),open=new Uint8Array(coords.length);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const k=j*cols+i,x=left+i*roomStep,z=top+j*roomStep;
    coords[k]={x,z};open[k]=!blocked(x,z,roomRadius+.025);
  }
  return room.grid={left,top,cols,rows,coords,open,gate,
    parent:new Int32Array(coords.length),queue:new Int32Array(coords.length)};
}
function gridNode(g,p){
  const cx=Math.round((p.x-g.left)/roomStep),cz=Math.round((p.z-g.top)/roomStep);
  let best=-1,bestDist=Infinity;
  for(let j=Math.max(0,cz-2);j<=Math.min(g.rows-1,cz+2);j++){
    for(let i=Math.max(0,cx-2);i<=Math.min(g.cols-1,cx+2);i++){
      const k=j*g.cols+i,d=dist(p,g.coords[k]);
      if(g.open[k]&&d<bestDist&&segmentHit(p,g.coords[k],roomRadius)>.998){best=k;bestDist=d;}
    }
  }
  return best;
}
function localPath(room,start,end){
  const g=roomGrid(room),s=gridNode(g,start),t=gridNode(g,end);
  if(s<0||t<0)return [];
  const {parent,queue,open,cols}=g;parent.fill(-1);parent[s]=s;queue[0]=s;
  let head=0,tail=1;
  while(head<tail&&parent[t]<0){
    const k=queue[head++];
    for(const next of [k-1,k+1,k-cols,k+cols]){
      if(next<0||next>=open.length||Math.abs(next%cols-k%cols)>1||!open[next]||parent[next]>=0)continue;
      parent[next]=k;queue[tail++]=next;
    }
  }
  if(parent[t]<0)return [];
  const path=[end];for(let k=t;k!==s;k=parent[k])path.push(g.coords[k]);
  path.push(g.coords[s]);return path.reverse();
}
function roomWalk(actor,room,goal,speed,dt){
  let next=goal;
  if(segmentHit(actor,goal,roomRadius+.005)<.998){
    if(!actor.localRoute||dist(goal,actor.routeGoal)>.6||time>=actor.repathAt){
      actor.localRoute=localPath(room,actor,goal);actor.routeGoal={x:goal.x,z:goal.z};actor.repathAt=time+.85;
    }
    const points=actor.localRoute;
    while(points.length>1&&segmentHit(actor,points[1],roomRadius+.005)>.998)points.shift();
    if(!points.length)return 0;
    next=points[0];
  }else actor.localRoute=null;
  const d=dist(actor,next);if(d<.008)return 0;
  const ratio=Math.min(1,speed*dt/d);actor.yaw=turn(actor.yaw,toward(actor,next),dt*9);
  return walk(actor,(next.x-actor.x)*ratio,(next.z-actor.z)*ratio,roomRadius)/dt;
}
function policeWalk(o,goal,speed,dt){
  const current=city.roomAt(o.x,o.z),target=city.roomAt(goal.x,goal.z);
  if(current?.people&&current!==target){
    const door=current.sidePorch&&dist(goal,current.sidePorch)<dist(goal,current.porch)?current.sidePorch:current.porch;
    return roomWalk(o,current,door,speed,dt);
  }
  if(target?.people){
    if(Math.abs(o.x-target.x)<target.w*.5+4.6&&Math.abs(o.z-target.z)<target.d*.5+4.6)
      return roomWalk(o,target,goal,speed,dt);
    return steerWalker(o,target.porch,speed,dt)/dt;
  }
  return steerWalker(o,goal,speed,dt)/dt;
}
function resident(room,kind,point,index){
  return {room,kind,index,x:point.x,z:point.z,yaw:point.yaw,station:point,state:index?'browse':'serve',
    stop:Math.max(0,index-1),clock:index?1.2+index*.57:0,phase:index*2.17+room.entry.x*.13,
    speed:0,model:null,localRoute:null};
}
for(const r of occupiedRooms){
  const teller=r.name==='太平洋银行';
  r.residents=[resident(r,teller?'teller':'clerk',r.people.clerk,0),
    resident(r,'caller',r.people.stops[0],1),resident(r,'browser',r.people.stops[1],2)];
  r.witnessTime=0;r.reported=false;r.nextScan=0;
}
function showResident(a,on){
  if(!!a.model===on)return;
  let kind=a.kind;
  if(a.room.name==='太平洋银行'&&a.index)kind=a.kind==='caller'?'bankCaller':'bankVisitor';
  if(a.room.name===groceryRoomName)kind=['marketClerk','marketRunner','marketShopper'][a.index];
  let pool=residentModels.get(kind);if(!pool){pool=[];residentModels.set(kind,pool);}
  if(!on){a.model.mesh.visible=false;pool.push(a.model);a.model=null;return;}
  const colors={clerk:0xc0ae84,teller:0xdfd8c0,caller:0x447c8b,browser:0xb56c49};
  a.model=pool.pop()||createPerson(kind,colors[a.kind]);
  if(!a.model.mesh.parent)scene.add(a.model.mesh);
  a.model.mesh.visible=true;place(a);
}
function changeResident(a,state){
  if(state==='serve')a.room.nextScan=0;
  a.state=state;a.clock=0;a.localRoute=null;
}
// Voices follow the resident who actually speaks. A witnessed mask interrupts checkout mid-sentence.
const marketDialogue={next:0,turn:0,exchange:0,inside:false,alarmAt:0};
const bankRoom=occupiedRooms.find(r=>r.name==='太平洋银行');
const bankDialogue={next:0,turn:0,exchange:0,inside:false};
const tellerLines=[['bankWelcome','bankDeposit'],['bankSign','bankSigned']];
const checkoutLines=[['bag','bagReply'],['receipt','receiptReply']];
function residentSpeech(id,a,urgent=false){
  if(dist(P,a)>24)return;
  if(audio.speak(id,a,urgent))positionResidentSpeech();
}
function positionResidentSpeech(){
  const a=audio.line?.actor;if(!a)return;
  const d=dist(P,a),pan=((P.x-a.x)*Math.cos(camYaw)+(a.z-P.z)*Math.sin(camYaw))/Math.max(1,d);
  const throughWall=!clearLine(P,a)&&city.roomAt(P.x,P.z)!==city.roomAt(a.x,a.z);
  audio.placeSpeech(d,clamp(pan,-1,1),throughWall||!!P.vehicle);
}
function counterConversation(r,inside,dialogue,lines){
  if(dialogue.alarmAt&&time>=dialogue.alarmAt&&audio.line?.id!=='gasp'){
    dialogue.alarmAt=0;
    if(r.witnessTime)residentSpeech('callOut',r.residents[1],true);
  }
  if(!inside||P.masked||r.witnessTime){
    dialogue.inside=false;dialogue.turn=0;return;
  }
  if(!dialogue.inside){dialogue.inside=true;dialogue.next=time+.48;}
  if(time<dialogue.next||audio.line||r.residents[0].state!=='serve')return;
  const pair=lines[dialogue.exchange%lines.length];
  if(dialogue.turn===0){
    const customer=r.residents[r===bankRoom?1:2];
    if(!['browse','walk'].includes(customer.state)||dist(customer,r.residents[0])>7.5)return;
    dialogue.customer=customer;residentSpeech(pair[0],r.residents[0]);dialogue.turn=1;dialogue.next=time+1.5;
  }else{
    residentSpeech(pair[1],dialogue.customer);dialogue.turn=0;dialogue.exchange++;dialogue.next=time+11;
  }
}
function beginWitnessEvent(r){
  r.witnessTime=time;r.reported=false;r.witnessPoint={x:P.x,z:P.z};r.lastThreat=time;
  const grocery=r.name===groceryRoomName;
  for(const a of r.residents){
    const reaction=grocery?['hands','flee','duck'][a.index]:a.index===0?'hands':a.kind==='caller'?'call':'flee';
    changeResident(a,reaction);
  }
  if(r===bankRoom)residentSpeech('bankCry',r.residents[2],true);
  if(grocery){
    audio.stopSpeech();residentSpeech('gasp',r.residents[2],true);marketDialogue.alarmAt=time+.86;
  }
  hud.toast(grocery?'店员举起双手，顾客冲向门口':r.name+' · 有人正在报警');
}
function reportRoom(r,level=1){
  r.reported=true;
  if(r===bankRoom)r.alarmUntil=time+42;
  markAlert(Math.max(level,P.stars),false);
  if(!P.seen&&r.lastThreat>=P.lastSeen){recordContact(r.witnessPoint,'witness');}
  dispatchUntil=time+18;unseenClock=0;
  // Distant shops also need a street response. Keep existing patrols on their routes until dispatched.
  const nearestCop=nearest(officers,r.porch,o=>o.active);
  if(nearestCop.d>38){
    const street=nearest(city.streets.flatMap(x=>city.streets.map(z=>({x:x+8.3,z:z+8.3}))),r.porch,
      p=>!city.roomAt(p.x,p.z)&&!blocked(p.x,p.z,.5)&&dist(p,P)>16);
    if(street.a&&(officers.length<12||officers.some(o=>o.reserve&&o.kind==='police')))
      spawnCop(street.a.x,street.a.z,'police',toward(street.a,r.entry));
  }
  if(dist(P,r.entry)<38){
    audio.cue('dispatch');hud.toast(level===2?'店员的电话已接通 · 巡逻车接警':r.name+' · 报警已接通，巡警正在赶来');
  }
}
// This clerk waits until the cashier interaction ends. An actual phone call
// continues after the player's exit and reports only the last witnessed position.
function updateGroceryClerk(r,a){
  const atTill=P.lock?.type==='store'&&P.lock.room===r.name;
  if(atTill||a.state==='drawer')marketTill.setOpenFraction?.(atTill?ease(.23,.79,P.progress):0);
  if(!r.witnessTime&&atTill)beginWitnessEvent(r);
  if(storeJob.active&&!storeJob.reported&&(storeJob.back||storeJob.wrong>0)&&a.state!=='phone'){
    if(!r.witnessTime){
      r.witnessTime=time;r.lastThreat=time;r.witnessPoint={...r.people.clerk};
      for(const customer of r.residents.slice(1))changeResident(customer,customer.index===1?'flee':'duck');
    }
    changeResident(a,'phone');a.chimed=false;
    if(dist(P,a)<24){
      audio.tone(743,743,.09,.09);audio.tone(897,897,.10,.08,'sine',.17);
      hud.toast('后仓传来动静 · 店员正在拨号');
    }
  }
  if(a.state==='phone'){
    if(!storeJob.active||storeJob.reported){
      changeResident(a,'shelter');return;
    }
    storeJob.call=Math.min(1,(a.clock+Math.min(2,storeJob.wrong)*1.9)/6.0);
    if(!a.chimed&&storeJob.call>=.64){
      a.chimed=true;
      if(dist(P,a)<24){audio.tone(610,560,.14,.07,'triangle');residentSpeech('phone',a,true);}
    }
    if(storeJob.call>=1){
      storeJob.reported=true;reportRoom(r,2);changeResident(a,'shelter');
    }
  }else if(r.witnessTime){
    if(storeJob.active&&a.state!=='shelter')changeResident(a,'shelter');
    else if(!storeJob.active&&atTill&&a.state!=='drawer')changeResident(a,'drawer');
    else if(!storeJob.active&&!atTill&&a.state==='drawer')changeResident(a,'hands');
  }
}
// One depth-tested radio icon identifies the speaker over a crowded counter.
const callIndicator=(()=>{
  const cv=document.createElement('canvas');cv.width=cv.height=96;
  const c=cv.getContext('2d');c.fillStyle='#77362b';c.beginPath();c.arc(48,48,42,0,Math.PI*2);c.fill();
  c.strokeStyle='#ffe7b2';c.lineWidth=3;c.stroke();c.strokeStyle='#fff5dc';c.lineWidth=9;c.lineCap='round';
  c.beginPath();c.moveTo(29,35);c.quadraticCurveTo(31,60,61,68);c.lineTo(67,61);c.stroke();
  c.beginPath();c.moveTo(29,35);c.lineTo(36,30);c.stroke();
  c.lineWidth=4;for(const r of [13,23]){c.beginPath();c.arc(48,48,r,-1.52,-.07);c.stroke();}
  const mat=new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true,depthWrite:false,toneMapped:false});
  const sprite=new THREE.Sprite(mat);sprite.scale.setScalar(.36);sprite.visible=false;scene.add(sprite);return sprite;
})();
function updateResidents(dt){
  const here=city.roomAt(P.x,P.z);
  callIndicator.visible=false;
  if(simTick%4===0)positionResidentSpeech();
  for(const r of occupiedRooms){
    const nearSite=Math.abs(P.x-r.x)<r.w*.5+23&&Math.abs(P.z-r.z)<r.d*.5+23;
    const grocery=r.name===groceryRoomName;
    if(!nearSite&&!r.witnessTime&&r.residents.every(a=>a.state!=='return')){
      for(const a of r.residents)showResident(a,false);
      continue;
    }
    if(grocery)counterConversation(r,here===r,marketDialogue,checkoutLines);
    if(r===bankRoom)counterConversation(r,here===r,bankDialogue,tellerLines);
    if(grocery&&r.witnessTime&&!r.reported&&!onDuty()&&P.masked&&
       (marketTill.ready===false||goodsCatalog.get('coffee').remaining()<goodsCatalog.get('coffee').capacity)&&time-r.witnessTime>4.4){
      reportRoom(r,2);
    }
    const atEntrance=!here&&dist(P,r.entry)<2.1;
    if(simTick%6===0&&P.masked&&(here===r||atEntrance)&&!P.vehicle){
      const seen=r.residents.some(a=>{
        const d=dist(a,P);
        if(a.state==='outside'||d>13||segmentHit(a,P,0,1.48)<.998)return false;
        return d<2.8||Math.abs(angle(toward(a,P)-a.yaw))<1.63||(P.lock?.room===r.name&&d<7);
      });
      if(seen){
        if(!r.witnessTime)beginWitnessEvent(r);
        r.lastThreat=time;r.witnessPoint={x:P.x,z:P.z};
      }
    }
    if(r.witnessTime&&time-r.lastThreat>15&&(!P.stars||here!==r)&&!(grocery&&storeJob.active&&(here===r||r.residents[0].state==='phone'))){
      r.witnessTime=0;r.reported=false;
      for(const a of r.residents)changeResident(a,'return');
    }
    for(const a of r.residents){
      showResident(a,nearSite);
      a.clock+=dt;a.speed=0;
      if(grocery&&a.index===0)updateGroceryClerk(r,a);
      if(a.state==='call'&&a.clock>=3.2){
        if(!r.reported)reportRoom(r);changeResident(a,'hands');
      }
      if(a.state==='flee'||a.state==='return'||a.state==='walk'){
        const goal=a.state==='flee'?r.people.refuge:a.state==='return'?a.station:r.people.stops[a.stop];
        a.speed=roomWalk(a,r,goal,a.state==='flee'?3.75:1.07,dt);
        if(dist(a,goal)<.10){
          const next=a.state==='flee'?'outside':a.index?'browse':'serve';
          if(a.state==='return')a.stop=Math.max(0,a.index-1);
          changeResident(a,next);
        }
      }else if(a.state==='browse'){
        const point=r.people.stops[a.stop];
        a.yaw=turn(a.yaw,point.yaw,dt*4);
        if(a.clock>3.7+a.index*.55){
          const next=(a.stop+1)%r.people.stops.length;
          const reserved=r.residents.some(b=>b!==a&&b.index&&b.stop===next&&(b.state==='walk'||b.state==='browse'));
          if(!reserved){a.stop=next;changeResident(a,'walk');}
        }
      }else if(['drawer','phone','shelter'].includes(a.state)){
        a.yaw=turn(a.yaw,a.station.yaw,dt*5);
      }else if(a.state==='hands'||a.state==='duck'){
        a.yaw=turn(a.yaw,toward(a,r.witnessPoint||r.entry),dt*3);
      }else if(a.state==='serve')a.yaw=turn(a.yaw,a.station.yaw,dt*5);
      if(!a.model)continue;
      const bank=r.name==='太平洋银行';
      let action;
      if(a.state==='hands')action='surrender';
      if(a.state==='call'||a.state==='phone')action='calling';
      if(a.state==='drawer')action='openTill';
      if(a.state==='duck'||a.state==='shelter')action='duck';
      if(a.state==='browse')action=bank?'paperwork':a.stop===2?'waiting':'browsing';
      if(a.state==='serve'){
        const customer=r.residents.some(b=>b.index&&b.state==='browse'&&dist(b,a)<2.8);
        action=bank?'paperwork':grocery?'checkout':'serving';
        if(!customer&&a.clock%6.2>3.1)action='waiting';
        if(customer&&!bank&&dist(P,a)<5){
          if(grocery){
            const scan=Math.floor(a.clock/3.1),phase=(a.clock%3.1)/3.1;
            if(scan!==a.scan&&phase>=.42&&phase<.53){audio.cue('scanner');a.scan=scan;}
          }else if(a.clock>r.nextScan){audio.cue('scanner');r.nextScan=a.clock+3.1;}
        }
      }
      const gesture=action?{type:action,phase:a.state==='drawer'?Math.min(1,P.progress):((a.clock+(action==='serving'?1.4:0))%3.1)/3.1,weight:Math.min(1,a.clock*4)}:null;
      if((a.state==='call'||a.state==='phone')&&a.clock>.30&&dist(a,P)<14){
        callIndicator.visible=true;callIndicator.position.set(a.x,groundLevel(a.x,a.z)+2.22,a.z);
        callIndicator.material.opacity=.82+.18*Math.sin(a.clock*7);
      }
      place(a);a.model.pose(time+a.phase,Math.min(1,a.speed/2.3),a.state==='flee'?1:0,0,gesture);
    }
  }
}
function resetWitnesses(){
  dispatchUntil=0;
  for(const r of occupiedRooms)if(r.witnessTime){
    if(r.name===groceryRoomName&&storeJob.active&&(city.roomAt(P.x,P.z)===r||r.residents[0].state==='phone'))continue;
    r.witnessTime=0;r.reported=false;
    for(const a of r.residents)changeResident(a,'return');
  }
}

/* Short interaction clips share the simulation clock. Feet, hands, car doors and sound
   are sampled from the same phase, including when resuming from a paused game. */
const ease=(a,b,t)=>{const u=clamp((t-a)/(b-a),0,1);return u*u*(3-2*u)};
function blendPoint(a,b,t){return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t}}
function localPoint(world,origin,rotation){
  const x=world.x-origin.x,z=world.z-origin.z,s=Math.sin(rotation),c=Math.cos(rotation);
  return {x:c*x-s*z,y:world.y-origin.y,z:s*x+c*z};
}
function carWorld(car,local){
  const a=car.yaw+Math.PI,c=Math.cos(a),s=Math.sin(a);
  return {x:car.x+c*local.x+s*local.z,y:groundLevel(car.x,car.z)+local.y,z:car.z-s*local.x+c*local.z};
}
function orientPlayer(root,yaw){
  player.mesh.visible=true;player.mesh.position.set(root.x,root.y,root.z);
  player.mesh.rotation.set(0,yaw+Math.PI,0);P.yaw=yaw;
}
function contactHands(points,root,yaw){return points.map(point=>point?localPoint(point,root,yaw+Math.PI):null)}
function startMaskClip(removing=false){
  P.maskClip={start:time-(removing?.34:0),removing,contact:removing};
  if(removing){P.faceMasked=false;audio.cue('unmask');syncEquipment();}
}
function sampleMask(){
  if(P.removing&&P.unmask>2.66){
    return {type:'mask',phase:clamp((P.unmask-2.66)/.68,0,.5),weight:1};
  }
  const clip=P.maskClip;if(!clip)return null;
  const phase=clamp((time-clip.start)/.68,0,1);
  if(!clip.contact&&phase>=.5){
    clip.contact=true;P.faceMasked=P.masked;audio.cue('mask');syncEquipment();
  }
  if(phase>=1){P.maskClip=null;return null;}
  return {type:'mask',phase,weight:1};
}
const atmStand={x:-10.45,z:9.44};
function alignAtATM(dt){
  let goal=atmStand;
  if(P.z<9.14){
    const side=P.x>=atmStand.x?1:-1;
    const outside=atmStand.x+side*1.04;
    goal=Math.abs(P.x-atmStand.x)<.96?{x:outside,z:P.z}:{x:outside,z:9.32};
  }
  const d=dist(P,goal);
  if(d>.015){
    const n=Math.min(d,4.4*dt);
    walk(P,(goal.x-P.x)*n/d,(goal.z-P.z)*n/d);P.move=n/dt;
  }else P.move=0;
  P.yaw=turn(P.yaw,Math.PI,dt*13);
}
function sampleTerminal(dt){
  if(P.lock?.grip&&P.lock.type!=='reserve'){
    const grip=P.lock.grip,p=P.progress,lift=ease(.68,1,p),weight=ease(0,.21,p)*(1-.30*lift);
    const sweep=P.lock.type==='dropbox'?.27:.11;
    const hands=[{x:grip.x+.05,y:grip.y,z:grip.z-.22},
      {x:grip.x+.07+.16*lift,y:grip.y+.10*lift,z:grip.z+.23-sweep*ease(.22,.65,p)}];
    return {type:'terminal',phase:p,weight,hands:contactHands(hands,player.mesh.position,P.yaw)};
  }
  if(P.lock?.type==='reserve'){
    const p=P.progress,w=ease(0,.12,p);
    const hands=[-.17,.17].map((z,i)=>({x:reserve.x+.64-.28*ease(.63,1,p),y:.67+.38*ease(.62,1,p),z:reserve.z+z+i*.02}));
    return {type:'terminal',phase:p,weight:w,hands:contactHands(hands,player.mesh.position,P.yaw)};
  }
  const engaged=P.lock?.type==='atm'&&keys.has('KeyE');
  P.terminalWeight=clamp(P.terminalWeight+(engaged?4.5:-6)*dt,0,1);
  if(P.terminalWeight===0)return null;
  const reach=1-ease(.15,.62,dist(P,atmStand)),leaf=P.terminalWeight*reach;
  if(leaf<.001)return null;
  const beat=time*8.5,root=player.mesh.position;
  const brace={x:-10.79,y:1.36,z:8.979};
  const pad={x:-10.448+.10*Math.sin(beat*.64),y:1.37+.07*Math.pow(Math.max(0,Math.sin(beat)),2),z:9.035};
  return {type:'terminal',phase:P.progress,weight:leaf,hands:contactHands([brace,pad],root,P.yaw)};
}
function clearActionPose(){
  P.maskClip=null;P.terminalWeight=0;P.faceMasked=P.masked;
  if(P.transfer){P.transfer.car.door=0;P.transfer.car.speed=0;P.transfer=null;}
  syncEquipment();
}
function pathPoint(points,t){
  const lengths=[];let length=0;
  for(let i=1;i<points.length;i++){const d=dist(points[i-1],points[i]);lengths.push(d);length+=d;}
  let left=clamp(t,0,1)*length;
  for(let i=0;i<lengths.length;i++){if(left<=lengths[i])return blendPoint(points[i],points[i+1],left/Math.max(.001,lengths[i]));left-=lengths[i];}
  return points[points.length-1];
}
function entryPath(c,from,side){
  const anchor=c.model.anchors(side),path=[from],stand=anchor.stand,across=from.x*side;
  // From the opposite pavement the walk passes the nearer bumper before following the door sill.
  if(across<.95){
    const end=from.z<0?-2.78:2.78;
    if(across<-.95&&Math.abs(from.z)<2.65)path.push({x:from.x,y:0,z:end});
    path.push({x:stand.x,y:0,z:Math.abs(from.z)<2.65?end:from.z});
  }
  path.push(stand);
  for(let i=1;i<path.length;i++){
    const a=carWorld(c,path[i-1]),b=carWorld(c,path[i]);
    if(blocked(b.x,b.z,.32)||segmentHit(a,b,.31)<.998)return null;
  }
  return path;
}
function beginTransfer(c,exiting){
  const origin={x:c.x,y:groundLevel(c.x,c.z),z:c.z};
  const from=localPoint({x:P.x,y:groundLevel(P.x,P.z),z:P.z},origin,c.yaw+Math.PI);
  let side=exiting?(c.doorSide||-1):(from.x<=0?-1:1),path=null;
  for(const candidate of [side,-side]){
    const anchor=c.model.anchors(candidate),stand=carWorld(c,anchor.stand);
    if(blocked(stand.x,stand.z,.4)||cars.some(o=>o!==c&&dist(stand,o)<1.3))continue;
    const inner=carWorld(c,anchor.sill);
    if(segmentHit(inner,stand,.31)<.998)continue;
    path=exiting?[anchor.stand]:entryPath(c,from,candidate);
    if(path){side=candidate;break;}
  }
  if(!path){hud.toast('车门旁空间不足');return;}
  const distance=path.slice(1).reduce((n,p,i)=>n+dist(p,path[i]),0);
  const approach=exiting?0:clamp(distance/3.7,.10,1.65);
  c.doorSide=side;c.route=null;c.driven=true;c.door=0;
  P.transfer={car:c,side,path,approach,duration:approach+1.12,elapsed:0,exiting,startYaw:P.yaw,
    opened:false,closed:false,phase:0};
  cancelPickup();P.extract=0;P.terminalWeight=0;P.removing=false;P.unmask=0;
  if(P.maskClip){P.maskClip=null;P.faceMasked=P.masked;syncEquipment();}
  P.attack=0;P.sprinting=false;fireHeld=false;
}
const cabinEuler=new THREE.Euler(),cabinRotation=new THREE.Quaternion(),shellRotation=new THREE.Quaternion(),seatOffset=new THREE.Vector3();
function seatPlayer(c){
  const anchor=c.model.anchors(c.doorSide||-1);
  cabinRotation.setFromEuler(cabinEuler.set(0,c.yaw+Math.PI,c.roll,'XYZ'));
  shellRotation.setFromEuler(cabinEuler.set(c.bodyPitch,0,c.bodyRoll,'XYZ'));
  cabinRotation.multiply(shellRotation);
  seatOffset.copy(anchor.seat).applyQuaternion(cabinRotation);
  player.mesh.position.set(c.x+seatOffset.x,groundLevel(c.x,c.z)+c.lift+seatOffset.y,c.z+seatOffset.z);
  player.mesh.quaternion.copy(cabinRotation);player.mesh.visible=true;P.yaw=c.yaw;
  player.pose(time,0,false,0,{type:'seated',phase:1,weight:1,steer:c.steer,side:c.doorSide||-1,seatHeight:anchor.seat.y,rootHeight:anchor.seat.y});
}
function transferPose(dt){
  const m=P.transfer,c=m.car;m.elapsed=Math.min(m.duration,m.elapsed+dt);
  const fraction=clamp((m.elapsed-m.approach)/1.12,0,1);
  const pose=m.exiting?1-fraction:fraction;
  m.phase=m.exiting?fraction:pose;
  const door=ease(.12,.43,pose)*(1-ease(.77,1,pose));
  c.door=door;
  if(door>.12&&!m.opened){m.opened=true;audio.cue('latch');if(!m.exiting)collectorDoorReaction(c);}
  if(m.opened&&!m.closed&&door<.09){m.closed=true;audio.cue(isCollectorCar(c)?'coupeDoor':'door');}
  const a=c.model.anchors(m.side,door),doorYaw=c.yaw+m.side*Math.PI/2;
  let root,yaw,gesture=null,walking=0;
  if(m.elapsed<m.approach){
    const t=ease(0,m.approach,m.elapsed),p=pathPoint(m.path,t),next=pathPoint(m.path,Math.min(1,t+.04));
    root=carWorld(c,p);root.y=groundLevel(root.x,root.z);
    const h=dist(p,next)>.006?toward(root,carWorld(c,next)):doorYaw;
    yaw=turn(m.startYaw,turn(h,doorYaw,ease(.6,1,t)),ease(0,.25,t));walking=.64*Math.sin(t*Math.PI);
  }else{
    const local=pose<.65?blendPoint(a.stand,a.sill,ease(.48,.65,pose)):
      blendPoint(a.sill,a.seat,ease(.65,.89,pose));
    local.y=a.seat.y*ease(.28,.52,pose);
    local.x+=m.side*.13*ease(.10,.27,pose)*(1-ease(.33,.49,pose));
    root=carWorld(c,local);
    const seatFraction=ease(.33,.83,pose);
    root.y+=(groundLevel(root.x,root.z)-groundLevel(c.x,c.z))*(1-seatFraction);
    yaw=turn(doorYaw,c.yaw,ease(.32,.71,pose));
    const contact=carWorld(c,a.handle);
    gesture={type:m.exiting?'exit':'enter',steer:c.steer,side:m.side,phase:m.phase,weight:1,seatHeight:a.seat.y,rootHeight:root.y-groundLevel(c.x,c.z)};
    if(pose>.08&&pose<.30){
      const hand=m.side<0?1:0;
      gesture.hands=contactHands(hand?[null,contact]:[contact,null],root,yaw);
    }
  }
  orientPlayer(root,yaw);player.pose(time,walking,false,0,gesture);
  P.x=root.x;P.z=root.z;P.move=0;
  if(m.elapsed<m.duration)return;
  c.door=0;doorGuard=time+.12;P.transfer=null;
  if(m.exiting){P.vehicle=null;P.yaw=doorYaw;c.speed=c.vx=c.vz=0;}
  else{P.vehicle=c;P.x=c.x;P.z=c.z;P.yaw=c.yaw;seatPlayer(c);collectorSeated(c);
    if(isCollectorCar(c)&&collectorJob.mode==='delivery')audio.cue('ignition');}
}
/* Soft occlusion is strongest directly beneath tires and planted feet.
   All contact patches use one batch and remain separate from directional cast shadows. */
const contactPatches=(()=>{
  const surface=document.createElement('canvas');surface.width=surface.height=96;
  const g=surface.getContext('2d'),grad=g.createRadialGradient(48,48,2,48,48,46);
  grad.addColorStop(0,'rgba(23,21,18,.64)');grad.addColorStop(.42,'rgba(23,21,18,.34)');
  grad.addColorStop(1,'rgba(23,21,18,0)');g.fillStyle=grad;g.fillRect(0,0,96,96);
  const tex=new THREE.CanvasTexture(surface),mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,opacity:.61,
    polygonOffset:true,polygonOffsetFactor:-2,toneMapped:false});
  const mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),mat,100),o=new THREE.Object3D();
  mesh.name='Tire and foot contact';mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=1;scene.add(mesh);
  function patch(x,z,width,length,yaw,indoor=false){
    if(mesh.count>=100)return;
    o.position.set(x,indoor ? .172 : groundLevel(x,z)+.025,z);o.rotation.set(-Math.PI/2,yaw,0,'YXZ');
    o.scale.set(width,length,1);o.updateMatrix();mesh.setMatrixAt(mesh.count++,o.matrix);
  }
  return function(room){
    mesh.count=0;
    if(!P.vehicle&&!P.transfer)patch(P.x,P.z,.97,.76,P.yaw,!!room);
    for(const npc of room?.residents||[])patch(npc.x,npc.z,.78,.62,npc.yaw,true);
    for(const p of crowd)if(dist(P,p)<45)patch(p.x,p.z,.81,.68,p.yaw);
    for(const p of officers)if(p.active&&dist(P,p)<45)patch(p.x,p.z,.85,.70,p.yaw);
    for(const c of cars)if(dist(P,c)<57){
      patch(c.x,c.z,2.42,4.65,c.yaw);
      if(dist(P,c)<20)for(const x of [-.79,.79])for(const z of [-1.32,1.32]){
        const p=carWorld(c,{x,y:0,z});patch(p.x,p.z,.50,.77,c.yaw);
      }
    }
    for(const prop of city.props)if(prop.kind==='hydrant'&&!prop.broken&&dist(P,prop)<24)patch(prop.x,prop.z,.92,.92,0);
    mesh.instanceMatrix.needsUpdate=true;
  };
})();

// A voluntary second take from the vault. Releasing R abandons only this action.
const cashCart=city.targets.find(target=>target.type==='cash');
const reserve={x:cashCart.x,z:cashCart.z,room:cashCart.room,reach:cashCart.reach,type:'reserve',name:'封签运钞箱',cash:1800,seconds:2.4};
let reserveClaim=false;
function besideReserve(){
  return reserveClaim&&P.masked&&!P.vehicle&&!P.transfer&&!P.removing&&nearTarget(reserve,dist(P,reserve));
}
function takeReserve(dt){
  if(!keys.has('KeyR')||!besideReserve()||lootCap()-P.loot<reserve.cash)return false;
  if(P.lock!==reserve){P.lock=reserve;P.progress=0;}
  const previous=P.progress;
  P.progress+=dt/reserve.seconds;
  // This trolley is viewed from its approach marker; its shelves are further east.
  P.yaw=turn(P.yaw,toward(P,{x:reserve.x+.88,z:reserve.z}),dt*10);
  if(previous===0||previous<.53&&P.progress>=.53)audio.cue('latch');
  if(P.progress>=1){
    reserveClaim=false;city.vaultDoor.reserveCase.visible=false;
    P.cash+=reserve.cash;recordVisit();P.lock=null;P.progress=0;syncEquipment();
    markAlert(5,true);incidentAt=time;burst(P.x,1.1,P.z,'cash',12);audio.cue('seal');
    hud.toast('封签报警 · 五星通缉　带走 $1,800');
  }
  return true;
}

// The till and the three stockroom bins share one shift. The sealed bag is all-or-nothing.
const marketRoom=city.rooms.find(room=>room.name==='24/7 便利店');
const marketTill=city.targets.find(t=>t.room===marketRoom.name&&t.type==='store');
const depositBins=city.targets.filter(t=>t.type==='dropbox');
const depositValue=1950;
const storeJob={active:false,plan:null,back:false,entered:false,reported:false,call:0,wrong:0,taken:false,slot:Math.floor(Math.random()*3),noteUntil:0};
const bagLetter=slot=>'ABC'[slot];
marketTill.setShift?.(storeJob.slot);
function endStoreJob(){
  Object.assign(storeJob,{active:false,plan:null,back:false,entered:false,reported:false,call:0,wrong:0,taken:false,noteUntil:0});
}
function freshStoreShift(){
  endStoreJob();
  storeJob.slot=(storeJob.slot+1+Math.floor(Math.random()*2))%3;
  marketTill.setShift(storeJob.slot);
  for(const bin of depositBins){bin.ready=true;bin.setEmpty(false);}
}
function tickStorePosition(){
  if(!storeJob.active)return;
  storeJob.back=marketRoom.inStockroom(P.x,P.z);
  if(storeJob.back){
    storeJob.entered=true;
    if(!storeJob.plan)storeJob.plan='rear';
  }
}
function startStoreJob(){
  endStoreJob();if(visit.lesson==='store')visit.tillTaken=true;storeJob.active=true;storeJob.noteUntil=time+4.2;
  audio.cue('till');hud.toast('交班条已收好 · 可直接撤离');
}
function binAvailable(t){
  return storeJob.active&&storeJob.back&&!storeJob.taken&&t.ready!==false;
}
function finishBagSearch(bin){
  bin.ready=false;bin.setEmpty(true);P.lock=null;P.progress=0;
  if(bin.slot!==storeJob.slot){
    storeJob.wrong++;recordVisit();audio.cue('paper');
    hud.toast(bagLetter(bin.slot)+' 号只有旧票据 · 按住 V 核对交班条');
    return;
  }
  P.cash+=depositValue;storeJob.taken=true;recordVisit();syncEquipment();
  audio.cue('loot');burst(P.x,.95,P.z,'cash',8);
  hud.toast('当天营业款 +$1,950 · 由南部郡界出城');
}
function storeHud(){
  const onFloor=city.roomAt(P.x,P.z)===marketRoom;
  if(!storeJob.active||!onFloor)return null;
  return {showNote:!storeJob.taken&&(time<storeJob.noteUntil||keys.has('KeyV')),letter:bagLetter(storeJob.slot),
    back:storeJob.back,taken:storeJob.taken,reported:storeJob.reported,call:storeJob.call};
}

function canPlanStore(){
  return mode==='play'&&P.masked&&!P.vehicle&&storeJob.active&&!storeJob.taken&&city.roomAt(P.x,P.z)===marketRoom;
}
function selectStorePlan(plan){
  if(!canPlanStore()||(plan==='rear'&&lootCap()-P.loot<depositValue))return;
  storeJob.plan=plan;
  if(plan==='rear')storeJob.noteUntil=time+4.2;
  recordVisit();updateHUD();
}
function guideStoreExitOrBag(d){
  const shift=d.shift;
  if(!shift||!P.masked||P.vehicle||d.jobMenu)return;
  const roomLeft=lootCap()-P.loot>=depositValue;
  const leaving=shift.taken||storeJob.plan==='exit'||!roomLeft;
  const rear=!leaving&&storeJob.plan==='rear';
  const cash='$'+P.cash.toLocaleString();
  d.storeChoices=!shift.taken;
  d.storePlan=storeJob.plan;
  d.storeRoomLeft=roomLeft;
  d.radioTitle=visit.lesson==='store'?'便利店交班  ·  2/4':'24/7 便利店';
  let point=null;
  if(leaving){
    d.objective='携带 '+cash+' 离店';
    const warning=shift.reported?'巡逻车已接警。':!roomLeft&&!shift.taken?'背包放不下整袋营业款。':'';
    d.radioDetail=warning+(shift.back?'穿过员工门返回卖场。':'出临街店门，再到南部郡界。');
    point=shift.back?marketRoom.staffDoor:marketRoom.porch;
    d.markerName=shift.back?'员工门':'临街出口';
    if(d.key==='V'){d.key='';d.prompt='';}
  }else if(rear){
    d.objective='取后仓营业款';
    d.radioDetail=shift.back?'核对交班条上的袋号，靠近对应封袋后按住 E。':'穿过员工门。进后仓后，店员会开始拨号。';
    point=shift.back?depositBins.find(bin=>bin.slot===storeJob.slot):marketRoom.staffDoor;
    d.markerName=shift.back?shift.letter+' 号封袋':'员工门';
  }else{
    d.objective='已拿到 '+cash+'，现在走吗？';
    d.radioDetail='现钞还在包里。进后仓可多拿 $'+depositValue.toLocaleString()+'，店员会报警。';
    d.markerName='';
  }
  d.goalX=point?.x;d.goalZ=point?.z;d.distance=point?dist(P,point):null;
  d.stockPinned=!!point;d.radioRoute=null;
}

/* A curbside offer is exclusive to one physical car. The envelope uses the normal
   bag economy. The buyer pays for the inspected car directly into the account. */
const collectorJob={mode:'ready',car:null,origin:null,condition:100,hits:0,inspect:0,
  resetAt:0,lastImpact:-Infinity,contacts:new Map(),reason:'',deduction:0};
const collectorListPrice=6800;
function isCollectorCar(c){return c?.unit==='collector';}
function collectorPrice(){return 800+60*collectorJob.condition;}
function startCollectorRun(c){
  if(c!==collectorJob.car||collectorJob.mode!=='ready'||!P.masked)return false;
  collectorJob.mode='delivery';c.lootTarget.ready=false;c.model.showCash(false);
  city.buyerBay.setActive(true);
  hud.toast('整车委托已接 · 海岸汽车交易所按车况收购');
  return true;
}
function claimCarEnvelope(c){
  collectorJob.mode='cash';c.model.showCash(false);collectorCashReaction(c);
}
function closeCollectorJob(){
  collectorJob.mode='cooldown';collectorJob.inspect=0;collectorJob.resetAt=time+42;
  collectorJob.car.lootTarget.ready=false;city.buyerBay.setActive(false);resetCollectorChase();
}
function updateCollectorRestock(){
  const j=collectorJob,c=j.car;
  if(j.mode!=='cooldown'||time<j.resetAt||P.vehicle===c||P.transfer?.car===c)return;
  if(dist(P,c)<16||dist(P,j.origin)<16||cars.some(o=>o!==c&&dist(o,j.origin)<3.5))return;
  Object.assign(c,j.origin,{speed:0,vx:0,vz:0,steer:0,bodyPitch:0,bodyRoll:0,pitchRate:0,rollRate:0,disabled:0,roll:0,door:0});
  Object.assign(c.lootTarget,{x:c.x,z:c.z,ready:true});
  Object.assign(j,{mode:'ready',condition:100,hits:0,lastImpact:-Infinity,reason:'',deduction:0});
  j.contacts.clear();c.model.setCondition(100);c.model.showCash(true);place(c);
}
function collectorHit(c,object,velocity,reason){
  const j=collectorJob;
  if(c!==j.car||j.mode!=='delivery'||velocity<2.7||!j.condition)return;
  const last=j.contacts.get(object)??-Infinity;j.contacts.set(object,time);
  if(time-last<.65||time-j.lastImpact<.22)return;
  const damage=Math.min(j.condition,clamp(Math.round((velocity-2)*.91),1,28));
  j.condition-=damage;j.hits++;j.lastImpact=time;j.reason=reason;j.deduction=damage*60;
  c.model.setCondition(j.condition);audio.bodyImpact(damage,object==='wall');
}
function atCollectorInspection(){
  const c=collectorJob.car,bay=city.buyerBay;
  return collectorJob.mode==='delivery'&&!P.vehicle&&!P.transfer&&bay.contains(c.x,c.z)&&
    Math.abs(c.speed)<.6&&dist(P,c)<4.4&&clearLine(P,c);
}
function inspectCollector(dt){
  const j=collectorJob;
  if(!atCollectorInspection()||P.seen||!keys.has('KeyE')){j.inspect=0;return false;}
  P.lock=null;P.progress=0;j.inspect+=dt;
  if(j.inspect>=1.5){
    const reward=collectorPrice(),loss=collectorListPrice-reward;
    hud.receipt(city.buyerBay.name,0,1,reward,'车况 '+j.condition+'% · 车损扣价 $'+loss.toLocaleString());
    closeCollectorJob();account.bank+=reward;account.earned+=reward;
    P.stars=0;P.removing=false;P.unmask=0;P.arrest=0;unseenClock=0;
    standDown();clearActionPose();syncEquipment();save();audio.cue('cash');
  }
  return true;
}
function collectorContext(){
  const j=collectorJob,c=j.car,bay=city.buyerBay;
  if(!c)return null;
  if(j.mode==='ready'&&!P.vehicle&&dist(P,c)<4&&clearLine(P,c))
    return {offer:true,price:collectorListPrice,condition:100};
  if(j.mode!=='delivery')return null;
  const parked=bay.contains(c.x,c.z),inspect=atCollectorInspection();
  const toBay=P.vehicle===c||parked,target=toBay?bay:c;
  const destination={x:target.x,z:target.z};
  return {price:collectorPrice(),condition:j.condition,destination,toBay,parked,inspect,
    notice:time-j.lastImpact<4?j.reason+'  −$'+j.deduction.toLocaleString():'',
    chase:collectorChaseStatus().phase};
}

/* The valet and the responding cruiser have separate sight records. Losing visual
   contact returns the cruiser to the same last-fix street search as other units. */
const collectorResponse={
  car:null, owner:null, curb:null, opened:-Infinity, cashAt:-Infinity, alarmStart:0, alarmEnd:0, reportAt:Infinity,
  reported:false, confirmed:false, witnessFix:null, tail:null, phase:'idle'
};
function resetCollectorChase(){
  const r=collectorResponse;
  Object.assign(r,{car:null,opened:-Infinity, cashAt:-Infinity, alarmStart:0, alarmEnd:0,reportAt:Infinity,reported:false,
    confirmed:false,witnessFix:null,tail:null,phase:'idle'});
  if(r.owner){
    Object.assign(r.owner,{x:r.curb.x,z:r.curb.z,state:'waiting'});
    place(r.owner);
  }
}
function collectorOwner(c){
  const r=collectorResponse;
  if(r.owner)return r.owner;
  const offset=Math.sign(c.x-roadNear(c.x))||-1;
  const curb=[1.2,-1.4,3,-3].map(dz=>({x:roadNear(c.x)+offset*8.7,z:c.z+dz}))
    .find(p=>!blocked(p.x,p.z,.38)&&clearLine(p,c));
  if(!curb)return null;
  const owner={...curb,yaw:toward(curb,c),model:createPerson('bankCaller',0xab7751),state:'waiting'};
  scene.add(owner.model.mesh);place(owner);
  r.curb=curb;r.owner=owner;return owner;
}
function collectorDoorReaction(c){
  const r=collectorResponse;
  if(r.car||!isCollectorCar(c)||!P.masked||collectorJob.mode!=='ready')return;
  const o=collectorOwner(c);
  r.car=c;r.opened=time;r.phase='door';
  if(o){o.state='startled';o.yaw=toward(o,c);}
  r.alarmStart=time;r.alarmEnd=time+.82;
  hud.toast('车门警报响起 · 车主退到路边');
}
function collectorCashReaction(c){
  const r=collectorResponse,o=collectorOwner(c);
  r.cashAt=time;r.alarmStart=time+.67;r.alarmEnd=time+7.2;
  if(o){o.yaw=toward(o,c);residentSpeech('carOwnerCash',o,true);}
}
function collectorAlarmTime(){
  const r=collectorResponse;
  return time>=r.alarmStart&&time<r.alarmEnd?time-r.alarmStart:-1;
}
function collectorLampPulse(c){
  const elapsed=collectorAlarmTime();
  return isCollectorCar(c)&&elapsed>=0&&elapsed%.72<.30;
}
function collectorSeated(c){
  if(!isCollectorCar(c)||!P.masked||collectorJob.mode!=='ready')return;
  if(startCollectorRun(c)){
    collectorResponse.car=c;collectorResponse.reportAt=time+1.85;
    collectorResponse.phase='calling';
  }
}
function recordValetFix(o,c){
  if(dist(o,c)>29||!clearLine(o,c))return;
  collectorResponse.witnessFix={x:c.x,z:c.z,vx:c.vx,vz:c.vz,yaw:c.yaw,time};
}
function assignCollectorCruiser(fix){
  const active=cars.filter(c=>c.kind==='police'&&c.unit!=='swat'&&!c.disabled&&c!==P.vehicle);
  const closest=nearest(active,fix);
  if(closest.d<39||active.length>=2)return closest.a;
  // Dispatch a free unit on the road behind the witness's reported heading.
  const road=streetProjection(fix),sign=(road.ns?Math.cos(fix.yaw):Math.sin(fix.yaw))>=0?1:-1;
  for(const offset of [34,42,51,-43]){
    const x=road.ns?road.x+2.6:road.x-sign*offset,z=road.ns?road.z-sign*offset:road.z+2.6;
    const p={x,z},yaw=toward(p,fix);
    if(Math.abs(x)>96||Math.abs(z)>96||!carFits(x,z,yaw)||cars.some(c=>dist(c,p)<5))continue;
    const route=trafficLoop(-48,-48,48,48,true);
    const c=newCar('police',0x161b1e,x,z,yaw,route);
    c.point=route.indexOf(nearest(route,c).a);c.unitSide=-1;return c;
  }
  return closest.a;
}
function reportCollectorVehicle(){
  const r=collectorResponse,fix=r.witnessFix;
  r.reported=true;r.phase='dispatched';
  if(!fix)return;
  if(P.lastSeen<=fix.time){
    recordContact(fix,'valet',r.car);P.lastSeen=fix.time;
    dispatch.vx=fix.vx;dispatch.vz=fix.vz;
  }
  markAlert(Math.max(2,P.stars),false);
  r.tail=assignCollectorCruiser(fix);
  audio.cue('dispatch');hud.toast('调度台收到车牌 · 巡逻车正在接近');
}
function collectorTailGoal(c){
  const r=collectorResponse;
  if(r.tail!==c||!r.confirmed||P.stars!==2||dispatch.vehicle!==r.car)return null;
  const speed=Math.hypot(dispatch.vx,dispatch.vz);
  const offset=speed>2?Math.min(5.8,speed*.38)/speed:0;
  return {x:lastKnown.x-dispatch.vx*offset,z:lastKnown.z-dispatch.vz*offset};
}
function tickCollectorChase(dt){
  const r=collectorResponse,c=r.car||cars.find(isCollectorCar);
  if(!c)return;
  const o=r.owner||(dist(P,c)<30&&collectorOwner(c));
  if(o){
    const elapsed=time-Math.max(r.opened,r.cashAt);
    const visible=dist(P,o)<48;
    o.model.mesh.visible=visible;
    if(r.car&&!r.reported)recordValetFix(o,c);
    if(elapsed<.72){
      o.state='startled';
      walk(o,-Math.sin(o.yaw)*dt*.82,-Math.cos(o.yaw)*dt*.82);
    }else if(r.car&&(!r.reported||time<r.reportAt+2.4)){
      o.state='calling';
      if(r.witnessFix)o.yaw=turn(o.yaw,toward(o,r.witnessFix),dt*4);
    }else o.state='waiting';
    if(visible){
      place(o);
      const gesture=o.state==='startled'?{type:'startle',phase:clamp(elapsed/.72,0,1),weight:1}:
        o.state==='calling'?{type:'calling',phase:0,weight:clamp((elapsed-.72)*4,0,1)}:null;
      o.model.pose(time,0,false,0,gesture);
    }
  }
  if(collectorJob.mode!=='delivery'||!r.car)return;
  if(!r.reported&&time>=r.reportAt)reportCollectorVehicle();
  if(!r.reported)return;
  const cUnit=r.tail;
  if(!r.confirmed&&cUnit&&P.vehicle===c&&!cUnit.disabled&&!jammed(cUnit)&&inCone(cUnit,c,42,.88)){
    r.confirmed=true;audio.cue('dispatch');hud.toast('巡逻车确认目标 · 正在跟车');
  }
  r.phase=!P.stars?'clear':dispatch.phase==='search'?'search':r.confirmed&&dispatch.vehicle===c?'tail':'dispatched';
}
function collectorChaseStatus(){
  const r=collectorResponse,c=r.tail;
  return {phase:r.phase,ownerState:r.owner?.state||'waiting',reported:r.reported,confirmed:r.confirmed,
    callsign:c?'巡逻车 27':null,unit:c?{x:c.x,z:c.z,mode:c.policeMode,speed:c.speed}:null,
    fix:r.witnessFix?{...r.witnessFix}:null};
}

// Arcade combat uses the rendered camera ray. A second trace from the character
// prevents firing around a corner visible only to the shoulder camera.
const fight={aim:false,reload:0,hitUntil:0,shots:0,hits:0,last:''};
const aimRay=new THREE.Ray(),boxRay=new THREE.Ray(),box=new THREE.Box3(),touch=vec(0,0,0);
const rayEnd=vec(0,0,0),rayDir=vec(0,0,0),muzzlePoint=vec(0,0,0);
function armed(){return (P.masked||onDuty())&&!!guns[P.weapon]&&!P.vehicle&&!P.transfer;}
function rounds(){return onDuty()?visit.serviceRounds:account.magazines[P.weapon];}
function setRounds(n){if(onDuty())visit.serviceRounds=n;else account.magazines[P.weapon]=n;}
function spareRounds(){return onDuty()?visit.serviceReserve:account.reserveAmmo[P.weapon];}
function setSpareRounds(n){if(onDuty())visit.serviceReserve=n;else account.reserveAmmo[P.weapon]=n;}
function ammoDisplay(){
  if(!armed())return '';
  const loaded=rounds(),spare=spareRounds();
  const hint=fight.reload?' · 换弹 '+fight.reload.toFixed(1)+' s':!loaded?(spare?' · X 换弹':onDuty()?' · 去配车车尾':' · 去后巷黑市'):'';
  return '弹匣 '+loaded+'　备弹 '+spare+hint;
}
function ammoOffers(){
  const here=closeToDealer(),eligible=P.masked&&here;
  return Object.entries(guns).map(([weapon,spec])=>{
    const carried=account.reserveAmmo[weapon],count=Math.min(spec.size,spec.reserveCap-carried);
    const note=!here?'到后巷黑市柜台购买':!P.masked?'戴面具后可购买':!account.gear.includes(weapon)?'需持有对应武器':!count?'备用弹药已满':'买入后按 X 装填';
    return {id:'ammo-'+weapon,name:spec.name+'弹药'+(count?' ×'+count:''),price:count*spec.roundPrice,
      description:'备弹 '+carried+' / '+spec.reserveCap+' · '+note,weapon,count,
      available:eligible&&account.gear.includes(weapon)&&count>0};
  });
}
function besideDutyTrunk(){
  if(!onDuty()||!patrolCar||P.vehicle||P.transfer||Math.abs(patrolCar.speed)>.5)return false;
  const rear=carWorld(patrolCar,{x:0,y:0,z:2.78});
  return dist(P,rear)<1.0&&clearLine(P,rear);
}
function trunkTransfer(){return Math.min(visit.trunkStock,guns.pistol.size,guns.pistol.reserveCap-visit.serviceReserve);}
function drawDutyAmmo(){
  const n=trunkTransfer();
  if(!n){hud.toast(visit.trunkStock?'随身备弹已满':'本班车载备弹已用完');return;}
  visit.trunkStock-=n;visit.serviceReserve+=n;
  if(!recordVisit()){visit.trunkStock+=n;visit.serviceReserve-=n;return;}
  audio.cue('magIn');hud.toast('领取 '+n+' 发制式弹药 · 车内剩余 '+visit.trunkStock+' 发');
}
function cancelGunAction(){fight.aim=false;fight.reload=0;fireHeld=false;}
function reloadGun(){
  if(!armed()||fight.reload||!spareRounds()||rounds()>=guns[P.weapon].size)return;
  fight.reload=guns[P.weapon].reload;audio.cue('magOut');
}
function combatInput(code){
  if(mode!=='play')return false;
  if(armed()&&(code==='KeyX'||(code==='KeyR'&&!besideReserve()))){reloadGun();return true;}
  const next={Digit1:'crowbar',Digit2:'pistol',Digit3:'smg'}[code];
  if(!next)return false;
  if(P.vehicle||P.transfer)return true;
  if(!P.masked&&!onDuty()){hud.toast('按 Q 戴面具后可以拔出武器');return true;}
  if(onDuty()&&next!=='pistol'){hud.toast('本班配发制式手枪');return true;}
  if(!onDuty()&&!account.gear.includes(next)){hud.toast('按 B 在黑市购买冲锋枪');return true;}
  if(next!==P.weapon){
    cancelGunAction();P.weapon=next;
    if(!onDuty()){account.weapon=next;save();}
    syncEquipment();audio.cue('magIn');
  }
  return true;
}
function tickCombat(dt){
  if(!armed()){fight.aim=false;fight.reload=0;return;}
  if(!fight.reload)return;
  fight.reload=Math.max(0,fight.reload-dt);
  if(!fight.reload){
    const n=Math.min(guns[P.weapon].size-rounds(),spareRounds());
    setRounds(rounds()+n);setSpareRounds(spareRounds()-n);audio.cue('magIn');
  }
}
function intersectBox(ray,x,z,w,d,bottom,top){
  box.min.set(x-w/2,bottom,z-d/2);box.max.set(x+w/2,top,z+d/2);
  if(box.containsPoint(ray.origin))return 0;
  return ray.intersectBox(box,touch)?touch.distanceTo(ray.origin):Infinity;
}
function coverDistance(ray,limit){
  let nearest=limit;
  const x=ray.origin.x,z=ray.origin.z;
  const endX=x+ray.direction.x*limit,endZ=z+ray.direction.z*limit;
  for(const b of city.blocks){
    if(b.x+b.w/2<Math.min(x,endX)||b.x-b.w/2>Math.max(x,endX)||b.z+b.d/2<Math.min(z,endZ)||b.z-b.d/2>Math.max(z,endZ))continue;
    nearest=Math.min(nearest,intersectBox(ray,b.x,b.z,b.w,b.d,-.1,b.height??12));
  }
  for(const c of cars){
    if(Math.abs(c.x-x)>limit+3||Math.abs(c.z-z)>limit+3)continue;
    const cs=Math.cos(c.yaw),sn=Math.sin(c.yaw),dx=x-c.x,dz=z-c.z,v=ray.direction;
    boxRay.origin.set(dx*cs-dz*sn,ray.origin.y,dx*sn+dz*cs);
    boxRay.direction.set(v.x*cs-v.z*sn,v.y,v.x*sn+v.z*cs);
    nearest=Math.min(nearest,intersectBox(boxRay,0,0,1.83,4.2,.15,c.kind==='suv'?1.65:1.29));
  }
  if(ray.direction.y<-.001)nearest=Math.min(nearest,Math.max(0,-ray.origin.y/ray.direction.y));
  return nearest;
}
function traceFight(ray,limit,targets){
  let distance=coverDistance(ray,limit),hit=null;
  for(const a of targets){
    if(!a.active)continue;
    const base=groundLevel(a.x,a.z);
    const n=intersectBox(ray,a.x,a.z,.70,.70,base+.06,base+1.83);
    if(n<distance){distance=n;hit=a;}
  }
  return {hit,distance};
}
function combatTargets(){
  if(!onDuty())return officers;
  return suspect&&!['down','boarding','pursuit','braking','alighting'].includes(visit.incident?.state)?[suspect]:[];
}
function fireRound(){
  if(!armed()||fight.reload||time<P.attackAt)return;
  const spec=guns[P.weapon];
  if(!rounds()){
    if(spareRounds())reloadGun();
    else {P.attackAt=time+.45;fireHeld=false;audio.cue('empty');}
    return;
  }
  cancelPickup();visit.passage=false;setRounds(rounds()-1);
  P.attackAt=time+spec.delay;P.yaw=camYaw;P.attack=1;aimHold=.55;P.shake=fight.aim?.035:.065;
  const targets=combatTargets();
  camera.getWorldPosition(aimRay.origin);camera.getWorldDirection(aimRay.direction);
  const sight=traceFight(aimRay,spec.range+camera.position.distanceTo(player.mesh.position),targets);
  aimRay.at(sight.distance+.025,rayEnd);
  // Use the hand socket for the flash; start the visibility check at the torso
  // as well, because the gun mesh can overlap a wall at very short range.
  player.muzzle(muzzlePoint);
  const origin=vec(P.x,groundLevel(P.x,P.z)+1.34,P.z);
  const extension=muzzlePoint.distanceTo(origin);
  if(extension>.001){aimRay.set(origin,rayDir.copy(muzzlePoint).sub(origin).normalize());if(coverDistance(aimRay,extension)<extension)muzzlePoint.copy(origin);}
  aimRay.set(muzzlePoint,rayDir.copy(rayEnd).sub(muzzlePoint).normalize());
  const {hit,distance}=traceFight(aimRay,Math.min(spec.range,muzzlePoint.distanceTo(rayEnd)+.08),targets);
  if(location.hash==='#qa')fight.trace={sight:sight.distance,sightHit:!!sight.hit,hit:!!hit,from:muzzlePoint.toArray(),to:rayEnd.toArray(),actual:distance};
  aimRay.at(distance,rayEnd);beam(muzzlePoint,rayEnd);burst(muzzlePoint.x,muzzlePoint.y,muzzlePoint.z,'spark',4);
  if(hit||distance<spec.range-.15)burst(rayEnd.x,rayEnd.y,rayEnd.z,hit?'dust':'spark',5);
  audio.cue(P.weapon==='smg'?'smgShot':'shot');fight.shots++;fight.last=hit?'hit':'miss';
  if(hit){
    fight.hits++;fight.hitUntil=time+.20;
    if(onDuty()){
      const c=visit.incident;c.hp=Math.max(0,(c.hp??75)-spec.impact);
      if(!c.hp){c.state='down';suspect.model.mesh.rotation.z=1.18;hud.toast('嫌疑人倒地 · 靠近按 E 查扣背包');}
      else if(c.behavior==='armed'){c.state='fight';c.nextFire=Math.max(c.nextFire||0,c.age+.4);}
      else c.state='flee';
      recordVisit();
    }else hitOfficer(hit,spec.impact,aimRay.direction);
  }
  if(!onDuty()){
    soundIncident(P.weapon==='smg'?42:20);
    for(const p of crowd)if(dist(P,p)<22)frighten(p,5);
  }
}
function hitOfficer(o,amount,dir){
  o.hp-=amount;o.stun=.32;o.kickX=dir.x*3;o.kickZ=dir.z*3;
  if(o.hp<=0){o.active=false;o.model.mesh.visible=false;o.returnAt=time+25;}
  if(!P.stars||time-incidentAt>2){markAlert(Math.min(5,Math.max(1,P.stars+1)));incidentAt=time;}
}
function clearShot(a,b){
  const from=vec(a.x,groundLevel(a.x,a.z)+1.42,a.z),to=vec(b.x,groundLevel(b.x,b.z)+1.25,b.z);
  const distance=from.distanceTo(to);
  if(distance<.01)return false;
  aimRay.set(from,rayDir.copy(to).sub(from).normalize());
  return coverDistance(aimRay,distance)>=distance-.04;
}
function suspectCombat(c){
  if(c.behavior!=='armed'||c.state==='down'||mode!=='play')return false;
  const from=vec(suspect.x,1.42,suspect.z),to=vec(P.x,1.25,P.z),distance=from.distanceTo(to);
  if(distance>20||!clearShot(suspect,P))return false;
  if(c.state!=='fight'){c.state='fight';c.nextFire=c.age+1.15;hud.toast('持械嫌疑人已发现你');}
  suspect.yaw=toward(suspect,P);
  if(c.age<(c.nextFire??0))return false;
  c.nextFire=c.age+1.65;beam(from,to);burst(from.x,from.y,from.z,'spark',4);audio.cue('shot');damage(8);
  return true;
}

/* Effects share geometry and materials, transient meshes are returned to a small reusable pool. */
const fleckGeo=new THREE.BoxGeometry(1,1,1), tracerGeo=new THREE.CylinderGeometry(.023,.023,1,4);
const fxMat={spark:new THREE.MeshBasicMaterial({color:0xffda7b,toneMapped:false}),cash:new THREE.MeshLambertMaterial({color:0x82aa69}),dust:new THREE.MeshLambertMaterial({color:0xb89c85}),trace:new THREE.MeshBasicMaterial({color:0xffca78,toneMapped:false})};
const pools={spark:[],cash:[],dust:[],trace:[]},up=vec(0,1,0);
function fx(type){const mesh=pools[type].pop()||new THREE.Mesh(type==='trace'?tracerGeo:fleckGeo,fxMat[type]);
  scene.add(mesh);mesh.visible=true;return mesh}
function burst(x,y,z,type,n){
  for(let i=0;i<n&&particles.length<120;i++){
    const mesh=fx(type),cash=type==='cash';mesh.position.set(x,y,z);mesh.rotation.set(random()*3,random()*3,random()*3);
    mesh.scale.set(cash?.16:.045,cash?.013:.048,cash?.08:.12);
    particles.push({mesh,type,t:cash?.85+random()*.52:.23+random()*.33,vx:(random()-.5)*5,vy:1.7+random()*3.5,vz:(random()-.5)*5});
  }
}
function beam(a,b,color){
  const begin=vec(a.x,a.y??1.38,a.z),end=vec(b.x,b.y??1.12,b.z),dir=end.clone().sub(begin),len=dir.length();
  if(len<.1)return;const mesh=fx('trace');mesh.position.copy(begin).lerp(end,.5);mesh.scale.set(1,len,1);
  mesh.quaternion.setFromUnitVectors(up,dir.normalize());particles.push({mesh,type:'trace',t:.07,vx:0,vy:0,vz:0});
}
function tickFx(dt){
  for(let i=particles.length-1;i>=0;i--){const f=particles[i];f.t-=dt;
    if(f.t<=0){scene.remove(f.mesh);pools[f.type].push(f.mesh);particles.splice(i,1);continue;}
    if(f.type!=='trace'){f.vy-=8*dt;f.mesh.position.x+=f.vx*dt;f.mesh.position.z+=f.vz*dt;f.mesh.position.y=Math.max(.08,f.mesh.position.y+f.vy*dt);f.mesh.rotation.x+=dt*4;f.mesh.rotation.z+=dt*2.7;}
  }
  for(const p of [...city.props,...barriers]){
    if(!p.broken||p.fall>=1)continue;p.fall=Math.min(1,p.fall+dt*1.85);
    const rot=new THREE.Quaternion().setFromAxisAngle(vec(Math.cos(p.fallYaw),0,-Math.sin(p.fallYaw)),p.fall*Math.PI*.48);
    p.mesh.quaternion.copy(rot).multiply(p.baseQuat);
  }
}
function shoot(){
  if(mode!=='play'||P.vehicle||P.transfer||time<P.attackAt)return;
  if(armed()){fireRound();return;}
  if(!P.masked||P.weapon!=='crowbar')return;
  visit.passage=false;P.attackAt=time+.46;P.attack=1;P.yaw=camYaw;aimHold=.55;P.shake=.05;
  const hit=nearest(officers,P,o=>o.active&&inCone({x:P.x,z:P.z,yaw:camYaw},o,2.8,.88)).a;
  audio.cue('swing');
  if(hit){hitOfficer(hit,42,{x:Math.sin(camYaw),z:Math.cos(camYaw)});burst(hit.x,1,hit.z,'dust',6);}
  else soundIncident(6);
  for(const p of crowd)if(dist(P,p)<8)frighten(p,5);
}
function tickPlayer(dt){
  tickCombat(dt);aimHold=Math.max(0,aimHold-dt);P.attack=Math.max(0,P.attack-dt*4.8);P.shake*=Math.exp(-dt*10);
  const shiftHeld=keys.has('ShiftLeft')||keys.has('ShiftRight');
  if(!shiftHeld)P.needsSprintRelease=false;
  if(P.exhausted&&!P.needsSprintRelease&&P.stamina>=20)P.exhausted=false;
  if(P.vehicle||P.transfer){
    P.sprinting=false;P.runBlend=0;P.move=0;P.stamina=Math.min(100,P.stamina+dt*12);return;
  }
  const f=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0),s=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
  const amp=Math.hypot(f,s);
  const atTerminal=P.lock?.type==='atm'&&keys.has('KeyE');
  P.sprinting=!!amp&&shiftHeld&&!P.exhausted&&!atTerminal&&P.stamina>0;
  P.runBlend+=((P.sprinting?1:0)-P.runBlend)*(1-Math.exp(-dt*10));
  const weight=1-Math.min(1,Math.max(P.loot/lootCap(),haulKg/massLimit()))*(account.gear.includes('pack')?.135:.25);
  const speed=(4.05+3.10*P.runBlend)*weight*(P.removing?.5:1);
  P.move=0;
  if(atTerminal){alignAtATM(dt);}
  else if(amp){
    const dx=(f*Math.sin(camYaw)-s*Math.cos(camYaw))/amp,dz=(f*Math.cos(camYaw)+s*Math.sin(camYaw))/amp;
    const ox=P.x,oz=P.z;walk(P,dx*speed*dt,dz*speed*dt);
    for(const c of cars){const rx=P.x-c.x,rz=P.z-c.z,along=rx*Math.sin(c.yaw)+rz*Math.cos(c.yaw),across=rx*Math.cos(c.yaw)-rz*Math.sin(c.yaw);
      if(Math.abs(along)<2.1&&Math.abs(across)<1.03){const side=across>=0?1:-1,amount=1.04-Math.abs(across);
        const nx=P.x+side*Math.cos(c.yaw)*amount,nz=P.z-side*Math.sin(c.yaw)*amount;if(!blocked(nx,nz)){P.x=nx;P.z=nz;}else {P.x=ox;P.z=oz} }
    }
    P.move=Math.min(speed,Math.hypot(P.x-ox,P.z-oz)/dt);P.yaw=turn(P.yaw,aimHold>0?camYaw:Math.atan2(dx,dz),dt*15);
    if(P.move>.1){stepClock-=dt;if(stepClock<=0){audio.footstep(!!city.roomAt(P.x,P.z),P.runBlend);stepClock=.41-.13*P.runBlend;}}
  }
  P.stamina=clamp(P.stamina+dt*(P.sprinting?-13:12),0,100);
  if(P.sprinting&&P.stamina===0){
    P.exhausted=true;P.needsSprintRelease=true;
    hud.toast('体力耗尽 · 松开 Shift，恢复后可再次冲刺');
  }
  // Integrate cadence so changing pace at any world time never resets a limb mid-stride.
  P.stridePhase+=dt*(7.8+3.6*P.runBlend)*Math.min(1,P.move/3.7);
  if(fight.aim)P.yaw=camYaw;
  if(fireHeld&&P.weapon!=='pistol')shoot();
  player.mesh.position.set(P.x,groundLevel(P.x,P.z),P.z);player.mesh.rotation.set(0,P.yaw+Math.PI,0);
  const maskGesture=sampleMask();const terminalGesture=sampleTerminal(dt);
  player.pose(time,Math.min(1,P.move/5.4),P.runBlend,P.attack,maskGesture||terminalGesture,P.stridePhase);
}
function updateStreetSound(){
  const vehicle=P.vehicle,relative=c=>dist(c,P);
  let source=null;
  if(P.stars&&(P.stars>=2||dispatch.vehicle))for(const c of cars){
    if(c.kind==='police'&&!c.disabled&&!jammed(c)&&relative(c)<125&&(!source||relative(c)<relative(source)))source=c;
  }
  const room=city.roomAt(P.x,P.z);
  const vaultShade=room===bankRoom?clamp((city.vaultDoor.depthAt(P.x,P.z)+.35)/2.2,0,1):0;
  let siren=null;
  if(source){
    const distance=relative(source),dx=source.x-P.x,dz=source.z-P.z;
    const searching=dispatch.phase==='search',behindBuilding=segmentHit(P,source)<.99;
    const near=1/(1+(distance/26)**1.75),edge=clamp((125-distance)/35,0,1);
    const indoor=!!room,loss=(indoor?.67:1)*(behindBuilding?.76:1)*(vehicle?.81:1);
    const vx=(source.vx||0)-(vehicle?.vx||0),vz=(source.vz||0)-(vehicle?.vz||0);
    const closing=-(dx*vx+dz*vz)/Math.max(distance,1);
    // Crews ease off their horns when they switch from pursuit to searching the last sighting.
    const searchLevel=searching ? .7*clamp((10-(time-P.lastSeen))/7,0,1) : 1;
    if(searchLevel>0)siren={pan:clamp((-Math.cos(camYaw)*dx+Math.sin(camYaw)*dz)/Math.max(1,distance),-1,1),
      distance,search:searching,pitch:clamp(1+closing/160,.85,1.15),
      level:.86*near*edge*loss*searchLevel*(1-.55*vaultShade),
      cutoff:(1250+4300*near)*(indoor?.54:1)*(behindBuilding?.72:1)*(vehicle?.76:1)*(1-.64*vaultShade)};
  }
  if(audio.ctx?.state==='running'&&!audio.muted){
    const panAt=(o,d)=>clamp(((P.x-o.x)*Math.cos(camYaw)+(o.z-P.z)*Math.sin(camYaw))/Math.max(1,d),-1,1);
    const car=collectorJob.car,alarmAt=collectorAlarmTime();
    if(car&&alarmAt>=0){
      const d=relative(car),muffled=!!room||!!vehicle||!clearLine(P,car);
      const level=.62/(1+(d/5.6)**2)*(muffled?.44:1)*(audio.line?.id==='carOwnerCash'?.68:1);
      audio.carAlarm(level,panAt(car,d),muffled?1050:3900,alarmAt);
    }else audio.carAlarm(0);
    const bellDist=relative(bankRoom.bell);
    const exterior=room===bankRoom?1:(clearLine(P,bankRoom.bell)?.76:.48);
    const bellLevel=(bankRoom.alarmUntil>time&&bellDist<70) ? .62*exterior*(1-.60*vaultShade)
      *clamp((70-bellDist)/16,0,1)*clamp((bankRoom.alarmUntil-time)/1.2,0,1)/(1+(bellDist/10)**1.7) : 0;
    audio.bankAlarm(bellLevel,(vaultShade?4100*Math.pow(390/4100,vaultShade):4100)*exterior,panAt(bankRoom.bell,bellDist));
    const doorDist=relative(marketRoom.entry);
    const enclosure=room?(room===marketRoom?.48+.52*clamp(doorDist/3,0,1):1):.48*clamp(1-doorDist/1.6,0,1);
    const cabinet=nearest(marketRoom.chillers,P).a,cd=relative(cabinet);
    const traffic=[null,null];
    for(let i=0;i<cars.length;i++){
      const c=cars[i],d=relative(c);
      if(c===vehicle||c.disabled||Math.abs(c.speed)<.5||d>58)continue;
      const lane=i%2;
      if(traffic[lane]&&d>=traffic[lane].distance)continue;
      const radial=((P.x-c.x)*Math.sin(c.yaw)+(P.z-c.z)*Math.cos(c.yaw))*c.speed/Math.max(1,d);
      traffic[lane]={distance:d,pan:panAt(c,d),speed:Math.abs(c.speed),radial};
    }
    const talker=nearest(crowd,P,p=>p.active&&p.fear<=0).a;
    const td=talker?relative(talker):Infinity;
    audio.ambience({enclosure,cabin:!!vehicle,traffic,talk:Math.max(0,1-td/28)**1.4,
      talkPan:talker?panAt(talker,td):0,fridge:room===marketRoom?(1/(1+(cd/4)**2))*(.3+.7*enclosure):0,
      fridgePan:panAt(cabinet,cd)});
  }
  if(onDuty()&&visit.siren&&P.vehicle===patrolCar)siren={pan:0,level:.42,distance:0,search:false,pitch:1,cutoff:3400};
  audio.setRotor(air.mode==='off'?0:Math.max(0,1-dist(P,air)/105)*(air.reason==='garage'||air.reason==='interior'?.29:1));
  audio.setTraffic(vehicle?{speed:Math.abs(vehicle.speed),load:Math.max(0,vehicle.throttle),sport:vehicle.kind==='sport',collector:isCollectorCar(vehicle),condition:collectorJob.condition,slide:vehicle.slip}:null,siren);
}
function tickHeat(dt){
  const hadAir=air.visible;tickAir(dt);const source=observedBy(),visual=!!source||air.visible;
  const lostGround=!!air.ground&&!source;air.ground=source;P.seen=visual;
  if(P.stars===5&&hadAir&&!visual&&air.lastVisual>=P.lastSeen){
    recordContact(air.fix,'airLost');P.lastSeen=air.lastVisual;
  }
  if(P.masked&&visual)markAlert(Math.max(1,P.stars),false);
  else if(visit.role==='criminal'&&!P.masked&&P.loot&&time>inspectClock){
    inspectClock=time+1;
    if(officers.some(o=>o.active&&dist(o,P)<5&&clearLine(P,o))&&random()<.27){hud.toast('巡警认出了赃物');markAlert(Math.max(P.stars,1));}
  }
  if(P.stars&&visual){
    if(air.visible&&(time>=air.radioAt||(lostGround&&time>=air.radioAt-.52))){
      const car=P.vehicle,speed=car?Math.hypot(car.vx,car.vz):P.move;
      const heading=car&&speed>2?Math.atan2(car.vx,car.vz):car?.yaw??P.yaw;
      air.lastReport={x:air.fix.x,z:air.fix.z,time,ground:source,level:P.stars,speed,heading};
      recordContact(air.lastReport,'air',P.vehicle);air.radioAt=time+.65;air.reports++;
    }else if(source)recordContact(P,source,P.vehicle);
    if(P.stars<5&&time-incidentAt>24){incidentAt=time;markAlert(P.stars+1,false);}}
  else if(P.stars){
    if(time>=dispatchUntil)unseenClock+=dt;if(unseenClock>=7+P.stars*.8){P.stars--;unseenClock=0;if(!P.stars){standDown();hud.toast('追捕已解除');}}
  }
  pursuitPhase();
  if(P.stars&&time>reinforceClock){reinforcements();reinforceClock=time+3;}
  if(simTick%4===0)updateStreetSound();
  if(P.hp<35&&time>heartClock){audio.cue('heart');heartClock=time+.95}
  if(time-P.lastHit>14&&P.hp<100&&!P.stars)P.hp=Math.min(100,P.hp+dt*2.2);
}
const cargo=account.kept.slice();
const massLimit=()=>account.gear.includes('pack')?8:4.5;
const itemMass={coffee:.25,soda:.35,record:.20,meal:.34,wax:.08,soap:.8,book:.75,flowers:.35,notes:.09,gold:1};
let cashRolls=0,goodsValue=0,haulKg=0;
function weighBag(){
  goodsValue=0;haulKg=cashRolls*itemMass.notes;
  for(const piece of cargo){goodsValue+=goodsCatalog.get(piece.item).cash;haulKg+=itemMass[piece.item];}
}
weighBag();
function fitsPiece(t,extraValue=0,extraMass=0){return P.loot+extraValue+t.cash<=lootCap()&&haulKg+extraMass+itemMass[t.item]<=massLimit()+.0001;}
function haulDetail(){
  const counts=new Map();
  for(const p of cargo){const name=goodsCatalog.get(p.item).name;counts.set(name,(counts.get(name)||0)+1);}
  const lines=Array.from(counts,([name,n])=>name+' ×'+n);
  if(P.cash)lines.push('现钞 $'+P.cash.toLocaleString());
  return lines.join('、');
}
function pocketPiece(t){
  if(t.item==='notes'){P.cash+=t.cash;cashRolls++;}
  else cargo.push({item:t.item,grade:Math.floor(random()*3)});
  weighBag();
  t.stock(t.remaining()-1);t.resetAt=time+62;
  if(t.vaultStock){
    city.vaultDoor.resetAt=time+62;
    if(t.type==='cash'&&!t.ready&&city.vaultDoor.reserveCase.visible)reserveClaim=true;
    markAlert(Math.max(P.stars,P.seen?3:2),P.seen);
  }else if(P.seen)markAlert(Math.max(1,P.stars),true);
  P.lock=null;P.progress=0;syncEquipment();renderer.shadowMap.needsUpdate=true;
  recordVisit();incidentAt=time;audio.cue(t.item==='notes'?'notes':t.item==='gold'?'bullion':t.item==='soda'?'can':'paper');
  hud.toast(t.name+' ×1 · 估值 $'+t.cash+(t.ready?' · 余 '+t.remaining()+' 件':' · 已取空'));
}
function availableTarget(t){
  if(t.type==='car')return collectorJob.mode==='ready';
  if(t.type==='dropbox')return binAvailable(t);
  if(t.type==='vault')return !city.vaultDoor.unlocked;
  if(t.vaultStock)return city.vaultDoor.unlocked&&city.vaultDoor.amount>=.96&&t.ready!==false;
  return t.ready!==false;
}
function nearTarget(t,distance){
  return !!t&&distance<(t.reach||3.1)&&(!t.item||dist(P,t.grip)<1.68)&&(!t.room||city.roomAt(P.x,P.z)?.name===t.room)&&clearLine(P,t);
}
function closeToDealer(){
  return !P.vehicle&&!P.transfer&&city.roomAt(P.x,P.z)?.name==='后巷黑市'&&dist(P,city.marketDealer)<2.1&&clearLine(P,city.marketDealer);
}
function tickVault(dt){
  const door=city.vaultDoor;
  if(door.unlocked&&time>door.resetAt&&city.roomAt(P.x,P.z)?.name!=='太平洋银行'){
    door.unlocked=false;reserveClaim=false;
    if(door.reserveCase)door.reserveCase.visible=true;
    for(const t of city.targets)if(t.vaultStock)t.stock(t.capacity);
    renderer.shadowMap.needsUpdate=true;
  }
  const desired=door.unlocked?1:0;
  if(door.amount!==desired){door.set(THREE.MathUtils.clamp(door.amount+Math.sign(desired-door.amount)*dt*.92,0,1));
    if(door.amount===1&&dist(P,cashCart)<14)audio.cue('vaultStop');
    renderer.shadowMap.needsUpdate=true;}
}
function inExtractionZone(home){
  if(home.d<3.2)return true;
  const b=city.garageBays[city.homes.indexOf(home.a)];
  return !!b&&Math.abs(P.x-b.x)<=b.w/2&&Math.abs(P.z-b.z)<=b.d/2;
}
function updateInteraction(dt){
  tickVault(dt);updateCollectorRestock();
  if(P.transfer)return;
  const target=nearest(city.targets,P,t=>availableTarget(t)&&nearTarget(t,dist(P,t))),home=nearest(city.homes,P,h=>owns(city.homes.indexOf(h)));
  const t=target.a;
  if(P.lock&&(P.lock!==t||!keys.has('KeyE')||!P.masked||P.vehicle||P.removing)){
    P.lock.raise?.(0);P.lock.dispense?.(0);
  }
  if(inspectCollector(dt)||takeReserve(dt))return;
  const bagFits=t?.item?fitsPiece(t):t?.type!=='dropbox'||lootCap()-P.loot>=depositValue;
  if(bagFits&&keys.has('KeyE')&&P.masked&&!P.vehicle&&!P.removing&&t&&P.loot<lootCap()){
    if(P.lock!==t){P.lock=t;P.progress=0}
    const drill=account.gear.includes('drill')&&(t.type==='atm'||t.type==='vault');
    P.progress+=dt*(drill?1.4:1)/t.seconds;if(t.type!=='atm')P.yaw=turn(P.yaw,toward(P,t.grip||t),dt*9);
    t.raise?.(P.progress);t.dispense?.(P.progress);
    if(time>drillClock&&!t.item){audio.cue(t.type==='dropbox'||t.type==='car'?'paper':t.type==='store'||t.type==='cash'?'step':'drill');drillClock=time+.26}
    if(P.progress>=1){
      visit.passage=false;
      const site=t.room||t.name;
      if(!visit.sites.includes(site)){visit.sites.push(site);visit.streak=visit.sites.length;}
      if(t.item){pocketPiece(t);return;}
      t.dispense?.(0);
      if(t.type==='dropbox'){finishBagSearch(t);return;}
      if(t.type==='vault'){
        bankRoom.alarmUntil=time+42;city.vaultDoor.unlocked=true;city.vaultDoor.resetAt=time+75;
        P.lock=null;P.progress=0;audio.cue('vaultOpen');markAlert(Math.max(P.stars,1));
        hud.toast('库门开启 · 进入金库装走现钞');return;
      }
      const take=Math.min(t.cash,lootCap()-P.loot);P.cash+=take;t.ready=false;t.setEmpty?.(true);t.resetAt=time+62;
      if(t.type==='car')claimCarEnvelope(collectorJob.car);
      audio.cue(t.type==='car'?'paper':'loot');burst(P.x,1.3,P.z,'cash',16);syncEquipment();P.progress=0;P.lock=null;
      hud.toast('得手 +$'+take.toLocaleString()+' · 可从南部郡界出城');
      if(t.type==='car'){if(P.seen)markAlert(Math.max(1,P.stars));}
      else if(t===marketTill){if(P.seen)markAlert(Math.max(1,P.stars));startStoreJob();}
      else if(P.seen||P.stars)markAlert(Math.min(5,P.stars+1),P.seen);
      recordVisit();incidentAt=time;
    }
  }else{P.lock=null;P.progress=0}
  for(const t of city.targets)if(t.item&&!t.vaultStock&&t.remaining()<t.capacity&&time>=t.resetAt&&city.roomAt(P.x,P.z)?.name!==t.room){
    t.stock(t.capacity);renderer.shadowMap.needsUpdate=true;
  }
  for(const t of city.targets)if(!t.item&&t.type!=='car'&&t.type!=='dropbox'&&t.ready===false&&time>=t.resetAt){
    if(t===marketTill){
      if(city.roomAt(P.x,P.z)===marketRoom)continue;
      freshStoreShift();
    }
    t.ready=true;t.setEmpty?.(false);
  }
  P.extract=0;
}
function jammer(){
  if(!account.gear.includes('jammer')){hud.toast('黑市可购买信号干扰器');return}
  if(time<P.jamReady){hud.toast('干扰器充能中 · '+Math.ceil(P.jamReady-time)+' 秒');return;}
  P.jamUntil=time+8;P.jamReady=time+28;audio.cue('jam');hud.toast('信号干扰生效 · 30 米 / 8 秒');
}
const catalog=[
  {id:'drill',name:'静音电钻',price:900,description:'ATM 与金库的破解速度提高 40%'},
  {id:'pack',name:'轻量扩容背包',price:1450,description:'容量升至 $12,000 / 8 kg，满载减速降至 13.5%'},
  {id:'jammer',name:'信号干扰器',price:2100,description:'F 键干扰 30 米内的监控和警车雷达，持续 8 秒'},
  {id:'crowbar',name:'撬棍',price:0,description:'近距离挥击，命中可击退目标'},
  {id:'pistol',name:'消音手枪',price:750,description:'短促点射，枪响传播范围较小'},
  {id:'smg',name:'微型冲锋枪',price:2600,description:'按住鼠标左键持续射击'}];
function storeItems(){
  return [...ammoOffers(),...catalog.map(g=>({...g,owned:account.gear.includes(g.id),available:true,equipped:P.weapon===g.id})),
    ...city.homes.slice(1).map((h,i)=>({id:'home'+(i+1),name:h.name,description:'购买这处车库以解锁永久撤离点'+(account.earned<h.price?' · 累计收入需 $'+h.price.toLocaleString():''),
      price:h.price,owned:owns(i+1),available:account.earned>=h.price}))];
}
function buy(id){
  if(mode!=='shop')return;
  const item=storeItems().find(x=>x.id===id);if(!item||!item.available)return;
  if(item.count){
    if(account.bank<item.price)return;
    account.bank-=item.price;account.reserveAmmo[item.weapon]+=item.count;
    if(!save()){account.bank+=item.price;account.reserveAmmo[item.weapon]-=item.count;return;}
    audio.cue('magIn');showShop();return;
  }
  if(!item.owned){
    if(account.bank<item.price)return;account.bank-=item.price;
    if(id.startsWith('home')){account.homes.push(Number(id.slice(4)));updateHomes();}
    else {account.gear.push(id);if(guns[id]){account.magazines[id]=guns[id].size;account.reserveAmmo[id]=guns[id].size;}}audio.cue('cash');
  }
  if(['crowbar','pistol','smg'].includes(id)){P.weapon=id;account.weapon=id;syncEquipment();}
  save();showShop();
}
function releasePointer(){pointerWanted=false;if(document.pointerLockElement)document.exitPointerLock();}
function showShop(){if(onDuty()){hud.toast('先到警局下班再使用个人物资');return;}mode='shop';audio.quiet();clearHold();releasePointer();hud.shop({...account,board:demandBoard(account.marketDay),tickets:purchaseBoard()},storeItems(),buy,resume,acceptPurchase,markStockHome);}
function pause(){if(mode!=='play')return;mode='pause';audio.quiet();clearHold();releasePointer();hud.pause(resume)}
function resume(){if(mode!=='shop'&&mode!=='pause')return;hud.closeShop();hud.closePause();clearHold();mode='play';hudClock=0;}
function fail(type){
  if(mode!=='play')return;mode='fail';failType=type;failTime=0;clearHold();releasePointer();audio.cue('fail');hud.fail(type);
  if(['cash','delivery'].includes(collectorJob.mode))closeCollectorJob();
  else if(collectorJob.mode==='ready')resetCollectorChase();
  reserveClaim=false;
  const criminal=visit.role==='criminal';
  if(criminal){
    cargo.length=0;P.cash=0;cashRolls=0;if(!visit.washing)visit.tillTaken=false;
    if(type==='WASTED'&&account.weapon!=='crowbar'){
      account.reserveAmmo[account.weapon]=0;account.magazines[account.weapon]=0;
      account.gear=account.gear.filter(g=>g!==account.weapon);P.weapon=account.weapon='crowbar';
    }
    clearVisit();
  }
  hud.fail(type,criminal?(type==='BUSTED'?'背包已查扣，穿戴装备保留':'随身战利品及装备武器遗失'):onDuty()?'警局重新配发装备，个人财物保留':'城内平民保护 · 背包和装备保留');
  weighBag();recordVisit();
}
function respawn(){
  if(onDuty())visit.serviceRounds=guns.pistol.size;
  if(P.vehicle){P.vehicle.speed=0;P.vehicle=null;player.mesh.visible=true;}
  let r=onDuty()?station:city.respawns?.[failType]||city.homes[0];
  Object.assign(P,{x:r.x,z:r.z,hp:100,stamina:100,stars:0,seen:false,unmask:0,extract:0,arrest:0,removing:false,
    lock:null,progress:0,move:0,sprinting:false,exhausted:false,needsSprintRelease:false,runBlend:0,stridePhase:0,lastSeen:-100,lastHit:-99,shake:0,yaw:Math.PI});
  camYaw=Math.PI;unseenClock=0;standDown();mode='play';hud.clearFail();syncEquipment();snapCamera=true;
  hud.toast(failType==='BUSTED'?'已在警局门前获释':'已在医院门前苏醒');
}

// The inspection queue holds references to actual bag entries. A valuation is
// tied to the piece's condition at pickup, including after a keep and reload.
const inspection={queue:[],index:0,elapsed:0,quoted:false,proceeds:0,sold:0};
const conditionNotes={
  coffee:['封口有折痕','袋身完好','原封完整'],soda:['罐身轻微凹陷','罐体完好','漆面完整'],
  record:['封套磨边','封套完好','原封唱片'],meal:['纸盒受压','包装完好','封签完整'],
  wax:['外盒有划痕','外盒完好','封膜完整'],soap:['标签磨损','瓶身完好','瓶口封签完整'],
  book:['书角磨损','装帧完好','护封完整'],flowers:['花瓣轻损','花束完整','花形饱满'],
  gold:['表面有划痕','印记清晰','铸印完整']
};
// The exchange posts a weekly order book. Coefficients are percentages of a
// condition-adjusted reference price. Nothing here consumes simulation RNG.
const marketGroups=[
  {name:'咖啡',items:['coffee']},{name:'饮食',items:['soda','meal']},
  {name:'文娱',items:['record','book']},{name:'日用',items:['wax','soap']},
  {name:'鲜花',items:['flowers']},{name:'金条',items:['gold']}
];
const orders=[
  {title:'海滨市集开摊',rates:[100,122,88,101,125,100]},
  {title:'码头夜班订咖啡，金工坊补料',rates:[132,95,104,90,82,113]},
  {title:'唱片集市征货',rates:[86,106,137,113,94,98]},
  {title:'花店筹备周末婚礼',rates:[104,90,93,97,142,106]},
  {title:'车展采购养护用品',rates:[95,116,102,135,91,94]},
  {title:'海滩音乐节补给',rates:[119,138,111,88,102,90]},
  {title:'珠宝工坊交单',rates:[92,87,116,108,96,121]}
];
const orderOn=n=>orders[(n-1)%orders.length];
const groupOf=new Map(marketGroups.flatMap((g,i)=>g.items.map(item=>[item,i])));
function dateLabel(n){
  const date=new Date(Date.UTC(2026,5,n));
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日 周'+'日一二三四五六'[date.getUTCDay()];
}
function demandBoard(n){
  const order=orderOn(n);
  return {date:dateLabel(n),title:order.title,rates:order.rates.map((rate,i)=>marketGroups[i].name+' '+rate+'%').join('　')};
}
function appraisal(piece){
  const base=goodsCatalog.get(piece.item).cash;
  const rate=(piece.item==='gold'?[92,96,99]:[68,82,94])[piece.grade];
  const marketDay=account.marketDay,group=groupOf.get(piece.item);
  const order=orderOn(marketDay),demand=order.rates[group],tomorrow=orderOn(marketDay+1).rates[group];
  return {base,rate,demand,tomorrow,date:dateLabel(marketDay),order:order.title,
    price:Math.round(base*rate*demand/10000*(1+.04*Math.min(5,visit.streak))),note:conditionNotes[piece.item][piece.grade]};
}
function layOut(){
  const piece=inspection.queue[inspection.index],stock=goodsCatalog.get(piece.item);
  inspection.elapsed=0;inspection.quoted=false;inspection.offer={...appraisal(piece),reserved:reservationLabel(piece)};
  city.marketDealer.counter.present(piece.item);city.marketDealer.counter.lower(0);
  hud.appraise(stock.name,itemMass[piece.item],inspection.index+1,inspection.queue.length,inspection.proceeds,inspection.offer,counterTickets(),deliverPurchase);
  audio.cue(piece.item==='gold'?'bullion':'paper');renderer.shadowMap.needsUpdate=true;
}
function openCounter(){
  if(!closeToDealer()||mode!=='play')return;
  if(!cargo.length){showShop();return;}
  if(P.seen&&P.stars){hud.toast('买手看见了追兵，等视线解除再来');return;}
  Object.assign(inspection,{queue:cargo.slice(),index:0,proceeds:0,sold:0});
  // Arrival is a checkpoint for the goods actually brought to the desk.
  account.kept=cargo.slice();save();
  mode='buyer';clearHold();releasePointer();audio.quiet();
  document.getElementById('aim').hidden=true;layOut();tickBuyer(0);
}
function tickBuyer(dt){
  const piece=inspection.queue[inspection.index],bench=city.marketDealer.counter;
  inspection.elapsed+=dt;
  const t=Math.min(1,inspection.elapsed/.42);bench.lower(t*t*(3-2*t));
  if(!inspection.quoted&&inspection.elapsed>=(piece.item==='gold'?1.35:.95)){
    inspection.quoted=true;bench.readout('PV   /   NET',itemMass[piece.item].toFixed(2)+' kg');
    hud.quoteReady();audio.cue('scanner');renderer.shadowMap.needsUpdate=true;
  }
  const phase=Math.min(1,inspection.elapsed/(piece.item==='gold'?1.35:.95));
  merchant.pose(inspection.elapsed,0,0,0,{type:inspection.quoted?'paperwork':'serving',phase,weight:1});
  bench.view(camera,piece.item);player.mesh.visible=false;
  lightInterior(city.roomAt(P.x,P.z));city.updateInteriorVisibility(camera);city.cullCity(camera);
}
function leaveCounter(){
  if(mode!=='buyer')return;
  merchant.pose(0,0,0,0);city.marketDealer.counter.present(null);hud.closeCounter();mode='play';clearHold();snapCamera=true;
  updateCamera(0);updateHUD();renderer.shadowMap.needsUpdate=true;
  if(inspection.sold)hud.toast('E 领取柜台现钞 $'+inspection.proceeds.toLocaleString()+' · 背包剩余 '+cargo.length+' 件');
  else if(cargo.length)hud.toast('收回实物 · 背包内 '+cargo.length+' 件');
  inspection.queue=[];
}
function decideSale(sell){
  if(mode!=='buyer'||!inspection.quoted)return;
  const piece=inspection.queue[inspection.index],i=cargo.indexOf(piece);
  if(sell&&piece.reservedFor){hud.ticketError('本件已预留给'+reservationLabel(piece));return;}
  inspection.quoted=false;
  if(i<0){leaveCounter();return;}
  if(sell){
    const {price}=inspection.offer,previous=account.kept;
    account.kept=previous.filter(p=>p!==piece);const oldWait=visit.counterWait,priorClaimant=visit.claimant;visit.counter+=price;visit.counterWait=12;
    if(P.stars)visit.claimant='police';else if(visit.counter===price)visit.claimant=null;
    if(!save()){
      visit.counter-=price;visit.counterWait=oldWait;visit.claimant=priorClaimant;account.kept=previous;inspection.quoted=true;
      hud.toast('成交未保存，货物仍在背包中');return;
    }
    city.marketDealer.counter.money(visit.counter);cargo.splice(i,1);inspection.proceeds+=price;inspection.sold++;
    weighBag();syncEquipment();audio.cue('cash');
  }
  inspection.index++;
  if(inspection.index===inspection.queue.length)leaveCounter();else layOut();
}

// Each posting is identified by its issue day and desk. Deadlines include the
// whole named game day. An unaccepted posting leaves the board the next day.
const supplyRequests=[
  ['coffee',2,'海滨市集咖啡摊'],['coffee',3,'港区夜班食堂'],['record',2,'旧唱片交换会'],
  ['flowers',2,'海岸婚礼花坊'],['wax',2,'冲浪俱乐部'],['soda',3,'海滩音乐节'],['book',2,'西湾独立书店']
];
const bullionRequests=[[1,15],[2,23],[1,12],[1,18],[1,14],[1,10],[2,26]];
const orderDesks=['mixed','supply','bullion'];
const mixedClients=['海滨市集联合采购','港区补给站','周末唱片铺','婚礼筹备组','海湾冲浪社','音乐节后台','西湾礼品行'];
function purchaseTerms(issued,desk){
  const weekday=(issued-1)%7,[item,count,shop]=supplyRequests[weekday],[bars,rate]=bullionRequests[weekday];
  let lines=[{item,count}],client=shop,premium=30;
  if(desk==='bullion'){lines=[{item:'gold',count:bars}];client='棕榈街金工坊';premium=rate;}
  if(desk==='mixed'){
    lines.push({item:['gold','meal','soda','gold','soda','meal','gold'][weekday],count:1});
    client=mixedClients[weekday];premium=35;
  }
  return {issued,desk,lines,client,premium,deadline:issued+(desk==='bullion'?0:1)};
}
function ticketStatus(record,terms){
  if(!record)return 'open';
  if(record.expired)return 'expired';
  if(record.paid)return 'paid';
  return account.marketDay>terms.deadline?'expired':'active';
}
function activeOrders(){
  return account.buyerOrders.filter(r=>ticketStatus(r,purchaseTerms(r.issued,r.desk))==='active');
}
function orderKey(r){return r.issued+'-'+r.desk;}
function availableFor(p,key){return !p.reservedFor||p.reservedFor===key;}
function reservationLabel(p){
  const r=p.reservedFor&&account.buyerOrders.find(r=>orderKey(r)===p.reservedFor);
  return r?purchaseTerms(r.issued,r.desk).client+' · '+dateLabel(r.issued).split(' ')[0]:'';
}
function shelfPieces(){
  return account.storage.flatMap(b=>[...b.rack,...b.safe]).filter(Boolean);
}
// The bag keeps priority when the player sources a replacement elsewhere.
function trimReservations(key,lines,pieces){
  const room=new Map(lines.map(l=>[l.item,l.needed])),released=[];
  for(const p of pieces){
    if(p.reservedFor!==key)continue;
    const n=room.get(p.item)||0;
    if(n)room.set(p.item,n-1);
    else{delete p.reservedFor;released.push(p);}
  }
  return released;
}
function countOnShelf(item,bins,key){
  return bins[item==='gold'?'safe':'rack'].filter(p=>p?.item===item&&availableFor(p,key)).length;
}
function orderLines(terms,record){
  return terms.lines.map(({item,count})=>{
    const stock=goodsCatalog.get(item);
    const received=record?.paid&&!record.expired&&!record.received?count:(record?.received||[]).filter(p=>p.item===item).length;
    const carried=cargo.filter(p=>p.item===item&&availableFor(p,orderKey(terms))).length;
    return {item,count,name:stock.name,source:stock.room,received,carried,needed:Math.max(0,count-received)};
  });
}
function ticketView(terms,record,onlyPiece=null){
  const lines=orderLines(terms,record),received=record?.received||[],batch=[];
  for(const l of lines){
    const eligible=onlyPiece?[onlyPiece]:cargo;
    const key=orderKey(terms);
    const matching=eligible.filter(p=>p.item===l.item&&availableFor(p,key));
    matching.sort((a,b)=>Number(b.reservedFor===key)-Number(a.reservedFor===key));
    batch.push(...matching.slice(0,l.needed));
    l.reserved=[...cargo,...shelfPieces()].filter(p=>p.item===l.item&&p.reservedFor===key).length;
    l.stored=account.storage.reduce((n,b,i)=>n+(owns(i)?countOnShelf(l.item,b,key):0),0);
  }
  const locked=received.reduce((n,p)=>n+p.price,0);
  const entries=batch.map(p=>({item:p.item,grade:p.grade,day:account.marketDay,price:appraisal(p).price}));
  const batchPrice=entries.reduce((n,p)=>n+p.price,0),spot=locked+batchPrice;
  const complete=batch.length>0&&lines.every(l=>batch.filter(p=>p.item===l.item).length===l.needed);
  const bonus=complete?Math.round(spot*terms.premium/100):0;
  return {...terms,lines,batch,entries,received,locked,spot,batchPrice,bonus,complete,total:complete?spot+bonus:0,
    name:lines.map(l=>l.name+' × '+l.count).join(' + '),date:dateLabel(terms.deadline),
    paid:record?.paid||0,status:ticketStatus(record,terms)};
}
function receiptLines(pieces){
  const batches=new Map();
  for(const p of pieces){
    const key=p.day+'-'+p.item;
    if(!batches.has(key))batches.set(key,{day:p.day,item:p.item,count:0,price:0});
    const line=batches.get(key);line.count++;line.price+=p.price;
  }
  return Array.from(batches.values(),l=>dateLabel(l.day)+' · '+goodsCatalog.get(l.item).name+' × '+l.count+' · $'+l.price.toLocaleString());
}
// Read each owned property's actual slots; loose goods in the bag are already
// counted by packingPlan and never appear as stock in a second location.
function propertyManifest(r){
  const key=orderKey(r),homes=[];
  for(const [i,h] of city.homes.entries()){
    if(!owns(i))continue;
    const rows=new Map();
    for(const {piece:p} of localStock(i)){
      if(!rows.has(p.item))rows.set(p.item,{name:goodsCatalog.get(p.item).name,count:0,free:0,held:0,other:new Map()});
      const row=rows.get(p.item);row.count++;
      if(!p.reservedFor)row.free++;
      else if(p.reservedFor===key)row.held++;
      else{
        const owner=reservationLabel(p);
        row.other.set(owner,(row.other.get(owner)||0)+1);
      }
    }
    const items=[...rows.values()].map(row=>{
      const allocation=['未预留 '+row.free];
      if(row.held)allocation.push('本单 '+row.held);
      for(const [owner,count] of row.other)allocation.push('为'+owner+'预留 '+count);
      return row.name+' × '+row.count+'　'+allocation.join(' / ');
    });
    const plan=packingPlan(r,i),pickCounts=new Map();
    for(const {piece} of plan.take)pickCounts.set(piece.item,(pickCounts.get(piece.item)||0)+1);
    const pickList=Array.from(pickCounts,([id,n])=>goodsCatalog.get(id).name+' × '+n).join('、');
    homes.push({index:i,name:h.name,items,distance:Math.round(dist(P,h)),take:plan.take.length,pickList,
      pinned:account.stockRoute?.key===key&&account.stockRoute.home===i});
  }
  return homes;
}
function markStockHome(key,home){
  if(!['shop','storage'].includes(mode)||!activeOrders().some(r=>orderKey(r)===key)||
     !Number.isInteger(home)||!city.homes[home]||!owns(home))return;
  const previous=account.stockRoute,cancel=previous?.key===key&&previous.home===home;
  account.stockRoute=cancel?null:{key,home};
  if(!save()){account.stockRoute=previous;hud.toast('导航标记未保存');return;}
  if(!cancel)bankPinned=false;
  if(mode==='shop')resume();
  else if(home!==stashSession.home&&!cancel)leaveStorage();
  else{stashSession.selected=key;storageRows();return;}
  updateHUD();hud.toast(cancel?'已取消取货标记':'雷达已标记 · '+city.homes[home].name);
}
function stockRouteGoal(){
  const route=account.stockRoute;if(!route)return null;
  const record=account.buyerOrders.find(r=>orderKey(r)===route.key);
  if(!record||ticketStatus(record,purchaseTerms(record.issued,record.desk))!=='active')return null;
  if(route.home===-1){
    if(!cargo.some(p=>p.reservedFor===route.key))return null;
    return {a:city.marketDealer.entry,label:'订单交货 · 后巷交易所'};
  }
  const h=city.homes[route.home];
  return h&&owns(route.home)?{a:h,label:'订单取货 · '+h.name}:null;
}
function routeAfterPacking(r,home){
  const route=account.stockRoute,key=orderKey(r);
  if(!route||route.key!==key||route.home!==home)return route;
  const complete=orderLines(purchaseTerms(r.issued,r.desk),r).every(l=>l.carried>=l.needed);
  if(complete)return {key,home:-1};
  const next=nearest(city.homes,P,h=>{
    const i=city.homes.indexOf(h);return i!==home&&owns(i)&&packingPlan(r,i).take.length>0;
  }).a;
  if(next)return {key,home:city.homes.indexOf(next)};
  return cargo.some(p=>p.reservedFor===key)?{key,home:-1}:null;
}

function purchaseBoard(){
  const issued=account.marketDay;
  const list=orderDesks.map(desk=>ticketView(purchaseTerms(issued,desk),account.buyerOrders.find(r=>r.issued===issued&&r.desk===desk)));
  for(const r of account.buyerOrders)if(r.issued!==issued)list.push(ticketView(purchaseTerms(r.issued,r.desk),r));
  for(const t of list){
    t.history=receiptLines(t.received);
    if(t.status==='active')t.properties=propertyManifest(t);
  }
  return list;
}
function acceptPurchase(issued,desk){
  if(mode!=='shop'||issued!==account.marketDay||!orderDesks.includes(desk))return;
  if(account.buyerOrders.some(r=>r.issued===issued&&r.desk===desk))return;
  account.buyerOrders.push({issued,desk,paid:0});
  if(!save()){account.buyerOrders.pop();hud.toast('接单未保存，请重试');return;}
  audio.cue('paper');showShop();
}
function counterTickets(){
  const piece=inspection.queue[inspection.index];
  return activeOrders().map(r=>{
    const t=ticketView(purchaseTerms(r.issued,r.desk),r);
    return {...t,canChooseOne:t.batch.includes(piece)&&t.batch.length>1};
  });
}
function deliverPurchase(issued,desk,one=false){
  if(mode!=='buyer'||!inspection.quoted||!closeToDealer())return;
  const r=account.buyerOrders.find(r=>r.issued===issued&&r.desk===desk);
  if(!r)return;
  const current=inspection.queue[inspection.index];
  if(one&&!cargo.includes(current))return;
  const bid=ticketView(purchaseTerms(issued,desk),r,one?current:null);
  if(bid.status!=='active'||!bid.batch.length)return;
  // Commit the receipt, remaining bag and payment together. World meshes are
  // changed only after the save succeeds.
  const batch=new Set(bid.batch),previousKept=account.kept,previousOrders=account.buyerOrders;
  account.kept=cargo.filter(p=>!batch.has(p));
  const updated={...r,received:[...bid.received,...bid.entries],paid:bid.total};
  account.buyerOrders=previousOrders.map(order=>order===r?updated:order);
  const key=orderKey(r);
  const released=trimReservations(key,orderLines(bid,updated),[...account.kept,...shelfPieces()]);
  const previousRoute=account.stockRoute;
  if(bid.complete&&previousRoute?.key===key)account.stockRoute=null;
  const oldWait=visit.counterWait,priorClaimant=visit.claimant;visit.counter+=bid.total;
  if(bid.total){visit.counterWait=12;if(P.stars)visit.claimant='police';else if(visit.counter===bid.total)visit.claimant=null;}
  if(!save()){
    for(const p of released)p.reservedFor=key;
    account.stockRoute=previousRoute;account.buyerOrders=previousOrders;account.kept=previousKept;visit.counter-=bid.total;visit.counterWait=oldWait;visit.claimant=priorClaimant;
    hud.ticketError('交货未保存，请重试。');return;
  }
  for(let i=cargo.length-1;i>=0;i--)if(batch.has(cargo[i]))cargo.splice(i,1);
  city.marketDealer.counter.money(visit.counter);weighBag();syncEquipment();audio.cue(bid.complete?'cash':'paper');leaveCounter();
  if(bid.complete){
    hud.showReceipt(bid.client+' · 柜台取款',bid.total,'各批普通货款 $'+bid.spot.toLocaleString()+' + 加价 $'+bid.bonus.toLocaleString());
  }else{
    hud.toast('已签收 '+batch.size+' 件 · 累计待结 $'+bid.spot.toLocaleString()+' · B 查看交货单');
  }
}
function trackedGoal(){
  const tickets=activeOrders().map(r=>{const t=purchaseTerms(r.issued,r.desk);
    const missing=orderLines(t,r).filter(l=>l.needed>0);
    return {key:orderKey(r),deadline:t.deadline,missing,ready:missing.some(l=>l.carried>0)};
  }).filter(t=>t.missing.length);
  tickets.sort((a,b)=>Number(b.ready)-Number(a.ready)||a.deadline-b.deadline);
  const t=tickets[0];if(!t)return null;
  const shelf=t.ready?null:nearest(city.homes,P,h=>{
    const i=city.homes.indexOf(h);return owns(i)&&t.missing.some(l=>countOnShelf(l.item,account.storage[i],t.key)>0);
  }).a;
  const line=t.missing.find(l=>t.ready?l.carried>0:shelf&&countOnShelf(l.item,account.storage[city.homes.indexOf(shelf)],t.key)>0)||t.missing[0];
  return {a:t.ready?city.marketDealer.entry:shelf||goodsCatalog.get(line.item),
    label:(t.ready?'去柜台交货':shelf?'去安全屋取货':'补货')+' · '+line.name+' 待交 '+line.needed};
}

let stashSession=null;
const storageLight=new THREE.PointLight(0xffedcf,1.6,3.2,1.1);
storageLight.visible=false;scene.add(storageLight);
const storageLabel={rack:'货架',safe:'保险柜'};
function restoreFurniture(){
  account.storage.forEach((bins,i)=>{
    for(const kind of ['rack','safe'])bins[kind].forEach((p,slot)=>{
      if(p)city.homeFurniture[i].display(kind,slot,p);
    });
  });
}
function nearbyStorage(){
  if(P.vehicle||P.transfer)return null;
  let access=null,best=1.32;
  city.homeFurniture.forEach((unit,home)=>{
    if(!owns(home))return;
    for(const [kind,spot] of Object.entries(unit.stops)){
      const d=dist(P,spot);
      if(d<best&&clearLine(P,spot)){access={home,kind};best=d;}
    }
  });
  return access;
}
function localStock(home){
  const slots=[];
  for(const kind of ['rack','safe'])account.storage[home][kind].forEach((piece,slot)=>{
    if(piece)slots.push({kind,slot,piece});
  });
  return slots;
}
function packingPlan(r,home){
  const key=orderKey(r),terms=purchaseTerms(r.issued,r.desk),mark=[],take=[],stock=localStock(home);
  let extraValue=0,extraMass=0,blockedByCapacity=false;
  for(const line of orderLines(terms,r)){
    let need=line.needed-cargo.filter(p=>p.item===line.item&&p.reservedFor===key).length;
    for(const p of cargo){
      if(need<=0)break;
      if(p.item===line.item&&!p.reservedFor){mark.push(p);need--;}
    }
    const options=stock.filter(s=>s.piece.item===line.item&&availableFor(s.piece,key));
    options.sort((a,b)=>Number(b.piece.reservedFor===key)-Number(a.piece.reservedFor===key));
    for(const s of options){
      if(need<=0)break;
      const product=goodsCatalog.get(line.item);
      if(!fitsPiece(product,extraValue,extraMass)){blockedByCapacity=true;break;}
      take.push(s);extraValue+=product.cash;extraMass+=itemMass[line.item];need--;
    }
  }
  return {mark,take,blockedByCapacity};
}
function packForOrder(){
  if(mode!=='storage')return;
  const {home,selected:key}=stashSession,r=activeOrders().find(r=>orderKey(r)===key);
  if(!r)return;
  const {mark,take,blockedByCapacity}=packingPlan(r,home);
  if(!take.length&&!mark.length)return;
  const oldKept=account.kept,bagSize=cargo.length,oldTags=new Map();
  for(const p of [...mark,...take.map(s=>s.piece)]){oldTags.set(p,p.reservedFor);p.reservedFor=key;}
  for(const {kind,slot,piece} of take){account.storage[home][kind][slot]=null;cargo.push(piece);}
  account.kept=[...new Set([...oldKept,...mark,...take.map(s=>s.piece)])];
  weighBag();
  const previousRoute=account.stockRoute;account.stockRoute=routeAfterPacking(r,home);
  const released=trimReservations(key,orderLines(purchaseTerms(r.issued,r.desk),r),[...cargo,...shelfPieces()]);
  if(!save()){
    account.stockRoute=previousRoute;
    for(const p of released)p.reservedFor=key;
    for(const [p,tag] of oldTags){if(tag)p.reservedFor=tag;else delete p.reservedFor;}
    account.kept=oldKept;cargo.length=bagSize;weighBag();
    for(const {kind,slot,piece} of take)account.storage[home][kind][slot]=piece;
    stashSession.notice='装包未保存，货物和预留已还原';storageRows();return;
  }
  for(const {kind,slot} of take)city.homeFurniture[home].display(kind,slot,null);
  syncEquipment();audio.cue('paper');renderer.shadowMap.needsUpdate=true;
  stashSession.notice='从本屋装入 '+take.length+' 件'+(mark.length?' · 随身另配 '+mark.length+' 件':'')+
    (blockedByCapacity?' · 背包容量不足，其余货留在原处':'');
  if(previousRoute!==account.stockRoute&&account.stockRoute){
    stashSession.notice+=' · 下一站 '+(account.stockRoute.home===-1?'后巷交易所':city.homes[account.stockRoute.home].name);
  }
  storageRows();
}
function toggleReservation(direction,index){
  if(mode!=='storage')return;
  const {home,kind,selected:key}=stashSession,r=activeOrders().find(r=>orderKey(r)===key);
  const p=direction==='in'?cargo[index]:account.storage[home][kind][index];
  if(!r||!p||!availableFor(p,key))return;
  const old=p.reservedFor;
  if(old)delete p.reservedFor;
  else{
    if(direction==='in')return;
    const line=orderLines(purchaseTerms(r.issued,r.desk),r).find(l=>l.item===p.item);
    if(!line||[...cargo,...shelfPieces()].filter(x=>x.item===p.item&&x.reservedFor===key).length>=line.needed)return;
    p.reservedFor=key;
  }
  if(!save()){
    if(old)p.reservedFor=old;else delete p.reservedFor;
    stashSession.notice='预留未保存，请重试';
  }else stashSession.notice=goodsCatalog.get(p.item).name+(old?'已解除预留':'已预留给'+reservationLabel(p));
  storageRows();
}
function selectStashOrder(key){
  if(mode!=='storage'||!activeOrders().some(r=>orderKey(r)===key))return;
  stashSession.selected=key;stashSession.notice='';storageRows();
}

function storageRows(){
  const {home,kind}=stashSession,slots=account.storage[home][kind];
  const orders=activeOrders(),r=orders.find(r=>orderKey(r)===stashSession.selected)||orders[0];
  const key=r?orderKey(r):'';stashSession.selected=key;
  const holdings=[...cargo,...shelfPieces()],terms=r&&purchaseTerms(r.issued,r.desk);
  const lines=r?orderLines(terms,r):[],plan=r&&packingPlan(r,home);
  const reserved=item=>holdings.filter(p=>p.item===item&&p.reservedFor===key).length;
  const row=(p,index)=>{
    const offer=appraisal(p),owner=reservationLabel(p);
    const trend=offer.tomorrow>offer.demand?'走高':offer.tomorrow<offer.demand?'回落':'持平';
    const line=lines.find(l=>l.item===p.item);
    return {index,name:goodsCatalog.get(p.item).name,owner,own:!!key&&p.reservedFor===key,
      reservable:!!line&&!p.reservedFor&&reserved(p.item)<line.needed,
      detail:offer.note+' · '+itemMass[p.item].toFixed(2)+' kg · 今日 $'+offer.price.toLocaleString()+' · 明日'+trend};
  };
  const bag=[],stored=[];
  cargo.forEach((p,i)=>{if((p.item==='gold')===(kind==='safe'))bag.push(row(p,i));});
  slots.forEach((p,i)=>{if(p)stored.push({...row(p,i),slot:String.fromCharCode(65+Math.floor(i/3))+(i%3+1),fits:fitsPiece(goodsCatalog.get(p.item))});});
  hud.storage({home:city.homes[home].name,kind,label:storageLabel[kind],bag,stored,capacity:slots.length,
    selected:key,properties:r?propertyManifest(r):[],options:orders.map(o=>({key:orderKey(o),label:purchaseTerms(o.issued,o.desk).client+' · '+dateLabel(o.issued)+' 接单'})),
    packReady:!!plan&&(plan.take.length>0||plan.mark.length>0),
    packLabel:plan?.take.length?'按缺口装包 · '+plan.take.length+' 件':plan?.mark.length?'配用随身货物':plan?.blockedByCapacity?'背包容量不足':'没有待装货物',
    tickets:r?[...lines.map(l=>l.name+'　已交 '+l.received+'/'+l.count+' · 本单预留 '+reserved(l.item)+' · 本屋可用 '+countOnShelf(l.item,account.storage[home],key)),
      terms.deadline===account.marketDay?'今晚到期':'截止 '+dateLabel(terms.deadline),
      ...(r.received?.length?['已交待结 $'+r.received.reduce((n,p)=>n+p.price,0).toLocaleString()]:[])]:[],board:demandBoard(account.marketDay),nextTitle:orderOn(account.marketDay+1).title,
    restStatus:P.stars>0?'解除通缉后可过夜':stashSession.waking>0?'已过夜':'',
    load:haulKg.toFixed(2)+' / '+massLimit()+' kg',notice:stashSession.notice},moveStoredPiece,toggleReservation,selectStashOrder,packForOrder,markStockHome);
}
function openStorage(access){
  if(!access||mode!=='play')return;
  if(P.seen&&P.stars){hud.toast('等追兵视线解除后再存取');return;}
  mode='storage';stashSession={...access,selected:account.stockRoute?.key,door:0,waking:0,notice:''};
  storageLight.position.copy(city.homeFurniture[access.home].lamp);storageLight.visible=true;
  clearHold();releasePointer();audio.quiet();document.getElementById('aim').hidden=true;
  storageRows();tickStorage(0);
}
function storageTab(kind){
  if(!stashSession||!(kind==='safe'||kind==='rack')||kind===stashSession.kind)return;
  stashSession.kind=kind;stashSession.notice='';storageRows();tickStorage(0);
}
function moveStoredPiece(direction,index){
  if(mode!=='storage'||!stashSession||!Number.isInteger(index))return;
  const {home,kind}=stashSession,slots=account.storage[home][kind];
  const depositing=direction==='in',slot=depositing?slots.indexOf(null):index;
  if(slot<0||slot>=slots.length)return;
  const p=depositing?cargo[index]:slots[slot];
  if(!p||(p.item==='gold')!==(kind==='safe'))return;
  if(!depositing&&!fitsPiece(goodsCatalog.get(p.item))){stashSession.notice='背包剩余容量不足';storageRows();return;}
  // Commit both locations in the same save. Only then update the physical scene.
  const oldKept=account.kept;
  if(depositing){
    cargo.splice(index,1);slots[slot]=p;account.kept=oldKept.filter(other=>other!==p);
  }else{
    slots[slot]=null;cargo.push(p);account.kept=[...oldKept,p];
  }
  if(!save()){
    if(depositing){cargo.splice(index,0,p);slots[slot]=null;}else{cargo.pop();slots[slot]=p;}
    account.kept=oldKept;stashSession.notice='浏览器无法保存，本次存取已取消';storageRows();return;
  }
  weighBag();syncEquipment();city.homeFurniture[home].display(kind,slot,slots[slot]);
  audio.cue(kind==='safe'?'bullion':'paper');renderer.shadowMap.needsUpdate=true;
  stashSession.notice=goodsCatalog.get(p.item).name+(depositing?'已放入'+storageLabel[kind]:'已取回背包');
  storageRows();
}
function restOvernight(){
  if(mode!=='storage'||!stashSession||P.stars>0||stashSession.waking>0)return;
  const previous=account.buyerOrders;
  let expiring=0,payout=0;
  const expiredKeys=new Set();
  const next=previous.map(r=>{
    const t=purchaseTerms(r.issued,r.desk);
    if(ticketStatus(r,t)!=='active'||t.deadline!==account.marketDay)return r;
    const paid=(r.received||[]).reduce((sum,p)=>sum+p.price,0);
    expiredKeys.add(orderKey(r));expiring++;payout+=paid;return {...r,paid,expired:true};
  });
  const released=[...cargo,...shelfPieces()].filter(p=>expiredKeys.has(p.reservedFor)).map(p=>[p,p.reservedFor]);
  for(const [p] of released)delete p.reservedFor;
  const previousRoute=account.stockRoute;
  if(expiredKeys.has(previousRoute?.key))account.stockRoute=null;
  account.marketDay++;account.bank+=payout;account.earned+=payout;
  account.buyerOrders=next.filter(r=>r.issued>=account.marketDay-2);
  if(!save()){
    for(const [p,key] of released)p.reservedFor=key;
    account.stockRoute=previousRoute;account.marketDay--;account.buyerOrders=previous;account.bank-=payout;account.earned-=payout;
    stashSession.notice='过夜未保存，日期和结款均已还原';storageRows();return;
  }
  setTime(1);stashSession.waking=1.1;
  stashSession.notice=expiring?expiring+' 张订单已到期 · 已交货按普通报价到账 $'+payout.toLocaleString():'一夜过去，买手已发来今天的收购单。';
  if(released.length)stashSession.notice+=' · 已解除 '+released.length+' 件预留';
  audio.cue('scanner');renderer.shadowMap.needsUpdate=true;storageRows();
}
function tickStorage(dt){
  if(stashSession.waking>0){
    stashSession.waking=Math.max(0,stashSession.waking-dt);
    if(!stashSession.waking)storageRows();
  }
  const {home,kind}=stashSession,fixture=city.homeFurniture[home],target=kind==='safe'?1:0;
  const before=stashSession.door;
  stashSession.door+=Math.sign(target-before)*Math.min(dt*3.5,Math.abs(target-before));
  if(before!==stashSession.door){fixture.door(stashSession.door);renderer.shadowMap.needsUpdate=true;}
  fixture.view(camera,kind);player.mesh.visible=false;city.updateInteriorVisibility(camera);city.cullCity(camera);
}
function leaveStorage(){
  if(!stashSession)return;
  storageLight.visible=false;city.homeFurniture[stashSession.home].door(0);stashSession=null;hud.closeStorage();mode='play';
  clearHold();snapCamera=true;updateCamera(0);updateHUD();renderer.shadowMap.needsUpdate=true;
}

// One record owns a visit, an unpaid shift, and the physical money on the fence's counter.
const visit=account.visit;
const station=city.respawns.BUSTED, border={x:0,z:105}, patrolBay={x:71,z:-5.8};
const bankLobby=bankRoom.entry;
let policePlayer=null, patrolCar=null, suspect=null, collector=null, guidePins=false;
let checkpointAt=0;
const actorPool=new Map();
function caseWalker(kind,x,z,yaw,color){
  const a=actorPool.get(kind);
  if(!a)return newWalker(kind,x,z,yaw,color,[]);
  actorPool.delete(kind);a.model.mesh.rotation.z=0;Object.assign(a,{x,z,yaw,path:null,localRoute:null});
  scene.add(a.model.mesh);place(a);return a;
}
function parkActor(a){scene.remove(a.model.mesh);actorPool.set(a.kind,a);}
function stockRecord(){
  return city.targets.flatMap((t,i)=>t.item&&t.remaining()<t.capacity||t===marketTill&&!t.ready?
    [{i,n:t.item?t.remaining():0,left:Math.max(0,(t.resetAt||0)-time)}]:[]);
}
function restoreStock(){
  for(const row of visit.stock||[]){
    const t=city.targets[row.i];if(!t)continue;
    if(t.item)t.stock(clamp(row.n,0,t.capacity));
    else if(t===marketTill){t.ready=false;t.setEmpty?.(true);}
    t.resetAt=time+row.left;
  }
}
function onDuty(){return visit.role==='police';}
function recordVisit(){
  visit.store={...storeJob,noteUntil:Math.max(0,storeJob.noteUntil-time),empty:depositBins.map(b=>b.ready===false)};
  visit.vault={open:city.vaultDoor.unlocked,left:Math.max(0,city.vaultDoor.resetAt-time)||0,reserve:reserveClaim,caseVisible:city.vaultDoor.reserveCase.visible};
  visit.cashRolls=cashRolls;
  if(onDuty()&&patrolCar)visit.parkedCruiser={x:patrolCar.x,z:patrolCar.z,yaw:patrolCar.yaw};
  visit.pursuitDriver=!!(visit.incident?.ride&&patrolCar&&P.vehicle===patrolCar);
  visit.stock=stockRecord();visit.cash=P.cash;visit.stars=P.stars;visit.x=P.x;visit.z=P.z;
  if(suspect&&visit.incident){visit.incident.x=suspect.x;visit.incident.z=suspect.z;}
  if(visit.incident?.ride&&getawayCar){
    const {x,z,yaw,speed,point}=getawayCar;Object.assign(visit.incident.ride,{x,z,yaw,speed,point});
  }
  account.kept=cargo.slice();return save();
}
function setUniform(){
  if(onDuty()&&!policePlayer)policePlayer=createPerson('police',0x293c54);
  scene.remove(player.mesh);player=onDuty()?policePlayer:civilianPlayer;scene.add(player.mesh);
  player.mesh.position.set(P.x,groundLevel(P.x,P.z),P.z);player.mesh.visible=!P.vehicle;
  cancelGunAction();P.weapon=onDuty()?'pistol':account.weapon;syncEquipment();
}
function worldSign(label,color,p){
  const cv=document.createElement('canvas');cv.width=512;cv.height=96;const g=cv.getContext('2d');
  g.fillStyle='#192d36';g.fillRect(0,0,512,96);g.fillStyle=color;g.fillRect(0,85,512,11);
  g.fillStyle='#ffffff';g.font='bold 46px system-ui';g.textAlign='center';g.fillText(label,256,62);
  const m=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true}));
  m.position.set(p.x,3.05,p.z);m.scale.set(4.45,.83,1);scene.add(m);return m;
}
let suspectPin;
function setupVisit(){
  worldSign('POLICE  /  DUTY','#75b7fa',station);
  worldSign('COUNTY LINE  ↑','#90d590',border);
  suspectPin=worldSign('嫌疑人  /  SUSPECT','#f8bc64',marketRoom.entry);suspectPin.visible=false;
  if(Number.isFinite(visit.x)&&Number.isFinite(visit.z)&&!blocked(visit.x,visit.z)){P.x=visit.x;P.z=visit.z;}
  restoreStock();
  if(visit.store){
    const {empty,...stored}=visit.store;Object.assign(storeJob,stored);marketTill.setShift(storeJob.slot);
    depositBins.forEach((b,i)=>{b.ready=!empty[i];b.setEmpty(!b.ready);});
  }
  if(visit.vault?.open){
    city.vaultDoor.unlocked=true;city.vaultDoor.set(1);city.vaultDoor.resetAt=time+visit.vault.left;
    reserveClaim=visit.vault.reserve;city.vaultDoor.reserveCase.visible=visit.vault.caseVisible;
  }
  cashRolls=visit.cashRolls||0;P.cash=visit.cash;P.masked=P.faceMasked=visit.role==='criminal';P.stars=P.masked?visit.stars:0;
  if(onDuty()){
    setUniform();issueCar(visit.parkedCruiser);
    if(visit.incident)restoreSuspect();
    if(visit.incident?.ride&&visit.pursuitDriver){
      P.vehicle=patrolCar;patrolCar.driven=true;P.x=patrolCar.x;P.z=patrolCar.z;P.yaw=camYaw=patrolCar.yaw;seatPlayer(patrolCar);
    }
  }
  city.marketDealer.counter.money(visit.counter);weighBag();
}
function issueCar(parked){
  if(patrolCar)return;
  const valid=parked&&[parked.x,parked.z,parked.yaw].every(Number.isFinite)&&carFits(parked.x,parked.z,parked.yaw);
  const bay=valid?parked:patrolBay;
  patrolCar=newCar('police',0x101920,bay.x,bay.z,valid?bay.yaw:-Math.PI/2,null,'duty');
}
function clearCaseActor(impounded=false){
  releaseEscapeCar(impounded);
  if(suspect){parkActor(suspect);suspect=null;}
  suspectPin.visible=false;
}
// Only open sales floors with a physical, replenishable display can generate a theft.
const theftSites=city.targets.filter(t=>['coffee','record','book','soap','flowers','wax'].includes(t.item)
  &&occupiedRooms.some(r=>r.name===t.room));
const responseBonus=120;
function caseRoom(c){return occupiedRooms.find(r=>r.name===c.room)||marketRoom;}
function caseStock(c){return city.targets[c.stockIndex];}
function dispatchRoll(){
  // Persist a separate stream so reloads neither reroll an open case nor restart the sequence.
  if(!Number.isInteger(visit.radioSeed))visit.radioSeed=crypto.getRandomValues(new Uint32Array(1))[0];
  visit.radioSeed=(Math.imul(1664525,visit.radioSeed)+1013904223)>>>0;
  return visit.radioSeed/4294967296;
}
function issueTheft(){
  const available=theftSites.filter(t=>t.remaining()>0);
  if(!available.length){visit.radioWait=8;return;}
  const other=available.filter(t=>t.room!==visit.lastCallRoom),choices=other.length?other:available;
  const training=visit.lesson==='duty';
  const t=training?(available.find(t=>t.item==='coffee')||available[0]):choices[Math.floor(dispatchRoll()*choices.length)];
  const r=occupiedRooms.find(room=>room.name===t.room);
  const roll=dispatchRoll(),behavior=training?'yield':roll<.30?'run':roll<.46?'offer':roll<.72?'driver':'yield';
  visit.lastCallRoom=r.name;
  visit.incident={serial:++visit.serial,room:r.name,stockIndex:city.targets.indexOf(t),x:t.x,z:t.z,
    state:'reported',behavior,age:0,phase:'taking',cash:0,items:[],warned:false,bribe:behavior==='offer'?320:0};
  if(behavior==='driver'){
    visit.incident.ride=planEscape(r);
    if(!visit.incident.ride)visit.incident.behavior='run';
  }
  restoreSuspect();suspect.yaw=toward(suspect,t.grip);place(suspect);
  beginWitnessEvent(r);r.reported=true;r.witnessPoint={x:t.x,z:t.z};
  audio.cue('dispatch');hud.toast('警务调度 · '+r.name+'报案：有人正在拿走'+t.name);
  recordVisit();
}
function restoreSuspect(){
  const c=visit.incident;
  loadEscapeCar(c);
  suspect=caseWalker('civilian',c.x,c.z,Math.PI,0x94593f);
  suspect.model.equip(!c.phase,c.cash+c.items.length*70,c.phase?'':c.behavior==='armed'?'pistol':'crowbar');
  suspectPin.position.set(c.x,3.1,c.z);
  suspect.model.mesh.rotation.z=c.state==='down'?1.18:0;suspectPin.visible=!chaseStage(c)||c.ride.visible;
}
function receiveCall(armedCall=false){
  if(!onDuty()||visit.incident)return;
  if(!armedCall){issueTheft();return;}
  const coffee=goodsCatalog.get('coffee'),cash=marketTill.ready!==false?marketTill.cash:0;
  if(!cash&&!coffee.remaining()){issueTheft();return;}
  const items=coffee.remaining()?[{item:'coffee',grade:visit.serial%3}]:[];
  if(items.length){coffee.stock(coffee.remaining()-1);coffee.resetAt=time+62;}
  if(cash){marketTill.ready=false;marketTill.setEmpty?.(true);marketTill.resetAt=time+62;}
  const serial=++visit.serial,p=marketRoom.people.stops[0];
  visit.incident={serial,x:p.x,z:p.z,state:'reported',behavior:'armed',warned:false,
    cash,items,bribe:320,age:0};
  restoreSuspect();beginWitnessEvent(marketRoom);audio.cue('dispatch');
  hud.toast('调度台 · 24/7 报告持械嫌疑人，已标记现场');recordVisit();
}
function startDuty(armedCall=false){
  if(visit.role!=='civilian')return;
  if(['atm','store'].includes(visit.lesson)||armedCall&&['duty','patrol'].includes(visit.lesson))visit.lesson='free';
  visit.role='police';guidePins=false;P.stars=P.arrest=0;visit.serviceRounds=visit.serviceReserve=guns.pistol.size;visit.trunkStock=48;setUniform();issueCar();receiveCall(armedCall);
}
function stopDuty(){
  if(visit.incident)finishIncident('escape');
  const receipts=visit.receipts,amount=receipts.reduce((sum,r)=>sum+r.pay,0);
  if(payDeskReturn())completeJob(amount);
  visit.lastShift=receipts;visit.role='civilian';visit.receipts=[];visit.incident=null;clearCaseActor();
  visit.siren=false;account.bank+=amount;account.earned+=amount;
  setUniform();if(patrolCar){cars.splice(cars.indexOf(patrolCar),1);scene.remove(patrolCar.model.mesh);patrolCar=null;}
  recordVisit();hud.showReceipt('警局 · 下班结薪',amount,receipts.map(r=>'#'+r.serial+' '+r.label+' $'+r.pay).join('　')||'本班未结案件');
}
function finishIncident(result){
  const c=visit.incident;if(!c)return;
  const seized=result==='seize',value=seized?c.cash+c.items.reduce((n,p)=>n+appraisal(p).price,0):0;
  const pay=seized?Math.round(value*.20)+(c.warned?75:0):result==='bribe'?c.bribe:0;
  const room=caseRoom(c);
  if(room.witnessTime){
    room.witnessTime=0;room.reported=false;
    for(const resident of room.residents)changeResident(resident,'return');
  }
  const bonus=seized&&c.phase?responseBonus:0;
  account.bank+=bonus;account.earned+=bonus;visit.radioWait=12+Math.floor(dispatchRoll()*11);
  const label=seized?'查扣':result==='bribe'?'受贿':'逃脱';
  visit.receipts.push({serial:c.serial,label,pay,bonus,room:caseRoom(c).name,cash:c.cash,items:c.items,owner:seized?'evidence':'suspect',value});
  visit.incident=null;clearCaseActor(seized&&c.ride?.pressure>=pullOverSeconds);visit.siren=false;recordVisit();audio.cue('dispatch');
  const evidence=c.items.map(p=>goodsCatalog.get(p.item)?.name).filter(Boolean).join('、');
  if(bonus)hud.showReceipt(caseRoom(c).name+' · 出警奖励到账',bonus,(evidence?'已追回'+evidence:'已及时制止盗窃')+' · 下班另领 $'+pay);
  hud.toast('案件 #'+c.serial+' · '+label+(seized?' · '+(evidence||'现场已控制'):'')+' · 本案待领 $'+pay);
}
function warnSuspect(){
  const c=visit.incident;
  visit.siren=!visit.siren;
  if(!c||!suspect||dist(P,suspect)>19||!clearLine(P,suspect)){audio.cue('whistle');return;}
  if(c.state==='reported'&&c.ride&&c.items.length){c.warned=true;startEscape(c,caseRoom(c));}
  else if(c.state==='flee'&&c.phase&&dist(P,suspect)<=7){c.state='hands';c.warned=true;recordVisit();}
  else if(c.state==='reported'){c.warned=true;c.nextFire=c.age+1.15;c.state=c.behavior==='armed'?'fight':c.behavior==='run'?'flee':c.behavior==='offer'?'offer':'hands';recordVisit();}
  audio.cue('whistle');
}
function caseTick(dt){
  const c=visit.incident;if(!onDuty()||!c||!suspect)return;
  c.age+=dt;
  const room=caseRoom(c),stock=caseStock(c);
  if(room.witnessTime&&dist(suspect,room.entry)<20){
    room.lastThreat=time;room.witnessPoint.x=suspect.x;room.witnessPoint.z=suspect.z;
  }
  if(c.phase==='taking'&&c.state==='reported'&&c.age>=2.2&&stock){
    if(stock.remaining()>0){
      stock.stock(stock.remaining()-1);stock.resetAt=time+62;
      c.items.push({item:stock.item,grade:c.serial%3});
      suspect.model.equip(false,70,'');
    }
    c.phase=c.ride?'concealing':'leaving';recordVisit();
  }
  if(c.state==='reported'&&dist(P,suspect)<12&&c.age>4&&c.behavior==='run'&&clearLine(P,suspect))c.state='flee';
  if(visit.lesson!=='duty'&&c.phase&&c.age>40+c.serial%16&&c.state==='reported'){
    if(c.ride)startEscape(c,room);else c.state='flee';
  }
  if(escapeTick(c,room,dt))return;
  let speed=0;
  if(c.phase==='leaving'&&c.state==='reported'){
    speed=roomWalk(suspect,room,room.entry,1.15,dt);
    if(dist(suspect,room.entry)<.65)c.phase='lookout';
  }
  if(c.phase==='lookout'&&c.state==='reported'){
    speed=roomWalk(suspect,room,room.porch,.85,dt);
    if(speed<.05)suspect.yaw=room.entranceYaw+.68*Math.sin(c.age*.65);
  }
  if(c.state==='flee'){
    // Finish crossing the doorway before switching to the coarser street graph.
    const stage=c.escapeStage||0;
    const waypoint=stage===0?room.porch:stage===1?streetProjection(room.porch):border;
    speed=stage===0?roomWalk(suspect,room,waypoint,3.55,dt):steerWalker(suspect,waypoint,3.55,dt)/dt;
    if(stage<2&&dist(suspect,waypoint)<.42)c.escapeStage=stage+1;
    const lost=c.phase&&stage>0&&dist(suspect,room.porch)>24&&(dist(P,suspect)>28||!clearLine(P,suspect));
    c.lostTime=lost?(c.lostTime||0)+dt:0;
    if(dist(suspect,border)<3||c.lostTime>9){finishIncident('escape');return;}
  }
  if(c.state==='reported'&&dist(P,room.entry)<28&&!room.witnessTime){beginWitnessEvent(room);room.reported=true;room.witnessPoint={x:suspect.x,z:suspect.z};}
  const fired=suspectCombat(c);
  place(suspect);suspect.model.pose(time,Math.min(1,speed/3.5),speed>2,fired?1:0,c.state==='hands'||c.state==='offer'?{type:'surrender',phase:1,weight:1}:c.phase==='taking'&&c.state==='reported'?{type:'browsing',phase:(c.age%1.2)/1.2,weight:1}:null);
  suspectPin.visible=dist(P,suspect)>1.6;
  suspectPin.position.set(suspect.x,3.1,suspect.z);
  if(chaseStage(c))observeEscape(c,dt);
}
function attendingOfficer(){return nearest(officers,P,o=>o.active&&clearLine(P,o));}
function clearVisit(){
  visit.role='civilian';visit.sites=[];visit.streak=0;visit.passage=false;visit.denied=false;
  P.masked=P.faceMasked=false;P.stars=P.arrest=0;P.removing=false;P.unmask=0;unseenClock=0;
  if(collectorJob.mode==='cash')closeCollectorJob();endStoreJob();standDown();clearActionPose();
}
function surrenderBag(){
  visit.lastStop={result:'surrender',cash:P.cash,items:cargo.map(p=>({...p})),fee:0};
  cargo.length=0;P.cash=0;cashRolls=0;if(!visit.washing)visit.tillTaken=false;weighBag();clearVisit();
  P.x=station.x;P.z=station.z;snapCamera=true;recordVisit();audio.cue('dispatch');
  hud.toast('已投降 · 背包全部查扣，穿戴装备保留');
}
function offerBribe(o){
  if(visit.denied){hud.toast('本次交涉已拒绝出价');return;}
  if(account.bank<250){hud.toast('出价需要账户余额 $250');return;}
  // Each officer has a stable disposition. A refused offer costs nothing.
  if(officers.indexOf(o)%2===0){visit.denied=true;recordVisit();hud.toast('警员拒绝 $250 · 可按 Y 投降，或离开');return;}
  visit.lastStop={result:'bribe',fee:250,officer:officers.indexOf(o)};
  account.bank-=250;visit.passage=true;P.stars=P.arrest=0;standDown();recordVisit();
  hud.toast('警员接受 $250 · 保留背包，本趟可直接出城');
}
function takeCounter(who){
  const amount=who==='player'?Math.min(visit.counter,Math.max(0,lootCap()-P.loot)):visit.counter;
  if(!amount){hud.toast('背包已满，柜台余款仍待领取');return;}
  visit.counter-=amount;
  if(who==='player')P.cash+=amount;
  visit.lastCounter={who,amount};recordVisit();city.marketDealer.counter.money(visit.counter);
  if(!visit.counter){visit.claimant=null;if(collector){parkActor(collector);collector=null;}}
  syncEquipment();audio.cue('cash');
  hud.toast((who==='player'?'收起柜台现钞':who==='police'?'警员查扣柜台现钞':'另一名买家取走柜台现钞')+' $'+amount);
}
function counterTick(dt){
  if(!visit.counter)return;
  visit.counterWait-=dt;if(visit.counterWait>0)return;
  const desk=city.marketDealer;
  if(!collector){
    const law=P.stars>0||visit.claimant==='police';visit.claimant=law?'police':'rival';
    collector=caseWalker(law?'police':'civilian',desk.entry.x,desk.entry.z,desk.yaw,0x4d657c);collector.model.equip(false,0,law?'pistol':'');
  }
  const room=city.roomAt(desk.x,desk.z);
  const speed=roomWalk(collector,room,desk,1.38,dt);place(collector);
  collector.model.pose(time,Math.min(1,speed/2),false,0);
  if(dist(collector,desk)<.78)takeCounter(visit.claimant);
}
function visitTick(dt){
  if(onDuty()&&!visit.incident&&!payDeskReturn()){
    visit.radioWait=(visit.radioWait??5)-dt;if(visit.radioWait<=0)receiveCall();
  }
  caseTick(dt);counterTick(dt);
  if(visit.washing){visit.washLeft-=dt;if(visit.washLeft<=0){
    const amount=visit.washing;visit.washing=0;account.bank+=amount;account.earned+=amount;const kind=visit.lesson;
    if(kind==='atm'||kind==='store'&&visit.tillTaken){
      completeJob(amount);hud.showReceipt(kind==='store'?'便利店现钞 · 已到账':'第一笔存款 · 已到账',amount,'现钞已存入永久账户');
    }recordVisit();hud.toast('现钞处理完毕 · 入账 $'+amount);audio.cue('cash');
  }}
  if(time>=checkpointAt){checkpointAt=time+4;recordVisit();}
}
function visitKey(code){
  if(code==='KeyP'){guidePins=!guidePins;updateHUD();return true;}
  if(P.transfer)return false;
  if(onDuty()){
    const c=visit.incident;
    if(code==='KeyE'&&besideDutyTrunk()){drawDutyAmmo();return true;}
    if(code==='KeyQ'){warnSuspect();return true;}
    if(code==='KeyB'||code==='KeyF'){hud.toast('值勤中 · 个人物资封存');return true;}
    if(code==='KeyN'&&!c){if(payDeskReturn())visit.lesson='free';receiveCall();return true;}
    if(code==='KeyE'&&!P.vehicle&&dist(P,station)<3){stopDuty();return true;}
    if(c&&suspect&&!P.vehicle&&dist(P,suspect)<3&&clearLine(P,suspect)){
      if(code==='KeyY'&&c.state==='offer'){finishIncident('bribe');return true;}
      if(code==='KeyE'&&['hands','down','offer','flee'].includes(c.state)){finishIncident('seize');return true;}
    }
    return code==='KeyE'||code==='KeyR';
  }
  if(code==='KeyV'&&!P.vehicle&&dist(P,station)<3&&visit.lastShift?.length){
    const rows=visit.lastShift;hud.showReceipt('上一班 · 工资明细',rows.reduce((n,r)=>n+r.pay,0),rows.map(r=>'#'+r.serial+' '+r.label+' $'+r.pay).join('　'));return true;
  }
  if(['KeyE','KeyF'].includes(code)&&!P.vehicle&&dist(P,station)<3&&visit.role==='civilian'){startDuty(code==='KeyF');return true;}
  if(code==='KeyE'&&!P.vehicle&&!P.masked&&dist(P,bankLobby)<3){
    visit.opened=true;recordVisit();hud.toast('太平洋银行账户已开通 · 可在安全屋处理现钞');return true;
  }
  if(code==='KeyE'&&dist(P,border)<5&&P.masked){
    clearVisit();recordVisit();audio.cue('cash');hud.toast('已越过郡界 · 保留现钞及货物，下次进城可重新选身份');return true;
  }
  if(code==='KeyL'&&!P.vehicle&&inExtractionZone(nearest(city.homes,P,h=>owns(city.homes.indexOf(h))))){
    if(P.masked||!visit.opened||visit.washing||!P.cash){hud.toast(P.masked?'先从南部郡界出城':!visit.opened?'先以平民身份到银行门口开户':visit.washing?'上一笔现钞正在处理中':'身上没有现钞');return true;}
    visit.washing=P.cash;visit.washLeft=12;P.cash=0;cashRolls=0;weighBag();syncEquipment();recordVisit();hud.toast('现钞已放入处理台 · 12 秒后入账');return true;
  }
  if(code==='KeyE'&&closeToDealer()&&visit.counter){takeCounter('player');return true;}
  if(P.masked&&P.stars&&!P.vehicle&&(code==='KeyY'||code==='KeyJ')){
    const o=attendingOfficer();if(o.d<=9){if(code==='KeyY')surrenderBag();else offerBribe(o.a);return true;}
  }
  return false;
}
function visitHud(data){
  const goal=(p,label)=>Object.assign(data,{goalX:p.x,goalZ:p.z,distance:dist(P,p),objective:label,stockPinned:true});
  const hint=(key,prompt)=>Object.assign(data,{key,prompt,progress:0});
  data.duty=onDuty();data.station=station;data.border=border;
  if(onDuty()){
    data.gearLabel='制式手枪';const c=visit.incident;data.contract=null;data.shift=null;
    if(chaseStage(c)){
      escapeHud(c,data,goal,hint);
    }else if(c){
      const room=caseRoom(c),near=dist(P,suspect)<18&&clearLine(P,suspect),enRoute=!near&&dist(P,room.entry)>12&&c.state!=='flee';
      const site=room.name,stock=caseStock(c);
      const instruction=enRoute?'沿雷达路线前往店门':P.vehicle?'停稳按 G 下车':({
        reported:'找到标记目标，按 Q 喊话',flee:'追近后按 Q 喊停',hands:'靠近按 E 拘捕',offer:'按 E 查扣或 Y 接受出价',down:'靠近按 E 查扣',fight:'现场有持械嫌疑人'
      }[c.state]);
      goal(enRoute?room.porch:suspect,site+' · '+(stock?stock.name+'失窃':'收银台报警'));
      data.radioTitle='警务调度  /  #'+c.serial;data.radioDetail=instruction+(enRoute&&c.phase?' · 出警奖 $'+responseBonus:'');
      if(enRoute)data.radioRoute=[streetProjection(P),...cruiserRoute(P,room.porch),room.porch];
      hint('',instruction);
      if(P.vehicle&&near)hint('G',c.ride&&c.state==='hands'?'停车下车，靠近嫌疑人拘捕':'停稳下车，控制现场');
      if(!P.vehicle&&near&&['reported','flee'].includes(c.state))hint('Q',c.state==='flee'?'追近嫌疑人，喊停':'要求嫌疑人停下');
      if(dist(P,patrolCar)<4&&!P.vehicle&&!near)hint('G','驾驶配发巡逻车前往现场');
      if(c.state==='fight'&&!P.vehicle)hint('左键','射击 · 右键瞄准');
      if(!P.vehicle&&dist(P,suspect)<3&&clearLine(P,suspect)&&!['reported','fight'].includes(c.state))hint('E',c.state==='offer'?'拒绝并查扣 · Y 接受 $320':'拘捕并收缴证物');
    }else{
      goal(station,'巡逻待命 · 待领工资 $'+visit.receipts.reduce((n,r)=>n+r.pay,0));
      data.radioTitle='警务调度';data.radioDetail='下一起警情将自动派发，也可返回警局结薪';
      hint('N','立即接听下一案');
    }
    if(!P.vehicle&&dist(P,station)<3){
      if(c)hint('','去门外按 G 上警车 · 此处按 E 提前下班');
      else hint('E','结束本班并领取工资');
    }
    if(besideDutyTrunk()){
      const n=trunkTransfer();
      hint(n?'E':'',n?'领取 '+n+' 发 · 后备箱剩 '+visit.trunkStock+' 发':visit.trunkStock?'随身备弹已满':'后备箱已空');
    }else if(!c&&armed()&&!rounds()&&!spareRounds()&&visit.trunkStock)goal(patrolCar,'弹药耗尽 · 到配发巡逻车车尾补给');
  }else{
    if(P.masked){
      if(!data.shift&&!data.contract&&P.cash)goal(border,'南部郡界 · E 携款出城');
      if(!data.shift&&!data.contract&&!data.reserveOffer&&P.loot&&data.key==='')hint('','可出城保留背包，或将实物带到黑市');
      if(data.key==='Q')hint('','劫匪身份持续至南部郡界');
      if(!data.contract&&!data.shift&&!account.stockRoute&&(P.cash||P.stars))goal(border,'南部郡界 · E 出城保留背包');
      if(dist(P,border)<5)hint('E','越过郡界 · 保留背包并重选身份');
      if(P.stars&&!P.vehicle&&attendingOfficer().d<=9)hint('Y','投降保穿戴 · J 从账户出价 $250');
    }else if(guidePins){goal(station,'警局 · 前往值勤登记');}
    if(!P.masked&&!P.vehicle&&dist(P,station)<3)hint('E',visit.lastShift?.length?'登记执勤 · F 持械警情 / V 工资明细':'登记执勤 · F 接持械警情');
    if(!P.masked&&!P.vehicle&&dist(P,bankLobby)<3&&!visit.opened)hint('E','以平民身份开立银行账户');
    if(P.cash&&inExtractionZone(nearest(city.homes,P,h=>owns(city.homes.indexOf(h)))))hint('L',P.masked?'先从郡界出城，再处理现钞':visit.opened?'处理随身现钞 · 12 秒后入账':'先到太平洋银行开户');
    if(visit.counter&&closeToDealer())hint('E','拿走柜台上的 $'+visit.counter+' 现钞');
  }
  if(!P.masked&&!onDuty()&&!guidePins&&P.cash&&!account.stockRoute){
    const dest=visit.opened?nearest(city.homes,P,h=>owns(city.homes.indexOf(h))).a:bankLobby;
    goal(dest,visit.opened?'带现钞回安全屋 · L 处理':'前往太平洋银行 · E 开户');
  }
  if(P.masked&&armed()&&!rounds()&&!spareRounds()&&!account.stockRoute){
    goal(city.marketDealer.entry,'弹药耗尽 · 前往后巷黑市柜台');
    if(closeToDealer())hint('B','购买备用弹药');
  }
  if(visit.washing&&!onDuty()&&!P.masked)data.objective='现钞处理中 · $'+visit.washing+' · '+Math.ceil(Math.max(0,visit.washLeft))+' 秒';
  data.mult=1+.04*Math.min(5,visit.streak);
  return data;
}

// The case owns the route, evidence and last observation. The sedan is only its scene representation.
let getawayCar=null, idleGetaway=null;
const pullOverSeconds=3.2;
function planEscape(room){
  const p=room.porch;
  let best=null,cost=Infinity;
  for(let i=0;i<city.streets.length-1;i++)for(let j=0;j<city.streets.length-1;j++){
    for(const direction of [true,false]){
      const route=trafficLoop(city.streets[i],city.streets[j],city.streets[i+1],city.streets[j+1],direction);
      for(let point=0;point<4;point++){
        const a=route[(point+3)%4],b=route[point],len=dist(a,b);
        const dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
        for(const offset of [0,6,-6]){
          const t=clamp((p.x-a.x)*dx+(p.z-a.z)*dz+offset,6,len-7);
          // Park on the shop side of the lane, clear of moving traffic.
          const curb=Math.sign((p.x-a.x)*dz-(p.z-a.z)*dx)*2.65;
          const x=a.x+t*dx+dz*curb,z=a.z+t*dz-dx*curb,score=Math.hypot(x-p.x,z-p.z);
          if(score>24||score>=cost||Math.abs(curb)<1)continue;
          const yaw=Math.atan2(dx,dz);
          if(!carFits(x,z,yaw)||cars.some(o=>dist(o,{x,z})<4.8))continue;
          cost=score;best={x,z,yaw,route,point,speed:0,pressure:0,unseen:0,elapsed:0,
            fix:{x:room.entry.x,z:room.entry.z},visible:false};
        }
      }
    }
  }
  return best;
}
function loadEscapeCar(c){
  const g=c.ride;if(!g)return;
  if(idleGetaway){
    getawayCar=idleGetaway;idleGetaway=null;
    if(!cars.includes(getawayCar)){cars.push(getawayCar);scene.add(getawayCar.model.mesh);}
  }
  else getawayCar=newCar('sedan',0xbe653e,g.x,g.z,g.yaw,null,'caseCar');
  Object.assign(getawayCar,{x:g.x,z:g.z,yaw:g.yaw,speed:g.speed,vx:0,vz:0,steer:0,door:0,doorSide:-1,
    disabled:0,impact:0,roll:0,bodyPitch:0,bodyRoll:0,lift:0,point:g.point,cruise:10.5,route:c.state==='pursuit'?g.route:null});
  place(getawayCar);
}
function releaseEscapeCar(impounded){
  if(!getawayCar)return;
  if(impounded){getawayCar.speed=0;getawayCar.door=0;getawayCar.route=null;}
  else{cars.splice(cars.indexOf(getawayCar),1);scene.remove(getawayCar.model.mesh);}
  idleGetaway=getawayCar;getawayCar=null;
}
function startEscape(c,room){
  c.state='toCar';c.escapeStage=0;
  if(dist(P,suspect)<46&&segmentHit(P,suspect,.02,1.25)>.998){c.ride.visible=true;c.ride.fix={x:suspect.x,z:suspect.z};}
  visit.siren=false;suspect.localRoute=null;suspect.path=null;
  hud.toast(c.ride.visible?'嫌疑人正跑向路边的铜色轿车':'店员来电 · 嫌疑人正往店外跑');recordVisit();
}
function brakeEscapeCar(car,dt){
  car.speed=Math.max(0,car.speed-6.5*dt);
  car.vx=Math.sin(car.yaw)*car.speed;car.vz=Math.cos(car.yaw)*car.speed;
  displaceCar(car,car.vx*dt,car.vz*dt,dt);
}
function observeEscape(c,dt){
  const g=c.ride,was=g.visible;
  g.visible=dist(P,suspect)<46&&segmentHit(P,suspect,.02,1.25)>.998;
  if(g.visible){g.fix.x=suspect.x;g.fix.z=suspect.z;g.unseen=0;}
  else g.unseen+=dt;
  suspectPin.visible=g.visible&&dist(P,suspect)>1.6;
  suspectPin.position.set(suspect.x,3.05,suspect.z);
  if(was&&!g.visible)hud.toast('失去目视 · 雷达已锁定最后目击点');
  else if(!was&&g.visible&&g.elapsed>2)hud.toast('重新发现嫌疑人');
}
function seatCaseDriver(car,t,exiting){
  const a=car.model.anchors(car.doorSide),stand=carWorld(car,a.stand),seat=carWorld(car,a.seat);
  const k=ease(.13,.84,t),p=blendPoint(stand,seat,k);
  suspect.x=p.x;suspect.z=p.z;suspect.yaw=car.yaw;place(suspect);suspect.model.mesh.position.y=p.y;
  suspect.model.pose(time,0,false,0,{type:t>=1?'seated':exiting?'exit':'enter',
    phase:exiting?1-t:t,weight:1,side:car.doorSide,seatHeight:a.seat.y,rootHeight:p.y-groundLevel(car.x,car.z)});
  car.door=ease(.04,.32,t)*(1-ease(.72,1,t));
}
function escapeTick(c,room,dt){
  const g=c.ride,car=getawayCar;
  if(!g||!car||!['toCar','boarding','pursuit','braking','alighting'].includes(c.state))return false;
  g.elapsed+=dt;
  if(c.state==='toCar'){
    const door=carWorld(car,car.model.anchors(-1).stand),goal=c.escapeStage?door:room.porch;
    const speed=c.escapeStage?steerWalker(suspect,goal,4.1,dt)/dt:roomWalk(suspect,room,goal,3.6,dt);
    place(suspect);suspect.model.pose(time,Math.min(1,speed/3.6),true,0);
    if(dist(suspect,goal)<.45){
      if(!c.escapeStage)c.escapeStage=1;
      else{c.state='boarding';g.clip=0;audio.cue('latch');}
    }
  }else if(c.state==='boarding'||c.state==='alighting'){
    const exit=c.state==='alighting';
    g.clip=Math.min(1,g.clip+dt/1.12);seatCaseDriver(car,exit?1-g.clip:g.clip,exit);
    if(g.clip===1){
      if(exit){c.state='hands';car.door=0;hud.toast('嫌疑人已下车举手 · 下警车靠近按 E 拘捕');}
      else{c.state='pursuit';car.route=g.route;audio.cue('latch');if(g.visible)hud.toast('嫌疑车驶离 · 驾驶配发警车，按 Q 鸣笛追停');}
      recordVisit();
    }
  }else{
    seatCaseDriver(car,1,false);
    if(c.state==='braking'&&Math.abs(car.speed)<.28){
      car.speed=0;c.state='alighting';g.clip=0;audio.cue('latch');
    }
  }
  observeEscape(c,dt);
  if(c.state==='pursuit'){
    const gap=dist(patrolCar,car),following=patrolCar.speed>3&&Math.abs(angle(patrolCar.yaw-car.yaw))<1.28;
    const stopped=car.speed<1&&gap<8&&Math.abs(patrolCar.speed)<4;
    const pressing=P.vehicle===patrolCar&&!P.transfer&&visit.siren&&g.visible&&gap<17&&(following||stopped);
    g.pressure=clamp(g.pressure+dt*(pressing?1:-.7),0,pullOverSeconds);
    if(!g.departing&&g.elapsed>68){
      g.departing=true;g.route=[...cruiserRoute(car,border),{x:border.x,z:border.z+3}];
      car.route=g.route;car.point=0;
    }
    if(g.departing&&dist(car,border)<4){finishIncident('escape');return true;}
    if(g.pressure>=pullOverSeconds){
      c.state='braking';car.route=null;hud.toast('嫌疑人接受停车指令 · 停稳后下车拘捕');recordVisit();
    }
  }
  if(g.unseen>38){finishIncident('escape');return true;}
  return true;
}
function chaseStage(c){return c?.ride&&(['toCar','boarding','pursuit','braking','alighting'].includes(c.state)||c.state==='hands'&&c.ride.pressure>=pullOverSeconds);}
function escapeHud(c,data,goal,hint){
  const g=c.ride,driving=P.vehicle===patrolCar;
  const searching=!g.visible;
  const message=searching?'失去目视 · 搜索最后目击位置':({
    toCar:'嫌疑人跑向铜色轿车',boarding:'嫌疑人正在上车',
    pursuit:'追踪铜色轿车',braking:'嫌疑车减速停车',alighting:'嫌疑人正在下车',hands:'嫌疑车已停 · 下车拘捕'
  }[c.state]);
  goal(g.fix,message);data.radioTitle='警务追捕  /  #'+c.serial;
  data.caseMarker=searching?'最后目击':c.state==='pursuit'||c.state==='braking'?'嫌疑车':'嫌疑人';
  if(searching)data.contact=g.fix;
  if(searching||driving&&dist(P,g.fix)>20){data.radioRoute=[streetProjection(P),...cruiserRoute(P,g.fix),g.fix];}
  if(c.state==='hands'&&!searching){
    data.radioDetail='嫌疑人已举手 · 下车靠近按 E 拘捕并追回赃物';
    if(driving)hint('G','停稳警车，下车拘捕');
    else if(dist(P,suspect)<3&&clearLine(P,suspect))hint('E','拘捕并收缴证物');
    else hint('','靠近举手的嫌疑人');
  }else if(!driving){data.patrolPin=patrolCar;data.radioDetail='返回配发警车继续追踪';hint('G','靠近配发警车上车');}
  else if(searching){data.radioDetail='沿蓝线到最后目击点，重新寻找目标';hint('','观察路口的铜色轿车');}
  else if(c.state==='pursuit'){
    data.radioDetail='持续鸣笛并跟近目标 · 追停 '+Math.floor(g.pressure/pullOverSeconds*100)+'%';
    hint(visit.siren?'':'Q',visit.siren?'警笛已开启 · 同向跟车，保持在 17 米内':'开启警笛，跟近嫌疑车');
    data.progress=g.pressure/pullOverSeconds;
  }else{data.radioDetail=message;hint('',c.state==='braking'||c.state==='alighting'?'减速停车，准备下车':'准备追踪');}
}

// The guide reads the same inventory, interaction reach and receipts as free play.
const firstATM=city.targets.find(t=>t.type==='atm');
let chooseJob=false;
function canChooseJob(){
  return visit.role==='civilian'&&!P.loot&&!P.vehicle&&!visit.washing&&!account.stockRoute&&!bankPinned&&!guidePins&&!visit.counter&&!account.buyerOrders.length;
}
function firstJobMenu(){
  return (visit.lesson==='completed'&&visit.role==='civilian')||canChooseJob()&&(chooseJob||(!visit.lesson&&!visit.serial&&!visit.opened&&!account.earned));
}
function jobChoices(){
  if(visit.lesson!=='completed')return ['atm','duty','free'];
  return visit.lastJob?.kind==='duty'||visit.lastJob?.kind==='patrol'
    ? ['patrol','store','free'] : ['store','patrol','free'];
}
function guided(){return ['atm','store','duty','patrol'].includes(visit.lesson);}
function completeJob(amount){
  visit.lastJob={kind:visit.lesson,amount};
  visit.lesson='completed';chooseJob=false;releasePointer();
}
function payDeskReturn(){
  return ['duty','patrol'].includes(visit.lesson)&&visit.receipts.some(r=>r.owner==='evidence');
}
function selectJob(kind){
  if(kind!=='free'&&(!firstJobMenu()||!jobChoices().includes(kind)))return;
  visit.lesson=kind;chooseJob=false;
  if(kind==='store')visit.tillTaken=false;
  if(kind==='patrol'&&!P.vehicle&&dist(P,station)<3)startDuty();
  recordVisit();updateHUD();
}
function setDestination(d,p,label){
  d.goalX=p.x;d.goalZ=p.z;d.distance=dist(P,p);d.stockPinned=true;d.markerName=label;
  d.radioRoute=d.distance>14?[streetProjection(P),...cruiserRoute(P,p),p]:null;
}
function guidedStep(d,num,title,p,label,instruction,key='',action=''){
  d.radioTitle=({duty:'首次执勤',patrol:'街区巡逻',store:'便利店交班',atm:'第一笔存款'}[visit.lesson])+'  ·  '+num+'/4';
  d.objective=title;d.radioDetail=instruction;d.key=key;d.prompt=action;
  if(!P.lock)d.progress=0;
  if(p)setDestination(d,p,label);
  else {d.markerName='';d.distance=null;d.goalX=d.goalZ=undefined;d.radioRoute=null;}
}
function guideFirstJob(d){
  d.canPick=canChooseJob();d.guided=guided();d.jobMenu=firstJobMenu();
  if(d.jobMenu){
    const complete=visit.lesson==='completed';d.jobOptions=jobChoices();
    d.radioTitle=complete?'任务完成':'初到棕榈街区';d.objective=complete?'报酬已到账，接下来做什么？':'选一份差事，赚到第一笔钱';
    d.radioDetail=complete?(visit.lastJob?'本次到账 $'+visit.lastJob.amount.toLocaleString()+' · ':'')+'账户余额 $'+account.bank.toLocaleString():'WASD 移动 · 点击街景后移动鼠标环顾';
    d.key='';d.prompt='';d.goalX=d.goalZ=undefined;d.distance=null;
    return;
  }
  const shop=visit.lesson==='store';
  if((visit.lesson==='atm'||shop)&&!onDuty()){
    if(visit.washing){
      guidedStep(d,4,'等待存款入账',null,'','正在处理 $'+visit.washing+' · 还需 '+Math.ceil(visit.washLeft)+' 秒');
    }else if(shop&&(!visit.tillTaken||!P.cash)){
      guideStoreTill(d);
    }else if(P.cash&&P.masked){
      if(!d.shift){
        const near=dist(P,border)<5;
        guidedStep(d,2,'携款前往南部郡界',border,'郡界出口','沿雷达路线向南，抵达出口后确认出城。',near?'E':'',near?'携款出城':'');
      }
    }else if(P.cash&&!visit.opened){
      const near=dist(P,bankLobby)<3;
      guidedStep(d,3,'到太平洋银行开户',bankLobby,'银行入口','到银行正门办理开户手续。',near?(P.vehicle?'G':'E'):'',near?(P.vehicle?'下车办理开户':'开立账户'):'');
    }else if(P.cash){
      const h=nearest(city.homes,P,v=>owns(city.homes.indexOf(v))),near=inExtractionZone(h);
      guidedStep(d,shop?3:4,'把现钞存入安全屋',h.a,h.a.name,'到绿色车库门前下车，将现钞放上处理台。',near?(P.vehicle?'G':'L'):'',near?(P.vehicle?'下车存钱':'存入 $'+P.cash):'');
    }else{
      const near=nearTarget(firstATM,dist(P,firstATM)),ready=availableTarget(firstATM);
      guidedStep(d,1,'从街头 ATM 取得现钞',firstATM,'街头 ATM',ready?'走到机器正面，戴上面具后按住 E 取款。':'等待 ATM 补钞，随后可再次取款。',near&&ready?(P.vehicle?'G':P.masked?'E':'Q'):'',near&&ready?(P.vehicle?'下车接近 ATM':P.masked?'按住取款':'戴上面具'):'');
    }
  }
  if(['duty','patrol'].includes(visit.lesson)){
    if(!onDuty()){
      const near=dist(P,station)<3;
      guidedStep(d,1,'前往警局报到',station,'值勤登记处','沿蓝线去警局，在门口登记。',near?(P.vehicle?'G':'E'):'',near?(P.vehicle?'停车下车':'登记执勤'):'');
    }else if(!visit.incident&&visit.receipts.some(r=>r.owner==='evidence')){
      const near=dist(P,station)<3;
      guidedStep(d,4,'返回警局领取工资',station,'交班处','出警奖金已到账。本班另有 $'+visit.receipts.reduce((n,r)=>n+r.pay,0)+' 待领。',near?(P.vehicle?'G':'E'):'',near?(P.vehicle?'停车下车':'交班领薪'):'');
    }else if(visit.incident&&visit.lesson==='patrol'){
      // The dispatcher already handles live sightings, flight, and the last known position.
      if(!chaseStage(visit.incident)){
        const room=caseRoom(visit.incident);
        d.markerName=dist(P,room.porch)>18?room.name+'店门':'嫌疑人';
        if(dist(P,station)<3&&!P.vehicle)d.radioDetail='先到警局门外，按 G 上巡逻车，沿蓝线赶赴现场。';
      }
    }else if(visit.incident){
      const c=visit.incident,room=caseRoom(c),close=dist(P,suspect)<18&&clearLine(P,suspect);
      if(!close&&dist(P,room.porch)>8){
        const atCar=!P.vehicle&&dist(P,patrolCar)<3.35;
        guidedStep(d,2,'赶往'+room.name,room.porch,'报案店门','沿蓝线到店门口。可以步行，也可以开配发的警车。',atCar?'G':'',atCar?'驾驶巡逻车':'');
      }else{
        const hands=['hands','down','offer'].includes(c.state),canArrest=dist(P,suspect)<3&&clearLine(P,suspect);
        guidedStep(d,3,hands?'拘捕嫌疑人并追回赃物':'找到嫌疑人并喊停',suspect,'嫌疑人',P.vehicle?'停车下车，再接近标记的人。':hands?'走到举手的嫌疑人身边查扣证物。':'接近店门，朝标记的嫌疑人喊话。',P.vehicle?'G':hands?(canArrest?'E':''):close?'Q':'',P.vehicle?'下车':hands?(canArrest?'拘捕并查扣':''):close?'要求停下':'');
      }
    }
  }
  if(P.transfer){d.key='';d.prompt=P.transfer.exiting?'正在下车':'正在上车';d.progress=P.transfer.elapsed/P.transfer.duration;}
  if(P.arrest>.25){d.key='!';d.prompt='即将被捕 · 拉开距离';d.progress=P.arrest/2.8;}
}
function guideStoreTill(d){
  const inside=city.roomAt(P.x,P.z)===marketRoom;
  const near=inside&&nearTarget(marketTill,dist(P,marketTill));
  const ready=availableTarget(marketTill);
  const location=inside?marketTill:marketRoom.porch;
  const key=near&&ready?(P.masked?'E':'Q'):P.vehicle&&dist(P,location)<8?'G':'';
  const tip=!ready?'本班收银台已清空，在店外等下一班补款。':inside?'走到收银台前，戴面具后按住 E 收取现钞。':'沿路线去 24/7 便利店，从临街店门进入卖场。';
  guidedStep(d,1,inside?'收取便利店的收银台现钞':'前往 24/7 便利店',location,inside?'收银台':'便利店入口',tip,key,
    ({G:'停车下车',Q:'戴上面具',E:'按住收取 $'+marketTill.cash})[key]||'');
}
// Project only the position that the current objective is allowed to reveal.
const guidePoint=new THREE.Vector3();
function projectDestination(d){
  if(!Number.isFinite(d.goalX)||d.distance<2||mode!=='play'||!(d.markerName||d.radioTitle||d.bankPinned||d.stockPinned))return;
  guidePoint.set(d.goalX,2.7,d.goalZ).applyMatrix4(camera.matrixWorldInverse);
  const behind=guidePoint.z>=0,right=guidePoint.x>=0;
  guidePoint.applyMatrix4(camera.projectionMatrix);
  const x=(1+guidePoint.x)/2,y=(1-guidePoint.y)/2;
  const off=behind||x<.12||x>.88;
  d.marker={x:off?(right ? .84 : .16):clamp(x,.16,.84),y:off ? .48 : clamp(y,.33,.65),
    arrow:off?(right?'→':'←'):'▼',label:d.markerName||d.caseMarker||(d.radioTitle?'警务目标':'目的地')};
}

function currentDistrict(){
  const inside=city.roomAt(P.x,P.z);if(inside)return inside.name;
  if(P.z<-46)return P.x<-3?'Vista Arcade':'Downtown Vista';
  if(P.x>43)return 'Marina Heights';
  if(P.x<-44)return P.z<8?'Sunset Row':'Sunset Hills';
  if(P.z<-9&&P.x>-4)return 'Civic Center';
  return 'Palm Vista';
}
let bankPinned=false;
function hudState(){
  const nearby=nearest(city.targets,P,a=>availableTarget(a)&&nearTarget(a,dist(P,a)));
  const t=nearby.a?nearby:nearest(city.targets,P,availableTarget),h=nearest(city.homes,P,a=>owns(city.homes.indexOf(a)));
  const c=nearest(cars,P,a=>(onDuty()?a===patrolCar:a.kind!=='police')&&!a.disabled&&clearLine(P,a));
  let key='Q',prompt=P.masked?'前往南部郡界':'戴上面具',progress=0;
  const pinTarget=bankPinned&&!P.loot&&city.targets.find(a=>a.type===(city.vaultDoor.unlocked?'cash':'vault'));
  let goal=P.loot?h:pinTarget?{a:pinTarget,d:dist(P,pinTarget)}:t;
  let objective=P.loot?'撤离至'+(h.a?.name||'安全屋'):t.a?'踩点 · '+t.a.name:'等待商户补货';
  if(cargo.length){
    if(!P.cash){const buyer=city.marketDealer.entry;goal={a:buyer,d:dist(P,buyer)};objective='携带 '+cargo.length+' 件实物 · 到后巷黑市估价';}
    else objective='郡界出城 · 后巷黑市卖实物';
  }
  if(account.buyerOrders.length&&!P.cash&&!pinTarget){
    const orderGoal=trackedGoal();if(orderGoal){goal={a:orderGoal.a,d:dist(P,orderGoal.a)};objective=orderGoal.label;}
  }
  if(pinTarget)objective=city.vaultDoor.unlocked?'银行 · 进入金库取现':'银行 · 前往太平洋银行金库';
  if(P.vehicle){key='G';prompt='下车 · W 加速 / S 刹车';}
  else if(c.d<3.35){key='G';prompt='驾驶'+(c.a.kind==='sport'?'跑车':'车辆');}
  if(!P.vehicle&&nearby.a){key=P.masked?'E':'Q';prompt=P.masked?(P.loot>=lootCap()?'背包已满，前往安全屋':(t.a.type==='vault'?'按住开启 · ':t.a.type==='cash'?'按住装袋 · ':'按住搜取 · ')+t.a.name):'戴上面具 · '+t.a.name;}
  if(!P.vehicle&&c.d<3.35&&isCollectorCar(c.a)&&collectorJob.mode==='cooldown'){key='';prompt='本车委托已结束';}
  if(!P.vehicle&&!P.loot&&inExtractionZone(h)){key='B';prompt='进入安全屋黑市';}
  if(closeToDealer()){key='E';prompt=cargo.length?(P.stars&&P.seen?'等追兵视线解除再交货':'把 '+cargo.length+' 件实物摆上柜台'):'查看买手订单与装备';}
  if(P.lock){key='E';progress=P.progress;prompt=(P.lock.type==='vault'?'开启中 · ':P.lock.type==='cash'?'装袋中 · ':'搜取中 · ')+P.lock.name;}
  const offer=besideReserve();
  if(offer){
    const room=lootCap()-P.loot>=reserve.cash;
    objective='现在出城 · 可保留 $'+Math.round(P.cash).toLocaleString();
    key=room?'R':'';prompt=room?'按住取封签箱 +$1,800 · 触发五星':'背包放不下封签箱 · 从侧门撤离';
    progress=P.lock===reserve?P.progress:0;
  }
  const shift=storeHud();
  if(shift){
    if(!shift.taken){
      objective=shift.back?'核对交班条 · 按住 V 查看':'带钱出门撤离，或去员工后仓';
      if(nearby.a?.type==='dropbox'){
        key=P.masked?'E':'Q';
        prompt=!P.masked?'戴面具后查看封袋':lootCap()-P.loot<depositValue?'背包放不下整袋营业款':(P.lock?'翻看中 · ':'按住查看 · ')+bagLetter(nearby.a.slot)+' 号封袋';
      }else if(!P.vehicle&&!P.lock&&!P.removing&&P.masked){
        key='V';prompt='查看交班条';
      }
    }
    if(shift.taken){
      key='';prompt=shift.back?'穿过员工门，返回卖场':'从临街店门撤离';
      if(!P.masked&&!shift.back){key='';prompt='带营业款前往郡界';}
    }
    if(shift.reported)objective=shift.taken?'巡逻车已接警 · 携款离店':'店员已报案 · 核对交班条';
  }
  if(!shift&&!P.vehicle&&marketRoom.inStockroom(P.x,P.z)&&marketTill.ready!==false){
    objective='去前台查看交班条';prompt='营业款袋号记在收银台的交班条上';key='';
  }
  if(!P.vehicle&&nearby.a===marketTill&&P.masked&&!P.lock&&P.loot<lootCap()){
    key='E';prompt='按住拿收银台现钞 · $1,450';
  }
  if(!P.vehicle&&nearby.a?.item&&(!offer||nearby.a.type!=='cash')){
    const a=nearby.a;
    key=P.masked?(fitsPiece(a)?'E':''):'Q';progress=P.lock===a?P.progress:0;
    prompt=P.masked?(fitsPiece(a)?(progress?'装袋中 · ':'按住拿取 · ')+a.name+'  $'+a.cash+' / 件 · 余 '+a.remaining()+' 件':'背包放不下整件'+a.name):'戴面具 · '+a.name;
  }
  const contract=collectorContext();
  if(contract?.offer&&!P.lock){
    key=P.masked?'E/G':'Q';prompt=P.masked?'按住 E 取车内现金 · G 接整车委托':'戴面具选择豪车委托';
    if(c.d>=3.1&&P.masked)prompt='靠近车门取现 · G 接整车委托';
  }
  if(contract&&!contract.offer){
    const dest=contract.destination;goal={a:dest,d:dist(P,dest)};
    objective=contract.toBay?'整车交付 · 海岸汽车交易所':'返回 73 号跑车';
    if(P.vehicle===collectorJob.car&&contract.parked){
      key='G';prompt=Math.abs(P.vehicle.speed)>.6?'在验车线内停稳':'下车交钥匙';
    }else if(contract.inspect){
      key='E';prompt=P.seen?'买手等待警方视线解除':'按住交钥匙 · 确认当前收购价';progress=collectorJob.inspect/1.5;
    }
  }
  const stockGoal=stockRouteGoal();
  if(stockGoal){goal={a:stockGoal.a,d:dist(P,stockGoal.a)};objective=stockGoal.label;}
  if(P.arrest>.25){
    if(offer)objective='警员已近身 · 拉开距离可中断逮捕';
    else {key='!';prompt='即将被捕 · 拉开距离';progress=P.arrest/2.8;}
  }
  const storage=nearbyStorage();
  if(storage&&!P.lock&&!P.removing&&P.arrest<=.25){key='E';prompt=P.seen&&P.stars?'等追兵视线解除再存取':'打开'+city.homes[storage.home].name+'储物 · '+storageLabel[storage.kind];progress=0;}
  if(P.transfer){key='';prompt=P.transfer.exiting?'正在下车':'正在上车';progress=P.transfer.elapsed/P.transfer.duration;}
  return visitHud({x:P.x,z:P.z,yaw:P.yaw,masked:P.masked,stars:P.stars,seen:P.seen,bank:account.bank,loot:P.loot,cash:P.cash,goods:cargo.length,haulKg,massLimit:massLimit(),hp:P.hp,stamina:P.stamina,
    clock:dateLabel(account.marketDay).split(' ')[0]+' · '+timePresets[day].clock,homeOwned:account.homes,prompt,progress,key,weapon:P.weapon,location:currentDistrict(),
    jointMode:joint.order?(joint.order.deployed!==null?'gate':joint.order.arrived!==null?'deploying':'incoming'):joint.searchFix?'search':'',airMode:air.mode,pursuit:dispatch.phase,contact:dispatch.phase==='search'?lastKnown:null,driving:!!P.vehicle,speed:P.vehicle?Math.abs(P.vehicle.speed)*3.6:0,mult:multiplier(),jam:Math.max(0,P.jamUntil-time),
    contract,shift,stockPinned:!!stockGoal,bankPinEnabled:bankPinned,bankPinned:!!pinTarget,reserveOffer:offer,objective,distance:goal.a?goal.d:null,muted:account.muted,heading:camYaw,goalX:goal.a?.x,goalZ:goal.a?.z});
}
function updateHUD(){
  const data=hudState();guideFirstJob(data);guideStoreExitOrBag(data);projectDestination(data);data.ammo=ammoDisplay();
  document.getElementById('aim').classList.toggle('hit',fight.hitUntil>time);
  hud.update(data);
  hud.drawMap(city,data,[...officers.filter(o=>o.active),...cars.filter(c=>c.kind==='police'&&!c.disabled&&!jammed(c))],barriers,air);
  for(const c of city.cameras)c.cone.visible=!jammed(c);
  document.getElementById('aim').hidden=!((onDuty()||P.masked)&&P.weapon!=='crowbar'&&!P.vehicle&&mode==='play');
}
window.gameAction=function(action){
  audio.unlock();
  if(mode==='storage'){
    if(action==='stash-exit')leaveStorage();
    if(action==='rest')restOvernight();
    if(action==='stash-rack')storageTab('rack');
    if(action==='stash-safe')storageTab('safe');
    return;
  }
  if(mode==='buyer'){
    if(action==='sell'||action==='keep')decideSale(action==='sell');
    if(action==='leave-counter')leaveCounter();
    return;
  }
  if(action==='mute'){account.muted=!account.muted;audio.mute(account.muted);save();updateHUD();return;}
  if(action==='resume'){resume();return;}
  if(mode==='shop'&&action==='shop'){resume();return;}
  if(mode==='pause'&&(action==='pause'||action==='help')){resume();return;}
  if(mode!=='play')return;
  if(action==='missions'){
    if(firstJobMenu()||guided())selectJob('free');
    else if(canChooseJob()){chooseJob=true;updateHUD();}return;
  }
  if(action.startsWith('lesson-')){selectJob(action.slice(7));return;}
  if(action==='store-exit'||action==='store-rear'){selectStorePlan(action==='store-rear'?'rear':'exit');return;}
  if(action==='station'){visitKey('KeyP');return;}
  if(action==='bank'){
    if(account.stockRoute){
      const before=account.stockRoute;account.stockRoute=null;
      if(!save()){account.stockRoute=before;return;}
    }
    bankPinned=!bankPinned;updateHUD();hud.toast(bankPinned?'雷达已标记太平洋银行':'已取消银行标记');}
  if(action==='shop')showShop();
  if(action==='time'){setTime((day+1)%timePresets.length);updateHUD();hud.toast(['黄金午后','晴朗正午','海岸日落','都市夜晚'][day]);}
  if(action==='help'||action==='pause')pause();
};
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','ShiftRight','KeyQ','KeyE','KeyR','KeyB','KeyG','KeyF','KeyT','Escape'].includes(e.code))e.preventDefault();
  if(e.repeat)return;audio.unlock();
  if(mode==='storage'){
    if(e.code==='Escape')leaveStorage();
    if(e.code==='Digit1')storageTab('rack');
    if(e.code==='Digit2')storageTab('safe');
    return;
  }
  if(mode==='buyer'){
    if(e.code==='Escape')leaveCounter();
    else if(e.code==='KeyS'||e.code==='KeyK'){e.preventDefault();decideSale(e.code==='KeyS');}
    return;
  }
  if(e.code==='Escape'){if(mode==='play')pause();else resume();return;}
  if(mode==='play'&&e.code==='KeyI'){window.gameAction('missions');return;}
  if(mode==='play'&&firstJobMenu()&&['Digit1','Digit2','Digit3'].includes(e.code)){selectJob(jobChoices()[Number(e.code.slice(-1))-1]);return;}
  if((e.code==='KeyZ'||e.code==='KeyC')&&canPlanStore()){
    selectStorePlan(e.code==='KeyC'?'rear':'exit');return;
  }
  if(mode==='play'&&combatInput(e.code)){updateHUD();return;}
  if(mode==='play'&&visitKey(e.code)){updateHUD();return;}
  if(e.code==='KeyB'){window.gameAction('shop');return;}
  if(mode!=='play')return;
  if(e.code==='KeyE'){const access=nearbyStorage();if(access){openStorage(access);return;}}
  if(e.code==='KeyE'&&closeToDealer()){openCounter();return;}
  keys.add(e.code);
  switch(e.code){case 'KeyM':window.gameAction('bank');break;case 'KeyQ':maskKey();break;case 'KeyG':toggleCar();break;case 'KeyF':jammer();break;case 'KeyT':window.gameAction('time');break;case 'KeyH':pause();break;}
});
window.addEventListener('keyup',e=>{
  keys.delete(e.code);
  if((e.code==='ShiftLeft'||e.code==='ShiftRight')&&!keys.has('ShiftLeft')&&!keys.has('ShiftRight'))P.needsSprintRelease=false;
});
function mouseLook(dx,dy){camYaw-=clamp(dx,-160,160)*.0032;camPitch=clamp(camPitch+dy*(fight.aim?.0015:.0022),armed()?-.52:-.13,.86);mouseSeenAt=time;}
canvas.addEventListener('mousedown',e=>{
  if(mode!=='play')return;audio.unlock();lastMouse={x:e.clientX,y:e.clientY};
  if(e.button===2&&armed())fight.aim=true;
  if(e.button===0){fireHeld=true;if(P.masked||onDuty())shoot();}
  if(!document.pointerLockElement&&canvas.requestPointerLock){
    try {const r=canvas.requestPointerLock();if(r?.catch)r.catch(()=>{});pointerWanted=true;}catch(_){}
  }
});
document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement){fight.aim=false;fireHeld=false;lastMouse=null;}});
window.addEventListener('mouseup',e=>{if(e.button===0)fireHeld=false;if(e.button===2)fight.aim=false;});
window.addEventListener('mousemove',e=>{
  if(mode!=='play')return;
  if(document.pointerLockElement===canvas)mouseLook(e.movementX,e.movementY);
  else if(lastMouse&&e.buttons){mouseLook(e.clientX-lastMouse.x,e.clientY-lastMouse.y);lastMouse={x:e.clientX,y:e.clientY};}
});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=clamp(zoom+Math.sign(e.deltaY)*.6,2.8,11)},{passive:false});
window.addEventListener('blur',()=>{clearHold();if(mode==='play')pause();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode==='play')pause()});
// Static fixture pools are baked into the floor. For moving actors use one
// equivalent ceiling source, blending adjacent fixtures along an aisle seam.
const roomLight=new THREE.PointLight(0xffe2b2,1,9.2,1.5);
roomLight.visible=false;scene.add(roomLight);
function lightInterior(room){
  roomLight.visible=!!room;
  if(!room)return;
  let first=null,second=null,d1=Infinity,d2=Infinity;
  for(const source of city.ceilingSources){
    if(Math.abs(source.x-room.x)>room.w*.5+.12||Math.abs(source.z-room.z)>room.d*.5+.12)continue;
    const d=(source.x-P.x)**2+(source.z-P.z)**2;
    if(d<d1){d2=d1;second=first;d1=d;first=source;}
    else if(d<d2){d2=d;second=source;}
  }
  if(!first){roomLight.visible=false;return;}
  const w1=1/(1+d1)**2,w2=second?1/(1+d2)**2:0,t=w2/(w1+w2);
  const other=second||first;
  roomLight.position.set(first.x+(other.x-first.x)*t,first.y+(other.y-first.y)*t-.10,first.z+(other.z-first.z)*t);
  roomLight.color.setHex(room===marketRoom?0xfff2d9:room===bankRoom?0xffdfa9:0xffe2b2);
  roomLight.intensity=(day===3?1.9:1.30)*clamp(1-d1/95,0,1);
}
const headlights=new THREE.SpotLight(0xffe9cd,2.65,31,.48,.73,1);
headlights.visible=false;scene.add(headlights,headlights.target);
function lightRoad(car){
  headlights.visible=!!car&&day===3;
  if(!headlights.visible)return;
  const fx=Math.sin(car.yaw),fz=Math.cos(car.yaw);
  const start={x:car.x+fx*2.15,z:car.z+fz*2.15};
  const end={x:start.x+fx*30,z:start.z+fz*30};
  headlights.distance=Math.max(1,30*segmentHit(start,end)+.6);
  const h=groundLevel(car.x,car.z);
  headlights.position.set(start.x,h+.71,start.z);
  headlights.target.position.set(start.x+fx*14,h-.46,start.z+fz*14);
}
let shadowSample=-1;
let snapCamera=true;const follow=vec(0,0,0),desiredCam=vec(0,0,0),look=vec(0,0,0);
function updateCamera(dt){
  const move=P.transfer,car=P.vehicle||move?.car;
  const wheelView=move?(move.exiting?1-ease(.05,.88,move.phase):ease(.32,.95,move.phase)):(car?1:0);
  if(car&&wheelView>0&&time-mouseSeenAt>1.2){
    if(move&&!move.exiting||!move&&Math.abs(car.speed)>2.5)camYaw=turn(camYaw,car.yaw,dt*(move?2.2:1.65)*wheelView);
  }
  const indoor=!car&&city.roomAt(P.x,P.z);
  const f={x:Math.sin(camYaw),z:Math.cos(camYaw)},side=(indoor?.13:.47)*(1-wheelView);
  lightInterior(indoor);lightRoad(car);
  const speed=car?Math.abs(car.speed):0;
  const d=fight.aim?(indoor?1.55:2.65):(indoor?Math.min(2.25,zoom):zoom)+wheelView*(2.8+speed*.060),height=1.35+.2*wheelView;
  const target={x:P.x-f.z*side,z:P.z+f.x*side};
  if(move){target.x+=(car.x-target.x)*wheelView;target.z+=(car.z-target.z)*wheelView;}
  const dest={x:target.x-f.x*d*Math.cos(camPitch),z:target.z-f.z*d*Math.cos(camPitch)};
  const ratio=Math.max(.035,segmentHit(target,dest,.21)-.025);
  desiredCam.set(target.x+(dest.x-target.x)*ratio,height+(fight.aim?.13:.72+Math.sin(camPitch)*d)*ratio,target.z+(dest.z-target.z)*ratio);
  if(indoor)desiredCam.y=Math.min(2.30,desiredCam.y);
  const lead=1.5+1.6*wheelView;
  look.set(target.x+f.x*lead,height+.32,target.z+f.z*lead);
  if(car){look.x+=car.vx*.075*wheelView;look.z+=car.vz*.075*wheelView;}
  const t=snapCamera?1:1-Math.exp(-(15-7*wheelView)*dt);follow.lerp(desiredCam,t);camera.position.copy(follow);
  if(indoor){
    camera.position.y=Math.min(2.34,camera.position.y);
    const clip=segmentHit(target,camera.position,.14);
    if(clip<1){camera.position.x=target.x+(camera.position.x-target.x)*clip;camera.position.z=target.z+(camera.position.z-target.z)*clip;}
    follow.copy(camera.position);
  }
  if(!car)player.mesh.visible=!indoor||Math.hypot(camera.position.x-P.x,camera.position.z-P.z)>.85;
  if(P.shake>.01){camera.position.x+=Math.sin(time*83)*P.shake;camera.position.y+=Math.cos(time*67)*P.shake*.5;}
  const running=car?0:P.runBlend*Math.min(1,P.move/4);
  camera.position.y+=Math.sin(P.stridePhase)*.022*running;
  if(fight.aim)look.set(camera.position.x+f.x*10,camera.position.y-10*Math.tan(camPitch+.04),camera.position.z+f.z*10);
  // Adapt gradually as the camera crosses the sill. The shop window stays
  // sunlit and the deeper shelves gain fill without a full-screen post pass.
  const roomAtEye=city.roomAt(camera.position.x,camera.position.z);
  const interior=roomAtEye?clamp(dist(camera.position,roomAtEye.entry)/5,0,1):0;
  const exposure=timePresets[day].expo*(1+interior*(day===3?.24:.14));
  renderer.toneMappingExposure+=(exposure-renderer.toneMappingExposure)*(1-Math.exp(-dt*3.2));
  camera.lookAt(look);if(car)camera.rotateZ(-car.bodyRoll*.16*wheelView);
  const fov=(fight.aim?44:57)+(car?Math.min(15,speed*.46)*wheelView:2*running);
  camera.fov+=(fov-camera.fov)*(snapCamera?1:Math.min(1,dt*4));camera.updateProjectionMatrix();snapCamera=false;
  city.updateInteriorVisibility(camera);city.cullCity(camera);
  sky.position.copy(camera.position);contactPatches(indoor);
  // The sun and city are stationary between presets. Only nearby moving actors
  // require periodic refresh; contact patches and the chase camera remain per-frame.
  if(time-shadowSample>(P.transfer ? .035 : P.vehicle ? .085 : .075)){
    shadowSample=time;renderer.shadowMap.needsUpdate=true;
  }
  if(Math.abs(lightingAnchor.x-P.x)>3||Math.abs(lightingAnchor.z-P.z)>3||lightingAnchor.day!==day){
    const p=timePresets[day].p,x=Math.round(P.x/3)*3,z=Math.round(P.z/3)*3;
    const newLighting=lightingAnchor.day!==day;lightingAnchor={x,z,day};sun.target.position.set(x,0,z);sun.position.set(x+p[0],p[1],z+p[2]);
    if(newLighting)StreetModels.setStreetReflection(city.refreshReflection(renderer));
    renderer.shadowMap.needsUpdate=true;
  }
}
function fixedTick(dt){
  if(mode!=='play')return;time+=dt;simTick++;tickPlayer(dt);tickCars(dt);tickCollectorChase(dt);updateCrowd(dt);tickStorePosition();updateResidents(dt);updateOfficers(dt);
  if(mode!=='play')return;tickHeat(dt);updateInteraction(dt);visitTick(dt);tickFx(dt);
}
let merchant;
function init(){
  restoreFurniture();setTime(0);updateHomes();spawnCrowd();vehiclePopulation();
  spawnCop(9.25,-19.8,'police',Math.PI);spawnCop(-41,38.9,'police',-Math.PI/2);
  merchant=createPerson('civilian',0x816549);
  merchant.mesh.position.set(city.marketDealer.stand.x,.15,city.marketDealer.stand.z);
  merchant.mesh.rotation.y=city.marketDealer.yaw+Math.PI;merchant.pose(0,0,0,0);scene.add(merchant.mesh);city.marketDealer.track(merchant.mesh);
  setupVisit();syncEquipment();player.mesh.position.set(P.x,groundLevel(P.x,P.z),P.z);player.mesh.rotation.y=P.yaw+Math.PI;
  for(const w of officers)w.model.equip(false,0,'pistol');
  updateCamera(1);updateHUD();
}
let quality=Math.min(window.devicePixelRatio||1,1.4),badFrames=0,frameCount=0,avgFrame=.016;
let compactShadows=false,slowTime=0,stableTime=0;
function setShadowBudget(compact){
  if(compactShadows===compact)return;
  compactShadows=compact;slowTime=stableTime=0;
  const size=compact?1024:2048;
  if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
  sun.shadow.mapSize.set(size,size);resizeSunFilter();
  renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  city.setRenderBudget?.(compact);
}
function adaptGraphics(raw){
  if(mode!=='play'||raw<=0||raw>1)return;
  avgFrame+=(Math.min(.20,raw)-avgFrame)*.085;
  badFrames=avgFrame>.027?badFrames+1:Math.max(0,badFrames-2);
  if(badFrames>26&&quality>.76){quality=Math.max(.75,quality*.85);badFrames=0;resize();}
  if(quality<.79&&avgFrame>.035){slowTime+=Math.min(.15,raw);stableTime=0;}
  else {slowTime=0;stableTime=avgFrame<.018?stableTime+raw:0;}
  if(slowTime>1.15&&!compactShadows)setShadowBudget(true);
  else if(stableTime>14){
    if(compactShadows)setShadowBudget(false);
    else{
      const nativeRatio=Math.min(window.devicePixelRatio||1,1.4);
      if(quality<nativeRatio){quality=Math.min(nativeRatio,quality+.10);resize();}
      stableTime=0;
    }
  }
}
function resize(){renderer.setPixelRatio(quality);renderer.setSize(window.innerWidth,window.innerHeight,false);camera.aspect=window.innerWidth/window.innerHeight;camera.updateProjectionMatrix();}
window.addEventListener('resize',resize);resize();init();
let prev=0,acc=0,manual=location.hash==='#qa';const quantum=1/60;
function frame(now){
  requestAnimationFrame(frame);if(manual)return;
  const raw=prev?(now-prev)/1000:quantum;prev=now;const dt=Math.min(.1,raw);
  if(mode==='play'){
    acc=Math.min(.14,acc+dt);while(acc>=quantum){fixedTick(quantum);acc-=quantum;}
    if(mode==='play'){updateCamera(dt);hudClock+=dt;if(hudClock>.08){hudClock=0;updateHUD();}}
  }else if(mode==='buyer'){tickBuyer(dt);}
  else if(mode==='storage'){tickStorage(dt);}
  else if(mode==='fail'){
    failTime+=dt;if(failTime<.85){tickFx(dt*.16);updateCrowd(dt*.12);updateCamera(dt*.14);}
    if(failTime>=3.2){respawn();tickPlayer(quantum);updateCamera(quantum);updateHUD();}
  }
  if(mode==='play'||mode==='buyer'||mode==='storage'||mode==='fail'||frameCount===0){
    renderer.render(scene,camera);frameCount++;
    if(frameCount>6)adaptGraphics(raw);
  }
}
if(location.hash==='#qa'){
  // Deterministic local QA harness, enabled only by opening the explicit test URL.
  window.qa={project(x,y,z){camera.updateMatrixWorld();const p=vec(x,y,z).project(camera);return {x:p.x,y:p.y,z:p.z,fov:camera.fov,aspect:camera.aspect};},combat(){return {trace:fight.trace,shots:fight.shots,hits:fight.hits,aim:fight.aim,rounds:armed()?rounds():null,reload:fight.reload,reserve:armed()?spareRounds():null,trunk:patrolCar?visit.trunkStock:null,caseHP:visit.incident?.hp};},runFrames(n){for(let i=0;i<n;i++){if(mode==='play')fixedTick(quantum);else if(mode==='buyer')tickBuyer(quantum);}},visit:()=>JSON.parse(JSON.stringify({visit,station,border,bankLobby,patrolBay,desk:city.marketDealer.entry,suspect:suspect&&{x:suspect.x,z:suspect.z},role:visit.role})),step(n=1){manual=true;for(let i=0;i<n;i++){if(mode==='buyer')tickBuyer(quantum);else if(mode==='storage')tickStorage(quantum);else if(mode==='fail'){failTime+=quantum;if(failTime>3.2)respawn()}else fixedTick(quantum);}
      if(mode==='buyer')tickBuyer(0);else if(mode==='storage')tickStorage(0);else updateCamera(.1);updateHUD();renderer.render(scene,camera);},
    advance(n){manual=true;for(let i=0;i<n;i++){if(mode==='buyer')tickBuyer(quantum);else if(mode==='storage')tickStorage(quantum);else if(mode==='play'){fixedTick(quantum);updateCamera(quantum);}else break;}},
    auto(){manual=false;prev=0;},state(){return {...hudState(),haul:haulDetail(),haulKg,collector:{mode:collectorJob.mode,condition:collectorJob.condition,hits:collectorJob.hits,price:collectorPrice(),reason:collectorJob.reason,x:collectorJob.car.x,z:collectorJob.car.z,inspect:collectorJob.inspect,chase:collectorChaseStatus()},storeJob:{...storeJob},mode,time,vaultOpen:city.vaultDoor.unlocked,gear:account.gear.slice(),earned:account.earned,capacity:lootCap(),cars:cars.map(({x,z,yaw,kind})=>({x,z,yaw,kind})),heat:officers.filter(o=>o.active).length,
      render:{...renderer.info.render},memory:{...renderer.info.memory},ratio:quality,shadowSize:sun.shadow.mapSize.x,frames:frameCount,near:nearest(city.targets,P).a?.type}},
    sound(){const m=audio.cityMix;return m?{cutoff:m.window.frequency.value,street:m.street.gain.value,
      fridge:m.fridge.gain.value,talk:m.people.gain.value,lines:m.turn,streetLine:m.streetLine||null,passes:m.passes.map(p=>p.level.gain.value),
      engine:!!audio.motor,gear:audio.motor?audio.motor.gear+1:0,horn:audio.carHorn?.bus.gain.value||0,line:audio.line?.id||null,bell:audio.bellVoice?.bus.gain.value||0,bellHz:audio.bellVoice?.filter.frequency.value||0,siren:audio.patrolTone?.bus.gain.value||0,sirenDistance:audio.patrolTone?.distance??null,room:city.roomAt(P.x,P.z)?.name||null}:null;},
    walkable(x,z){return !blocked(x,z);},
    stock(){return city.targets.filter(t=>t.item).map(t=>({name:t.name,item:t.item,room:t.room,x:t.x,z:t.z,
      visibleUnits:t.mesh.count,capacity:t.capacity,grip:t.grip,usable:availableTarget(t),blocked:blocked(t.x,t.z),yaw:t.mesh.rotation.y}));},
    locations(){return {storage:city.homeFurniture.map(f=>f.stops),dealer:{x:city.marketDealer.x,z:city.marketDealer.z,entry:city.marketDealer.entry},targets:city.targets.map(({x,z,cash,seconds,type})=>({x,z,cash,seconds,type})),homes:city.homes.map(({x,z,name,price})=>({x,z,name,price})),respawns:city.respawns}},
    place(x,z,yaw){Object.assign(P,{x,z,yaw});camYaw=yaw;snapCamera=true;},face(yaw){camYaw=yaw},
    scenario(name){if(name==='threeStars')markAlert(3);if(name==='danger'){spawnCop(P.x,P.z+1.15,'police',Math.PI);markAlert(3);}
      if(name==='injured')damage(100);if(name==='chase')markAlert(5);
      if(name==='market'){account.earned=30000;account.bank=30000;save();}},
    actions(){
      const m=P.transfer,c=m?.car||P.vehicle;
      return {transfer:m?{exiting:m.exiting,side:m.side,elapsed:m.elapsed,phase:m.phase,duration:m.duration,approach:m.approach}:null,
        face:P.faceMasked,maskClip:!!P.maskClip,terminal:P.terminalWeight,root:player.mesh.position.toArray(),visible:player.mesh.visible,
        door:c?.door||0,kind:c?.kind,pitch:c?.bodyPitch||0,roll:c?.bodyRoll||0,slip:c?.slip||0,
        camera:camera.position.toArray(),fov:camera.fov,motor:!!audio.motor,rotorSound:!!audio.rotorVoice,patrolSound:!!audio.patrolTone,
        patrolPan:audio.patrolTone?.pan.pan?.value,police:cars.filter(c=>c.kind==='police').map(c=>({mode:c.policeMode,speed:c.speed})),
        startled:crowd.filter(e=>e.startle>0).length};
    },
    photo(eye,aim,fov=68){
      const c=new THREE.PerspectiveCamera(fov,camera.aspect,.12,720);
      c.position.fromArray(eye);c.lookAt(...aim);city.updateInteriorVisibility(c);city.cullCity(c);
      const visible=player.mesh.visible;if(!P.vehicle)player.mesh.visible=true;
      renderer.render(scene,c);const jpeg=renderer.domElement.toDataURL('image/jpeg',.90);
      player.mesh.visible=visible;city.updateInteriorVisibility(camera);city.cullCity(camera);return jpeg;
    },
    witnesses(){return occupiedRooms.map(r=>({name:r.name,entry:r.entry,porch:r.porch,refuge:r.people.refuge,reported:r.reported,
      people:r.residents.map(a=>({kind:a.kind,state:a.state,x:a.x,z:a.z,yaw:a.yaw,clock:a.clock,blocked:blocked(a.x,a.z,roomRadius),visible:!!a.model}))}));},
    chase(){return {phase:dispatch.phase,tagged:!!dispatch.vehicle,source:dispatch.source,sighting:{...lastKnown},seenAt:P.lastSeen,
      speed:P.vehicle?.speed||0,yaw:P.vehicle?.yaw??P.yaw,extract:P.extract,stamina:P.stamina,
      aircraft:{mode:air.mode,x:air.x,y:air.y,z:air.z,fix:{...air.fix},last:air.lastVisual,heightOfBlock:air.blockHeight,reason:air.reason,reports:air.reports,radio:air.lastReport,ground:air.ground},
      joint:joint.order?{j:joint.order.j,edge:joint.order.edge,ns:joint.order.ns,sign:joint.order.sign,radio:joint.order.report,issued:joint.order.issued,arrived:joint.order.arrived,deployed:joint.order.deployed}:null,
      searchFix:joint.searchFix,crew:crewSnapshot(),
      block:team.plan?{j:team.plan.j,ns:team.plan.ns,sign:team.plan.sign,edge:team.plan.edge,feed:team.plan.feed}:null,
      boards:barriers.map(({x,z,ns,width,broken,jx,jz,unit})=>({x,z,ns,width,broken,jx,jz,unit})),
      units:cars.filter(c=>c.kind==='police').map(c=>({unit:c.unit,x:c.x,z:c.z,mode:c.policeMode,role:dispatch.phase==='vehicle'&&team.plan?.tail===c?'tail':c.policeMode,speed:c.speed,goal:c.destination,search:c.searchPoint,airReport:c.lastAirReport})),
      foot:officers.map(o=>({active:o.active,x:o.x,z:o.z,room:city.roomAt(o.x,o.z)?.name,state:o.brain}))};},
    census(){return {police:officers.map(o=>({x:o.x,z:o.z,state:o.brain,kind:o.kind,active:o.active})),barriers:barriers.length}}};
}
window.addEventListener('pagehide',recordVisit);
requestAnimationFrame(frame);
}
