/* Sunlit coastal district. Buildings, paving, foliage, trim and signage are batched
   at construction time. Only street props with moving pivots remain separate. */
function buildCity(scene) {
  const T = THREE, TAU = Math.PI * 2;
  const world = new T.Group();
  world.name = "Palm Vista / built environment";
  scene.add(world);
  let ridgeMaterial;
  const streets = [-96,-48,0,48,96];
  const blocks = [], props = [], lamps = [], cameras = [];
  const airVolumes=[],garageBays=[],ceilingSources=[];
  function airVolume(x,z,w,d,bottom,top,kind='building',shelter=false){
    const box=new T.Box3(new T.Vector3(x-w/2,bottom,z-d/2),new T.Vector3(x+w/2,top,z+d/2));
    airVolumes.push({box,kind,shelter});
  }
  let seed = 812611;
  function rand() { seed = (Math.imul(seed,1664525) + 1013904223) >>> 0; return seed / 4294967296; }
  const pick = a => a[Math.floor(rand()*a.length)];
  const V = (x,y,z) => new T.Vector3(x,y,z);
  const white = new T.Color(0xffffff);
  const surface = new T.MeshLambertMaterial({vertexColors:true});
  const dayGlass = [];
  const batches = new Map();
  const districts=new Map();
  const stockNear=new Map(),stockStreet=new Map(),stockFar=new Map(),foyerNear=new Map(),foyerFar=new Map();
  const palmClusters=[];
  const recessedRooms=[],opaqueWalls=[],shopWalls=[];
  function recordRecess(f,u,width,depth,height){
    const [x,z]=f.pt(u,0);
    recessedRooms.push({x,z,s:Math.sin(f.yaw),c:Math.cos(f.yaw),half:width*.5+.12,depth,height});
  }
  // Skylight reaches the front display before the back wall. Bake this falloff
  // into the existing vertex colors, so passersby see depth without extra lights.
  function shadeRecesses(g){
    const pos=g.attributes.position,tint=g.attributes.color;
    g.computeBoundingBox();const bounds=g.boundingBox;
    for(const room of recessedRooms){
      const {x,z,s,c,half,depth,height}=room,reach=half+depth+1;
      if(bounds.max.x<x-reach||bounds.min.x>x+reach||bounds.max.z<z-reach||bounds.min.z>z+reach||bounds.min.y>height)continue;
      for(let i=0;i<pos.count;i++){
        const y=pos.getY(i);if(y<.15||y>height)continue;
        const dx=pos.getX(i)-x,dz=pos.getZ(i)-z,inset=-(dx*s+dz*c);
        if(inset<=0||inset>depth+.18||Math.abs(dx*c-dz*s)>half)continue;
        const shade=1-.60*(1-Math.exp(-inset*2/depth));
        tint.setXYZ(i,tint.getX(i)*shade,tint.getY(i)*shade,tint.getZ(i)*(shade+.025*(1-shade)));
      }
    }
  }
    // Opaque district meshes use world-space vertices. Submit only the small groups
  // visible to the current camera; preserve the complete index for shadow rendering.
  const clipMatrix=new T.Matrix4(),clipVolume=new T.Frustum();
  let clipCamera=null;
  const lastClip=new T.Matrix4(),eye=new T.Vector3();
  const shadowBatches=[];
  let bakingShopProbe=false;
  const shopWallFaces=[];
  let wallView=null,permanentShopBatch=null;
  // Test the nearest and furthest corners of a cell against the pyramid
  // behind an actual wall face. Only a fully enclosed box can be rejected.
  function behindShopWall(box){
    for(const f of shopWallFaces){
      const a=f.axis,b=f.lateral;
      const near=f.sign*((f.sign>0?box.min[a]:box.max[a])-f.origin);
      if(near<=f.gap+.16)continue;
      const far=f.sign*((f.sign>0?box.max[a]:box.min[a])-f.origin);
      if(box.min[b]-f.side<=f.left*(f.left>0?far:near)||
         box.max[b]-f.side>=f.right*(f.right<0?far:near))continue;
      if(box.min.y-f.y>f.low*(f.low>0?far:near)&&
         box.max.y-f.y<f.high*(f.high<0?far:near))return true;
    }
    return false;
  }
  function trimDistrictDraw(mesh,preserveProbeOrder){
    const g=mesh.geometry,indices=g.index,positions=g.attributes.position;
    if(indices.count<1800||mesh.material.side!==T.FrontSide)return;
    const map=new Map(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),normal=new T.Vector3(),ab=new T.Vector3(),ac=new T.Vector3();
    for(let i=0;i<indices.count;i+=3){
      const ia=indices.getX(i),ib=indices.getX(i+1),ic=indices.getX(i+2);
      a.fromBufferAttribute(positions,ia);b.fromBufferAttribute(positions,ib);c.fromBufferAttribute(positions,ic);
      const cx=Math.floor((a.x+b.x+c.x)/24),cz=Math.floor((a.z+b.z+c.z)/24);
      normal.crossVectors(ab.subVectors(b,a),ac.subVectors(c,a));
      // Only exactly axial planes admit this one-coordinate facing test.
      let axis='',sign=0;
      if(normal.x===0&&normal.z===0){axis='y';sign=Math.sign(normal.y);}
      else if(normal.y===0&&normal.z===0){axis='x';sign=Math.sign(normal.x);}
      else if(normal.x===0&&normal.y===0){axis='z';sign=Math.sign(normal.z);}
      const level=preserveProbeOrder?Math.floor((a.y+b.y+c.y)/9):0;
      const key=cx+','+cz+','+level+','+axis+sign;
      let cell=map.get(key);
      if(!cell){cell={box:new T.Box3(),axis,sign,triangles:[]};map.set(key,cell);}
      cell.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);cell.triangles.push(ia,ib,ic);
    }
    const cells=[...map.values()];
    for(const cell of cells)cell.triangles=new indices.array.constructor(cell.triangles);
    shadowBatches.push({mesh,g,indices,cells});
    const visible=new T.BufferAttribute(new indices.array.constructor(indices.count),1).setUsage(T.DynamicDrawUsage);
    let lastX=NaN,lastY=NaN,lastZ=NaN;
    const active=[],previous=[];
    let count=0;
    mesh.onBeforeRender=(_renderer,_scene,camera)=>{
      if(!camera.isPerspectiveCamera||bakingShopProbe&&preserveProbeOrder)return;
      clipMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      if(clipCamera!==camera||!lastClip.equals(clipMatrix)){
        clipCamera=camera;lastClip.copy(clipMatrix);clipVolume.setFromProjectionMatrix(clipMatrix);
        eye.setFromMatrixPosition(camera.matrixWorld);
      }
      // Coarse front-to-back order lets early depth rejection skip the glazing
      // surrounds and roof furniture behind the nearest row of buildings.
      const ix=Math.floor(eye.x/6),iy=Math.floor(eye.y/6),iz=Math.floor(eye.z/6);
      if(ix!==lastX||iy!==lastY||iz!==lastZ){
        lastX=ix;lastY=iy;lastZ=iz;
        for(const cell of cells)cell.depth=cell.box.distanceToPoint(eye);
        cells.sort((a,b)=>a.depth-b.depth);
      }
      active.length=0;
      for(const cell of cells){
        const {box,axis,sign}=cell;
        if(sign>0&&eye[axis]<box.min[axis]-.001||sign<0&&eye[axis]>box.max[axis]+.001)continue;
        if(!clipVolume.intersectsBox(box))continue;
        if(camera===wallView&&!bakingShopProbe&&behindShopWall(box))continue;
        active.push(cell);
      }
      // The camera moves every frame but usually exposes the same ordered cells.
      // Keep the resident index buffer until membership or depth order changes.
      if(previous.length!==active.length||active.some((cell,i)=>cell!==previous[i])){
        count=0;previous.length=0;
        for(const cell of active){
          previous.push(cell);visible.array.set(cell.triangles,count);count+=cell.triangles.length;
        }
        if(count){visible.updateRange.offset=0;visible.updateRange.count=count;visible.needsUpdate=true;}
      }
      g.setIndex(visible);g.setDrawRange(0,count);
    };
    mesh.onAfterRender=()=>{g.setIndex(indices);g.setDrawRange(0,Infinity);};
  }

  function installStreetShadowCulling(renderer,sun){
    const shadowMap=renderer.shadowMap,render=shadowMap.render;
    const matrix=new T.Matrix4(),last=new T.Matrix4(),volume=new T.Frustum();
    const light=new T.Vector3(),target=new T.Vector3();
    // r128 has no per-mesh shadow callbacks. Bind the light's index only inside
    // its depth pass. Reflection, color draws and subsequent queries see the original.
    shadowMap.render=function(lights,scene,camera){
      if(!shadowMap.enabled||(!shadowMap.needsUpdate&&!shadowMap.autoUpdate)||
        lights.length!==1||lights[0]!==sun||shadowMap.type!==T.PCFSoftShadowMap)
        return render.call(this,lights,scene,camera);
      sun.shadow.updateMatrices(sun);
      const sc=sun.shadow.camera;
      matrix.multiplyMatrices(sc.projectionMatrix,sc.matrixWorldInverse);
      const changed=!matrix.equals(last);
      if(changed){
        last.copy(matrix);volume.setFromProjectionMatrix(matrix);
        light.setFromMatrixPosition(sun.matrixWorld).sub(target.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      }
      try{
        for(const b of shadowBatches){
          if(!b.mesh.castShadow)continue;
          if(!b.filtered)b.filtered=new T.BufferAttribute(new b.indices.array.constructor(b.indices.count),1).setUsage(T.DynamicDrawUsage);
          if(changed||b.count===undefined){
            let count=0;
            const side=b.mesh.material.shadowSide??T.BackSide;
            for(const cell of b.cells){
              if(!volume.intersectsBox(cell.box))continue;
              const facing=cell.axis?cell.sign*light[cell.axis]:0;
              if(side===T.BackSide&&facing>1e-6||side===T.FrontSide&&facing< -1e-6)continue;
              b.filtered.array.set(cell.triangles,count);count+=cell.triangles.length;
            }
            b.count=count;
            if(count){b.filtered.updateRange.offset=0;b.filtered.updateRange.count=count;b.filtered.needsUpdate=true;}
          }
          b.g.setIndex(b.filtered);b.g.setDrawRange(0,b.count);
        }
        return render.call(this,lights,scene,camera);
      }finally{
        for(const b of shadowBatches)if(b.mesh.castShadow){b.g.setIndex(b.indices);b.g.setDrawRange(0,Infinity);}
      }
    };
  }

  const streetDepthMaterial=new T.MeshBasicMaterial({colorWrite:false,fog:false,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2});
  const streetDepthShells=[];
  let batchTarget=batches;
  function bucket(mat,x,z) {
    let target=batchTarget;
    if(target===batches&&mat===surface&&Number.isFinite(x)){
      // Keep each baked primitive intact. Bounds come from all its actual
      // vertices, including pieces spanning a cell border or lying overhead.
      let key;
      if(x>=-35.7&&x<=-11.75&&z>=10.35&&z<=26.45)key='Market building';
      else if(x>=-39&&x<=-11.20&&z>=-36.9&&z<=-10.0)key='Vista Cinema';
      else key='District '+Math.floor(x/48)+','+Math.floor(z/48);
      if(!districts.has(key))districts.set(key,new Map());
      target=districts.get(key);
    }
    if(!target.has(mat))target.set(mat,{pos:[],norm:[],uv:[],col:[],ix:[]});
    return target.get(mat);
  }
  const ellipt=new T.IcosahedronGeometry(1,0);
  const boxGeo = new T.BoxGeometry(1,1,1);
  const diskGeo = new T.CylinderGeometry(1,1,1,8);
  const obj = new T.Object3D(), normalMatrix = new T.Matrix3(), p = V(0,0,0), n = V(0,0,0);
  const colorCache = new Map();
  function color(v){
    if(!colorCache.has(v)){
      const c=new T.Color(v);
      // r128 accepts CSS/hex as linear. The city palette is authored in sRGB,
      // as are the CanvasTextures, so convert palette values exactly once.
      if(!T.ColorManagement || !T.ColorManagement.enabled)c.convertSRGBToLinear();
      colorCache.set(v,c);
    }
    return colorCache.get(v);
  }
  function append(g,mat,c,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0,quat=null) {
    const b = bucket(mat,x,z), base = b.pos.length / 3;
    obj.position.set(x,y,z); obj.scale.set(sx,sy,sz);
    // Keep only real, stationary opaque wall boxes as occluders. Props built
    // in local coordinates or rooms with moving doors never enter this list.
    if((batches===batchTarget||permanentShopBatch===batchTarget)&&g===boxGeo&&mat===surface&&sy>=2.50&&Math.max(sx,sz)>4.5&&
       !quat&&!rx&&!rz&&Math.abs(Math.sin(2*ry))<.001&&y-sy*.5<7){
      const turned=Math.abs(Math.sin(ry))>.5,w=(turned?sz:sx)*.5,d=(turned?sx:sz)*.5;
      const wall={x0:x-w,x1:x+w,z0:z-d,z1:z+d,low:y-sy*.5,high:y+sy*.5};
      if(permanentShopBatch===batchTarget){wall.shop=true;shopWalls.push(wall);}
      else opaqueWalls.push(wall);
    }
    if(quat) obj.quaternion.copy(quat); else obj.rotation.set(rx,ry,rz);
    obj.updateMatrix(); normalMatrix.getNormalMatrix(obj.matrix);
    const pos = g.attributes.position, norm = g.attributes.normal, uv = g.attributes.uv, colors = g.attributes.color, co=color(c);
    const broadWall=mat===surface&&g===boxGeo&&sy>.42&&Math.max(sx,sz)>1.58;
    for(let i=0; i<pos.count; i++) {
      p.fromBufferAttribute(pos,i).applyMatrix4(obj.matrix); n.fromBufferAttribute(norm,i).applyNormalMatrix(normalMatrix);
      b.pos.push(p.x,p.y,p.z); b.norm.push(n.x,n.y,n.z);
      const board=mat.userData.boardSize;
      if(board&&g===boxGeo){
        const side=Math.abs(norm.getX(i))>.5,top=Math.abs(norm.getY(i))>.5;
        const u=uv.getX(i)*(side?sz:sx),v=uv.getY(i)*(top?sz:sy);
        b.uv.push(u/board[0]+x*.193+z*.137,v/board[1]+y*.31);
      }else if(broadWall)shellUV(b,n,p);
      else if(mat===surface)b.uv.push(0,0);
      else b.uv.push(uv?uv.getX(i):0,uv?uv.getY(i):0);
      b.col.push(co.r*(colors?colors.getX(i):1),co.g*(colors?colors.getY(i):1),co.b*(colors?colors.getZ(i):1));
    }
    const firstIndex=b.ix.length;
    if(g.index) for(let i=0;i<g.index.count;i++) b.ix.push(base+g.index.getX(i));
    else for(let i=0;i<pos.count;i++) b.ix.push(base+i);
    // Only large solid boxes can pay back a depth draw. Keep the exact triangles
    // of each authored wall, including the openings between adjacent panels.
    if(mat===surface&&g===boxGeo&&sy>2.3&&Math.max(sx,sz)>4.5&&
        x>=-116&&x<=63&&z>=-45&&z<=37){
      if(!b.depthWalls)b.depthWalls=[];
      for(let i=firstIndex;i<b.ix.length;i++)b.depthWalls.push(b.ix[i]);
    }
  }
  function geometry(b){
    const g=new T.BufferGeometry();
    g.setAttribute("position",new T.Float32BufferAttribute(b.pos,3));
    g.setAttribute("normal",new T.Float32BufferAttribute(b.norm,3));
    g.setAttribute("uv",new T.Float32BufferAttribute(b.uv,2));
    g.setAttribute("color",new T.Float32BufferAttribute(b.col,3));
    g.setIndex(b.ix); g.computeBoundingSphere(); return g;
  }
  function box(x,y,z,w,h,d,c,ry=0,mat=surface){append(boxGeo,mat,c,x,y,z,w,h,d,0,ry);}
  function cyl(x,y,z,r,h,c){append(diskGeo,surface,c,x,y,z,r,h,r);}
  function line(x1,y1,z1,x2,y2,z2,r,c){
    const axis=V(x2-x1,y2-y1,z2-z1),len=axis.length();
    const q=new T.Quaternion().setFromUnitVectors(V(0,1,0),axis.normalize());
    append(diskGeo,surface,c,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,r,len,r,0,0,0,q);
  }
  function quad(pts,mat,tint=0xffffff,uv=[0,0,1,0,1,1,0,1]){
    const b=bucket(mat,(pts[0][0]+pts[2][0])/2,(pts[0][2]+pts[2][2])/2), base=b.pos.length/3, co=color(tint);
    const v1=V(pts[1][0]-pts[0][0],pts[1][1]-pts[0][1],pts[1][2]-pts[0][2]);
    const v2=V(pts[2][0]-pts[0][0],pts[2][1]-pts[0][1],pts[2][2]-pts[0][2]);
    v1.cross(v2).normalize();
    for(let i=0;i<4;i++) {b.pos.push(...pts[i]); b.norm.push(v1.x,v1.y,v1.z); b.uv.push(mat===surface?0:uv[i*2],mat===surface?0:uv[i*2+1]); b.col.push(co.r,co.g,co.b);}
    b.ix.push(base,base+1,base+2,base,base+2,base+3);
  }
  function panel(x,y,z,w,h,yaw,mat,tint=0xffffff,u=1,v=1){
    const dx=Math.cos(yaw)*w/2,dz=-Math.sin(yaw)*w/2;
    quad([[x-dx,y-h/2,z-dz],[x+dx,y-h/2,z+dz],[x+dx,y+h/2,z+dz],[x-dx,y+h/2,z-dz]],mat,tint,[0,0,u,0,u,v,0,v]);
  }
  function ground(x,z,w,d,y,mat,u=1,v=1,rot=false) {
    const pts=[[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2],[x-w/2,y,z-d/2]];
    quad(pts,mat,0xffffff,rot?[0,v,0,0,u,0,u,v]:[0,0,u,0,u,v,0,v]);
  }
  function canvas(w,h,paint,repeat=false){
    const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
    const ctx=cv.getContext("2d"); paint(ctx,w,h);
    const tex=new T.CanvasTexture(cv);
    if ("colorSpace" in tex && T.SRGBColorSpace) tex.colorSpace=T.SRGBColorSpace;
    else tex.encoding=T.sRGBEncoding;
    if(repeat) tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.anisotropy=4;
    return tex;
  }
  function textured(tex,opt={}){return new T.MeshLambertMaterial({map:tex,vertexColors:true,...opt});}
  function grain(c,w,h,amount,strength){
    for(let i=0;i<amount;i++){
      c.fillStyle=rand()<0.5?'rgba(0,0,0,'+(rand()*strength)+')':'rgba(255,255,255,'+(rand()*strength)+')';
      c.fillRect(rand()*w,rand()*h,1+rand()*1.5,1);
    }
  }
  function asphalt(painted){
    const map=canvas(256,512,(c,w,h)=>{
      c.fillStyle='#505456'; c.fillRect(0,0,w,h);
      const img=c.getImageData(0,0,w,h),a=img.data;
      for(let i=0;i<a.length;i+=4){const k=(rand()-.5)*16; a[i]+=k;a[i+1]+=k;a[i+2]+=k;} c.putImageData(img,0,0);
      if(painted){
        for(const x of [44,86,168,211]){const g=c.createLinearGradient(x-15,0,x+15,0);g.addColorStop(0,'transparent');g.addColorStop(.5,'rgba(26,29,33,.14)');g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(x-16,0,32,h);}
        c.fillStyle='#eab85b'; c.fillRect(124,0,2,h);c.fillRect(130,0,2,h);
        c.fillStyle='#e3e0d3';for(let y=36;y<h;y+=128){c.fillRect(63,y,2.6,56);c.fillRect(190,y,2.6,56);}
        c.fillStyle='#bcbcb1';c.fillRect(6,0,1.5,h);c.fillRect(248,0,1.5,h);
      }
      for(let i=0;i<9;i++){let x=rand()*w,y=rand()*h;c.strokeStyle='rgba(25,31,31,.25)';c.lineWidth=.6;c.beginPath();c.moveTo(x,y);for(let j=0;j<6;j++){x+=(rand()-.4)*7;y+=rand()*8;c.lineTo(x,y);}c.stroke();}
    },true);
    return new T.MeshPhongMaterial({map,vertexColors:true,specular:0x5c544c,shininess:16});
  }
  const asphaltPlain=asphalt(false), streetMat=asphalt(true);
  const tileMat=textured(canvas(512,512,(c,w,h)=>{
    c.save();c.scale(2,2);
    for(let iy=0;iy<4;iy++)for(let ix=0;ix<4;ix++){
      const l=Math.floor(179+rand()*15); c.fillStyle='rgb('+[l+10,l+6,l].join(',')+')'; c.fillRect(ix*64,iy*64,64,64);
      c.fillStyle='#959590';c.fillRect(ix*64,iy*64,64,1);c.fillRect(ix*64,iy*64,1,64);
      c.fillStyle='rgba(255,255,255,.36)';c.fillRect(ix*64+1,iy*64+1,63,1);
    }grain(c,256,256,8500,.085);
    c.restore();
    const scan=document.getElementById('paving-scan');
    // Four scan repeats cover the 6.8 m sidewalk patch; keep a little of each
    // underlying panel's tint without depending on high-frequency shader noise.
    c.globalAlpha=.92;
    for(let j=0;j<2;j++)for(let i=0;i<2;i++)c.drawImage(scan,256*i,256*j,256,256);
    c.globalAlpha=1;
  },true));
    // Broomed concrete laid in 1.7 m pours. The original stone scan supplies
  // fine aggregate; joints and patch repairs are baked once at world scale.
  function finishSidewalk(material){
    const prior=material.map;
    material.map=canvas(1024,1024,(c,w,h)=>{
      let seed=90713;const sample=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
      const scan=document.getElementById('paving-scan');
      function fill(x,y,ww,hh,col){c.fillStyle=col;c.fillRect(x,y,ww,hh);}
      for(let j=0;j<4;j++)for(let i=0;i<4;i++){
        const x=i*256,y=j*256,base=Math.floor(167+sample()*21),warm=Math.floor(sample()*7);
        fill(x,y,256,256,'rgb('+[base+warm+4,base+3,base-2].join(',')+')');
        c.save();c.beginPath();c.rect(x,y,256,256);c.clip();
        c.globalCompositeOperation='soft-light';c.globalAlpha=.57;
        const sx=Math.floor(sample()*150),sy=Math.floor(sample()*150);
        c.drawImage(scan,sx,sy,220,220,x,y,256,256);
        c.globalCompositeOperation='source-over';c.globalAlpha=1;
        // Short sweeps pick up raking light without engraving parallel stripes.
        for(let k=0;k<280;k++){
          const xx=x+sample()*254,yy=y+sample()*256;
          c.strokeStyle=k%3?'rgba(91,83,68,.12)':'rgba(241,235,213,.28)';c.lineWidth=.55;
          c.beginPath();c.moveTo(xx,yy);c.quadraticCurveTo(xx+29,yy+1,xx+14+sample()*72,yy-2+sample()*4);c.stroke();
        }
        c.restore();
      }
      for(let i=0;i<28500;i++){
        const x=sample()*w,y=sample()*h,size=.48+sample()*1.75;
        fill(x,y,size,size*.67,i%3?'rgba(82,79,65,.11)':'rgba(250,243,225,.33)');
      }
      for(const n of [0,256,512,768,1024]){
        for(const rotate of [false,true]){
          c.save();if(rotate)c.transform(0,1,1,0,0,0);
          fill(n-2,0,4.2,h,'rgba(93,89,77,.46)');fill(n-.8,0,1.8,h,'rgba(81,78,69,.55)');
          fill(n+1.5,0,2,h,'rgba(241,230,206,.55)');c.restore();
        }
      }
      function fissure(points){
        c.strokeStyle='rgba(107,103,88,.65)';c.lineWidth=1.45;c.beginPath();
        points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();
      }
      fissure([[512,674],[528,666],[540,647],[557,645],[586,624],[595,622],[610,599],[633,589],[641,573],[665,568],[691,542],[704,538],[716,512]]);
      fissure([[610,599],[606,580],[610,569],[600,556]]);
    },true);
    prior.dispose();
  }
  finishSidewalk(tileMat);

  ground(0,0,600,600,-.03,asphaltPlain,70,70);
  const nodes=[-176,...streets,176];
  for(const k of streets){
    for(let i=0;i<nodes.length-1;i++){
      const a=nodes[i]+7.5,b=nodes[i+1]-7.5,l=b-a;
      ground(k,(a+b)/2,15,l,.016,streetMat,1,l/25);
      ground((a+b)/2,k,l,15,.016,streetMat,1,l/25,true);
    }
  }
  // This junction has its own road survey. All wear is in world coordinates:
  // tire paths abrade the paint, patch edges have tar seams, the gutter collects sediment.
  function vistaPavement(){
    const size=1024,span=48,px=size/span;
    let state=12871;
    function sample(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
    const map=canvas(size,size,(ctx,w,h)=>{
      const raster=ctx.createImageData(w,h),pixels=raster.data;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const a=4*(y*w+x),wx=x/px-24,wz=y/px-24;
        const coarse=1.6*Math.sin(wx*.64+wz*.21)+1.3*Math.sin(wz*1.32-wx*.61)+.95*Math.sin(wz*3.2+wx*1.46);
        const grit=((sample()+sample()+sample())/3-.5)*34,basalt=77+coarse+grit+(sample()>.988?10:0);
        pixels[a]=basalt;pixels[a+1]=basalt+1;pixels[a+2]=basalt;pixels[a+3]=255;
      }
      ctx.putImageData(raster,0,0);ctx.save();ctx.translate(w/2,h/2);ctx.scale(px,px);
      function line(points,ink,width){
        ctx.strokeStyle=ink;ctx.lineWidth=width;ctx.beginPath();
        points.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z));ctx.stroke();
      }
      function patch(points,ink){ctx.fillStyle=ink;ctx.beginPath();points.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z));ctx.closePath();ctx.fill();ctx.strokeStyle='rgba(39,40,37,.75)';ctx.lineWidth=.055;ctx.stroke();}
      patch([[-7.33,17.4],[-5.92,17.3],[-5.85,10.55],[-6.02,8.57],[-7.36,8.65]],'rgba(45,48,49,.39)');
      patch([[4.5,-15.3],[7.12,-15.48],[7.13,-17.0],[4.5,-16.93]],'rgba(52,51,47,.52)');
      patch([[-17.6,-3.44],[-16.2,-3.38],[-15.98,1.1],[-17.41,1.15]],'rgba(59,56,53,.52)');
      line([[-7.08,22],[-6.64,18.5],[-6.95,15.2],[-6.51,13.8],[-6.76,12.5],[-6.33,10.9],[-5.91,10.52]],'#41423f',.04);
      line([[-5.5,6.7],[-4.9,6.38],[-4.5,6.52],[-3.52,5.99],[-2.71,6.19]],'#3b3e3b',.035);
      for(let rot=0;rot<2;rot++){
        ctx.save();ctx.rotate(rot*Math.PI/2);
        for(const s of [-1,1]){
          ctx.save();ctx.scale(s,s);
          const gutter=ctx.createLinearGradient(6.45,0,7.55,0);gutter.addColorStop(0,'rgba(150,139,118,0)');gutter.addColorStop(.8,'rgba(174,159,131,.18)');gutter.addColorStop(1,'rgba(67,62,53,.15)');
          ctx.fillStyle=gutter;ctx.fillRect(6.45,8,1.1,16);
          ctx.fillStyle='#cfa95c';ctx.fillRect(-.16,10.8,.095,13.2);ctx.fillRect(.064,10.8,.095,13.2);
          ctx.fillStyle='#cfccba';for(let z=13.45;z<24;z+=6.4)ctx.fillRect(3.72,z,.105,2.52);
          ctx.fillStyle='#c2bdab';ctx.fillRect(7.07,10.8,.075,13.2);
          ctx.fillStyle='#d7d4c7';ctx.fillRect(.25,9.98,6.66,.26);
          // Tire-worn paint is strongest in wheel paths across each crosswalk.
          for(let i=-6;i<=6;i++){
            const x=i*.98-.27,z=7.04,ww=.53,hh=1.94;
            const worn=Math.abs(Math.abs(x+.27)-2.72)<.83||Math.abs(Math.abs(x+.27)-5.15)<.63;
            ctx.fillStyle=worn?'#bdbdb1':'#d7d4c6';ctx.fillRect(x,z,ww,hh);
            ctx.fillStyle='rgba(72,74,72,.66)';
            const chips=worn?82:24;
            for(let c=0;c<chips;c++){const u=sample(),v=sample();ctx.fillRect(x+u*(ww-.04),z+v*(hh-.10),.018+sample()*.051,.024+sample()*.11);}
            for(let j=0;j<6;j++){const v=sample()*hh;ctx.fillRect(x-.004,z+v,.037+sample()*.10,.041+sample()*.075);}
          }
          for(const x of [1.85,3.46,5.11,6.49]){
            const g=ctx.createLinearGradient(x-.40,0,x+.40,0);g.addColorStop(0,'rgba(40,40,39,0)');g.addColorStop(.5,'rgba(40,40,39,.16)');g.addColorStop(1,'rgba(40,40,39,0)');ctx.fillStyle=g;ctx.fillRect(x-.4,4,.8,20);
          }
          ctx.restore();
        }
        ctx.restore();
      }
      ctx.strokeStyle='rgba(52,51,49,.24)';ctx.lineWidth=.11;
      for(const off of [0,1.52]){ctx.beginPath();ctx.moveTo(3.8+off,17);ctx.bezierCurveTo(3.8+off,6.7,3.3+off,3.0,-8,3+off);ctx.stroke();}
      ctx.restore();
    });
    const mat=new T.MeshStandardMaterial({map,roughness:.97,metalness:0,vertexColors:true});
    ground(0,0,span,span,.031,mat);
    // A few cast-iron and concrete details are visible at walking distance.
    const iron=0x56554f,edge=0x8c887a;
    for(const [x,z,rot] of [[-7.21,10.6,0],[7.21,-9.6,0],[-14.5,-7.18,Math.PI/2]]){
      const f=frame(x,z,rot);
      f.b(0,.036,0,.58,.009,1.15,edge);f.b(0,.041,0,.48,.005,1.03,0x333b39);
      for(let i=0;i<10;i++)f.b(0,.047,(i-4.5)*.101,.46,.007,.04,iron);
      f.b(0,.050,0,.025,.005,.99,iron);
    }
    cyl(3.4,.041,4.4,.456,.026,0x3e413d);cyl(3.4,.062,4.4,.407,.024,0x706d61);
    for(let i=-3;i<=3;i++){const z=i*.099;box(3.4,.08,4.4+z,2*Math.sqrt(.123-z*z),.01,.023,0x434740);}
    return mat;
  }
  const junctionMat=vistaPavement();
    // Street markings share the same worn asphalt and scale as the first intersection.
  // Rounded islands, gutters and approach signs connect the landmark blocks along each drive.
  const landmarkJunctions=new Set(['-96,0','-48,0','-48,-48','0,-48','0,48','48,48','48,-48']);
  for(const key of landmarkJunctions){
    const [x,z]=key.split(',').map(Number);
    ground(x,z,48,48,.031,junctionMat,1,1,(x+z)%96===0);
  }

  function buildRouteFurniture(){
    const signData=[
      ['Civic Center','Sunset Row','↑','←'],
      ['Sunset Row','Vista Arcade','↑','→'],
      ['Marina Heights','Civic Center','↑','←'],
      ['Civic Center','Vista Arcade','→','↑']
    ];
    const mat=textured(canvas(512,512,(c,w)=>{
      for(const [i,[a,b,arrowA,arrowB]] of signData.entries()){
        const y=i*128;c.fillStyle='#416e67';c.fillRect(0,y,w,128);
        c.lineWidth=4;c.strokeStyle='#dedfca';c.strokeRect(7,y+6,w-14,116);
        for(const [j,[arrow,name]] of [[arrowA,a],[arrowB,b]].entries()){
          const cy=y+36+j*56;lettering(c,arrow,57,cy,60,52,'#f0f0d7');
          lettering(c,name,112,cy,370,43,'#f0f0d7','Arial, sans-serif',700,'left');
        }
      }
    }));
    // The backs and mounting rails are visible on the return drive.
    const signs=[[9.0,34.3,0,0],[-12.2,-9.0,Math.PI/2,1],[14.8,39.6,-Math.PI/2,2],[-57.0,-29.8,0,3]];
    for(const [x,z,yaw,tile] of signs){
      const f=frame(x,z,yaw);
      for(const u of [-.84,.84]){
        f.b(u,1.74,0,.095,3.24,.11,0x777e77);
        f.b(u,.16,0,.34,.07,.28,0x9d9d90);
      }
      f.b(0,3.17,.06,2.57,1.02,.06,0x919991);
      for(const h of [2.89,3.44])f.b(0,h,-.064,2.35,.057,.052,0xa1a79a);
      const l=f.pt(-1.27,.10),r=f.pt(1.27,.10);
      const low=1-(tile+1)/4+.002,hi=1-tile/4-.002;
      quad([[l[0],2.67,l[1]],[r[0],2.67,r[1]],[r[0],3.67,r[1]],[l[0],3.67,l[1]]],mat,0xffffff,[0,low,1,low,1,hi,0,hi]);
    }
    // A delivery bay runs along the retail frontage. The curb, not a barrier,
    // defines it, so the existing lane and driveway physics remain continuous.
    for(const [x,z,len,yaw,col] of [[-70,-7.57,12,0,0xc29b4f],[18,-7.58,8,0,0xb26954],
      [-7.58,32.0,3.9,Math.PI/2,0xb77559],[18,-55.56,5,0,0xb56b57],[83,55.57,6,0,0xb5ae97]]){
      const f=frame(x,z,yaw);
      f.b(0,.080,0,len,.078,.08,col);
      for(let u=-len/2+1.3;u<len/2;u+=2.9)f.b(u,.082,.001,.055,.081,.084,0xbab5a5);
    }
    for(const [x,z,yaw] of [[-72,-6.25,0],[-24,-54.25,0]]){
      const f=frame(x,z,yaw);f.b(0,.054,0,11.6,.006,.074,0xc4bda6);
      for(const u of [-5.77,5.77])f.b(u,.054,-.56,.074,.006,1.16,0xc4bda6);
    }
    for(const key of landmarkJunctions){
      const [x,z]=key.split(',').map(Number);
      for(const s of [-1,1]){
        const f=frame(x+s*8.62,z+s*8.62,s===1?Math.PI*.25:Math.PI*1.25);
        f.b(0,.126,-.17,1.14,.012,.45,0xc4a46a);
        for(const u of [-.42,-.21,0,.21,.42])
          f.b(u,.137,-.17,.06,.01,.30,0xd4b684);
      }
    }
  }

  function curvedCorner(x,z,w,d){
    const b=bucket(tileMat),vertices=[],radius=1.62,hw=w/2,hd=d/2;
    for(const [cx,cz,start] of [[hw-radius,hd-radius,90],[hw-radius,-hd+radius,0],[-hw+radius,-hd+radius,-90],[-hw+radius,hd-radius,-180]]){
      for(let i=0;i<7;i++){const a=(start-i*15)*Math.PI/180;vertices.push([x+cx+radius*Math.cos(a),z+cz+radius*Math.sin(a)]);}
    }
    const base=b.pos.length/3;
    for(const [vx,vz] of [[x,z],...vertices]){b.pos.push(vx,.118,vz);b.norm.push(0,1,0);b.uv.push((vx-x+hw)/6.8,(-vz+z+hd)/6.8);b.col.push(1,1,1);}
    const count=vertices.length;
    vertices.forEach(([vx,vz],i)=>{
      const j=(i+1)%count,[nx,nz]=vertices[j];b.ix.push(base,base+1+i,base+1+j);
      const dx=nx-vx,dz=nz-vz,len=Math.hypot(dx,dz),ox=-dz/len,oz=dx/len;
      quad([[vx+ox*.06,.010,vz+oz*.06],[nx+ox*.06,.010,nz+oz*.06],[nx+ox*.055,.100,nz+oz*.055],[vx+ox*.055,.100,vz+oz*.055]],surface,0x96968a);
      quad([[vx+ox*.055,.100,vz+oz*.055],[nx+ox*.055,.100,nz+oz*.055],[nx,.118,nz],[vx,.118,vz]],surface,0xc7c3b3);
    });
  }

  const ink=0xe5e2cd;
  for(const x of streets)for(const z of streets){
    if((x===0&&z===0)||landmarkJunctions.has(x+','+z))continue;
    for(const s of [-1,1]){
      for(let i=-5.8;i<6;i+=1.0){
        box(x+i,.035,z+s*8,.48,.024,1.95,ink);
        box(x+s*8,.035,z+i,1.95,.024,.48,ink);
      }
      box(x+s*3.65,.035,z+s*10,6.6,.025,.28,ink);
      box(x-s*10,.035,z+s*3.65,.28,.025,6.6,ink);
    }
  }
  function curbIsland(x,z,w=32.9,d=32.9){
    if(Math.abs(x)<=72&&Math.abs(z)<=72){curvedCorner(x,z,w,d);return;}
    box(x,.011,z,w,.2,d,0xa7a698);
    ground(x,z,w-.09,d-.09,.116,tileMat,w/6.8,d/6.8);
  }
  for(const x of [-120,-72,-24,24,72,120])for(const z of [-120,-72,-24,24,72,120])curbIsland(x,z);
  // The repeating facade tiles contain window reveals, reflections, sashes, curtains and ledges.
  function facadeTex(style){
    const palettes=[
      ['#e2c7a5','#90a9a4','#567677'],['#d58e77','#74979b','#455f70'],['#aebfbc','#619ba9','#395c76'],
      ['#7c969e','#6da6bd','#42637b'],['#c9c2ac','#a5b9b1','#628087'],['#b07561','#8fa6a4','#526b73']
    ], a=palettes[style], glass=style===3;
    const mat=textured(canvas(256,256,(c,w,h)=>{
      c.fillStyle=a[0];c.fillRect(0,0,w,h);
      for(let j=0;j<2;j++)for(let i=0;i<2;i++){
        const ox=i*128,oy=j*128,offset=glass?3:19;
        if(style===5){for(let row=0;row<13;row++){c.fillStyle='rgba(230,200,174,.3)';c.fillRect(ox,oy+row*10,128,1); for(let k=0;k<6;k++)c.fillRect(ox+k*25+(row%2)*12,oy+row*10,1,10);}}
        const x=ox+offset,y=oy+(glass?4:18),ww=128-offset*2,hh=glass?117:75;
        c.fillStyle='#5a6462';c.fillRect(x-2,y-2,ww+4,hh+4);
        const gr=c.createLinearGradient(x,y,x+ww*.10,y+hh);gr.addColorStop(0,a[1]);gr.addColorStop(.88,a[2]);gr.addColorStop(1,a[2]);
        c.fillStyle=gr;c.fillRect(x,y,ww,hh);
        c.save();c.beginPath();c.rect(x,y,ww,hh);c.clip();
        // Broad reflected sky and understated silhouettes leave curtain-wall grids readable at a distance.
        const glint=c.createLinearGradient(x,y,x+ww,y+hh*.09);
        glint.addColorStop(0,'rgba(218,235,222,.03)');glint.addColorStop(.36,'rgba(212,234,226,.13)');glint.addColorStop(.69,'rgba(185,218,215,.05)');glint.addColorStop(1,'rgba(180,215,209,0)');
        c.fillStyle=glint;c.fillRect(x,y,ww,hh);
        c.fillStyle='rgba(41,71,78,.15)';
        for(let k=0;k<4;k++){const rise=hh*(.10+.09*Math.sin((i*4+k)*1.37+j*.42));c.fillRect(x+k*ww/4,y+hh-rise,ww/4+.5,rise);}
        c.fillStyle='rgba(36,55,62,.21)';c.fillRect(x,y,ww,4);
        if(glass&&(i+j)%3===0){c.fillStyle='rgba(195,206,189,.18)';c.fillRect(x,y,ww,hh*.24);for(let yy=3;yy<hh*.23;yy+=5){c.fillStyle='rgba(81,99,95,.16)';c.fillRect(x,y+yy,ww,1);}}
        if(!glass&&(i+j)%2===0){c.fillStyle='rgba(227,214,176,.65)';c.fillRect(x,y,ww,10+j*17);for(let sh=2;sh<10+j*17;sh+=4){c.fillStyle='rgba(81,86,76,.3)';c.fillRect(x,y+sh,ww,1);}}
        c.restore();c.fillStyle=glass?'#597681':'#c0c1af';c.fillRect(x+ww/2-1.5,y,3,hh);c.fillRect(x,y+hh*.68,ww,2.5);
        c.fillStyle='rgba(40,50,48,.2)';c.fillRect(ox,oy+122,128,6);
        if(!glass){c.fillStyle='#e9d8bd';c.fillRect(x-6,y+hh,ww+12,4);c.fillStyle='rgba(81,75,64,.33)';c.fillRect(x-4,y+hh+4,ww+9,4);}
      }grain(c,w,h,4500,.10);
    },true));
    dayGlass.push(mat);return mat;
  }
    // Tiles are cropped once from the embedded sheet. Existing print atlases are
  // composited in Canvas2D, so their ink and wear need only one texture lookup.
  const finishSheet=document.getElementById('storefront-finishes');
  const finishSlots={brick:0,plaster:1,walnut:2,stone:3,parquet:4,concrete:5,cloth:6,metal:7};
  function paintFinish(c,name,x,y,w,h){
    const slot=finishSlots[name];
    c.drawImage(finishSheet,(slot%4)*512,Math.floor(slot/4)*512,512,512,x,y,w,h);
  }
  function finishMap(name){
    return canvas(512,512,(c,w,h)=>paintFinish(c,name,0,0,w,h),true);
  }
  // These finishes use one material per surface type, shared across rooms.
  // UVs on boxes follow the local joinery, even for rotated doors and desks.
  function joineryMaterial(name,w,h){
    const map=finishMap(name);
    const mat=name==='metal'
      ?new T.MeshPhongMaterial({map,vertexColors:true,specular:0x928576,shininess:38})
      :textured(map);
    mat.userData.boardSize=[w,h];return mat;
  }
  const walnutFinish=joineryMaterial('walnut',1.8,.82);
  const stoneFinish=joineryMaterial('stone',3.4,2.15);
  const metalFinish=joineryMaterial('metal',1.6,.74);
  const clothFinish=textured(finishMap('cloth'),{side:T.DoubleSide});

    // The baked city shell shares a single texture lookup. Only broad pieces of
  // architecture have non-constant UVs. Painted rails and tiny fittings keep
  // their baked enamel tint and bypass the texture fetch.
  const plasterTexture=finishMap('plaster');
  surface.map=plasterTexture;
  // Trim and fittings use a constant UV at the white seam of the plaster map.
  // Their color is entirely in the baked vertex tint.
  surface.customProgramCacheKey=()=> 'city-plaster-and-painted-metal';
  surface.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
      'if(any(notEqual(vUv,vec2(0.)))){\n#include <map_fragment>\n}');
  };
  function shellUV(buffer,norm,p){
    // Vertical surfaces keep gravity-oriented trowel marks on every elevation.
    if(Math.abs(norm.y)>.65)buffer.uv.push(p.x*.37,p.z*.37);
    else buffer.uv.push((Math.abs(norm.z)>.65?p.x:p.z)*.37,p.y*.37);
  }

  // Keep the module and floor dimensions of the existing blocks. Four different
  // inhabited window bays share each repeat: fabric, partial blinds, clear
  // glazing and a dark room with a visible soffit and reflected neighbors.
  function finishWindowSheet(material,style){
    const source=material.map.image,glass=style===3;
    const replacement=canvas(512,512,(ctx,w,h)=>{
      ctx.drawImage(source,0,0,w,h);
      const fill=(x,y,ww,hh,col)=>{ctx.fillStyle=col;ctx.fillRect(x,y,ww,hh);};
      const poly=(pts,col)=>{ctx.fillStyle=col;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fill();};
      for(let row=0;row<2;row++)for(let col=0;col<2;col++){
        const x=col*256+(glass?6:38),y=row*256+(glass?8:36),ww=glass?244:180,hh=glass?234:150;
        const id=row*2+col,front=x+4,top=y+4,planner=(id+2*style)%4;
        ctx.save();ctx.beginPath();ctx.rect(x-1,y-1,ww+2,hh+2);ctx.clip();
        const g=ctx.createLinearGradient(0,y,0,y+hh);
        g.addColorStop(0,glass?'#7295a2':'#516467');g.addColorStop(.47,glass?'#92aab0':'#84938b');
        g.addColorStop(.57,glass?'#536c74':'#4d5c59');g.addColorStop(1,glass?'#486573':'#66736c');ctx.fillStyle=g;ctx.fillRect(x,y,ww,hh);
        // Adjacent windows reflect the same street on a continuous horizon.
        for(let k=0;k<8;k++){
          const a=(k+id*7+style)*2.31,roof=hh*(.47+.13*Math.sin(a)+.05*Math.cos(a*.63)),bx=x+k*ww/8;
          const bw=ww/8+1;
          fill(bx,y+roof,bw,hh-roof,k%3?'rgba(35,53,61,.39)':'rgba(64,75,68,.45)');
          for(let sy=y+roof+5;sy<y+hh;sy+=13)fill(bx+2,sy,bw-5,1.3,'rgba(174,182,161,.25)');
        }
        // Recessed, perspectival sill and ceiling. At grazing angles real geometry
        // supplies the cap shadow; painted returns preserve it on the distant LOD.
        poly([[x,y],[x+ww,y],[x+ww-11,y+12],[x+13,y+12]],'rgba(25,32,34,.53)');
        poly([[x,y],[x+11,y+12],[x+11,y+hh-12],[x,y+hh]],'rgba(33,43,41,.46)');
        poly([[x,y+hh],[x+11,y+hh-10],[x+ww-7,y+hh-10],[x+ww,y+hh]],'rgba(201,195,169,.34)');
        if(planner===0||glass&&planner===2){
          const curtain=planner===0?.61:.33,height=hh*curtain;
          const blind=ctx.createLinearGradient(x,0,x+ww,0);
          blind.addColorStop(0,'rgba(113,111,95,.92)');blind.addColorStop(.7,'rgba(191,187,161,.91)');blind.addColorStop(1,'rgba(143,141,124,.9)');
          ctx.fillStyle=blind;ctx.fillRect(front,top,ww-8,height);
          for(let s=top+3;s<top+height;s+=5){fill(front,s,ww-8,1.4,'rgba(42,50,48,.4)');fill(front,s+1.6,ww-8,.8,'rgba(231,229,201,.51)');}
          fill(x+ww*.82,top,1.3,height+9,'rgba(67,77,69,.65)');
        }else if(!glass&&planner===1){
          for(const side of [0,1]){
            const start=x+(side?ww*.69:0),span=ww*(side?.31:.22);
            for(let s=0;s<span;s+=2){const k=Math.floor(149+24*Math.cos(s*.48));fill(start+s,y+4,2,hh-10,'rgb('+[k+4,k,k-11].join(',')+')');}
          }
        }else if(!glass&&planner===2){
          fill(front+ww*.56,y+hh*.65,ww*.37,hh*.26,'rgba(55,48,37,.55)');
          fill(front+ww*.62,y+hh*.47,2,hh*.22,'#655d4c');
          poly([[x+ww*.58,y+hh*.48],[x+ww*.67,y+hh*.48],[x+ww*.70,y+hh*.57],[x+ww*.55,y+hh*.57]],'#b8a888');
        }
        const metal=glass?'#52656b':'#747c74',lit=glass?'#99a9a7':'#c0c1af';
        for(const u of [x+1,x+ww*.51,x+ww-3]){
          fill(u,top,3,hh-3,metal);fill(u,top,.9,hh-3,lit);fill(u+3,top,2,hh-3,'rgba(26,40,41,.39)');
        }
        fill(x+2,y+hh*.68,ww-4,4,metal);fill(x+2,y+hh*.68,ww-4,1.1,lit);
        ctx.restore();
        if(!glass){
          fill(x-8,y+hh+5,ww+16,3,'#a3a097');
          const shade=ctx.createLinearGradient(0,y+hh+8,0,y+hh+22);shade.addColorStop(0,'rgba(71,65,56,.37)');shade.addColorStop(1,'rgba(71,65,56,0)');
          ctx.fillStyle=shade;ctx.fillRect(x-5,y+hh+8,ww+13,14);
        }
      }
    },true);
    material.map.dispose();material.map=replacement;
  }
  function facadeReturns(x,z,width,depth,top,style,base){
    const outwardZ=(z<0?1:-1),front=frame(x,z+outwardZ*depth*.5,outwardZ===1?0:Math.PI);
    const outwardX=(x<0?1:-1),side=frame(x+outwardX*width*.5,z,outwardX*Math.PI/2);
    for(const [f,span] of [[front,width],[side,depth]]){
      const tiles=Math.max(1,Math.round(span/(style===3?5.3:7.1)));
      const floors=Math.max(1,Math.round((top-base)/6.5*2)),rise=(top-base)/floors;
      for(let k=0;k<floors;k++){
        const sill=base+rise*(k+(style===3?.055:.273));
        if(style===3){f.b(0,sill,.085,span+.07,.095,.24,0x869797);continue;}
        for(let bay=0;bay<tiles*2;bay++){
          const pitch=span/(tiles*2),u=(bay+.5)*pitch-span/2;
          f.b(u,sill,.100,pitch*.76,.092,.252,style===5?0xbcaaa0:0xc7bfaa);
        }
      }
      if(style===3)for(let i=1;i<tiles*2;i++){
        f.b(i*span/(tiles*2)-span/2,(base+top)*.5,.051,.054,top-base,.14,0x778e95);
      }
    }
  }

  function finishMotorCourt(){
    const f=frame(16.72,25.7,-Math.PI/2),sand=0xdfc49d,deep=0x435750;
    const rooms=[];
    for(let i=0;i<5;i++)for(let j=0;j<2;j++)rooms.push({u:-9.8+i*4.9,base:j*3.42,i,j});
    for(const {u,base,i,j} of rooms){
      // Door reveals, lintel, room-number medallion, lockset and glazed openings.
      f.b(u,base+1.53,.181,1.18,2.77,.12,0x9e9580);
      f.b(u,base+1.50,.25,1.01,2.57,.055,i%3?0x49786d:0x568175);
      f.b(u,base+1.52,.284,.84,2.39,.025,0x638776);
      f.b(u,base+.89,.302,.66,.82,.015,0x526e60);
      f.b(u,base+1.90,.302,.66,.89,.015,0x527369);
      f.b(u+.351,base+1.27,.32,.091,.23,.037,0xbfb797);
      f.b(u+.315,base+1.31,.345,.127,.033,.057,0xc4bd9f);
      f.b(u+.78,base+2.08,.125,.43,.25,.085,deep);
      buildingCard(f,u+.78,base+2.08,.171,.411,.234,[i*100,j*60,(i+1)*100,(j+1)*60]);
      const center=u+1.72,y=base+1.73;
      f.b(center,y,.164,1.91,1.47,.20,0xb2b29d);
      const section=128+((i+j)%3)*128;
      buildingCard(f,center,y,.276,1.74,1.32,[0,section,500,section+124]);
      f.b(center,y-.79,.209,2.01,.10,.43,sand);
      f.b(center,y+.79,.17,2.00,.10,.34,0xd7c3a5);
      if(i%2===j){
        f.b(center,base+.72,.215,.93,.35,.37,0xaaa997);
        for(let n=0;n<5;n++)f.b(center,base+.59+n*.052,.407,.84,.024,.036,0x586660);
      }
      f.b(u-.78,base+2.14,.146,.185,.355,.19,0x51635b);
      f.b(u-.78,base+2.13,.25,.14,.22,.07,0xe9d5a9);
    }
    // A shallow second-floor gallery has physical columns, joists and shade.
    for(const u of [-11.95,-4.86,4.95,12.1]){
      f.b(u,1.76,1.62,.19,3.22,.21,0x7d9184);f.b(u,.35,1.62,.29,.43,.31,0xb5b4a0);
      f.b(u,5.19,1.62,.115,3.22,.14,0x93a397);
    }
    f.b(0,6.95,.90,25.52,.18,2.04,0xd0bf9e);f.b(0,6.82,1.85,25.48,.17,.15,0x8c9e8d);
    f.b(0,3.48,1.62,25.4,.28,.26,0x9eae99);
    for(const u of [-8.8,-2.42,3.90,9.86])for(const base of [3.44,6.82])
      f.b(u,base-.045,.96,.12,.11,1.69,0x988e79);
    buildingCard(f,.26,7.22,.075,3.01,.53,[768,526,1021,662]);
    // A compact service stair at the alley end connects both exterior galleries.
    for(let step=0;step<19;step++){
      const y=.25+step*.18,v=.1+step*.18;
      f.b(12.78,y,v,1.14,.105,.26,0x9c9b8c);
    }
    for(const u of [12.24,13.31]){
      const a=f.pt(u,.10),b=f.pt(u,3.35);
      line(a[0],.22,a[1],b[0],3.48,b[1],.06,0x677870);
      line(a[0],1.07,a[1],b[0],4.33,b[1],.043,0x82988c);
      for(const k of [0,6,12,18])f.b(u,.68+k*.18,.1+k*.18,.04,.89,.04,0x718a7d);
    }
    f.b(12.15,3.56,2.37,2.42,.14,2.27,0xb7ae96);
  }
  // A single local print sheet holds small facade cards, mineral-block wall,
  // motel glazing and sales posters. It introduces no network or font dependency.
  const buildingPaper=textured(canvas(1024,1024,(c)=>{
    const rect=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h);};
    const txt=(word,x,y,size,color,maxWidth,weight=700,font='Arial, sans-serif')=>{
      c.fillStyle=color;c.font=weight+' '+size+'px '+font;c.textAlign='center';c.textBaseline='middle';c.fillText(word,x,y,maxWidth);
    };
    for(let j=0;j<2;j++)for(let i=0;i<5;i++){
      const x=i*100,y=j*60;
      rect(x,y,100,60,'#2f4a40');rect(x+3,y+3,94,54,'#bfae88');rect(x+5,y+5,90,50,'#42594c');
      txt((j+1)+'0'+(i+1),x+50,y+31,38,'#ffeccb',85,600,'Georgia');
    }
    for(let j=0;j<3;j++){
      const y=128+j*128,b=.19+j*.17;
      const g=c.createLinearGradient(0,y,0,y+124);g.addColorStop(0,'#97ada9');g.addColorStop(.51,'#667e80');g.addColorStop(.52,'#576661');g.addColorStop(1,'#677165');
      c.fillStyle=g;c.fillRect(0,y,500,124);
      for(let i=0;i<13;i++){const x=i*43,roof=y+56+Math.cos(i*6.1+j)*9;
        rect(x,roof,43,122+y-roof,'rgba(24,47,53,.37)');rect(x+4,roof+9,33,2,'rgba(148,168,155,.39)');
      }
      const height=Math.round(110*b);rect(4,y+4,491,height,'#c8c5ab');
      for(let sy=0;sy<height;sy+=4.2){rect(4,y+4+sy,491,1.4,'#8a9184');rect(4,y+6+sy,491,.75,'#eee1c2');}
      for(let i=0;i<500;i+=3){
        if(i>72&&i<447)continue;
        const col=Math.round(141+18*Math.cos(i*.31));rect(i,y+4,3,117,'rgba('+[col+10,col+9,col-3,.72]+')');
      }
      for(const x of [2,249,495]){rect(x,y+1,4,123,'#506260');rect(x,y+1,1.1,123,'#c8c6ac');}
      rect(1,y+88,497,3.4,'#7d8b81');rect(1,y+121,497,3,'#485a50');
    }
    // A continuous CMU face with struck joints and slight block-to-block value changes.
    for(let row=0;row<14;row++){
      for(let col=-1;col<9;col++){
        const x=512+col*64+(row%2)*32,y=row*32,variation=(row*47+col*61)%9;
        c.save();c.beginPath();c.rect(512,0,512,448);c.clip();
        rect(x,y,64,32,'rgb('+[201+variation,197+variation,180+variation].join(',')+')');
        rect(x,y,64,1.6,'#979889');rect(x,y,1.25,32,'#a2a295');rect(x+1.5,y+2.3,61,.8,'#dbd8c5');c.restore();
      }
    }
    let local=1913;const r=()=>((local=(Math.imul(local,1664525)+1013904223)>>>0)/4294967296);
    for(let k=0;k<9800;k++){const x=513+r()*509,y=1+r()*446;rect(x,y,1.2+r(),1,r()<.5?'rgba(79,78,70,.1)':'rgba(243,237,203,.21)');}
    c.save();c.globalCompositeOperation='multiply';c.globalAlpha=.66;
    paintFinish(c,'plaster',512,0,512,448);c.restore();
    const posters=[
      ['CITRUS','89¢','SWEET VALENCIA ORANGES','#e1c55b','#376747','#e48b37'],
      ['COLD BREW','$2.49','FRESH COFFEE  /  ON ICE','#d5c6a5','#53392e','#884f34'],
      ['PALM VISTA','WATER','COLD FROM THE COOLER','#b9d8d1','#24585e','#6da7b2']
    ];
    for(let i=0;i<posters.length;i++){
      const [name,price,sub,paper,ink,art]=posters[i],x=i*256,y=526;
      rect(x,y,256,318,ink);rect(x+5,y+5,246,308,paper);rect(x+11,y+11,234,26,ink);
      txt('24/7  •  WEEKLY SPECIAL',x+128,y+24,15,'#f8e6c5',212);
      txt(name,x+128,y+67,34,ink,223,900,'Georgia');
      if(i===0){
        for(const [xx,yy,sz] of [[89,164,42],[157,155,48],[138,190,41]]){
          const g=c.createRadialGradient(x+xx-10,y+yy-17,2,x+xx,y+yy,sz);
          g.addColorStop(0,'#ffbf54');g.addColorStop(.64,art);g.addColorStop(1,'#c87531');
          c.fillStyle=g;c.beginPath();c.arc(x+xx,y+yy,sz,0,TAU);c.fill();
          c.fillStyle='#486d42';c.beginPath();c.ellipse(x+xx+11,y+yy-sz*.85,18,5,-.48,0,TAU);c.fill();
        }
      }else{
        const edge=i===1?'#58382d':'#387681';rect(x+89,y+103,76,99,edge);
        rect(x+94,y+110,65,86,art);rect(x+94,y+147,65,24,'#eee2c7');
        txt(i===1?'COFFEE':'VISTA',x+126,y+160,15,ink,62);
        rect(x+85,y+96,84,10,'#827863');rect(x+90,y+91,74,6,'#eee5cb');
      }
      txt(price,x+127,y+251,53,ink,222,900);txt(sub,x+128,y+294,13,ink,215);
    }
    rect(768,526,253,136,'#1e3f39');rect(774,532,241,124,'#d2bc89');
    rect(779,537,231,114,'#34594c');txt('PALM COURTS',894,576,22,'#eadbb8',211,600,'Georgia');
    txt('MOTOR LODGE',894,612,15,'#e6d5ab',197);
    rect(768,676,250,110,'#e3d7b7');rect(772,680,242,24,'#416858');
    txt('CUSTOMER ENTRANCE',894,693,15,'#fbefd2',220);txt('OPEN 24 HOURS',894,739,25,'#3e5547',219);
  }));
  function buildingCard(f,u,y,v,w,h,rect,tint=0xffffff){
    const [x0,y0,x1,y1]=rect,lower=1-(y1-.7)/1024,upper=1-(y0+.7)/1024,left=(x0+.7)/1024,right=(x1-.7)/1024;
    const a=f.pt(u-w/2,v),b=f.pt(u+w/2,v);
    quad([[a[0],y-h/2,a[1]],[b[0],y-h/2,b[1]],[b[0],y+h/2,b[1]],[a[0],y+h/2,a[1]]],buildingPaper,tint,[left,lower,right,lower,right,upper,left,upper]);
  }
  function blockCladding(f,u,y,v,width,height,warm=0xffffff){
    const bays=Math.max(1,Math.round(width/4.8)),tiers=Math.max(1,Math.round(height/3.4));
    const span=width/bays,rise=height/tiers;
    for(let j=0;j<tiers;j++)for(let i=0;i<bays;i++)
      buildingCard(f,u+(i+.5-bays*.5)*span,y+(j+.5-tiers*.5)*rise,v,span,rise,[512,0,1024,448],warm);
  }
  function finishCornerMarket(f){
    // Flyers sit on the two fixed window bays. The public entry remains clear.
    for(const [u,y,ix,w] of [[6.72,1.5,0,.74],[5.88,1.54,1,.64],[-6.98,1.51,2,.67]]){
      f.b(u,y,.068,w+.046,w*1.26+.046,.019,0xddd6b9);
      buildingCard(f,u,y,.083,w,w*1.26,[ix*256,526,ix*256+256,844]);
      for(const s of [-1,1])f.b(u+s*w*.38,y+w*.63,.092,.105,.036,.009,0xd8d2b3);
    }
    buildingCard(f,-5.92,2.12,.083,.68,.31,[768,676,1018,786]);
    // Rain cap and brackets stand off the fascia and cast a slim contact shadow.
    for(const u of [-7.16,-3.3,.55,4.18,7.18]){
      const a=f.pt(u,.11),b=f.pt(u,.99);
      line(a[0],2.90,a[1],b[0],3.12,b[1],.029,0x7f816e);
    }
    f.b(0,4.37,.18,15.65,.074,.40,0xb5aa8e);
    f.b(2.1,.26,.115,10.83,.029,.11,0x836e5d);
  }
  function ceilingFinish(f,mid,v,width,depth,height){
    // One repeated mineral-fiber tile for office and retail interiors. Each
    // panel gets a real aluminum T-grid reveal in its diffuse texels. Slightly
    // different lay-in shades and occasional vents break the ceiling rhythm.
    const a=f.pt(mid-width/2,v-depth/2),b=f.pt(mid+width/2,v-depth/2);
    const c=f.pt(mid+width/2,v+depth/2),d=f.pt(mid-width/2,v+depth/2);
    quad([[d[0],height,d[1]],[a[0],height,a[1]],[b[0],height,b[1]],[c[0],height,c[1]]],
      acousticCeiling,0xffffff,[0,0,0,depth/1.22,width/2.44,depth/1.22,width/2.44,0]);
    for(const u of [mid-width*.27,mid+width*.37]){
      f.b(u,height-.015,v-.92,.79,.032,.39,0xb5b0a1);
      for(let i=0;i<7;i++)f.b(u,height-.032,v-1.061+i*.046,.72,.012,.019,0x767b70);
    }
  }
  const acousticCeiling=textured(canvas(512,256,(ctx,w,h)=>{
    let n=167;const next=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
    for(let j=0;j<2;j++)for(let i=0;i<2;i++){
      const x=i*256,y=j*128;const grey=192+Math.round(next()*9);
      ctx.fillStyle='rgb('+[grey+5,grey+4,grey-5]+')';ctx.fillRect(x,y,256,128);
      ctx.fillStyle='#a4a69c';ctx.fillRect(x,y,256,2);ctx.fillRect(x,y,1.5,128);
      ctx.fillStyle='#d8d6c5';ctx.fillRect(x+2,y+2,254,1);ctx.fillRect(x+1.5,y+2,1,126);
      for(let q=0;q<2100;q++){
        const px=x+4+next()*250,py=y+3+next()*122;
        ctx.fillStyle=q%5?'rgba(89,89,77,.11)':'rgba(240,237,215,.27)';
        ctx.fillRect(px,py,.6+next()*1.2,.4+next());
      }
    }
  },true));
  function finishSunsetShops(f,w,h,type){
    // Three tenancies share a wall line but retain three different conversion
    // histories: glazed record loft, Spanish-tile grill, and a board workshop.
    if(type===4){
      f.b(-.35,h+.97,-2.83,w-.58,1.88,4.65,0xbca185);
      const loft=boardReturn(f,-.35,-.46,0);
      for(let i=0;i<4;i++){
        const u=(i-1.5)*2.35,rect=loft.pt(u,.04);
        loft.b(u,h+.90,0,2.27,1.54,.10,0x685e50);
        panel(rect[0],h+.93,rect[1],2.15,1.34,loft.yaw,upperGlazing);
        loft.b(u,h+.91,.063,.047,1.38,.075,0xb5a688);
        loft.b(u,h+1.15,.062,2.13,.046,.07,0x8c8a75);
        loft.b(u,h+.21,.17,2.33,.11,.42,0xd1bea0);
      }
      loft.b(0,h+1.91,.08,w-.22,.20,.64,0x7e796a);
      for(const uv of [-4.28,4.28])for(const s of [0,.2,.4]){
        loft.b(uv,h+1.91+s,-.04,1.21-s*1.55,.17,.55,0xc1a47e);
      }
      f.b(-w*.475,2.25,.068,.21,4.22,.39,0x835940);
      for(const y of [.38,.51,.64])f.b(-w*.475,y,.235,.29,.055,.16,0xd0a376);
    }else if(type===5){
      const roof=boardReturn(f,.54,-.62,0);
      const pts=(x,y,v)=>{const q=roof.pt(x,v);return [q[0],y,q[1]];};
      // A low clay-tiled lean-to with overlapping barrel ridges. The eave
      // projects in front of the parapet, and the chimney is tied into it.
      quad([pts(-w*.47,h+.07,.66),pts(w*.47,h+.07,.66),
        pts(w*.47,h+1.25,-2.63),pts(-w*.47,h+1.25,-2.63)],surface,0xb16f4e);
      const count=Math.floor(w/.30);
      for(let i=0;i<count;i++){
        const u=-w*.47+(i+.5)*w*.94/count;
        const a=pts(u,h+.10,.65),b=pts(u,h+1.28,-2.61);
        line(...a,...b,.072,[0xa75e40,0xbf7b52,0xc8885b,0xae6543][i%4]);
      }
      roof.b(0,h-.004,.60,w*.95,.15,.32,0x88654d);
      f.b(2.67,h+1.16,-4.14,.87,2.21,1.02,0xc89773);
      f.b(2.67,h+2.26,-4.14,1.08,.17,1.21,0x9a705a);
      for(const x of [2.48,2.84]){const p=f.pt(x,-4.14);cyl(p[0],h+2.53,p[1],.118,.44,0x966e55);}
      for(const u of [-w*.468,w*.468])f.b(u,1.44,.17,.30,2.53,.30,0xd5b78d);
      for(const [u,v] of [[-2.96,1.86],[1.91,1.86]]){
        const q=f.pt(u,v);
        cyl(q[0],1.087,q[1],.10,.082,0xae7654);
        for(let k=0;k<3;k++){
          const a=f.pt(u+(k-1)*.036,v+.025*k);
          append(ellipt,surface,0x6e8364,a[0],1.20,a[1],.084,.114,.046,.18,.7*k,.32*k-.3);
        }
      }
    }else if(type===6){
      const top=h+.18;
      f.b(0,top,-.97,w-.23,.26,2.11,0x738c87);
      f.b(0,h+.86,-2.07,w-1.27,1.41,1.84,0xb1afa0);
      const north=boardReturn(f,.04,-1.123,0);
      for(let j=0;j<5;j++){
        const bay=(w-1.44)/5,u=(j-2)*bay,p=north.pt(u,.036);
        panel(p[0],h+.88,p[1],bay-.12,.99,north.yaw,upperGlazing);
        north.b(u,h+.69,.065,bay-.09,.03,.054,0x788e83);
      }
      north.b(0,h+1.57,.085,w-1.10,.17,.43,0x738b81);
    }
    const base=type===5?0x9e6b4c:type===4?0x665e4b:0x587c78;
    if(type>=4&&type<=6){
      for(const [u,span] of [[-w*.21,w*.54],[w*.24,w*.24]]){
        // Enamel kick panels with contrasting rails below the display glazing.
        f.b(u,.41,.079,span,.46,.055,base);
        f.b(u,.62,.11,span,.033,.075,0xcbc0a2);
        const n=Math.max(1,Math.round(span/.64));for(let i=0;i<n;i++)f.b(u+(i+.5-n/2)*span/n,.415,.114,.020,.389,.017,0xac9b79);
      }
    }
  }
  function villaIronwork(f){
    // A recessed, grilled bay with a sunhood, solid sandstone reveals and a
    // pair of framed wooden shutters breaks the long garage wing at eye level.
    const u=7.21,y=2.17;
    f.b(u,y,.18,3.74,1.88,.13,0x9c9277);
    f.b(u,y,.248,3.55,1.69,.10,0x4d5b50);
    buildingCard(f,u,y,.304,3.41,1.59,[0,256,500,380],0xd2dac7);
    for(const side of [-1,1]){
      const x=u+side*2.17;
      f.b(x,y,.216,.61,1.91,.15,0x597267);
      for(let i=0;i<14;i++)f.b(x,y-.81+i*.128,.307,.50,.05,.065,0x849381);
      for(const dx of [-.28,.28])f.b(x+dx,y,.299,.045,1.88,.05,0x607564);
    }
    f.b(u,y-.97,.29,4.10,.15,.54,0xd6be98);
    f.b(u,y+1.02,.30,4.32,.18,.64,0xd9c19d);
    for(const s of [-1,1])f.b(u+s*1.67,y+.88,.277,.21,.20,.41,0xb8a082);
    const rail=0x48584a;
    for(let i=0;i<13;i++){
      const x=u+(i-6)*.24;
      f.b(x,y-.12,.421,.03,1.32,.036,rail);
      if(i%3===0)f.b(x,y+.49,.421,.069,.087,.065,rail);
    }
    for(const yy of [y-.69,y+.37])f.b(u,yy,.421,3.47,.043,.064,rail);
    for(const x of [-11.12,-3.62,3.59,11.18]){
      f.b(x,1.82,.152,.33,3.38,.35,0xd7bfa1);
      f.b(x,.40,.175,.44,.43,.41,0xbba98a);
      f.b(x,3.45,.198,.49,.125,.46,0xd8c6a5);
    }
    // Low rail inside the open terrace, behind its original parapet.
    for(const [center,w] of [[-6.25,7.37],[5.35,5.78]]){
      f.b(center,5.49,-.61,w,.052,.068,rail);
      f.b(center,5.14,-.61,w,.033,.055,rail);
      for(let i=0,n=Math.ceil(w/.43);i<=n;i++)f.b(center+(i/n-.5)*w,5.30,-.61,.029,.43,.032,rail);
    }
    const cypressGeo=new T.SphereGeometry(1,9,7);
    for(const x of [-10.77,11.20]){
      const p=f.pt(x,1.13),y0=.18;
      cyl(p[0],y0+.31,p[1],.38,.58,0xa57856);cyl(p[0],y0+.60,p[1],.406,.095,0xba8660);
      cyl(p[0],y0+.80,p[1],.068,.61,0x796e52);
      for(let j=0;j<10;j++){
        const angle=j*2.4,rad=.31*(1-j/13),level=.88+j*.19;
        append(cypressGeo,surface,j%2?0x49644a:0x566d4b,p[0]+Math.cos(angle)*rad*.27,y0+level,p[1]+Math.sin(angle)*rad*.27,rad*(1+(j%3)*.07),.49-j*.022,rad,0,angle);
      }
    }
  }
  // A single lathed bottle replaces two intersecting cylinders at the same shelf
  // positions. A stepped shoulder and a narrower neck distinguish it from cans.
  function bottleProfile(){
    const rings=[[.38,.015],[.48,.05],[.48,.67],[.45,.74],[.255,.85],[.19,.87],[.19,.94],[.22,.95],[.22,1]];
    return new T.LatheGeometry(rings.map(([r,y])=>new T.Vector2(r,y)),9);
  }
  const drinksBottle=bottleProfile();
  function productCap(f,u,y,v,w,h,slot){
    const [x,z]=f.pt(u,v);
    append(drinksBottle,surface,slot===1?0x668d84:slot===14?0x815542:0xc78e4c,x,y,z,w,h,w,0,f.yaw);
    append(diskGeo,surface,slot===1?0xb4bfac:0xb6a18b,x,y+h*.985,z,w*.217,h*.05,w*.217,0,f.yaw);
  }
  function cartonTop(f,u,y,v,w,h){
    const p=(x,dy,z)=>{const q=f.pt(u+x,v+z);return [q[0],y+dy,q[1]];};
    const low=h*.86,ww=w*.5,dd=w*.33;
    for(const s of [-1,1]){
      const face=[p(-ww,low,s*dd),p(ww,low,s*dd),p(ww,h,0),p(-ww,h,0)];
      quad(s>0?face:face.reverse(),surface,s>0?0xced4bc:0xabc4c1);
    }
    f.b(u,y+h+.006,v,w,.023,.017,0x69908e);
  }
  function bankingDeskDetails(f,u,z){
    const walnut=0x876c4b,brass=0xae9672;
    for(const side of [-1,1]){
      const returnFace=boardReturn(f,u+side*.975,z,side*Math.PI/2);
      bankPrint(returnFace,0,.74,.002,.74,.73,[0,480,512,736]);
      f.b(u+side*.952,.77,z+.396,.085,.75,.06,walnut);
      f.b(u+side*.956,1.04,z+.430,.077,.062,.026,brass);
      f.b(u+side*.956,.44,z+.430,.077,.062,.026,brass);
    }
    f.b(u+.65,1.312,z+.24,.30,.06,.23,0x867857);
    f.b(u+.65,1.355,z+.24,.245,.033,.19,0xd5c9ad);
    f.b(u+.65,1.343,z+.351,.305,.103,.025,0xb4a58b);
    for(const du of [-.115,.115])f.b(u+.65+du,1.369,z+.17,.023,.112,.18,brass);
  }

    // The curved sections, scallops and folded seams are baked into the same
  // static batches as the shop. Separate panels leave space for the brackets.
  function canvasAwning(f,width,height,reach,stripe){
    const panels=Math.max(1,Math.round(width/4)), span=width/panels;
    const point=(u,y,v)=>{
      const [x,z]=f.pt(u,v);
      return [x,y,z];
    };
    for(let panelIndex=0;panelIndex<panels;panelIndex++){
      const low=-width/2+span*panelIndex+.035, high=low+span-.07;
      const bands=2*Math.max(2,Math.round(span/.95));
      for(let band=0;band<bands;band++){
        const left=low+(high-low)*band/bands,right=low+(high-low)*(band+1)/bands;
        const tint=band%2?0xefe1ba:stripe;
        for(let slice=0;slice<4;slice++){
          const near=slice/4,far=(slice+1)/4;
          const y=t=>height-.52*t-.11*Math.sin(t*Math.PI);
          quad([point(left,y(near),.1+near*reach),point(left,y(far),.1+far*reach),
                point(right,y(far),.1+far*reach),point(right,y(near),.1+near*reach)],
            clothFinish,tint,[left,near,left,far,right,far,right,near]);
        }
        // A double-sided hem and underside remain visible when viewed from the door.
        for(let j=0;j<4;j++){
          const a=j/4,b=(j+1)/4,u=left+(right-left)*a,v=left+(right-left)*b;
          const top=height-.52,hem=t=>top-.10-.095*Math.sin(Math.PI*t);
          quad([point(u,hem(a),reach+.104),point(v,hem(b),reach+.104),
                point(v,top,reach+.104),point(u,top,reach+.104)],clothFinish,tint,[a,0,b,0,b,.29,a,.29]);
        }
      }
      const edge=reach+.07;
      railBetween(f,low,height-.54,edge,high,height-.54,edge,.024,0x55564c);
      for(const u of [low+.09,high-.09]){
        f.b(u,height-.53,.09,.10,.49,.09,0x767467);
        railBetween(f,u,height-.73,.12,u,height-.55,edge,.022,0x62685d);
        railBetween(f,u,height-.35,.12,u,height-.57,reach*.55,.019,0x777a69);
      }
    }
  }
  function bronzeEntryCanopy(f){
    const bronze=0x886f50,edge=0xc3a477;
    f.b(0,3.49,1.17,4.65,.14,2.28,bronze,metalFinish);
    f.b(0,3.48,2.29,4.72,.22,.08,edge,metalFinish);
    f.b(0,3.47,2.34,4.58,.048,.031,0x5b5147);
    for(const u of [-2.29,2.29]){
      f.b(u,3.48,1.16,.09,.22,2.27,edge,metalFinish);
      f.b(u*.88,3.83,.13,.14,.20,.13,0x695d4c);
      railBetween(f,u*.88,3.89,.16,u*.88,3.59,2.10,.027,0xb49872);
    }
    for(let i=-7;i<=7;i++)f.b(i*.295,3.394,1.17,.047,.047,2.12,0x564c41);
    for(const u of [-1.33,1.33]){
      f.b(u,3.365,1.34,.40,.061,.30,0x524d41);
      f.b(u,3.329,1.34,.32,.023,.23,0xffe3b1,branchLight);
    }
  }

    // Shared artwork for permanent architectural surfaces, cropped in normalized
  // quadrant coordinates so every display uses the same mipmapped material.
  const localScenePrint=textured(canvas(1024,1024,c=>{
    c.drawImage(document.getElementById('district-prints'),0,0,1024,1024);
  }));
  function scenePrint(f,u,y,v,w,h,tile,x0=0,y0=0,x1=1,y1=1){
    const inset=.0014,x=(tile%2)/2,t=1-Math.floor(tile/2)/2;
    const l=x+x0*.5+inset,r=x+x1*.5-inset,b=t-y1*.5+inset,top=t-y0*.5-inset;
    const a=f.pt(u-w/2,v),d=f.pt(u+w/2,v);
    quad([[a[0],y-h/2,a[1]],[d[0],y-h/2,d[1]],[d[0],y+h/2,d[1]],[a[0],y+h/2,a[1]]],
      localScenePrint,0xffffff,[l,b,r,b,r,top,l,top]);
  }
  function railBetween(f,u,y,v,U,Y,Vv,r,tint){
    const a=f.pt(u,v),b=f.pt(U,Vv);
    line(a[0],y,a[1],b[0],Y,b[1],r,tint);
  }
  function mesaWaterTank(f,h){
    // Four splayed roof supports and a riveted redwood tank mark the old packing loft.
    const u=-1.55,v=-4.45,base=h+2.03,deck=base+2.18,rad=1.39;
    const p=f.pt(u,v);
    const iron=0x4f5752,galvanized=0x90988c;
    for(const a of [-1,1])for(const b of [-1,1]){
      railBetween(f,u+a*1.38,base,v+b*1.38,u+a*.88,deck,v+b*.88,.088,iron);
      railBetween(f,u+a*1.27,base+.28,v+b*1.27,u-a*.90,deck-.14,v+b*.90,.030,galvanized);
    }
    f.b(u,deck-.05,v,3.28,.14,3.22,iron);
    const sides=24,point=(i,y,r)=>[p[0]+r*Math.cos(i*TAU/sides),y,p[1]+r*Math.sin(i*TAU/sides)];
    for(let i=0;i<sides;i++){
      const next=i+1,wood=[0xa07d57,0x9a7854,0xb19065,0x9e8061,0xab8c69][i%5];
      quad([point(i,deck,rad),point(i,deck+2.2,rad*.98),point(next,deck+2.2,rad*.98),point(next,deck,rad)],walnutFinish,wood,[i/4,0,i/4,1,(i+1)/4,1,(i+1)/4,0]);
      for(const h of [.14,.62,1.4,2.11]){
        const r=rad*(1-.02*h/2.2)+.013;
        quad([point(i,deck+h,r),point(i,deck+h+.046,r),point(next,deck+h+.046,r),point(next,deck+h,r)],surface,iron);
      }
    }
    append(new T.ConeGeometry(rad+.19,.67,24),surface,0x717d78,p[0],deck+2.52,p[1],1,1,1);
    cyl(p[0],deck+2.90,p[1],.12,.19,0x697771);
    for(const x of [-.24,.24])railBetween(f,u+x,base,v+rad+.17,u+x,deck+2.45,v+rad+.17,.023,galvanized);
    for(let i=0;i<14;i++)f.b(u,base+.14+i*.32,v+rad+.17,.49,.029,.038,galvanized);
    airVolume(p[0],p[1],rad*2,rad*2,deck,deck+2.55);
  }
  function vinylWindow(f){
    // LP jackets are spaced into the room from the glass. Facing bins and the
    // rear display occupy different planes when seen while driving sideways.
    for(let i=0;i<4;i++){
      const u=-3.68+i*.89;
      f.b(u,1.00,-.52,.82,.51,.41,0x634d39,walnutFinish);
      f.b(u,1.267,-.49,.83,.055,.42,0xa68c67,walnutFinish);
      for(let j=0;j<3;j++)f.b(u+.014*j,1.56+j*.034,-.51-j*.043,.62,.64,.024,0x8b785d);
      scenePrint(f,u,1.56,-.491,.606,.610,1,i/4+.012,.03,(i+1)/4-.012,.316);
      f.b(u,1.283,-.278,.83,.087,.029,0x8d7154,walnutFinish);
    }
    for(let j=0;j<2;j++){
      const u=-3.12+j*2.42;
      f.b(u,1.65,-9.12,2.38,2.25,.26,0x564537,walnutFinish);
      scenePrint(f,u,1.67,-8.975,2.27,2.1,1);
      for(const y of [.64,1.36,2.05,2.73])f.b(u,y,-8.94,2.36,.06,.19,0x8c7254,walnutFinish);
    }
  }
  function paintedReturn(f){
    // The historic advertisement is painted into a plaster recess, with a
    // rain coping and exposed service pipe on the blind side wall.
    f.b(0,2.16,.14,8.41,3.98,.16,0xb9a382);
    f.b(0,4.21,.19,8.58,.18,.38,0xcbac85);
    scenePrint(f,-1.18,2.16,.227,4.43,3.81,0);
    const sign=boardReturn(f,2.37,.23,0);
    sign.sign(0,2.29,.013,2.42,1.10,'packing-history',words('CITRUS CO.','PALM VISTA  /  EST. 1934','#cbb58c','#6b5847','#a27954'));
    for(const u of [-4.02,3.93]){
      f.b(u,2.11,.277,.075,3.80,.075,0x8b8977);
      for(const y of [.65,1.94,3.44])f.b(u,y,.30,.13,.043,.08,0x6f776b);
    }
  }
  function motelPylon(f){
    const sand=0xd9ba8e,teal=0x39766f,copper=0xb06d4e;
    railBetween(f,-2.4,.22,0,-1.55,7.9,0,.15,sand);
    railBetween(f,1.72,.22,0,.62,6.85,0,.13,teal);
    for(const side of [0,Math.PI]){
      const face=boardReturn(f,0,0,side);
      face.b(0,5.78,.13,5.65,1.74,.32,teal);
      face.sign(0,5.78,.299,5.50,1.60,'motor-court-letters',words('M O T E L','PALM COURTS   •   MOTOR LODGE','#427a72','#fff0c5','#d2885c'));
      face.b(.18,4.42,.10,3.24,.68,.24,0xcbaf80);
      face.sign(.18,4.42,.229,3.12,.55,'motor-court-vacancy',words('VACANCY','','#e2d4ad','#994d3a','#bb8e61'));
    }
    const x=-1.56,y=7.77,v=.055;
    for(let i=0;i<12;i++){
      const a=i*TAU/12,r=i%3===0?1.26:i%2?.63:.91;
      railBetween(f,x,y,v,x+r*Math.cos(a),y+r*Math.sin(a),v,.043,copper);
    }
    const o=f.pt(x,v);append(new T.SphereGeometry(.35,16,10),surface,0xd6a548,o[0],y,o[1],1,1,1);
  }
  function tellerArcade(f){
    const bronze=0x977852,limestone=0xd9c8a7;
    // The clock and arched transoms sit over the actual cashier stations. All
    // supports are inside the counter footprints or above pedestrian headroom.
    for(const [u,span] of [[-5.55,4.40],[3.60,1.9]]){
      for(const s of [-1,1]){
        const x=u+s*span*.5;
        f.b(x,2.20,-4.50,.137,1.85,.15,bronze);
        f.b(x,2.76,-4.50,.247,.105,.22,limestone);
      }
      f.b(u,3.28,-4.50,span+.27,.16,.36,limestone);
      f.b(u,3.195,-4.50,span+.34,.055,.41,bronze);
      for(let k=0;k<14;k++){
        const a=k*Math.PI/14,b=(k+1)*Math.PI/14;
        const X=q=>u+Math.cos(q)*span*.5,Y=q=>2.77+Math.sin(q)*.37;
        railBetween(f,X(a),Y(a),-4.50,X(b),Y(b),-4.50,.043,bronze);
        if(k%2===1)f.b(X(a),(Y(a)+3.17)/2,-4.50,.021,3.17-Y(a),.041,0xab916e);
      }
    }
    const p=f.pt(-5.55,-4.37);
    const rim=new T.CylinderGeometry(.33,.33,.075,32);
    append(rim,surface,bronze,p[0],3.18,p[1],1,1,1,0,0,0,new T.Quaternion().setFromUnitVectors(V(0,1,0),V(Math.sin(f.yaw),0,Math.cos(f.yaw))));
    const dial=f.pt(-5.55,-4.295);
    const clock=textured(canvas(128,128,(c,w,h)=>{
      c.fillStyle='#263d37';c.fillRect(0,0,w,h);
      c.fillStyle='#e6d7b6';c.beginPath();c.arc(64,64,59,0,TAU);c.fill();c.translate(64,64);
      for(let k=0;k<60;k++){c.save();c.rotate(k*TAU/60);c.fillStyle='#3e4a40';c.fillRect(k%5?-.8:-1.6,-54,k%5?1.6:3.2,k%5?4:9);c.restore();}
      c.strokeStyle='#34473b';c.lineCap='round';c.lineWidth=5;c.beginPath();c.moveTo(-.866*22,11);c.lineTo(0,0);c.lineTo(0,-36);c.stroke();
    }));panel(dial[0],3.18,dial[1],.55,.55,f.yaw,clock);
    // A three-panel coastal commission with wood returns, thin bronze rails
    // and separate grazing lamps above the work.
    for(let i=0;i<3;i++){
      const u=-8.50+i*1.95;
      f.b(u,1.96,-7.96,1.94,1.74,.13,0x574c3e);
      f.b(u,1.96,-7.884,1.87,1.67,.035,bronze);
      scenePrint(f,u,1.96,-7.855,1.80,1.59,3,i/3,.22,(i+1)/3,.76);
      f.b(u,2.99,-7.81,.78,.065,.20,bronze);
    }
  }
  function marketCanopy(f){
    // Individual slim light boxes give the cooler itself a visible depth above
    // the five doors. Merchandise stays on the existing accessible shelves.
    const x=-3.20;
    f.b(x,2.82,-3.70,6.63,.49,.77,0x426657);
    f.b(x,3.083,-3.69,6.75,.087,.86,0xc6b991);
    f.b(x,2.563,-3.69,6.70,.064,.85,0x7f8671);
    f.sign(x,2.82,-3.301,5.29,.39,'market-cold-case',words('COLD   •   PROVISIONS','PALM VISTA MARKET   /   SINCE 1968','#325a4e','#f4e0a9','#ba8850'));
    for(let i=0;i<5;i++){
      const u=-5.82+i*1.31;
      f.b(u,2.51,-3.43,1.19,.037,.23,0xe9d9a2);
      for(let j=0;j<5;j++){
        const row=j%3,col=(i+j)%2;
        scenePrint(f,u,.57+j*.362+.174,-3.519,1.18,.281,2,.025+col*.46,row/3+.015,.495+col*.46,(row+1)/3-.015);
      }
      f.b(u,.35,-3.328,1.18,.196,.038,0x5c6860);
      for(let j=0;j<5;j++)f.b(u,.292+j*.028,-3.301,1.06,.008,.014,0x394944);
    }
  }
  function storePortals(f,width){
    // Shallow masonry returns, tile piers and a transom give the city-wide
    // neighborhood storefront kit a readable section when seen obliquely.
    for(const side of [-1,1]){
      const x=side*(width/2-.18);
      f.b(x,1.83,.17,.36,3.14,.38,0xb9a78a);
      f.b(x,.51,.27,.44,.63,.40,0x887a66);
      f.b(x,3.17,.29,.48,.135,.44,0xd6c9ac);
    }
    f.b(0,4.59,.145,width+.19,.093,.43,0x8d8470);
    f.b(0,4.65,.18,width+.31,.095,.51,0xd3bea1);
    const door=width*.23;
    for(const s of [-1,1])f.b(door+s*.625,1.57,.220,.076,2.76,.181,0x605f52);
    f.b(door,2.98,.25,1.49,.102,.30,0xc5b998);
    f.b(0,.702,.18,width-.47,.063,.34,0xbfae92);
  }
  function motorLobby(f){
    // Folded roof over the original west gallery. Its bracketed outer edge
    // cantilevers over the walkway, keeping the sidewalk and doors open.
    const xs=[-6.23,-2.63,2.05],top=[4.12,3.39,4.03],vs=[.18,3.84];
    const P=(u,y,v)=>{const [x,z]=f.pt(u,v);return [x,y,z];};
    for(let i=0;i<2;i++){
      const a=xs[i],b=xs[i+1],ya=top[i],yb=top[i+1];
      quad([P(a,ya,vs[1]),P(b,yb,vs[1]),P(b,yb,vs[0]),P(a,ya,vs[0])],surface,0x89998b);
      quad([P(a,ya-.17,vs[0]),P(b,yb-.17,vs[0]),P(b,yb-.17,vs[1]),P(a,ya-.17,vs[1])],surface,0xdac2a0);
      quad([P(a,ya-.17,vs[1]),P(b,yb-.17,vs[1]),P(b,yb,vs[1]),P(a,ya,vs[1])],surface,0x47827a);
      railBetween(f,a,ya-.15,vs[1]+.02,b,yb-.15,vs[1]+.02,.044,0xb59668);
      for(let j=0;j<7;j++){
        const t=(j+.5)/7;f.b(a+(b-a)*t,ya+(yb-ya)*t-.185,2.04,.047,.056,3.58,0x947e61);
      }
    }
    for(const u of [-5.80,1.62]){
      railBetween(f,u,2.46,.20,u,3.67,3.45,.066,0x697e6b);
      const p=f.pt(u,2.52);cyl(p[0],3.56,p[1],.20,.074,0xf7dfab);
    }
    const sign=boardReturn(f,-2.71,2.9,0);
    sign.b(0,3.012,0,2.33,.46,.13,0x956a47);
    sign.sign(0,3.012,.072,2.23,.38,'motor-lobby',words('FRONT DESK','','#466c63','#f7dfb8','#b69871'));
    for(const x of [-.82,.82])sign.b(x,3.28,0,.029,.15,.032,0x8a8067);
  }
  function recordShade(f){
    const left=-4.96,right=2.13,bays=13;
    const point=(u,y,v)=>{const q=f.pt(u,v);return [q[0],y,q[1]];};
    for(let j=0;j<bays;j++){
      const a=left+(right-left)*j/bays,b=left+(right-left)*(j+1)/bays,shade=j%2?0xbe7750:0xae6949;
      quad([point(a,2.78,1.42),point(b,2.78,1.42),point(b,3.19,.15),point(a,3.19,.15)],clothFinish,shade);
      quad([point(a,2.59,1.42),point(b,2.59,1.42),point(b,2.78,1.42),point(a,2.78,1.42)],clothFinish,shade);
      quad([point(a,3.175,.15),point(b,3.175,.15),point(b,2.765,1.42),point(a,2.765,1.42)],clothFinish,0xa06e51);
    }
    for(const u of [left+.14,-1.48,right-.14])railBetween(f,u,2.52,.15,u,2.75,1.41,.033,0x666d62);
    f.b((left+right)/2,2.594,1.425,right-left,.024,.031,0xe3cfab);
  }
  function terracePergola(f){
    const left=-4.97,right=2.82,front=2.87,back=.44,post=0x627065,wood=0x917451;
    // The covered dining area ends before the existing shop entrance. Posts
    // line up with the table ends, leaving the public through-path outside.
    for(const u of [left+.08,right-.08]){
      const q=f.pt(u,front);
      f.b(u,.36,front,.31,.46,.33,0xb58061);
      f.b(u,1.59,front,.12,2.58,.14,post);
      blocks.push({x:q[0],z:q[1],w:.33,d:.33,height:2.96});
      railBetween(f,u,2.30,front,u,2.87,2.26,.052,post);
    }
    f.b((left+right)/2,2.89,front,right-left+.29,.17,.17,wood);
    f.b((left+right)/2,3.00,back,right-left+.29,.16,.18,wood);
    for(let i=0;i<19;i++){
      const u=left+(right-left)*i/18,v=(front+back)/2;
      f.b(u,3.04,v,.112,.16,front-back+.52,i%3===0?0xa7855b:wood);
    }
    const cream=0xd4bb8a;
    for(let k=0;k<10;k++){
      const ua=left+k*(right-left)/10,ub=left+(k+1)*(right-left)/10;
      const height=q=>2.87-.23*Math.sin(Math.PI*q/10);
      railBetween(f,ua,height(k),front-.17,ub,height(k+1),front-.17,.010,0x504e44);
      if(k%2){const q=f.pt(ua,front-.17);cyl(q[0],height(k)-.064,q[1],.037,.12,0x716045);
        append(ellipt,surface,cream,q[0],height(k)-.15,q[1],.059,.083,.059);}
    }
    // A small bougainvillea grows up the west post and onto the first rafters.
    const blooms=textured(canvas(96,96,c=>{
      const dot=(x,y,w,h,a,dye)=>{c.fillStyle=dye;c.beginPath();c.ellipse(x,y,w,h,a,0,TAU);c.fill();};
      for(let n=0;n<54;n++){
        const angle=n*2.39996,r=32*Math.sqrt((n+.5)/54),x=47+r*Math.cos(angle),y=46+r*Math.sin(angle);
        dot(x,y,4+n%4,2+n%3,angle,n%3===0?'#698649':'#426639');
        if(n%3===0){dot(x+2,y+1,4.5,3,angle,'#c46677');dot(x+4,y-2,3.5,2,angle+.8,'#dd8a93');}
      }
    }),{alphaTest:.44,side:T.DoubleSide});
    for(let n=0;n<4;n++){
      const a=n*.83,start=left+.10;
      railBetween(f,start+.08*Math.cos(a),.22,front+.06*Math.sin(a),start+.19*n,2.95,front-.20*n,.034,0x77644b);
      for(let j=0;j<16;j++){
        const t=j/15,u=start+t*(1.35+.35*n),v=front-.27*n+.16*Math.sin(j*2.4+n);
        const y=2.86+.19*Math.sin(Math.PI*t)-.23*Math.cos(j*1.36);
        const q=f.pt(u,v);
        panel(q[0],y,q[1],.56,.43,f.yaw+1.13*n+.76*j,blooms);

      }
    }
  }
  function terrazzoHall(f){
    const terrazzo=textured(canvas(512,512,(c,w,h)=>{
      let state=85123;
      const next=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      paintFinish(c,'stone',0,0,w,h);
      const colors=['#8d8270','#a39881','#dcc9a7','#e6d9bd','#b7a586','#beaf98','#b9a78a'];
      for(let k=0;k<13500;k++){
        const x=next()*w,y=next()*h,r=.42+next()**2*2.5;
        c.fillStyle=colors[k%7];c.beginPath();c.moveTo(x-r,y);
        c.lineTo(x+.12*r,y-1.1*r);c.lineTo(x+r,y-.17*r);c.lineTo(x+.44*r,y+.53*r);c.closePath();c.fill();
      }
    },true));
    const size=footprint(f,0,-8.3,19.79,16.42);
    ground(size.x,size.z,size.w,size.d,.16,terrazzo,size.w/2.6,size.d/2.6);
    for(const s of [-1,1]){
      const u=-.96+s*1.59;
      f.b(u,.166,-4.4,.23,.006,7.70,0x496456);
      f.b(u+s*.146,.167,-4.4,.027,.007,7.70,0xb19a6c);
      for(let i=0;i<6;i++)f.b(u,.17,-1.21-i*1.27,.105,.005,.105,0xb3a079);
    }
    // Tall, fluted reveals frame the existing vault and leave its open width intact.
    for(const u of [-3.39,-.01]){
      f.b(u,1.79,-8.04,.37,3.28,.33,0xb9a682);
      f.b(u,.43,-7.98,.51,.56,.45,0x677565);
      f.b(u,3.32,-7.98,.58,.21,.44,0xc4af8a);
      for(const dx of [-.10,0,.10])f.b(u+dx,1.86,-7.86,.037,2.13,.055,0x91836a);
      f.b(u,3.18,-7.90,.46,.048,.39,0x978463);
    }
  }

  const facades=[0,1,2,3,4,5].map(facadeTex);
  facades.forEach(finishWindowSheet);
  function facadeWalls(x,z,w,d,h,style,start=0){
    const y=(h+start)/2,hh=h-start,mat=facades[style],tile=style===3?5.3:7.1;
    panel(x,y,z+d/2+.012,w,hh,0,mat,0xffffff,Math.max(1,Math.round(w/tile)),Math.max(.5,Math.round(hh/6.5*2)/2));
    panel(x,y,z-d/2-.012,w,hh,Math.PI,mat,0xffffff,Math.max(1,Math.round(w/tile)),Math.max(.5,Math.round(hh/6.5*2)/2));
    for(const s of [-1,1])panel(x+s*(w/2+.012),y,z,d,hh,s*Math.PI/2,mat,0xffffff,Math.max(1,Math.round(d/tile)),Math.max(.5,Math.round(hh/6.5*2)/2));
  }
  function building(x,z,w,d,h,c,style=-1,base=0,collide=true){
    airVolume(x,z,w,d,collide?0:base,h+.26);
    if(collide)blocks.push({x,z,w,d});
    box(x,(base+h)/2,z,w,h-base,d,c);
    if(style>=0)facadeWalls(x,z,w,d,h,style,base);
    if(collide&&style>=0&&w>=10&&d>=7&&Math.abs(x)<100&&Math.abs(z)<100)facadeReturns(x,z,w,d,h,style,base);
    const rim=style===3?0x8b9da5:0xddd2bd;
    box(x,h+.12,z,w+.42,.26,d+.42,rim);
    box(x,h+.27,z,w-.55,.13,d-.55,0x92918a);
    if(w>9&&d>7){
      const vx=x+w*.2,vz=z+d*.15;
      box(vx,h+.8,vz,2.3,1.0,1.5,0xb3b6ac);
      for(let i=0;i<6;i++)box(vx-.88+i*.34,h+1.32,vz,.17,.04,1.1,0x596b6a);
      cyl(x-w*.22,h+.65,z-d*.23,.24,.75,0x929487);
    }
  }
  // A single atlas serves every street blade, theater marquee, garage and shop sign.
  const atlasCanvas=document.createElement('canvas');atlasCanvas.width=2048;atlasCanvas.height=2048;
  const at=atlasCanvas.getContext('2d'), slots=new Map();
  const atlasTexture=new T.CanvasTexture(atlasCanvas);
  if('colorSpace' in atlasTexture&&T.SRGBColorSpace)atlasTexture.colorSpace=T.SRGBColorSpace;else atlasTexture.encoding=T.sRGBEncoding;
  atlasTexture.anisotropy=4;
  const atlasMat=textured(atlasTexture);
  function signSlot(key,draw){
    if(slots.has(key))return slots.get(key);
    const idx=slots.size,sw=512,sh=128,col=idx%4,row=idx>>2;
    at.save();at.translate(col*sw,row*sh);at.beginPath();at.rect(0,0,sw,sh);at.clip();draw(at,sw,sh);at.restore();
    const x=(col*sw+1)/2048,y=1-(row*sh+sh-1)/2048,ux=(sw-2)/2048,vy=(sh-2)/2048;
    const uv=[x,y,x+ux,y,x+ux,y+vy,x,y+vy];slots.set(key,uv);atlasTexture.needsUpdate=true;return uv;
  }
  function lettering(c,text,x,y,maxw,size,ink,font='Arial Black, Arial, sans-serif',weight=900,align='center'){
    c.fillStyle=ink;c.textAlign=align;c.textBaseline='middle';c.font=weight+' '+size+'px '+font;c.fillText(text,x,y,maxw);
  }
  function face(x,y,z,w,h,yaw,id,draw){
    const dx=Math.cos(yaw)*w/2,dz=-Math.sin(yaw)*w/2;
    quad([[x-dx,y-h/2,z-dz],[x+dx,y-h/2,z+dz],[x+dx,y+h/2,z+dz],[x-dx,y+h/2,z-dz]],atlasMat,0xffffff,signSlot(id,draw));
  }
  function words(title,sub,bg,fg,accent){
    return (c,w,h)=>{c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=accent;c.fillRect(0,0,w,7);c.fillRect(0,h-6,w,6);
      lettering(c,title,w/2,sub?51:65,w*.91,sub?65:76,fg);
      if(sub)lettering(c,sub,w/2,104,w*.88,18,fg,'Arial, sans-serif',700);
    };
  }
  function frame(x,z,yaw) {
    const si=Math.sin(yaw),co=Math.cos(yaw);
    return {
      yaw,pt:(u,v)=>[x+u*co+v*si,z-u*si+v*co],
      b:(u,y,v,w,h,d,c,mat=surface)=>box(x+u*co+v*si,y,z-u*si+v*co,w,h,d,c,yaw,mat),
      sign:(u,y,v,w,h,id,draw)=>face(x+u*co+v*si,y,z-u*si+v*co,w,h,yaw,id,draw)
    };
  }
  // The display uses the same geometry as the piece removed from its original shelf.
function appraisalCounter(f){
  const u=.20,v=-5.37;
  f.b(.03,1.227,v,1.64,.014,.78,0x344e45);
  printTop(f,.03,1.235,v,1.62,.765,'pad');
  for(const side of [-1,1])f.b(.03+side*.81,1.238,v,.016,.012,.78,0xb49863);
  f.b(u,1.255,v,.61,.054,.49,0x53605a,metalFinish);
  f.b(u,1.290,v,.56,.028,.44,0xb7c2ba,metalFinish);
  f.b(u,1.309,v,.51,.011,.39,0x8d9c91,metalFinish);
  for(let i=0;i<18;i++)f.b(u-.219+i*.026,1.316,v+.177,.002,.003,i%5?.015:.03,0xd9c799);
  f.b(u+.22,1.407,v-.258,.043,.36,.042,0x807d65);
  f.b(u+.22,1.589,v-.255,.52,.185,.050,0x32433f);
  const screenTex=canvas(512,160,()=>{}),screenMat=new T.MeshBasicMaterial({map:screenTex,toneMapped:false});
  const screen=new T.Mesh(new T.PlaneGeometry(.49,.151),screenMat);
  const screenPos=spot(f,u+.22,v-.225);screen.position.set(screenPos.x,1.591,screenPos.z);screen.rotation.y=f.yaw;
  (stockExtras||world).add(screen);
  function readout(label,value){
    const c=screenTex.image.getContext('2d');c.fillStyle='#243b34';c.fillRect(0,0,512,160);
    c.fillStyle='#a6b99c';c.font='bold 28px monospace';c.fillText(label,17,39);
    c.fillStyle='#e6dbac';c.font='bold 84px monospace';c.textAlign='right';c.fillText(value,494,134);
    c.textAlign='left';screenTex.needsUpdate=true;
  }
  readout('PV   /   SCALE 01','0.00 kg');
  // A desk lamp illuminates the tray from the left. The bound bid book sits to the right.
  f.b(-.50,1.253,v-.16,.21,.045,.16,0x615c46);f.b(-.50,1.51,v-.16,.033,.5,.034,0x8c8365);
  f.b(-.39,1.755,v-.16,.26,.035,.036,0x9a8d68);f.b(-.26,1.721,v-.16,.21,.075,.139,0x59665a);
  f.b(-.26,1.681,v-.16,.18,.008,.11,0xf3dfa9);
  f.b(.84,1.24,v,.35,.035,.43,0x785a42,walnutFinish);f.b(.84,1.263,v,.326,.015,.40,0xe0cda1);
  printTop(f,.84,1.272,v,.325,.398,'ledger');
  f.b(.76,1.28,v+.05,.014,.014,.19,0x383f37);
  f.sign(0,.88,-5.019,1.82,.35,'PV-counter-name',words('APPRAISAL','NIGHT EXCHANGE','#253e35','#e4cd9b','#b18c50'));
  const dock=new T.Group(),base=spot(f,u,v);
  dock.position.set(base.x,1.316,base.z);dock.rotation.y=f.yaw;(stockExtras||world).add(dock);
  let model=null;
  const lamp=new T.PointLight(0xffedcb,.78,2.3,1.5);
  lamp.position.set(-.3,.54,.22);dock.add(lamp);lamp.visible=false;
  function present(item){
    if(model){dock.remove(model);model=null;}
    lamp.visible=!!item;
    if(!item){readout('PV   /   SCALE 01','0.00 kg');return;}
    const {g,mat}=productShape(item);model=new T.Mesh(g,mat);model.castShadow=true;model.receiveShadow=true;dock.add(model);
    readout('PV   /   INSPECT','- - -');
  }
  function lower(t){
    if(!model)return;
    const a=1-t;model.position.set(-.10*a,.20*a,.26*a);model.rotation.set(-.12*a,-.14+.22*a,0);
  }
  function view(cam,item){
    const small=item==='gold'||item==='wax',p=spot(f,u+(small?.18:.31),v+(small?.63:.88)),focus=spot(f,u+.09,v-.04);
    cam.position.set(p.x,small?1.78:1.90,p.z);cam.lookAt(focus.x,small?1.39:1.45,focus.z);
    cam.fov=39;cam.updateProjectionMatrix();
  }
  const notes=productShape('notes'),pile=new T.Mesh(notes.g,notes.mat);
  dock.add(pile);pile.position.set(-.54,-.077,.03);pile.visible=false;
  function money(amount){pile.visible=amount>0;pile.scale.y=1+Math.min(3,amount/1000);}
  return {present,lower,view,readout,money};
}

    const rooms=[],indoorTargets=[],roomVisuals=[];
  let stockExtras=null;
  let vaultDoor,vaultCash,marketDealer;
  function spot(f,u,v){
    const [x,z]=f.pt(u,v);return {x,z};
  }
  // Playable floor plans use cardinal axes. The same walls stop feet, cameras and sight lines.
  function footprint(f,u,v,w,d){
    const turned=Math.abs(Math.sin(f.yaw))>.5;
    return {...spot(f,u,v),w:turned?d:w,d:turned?w:d};
  }
  function barrier(f,u,v,w,d,height=Infinity){
    const b=footprint(f,u,v,w,d);b.height=height;blocks.push(b);return b;
  }
  function room(f,name,width,depth,door){
    const r={...footprint(f,0,-depth/2,width,depth),name,entry:spot(f,door,0)};
    r.porch=spot(f,door,2.65);r.entranceYaw=f.yaw;
    rooms.push(r);airVolume(r.x,r.z,r.w,r.d,3.42,3.64,'interior',true);
    f.b(door,.174,-.74,1.50,.025,.81,0x515e52);
    for(let i=0;i<6;i++)f.b(door,.189,-.98+i*.094,1.27,.008,.021,0x9d9d7e);
    return r;
  }
  function roomAt(x,z){return rooms.find(r=>Math.abs(r.x-x)<=r.w/2&&Math.abs(r.z-z)<=r.d/2);}
  function staffPlan(f,name,clerk,stops,door){
    const r=rooms.find(r=>r.name===name);
    const station=([u,v,angle=0])=>({...spot(f,u,v),yaw:f.yaw+angle});
    r.people={clerk:station(clerk),stops:stops.map(station),refuge:spot(f,door+2.2,3.35)};
  }
  function frontage(f,w,u,gap){
    for(const [a,b] of [[-w/2,u-gap/2],[u+gap/2,w/2]])barrier(f,(a+b)/2,0,b-a,.20);
  }
  const roomPrintCanvas=document.createElement('canvas');
  roomPrintCanvas.width=1024;roomPrintCanvas.height=1024;
  const roomPrint=new T.CanvasTexture(roomPrintCanvas);roomPrint.encoding=T.sRGBEncoding;
  const roomInk=textured(roomPrint),roomLabels=new Map();
  function tag(f,u,y,v,w,h,title,sub,base='#274c49',ink='#ffe3a0'){
    let uv=roomLabels.get(title);
    if(!uv){
      const i=roomLabels.size,x=i%2*512,top=Math.floor(i/2)*128;
      const c=roomPrintCanvas.getContext('2d');c.save();c.translate(x,top);
      words(title,sub,base,ink,'#c09a5e')(c,512,128);c.restore();roomPrint.needsUpdate=true;
      const lo=(x+1)/1024,hi=(x+511)/1024,v0=1-(top+127)/1024,v1=1-(top+1)/1024;
      uv=[lo,v0,hi,v0,hi,v1,lo,v1];roomLabels.set(title,uv);
    }
    const l=f.pt(u-w/2,v),r=f.pt(u+w/2,v);
    quad([[l[0],y-h/2,l[1]],[r[0],y-h/2,r[1]],[r[0],y+h/2,r[1]],[l[0],y+h/2,l[1]]],roomInk,0xffffff,uv);
  }
  // Tiled finishes have their own deterministic grain; building them never advances the city's layout seed.
  function finishTexture(kind){
    if(kind==='plank')return finishMap('parquet');
    if(kind==='concrete')return finishMap('concrete');
    if(kind==='steel')return finishMap('metal');
    const tex=canvas(256,256,(c,w,h)=>{
      let n=34671;
      const next=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
      c.fillStyle={stone:'#c6bc9f',shop:'#c9c4ac'}[kind];c.fillRect(0,0,w,h);
      for(let i=0;i<8500;i++){
        c.fillStyle=next()>.48?'rgba(65,56,42,.095)':'rgba(244,235,204,.18)';
        c.fillRect(next()*w,next()*h,1+next()*2,1.3);
      }
      if(kind==='stone'||kind==='shop'){
        for(let j=0;j<2;j++)for(let k=0;k<2;k++){
          c.strokeStyle='rgba(107,100,83,.55)';c.lineWidth=1.5;c.strokeRect(k*128+.75,j*128+.75,127,127);
          if(kind==='stone'){c.strokeStyle='rgba(255,247,219,.38)';c.beginPath();c.moveTo(k*128,j*128+96);
            c.bezierCurveTo(k*128+28,j*128+91,k*128+75,j*128+42,k*128+128,j*128+39);c.stroke();}
        }
        if(kind==='shop'){c.fillStyle='#8a998c';for(const x of [0,128,256])for(const y of [0,128,256]){
          c.beginPath();c.moveTo(x-9,y);c.lineTo(x,y-9);c.lineTo(x+9,y);c.lineTo(x,y+9);c.fill();}}
      }
    },true);
    tex.anisotropy=2;return tex;
  }
  const interiorFloors={};
  function finishedFloor(f,w,d,kind,height){
    const mat=interiorFloors[kind]||(interiorFloors[kind]=textured(finishTexture(kind)));
    const size=footprint(f,0,-d*.5,w-.18,d-.16);
    ground(size.x,size.z,size.w,size.d,height,mat,size.w/2.0,size.d/2.0);
  }
  const satinSteel=new T.MeshPhongMaterial({map:finishTexture('steel'),specular:0x858e8b,shininess:44,vertexColors:true});
  function indoorStock(f,depth,build){
    const local=new Map(),previous=batchTarget,extras=new T.Group();
    const savedExtras=stockExtras;stockExtras=extras;batchTarget=local;
    try{build();}finally{batchTarget=previous;stockExtras=savedExtras;}
    const stock=new T.Group();finishBatch(local,stock,'Shop fittings');
    const floorMaterials=Object.values(interiorFloors);
    for(const mesh of stock.children)if(floorMaterials.includes(mesh.material)||mesh.material===roomInk)mesh.castShadow=false;
    stock.add(extras);world.add(stock);
    trackInterior(f,depth,stock);
  }
  function trackInterior(f,depth,object){
    const front=spot(f,0,0),center=spot(f,0,-depth*.5);
    roomVisuals.push({object,front,center,s:Math.sin(f.yaw),c:Math.cos(f.yaw),depth});
  }
  function updateInteriorVisibility(camera){
    for(const item of roomVisuals){
      const x=camera.position.x-item.front.x,z=camera.position.z-item.front.z;
      const side=x*item.s+z*item.c;
      // Details behind opaque rear walls are only needed inside the footprint.
      // Near a doorway keep both the interior and its shadow visible.
      const across=Math.abs(x*item.c-z*item.s);
      item.object.visible=(side>=-item.depth-1.2&&side<=22&&across<23)&&
        (side>-.65||across<12);
    }
  }
  const drawerGeo=new T.BoxGeometry(.47,.067,.28);
  const drawerMat=new T.MeshLambertMaterial({color:0x3b4c47});
  function till(f,u,v,name,cash,roomName){
    f.b(u,.63,v,1.54,.98,.81,0x8f684a);f.b(u,1.16,v,1.65,.09,.88,0xd3bfa0);
    f.b(u-.27,1.27,v,.54,.13,.40,0x364c49);f.b(u-.27,1.46,v-.04,.48,.31,.11,0x334744);
    f.b(u-.27,1.47,v+.027,.37,.20,.024,0x95c3af);
    for(const y of [.40,.79])f.b(u,y,v+.415,1.34,.027,.024,0x654d3b);
    barrier(f,u,v,1.54,.80,1.30);
    const drawer=new T.Mesh(drawerGeo,drawerMat);drawer.rotation.y=f.yaw;
    const note=productShape('notes'),bills=new T.Mesh(note.g,note.mat);
    bills.scale.set(.72,.30,.86);bills.position.set(0,.035,.034);drawer.add(bills);
    const slide=p=>{const q=spot(f,u-.27,v+.06+p*.27);drawer.position.set(q.x,1.24,q.z);};
    const setEmpty=empty=>{bills.visible=!empty;slide(empty?1:0);};
    setEmpty(false);(stockExtras||world).add(drawer);
    indoorTargets.push({setEmpty,dispense:p=>slide(Math.min(1,p*2)),...spot(f,u,v+.81),
      grip:{...spot(f,u-.27,v+.33),y:1.28},type:'store',name,cash,seconds:4,room:roomName,reach:1.55});
  }
  function fitRetail(f,w,d,door,type){
    const names=['唱片店','塔可餐馆','冲浪板店','洗衣店','书店','花店'];
    const name=names[type-4];
    room(f,name,w,d,door);frontage(f,w,door,1.75);
    barrier(f,0,-d+.12,w,.24);
    for(const side of [-1,1])barrier(f,side*(w/2-.09),-d/2,.18,d);
    const displays={4:[[-.67,-1.05,4.96,.74]],5:[[-.36,-1.3,6.18,.78]],6:[[-1.2,-1.13,4.8,1.10]],7:[[ -1.2,-1.02,w-3.1,.86]],8:[[-1.73,-2.89,2.84,.5],[1.70,-2.88,2.67,.5],[-2.01,-.89,1.68,.48]],9:[[-.94,-.68,5.85,.55],[-1.4,-2.29,4.59,.55]]};
    for(const a of displays[type])barrier(f,...a);
    finishedFloor(f,w,d,[4,6,8].includes(type)?'plank':'shop',.154);
    for(const side of [-1,1]){
      f.b(side*(w/2-.19),.58,-d/2,.16,.86,d-.25,0x96826b);
      f.b(side*(w/2-.23),1.04,-d/2,.18,.075,d-.25,0xbda585);
    }
    const v=-d+1.55;
    tag(f,door,2.15,-d+.20,2.27,.42,'CHECKOUT','SALES  /  SERVICE','#55695e');
    till(f,door,v,name+'收银台',[1050,980,1280,680,880,760][type-4],name);
    // The entrance aisle runs all the way to the till. Stock fixtures occupy the other side.
    const u=-w*.22,span=w*.42;
    staffPlan(f,name,[door-.20,v-.82],[[u,v+1.18,Math.PI],[door,-d*.52,-Math.PI/2],[door,v+1.22,Math.PI]],door);
    for(const side of [-1,1])f.b(u+side*span*.5,1.23,v,.10,2.20,.63,0x715c48);
    const product=['record','meal','wax','soap','book','flowers'][type-4];
    for(let j=0;j<4;j++)f.b(u,.38+j*.53,v,span,.085,.66,0xa98c67);
    // Each section has its own accessible aisle marker. Pick from eye level
    // first, then work down the shelf; upper and lower stock stay physical.
    for(const side of [-1,1]){
      const center=u+side*span*.23,units=[];
      for(const level of [3,0,1,2]){
        for(let k=0;k<3;k++)units.push([center+(k-1)*.34,.424+level*.53,v+.15,((level+k)%3-1)*.045]);
      }
      collectibleDisplay(f,product,name,[center,v+1.08],units);
      shelfTicket(f,product,center,1.44,v+.334);
    }
    if(type===4||type===8){
      const tableU=-1.05,tableV=-d*.51,album=type===4;
      const wood=album?0x927357:0x9c7954;
      f.b(tableU,1.01,tableV,3.12,.14,1.15,wood,walnutFinish);
      for(const x of [-1.27,1.27])for(const z of [-.43,.43])f.b(tableU+x,.57,tableV+z,.11,.82,.11,0x665747);
      barrier(f,tableU,tableV,3.10,1.15);
      if(album){
        for(const facing of [0,Math.PI]){
          const rack=boardReturn(f,tableU,tableV,facing);
          for(let j=0;j<3;j++){
            const x=j-1;
            for(let k=0;k<4;k++)rack.b(x,1.35+k*.037,.10+k*.067,.83,.56,.044,0x786d57+k*0x040403);
            businessInk(rack,x,1.46,.334,.80,.53,10+j);
          }
          rack.b(0,1.13,.49,3.09,.15,.08,wood,walnutFinish);
        }
      }else{
        for(let j=0;j<6;j++){
          const x=tableU+(j%3-1)*.85,z=tableV+(j<3?-.23:.23);
          for(let k=0;k<2+j%3;k++){
            const y=1.12+k*.079;f.b(x,y,z,.48,.059,.34,0xe1ceb0);
            f.b(x,y+.033,z,.50,.023,.36,[0xb57154,0x566e68,0xc09a61][j%3]);
          }
        }
      }
      // Albums and covers face the customer inside as well as the street window.
      const facing=boardReturn(f,0,-1.05,Math.PI);
      if(album)for(let k=0;k<3;k++)businessInk(facing,2.39-k*1.72,1.20,.39,1.23,.50,10+k);
      const wall=boardReturn(f,-w*.5+.13,-d*.48,Math.PI/2);
      for(let j=0;j<3;j++){
        wall.b((j-1)*1.47,1.98,.08,1.20,1.34,.07,0x6c5e49);
        businessInk(wall,(j-1)*1.47,1.98,.126,1.10,1.24,10+j);
      }
    }
    barrier(f,u,v,span+.1,.67);
    for(const x of [-w*.3,w*.25])smallLamp(f,x,3.01,-d*.65,1.85,.28);
  }
  // One atlas covers the coast mural, timber fronts, door ratings and small paper details.
  // The palette follows the limestone, walnut and verde-bronze on the original street facade.
  const coastBankAtlas=textured(canvas(1024,1024,(c,w,h)=>{
    c.fillStyle='#243e3e';c.fillRect(0,0,w,h);
    const path=(points,fill)=>{c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=fill;c.fill();};
    c.save();c.beginPath();c.rect(0,0,1024,320);c.clip();
    const sky=c.createLinearGradient(0,0,0,255);sky.addColorStop(0,'#344f52');sky.addColorStop(1,'#dbbd8b');c.fillStyle=sky;c.fillRect(0,0,1024,320);
    c.fillStyle='#f1ce8e';c.beginPath();c.arc(743,136,72,0,TAU);c.fill();
    c.lineWidth=2;c.strokeStyle='#d4bd91';
    for(let i=0;i<21;i++){const a=Math.PI+i*Math.PI/20;c.beginPath();c.moveTo(743+80*Math.cos(a),136+80*Math.sin(a));c.lineTo(743+330*Math.cos(a),136+330*Math.sin(a));c.stroke();}
    path([[0,140],[62,122],[141,139],[244,57],[327,114],[385,98],[465,154],[556,145],[645,161],[764,157],[854,138],[926,121],[1024,139],[1024,256],[0,256]],'#a4aaa0');
    path([[0,143],[98,114],[177,170],[233,165],[310,125],[402,178],[470,159],[536,179],[612,182],[680,173],[755,183],[825,163],[952,141],[1024,160],[1024,254],[0,254]],'#738f89');
    path([[0,164],[97,139],[172,170],[234,169],[310,199],[385,195],[422,219],[609,220],[676,199],[749,203],[810,184],[913,172],[1024,175],[1024,279],[0,279]],'#456d6a');
    c.fillStyle='#55918c';c.fillRect(0,222,1024,98);
    path([[0,177],[76,198],[122,194],[202,210],[267,209],[311,221],[466,226],[423,234],[271,236],[234,245],[141,247],[112,258],[0,267]],'#2f5350');
    path([[1024,219],[965,222],[912,218],[853,232],[817,240],[740,244],[752,250],[677,257],[1024,258]],'#3d6158');
    for(let i=0;i<121;i++){const x=(i*193)%1003,y=233+(i*43)%85;c.fillStyle=i%3?'#a4bbb1':'#d5bd92';c.fillRect(x,y,6+(i*19)%43,1.3);}
    c.fillStyle='#344f4b';c.fillRect(578,168,9,51);
    path([[575,170],[589,170],[595,220],[568,220]],'#e2c697');c.fillStyle='#415d55';c.fillRect(574,164,16,6);path([[572,164],[582,155],[592,164]],'#38514a');
    c.strokeStyle='#ecd39e';c.lineWidth=3;c.strokeRect(9,8,1006,304);c.lineWidth=1;c.strokeRect(16,15,992,290);
    c.restore();
    c.fillStyle='#1b4240';c.fillRect(0,320,1024,160);
    c.strokeStyle='#ad9765';c.lineWidth=2;c.strokeRect(9,328,1006,144);
    c.fillStyle='#e8ce8f';c.textAlign='center';c.textBaseline='middle';c.font='56px Georgia,serif';c.fillText('PACIFIC   NATIONAL',512,382);
    c.font='bold 17px Arial,sans-serif';c.fillText('B A N K   &   T R U S T      /      P A L M   V I S T A',512,437);
    const wood=c.createLinearGradient(0,480,0,736);wood.addColorStop(0,'#624531');wood.addColorStop(.15,'#9b7554');wood.addColorStop(.82,'#77543c');wood.addColorStop(1,'#503c2d');
    c.fillStyle=wood;c.fillRect(0,480,512,256);
    for(let i=0;i<210;i++){const x=(i*227)%512;c.lineWidth=i%4?1:2;c.strokeStyle=i%3?'rgba(45,34,28,.19)':'rgba(245,196,133,.17)';
      c.beginPath();c.moveTo(x,480);c.bezierCurveTo(x-9,547,x+19,617,x+3,736);c.stroke();}
    for(let j=0;j<3;j++){const x=12+j*164;c.fillStyle='#43372a';c.fillRect(x,500,156,214);c.fillStyle='#aa8154';c.fillRect(x+2,502,152,210);c.fillStyle=wood;c.fillRect(x+6,506,144,202);}
    for(let panel=0;panel<3;panel++){
      c.save();c.globalCompositeOperation='multiply';
      paintFinish(c,'walnut',18+panel*164,506,144,202);c.restore();
    }
    for(let i=0;i<4;i++){const x=512+(i%2)*256,y=480+Math.floor(i/2)*128;c.fillStyle=i===3?'#8b5e2b':'#233e3d';c.fillRect(x,y,256,128);c.strokeStyle='#af9562';c.strokeRect(x+5,y+5,246,118);
      c.textAlign='center';c.fillStyle='#f0d8a5';c.font=i===3?'bold 26px Arial':'45px Georgia';c.fillText(i===3?'RESERVE':'0'+(i+1),x+128,y+53);
      c.font='bold 13px Arial';c.fillText(i===3?'SEALED   /   PV 04':'T E L L E R',x+128,y+95);}
    c.fillStyle='#6a8066';c.fillRect(0,744,320,112);c.strokeStyle='#d5d2a5';c.lineWidth=1;
    for(let i=0;i<9;i++)c.strokeRect(4+i*2,748+i*2,312-i*4,103-i*4);
    c.fillStyle='#c8caa7';c.textAlign='center';c.font='bold 32px Georgia';c.fillText('100',160,801);c.font='10px Georgia';c.fillText('PALM VISTA  •  RESERVE NOTE',160,828);
    c.fillStyle='#bcaa7d';c.fillRect(328,744,295,112);c.strokeStyle='#5b5c50';c.lineWidth=2;c.strokeRect(332,748,287,104);
    c.textAlign='center';c.fillStyle='#303f3b';c.font='bold 26px Georgia';c.fillText('NORTH COAST',476,786);c.font='bold 12px Arial';c.fillText('SAFE WORKS    /    CLASS III',476,818);
    c.fillStyle='#f1e6c9';c.fillRect(632,744,240,112);c.fillStyle='#346562';c.fillRect(641,752,222,19);c.fillStyle='#d6bb83';
    for(let i=0;i<5;i++){c.fillRect(648,781+i*11,89,2);c.fillRect(750,781+i*11,96,2);}
    c.save();c.translate(838,893);
    c.fillStyle='#455e54';c.fillRect(-128,-126,256,252);
    c.fillStyle='#34574f';c.beginPath();c.arc(0,0,114,0,TAU);c.fill();
    for(const r of [110,105,85]){c.strokeStyle=r===85?'#9da085':'#cfb57f';c.lineWidth=r===110?3:1.8;c.beginPath();c.arc(0,0,r,0,TAU);c.stroke();}
    for(let i=0;i<32;i++){const a=i*TAU/32;c.beginPath();c.moveTo(94*Math.cos(a),94*Math.sin(a));c.lineTo(100*Math.cos(a),100*Math.sin(a));c.stroke();}
    for(let i=0;i<8;i++){const a=i*TAU/8,rr=i%2?50:72,ca=Math.cos(a),sa=Math.sin(a);
      path([[rr*ca,rr*sa],[12*ca-10*sa,12*sa+10*ca],[0,0]],'#d2bb87');
      path([[rr*ca,rr*sa],[12*ca+10*sa,12*sa-10*ca],[0,0]],'#8a9679');}
    c.fillStyle='#afab84';c.beginPath();c.arc(0,0,8,0,TAU);c.fill();c.restore();
  }));
  function bankPrint(f,u,y,v,w,h,rect){
    const [x,z]=f.pt(u,v),dx=Math.cos(f.yaw)*w*.5,dz=-Math.sin(f.yaw)*w*.5;
    const [l,t,r,b]=rect,lo=(l+.65)/1024,hi=(r-.65)/1024,top=1-(t+.65)/1024,bottom=1-(b-.65)/1024;
    quad([[x-dx,y-h/2,z-dz],[x+dx,y-h/2,z+dz],[x+dx,y+h/2,z+dz],[x-dx,y+h/2,z-dz]],coastBankAtlas,0xffffff,[lo,bottom,hi,bottom,hi,top,lo,top]);
  }
  function branchWall(f){
    const stone=0xb6a68a,bronze=0xae915f,green=0x264b49;
    for(const [u,width] of [[-6.56,6.52],[3.07,6.13]]){
      f.b(u,1.95,-8.22,width,3.49,.16,0xa48b6a);
      f.b(u,1.68,-8.11,width-.11,2.38,.11,green);
      f.b(u,.42,-8.08,width-.09,.27,.15,0x314c43);
      for(const y of [.58,2.91,3.13])f.b(u,y,-8.02,width-.08,y===3.13?.17:.045,.10,y===3.13?stone:bronze);
      for(const x of [-1,1])f.b(u+x*(width*.5-.12),1.78,-8.03,.10,2.55,.10,bronze);
    }
    bankPrint(f,-6.56,1.95,-8.034,6.03,1.78,[0,0,1024,320]);
    bankPrint(f,3.07,2.06,-8.033,5.65,.87,[0,320,1024,480]);
    for(const u of [.40,5.75,-9.62,-3.50]){
      for(let j=0;j<3;j++)f.b(u+(j-1)*.087,1.66,-7.98,.038,2.30-Math.abs(j-1)*.17,.05,bronze);
    }
    for(const u of [-8.6,-6.55,-4.5,1.15,3.07,5.02]){
      f.b(u,.82,-8.0,1.62,.28,.052,0x365550);
      f.b(u,.68,-7.96,1.63,.033,.034,bronze);
    }
    const side=boardReturn(f,6.47,-4.32,-Math.PI/2);
    for(const [i,x] of [-2.40,0,2.40].entries()){
      side.b(x,2.04,.045,2.12,1.25,.07,0x695c46);side.b(x,2.04,.093,2.03,1.15,.045,bronze);
      bankPrint(side,x,2.04,.12,1.94,1.06,[i*340,0,(i+1)*340,320]);
    }
  }
  function bankCounter(f,u,i){
    const z=-4.4,bronze=0xb7a078;bankingDeskDetails(f,u,z);
    f.b(u,.67,z,1.94,1.05,.79,0x654d39);f.b(u,.28,z+.39,1.95,.18,.10,0x45504a);
    bankPrint(f,u,.76,z+.401,1.86,.71,[0,480,512,736]);
    f.b(u,1.20,z,2.02,.14,.91,0xe2d1ac,stoneFinish);f.b(u,1.115,z+.416,1.98,.036,.08,bronze);
    f.b(u+.24,1.39,z-.09,.23,.23,.15,0x3b4944);f.b(u+.24,1.57,z-.10,.52,.32,.09,0x344e4a);
    f.b(u+.24,1.57,z-.155,.43,.23,.025,0x96b4a0);f.b(u+.25,1.29,z+.04,.40,.028,.15,0x52635b);
    f.b(u-.42,1.29,z+.19,.32,.04,.22,0x50615b);f.b(u-.42,1.313,z+.20,.25,.012,.14,0xbbb8a3);
    f.b(u-.72,1.38,z-.16,.14,.19,.14,0x6d674e);for(const a of [-.033,.03])f.b(u-.72+a,1.54,z-.16,.019,.23,.02,0x303c38);
    for(const sign of [-1,1]){
      f.b(u+sign*.88,1.78,z+.03,.049,1.06,.07,bronze);f.b(u+sign*.88,1.36,z+.03,.12,.16,.13,0x7c7156);
    }
    const glazing=f.pt(u,z+.03);
    panel(glazing[0],1.994,glazing[1],1.69,.545,f.yaw,branchGlass);
    f.b(u,2.30,z+.03,1.81,.057,.074,bronze);f.b(u,1.68,z+.03,1.73,.030,.055,bronze);
    f.b(u,2.43,z+.03,.48,.25,.073,0x584d39);
    const sx=512+i%2*256,sy=480+Math.floor(i/2)*128;bankPrint(f,u,2.43,z+.075,.45,.22,[sx,sy,sx+256,sy+128]);
  }
  function bankInlay(f){
    const u=-.96,v=-3.50,half=1.23;
    for(const side of [-1,1]){
      f.b(u+side*1.40,.166,-4.32,.084,.011,7.55,0x5c796e);
      f.b(u+side*1.47,.167,-4.32,.03,.011,7.55,0xb3a079);
      for(const cross of [-1,1])f.b(u+side*1.3,.168,v+cross*1.27,.14,.013,.14,0xb6a87c);
    }
    const q=[[-half,half],[half,half],[half,-half],[-half,-half]].map(([du,dv])=>{const [x,z]=f.pt(u+du,v+dv);return [x,.17,z];});
    quad(q,coastBankAtlas,0xffffff,[.694,.007,.942,.007,.942,.248,.694,.248]);
    f.b(u,.170,-.59,2.82,.013,.077,0x6b806c);f.b(u,.170,-8.11,2.81,.013,.078,0x6b806c);
  }
  function bankCeiling(f){
    // Cassette liners and perforated returns occupy the existing ceiling bays.
    ceilingFinish(f,-1.67,-4.37,16.45,7.94,3.687);
    const bronze=0xaa8d5d,stone=0xdfccaa;
    for(const u of [-7.8,-3.72,.4,4.5]){
      f.b(u,3.60,-4.20,.16,.17,7.92,stone);f.b(u,3.49,-4.20,.22,.042,7.92,bronze);
    }
    for(const u of [-5.8,2.44])for(const v of [-1.85,-5.90]){
      const p=spot(f,u,v);ceilingSources.push({x:p.x,y:2.98,z:p.z});
      cyl(p.x,3.48,p.z,.46,.070,0x706447);cyl(p.x,3.35,p.z,.075,.20,bronze);
      cyl(p.x,3.21,p.z,.45,.090,bronze);cyl(p.x,3.13,p.z,.40,.11,0xffe6ad);cyl(p.x,3.055,p.z,.28,.054,0xc0a474);
    }
  }
  function makeVault(f){
    const wallV=-8.6,w=16.65,mid=-1.7,gap=2.65;
    const ends=[[-10,mid-gap/2],[mid+gap/2,6.65]];
    for(const [l,r] of ends){
      f.b((l+r)/2,1.91,wallV,r-l,3.60,.62,0x77817e);
      barrier(f,(l+r)/2,wallV,r-l,.62);
      f.b((l+r)/2,.46,wallV+.33,r-l,.48,.075,0x535e5a);
    }
    f.b(mid,3.29,wallV,gap,.77,.66,0x858e89);
    for(const s of [-1,1])f.b(mid+s*(gap/2+.10),1.58,wallV+.34,.23,2.93,.25,0xb2b7a7);
    tag(f,mid,3.36,wallV+.37,3.45,.49,'RESERVE VAULT','PACIFIC NATIONAL  /  01');
    // Build the sliding steel slab at the origin and move its one batch as a unit.
    const local=frame(0,0,0),parts=new Map(),prev=batchTarget;
    batchTarget=parts;
    local.b(0,1.56,0,gap+.04,2.85,.41,0x526267);
    local.b(0,1.55,.22,gap-.13,2.62,.12,0x949e97);
    panel(0,1.55,.288,gap-.27,2.48,0,satinSteel);
    const disk=new T.CylinderGeometry(1,1,1,36);
    const plate=(y,z,r,depth,col)=>append(disk,surface,col,0,y,z,r,depth,r,Math.PI/2);
    plate(1.55,.315,1.06,.068,0x465759);plate(1.55,.36,.995,.053,0xb8b3a0);plate(1.55,.397,.913,.045,0x647777);
    plate(1.55,.431,.73,.039,0x87928b);plate(1.55,.464,.659,.035,0x556765);
    for(let k=0;k<16;k++){
      const a=k*TAU/16,x=.954*Math.cos(a),y=1.55+.954*Math.sin(a);
      append(diskGeo,surface,k%2?0x636d67:0x4f5d57,x,y,.416,.042,.044,.042,Math.PI/2);
      if(k%2===0){
        line(.72*Math.cos(a),1.55+.72*Math.sin(a),.47,.88*Math.cos(a),1.55+.88*Math.sin(a),.47,.022,0xa8b1a6);
      }
    }
    for(const side of [-1,1])for(const y of [.56,1.50,2.42]){
      local.b(side*1.14,y,.303,.18,.19,.16,0x384d4e);local.b(side*1.14,y,.394,.205,.087,.075,0xc7bf9d);
    }
    bankPrint(local,.83,2.62,.317,.58,.22,[328,744,623,856]);
    batchTarget=prev;
    const slab=new T.Group();finishBatch(parts,slab,'Vault / sliding door');(stockExtras||world).add(slab);slab.rotation.y=f.yaw;
    // A separate pivot lets the pilot wheel release before the slab clears its rails.
    const wheelParts=new Map();batchTarget=wheelParts;
    for(let k=0;k<32;k++){
      const a=k*TAU/32,b=(k+1)*TAU/32;
      line(.51*Math.cos(a),.51*Math.sin(a),0,.51*Math.cos(b),.51*Math.sin(b),0,.043,0xceb17b);
      if(k%4===0)line(.11*Math.cos(a),.11*Math.sin(a),-.035,.49*Math.cos(a),.49*Math.sin(a),0,.033,0xa48c61);
    }
    plate(0,-.03,.14,.14,0x52605b);plate(0,.065,.088,.05,0xd0af75);
    local.b(.508,.045,.08,.081,.1,.16,0x4c5a51);
    const wheel=new T.Group();finishBatch(wheelParts,wheel,'Vault / release wheel');wheel.position.set(0,1.55,.66);slab.add(wheel);batchTarget=prev;
    const collision=barrier(f,mid,wallV,gap+.04,.46);
    const threshold=spot(f,mid,wallV),forward=spot(f,mid,wallV-1);
    vaultDoor={depthAt(x,z){return (x-threshold.x)*(forward.x-threshold.x)+(z-threshold.z)*(forward.z-threshold.z);},amount:0,unlocked:false,resetAt:0,set(t){
      const p=spot(f,mid-3.0*t,wallV);
      wheel.rotation.z=-Math.min(1,t*2.6)*Math.PI*1.24;
      slab.position.set(p.x,0,p.z);collision.x=p.x;collision.z=p.z;this.amount=t;
    }};
    vaultDoor.set(0);
    indoorTargets.push({...spot(f,mid,wallV+1.02),type:'vault',name:'金库钢门',room:'太平洋银行',seconds:6,cash:0,reach:1.6});
    const cashV=-13.0;
    for(let i=0;i<9;i++)for(let j=0;j<4;j++){
      const u=-8.8+i*1.52,y=.58+j*.65;
      f.b(u,y,-16.27,1.45,.58,.18,(j+i)%3?0x83928b:0x96a39a);
      f.b(u-.28,y+.015,-16.16,.37,.14,.036,0xc0b191);
      f.b(u-.28,y+.015,-16.13,.26,.052,.025,0x6a726b);
      f.b(u+.38,y,-16.15,.23,.064,.045,0xcfb886);
      f.b(u-.30,y,-16.15,.16,.14,.045,0x525f5b);
    }
    f.b(-2.59,3.09,-16.26,14.40,.50,.19,0x344a48);f.b(-2.59,2.86,-16.14,14.40,.036,.06,0xbca880);
    f.b(-2.59,3.37,-16.22,14.52,.086,.22,0x65736b);
    for(const u of [-6.50,-2.61,1.44])f.b(u,3.51,-14.81,2.54,.072,.16,0xe5c99e);
    bankPrint(f,-2.59,3.10,-16.144,2.75,.40,[0,320,1024,480]);
    f.b(mid,.93,cashV,2.57,.16,1.07,0x536563);
    for(const s of [-1,1])f.b(mid+s*.96,.54,cashV,.14,.79,.58,0x7b8982);
    f.b(mid,.37,cashV,2.36,.073,.97,0x84938a);
    for(const side of [-1,1])for(const z of [-.37,.37]){
      const p=spot(f,mid+side*.97,cashV+z);
      append(diskGeo,surface,0x414b48,p.x,.234,p.z,.089,.071,.089,Math.PI/2,f.yaw);
    }
    barrier(f,mid,cashV,2.57,1.07);
    const money=collectibleDisplay(f,'notes','太平洋银行',[mid,cashV+.97],
      [[mid-.20,1.013,cashV+.18,-.06],[mid+.013,1.013,cashV+.17,.04],
       [mid+.23,1.013,cashV+.16,-.05],[mid+.018,1.059,cashV+.17,-.06]],
      {type:'cash',vault:true,reach:1.35});
    vaultCash=money.mesh;
    const assayU=mid+3.18;
    f.b(assayU,.61,cashV,1.43,.91,.72,0x5f706d);
    f.b(assayU,1.09,cashV,1.51,.07,.80,0xa0a99b);
    // Felt-lined, brass-edged assay tray on the weighing bench.
    f.b(assayU,1.138,cashV+.05,.65,.026,.34,0x304e40);
    for(const side of [-1,1]){
      f.b(assayU+side*.325,1.155,cashV+.05,.013,.04,.35,0x97805a);
      f.b(assayU,1.155,cashV+.05+side*.175,.66,.04,.013,0xab9160);
    }
    barrier(f,assayU,cashV,1.43,.72);
    collectibleDisplay(f,'gold','太平洋银行',[assayU,cashV+.92],
      [[assayU-.18,1.152,cashV+.06,-.08],[assayU,1.152,cashV+.05,.07],[assayU+.18,1.152,cashV+.06,-.045]],
      {vault:true,reach:1.22});
    const caseParts=new Map();batchTarget=caseParts;
    // Recessed lid, bumper corners, twin latches and a carry handle. All share one animated parent.
    const caseU=mid+.23,caseV=cashV+.25;
    const caseBox=(u,y,v,w,h,d,col)=>f.b(caseU+u,y,caseV+v,w,h,d,col);
    caseBox(0,.581,0,1.47,.34,.68,0x254746);caseBox(0,.773,0,1.51,.084,.70,0x53716a);
    caseBox(0,.826,0,1.25,.034,.51,0x3b6159);caseBox(0,.730,.353,1.48,.037,.034,0x192f31);
    for(const side of [-1,1]){
      caseBox(side*.55,.658,.357,.118,.135,.05,0xad925d);caseBox(side*.55,.66,.394,.074,.065,.031,0xd6b874);
      for(const z of [-.30,.30])caseBox(side*.695,.57,z,.12,.34,.12,0x25312e);
      caseBox(side*.17,.638,.382,.055,.063,.132,0xa5a18a);
    }
    caseBox(0,.637,.448,.38,.072,.065,0x172923);
    bankPrint(f,caseU-.34,.625,caseV+.369,.31,.14,[768,608,1024,736]);
    batchTarget=prev;
    const reserveCase=new T.Group();finishBatch(caseParts,reserveCase,'Vault / sealed reserve case');
    (stockExtras||world).add(reserveCase);vaultDoor.reserveCase=reserveCase;

  }
  function bankFloor(f){
    const lobby=room(f,'太平洋银行',20.1,16.65,0);
    lobby.sidePorch=spot(f,-12.2,-6.45);lobby.bell=spot(f,-4.7,-8.2);lobby.alarmUntil=0;
    f.b(-4.7,2.92,-8.23,.37,.41,.13,0x983e32);
    for(let i=0;i<4;i++)f.b(-4.7,2.83+i*.052,-8.148,.24,.019,.032,0x532e29);
    staffPlan(f,'太平洋银行',[-4.55,-5.24],[[-4.3,-3.35,Math.PI],[-2.5,-2.0,-Math.PI/2],[2.9,-3.35,Math.PI]],0);
    frontage(f,20.1,0,2.48);
    const exitV=-6.45;
    const sideSections=[[-16.60,exitV-1.22],[exitV+1.22,0]];
    barrier(f,9.99,-8.25,.23,16.7);
    for(const [a,b] of sideSections){
      const v=(a+b)/2,len=b-a;
      barrier(f,-9.99,v,.23,len);f.b(-9.99,1.95,v,.24,3.67,len,0xccbda0);
      f.b(-9.86,.73,v,.16,1.14,len,0x826546);f.b(-9.86,1.34,v,.20,.08,len,0xc3a575);
    }
    const exit=boardReturn(f,-9.99,exitV,Math.PI/2);
    exit.b(0,3.30,0,2.45,.85,.24,0xccbda0);
    for(const side of [-1,1])exit.b(side*1.20,1.66,0,.12,3.08,.34,0x64746c);
    tag(exit,0,2.71,.21,1.50,.32,'EXIT','SERVICE LANE','#3d6552');
    const openLeaf=boardReturn(exit,-1.18,0,-Math.PI/2);
    openLeaf.b(.64,1.51,0,1.28,2.73,.09,0x71897c);openLeaf.b(.64,1.42,.07,1.11,.07,.09,0xbebbad);
    for(const [u,v,w,d] of [[0,-16.68,20.1,.45],[8.44,-8.25,3.60,16.7]])barrier(f,u,v,w,d);
    // Walnut kick panels and brass trim turn the queue hall into a separate room.
    for(const side of [6.50]){
      f.b(side,.73,-7.8,.16,1.14,15.5,0x826546);
      f.b(side,1.34,-7.8,.20,.08,15.5,0xc3a575);
    }
    for(const v of [-2.5,-6.2,-10.5,-14.6]){
      f.b(-1.67,3.62,v,16.53,.19,.22,0xd3bb96);
      f.b(-1.67,3.50,v,16.53,.052,.30,0x9f896c);
    }
    f.b(0,.125,-8.28,20.0,.056,16.63,0xcbbda1);
    terrazzoHall(f);
    for(const [u,v,w,d] of [[0,-16.67,20,.34],[6.64,-8.25,.24,16.7]]){
      f.b(u,1.95,v,w,3.67,d,0xccbda0);
    }
    for(let i=0;i<3;i++){
      const u=-8.6+i*1.22;
      f.b(u,.60,-1.63,1.04,.18,.61,0x59746d);f.b(u,.89,-1.91,1.04,.58,.12,0x668279);
      for(const a of [-.37,.37])f.b(u+a,.36,-1.65,.057,.36,.50,0xa5987b);
    }
    barrier(f,-7.38,-1.71,3.52,.69);
    [-6.8,-4.3,3.6].forEach((u,i)=>{bankCounter(f,u,i);barrier(f,u,-4.4,1.94,.79,1.35);});
    for(const u of [-6.4,.0,4.3])smallLamp(f,u,3.64,-13.5,1.60,.33);
    branchWall(f);bankCeiling(f);bankInlay(f);tellerArcade(f);
    makeVault(f);
  }
  function buildBlackMarket(f){
    const w=15.27,d=8.22;
    room(f,'后巷黑市',w,d,0);frontage(f,w,0,2.40);
    f.b(0,.13,-d/2,w,.06,d,0x9a9788);
    for(const s of [-1,1]){
      f.b(s*(w/2-.1),1.8,-d/2,.20,3.45,d,0x9e8f78);
      barrier(f,s*(w/2-.1),-d/2,.2,d);
      f.b(s*(w/4+.60),1.80,0,w/2-1.20,3.4,.23,0xa49980);
    }
    finishedFloor(f,w,d,'concrete',.166);
    f.b(0,1.84,-d,w,3.45,.24,0x777f72);barrier(f,0,-d,w,.24);
    for(const side of [-1,1]){
      f.b(side*(w*.5-.13),.85,-d*.5,.12,1.45,d-.22,0x50655c);
      f.b(side*(w*.5-.17),1.61,-d*.5,.13,.065,d-.22,0xc6a268);
    }
    f.b(0,.86,-d+.15,w-.32,1.48,.12,0x53665b);f.b(0,1.66,-d+.17,w-.32,.07,.14,0xaf9469);
    for(let k=0;k<5;k++)f.b(0,3.12+k*.09,0,2.51,.075,.21,0x647269);
    tag(f,0,3.76,.18,5.2,.72,'NIGHT EXCHANGE','EQUIPMENT  /  TRADE COUNTER','#35483f');
    tag(f,0,2.68,-7.94,5.13,.72,'FIELD SUPPLY','PACKS    /    TOOLS    /    SIGNAL');
    f.b(0,.64,-5.45,4.87,.99,.82,0x9b7856,walnutFinish);f.b(0,1.16,-5.45,5.02,.12,.97,0xcdb188,walnutFinish);
    barrier(f,0,-5.45,4.88,.83);
    for(const side of [-1,1]){
      const u=side*4.80;
      for(const s of [-1,1])f.b(u+s*1.69,1.41,-5.77,.11,2.59,.67,0x545f58);
      for(const y of [.43,1.30,2.20]){
        f.b(u,y,-5.77,3.49,.095,.77,0xa99272,walnutFinish);
        for(let i=0;i<4;i++){
          const x=u-1.20+i*.80;
          f.b(x,y+.22,-5.76,.59,.35,.44,side<0?0x566d64:0xad8251);
          f.b(x,y+.43,-5.76,.22,.065,.12,0x586158);f.b(x,y+.23,-5.53,.22,.086,.017,0xd4c8a2);
        }
      }
      barrier(f,u,-5.77,3.5,.82);smallLamp(f,u,3.32,-4,2.26,.32);
    }
    // A metal tool board, a sample drill and canvas bags distinguish the dealer from a retail till.
    const display=boardReturn(f,-6.95,-3.89,Math.PI/2);
    display.b(0,1.79,0,3.85,1.86,.12,0x4d625b);
    for(let row=0;row<5;row++)for(let col=0;col<11;col++)display.b(-1.58+col*.31,1.14+row*.29,.071,.037,.037,.018,0x25332e);
    for(let i=0;i<3;i++){
      const x=(i-1)*1.04;
      display.b(x,1.84,.16,.57,.24,.18,0xb08e51);display.b(x+.38,1.83,.16,.23,.15,.16,0x566364);
      display.b(x-.12,1.63,.16,.17,.32,.17,0x75674d);display.b(x-.12,1.47,.16,.29,.08,.22,0x4b5147);
    }
    for(const x of [-3.5,0,3.5])f.b(x,3.31,-3.9,.17,.23,7.58,0x705e4b);
    smallLamp(f,0,3.14,-5.27,2.20,.32);
    f.b(-1.26,1.46,-5.45,.68,.45,.36,0x6b7758);
    f.b(-1.26,1.39,-5.24,.53,.21,.10,0x81896a);
    for(const x of [-1.47,-1.05])f.b(x,1.44,-5.18,.054,.25,.034,0x544e3d);
    f.b(-1.26,1.73,-5.46,.26,.05,.07,0x464c3b);
    // A portable receiver, a radio antenna and the shop ledger sit on the counter.
    f.b(1.46,1.39,-5.4,.63,.32,.33,0x354845);f.b(1.44,1.42,-5.22,.39,.14,.027,0x8ea982);
    f.b(1.68,1.73,-5.47,.029,.54,.03,0x929d92);f.b(-.65,1.25,-5.39,.49,.045,.36,0xc1a881);
    marketDealer={counter:appraisalCounter(f),...spot(f,0,-4.38),stand:spot(f,.96,-6.20),yaw:f.yaw,entry:spot(f,0,.55),track:object=>trackInterior(f,d,object)};
  }

    function groceryWrapper(c,id){
    const coffee=id==='coffee',dark=coffee?'#234c43':'#8e3e25',paper=coffee?'#e7d6a4':'#f9de99';
    c.fillStyle=coffee?'#eee0b8':'#e97d35';c.fillRect(0,0,256,256);
    finishOverlay(c,coffee?'plaster':'metal',256,256,coffee?.48:.34);
    c.fillStyle=dark;c.fillRect(0,0,256,16);c.fillRect(0,208,256,48);
    c.textAlign='center';c.font='bold 10px Arial';c.fillStyle=paper;
    c.fillText(coffee?'PALM VISTA   •   SMALL BATCH':'COASTAL BOTTLING CO.   •   CALIFORNIA',128,12);
    if(coffee){
      c.fillStyle='#b76844';c.beginPath();c.arc(174,49,23,0,TAU);c.fill();
      for(const [y0,color] of [[65,'#92a283'],[77,'#537b67'],[92,'#305a50']]){
        c.fillStyle=color;c.beginPath();c.moveTo(0,100);
        for(let x=0;x<=256;x+=4)c.lineTo(x,y0+12*Math.sin(x*.019+y0)+5*Math.cos(x*.049+y0*.3));
        c.lineTo(256,106);c.lineTo(0,106);c.fill();
      }
      c.fillStyle=dark;c.font='bold 45px Georgia';c.fillText('PALOMA',128,153,221);
      c.font='bold 14px Arial';c.fillText('SINGLE ORIGIN',128,178);
      c.fillRect(45,187,166,1);c.font='10px monospace';c.fillText('WHOLE BEAN   /   ROAST 03',128,201);
      c.fillStyle=paper;c.font='bold 10px monospace';c.fillText('LOT 042  •  250 g',96,235);
    }else{
      c.fillStyle=paper;c.beginPath();c.moveTo(0,95);c.bezierCurveTo(62,44,146,128,256,57);c.lineTo(256,159);c.bezierCurveTo(157,219,76,121,0,172);c.fill();
      // Citrus wheel in cross-section, with an uneven pith and ten pulp segments.
      c.fillStyle='#f3e0a1';c.beginPath();c.arc(180,62,39,0,TAU);c.fill();
      for(let j=0;j<10;j++){
        c.fillStyle=j%2?'#df7128':'#f49c32';c.beginPath();c.moveTo(180,62);
        c.arc(180,62,33,j*TAU/10+.043,(j+1)*TAU/10-.043);c.closePath();c.fill();
      }
      c.fillStyle='#43705a';c.beginPath();c.ellipse(202,28,15,6,-.45,0,TAU);c.fill();
      c.fillStyle=dark;c.font='italic bold 51px Georgia';c.fillText('COSTA',116,139,218);
      c.fillStyle='#623e2a';c.font='bold 15px Arial';c.fillText('ORANGE SODA',120,188);
      c.fillStyle=paper;c.font='bold 10px monospace';c.fillText('SPARKLING   /   330 mL',94,235);
    }
    c.fillStyle='#f0e7c6';c.fillRect(180,216,61,31);c.fillStyle=dark;
    for(let i=0;i<22;i++)c.fillRect(184+i*2.4,220,i%4===1?1.8:.9,21);
  }
  function kraftGusset(c){
    c.save();c.translate(512,512);c.fillStyle='#bc9767';c.fillRect(0,0,256,256);
    finishOverlay(c,'plaster',256,256,.77);
    for(let i=0;i<15;i++){
      const x=(i*43+15)%256,y=(i*73)%165;
      const fold=c.createLinearGradient(x-4,0,x+7,0);fold.addColorStop(0,'rgba(83,58,34,0)');
      fold.addColorStop(.43,'rgba(84,55,28,.32)');fold.addColorStop(.56,'rgba(250,225,174,.32)');fold.addColorStop(1,'rgba(208,181,130,0)');
      c.fillStyle=fold;c.beginPath();c.moveTo(x-5,y);c.lineTo(x+7,y+22);c.lineTo(x-1,247);c.closePath();c.fill();
    }
    c.strokeStyle='#80633e';c.lineWidth=2;c.beginPath();c.moveTo(3,28);c.lineTo(28,62);c.lineTo(32,218);c.lineTo(0,247);c.stroke();
    c.restore();
  }

  // Each display owns its instance count. Geometry, packaging artwork and materials
// are shared between copies. All dimensions are in world metres.
const editions={
  coffee:['烘焙咖啡豆','PALOMA','SINGLE ORIGIN',85,.66,'#345540','#efb65f'],
  soda:['橘子汽水','COSTA','ORANGE SODA',18,.38,'#e26825','#ffdc82'],
  record:['黑胶唱片','PACIFIC','SIDE A  /  33 RPM',160,.85,'#23465b','#df8057'],
  meal:['塔可外带盒','CASA SOL','TAQUERIA',28,.45,'#e4ba81','#9e4332'],
  wax:['冲浪蜡','TIDELINE','COLD WATER WAX',42,.48,'#467f91','#efd99c'],
  soap:['洗衣液','FRESH','LAUNDRY WASH',32,.70,'#47867d','#f3d18e'],
  book:['海岸摄影集','WEST COAST','FIELD NOTES  /  VOL. 2',110,.72,'#485947','#ebc08c'],
  flowers:['鲜切花束','FLORA','CUT STEMS',65,.66,'#90545b','#ead29e'],
  notes:['封带现钞','VISTA','TREASURY  /  SERIES P',800,.30,'#7a8d75','#e0dec2'],
  gold:['铸造金条','AURUM','FINE GOLD  /  999.9',1400,1.45,'#c7933d','#ffe99b']
};
const productKeys=Object.keys(editions);
const wrapping=canvas(1024,1024,(c)=>{
  c.fillStyle='#fff';c.fillRect(0,0,1024,1024);
  kraftGusset(c);
  for(const [i,id] of productKeys.entries()){
    const [,brand,sub,,,base,ink]=editions[id],x=(i%4)*256,y=Math.floor(i/4)*256;
    c.save();c.translate(x,y);c.fillStyle=base;c.fillRect(0,0,256,256);
    if(id==='coffee'||id==='soda'){groceryWrapper(c,id);c.restore();continue;}
    if(id==='gold'||id==='notes'){
      const metal=id==='gold',bg=c.createLinearGradient(0,0,245,256);
      bg.addColorStop(0,metal?'#e3ac49':'#e2debb');bg.addColorStop(.37,metal?'#f5ca74':'#d1d5ad');
      bg.addColorStop(1,metal?'#c79238':'#e4dfc0');
      c.fillStyle=bg;c.fillRect(0,0,256,256);
      c.strokeStyle=metal?'#8c682f':'#5f7860';c.fillStyle=c.strokeStyle;
      c.lineWidth=metal?1.4:2.5;c.textAlign='center';
      if(metal){
        for(let k=0;k<42;k++){c.fillStyle=k%3?'#ffdc8e26':'#996a2520';c.fillRect((k*37)%209,(k*73)%256,27+k%12,1);}
        c.strokeRect(16,19,224,218);c.fillStyle='#82602d';
        c.beginPath();c.moveTo(105,74);c.lineTo(128,38);c.lineTo(151,74);c.closePath();c.stroke();
        c.font='bold 17px Georgia';c.fillText('PV',128,69);
        for(const [txt,y,size] of [['AURUM',107,31],['FINE GOLD',145,23],['999.9   /   1 kg',176,19],['PV  0418',211,14]]){
          c.font='bold '+size+'px Georgia';c.fillStyle='#ffe7a4';c.fillText(txt,129,y+2);c.fillStyle='#805e2e';c.fillText(txt,128,y);
        }
      }else{
        c.strokeRect(6,8,244,240);c.strokeRect(11,13,234,230);
        for(let k=0;k<33;k++){
          c.strokeStyle=k%2?'#6c886b66':'#8c9e7f88';c.lineWidth=1;c.beginPath();
          for(let x=15;x<=241;x+=2){const y=51+k*4.8+9*Math.sin(x*.13+k*.32);if(x===15)c.moveTo(x,y);else c.lineTo(x,y);}
          c.stroke();
        }
        c.fillStyle='#4a6a52';c.font='bold 15px Georgia';c.fillText('VISTA EXCHANGE',128,38);
        c.fillStyle='#dbd9b6';c.beginPath();c.ellipse(149,122,43,59,0,0,TAU);c.fill();c.strokeStyle='#648466';c.lineWidth=3;c.stroke();
        c.fillStyle='#617b5b';c.beginPath();c.moveTo(111,148);c.lineTo(136,103);c.lineTo(146,117);c.lineTo(157,92);c.lineTo(188,147);c.fill();
        c.font='bold 16px Georgia';c.fillText('PV',149,166);c.font='bold 21px Georgia';c.fillText('2',39,64);c.fillText('2',218,210);
        c.font='12px monospace';c.fillText('PV • 04813',68,206);c.font='bold 13px Georgia';c.fillText('PALM VISTA SCRIP',128,235);
      }
      c.restore();continue;
    }
    c.fillStyle=ink;c.strokeStyle=ink;c.lineWidth=2;c.strokeRect(9,9,238,238);
    c.textAlign='center';c.font='bold 12px Georgia';c.fillText('P A L M   V I S T A',128,34);
    c.save();c.beginPath();c.rect(18,45,220,85);c.clip();
    if(id==='record'){
      c.fillStyle=ink;c.beginPath();c.arc(160,82,45,0,TAU);c.fill();
      for(let j=0;j<5;j++){c.fillStyle=j%2?base:ink;c.fillRect(24+j*29,68+j*9,160,5);}
    }else{
      c.beginPath();c.arc(152,74,23,0,TAU);c.fill();
      for(let j=0;j<4;j++){c.beginPath();c.moveTo(12,108+j*7);c.bezierCurveTo(78,40+j*9,117,153+j*3,245,65+j*9);c.stroke();}
    }
    c.restore();c.fillStyle=ink;c.font='bold 40px Georgia';c.fillText(brand,128,166,220);
    c.font='bold 14px Arial';c.fillText(sub,128,190,224);
    c.fillRect(26,202,204,2);c.font='11px monospace';c.fillText('COASTLINE COLLECTION',128,224);
    c.restore();
  }
  for(const [i,id] of productKeys.slice(0,8).entries()){
    c.save();c.translate(i%4*256,780+Math.floor(i/4)*96);
    c.fillStyle='#eae3ca';c.fillRect(0,0,256,76);c.fillStyle='#315348';c.fillRect(0,0,19,76);
    c.font='bold 24px Arial';c.fillText(editions[id][1],28,30,144);
    c.font='14px monospace';c.fillText('STOCK  0'+(i+11),28,57);
    for(let k=0;k<21;k++)c.fillRect(179+k*3,12,k%3===1?2:1,47);
    c.restore();
  }
});
const productPaper=new T.MeshLambertMaterial({map:wrapping,vertexColors:true});
const bullionMetal=new T.MeshPhongMaterial({map:wrapping,vertexColors:true,specular:0xffdb8c,shininess:62});
const productGeometry=new Map();
function productShape(id){
  if(productGeometry.has(id))return productGeometry.get(id);
  const prev=batchTarget,parts=new Map(),mat=id==='gold'?bullionMetal:productPaper;
  batchTarget=parts;
  const piece=(g,col,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>{
    const data=bucket(mat),offset=data.uv.length;
    append(g,mat,col,x,y,z,w,h,d,rx,ry,rz);
    for(let i=offset;i<data.uv.length;i+=2){data.uv[i]=.90;data.uv[i+1]=.07;}
  };
  const block=(x,y,z,w,h,d,col,rz=0)=>piece(boxGeo,col,x,y,z,w,h,d,0,0,rz);
  const round=(x,y,z,r,h,col,rx=0)=>piece(diskGeo,col,x,y,z,r,h,r,rx);
  const profile=(radii,col,facets=24,scaleZ=1)=>{
    const g=new T.LatheGeometry(radii.map(([r,y])=>new T.Vector2(r,y)),facets);
    piece(g,col,0,0,0,1,1,scaleZ);g.dispose();
  };
  const i=productKeys.indexOf(id),l=((i%4)*256+2)/1024,r=l+252/1024,top=1-(Math.floor(i/4)*256+2)/1024,b=top-252/1024;
  const label=(w,h,y,z)=>quad([[-w/2,y,z],[w/2,y,z],[w/2,y+h,z],[-w/2,y+h,z]],mat,0xffffff,[l,b,r,b,r,top,l,top]);
  const lid=(w,d,y)=>quad([[-w/2,y,d/2],[w/2,y,d/2],[w/2,y,-d/2],[-w/2,y,-d/2]],mat,0xffffff,[l,b,r,b,r,top,l,top]);
  if(id==='coffee'){
    const shape=(width,depth,y)=>[[-width/2,y,depth/2],[width/2,y,depth/2],[width/2,y,-depth/2],[-width/2,y,-depth/2]];
    const rings=[shape(.17,.091,0),shape(.188,.106,.035),shape(.188,.106,.254),shape(.195,.027,.294)];
    for(let k=1;k<rings.length;k++)for(let j=0;j<4;j++){
      const a=rings[k-1],b=rings[k],h=(j+1)%4;
      const lo=.501,hi=.749,low=.251+a[j][1]/.294*.247,high=.251+b[j][1]/.294*.247;
      quad([a[j],a[h],b[h],b[j]],mat,[0xf2dfbf,0xfff2d7,0xf3dbb6][k-1],[lo,low,hi,low,hi,high,lo,high]);
    }
    block(0,.305,-.009,.197,.023,.034,0xc19767);label(.162,.207,.044,.0536);
  }else if(id==='soda'){
    profile([[0,0],[.048,0],[.062,.014],[.067,.035],[.067,.177],[.057,.197],[.060,.202],[0,.202]],0xe18535);
    round(0,.204,0,.06,.007,0xc7c8bd);block(0,.210,-.013,.021,.006,.036,0x696e68);
    // Wrap the label around the can so it follows the cylinder silhouette.
    for(let j=0;j<16;j++){
      const a=(j/16-.5)*2.6,z=(j+1)/16*2.6-1.3;
      const x0=.068*Math.sin(a),z0=.068*Math.cos(a),x1=.068*Math.sin(z),z1=.068*Math.cos(z);
      quad([[x0,.031,z0],[x1,.031,z1],[x1,.178,z1],[x0,.178,z0]],mat,0xffffff,[l+(r-l)*j/16,b,l+(r-l)*(j+1)/16,b,l+(r-l)*(j+1)/16,top,l+(r-l)*j/16,top]);
    }
  }else if(id==='notes'){
    block(0,.044,0,.31,.086,.16,0xd4d4b7);
    for(let j=0;j<8;j++)block(0,.009+j*.009,0,.311,.002,.161,0x9b9b83);
    lid(.308,.157,.088);block(-.058,.046,0,.055,.093,.165,0xe2b472);
    block(-.058,.0935,0,.051,.002,.032,0x966445);
  }else if(id==='gold'){
    const rings=[[.276,.133,0],[.292,.144,.012],[.245,.108,.074],[.232,.098,.081]];
    const edge=([w,d,y])=>[[-w/2,y,d/2],[w/2,y,d/2],[w/2,y,-d/2],[-w/2,y,-d/2]];
    for(let k=1;k<rings.length;k++){
      const a=edge(rings[k-1]),e=edge(rings[k]);
      for(let j=0;j<4;j++)quad([a[j],a[(j+1)%4],e[(j+1)%4],e[j]],mat,[0xf6c25c,0xb98228,0xcc8c29][k-1],Array(4).fill([.9,.07]).flat());
    }
    lid(.232,.098,.081);
  }else if(id==='record'){
    round(.051,.179,-.023,.153,.022,0x232925,Math.PI/2);
    block(0,.162,0,.323,.324,.028,0xc4a887);label(.315,.315,.005,.015);
  }else if(id==='wax'){
    profile([[0,0],[.065,0],[.071,.007],[.071,.038],[.074,.04],[.074,.047],[0,.047]],0xa7b8ab);
    lid(.093,.091,.048);
  }else if(id==='meal'){
    const w=.24,d=.15,h=.094;
    block(0,h/2,0,w,h,d,0xc29c6d);block(0,h+.008,0,w+.012,.018,d+.01,0xf2dcb0);
    block(0,h*.78,d*.51,w*.22,h*.37,.012,0xe7c285);lid(w*.89,d*.9,h+.018);
  }else if(id==='soap'){
    profile([[0,0],[.078,0],[.096,.024],[.096,.195],[.076,.241],[.034,.268],[.034,.282],[0,.282]],0x4c9d89,20,.7);
    round(0,.292,0,.039,.028,0xdac490);
    const handle=new T.TorusGeometry(.055,.014,7,16);piece(handle,0x599e8a,.081,.194,0,.83,1.3,1);handle.dispose();
    label(.117,.133,.062,.068);
  }else if(id==='book'){
    block(0,.15,0,.218,.289,.046,0xd6cbb2);
    for(const z of [-.026,.026])block(0,.152,z,.23,.303,.007,0x405c4d);
    block(-.113,.152,0,.012,.303,.057,0x8d6952);label(.22,.296,.003,.030);
  }else if(id==='flowers'){
    profile([[.019,0],[.024,.085],[.071,.19],[.094,.237]],0xc79f74,9);
    for(let j=0;j<7;j++){
      const a=j*2.4,x=.063*Math.sin(a),z=.060*Math.cos(a),y=.289+.048*Math.sin(j);
      block(x*.52,.198,z*.52,.008,.19,.008,0x4b7247,-x*2);
      piece(ellipt,0x70955a,x*.75,.232,z*.75,.03,.048,.014,0,a,-.7);
      for(let k=0;k<5;k++)piece(ellipt,[0xbc5461,0xffc77d,0xe7a3a0][j%3],x+.017*Math.sin(k*1.26),y,z+.017*Math.cos(k*1.26),.023,.022,.021);
      round(x,y+.017,z,.012,.011,0xe8b860);
    }
    block(0,.114,0,.081,.018,.073,0x935d45);
  }
  const g=geometry(parts.get(mat));batchTarget=prev;
  // Cast kilo ingots and strapped scrip fit in a hand when lifted.
  if(id==='gold')g.scale(.40,.17,.41);
  if(id==='notes')g.scale(.54,.49,.49);
  const shape={g,mat};productGeometry.set(id,shape);return shape;
}
function shelfTicket(f,id,u,y,v){
  const i=productKeys.indexOf(id),left=(i%4*256+1)/1024,right=left+254/1024;
  const top=1-(781+Math.floor(i/4)*96)/1024,bottom=top-74/1024;
  const a=f.pt(u-.123,v),b=f.pt(u+.123,v);
  quad([[a[0],y-.035,a[1]],[b[0],y-.035,b[1]],[b[0],y+.035,b[1]],[a[0],y+.035,a[1]]],
    productPaper,0xffffff,[left,bottom,right,bottom,right,top,left,top]);
}
function collectibleDisplay(f,id,room,stand,positions,options={}){
  const [name,,,cash,seconds]=editions[id],{g,mat}=productShape(id);
  const mesh=new T.InstancedMesh(g,mat,positions.length);
  mesh.name='Stock / '+name;mesh.castShadow=true;mesh.receiveShadow=true;
  const anchor=spot(f,...stand),parent=stockExtras||world;
  const origin=spot(f,0,0);mesh.position.set(origin.x,0,origin.z);mesh.rotation.y=f.yaw;
  // r128 does not derive bounding volumes from instance transforms.
  mesh.frustumCulled=false;parent.add(mesh);
  if(!stockExtras){const group=new T.Group();parent.add(group);group.add(mesh);trackInterior(mart,8.41,group);}
  const matrices=[];
  const grips=positions.map(([u,y,v,angle=0],i)=>{
    obj.position.set(u,y,v);obj.rotation.set(0,angle,0);obj.scale.set(1,1,1);obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);matrices.push(obj.matrix.clone());
    return {...spot(f,u,v),y:y+(id==='gold'||id==='notes'?.06:.14)};
  });
  const t={...anchor,name,cash,seconds,room,reach:options.reach||1.12,type:options.type||'goods',item:id,mesh,
    vaultStock:!!options.vault,grip:grips[grips.length-1],capacity:positions.length,ready:true,
    raise(progress){
      const i=mesh.count-1;if(i<0)return;
      const a=Math.max(0,(progress-.57)/.43);
      if(!a&&!this.lifted)return;
      const matrix=obj.matrix.copy(matrices[i]),e=matrix.elements;
      e[13]+=.14*a;e[14]+=.18*a;mesh.setMatrixAt(i,matrix);mesh.instanceMatrix.needsUpdate=true;
      this.lifted=a>0;
    },
    stock(n){this.raise(0);mesh.count=n;this.ready=n>0;this.grip=grips[Math.max(0,n-1)];},
    remaining(){return mesh.count;}
  };
  indoorTargets.push(t);return t;
}

    // Local artwork and moving props for Palm Vista Market. All signs share one atlas.
  function fitCornerMarket(f,name,retail){
    const ink='#f7eacd',green='#25584e',blue='#375d72',umber='#925239';
    const cards=[
      ['STAFF ONLY','STOCKROOM  /  RECEIVING',green],['SHIFT CLOSE','COUNT STATION   /   24-7',blue],
      ['A','BATCH   01',green],['B','BATCH   02',umber],['C','BATCH   03',blue],
      ['A','END OF SHIFT  /  TODAY',green],['B','END OF SHIFT  /  TODAY',umber],['C','END OF SHIFT  /  TODAY',blue],
      ['PALM VISTA','RETURNABLE  /  GLASS',umber],['FRUIT CO.','NAVELS   •   12 CT',green],
      ['SAVINGS','$1.49    /    2 FOR $2',umber],['CHECKOUT','PALM VISTA  /  01',green],
      ['THANK YOU','24/7 NEIGHBORHOOD MARKET',green],['GUM','MINT    /    79¢',blue],
      ['MILK CRATE','PROPERTY OF  /  PACIFIC DAIRY',blue],['SCAN  /  READY','SUBTOTAL     00.00',green]
    ];
    const art=textured(canvas(1024,512,c=>{
      cards.forEach(([title,sub,bg],i)=>{
        const x=i%4*256,y=Math.floor(i/4)*128;
        c.save();c.translate(x,y);c.fillStyle=bg;c.fillRect(0,0,256,128);
        c.fillStyle=ink;c.fillRect(9,7,238,2);c.fillRect(9,120,238,2);
        const slip=i>=5&&i<=7;
        if(slip){c.fillStyle='#ece1be';c.fillRect(0,0,256,128);c.fillStyle='#3a4a41';c.font='bold 13px monospace';c.fillText('24/7     SHIFT TICKET',12,20);
          c.fillRect(10,25,236,2);c.font='12px monospace';c.fillText('DAILY DEPOSIT',12,53);c.fillText('SHELF / BIN',12,75);c.fillText('----------------',12,99);
          c.fillText('CASH OFFICE',12,116);c.textAlign='center';c.font='bold 83px sans-serif';c.fillStyle=bg;c.fillText(title,207,101);
        }else if(i>=2&&i<=4){c.fillStyle=ink;c.font='bold 99px sans-serif';c.fillText(title,18,103);
          c.font='bold 15px monospace';c.fillText('ROUTE',130,48);c.font='16px monospace';c.fillText(sub,116,83);
        }else{c.textAlign='center';c.fillStyle=ink;c.font='bold 29px sans-serif';c.fillText(title,128,65,237);
          c.font='bold 12px sans-serif';c.fillText(sub,128,92,237);}
        c.restore();
      });
    }));
    function print(f,u,y,v,w,h,i){
      const l=f.pt(u-w/2,v),r=f.pt(u+w/2,v),x=i%4*256,y0=Math.floor(i/4)*128;
      const a=(x+1)/1024,b=1-(y0+127)/512,c=(x+255)/1024,d=1-(y0+1)/512;
      quad([[l[0],y-h/2,l[1]],[r[0],y-h/2,r[1]],[r[0],y+h/2,r[1]],[l[0],y+h/2,l[1]]],art,0xffffff,[a,b,c,b,c,d,a,d]);
    }
    function movable(label,build){
      const prev=batchTarget,parts=new Map();batchTarget=parts;
      try{build();}finally{batchTarget=prev;}
      const g=new T.Group();finishBatch(parts,g,label);stockExtras.add(g);return g;
    }
    function partition(from,to){
      const u=(from+to)/2,w=to-from;
      f.b(u,1.76,-4.4,w,3.26,.17,0xcbc4a3);
      f.b(u,.73,-4.28,w,.99,.07,0x87a08c);f.b(u,1.29,-4.27,w,.077,.09,0xcfaa7d);
      f.b(u,.25,-4.27,w,.18,.085,0x596c60);
      barrier(f,u,-4.4,w,.17);
    }
    partition(-7.73,-.04);partition(1.68,7.73);
    f.b(.82,2.98,-4.4,1.72,.84,.17,0xc7bd9c);
    for(const u of [-.04,1.68])f.b(u,1.4,-4.36,.075,2.52,.27,0x385c52);
    f.b(.82,2.64,-4.36,1.77,.10,.28,0x385c52);
    print(f,.82,2.94,-4.29,1.63,.40,0);
    const leaf=frame(...f.pt(1.69,-4.47),f.yaw+Math.PI/2);
    leaf.b(.73,1.37,0,1.44,2.42,.085,0x658478);leaf.b(.74,1.82,.048,.49,.62,.025,0x304d4a);
    leaf.b(.75,.63,.052,1.24,.64,.026,0x9da898);leaf.b(.33,1.18,.088,.30,.043,.074,0xb9baa3);
    barrier(f,1.69,-5.18,.11,1.47,2.60);
    // A concrete floor and orange dispatch bench distinguish the warehouse at a glance.
    f.b(0,.154,-6.42,15.42,.041,3.73,0x969889);
    for(const u of [-5.1,-1.6,1.9,5.4])f.b(u,.176,-6.42,.014,.004,3.72,0x747e76);
    f.b(0,1.78,-8.28,15.50,3.20,.14,0x9d9e8e);
    for(const y of [.71,1.24,1.77,2.30,2.83]){
      f.b(0,y,-8.198,15.40,.015,.014,0x7b877b);
      for(let k=0;k<12;k++)f.b(-7.36+k*1.30+(Math.round(y*2)%2)*.48,y-.258,-8.195,.018,.49,.017,0x929a8c);
    }
    for(const u of [-4.9,.4,5.3]){
      f.b(u,3.11,-6.64,2.04,.095,.23,0x747e72);f.b(u,3.051,-6.64,1.86,.029,.18,0xf4e8c5);
      const spot=f.pt(u,-6.64);ceilingSources.push({x:spot[0],z:spot[1],y:2.96});
    }
    print(f,.61,2.74,-8.17,2.27,.42,1);
    function carton(u,y,v,w,h,d,i){
      f.b(u,y+h/2,v,w,h,d,i%2?0xb69765:0xaf8053);
      f.b(u,y+h+.006,v,.12,.015,d+.009,0xd8bb86);
      f.b(u,y+h*.72,v+d/2+.006,.125,h*.54,.012,0xd8bb86);
      print(f,u-w*.16,y+h*.51,v+d/2+.016,w*.51,h*.46,i%2?9:8);
    }
    for(const side of [-1,1]){
      const u=side*6.31;
      for(const k of [-.63,.63])f.b(u+k,.24,-7.03,.14,.12,1.38,0x806844);
      for(let k=0;k<5;k++)f.b(u-.72+k*.35,.33,-7.03,.27,.08,1.38,0xb59362);
      for(let k=0;k<2;k++)for(let j=0;j<2;j++)carton(u-.42+j*.84,.37+k*.45,-7.08,.79,.44,.83,j+k);
      carton(u-.31,1.27,-7.10,.70,.42,.66,1);
      barrier(f,u,-7.08,1.76,1.4,1.72);
    }
    // Exposed electrical conduit and loading labels tie the counting stations to the receiving bay.
    f.b(0,2.31,-8.139,14.96,.037,.046,0xaeb6a7);
    for(const x of [-6.4,-4.7,-3.1,-1.4,.2,1.9,3.5,5.1,6.7])f.b(x,2.31,-8.113,.041,.064,.045,0x65756a);
    for(const x of [-4.65,2.16]){
      f.b(x,2.01,-8.153,.039,.60,.058,0xa6af9f);f.b(x,1.68,-8.130,.17,.18,.065,0x67796d);
    }
    for(const u of [-6.19,6.18]){
      f.b(u,1.99,-7.93,2.01,.073,.51,0x7b8877);
      for(const x of [-.86,.86]){f.b(u+x,1.86,-8.02,.061,.23,.33,0x57695e);}
      for(let i=0;i<3;i++)carton(u+(i-1)*.57,2.04,-7.99,.52,.35+(i%2)*.1,.38,i);
    }
    const us=[-2.80,.55,3.90];
    us.forEach((u,slot)=>{
      const bench=-7.62;
      f.b(u,.99,bench,1.97,.095,.75,0x997f60);f.b(u,.91,bench+.35,1.98,.095,.064,0xb57c46);
      f.b(u,.42,bench,1.88,.055,.69,0x8f9886);
      for(const a of [-.90,.90])for(const b of [-.31,.31])f.b(u+a,.62,bench+b,.066,.78,.068,0x626f62);
      barrier(f,u,bench,1.97,.76,1.17);
      f.b(u,1.076,bench,1.45,.076,.62,0x59645a);
      for(const a of [-.68,.68])f.b(u+a,1.16,bench,.071,.16,.61,0xb4aa8d);
      f.b(u,1.155,bench-.27,1.40,.16,.053,0xb9ac8d);
      print(f,u,1.75,-8.18,.92,.42,slot+2);
      print(f,u,.89,bench+.394,.37,.16,slot+2);
      carton(u-.26,.46,bench,.69,.29,.47,slot);
      const pouch=movable('24/7 / canvas pouch '+'ABC'[slot],()=>{
        const shades=[0x688777,0xa26f52,0x657b8a];
        const cloth=shades[slot],edge=0x51594e;
        // Gusseted cloth sides widen under the seal, with darker tucks under the zipper.
        const ring=(w,d,y,slide)=>[[-w+.09,d],[-w,d-.055],[-w,-d+.066],[-w+.10,-d],[w-.10,-d],[w,-d+.066],[w,d-.055],[w-.09,d]].map(([du,dv])=>{
          const pos=f.pt(u+du+slide,bench+dv);return [pos[0],y,pos[1]];
        });
        const layers=[ring(.507,.197,1.12,0),ring(.535,.236,1.20,.004),ring(.501,.185,1.34,-.003),ring(.445,.055,1.43,.031)];
        for(let k=0;k<3;k++)for(let j=0;j<8;j++){
          const h=(j+1)%8;
          quad([layers[k][h],layers[k][j],layers[k+1][j],layers[k+1][h]],surface,k===0?edge:cloth);
        }
        // Rolled zipper tape, stitched end tabs and twin webbing handles.
        f.b(u+.03,1.431,bench,.90,.028,.105,edge);
        f.b(u+.03,1.450,bench,.872,.015,.028,0xd3ad68);f.b(u+.42,1.449,bench+.048,.068,.023,.092,0x5c5340);
        for(const a of [-.19,.19])f.b(u+a,1.482,bench-.002,.056,.102,.047,edge);
        f.b(u,1.54,bench-.002,.43,.043,.052,edge);
        f.b(u,1.244,bench+.231,.30,.093,.017,0xdac89f);
        print(f,u,1.243,bench+.244,.248,.079,slot+2);
        for(const side of [-1,1])for(let i=0;i<5;i++){
          f.b(u+side*(.456-.006*i),1.164+i*.034,bench+.210-i*.004,.018,.016,.012,0xc2ae82);
        }
      });
      indoorTargets.push({...spot(f,u,-6.66),grip:{...spot(f,u,bench+.17),y:1.40},slot,type:'dropbox',room:name,name:'交班袋 '+'ABC'[slot],cash:1950,seconds:1.05,reach:1.12,setEmpty:empty=>{pouch.visible=!empty;}});
    });
    // Checkout hardware faces the customer, while the clerk has a clear exit behind it.
    const u=-.95,v=-1.93;
    f.b(u,.63,v,1.60,.95,.82,0x417161);f.b(u,1.123,v,1.67,.082,.85,0xd4c3a5);
    f.b(u,.82,v+.425,1.52,.055,.031,0xd7b377);print(f,u,.60,v+.427,1.39,.28,12);
    barrier(f,u,v,1.60,.82,1.32);
    f.b(u-.25,1.249,v,.59,.16,.44,0x42504c);
    f.b(u-.25,1.475,v-.06,.075,.37,.083,0x56615a);f.b(u-.25,1.595,v-.060,.52,.30,.075,0x354642);
    print(f,u-.25,1.595,v-.016,.462,.247,15);
    f.b(u+.07,1.175,v+.210,.27,.028,.265,0x354b4b);f.b(u+.075,1.193,v+.21,.21,.014,.112,0x869895);
    f.b(u+.075,1.204,v+.22,.196,.008,.014,0xae6453);
    f.b(u+.45,1.341,v+.078,.59,.36,.045,0x916444);
    const slips=[0,1,2].map(i=>movable('24/7 / shift ticket',()=>print(f,u+.45,1.34,v+.106,.52,.26,5+i)));
    // Drawer's divisions and banknotes can be seen when the tray opens.
    const drawer=movable('24/7 / cash drawer',()=>{
      f.b(u-.25,1.182,v+.22,.58,.051,.37,0x3f4940);
      f.b(u-.25,1.215,v+.399,.58,.093,.027,0x45594e);
      for(const a of [-.27,-.09,.09,.27])f.b(u-.25+a,1.222,v+.22,.019,.064,.34,0x697366);
    });
    const notes=movable('24/7 / drawer contents',()=>{
      for(const [i,tint] of [0x849e78,0xb8ad87,0x9ca99a].entries()){
        const center=u-.43+i*.18;
        f.b(center,1.222,v+.258,.151,.021,.221,tint);
        f.b(center,1.235,v+.259,.111,.005,.167,0xd5d2ad);
        f.b(center,1.239,v+.259,.069,.004,.09,tint);
        f.b(center,1.243,v+.210,.135,.005,.015,0x798278);
      }
    });
    drawer.add(notes);
    const origin=spot(f,0,0),front=spot(f,0,.24);
    let emptied=false;
    const openDrawer=p=>{const t=emptied?1:Math.min(1,Math.max(0,p));drawer.position.set((front.x-origin.x)*t,0,(front.z-origin.z)*t);};
    const register={...spot(f,u,v+.81),grip:{...spot(f,u-.25,v+.45),y:1.24},type:'store',name:'24/7 便利店收银台',cash:1450,room:name,reach:1.55,seconds:1.6,
      setShift(slot){slips.forEach((s,i)=>s.visible=i===slot);},
      setOpenFraction:openDrawer,
      setEmpty(open){emptied=open;notes.visible=!open;openDrawer(open?1:0);}
    };
    register.setShift(0);indoorTargets.push(register);
    retail.staffDoor=spot(f,.82,-4.60);
    retail.inStockroom=(x,z)=>Math.abs(z-18.5)<7.8&&x< -17.08&&x> -20.91;
  }

  // Layered shop-window artwork. The rear room, merchandise, reflections,
  // transoms and mullions share a single 1024-pixel strip per facade family.
  const shopPanes={};
  for(const kind of ['market','bank','cinema','retail']){
    shopPanes[kind]=textured(canvas(1024,256,(c,w,h)=>{
      const fill=(x,y,ww,hh,ink)=>{c.fillStyle=ink;c.fillRect(x,y,ww,hh);};
      const path=(verts,ink)=>{c.fillStyle=ink;c.beginPath();verts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fill();};
      const grad=c.createLinearGradient(0,0,0,h);
      grad.addColorStop(0,kind==='cinema'?'#263c40':'#375359');
      grad.addColorStop(.43,kind==='market'?'#778580':kind==='cinema'?'#576865':'#819090');
      grad.addColorStop(1,kind==='cinema'?'#465555':'#46636a');c.fillStyle=grad;c.fillRect(0,0,w,h);
      path([[0,0],[w,0],[w-80,40],[86,40]],'#364e51');
      for(let i=0;i<7;i++){const xx=i*166+10;path([[xx,4],[xx+78,4],[xx+57,8],[xx-4,8]],'#bdc8b8');}
      const neutrals=['#9f795c','#b88969','#a3956c','#88986c','#80988e','#aab6a7','#ba9e78','#a46c5b','#a9aaa0'];
      if(kind==='market'||kind==='retail'){
        const shelves=kind==='market'?[19,218,427]:[29,266,497,729];
        for(const [i,x] of shelves.entries()){
          const ww=kind==='market'?182:197,begin=66+(i%2)*7;
          fill(x-3,begin-7,ww+6,152,'#586564');fill(x,begin,ww,146,'#485753');
          for(let tier=0;tier<4;tier++){
            const y=begin+22+tier*34;
            for(let j=0;j<14;j++){
              const px=x+6+j*(ww-11)/14,ph=10+Math.floor(rand()*11),pw=5+Math.floor(rand()*5),ink=pick(neutrals);
              fill(px,y-ph,pw,ph,ink);fill(px+1,y-ph+2,pw-2,2,'rgba(236,228,182,.62)');
              if((j+tier)%4===0){fill(px+2,y-ph-3,pw-4,3,'#6d7b71');fill(px+1,y-ph*.41,pw-2,3,'#c8c1a3');}
              else fill(px+2,y-ph*.56,pw-4,2,'rgba(60,67,62,.55)');
            }
            fill(x,y+1,ww,3,'#c2bca3');fill(x,y+4,ww,4,'#677b79');
            for(let j=0;j<8;j++)fill(x+6+j*22,y+2,6,2,'#e3c992');
          }
        }
        if(kind==='market'){
          fill(654,40,345,177,'#4e6666');fill(658,17,338,26,'#d1cbb5');
          lettering(c,'C O L D    D R I N K S',827,30,283,14,'#3f6767','Arial',800);
          for(let i=0;i<4;i++){
            const x=661+i*84;fill(x,44,82,167,'#a8b8ad');fill(x+4,48,74,159,'#5e7978');
            for(let row=0;row<4;row++){const y=77+row*36;for(let j=0;j<6;j++){const px=x+9+j*10,co=pick(neutrals);fill(px,y-12,7,16,co);fill(px+2,y-15,3,3,'#d2c4a0');fill(px+1,y-3,5,3,'#e5d0a3');}fill(x+5,y+5,70,3,'#a9b4a6');}
            fill(x+68,108,4,35,'#c5c9b7');
          }
        }
      } else if(kind==='bank'){
        fill(48,77,922,88,'#8d9993');
        for(let i=0;i<5;i++){const x=74+i*195;fill(x,80,108,62,'#788886');fill(x+5,84,99,53,'#95a19a');fill(x+31,150,47,22,'#394f52');fill(x+37,153,35,15,'#637b77');fill(x+49,170,6,6,'#485655');}
        fill(30,178,956,9,'#b2a28b');fill(42,187,940,35,'#737a70');
        for(let i=0;i<6;i++){
          const x=i*w/6,down=[69,103,70,48,97,65][i];fill(x+3,22,w/6-6,down,'rgba(160,169,159,.83)');
          for(let yy=24;yy<down+19;yy+=7){fill(x+3,yy,w/6-6,2,'#788c89');fill(x+3,yy+2,w/6-6,1,'#c0c5af');}
          fill(x+w/6-14,22,1,down+12,'#c0bda9');
        }
      } else {
        // Four recessed brass-framed cinema door pairs and a centered ticket booth.
        fill(0,53,w,157,'#555b52');
        for(const x of [27,193,686,851]){
          fill(x,55,145,156,'#a78f60');fill(x+3,58,139,150,'#37494a');
          for(let k=0;k<2;k++){
            const xx=x+5+k*68;fill(xx,60,64,144,'#a99873');fill(xx+3,63,58,111,'#3c5657');
            fill(xx+4,66,55,23,'#78918a');fill(xx+5,178,54,23,'#716f5d');fill(xx+6,137,54,4,'#bfad7d');
            fill(xx+(k?9:48),124,3,24,'#d1bb87');
          }
        }
        for(const x of [380,603]){
          fill(x,67,48,80,'#b49d6c');fill(x+3,70,42,74,'#a3684d');fill(x+5,73,38,49,'#658681');
          c.fillStyle='#d5ac68';c.beginPath();c.arc(x+26,88,11,0,TAU);c.fill();fill(x+5,125,38,3,'#e2cfa4');
        }
        fill(451,62,123,146,'#b4a077');fill(456,69,113,92,'#738b86');
        fill(459,73,107,43,'#89a098');fill(510,70,4,89,'#baae88');fill(444,161,138,8,'#d2b88a');fill(450,169,125,41,'#827b66');
        lettering(c,'T I C K E T S',513,50,119,14,'#e8d4a7','Arial',800);
      }
      for(let i=0;i<6;i++){
        const x=i*w/6;
        c.save();c.beginPath();c.rect(x+2,0,w/6-4,h);c.clip();
        const glaze=c.createLinearGradient(x,0,x+w/6,h*.5);
        glaze.addColorStop(0,'rgba(136,188,192,.22)');glaze.addColorStop(.38,'rgba(184,212,190,.13)');glaze.addColorStop(1,'rgba(65,125,146,.13)');
        c.fillStyle=glaze;c.fillRect(x,0,w/6,h);
        path([[x+8,2],[x+45,2],[x+114,h],[x+84,h]],'rgba(210,225,212,.052)');
        c.restore();
      }
      fill(0,0,w,5,'#475e60');fill(0,35,w,3,'#879993');
      for(let i=0;i<=6;i++){const x=i*(w/6);fill(x-2,0,4,h,'#677c78');fill(x-1,0,1,h,'#c1c6ae');}
      fill(0,h-14,w,14,'#697c75');fill(0,h-15,w,2,'#a0ac9f');
      grain(c,w,h,3800,.08);
    }));
  }
  function storefront(f,width,title,sub,bg,fg,acc,awning=false){
    storePortals(f,width);
    f.b(0,.44,.045,width,.68,.16,0x9a8476);
    const shopKind=title.includes('MART')||title.includes('MARKET')?'market':title.includes('PACIFIC BANK')||title.includes('PACIFIC NATIONAL')?'bank':'retail';
    const center=f.pt(0,.115);
    panel(center[0],1.84,center[1],width-.6,2.3,f.yaw,shopPanes[shopKind]);
    for(let bay=1;bay<6;bay++)f.b((bay/6-.5)*(width-.6),1.84,.146,.046,2.31,.051,0x81958c);
    f.b(0,3.3,.28,width+.24,.19,.77,0xc2b4a0);
    if(awning){
      const [x,z]=f.pt(0,0);
      if(Math.hypot(x,z)<55)canvasAwning(f,width,3.52,1.30,acc);
      else{
        f.b(0,3.11,.65,width,.22,1.35,acc);
        for(let u=-width/2+.4;u<width/2-.3;u+=1.45)f.b(u,2.97,1.24,.64,.36,.17,0xfcdfb4);
      }
    }
    f.sign(0,3.98,.12,width-.42,1.1,title,words(title,sub,bg,fg,acc));
    for(const u of [-width*.42,width*.42])f.b(u,1.75,.19,.20,3.23,.28,0xd9d4c1);
    f.b(width*.23,1.49,.175,1.15,2.59,.10,0x839388);
    f.b(width*.23,1.53,.235,.98,2.34,.035,0x36585b);
    f.b(width*.23,1.37,.263,.94,.07,.051,0xb3ad96);
    f.b(width*.23+.32,1.25,.285,.035,.45,.045,0xe1d5bc);
  }
  // Four hand-authored corner landmarks anchor the starting intersection.
  // A continuous doorway connects the sidewalk to the sales floor under the upper facade.
  building(-24.1,18.5,23,15.7,5.15,0xe5d7b9,-1,3.48,false);
  box(-28.31,1.79,18.5,14.55,3.44,15.69,0x986c56);
  box(-16.84,1.79,26.24,8.42,3.44,.21,0x93735c);
  const groceryName='24/7 便利店';
  const mart=frame(-12.58,18.5,Math.PI/2);
  const northMart=frame(-26.1,10.63,Math.PI);
  storefront(northMart,18.64,'PALM VISTA MARKET','OPEN 24 HOURS    •    805 / 447','#dedac0','#375d53','#d19b48');

  // One small print atlas carries the labels, price cards and awning lettering.
  const printLayouts=[
    ['PALMA','TOMATOES','#c54b33','#fff0bd','produce'],
    ['TIDE','CLUB SODA','#3a8092','#e5ebcc','drink'],
    ['DESERT','CORN CHIPS','#e6ad53','#663c35','snack'],
    ['SOL','ESPRESSO','#38675b','#e8d4a4','coffee'],
    ['SUNRISE','ORANGE JUICE','#db8c39','#fff2cc','produce'],
    ['SEASIDE','SEA SALT','#7192a1','#f1e8d5','snack'],
    ['OLIVE','PANTRY','#7b865e','#f1e1b0','coffee'],
    ['MILK','FARM DAIRY','#d0d8ba','#395d70','drink'],
    ['99¢','EACH','#e8bb58','#493d30','price'],
    ['$2.49','SPECIAL','#f6d687','#624637','price'],
    ['COLD DRINKS','ICE COLD • FRESH DAILY','#2e605a','#f3dab0','band'],
    ['GROCERY','PANTRY    /    PRODUCE','#a15436','#ffdeaa','band'],
    ['CAFÉ','BREWED LOCALLY','#e0ba81','#45594a','band'],
    ['OPEN','24 HOURS','#234b44','#ffe6ab','band'],
    ['COAST COLA','CHILLED','#af503b','#f9dab0','drink'],
    ['FRESH','CALIFORNIA','#e8a44f','#38584c','produce']
  ];
    // The shop print atlas also carries the large surfaces seen in interaction views.
  // Keeping these together avoids individual draws for seams, grime and edge labels.
  const shopPrints={gate:[2,514,1020,250],peg:[2,771,376,145],rail:[2,921,376,42],
    pad:[385,770,435,250],ledger:[828,771,193,246]};
  function finishOverlay(c,material,w,h,strength){
    c.save();c.globalCompositeOperation='multiply';c.globalAlpha=strength;
    paintFinish(c,material,0,0,w,h);c.restore();
  }
  function drawFixturePrints(c){
    let seed=61239;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    function tile(key,draw){
      const [x,y,w,h]=shopPrints[key];
      c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();draw(w,h);c.restore();
    }
    tile('gate',(w,h)=>{
      c.fillStyle='#b8c3bc';c.fillRect(0,0,w,h);finishOverlay(c,'metal',w,h,.95);
      // Grease collects in the guides; the rubber bottom edge picks up road dust.
      for(let row=0;row<13;row++){
        const y=row*h/13,pitch=h/13,g=c.createLinearGradient(0,y,0,y+pitch);
        g.addColorStop(0,'rgba(40,54,54,.49)');g.addColorStop(.12,'rgba(255,252,232,.22)');
        g.addColorStop(.53,'rgba(222,228,222,.09)');g.addColorStop(.88,'rgba(42,53,50,.04)');
        g.addColorStop(1,'rgba(31,43,42,.52)');c.fillStyle=g;c.fillRect(0,y,w,pitch+.3);
        for(const end of [8,w-18]){
          c.fillStyle='#56605a';c.fillRect(end,y+5,7,2);c.fillStyle='#cad0bf';c.fillRect(end+1,y+5,4,.8);
        }
      }
      for(let i=0;i<620;i++){
        const edge=i%3!==0,x=edge?(i%2?w-rand()**2*65:rand()**2*65):rand()*w;
        const y=edge?rand()*h:h-rand()**2*h*.72;
        c.fillStyle=i%5?'rgba(104,80,58,.28)':'rgba(214,221,207,.7)';
        c.fillRect(x,y,1+rand()*6,.5+rand()*1.7);
      }
      for(const x of [19,w-23]){
        c.fillStyle='rgba(60,66,59,.27)';c.fillRect(x,0,3,h);
        c.fillStyle='rgba(220,222,203,.35)';c.fillRect(x+5,0,2,h);
      }
      c.fillStyle='#52615c';c.font='bold 12px monospace';c.fillText('PV  /  ROLLING STEEL',48,h-21);
      c.fillStyle='#444c47';c.fillRect(0,h-7,w,7);
    });
    tile('peg',(w,h)=>{
      c.fillStyle='#c5c7ad';c.fillRect(0,0,w,h);finishOverlay(c,'metal',w,h,.75);
      for(let y=5;y<h;y+=9)for(let x=5;x<w;x+=9){
        c.fillStyle='#e0e1c9';c.fillRect(x,y+1.5,2,2);c.fillStyle='#686e60';c.fillRect(x,y,2,2);
      }
    });
    tile('rail',(w,h)=>{
      c.fillStyle='#ddd7b8';c.fillRect(0,0,w,h);finishOverlay(c,'metal',w,h,.60);
      c.fillStyle='#769084';c.fillRect(0,1,w,4);c.fillStyle='#64776a';c.fillRect(0,h-5,w,5);
      for(let i=0;i<3;i++){
        const x=9+i*125;c.fillStyle='#f6e9be';c.fillRect(x,7,89,26);
        c.fillStyle='#ad6547';c.fillRect(x,7,4,26);c.fillStyle='#434f45';
        c.font='bold 15px Arial';c.fillText(['1.49','2.49','1.99'][i],x+7,24);
        for(let j=0;j<18;j++)c.fillRect(x+44+j*2,12,1+(j%5===0),13);
      }
    });
    tile('pad',(w,h)=>{
      c.fillStyle='#50675a';c.fillRect(0,0,w,h);finishOverlay(c,'cloth',w,h,.95);
      const g=c.createRadialGradient(w*.48,h*.52,18,w*.48,h*.52,w*.57);
      g.addColorStop(0,'rgba(192,172,124,.21)');g.addColorStop(1,'rgba(14,30,22,.41)');c.fillStyle=g;c.fillRect(0,0,w,h);
      c.strokeStyle='#ac9e76';c.lineWidth=1.5;c.setLineDash([5,4]);c.strokeRect(7,7,w-14,h-14);c.setLineDash([]);
      c.fillStyle='#c2b892';c.font='bold 10px monospace';c.fillText('N.E.   /   INSPECTION',15,h-18);
      for(let i=0;i<52;i++){c.fillStyle='rgba(224,210,165,.45)';c.fillRect(17+i*5,16,1,i%5?4:9);}
    });
    tile('ledger',(w,h)=>{
      c.fillStyle='#ddd1ae';c.fillRect(0,0,w,h);finishOverlay(c,'plaster',w,h,.37);
      c.fillStyle='#40584e';c.fillRect(10,10,w-20,29);c.fillStyle='#ecdebb';c.font='bold 14px Georgia';c.fillText('NIGHT EXCHANGE',22,30);
      c.fillStyle='#645c49';c.font='10px monospace';c.fillText('RECEIVING BOOK     No. 041',10,56);
      for(let j=0;j<10;j++){const y=70+j*15;c.fillStyle='#aaa58e';c.fillRect(10,y,w-20,1);
        if(j<5){c.strokeStyle='#626d69';c.beginPath();c.moveTo(18,y-2);for(let k=0;k<16;k++)c.lineTo(18+k*2.6+rand(),y-2-rand()*4);c.stroke();}}
      c.strokeStyle='#97644a';c.save();c.translate(w-42,h-38);c.rotate(-.13);c.strokeRect(-28,-10,55,19);
      c.fillStyle='#97644a';c.font='11px monospace';c.fillText('CHECKED',-24,3);c.restore();
    });
  }
  function printPatch(f,points,key,tint=0xffffff,v0=0,v1=1){
    const [x,y,w,h]=shopPrints[key],l=(x+1)/1024,r=(x+w-1)/1024;
    const low=1-(y+h-1-v0*(h-2))/1024,high=1-(y+h-1-v1*(h-2))/1024;
    const pts=points.map(([u,py,v])=>{const [px,pz]=f.pt(u,v);return [px,py,pz];});
    quad(pts,printed,tint,[l,low,r,low,r,high,l,high]);
  }
  function printFront(f,u,y,v,w,h,key){
    printPatch(f,[[u-w/2,y-h/2,v],[u+w/2,y-h/2,v],[u+w/2,y+h/2,v],[u-w/2,y+h/2,v]],key);
  }
  function printTop(f,u,y,v,w,d,key){
    printPatch(f,[[u-w/2,y,v+d/2],[u+w/2,y,v+d/2],[u+w/2,y,v-d/2],[u-w/2,y,v-d/2]],key);
  }
  function rollerCurtain(f,u,base,v,w,h,rows,tint,rolled){
    // One continuous UV field across folded metal. The raised curtain shows
    // only its bottom leaves and the same rubber hem as the lowered gate.
    for(let j=0;j<rows;j++){
      const profile=[[0,.004],[.15,.043],[.77,.034],[1,.004]];
      for(let k=1;k<profile.length;k++){
        const [a,da]=profile[k-1],[b,db]=profile[k],lo=(j+a)/rows,hi=(j+b)/rows;
        printPatch(f,[[u-w/2,base+h*lo,v+da],[u+w/2,base+h*lo,v+da],
          [u+w/2,base+h*hi,v+db],[u-w/2,base+h*hi,v+db]],'gate',tint,
          rolled?lo*rows/13:lo,rolled?hi*rows/13:hi);
      }
    }
  }

  const printed=textured(canvas(1024,1024,(c)=>{
    drawFixturePrints(c);
    const drawMark=(x,y,r,fg,bg,kind)=>{
      c.fillStyle=fg;c.beginPath();c.arc(x,y,r,0,TAU);c.fill();
      c.strokeStyle=bg;c.lineWidth=3;c.beginPath();
      if(kind==='produce'){for(let a=0;a<7;a++){c.moveTo(x,y);c.lineTo(x+r*.75*Math.cos(a*TAU/7),y+r*.75*Math.sin(a*TAU/7));}}
      else if(kind==='snack'){c.moveTo(x-r*.62,y+r*.4);c.lineTo(x-r*.08,y-r*.72);c.lineTo(x+r*.64,y+r*.38);c.closePath();}
      else if(kind==='drink'){for(let a=-1;a<2;a++){c.moveTo(x-r*.67,y+a*5);c.quadraticCurveTo(x-r*.13,y-5+a*5,x+r*.2,y+a*5);c.lineTo(x+r*.59,y-2+a*5);}}
      else {c.ellipse(x,y,r*.55,r*.78,.6,0,TAU);c.moveTo(x-r*.28,y+r*.59);c.quadraticCurveTo(x+r*.28,y,x+r*.22,y-r*.56);}
      c.stroke();
    };
    printLayouts.forEach(([title,sub,bg,fg,kind],i)=>{
      c.save();c.translate(i%4*256,(i>>2)*128);c.beginPath();c.rect(0,0,256,128);c.clip();
      c.fillStyle=bg;c.fillRect(0,0,256,128);
      if(kind==='price'){c.fillStyle='#fbe2a3';c.fillRect(5,5,246,118);lettering(c,title,125,61,222,88,fg);lettering(c,sub,126,108,223,13,fg);}
      else if(kind==='band'){c.fillStyle=fg;c.fillRect(0,119,256,3);lettering(c,title,128,53,239,46,fg);lettering(c,sub,128,99,230,15,fg);}
      else {c.fillStyle=fg;c.fillRect(0,4,256,3);c.fillRect(0,117,256,3);
        finishOverlay(c,kind==='drink'?'metal':'plaster',256,128,.56);
        c.fillStyle=fg;c.globalAlpha=.22;c.fillRect(7,9,4,104);c.fillRect(245,9,2,104);c.globalAlpha=1;
        drawMark(128,34,19,fg,bg,kind);lettering(c,title,128,76,220,40,fg,'Arial',900);lettering(c,sub,128,103,204,13,fg);
        c.globalAlpha=.28;for(let k=0;k<7;k++){c.fillRect(10+k*3,91,1,17);c.fillRect(236-k*2,16,1,10);}}
      c.restore();
    });
  }));
  function printedFace(f,u,y,v,w,h,slot){
    const [px,pz]=f.pt(u,v),dx=Math.cos(f.yaw)*w/2,dz=-Math.sin(f.yaw)*w/2;
    const a=(slot%4*256+1)/1024,b=1-((slot>>2)*128+127)/1024,c=a+254/1024,d=b+126/1024;
    quad([[px-dx,y-h/2,pz-dz],[px+dx,y-h/2,pz+dz],[px+dx,y+h/2,pz+dz],[px-dx,y+h/2,pz-dz]],printed,0xffffff,[a,b,c,b,c,d,a,d]);
  }
  // Ambient occlusion is painted into the tiles and shelf bases so the interior
  // stays legible in shade during the day and under cooler lamps at night.
  const tileInterior=textured(canvas(128,128,(c,w,h)=>{
    c.fillStyle='#9f9b89';c.fillRect(0,0,w,h);
    for(let k=0;k<4;k++){let x=k%2*64,y=(k>>1)*64;c.fillStyle=k===1?'#d4cbae':'#d1c9af';c.fillRect(x+1.25,y+1.25,62.5,62.5);}
  },true));
  ground(-16.79,18.5,8.45,15.53,.131,tileInterior,6,21);
  mart.b(0,3.39,-4.2,15.59,.17,8.43,0xbab8a4);
  ceilingFinish(mart,0,-4.2,15.49,8.36,3.299);
  for(const v of [-1.15,-3.15])for(const u of [-5.4,-.55,4.3]){
    mart.b(u,3.23,v,2.14,.12,.28,0x83928b);
    mart.b(u,3.151,v,2.0,.038,.20,0xffe9bc);
    const spot=mart.pt(u,v);ceilingSources.push({x:spot[0],z:spot[1],y:3.06});
  }
  // Refrigerators at the rear with stainless dividers, individual doors, pull
  // handles and stocked shelves. Cartons and cans have distinct silhouettes.
  const packagePalette=[0xbd4c39,0x537f89,0xd39350,0x456957,0xcb873c,0x617e91,0x788252,0xcac7ac,0xb14f3f];
  // At street distance the shoulder still defines the bottle silhouette, while
  // the cap lip and base rings project to less than a pixel. Keep the printed
  // face at its authored location so the labels do not jump at the transition.
  const streetBottle=new T.LatheGeometry([[.47,.015],[.47,.69],[.215,.86],[.215,1]]
    .map(([r,y])=>new T.Vector2(r,y)),6);
  function stock(f,u,y,v,w,h,slot,bottle){
    // Across multiple city blocks a single printed product silhouette
    // suffices. The detailed geometry and labels still share their materials.
    batchTarget=stockFar;
    printedFace(f,u,y+h*.5,v+(bottle?w*.43:w*.34),w*.94,h*.96,slot);
    batchTarget=stockStreet;
    if(bottle){
      const [x,z]=f.pt(u,v);
      append(streetBottle,surface,slot===1?0x668d84:slot===14?0x815542:0xc78e4c,x,y,z,w,h,w,0,f.yaw);
      printedFace(f,u,y+h*.43,v+w*.43,w*.77,h*.53,slot);
    }else{
      f.b(u,y+h*.5,v,w,h,w*.66,packagePalette[slot%9]);
      printedFace(f,u,y+h*.5,v+w*.34,w*.92,h*(slot===7?.72:.91),slot);
    }
    batchTarget=stockNear;
    if(bottle){
      productCap(f,u,y,v,w,h,slot);
      printedFace(f,u,y+h*.43,v+w*.43,w*.77,h*.53,slot);
    } else {
      if(slot===7){
        f.b(u,y+h*.432,v,w,h*.864,w*.66,packagePalette[slot%9]);cartonTop(f,u,y,v,w,h);
      }else f.b(u,y+h*.5,v,w,h,w*.66,packagePalette[slot%9]);
      printedFace(f,u,y+h*.5,v+w*.34,w*.92,h*(slot===7?.72:.91),slot);
    }
    batchTarget=batches;
  }
  for(let cabinet=0;cabinet<5;cabinet++){
    const u=-5.82+cabinet*1.31;
    mart.b(u,1.38,-3.95,1.30,2.47,.83,0x405b5b);
    mart.b(u,.34,-3.43,1.25,.33,.16,0x6c807b);
    mart.b(u,2.45,-3.41,1.25,.13,.15,0xd1cfaf);
    for(let level=0;level<5;level++){
      const y=.57+level*.362;
      mart.b(u,y,-3.48,1.26,.047,.34,0xb1b5a0);
      for(let j=0;j<6;j++){
        const id=[1,4,7,14][(cabinet+Math.floor(j/3)+level)%4];
        stock(mart,u-.47+j*.19,y+.025,-3.54,.134,.245+(j%2)*.023,id,id!==7);
      }
    }
    for(const d of [-.624,.624])mart.b(u+d,1.50,-3.28,.047,2.29,.082,0xb7c0aa);
    mart.b(u+.49,1.44,-3.20,.043,.46,.065,0xd3ccb4);
    for(let k=0;k<5;k++){
      const y=.558+k*.362;
      mart.b(u,y,-3.314,1.20,.067,.037,0x7d8e82);
      for(const offset of [-.38,.15])printedFace(mart,u+offset,y,-3.292,.163,.053,k%2?8:9);
    }
  }
  marketCanopy(mart);
  // Two merchandise gondolas face the street at different depths and angles.
  function groceryAisle(u,v,yaw,width,variant){
    const [x,z]=mart.pt(u,v),f=frame(x,z,mart.yaw+yaw);
    f.b(0,.24,0,width-.13,.20,.59,0x545e53);f.b(0,.39,-.13,width,.10,.66,0xb4aa8c);
    f.b(0,.93,-.24,width,1.03,.13,0x9c997f);
    printFront(f,0,.93,-.173,width-.016,1.014,'peg');
    for(let k=0;k<3;k++){
      const y=.44+k*.37;
      f.b(0,y,0,width+.04,.055,.65,0xc9c9b6,metalFinish);f.b(0,y-.009,.33,width+.05,.062,.034,0xdccba2);
      printFront(f,0,y-.009,.348,width+.045,.059,'rail');
      // Each shelf carries a front price rail, retaining wire and dividers for separate facings.
      f.b(0,y+.134,.323,width-.05,.018,.018,0xad9e7e);
      for(let t=-width/2+.57;t<width/2-.10;t+=.71)f.b(t,y+.105,.08,.023,.15,.46,0xb6a88d);
      if(k===2){
        const id=variant===4?'coffee':'soda',count=variant===4?4:5;
        // Keep the featured facing together next to the shelf end, within arm's reach.
        const start=variant===4?-width*.5+.14:width*.5-.14,spacing=variant===4?.195:-.145;
        const units=Array.from({length:count},(_,j)=>[start+j*spacing,y+.029,.18,(j%3-1)*.07]);
        const stand=variant===4?[-width*.55-.27,.65]:[width*.55+.36,.61];
        collectibleDisplay(f,id,groceryName,stand,units.reverse());
        shelfTicket(f,id,start+spacing,y,.356);
      }
      for(let j=0;j<Math.floor(width/.24);j++){
        const xx=-width/2+.16+j*.24,slot=(variant+Math.floor(j/3)+k*2)%8;
        if(k!==2||(variant===4?xx>-width*.5+1.0:xx<width*.5-.92))stock(f,xx,y+.036,.13,.166,.23+(j%3)*.025,slot,slot===1||slot===4);
        if(j%3===1&&k!==2)printedFace(f,xx,y-.006,.353,.106,.047,(j+k)%2?8:9);
      }
    }
    for(const side of [-1,1]){
      f.b(side*width*.5,.92,-.23,.055,1.14,.10,0x9e997f);
      const end=frame(...f.pt(side*(width/2+.032),-.04),f.yaw+side*Math.PI/2);
      end.b(0,.98,0,.61,1.27,.049,0x385e50);
      printedFace(end,0,1.42,.033,.52,.28,variant===4?2:0);
      for(let row=0;row<2;row++){
        const y=.54+row*.34;
        end.b(0,y,.07,.60,.045,.17,0xd4b98b);
        for(let j=0;j<3;j++){
          const x=(j-1)*.174;
          end.b(x,y+.14,.067,.151,.213,.10,variant===4?0xbe8345:0x9b5741);
          printedFace(end,x,y+.146,.122,.142,.189,variant===4?2:5);
          end.b(x,y+.258,.067,.143,.026,.064,0xdcb973);
        }
        end.b(0,y+.061,.148,.55,.023,.026,0x929b86);
      }
    }
  }

  groceryAisle(2.6,-2.49,-.45,2.57,4);
  groceryAisle(5.64,-1.46,.52,1.83,2);
  printedFace(mart,3.94,2.56,-4.27,3.03,.52,11);
  // Painted dado, back-of-house service door and the coffee bar break up
  // the rear wall at eye height; the till's sightline runs past both aisles.
  mart.b(-6.95,2.62,-2.04,1.29,.46,.071,0x776e54);
  for(const u of [-7.43,-6.47])mart.b(u,2.99,-2.04,.023,.34,.023,0x87836e);
  printedFace(mart,-6.95,2.62,-2.0,1.25,.42,12);
  mart.b(-7.35,.72,-1.45,.55,1.15,2.35,0x806e52);
  mart.b(-7.31,1.35,-1.45,.69,.10,2.44,0xcbb997);
  for(const v of [-1.05,-1.71]){
    const [x,z]=mart.pt(-7.29,v);cyl(x,1.67,z,.18,.49,0x657371);cyl(x,1.94,z,.196,.07,0x494e46);
    mart.b(-7.12,1.56,v+.02,.10,.08,.12,0x494d43);
  }
  // A front produce bench and a narrow checkout stand occupy the first layer.
  const fruitGeo=new T.IcosahedronGeometry(1,0);
  for(const u of [2.92,4.01]){
    mart.b(u,.54,-.65,1.06,.53,.72,0xaa8051);
    mart.b(u,.84,-.65,1.09,.085,.77,0x755c40);
    for(const s of [-1,1])mart.b(u+s*.528,.91,-.65,.054,.19,.77,0xae8255);
    mart.b(u,.91,-.277,1.09,.17,.045,0xbe945e);
    for(let i=0;i<6;i++)for(let j=0;j<3;j++){
      const [x,z]=mart.pt(u-.42+i*.167+(j%2)*.028,-.86+j*.186);
      append(fruitGeo,surface,u<3.5?(i%3?0xde913a:0xc97a32):(i%3?0x96a45c:0xb4a956),x,.98+.042*Math.sin(i+j),z,.102,.097,.097,0,i+j);
    }
    printedFace(mart,u,.88,-.248,.28,.13,u<3.5?8:9);
  }

  const glassUniforms={reflection:{value:null},useProbe:{value:0},night:{value:0}};
  const shopGlass=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:glassUniforms,
    vertexShader:'varying vec3 worldPt;varying vec3 paneNormal;void main(){vec4 p=modelMatrix*vec4(position,1.);worldPt=p.xyz;paneNormal=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`uniform samplerCube reflection;uniform float useProbe,night;varying vec3 worldPt,paneNormal;
      void main(){vec3 viewDir=normalize(worldPt-cameraPosition);vec3 norm=normalize(paneNormal);
        vec3 dir=reflect(viewDir,norm);float grazing=1.-clamp(abs(dot(viewDir,norm)),0.,1.);
        vec3 sky=mix(vec3(.14,.24,.25),vec3(.34,.62,.82),clamp(dir.y+.28,0.,1.))*(1.-night*.76);
        vec3 reflected=mix(sky,textureCube(reflection,dir).rgb,useProbe);
        float strength=.115+.44*pow(grazing,2.4);
        gl_FragColor=vec4(reflected*vec3(.86,1.,.95)+vec3(.008,.016,.015),strength);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  function pane(f,u,y,v,w,h){const p=f.pt(u,v);panel(p[0],y,p[1],w,h,f.yaw,shopGlass);}
  function trim(f,u,y,v,w,h,d){f.b(u,y,v,w,h,d,0x6d7c71);f.b(u,y+.005,v+.047,w*.83,h*.96,.018,0xb9ba9e);}
  // Bronze-framed, continuous corner glass with a recessed entrance. Rail
  // and mullions sit in front of the panes and cast their own contact shadows.
  for(const [left,right] of [[-7.56,-5.45],[-3.63,7.55]]){
    const w=right-left,mid=(left+right)/2,count=Math.ceil(w/2.72);
    mart.b(mid,.29,.003,w,.32,.28,0xad8068);mart.b(mid,.49,.036,w,.095,.31,0xdecaac);
    for(let i=0;i<count;i++){const bay=w/count,center=left+(i+.5)*bay;
      pane(mart,center,1.81,.052,bay-.045,2.56);
      trim(mart,left+i*bay,1.82,.092,.048,2.64,.092);
    }
    trim(mart,right,1.82,.092,.055,2.64,.092);trim(mart,mid,2.72,.10,w,.048,.086);
  }
  const entrance=-4.54;
  mart.b(entrance,3.27,-.38,1.83,.17,1.0,0x959681);
  for(const s of [-1,1])mart.b(entrance+s*.90,1.74,-.40,.085,2.94,.84,0x849286);
  for(const s of [-1,1])mart.b(entrance+s*.776,1.52,-.769,.082,2.78,.078,0x4f6861);
  // Park the glass door against its jamb to give the sidewalk a continuous walkable threshold.
  const openDoor=frame(...mart.pt(entrance-.78,-.75),mart.yaw+Math.PI/2);
  pane(openDoor,.54,1.61,0,1.08,2.49);openDoor.b(.54,.38,0,1.09,.22,.075,0x536861);
  // Wrap the north-facing corner so a player at the ATM can see the aisle ends.
  const corner=frame(-14.75,10.61,Math.PI);
  corner.b(0,.30,0,4.22,.36,.15,0xb98f73);
  corner.b(0,.51,.01,4.22,.06,.24,0xe0d0ad);
  for(let i=0;i<2;i++){pane(corner,(i-.5)*2.08,1.83,.025,2.03,2.53);trim(corner,(i-1)*2.08,1.79,.048,.07,2.68,.08);}
  trim(corner,2.08,1.79,.048,.07,2.68,.08);trim(corner,0,2.71,.075,4.21,.043,.09);
  mart.b(0,3.32,.16,15.75,.17,.32,0xad9f86);
  canvasAwning(mart,15.72,3.42,1.63,0xa95236);
  mart.b(0,3.82,.052,15.58,.89,.24,0x37604d);
  function marketLivery(c,w,h){
    c.fillStyle='#f5e7c2';c.fillRect(0,0,w,h);
    c.fillStyle='#d57944';c.fillRect(0,h*.86,w,h*.14);c.fillStyle='#27725a';c.fillRect(0,0,w,6);
    c.save();c.transform(1,0,-.12,1,10,0);c.fillStyle='#d06b3e';c.fillRect(12,12,106,88);
    lettering(c,'24/7',66,57,99,45,'#fff0c6','Arial',900);c.restore();
    lettering(c,'M A R T',280,49,278,63,'#285b48','Arial',900);
    lettering(c,'P A L M   V I S T A    •    F O O D   &   D R I N K',277,91,280,13,'#6a644e','Arial',700);
    c.fillStyle='#36745b';c.fillRect(437,23,64,13);c.fillStyle='#d6974e';c.fillRect(437,42,64,13);c.fillStyle='#c66440';c.fillRect(437,61,64,13);
  }
  for(const h of [4.54,4.66])mart.b(0,h,.078,15.57,.042,.22,0xb79574);
  mart.sign(0,3.84,.182,15.35,.87,'corner market livery',marketLivery);
  corner.sign(0,3.84,.07,4.22,.86,'corner-market-return',words('GROCERY','COFFEE   •   PRODUCE','#f1d9b1','#365d48','#c57346'));
  finishCornerMarket(mart);
  for(let cabinet=0;cabinet<5;cabinet++)pane(mart,-5.82+cabinet*1.31,1.49,-3.275,1.186,2.10);
  const marketRoom=room(mart,groceryName,15.68,8.41,entrance);frontage(mart,15.68,entrance,1.76);
  marketRoom.chillers=Array.from({length:5},(_,i)=>spot(mart,-5.82+i*1.31,-3.79));
  barrier(mart,0,-15.65,15.68,14.63);
  for(const side of [-1,1])barrier(mart,side*7.81,-4.2,.18,8.4);
  mart.b(7.77,1.77,-6.39,.18,3.27,4.33,0xae886b);
  barrier(mart,-3.25,-3.79,6.57,1.11);
  barrier(mart,2.6,-2.49,2.57,1.48);barrier(mart,5.64,-1.46,1.87,1.16);
  barrier(mart,-7.31,-1.45,.69,2.44);
  for(const u of [2.80,4.08])barrier(mart,u,-.65,1.0,.73);
  // The new register faces the public aisle, close to the door but well inside the glazing.
  indoorStock(mart,8.41,()=>fitCornerMarket(mart,groceryName,marketRoom));
  staffPlan(mart,groceryName,[-1.19,-2.80],[[-3.4,-2.60,Math.PI],[-5.1,-1.27,Math.PI],[.38,-1.29,-Math.PI/2]],entrance);
  // ATM pedestal stands free of the wall so the first interaction is reachable.
  const atm=frame(-10.45,8.52,0);
  atm.b(0,.16,0,1.38,.31,1.03,0x8b938e);atm.b(0,.89,0,1.17,1.3,.79,0x4d686c);
  atm.b(0,1.68,-.08,1.17,.79,.65,0x40565c);atm.b(0,2.16,-.05,1.30,.23,.84,0x176c69);
  atm.sign(0,2.025,.33,1.09,.27,'ATM',words('ATM','','#167274','#fff2c0','#e5ac42'));
  atm.b(0,1.66,.30,.99,.55,.08,0x263e43);
  atm.sign(-.06,1.68,.348,.65,.36,'atm-screen',(c,w,h)=>{
    const grad=c.createLinearGradient(0,0,w,h);grad.addColorStop(0,'#193f47');grad.addColorStop(1,'#367f79');c.fillStyle=grad;c.fillRect(0,0,w,h);
    lettering(c,'PACIFIC',20,26,w*.79,32,'#c6ead3','Arial',900,'left');
    lettering(c,'FAST CASH',20,72,w*.70,38,'#eff5d6','Arial',700,'left');
    c.fillStyle='#e3b76c';c.fillRect(20,100,176,5);c.fillStyle='#8ac5bc';c.fillRect(20,112,258,3);
    for(let j=0;j<3;j++){c.fillStyle='#9bbdab';c.fillRect(w-78,29+j*26,53,8);}
  });
  for(let i=0;i<3;i++){atm.b(.388,1.79-i*.104,.352,.094,.046,.034,0xd4cbb3);atm.b(-.439,1.79-i*.104,.352,.071,.046,.034,0xb4b7a9);}
  atm.b(0,1.26,.44,.94,.14,.31,0x2c4346);
  for(let row=0;row<3;row++)for(let col=0;col<3;col++)atm.b(-.15+col*.12,1.339,.396+row*.075,.084,.024,.056,0xb8c5be);
  atm.b(.28,1.34,.47,.14,.025,.13,0x5fa88a);
  atm.b(0,.84,.411,.65,.18,.074,0x20383e);atm.b(0,.85,.453,.53,.035,.025,0x879791);
  const noteShape=productShape('notes'),atmPacket=new T.Mesh(noteShape.g,noteShape.mat);
  atmPacket.scale.set(.94,.25,1);world.add(atmPacket);atmPacket.visible=false;
  function dispense(progress){
    atmPacket.visible=progress>.61;
    if(atmPacket.visible)atmPacket.position.set(-10.45,.842,8.52+.40+.18*Math.min(1,(progress-.61)/.33));
  }
  atm.b(.44,1.10,.402,.17,.06,.034,0xd6c46e);
  atm.sign(0,.48,.404,.64,.16,'atm-card',words('PACIFIC   /   24 H','','#486468','#d4ddcc','#8ba49b'));
    // One opaque sheet for the painted masonry, porcelain service sign and glazed border.
  // Layout in pixels also defines the cropping bounds for the world-space panels.
  const frontageArt=textured(canvas(1024,1024,(c)=>{
    function rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h);}
    function disc(x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,TAU);c.fill();}
    function polygon(points,col){c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=col;c.fill();}
    // A ghost sign painted on a running-bond brick wall. Weather exposes the actual
    // substrate through the pigments; the mortar stays aligned across the lettering.
    c.save();c.beginPath();c.rect(0,0,1024,544);c.clip();
    for(let x=0;x<1024;x+=544)paintFinish(c,'brick',x,0,544,544);
    c.restore();
    const substrate=c.getImageData(0,0,1024,544);
    c.save();c.globalAlpha=.88;
    rect(15,17,994,500,'#d6ba90');rect(27,29,970,476,'#365654');rect(34,36,956,462,'#dfcda1');
    for(let i=0;i<5;i++)rect(35,392+i*17,954,8,['#c47d4e','#ad6248','#aa674b','#9a674d','#9a684e'][i]);
    disc(255,235,177,'#b86947');disc(246,227,150,'#314341');
    for(let k=0;k<11;k++){c.strokeStyle=k%2?'#626d60':'#788072';c.lineWidth=1.4;c.beginPath();c.arc(246,227,66+k*7,-2.91+.05*(k%4),-.62);c.stroke();c.beginPath();c.arc(246,227,65+k*7,.21,2.2);c.stroke();}
    disc(246,227,50,'#c99459');disc(246,227,6,'#384441');
    polygon([[108,365],[354,320],[424,342],[174,393]],'#964d36');
    lettering(c,'PALM VISTA   •   INDEPENDENT',685,95,490,27,'#76583e','Arial',700);
    lettering(c,'MESA',675,170,495,112,'#375653','Georgia, serif',900);
    lettering(c,'SOUND',677,267,526,112,'#375653','Georgia, serif',900);
    rect(467,325,423,3,'#a76644');
    lettering(c,'RECORDS  &  TAPES',684,364,485,40,'#694d3b','Arial',800);
    rect(254,435,525,39,'#dfcda1');
    lettering(c,'LONG PLAY   •   33⅓ RPM   •   STEREO',513,455,498,23,'#47534c','Arial',700);c.restore();
    // Keep the pigment aligned to the photographed brick. Porous spots and
    // rain-worn borders reveal more substrate than intact, sheltered paint.
    const ink=c.getImageData(0,0,1024,544),raw=substrate.data;
    for(let y=0;y<544;y++)for(let x=0;x<1024;x++){
      const i=4*(y*1024+x),l=.30*raw[i]+.59*raw[i+1]+.11*raw[i+2];
      const edge=Math.min(x,1023-x,y,543-y);
      const recess=Math.min(.57,Math.max(0,(138-l)*.011));
      const wear=Math.min(.86,.07+recess+Math.max(0,1-edge/42)*.38);
      for(let k=0;k<3;k++)ink.data[i+k]=ink.data[i+k]*(1-wear)*(.82+l/700)+raw[i+k]*wear;
    }
    c.putImageData(ink,0,0);
    // Faded vitreous enamel against jade porcelain wainscot.
    rect(0,550,1024,201,'#274d4a');rect(12,562,1000,176,'#d5c99e');rect(17,567,990,166,'#366561');
    for(let i=0;i<3;i++)polygon([[23,665+i*15],[220-i*22,665+i*15],[254-i*22,676+i*15],[23,676+i*15]],'#dbc59a');
    disc(138,629,44,'#e2c697');disc(138,629,32,'#aa573b');lettering(c,'P',138,629,59,53,'#eee0b9','Georgia',900);
    lettering(c,'BRAKE  &  TIRE',601,628,727,76,'#f0dfb1','Arial',900);
    lettering(c,'WHEEL ALIGNMENT     •     FULL SERVICE',596,698,710,27,'#dbc69f','Arial',700);
    for(const x of [27,996])for(const y of [578,722]){disc(x,y,5,'#203638');disc(x-1,y-1,2,'#b6b3a0');}
    // Hand-glazed repeating eight-point rosettes in the villa entablature.
    rect(0,768,1024,128,'#d7c4a0');
    for(let i=0;i<8;i++){
      const x=i*128;rect(x+2,770,124,124,'#376268');rect(x+6,774,116,115,'#d9c89e');
      for(let k=0;k<8;k++){
        const a=k*Math.PI/4,point=(r,s)=>[x+64+Math.cos(a)*r-Math.sin(a)*s,832+Math.sin(a)*r+Math.cos(a)*s];
        polygon([point(6,0),point(26,10),point(50,0),point(26,-10)],k%2?'#557771':'#446365');
      }
      disc(x+64,832,12,'#b87745');disc(x+64,832,5,'#e7cf92');
    }
  }));
  function frontagePanel(f,u,y,v,w,h,top,bottom,material=frontageArt){
    const a=f.pt(u-w/2,v),b=f.pt(u+w/2,v),low=1-(bottom-1)/1024,high=1-(top+1)/1024;
    quad([[a[0],y-h/2,a[1]],[b[0],y-h/2,b[1]],[b[0],y+h/2,b[1]],[a[0],y+h/2,a[1]]],
      material,0xffffff,[.001,low,.999,low,.999,high,.001,high]);
  }
  function recordMasonry(f,width,depth,height){
    const side=boardReturn(f,-width/2-.032,-depth*.5,-Math.PI/2);
    frontagePanel(side,0,(height+.14)/2,.01,depth-.10,height-.14,0,540);
    side.b(0,.24,.035,depth-.05,.24,.11,0x92785e);
    side.b(0,height-.015,.07,depth+.06,.095,.21,0xc0a583);
    for(const u of [-depth*.45,depth*.46]){
      const run=side.pt(u,.185);
      cyl(run[0],2.36,run[1],.058,4.37,0x78786a);
      for(const y of [.60,2.44,4.18])side.b(u,y,.13,.16,.046,.25,0x656b60);
    }
  }
  function bankSunbreaks(f,width){
    // Paired shallow bronze fins shade each upper window band; daylight reaches
    // the lower pane and each bay casts a separate shadow on its own limestone.
    const bays=Math.round(width/2.5),pitch=(width-.64)/bays;
    for(const y of [6.59,9.79]){
      for(let j=0;j<bays;j++){
        const u=(j-(bays-1)/2)*pitch,span=pitch-.15;
        for(const offset of [0,.36]){
          f.b(u,y+offset,.40,span,.073,.65,0x7f816c,metalFinish);
          f.b(u,y+offset+.019,.728,span,.058,.043,0xc4ab81);
        }
        for(const s of [-1,1])f.b(u+s*(span/2-.17),y+.11,.38,.045,.61,.49,0x716e58);
      }
    }
    for(const end of [-1,1])for(let i=0;i<3;i++)
      f.b(end*(width/2-.30-i*.17),8.30,.31,.086,6.63,.41,0xcab99b);
  }
  function garageServiceFront(f){
    const u=2.80;
    // The canopy shares its outriggers with two return arms anchored above the glazing.
    f.b(u,3.29,.68,3.22,.13,1.45,0x567266);
    for(const s of [-1,1]){
      railBetween(f,u+s*1.36,3.94,.06,u+s*1.36,3.38,1.36,.030,0x787e70);
      f.b(u+s*1.36,3.91,.035,.15,.13,.09,0x6d7669);
    }
    f.b(u,3.26,1.40,3.27,.18,.065,0xcab89a);
    for(let i=0;i<6;i++)f.b(u-1.30+i*.52,3.37,.69,.04,.059,1.4,0xaab2a1);
    f.b(u,1.13,.168,2.92,.78,.13,0x546759);
    frontagePanel(f,u,1.13,.241,2.82,.69,550,750);
    for(let i=0;i<4;i++)f.b(u,.26+i*.12,.065,3.16,.105,.094,i===3?0x8c9a80:0x63877b);
    // Sloped enamel service blade visible as a driver approaches along the curb.
    // Clerestory windows light the work floor along the passage to the market.
    const alley=boardReturn(f,4.52,-10.6,Math.PI/2);
    for(const centre of [-6.50,-1.85,2.80,7.45]){
      alley.b(centre,2.65,.03,3.82,1.64,.10,0x647568);
      studioGlass(alley,centre,2.64,.091,3.60,1.40,0);
      for(const dx of [-1.18,-.58,0,.58,1.18])alley.b(centre+dx,2.64,.123,.044,1.4,.07,0x53685e);
      alley.b(centre,2.62,.13,3.62,.05,.085,0x57695d);
      alley.b(centre,3.52,.19,4.00,.12,.37,0xab9e86);
    }
    alley.b(.62,.54,.034,19.15,.83,.085,0x608175);
    alley.b(.62,.99,.047,19.15,.063,.11,0xb09a77);
    const flag=boardReturn(f,3.92,.85,Math.PI/2);
    for(const h of [4.08,4.55])f.b(3.92,h,.67,.075,.065,1.31,0x677166);
    flag.b(0,4.35,0,1.65,.77,.11,0x8b8468);
    for(const flip of [0,Math.PI]){
      const side=boardReturn(flag,0,0,flip);
      frontagePanel(side,0,4.35,.060,1.61,.72,550,750);
    }
  }
  function villaPortico(f){
    // Forged scroll brackets and a sloped clay hood sit above the drive opening.
    const span=8.05,start=-span/2,tiles=30,pitch=span/tiles;
    const point=(u,y,v)=>{const [x,z]=f.pt(u,v);return [x,y,z];};
    const clay=[0xad6647,0xbb7853,0xa95d40,0xbe7e56,0xb16f52];
    for(let i=0;i<tiles;i++)for(let k=0;k<4;k++){
      const edge=(n,front)=>point(start+pitch*(i+n/4), (front?4.03:4.37)+.077*Math.sin(n*Math.PI/4), front?1.79:.16);
      quad([edge(k,true),edge(k+1,true),edge(k+1,false),edge(k,false)],surface,clay[(i*7+Math.floor(i/3))%5]);
      const lip=n=>point(start+pitch*(i+n/4),3.985,1.79);
      quad([lip(k),lip(k+1),edge(k+1,true),edge(k,true)],surface,0x9c6148);
    }
    f.b(0,3.96,1.70,span+.06,.12,.22,0x80583d);
    for(const u of [-3.79,3.79]){
      f.b(u,3.56,.30,.14,.80,.12,0x685f4f);
      railBetween(f,u,3.20,.31,u,3.89,1.68,.052,0x625c4b);
      railBetween(f,u,3.88,.25,u,3.88,1.68,.052,0x625c4b);
    }
    for(const u of [-7.52,7.52]){
      f.b(u,3.34,.177,7.24,.34,.092,0xc6b797);
      for(const offset of [-2.41,0,2.41])frontagePanel(f,u+offset,3.34,.228,2.41,.293,inlayRow,inlayRow+128,propertyMat);
    }
  }

    // The diffuse/AO tile and normal tile come from the same CC0 stone scan.
  const stoneSheet=document.getElementById('sandstone-sheet');
  const stoneTile=(offset)=>canvas(512,512,c=>c.drawImage(stoneSheet,offset,0,512,512,0,0,512,512),true);
  const blockNormal=stoneTile(512);blockNormal.encoding=T.LinearEncoding;
  const coastalStone=new T.MeshPhongMaterial({map:stoneTile(0),normalMap:blockNormal,normalScale:new T.Vector2(.55,.55),specular:0x131414,shininess:5,vertexColors:true});
  function stoneFace(f,u,y,v,w,h){
    const p=f.pt(u,v);panel(p[0],y,p[1],w,h,f.yaw,coastalStone,0xf7e8d4,w/2.9,h/2.9);
  }
  function missionArcade(f){
    // A true opening through a limewashed wall. The verandah behind each bay
    // remains visible from both ends; the barrel soffit is shaded at its spring.
    const base=4.25,spring=5.91,rise=1.13,radius=1.79,front=-2.60,back=-3.23,cap=7.40;
    const p=(u,y,v)=>{const [x,z]=f.pt(u,v);return [x,y,z];};
    const centers=[-8.35,-4.23,-.11];
    for(const u of centers){
      for(let k=0;k<12;k++){
        const arch=(i,v,outer=false)=>{const a=i*Math.PI/12;return p(u+(radius+(outer?.14:0))*Math.cos(a),spring+(rise+(outer?.15:0))*Math.sin(a),v);};
        const a=arch(k,front),b=arch(k+1,front),c=arch(k,back),d=arch(k+1,back);
        quad([b,a,[a[0],cap,a[2]],[b[0],cap,b[2]]],surface,0xe7d5b5);
        quad([a,b,d,c],surface,0xbfa78b);
        quad([c,d,[d[0],cap,d[2]],[c[0],cap,c[2]]],surface,0xcab99d);
        const aa=arch(k,front+.045),bb=arch(k+1,front+.045);
        quad([bb,aa,arch(k,front+.045,true),arch(k+1,front+.045,true)],surface,k%3?0xd9c4a2:0xead4af);
      }
    }
    for(const u of [-10.41,-6.29,-2.17,1.95]){
      f.b(u,(base+cap)/2,(front+back)/2,.55,cap-base,.63,0xe7d4b3);
      f.b(u,base+.18,(front+back)/2,.72,.34,.82,0xcbb795);
      f.b(u,spring-.065,(front+back)/2,.74,.15,.83,0xf2dfbd);
    }
    // Clay barrel tiles: corrugated roof planes with solid eaves and colored
    // pan edges. All roof strips are batched with the original opaque masonry.
    const u0=-10.94,u1=2.48,v0=-2.10,v1=-6.02,v2=-9.75;
    const run=(u1-u0)/47,colors=[0xa75033,0xb96440,0xa85239,0xc17650,0xb75b3d,0xac6547];
    for(let j=0;j<47;j++){
      for(let k=0;k<4;k++){
        const left=u0+run*(j+k/4),right=left+run/4;
        const h0=Math.sin(k*Math.PI/4)*.125,h1=Math.sin((k+1)*Math.PI/4)*.125;
        const at=(u,v,h)=>p(u,v===v1?8.76+h:7.50+h,v);
        quad([at(left,v0,h0),at(right,v0,h1),at(right,v1,h1),at(left,v1,h0)],surface,colors[(j*7+Math.floor(j/4))%6]);
        quad([at(left,v1,h0),at(right,v1,h1),at(right,v2,h1),at(left,v2,h0)],surface,colors[(j+2)%6]);
        quad([p(left,7.45,v0),p(right,7.45,v0),at(right,v0,h1),at(left,v0,h0)],surface,0x86482f);
      }
    }
    f.b((u0+u1)/2,7.39,v0-.06,u1-u0+.10,.14,.23,0x9d7654);
    f.b((u0+u1)/2,8.85,v1,u1-u0+.08,.22,.31,0xa8583b);
    for(const u of [u0,u1]){
      const a=p(u,7.5,v0),b=p(u,8.76,v1),c=p(u,7.5,v2);
      if(u===u0)quad([a,b,c,a],surface,0xd9bf98);
      else quad([c,b,a,c],surface,0xd9bf98);
    }
  }

  // The left return of each vehicle bay has a shallow rack and a separate steel safe.
const homeFurniture=[],storageCapacity={rack:9,safe:6};
const stockTags=textured(canvas(512,64,c=>{
  for(let i=0;i<9;i++){
    const x=i*56;c.fillStyle='#d8caa8';c.fillRect(x,0,55,64);
    c.strokeStyle='#a99572';c.strokeRect(x+2,3,51,58);
    c.fillStyle='#344b3d';c.font='bold 28px monospace';c.textAlign='center';
    c.fillText(String.fromCharCode(65+Math.floor(i/3))+(i%3+1),x+27,41);
  }
}));
function fitHomeStorage(l,index){
  const facade=frame(l.x,l.z,l.yaw);
  const f=boardReturn(facade,l.door-l.opening/2+.15,-1.40,Math.PI/2);
  const shelf=-.42,safe=.77,depth=.28;
  const coord=(u,y,v)=>{const p=spot(f,u,v);return new T.Vector3(p.x,y,p.z);};
  lotBlock(f,.02,depth-.02,2.38,.46);
  const timber=0xb59970,steel=0x526359,dark=0x293c36,brass=0xb99961;
  function slotTag(x,y,v,slot,w,h){
    const left=f.pt(x-w/2,v),right=f.pt(x+w/2,v),u=(slot*56+1)/512,r=u+53/512;
    quad([[left[0],y-h/2,left[1]],[right[0],y-h/2,right[1]],[right[0],y+h/2,right[1]],[left[0],y+h/2,left[1]]],stockTags,0xffffff,[u,.02,r,.02,r,.98,u,.98]);
  }
  for(const x of [-.69,.69])for(const z of [depth-.19,depth+.19]){
    f.b(shelf+x,1.15,z,.044,1.99,.044,steel,metalFinish);
    for(let y=.36;y<1.99;y+=.17)f.b(shelf+x,y,z+.023,.014,.035,.004,dark);
  }
  for(const y of [.50,1.02,1.54,2.065]){
    f.b(shelf,y,depth,1.44,.064,.46,timber,walnutFinish);f.b(shelf,y-.022,depth+.224,1.45,.061,.027,steel,metalFinish);
    for(const x of [-.44,0,.44])f.b(shelf+x,y-.026,depth+.241,.09,.025,.004,brass);
  }
  for(let slot=0;slot<9;slot++){
    const row=Math.floor(slot/3),x=shelf+(slot%3-1)*.44;
    slotTag(x,.477+.52*row,depth+.245,slot,.077,.033);
  }
  f.b(safe,.34,depth,.80,.40,.49,steel);
  for(const side of [-1,1])f.b(safe+side*.374,1.00,depth,.068,1.01,.48,steel);
  f.b(safe,1.00,depth-.206,.70,.94,.045,dark);
  for(const y of [.53,1.47])f.b(safe,y,depth,.81,.086,.50,steel);
  for(const y of [.70,1.045]){f.b(safe,y,depth,.68,.040,.40,0x777e6f);f.b(safe,y+.022,depth,.64,.006,.37,0x354b42);}
  for(let slot=0;slot<6;slot++){
    const row=Math.floor(slot/3),x=safe+(slot%3-1)*.206;
    slotTag(x,.700+.345*row,depth+.201,slot,.061,.027);
    for(const side of [-1,1])f.b(x+side*.090,.731+.345*row,depth,.006,.010,.285,0x526657);
  }
  f.b(safe,1.407,depth+.042,.57,.029,.081,0x797f70);
  f.b(safe,1.389,depth+.044,.52,.01,.061,0xf6e3af);
  const plaque=(u,y,w,title,sub)=>f.sign(u,y,depth+.247,w,.19,'safehouse-'+title,words(title,sub,'#dacc9f','#273f36','#957244'));
  plaque(shelf,1.99,.82,'STOCK ROOM','PALM VISTA   /   STORAGE');
  plaque(safe,.34,.57,'BULLION','PRIVATE DEPOSIT');
  const fixture=new T.Group();world.add(fixture);fixture.position.copy(coord(0,0,0));fixture.rotation.y=f.yaw;
  trackInterior(facade,5.4,fixture);
  const hinge=new T.Group();fixture.add(hinge);hinge.position.set(safe+.35,0,depth+.252);
  const parts=new Map(),prev=batchTarget;batchTarget=parts;
  box(-.35,1,0,.706,.85,.069,0x43564e);
  box(-.35,1,.039,.62,.76,.018,0x647369);
  box(-.34,1.09,.054,.28,.265,.018,0x34443b);
  append(diskGeo,surface,brass,-.34,1.09,.078,.094,.036,.094,Math.PI/2);
  append(diskGeo,surface,dark,-.34,1.09,.104,.067,.031,.067,Math.PI/2);
  box(-.34,1.135,.124,.008,.03,.006,brass);
  for(const y of [.72,1.28])cyl(.005,y,.002,.040,.11,0x879487);
  for(const y of [.85,.98])box(-.558,y,.075,.041,.04,.11,0x97998b);
  box(-.558,.915,.13,.045,.18,.045,brass);
  // The raised inner cover and steel locking bolts are exposed by the open door.
  box(-.36,1,-.055,.57,.68,.04,0x66796f);
  for(const x of [-.60,-.12])for(const y of [.71,1.29]){
    append(diskGeo,surface,0xb2ac94,x,y,-.084,.012,.014,.012,Math.PI/2);
  }
  for(const y of [.79,1.04,1.26]){
    append(diskGeo,satinSteel,0xe4ded2,-.708,y,-.009,.027,.067,.027,0,0,Math.PI/2);
  }
  batchTarget=prev;
  for(const [mat,b] of parts){
    const door=new T.Mesh(geometry(b),mat);door.castShadow=true;door.receiveShadow=true;hinge.add(door);
  }
  const items={rack:Array(storageCapacity.rack).fill(null),safe:Array(storageCapacity.safe).fill(null)};
  function display(kind,slot,piece){
    const old=items[kind][slot];if(old)fixture.remove(old);items[kind][slot]=null;
    if(!piece)return;
    const {g,mat}=productShape(piece.item),m=new T.Mesh(g,mat);
    const col=slot%3,row=Math.floor(slot/3);
    if(kind==='safe')m.position.set(safe+(col-1)*.206,.726+row*.345,depth+.07);
    else m.position.set(shelf+(col-1)*.438,.534+row*.52,depth+.08);
    m.rotation.y=((col+row)%3-1)*.06;m.castShadow=true;m.receiveShadow=true;fixture.add(m);items[kind][slot]=m;
  }
  // The contact point stays in the aisle, leaving the fixture itself solid.
  const stops={rack:spot(f,shelf,1.12),safe:spot(f,safe,1.12)};
  function view(cam,kind){
    const cash=kind==='safe',x=cash?safe:shelf;
    cam.position.copy(coord(x+(cash?-.06:.10),cash?1.32:1.45,cash?1.65:2.16));
    cam.lookAt(coord(x+(cash?.18:.26),cash?1.01:1.30,depth));
    cam.fov=cash?48:59;cam.updateProjectionMatrix();
  }
  homeFurniture[index]={stops,display,view,lamp:coord(.10,1.93,1.12),door(t){hinge.rotation.y=1.97*t;}};
}

    // Local v points out of each property toward the street. The clear approach
  // extends from the open bay, across the public sidewalk, into the curb lane.
  const propertyLots=[
    {x:-12.30,z:35,yaw:Math.PI/2,width:9,depth:23.4,door:-1.02,opening:4.6,mouth:6.2},
    {x:-72,z:12,yaw:Math.PI,width:23.5,depth:23.6,door:0,opening:5.65,mouth:6},
    {x:24,z:-60,yaw:0,width:24,depth:24,door:0,opening:6.3,mouth:6},
    {x:72,z:59.5,yaw:Math.PI,width:25,depth:25,door:0,opening:6.1,mouth:6}
  ];
  function propertyDrivewayClear(x,z){
    return propertyLots.some(site=>{
      const dx=x-site.x,dz=z-site.z,cs=Math.cos(site.yaw),sn=Math.sin(site.yaw);
      const u=dx*cs-dz*sn,v=dx*sn+dz*cs;
      return Math.abs(u-site.door)<site.opening*.5+.6 && v>-1 && v<site.mouth;
    });
  }

  // One sheet contains the four identities, wayfinding, workshop fittings
  // and concrete apron artwork. Individual parcels share two material draws.
  const propertyPanels=new Map();
  const propertyAtlas=canvas(1024,1024,()=>{});
  const propertyCtx=propertyAtlas.image.getContext('2d');
  const propertyMat=textured(propertyAtlas);
  const propertyLight=new T.MeshLambertMaterial({color:0xfff2dc,vertexColors:true,emissive:0xffd698,emissiveIntensity:0});
  lamps.push(propertyLight);
  const lotStone=new T.IcosahedronGeometry(1,0);
  // The six portico inserts occupy the last row of the property sheet. Keep
  // their original texel density and draw them with the existing garage signs.
  const inlayRow=896;
  propertyCtx.drawImage(frontageArt.map.image,0,768,1024,128,0,inlayRow,1024,128);
  function propertyTile(id,draw){
    if(propertyPanels.has(id))return propertyPanels.get(id);
    const n=propertyPanels.size, left=(n%2)*512,top=Math.floor(n/2)*128,c=propertyCtx;
    if(top>=inlayRow)throw Error('Property atlas capacity exceeded');
    c.save();c.translate(left,top);c.beginPath();c.rect(0,0,512,128);c.clip();draw(c,512,128);c.restore();
    const a=(left+1)/1024,b=(left+511)/1024,t=1-(top+1)/1024,d=1-(top+127)/1024;
    const uv=[a,d,b,d,b,t,a,t];propertyPanels.set(id,uv);propertyAtlas.needsUpdate=true;return uv;
  }
  function lotPanel(f,u,y,v,w,h,key,draw){
    const p=(a,b)=>{const [x,z]=f.pt(a,v);return [x,b,z];};
    quad([p(u-w/2,y-h/2),p(u+w/2,y-h/2),p(u+w/2,y+h/2),p(u-w/2,y+h/2)],propertyMat,0xffffff,propertyTile(key,draw));
  }
  function propertyBrand(index){
    const names=['PALM AUTO','SUNSET','VISTA TOWERS','Marina Terrace'];
    const captions=['SERVICE GARAGE     •     EST. 1978','MOTOR WORKS     /     FOREIGN & DOMESTIC','RESIDENCES     •     PRIVATE PARKING','RESIDENCIAS   /   COSTA MARINA'];
    return (c,w,h)=>{
      const backgrounds=['#ead8ac','#ecd8af','#253b43','#e5d7b8'], inks=['#224e46','#a24632','#ecdfbe','#295955'];
      c.fillStyle=backgrounds[index];c.fillRect(0,0,w,h);
      c.strokeStyle=['#9b624a','#ab4d36','#bda779','#ad9771'][index];c.lineWidth=3;
      if(index===1){
        for(const s of [-1,1])for(let i=0;i<3;i++){
          const edge=s===-1?22:490;c.beginPath();c.moveTo(edge,43+i*9);c.lineTo(edge-s*(63-i*11),43+i*9);c.stroke();
        }
      }else{c.strokeRect(6,6,w-12,h-12);}
      lettering(c,names[index],256,53,index===1?308:470,index===3?66:69,inks[index],index===3?'Georgia, serif':index===2?'Georgia, serif':'Arial Black, sans-serif',index===2?600:900);
      lettering(c,captions[index],256,100,454,16,inks[index],'Arial, sans-serif',700);
    };
  }
  function lotLamp(f,u,y,v,w,wall=false){
    f.b(u,y,v,w+.12,.13,.27,0x53625e);
    const a=f.pt(u,v+(wall?.14:0));box(a[0],y-(wall?0:.065),a[1],w,wall?.082:.035,wall?.031:.18,0xffffff,f.yaw,propertyLight);
  }
  function lotBlock(f,u,v,w,d){
    const [x,z]=f.pt(u,v),turned=Math.abs(Math.sin(f.yaw))>.5;
    blocks.push({x,z,w:turned?d:w,d:turned?w:d});
  }
  function lotApron(f,u,inner,outer,w,formal){
    const coords=(uu,vv)=>{const p=f.pt(uu,vv);return [p[0],.128,p[1]];};
    const tile=propertyTile(formal?'paved arrival':'concrete approach',(c,cw,ch)=>{
      for(let k=0;k<4;k++)paintFinish(c,formal?'stone':'concrete',k*128,0,128,128);
      let s=61;const noise=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
      for(let i=0;i<1900;i++){c.fillStyle=noise()>.5?'rgba(70,64,49,.11)':'rgba(237,220,193,.20)';c.fillRect(noise()*cw,noise()*ch,1+noise()*4,1);}
      c.strokeStyle=formal?'#8e897c':'#777870';c.lineWidth=1;
      const rows=formal?8:3, cols=formal?8:3;
      for(let j=0;j<rows;j++){
        const py=j*ch/rows;c.beginPath();c.moveTo(0,py);c.lineTo(cw,py);c.stroke();
        for(let i=0;i<cols;i++){const px=(i+(formal?j%2*.5:0))*cw/cols;c.beginPath();c.moveTo(px,py);c.lineTo(px,py+ch/rows);c.stroke();}
      }
      if(!formal)for(const x of [147,346]){
        const g=c.createLinearGradient(x-18,0,x+18,0);g.addColorStop(0,'rgba(59,59,54,0)');g.addColorStop(.42,'rgba(59,59,54,.20)');g.addColorStop(1,'rgba(59,59,54,0)');c.fillStyle=g;c.fillRect(x-18,0,36,ch);
      }
    });
    quad([coords(u-w/2,outer),coords(u+w/2,outer),coords(u+w/2,inner),coords(u-w/2,inner)],propertyMat,0xffffff,tile);
    // A single flush slot drain at the threshold, with a center tie strip.
    f.b(u,.137,-.38,w-.18,.012,.14,0x5a605c);
    for(let i=0;i<18;i++)f.b(u+(i-8.5)*(w-.35)/18,.146,-.38,.042,.012,.11,0x8b9084);
  }
  function bayShell(f,l,recess,h,wall){
    garageBays[propertyLots.indexOf(l)]=footprint(f,l.door,-recess/2,l.opening,recess);
    const roof=footprint(f,0,-l.depth/2,l.width,l.depth);
    airVolume(roof.x,roof.z,roof.w,roof.d,h-.08,h+.19,'garage',true);
    recordRecess(f,l.door,l.opening,recess,h-.08);
    const half=l.width/2,left=l.door-l.opening/2,right=l.door+l.opening/2;
    const wings=[[-half,left],[right,half]];
    for(const [a,b] of wings){
      const u=(a+b)/2,w=b-a;
      f.b(u,(h+.12)/2,-recess/2,w,h-.12,recess,wall);
      lotBlock(f,u,-recess/2,w,recess);
    }
    const d=l.depth-recess;
    f.b(0,(h+.12)/2,-recess-d/2,l.width,h-.12,d,wall);lotBlock(f,0,-recess-d/2,l.width,d);
    f.b(0,h+.06,-l.depth/2,l.width+.32,.25,l.depth+.34,wall);
    f.b(l.door,h-.19,-recess/2,l.opening,.40,recess,0x827e6f);
    f.b(l.door,h/2-.12,-recess+.035,l.opening-.04,h-.55,.09,0x515c59);
    // Return walls give the entrance real parallax from a passing car.
    for(const s of [-1,1]){
      f.b(l.door+s*(l.opening/2-.035),h*.53,-recess*.5,.071,h-.59,recess,0x9a9987);
      f.b(l.door+s*(l.opening/2-.09),1.09,-recess*.5,.10,.19,recess,wall);
    }
    lotLamp(f,l.door,h-.454,-recess*.55,2.45);
  }
  function workshopPanel(c,w,h){
    c.fillStyle='#62736b';c.fillRect(0,0,w,h);c.fillStyle='#43564f';
    for(let x=5;x<w;x+=12)for(let y=5;y<80;y+=11)c.fillRect(x,y,2,2);
    for(let i=0;i<9;i++){
      const x=23+i*26,y=12+i%4*4;c.strokeStyle='#c8ccbb';c.lineWidth=5;c.beginPath();c.moveTo(x+2,y+8);c.lineTo(x+8,y+42-i%3*4);c.stroke();
      c.beginPath();c.arc(x,y+6,6,.55,3.7);c.stroke();
    }
    for(let i=0;i<3;i++){c.fillStyle=i===1?'#b28a53':'#a95b43';c.fillRect(312+i*52,20,41,54);c.fillStyle='#e1d7b9';c.fillRect(317+i*52,25,30,11);}
    c.fillStyle='#343d39';c.fillRect(0,85,w,11);c.fillStyle='#968473';c.fillRect(0,97,w,31);
  }
  function tire(f,u,y,v,sidewall=false){
    const p=f.pt(u,v);
    if(!sidewall){
      cyl(p[0],y,p[1],.37,.23,0x363c3b);cyl(p[0],y+.12,p[1],.215,.014,0x58605b);
      cyl(p[0],y+.129,p[1],.138,.014,0x2a302d);return;
    }
    const a=f.pt(u-.122,v),b=f.pt(u+.122,v);line(a[0],y,a[1],b[0],y,b[1],.34,0x2f3433);
    for(const s of [-1,1]){const aa=f.pt(u+s*.123,v),bb=f.pt(u+s*.143,v);line(aa[0],y,aa[1],bb[0],y,bb[1],.172,0xa9aba0);}
  }
  function workbench(f,u,v){
    lotPanel(f,u,1.66,v-.08,2.7,1.01,'garage tools',workshopPanel);
    f.b(u,.92,v+.14,2.95,.17,.68,0xb7a17e,walnutFinish);
    f.b(u-.83,.55,v+.13,1.05,.64,.58,0xa9533d);f.b(u+.97,.52,v+.12,.11,.74,.55,0x58665c);
    for(let j=0;j<3;j++){f.b(u-.83,.37+j*.17,v+.445,.92,.10,.037,0x773f34);f.b(u-.83,.4+j*.17,v+.47,.46,.024,.035,0xc4b7a3);}
    f.b(u+.91,1.075,v+.21,.39,.20,.24,0x47616a);
    lotLamp(f,u,2.48,v+.03,1.71,true);
  }
  function studioGlass(f,u,y,v,w,h,kind){
    lotPanel(f,u,y,v,w,h,'property glazing '+kind,(c,cw,ch)=>{
      const g=c.createLinearGradient(0,0,0,ch);
      g.addColorStop(0,kind?'#77949a':'#647f85');g.addColorStop(.51,kind?'#4e747d':'#546b70');g.addColorStop(.52,kind?'#4b605e':'#4d5d59');g.addColorStop(1,kind?'#73786a':'#a09580');c.fillStyle=g;c.fillRect(0,0,cw,ch);
      for(let j=0;j<7;j++){const x=j*81-19; c.fillStyle=j%2?'rgba(185,196,180,.20)':'rgba(46,66,68,.23)';c.beginPath();c.moveTo(x,0);c.lineTo(x+29,0);c.lineTo(x-10,ch);c.lineTo(x-42,ch);c.fill();}
      for(let i=0;i<5;i++){c.fillStyle='#38494a';c.fillRect(i*cw/4-3,0,6,ch);c.fillStyle='#9ca99b';c.fillRect(i*cw/4+2,0,1,ch);}
      c.fillStyle='#44544f';c.fillRect(0,20,cw,4);
    });
    f.b(u,y-h/2,v+.01,w+.12,.085,.23,0xacaa95);
  }
  function workshop(f,l,starter){
    const h=starter?4.45:4.9,recess=starter?3.7:5.9;
    bayShell(f,l,recess,h,starter?0xb5ab8f:0xc7b191);
    lotApron(f,l.door,-recess+.05,starter?4.65:4.31,l.opening+.60,false);
    const u=l.door;
    for(const s of [-1,1]){
      f.b(u+s*(l.opening/2+.11),1.77,.05,.21,3.34,.19,0x48665b);
      f.b(u+s*(l.opening/2+.11),.74,.15,.19,.24,.036,0xd3af66);
    }
    f.b(u,h-.68,-.12,l.opening+.13,.67,.28,0x6b8176);
    rollerCurtain(f,u,h-1.01,.022,l.opening,.64,5,starter?0xb8c9bc:0xc8bc9e,true);
    // Rolled-up door and guide rails leave an open view into the workshop.
    f.b(0,h+.15,.20,starter?8.62:17,.99,.36,0x435b53);
    lotPanel(f,0,h+.15,.394,starter?8.40:16.7,.83,'identity '+(starter?0:1),propertyBrand(starter?0:1));
    for(const side of [-1,1])lotLamp(f,side*(starter?3.4:6.6),h+.71,.27,.72);
    workbench(f,u-(starter?0:1.19),-recess+.21);
    if(starter){
      garageServiceFront(f);
      const side=2.74;
      studioGlass(f,side,2.38,.035,2.5,1.35,0);f.b(side,.60,.085,2.8,.14,.16,0x677a6a);
      for(let j=0;j<3;j++)tire(f,u+1.77,.255+j*.24,-2.42);
      f.b(side,1.29,.09,2.49,.22,.14,0x557560);
      const p=f.pt(-3.94,-11.2);box(p[0],h+.44,p[1],4.6,.61,1.02,0x809086,f.yaw);
    }else{
      // Three north-light monitors give the works a sawtooth silhouette.
      for(let j=0;j<3;j++){
        const v=-6.1-j*6.12,half=9.18; const corners=[[ -half,h+.19,v-2.23],[half,h+.19,v-2.23],[half,h+2.04,v+1.9],[-half,h+2.04,v+1.9]];
        const pts=corners.map(([x,y,z])=>{const p=f.pt(x,z);return [p[0],y,p[1]];});
        quad(pts.slice().reverse(),surface,0x7f8d80);
        f.b(0,h+1.13,v+1.91,half*2,1.83,.13,0x76928f);
        for(let k=-4;k<=4;k++)f.b(k*2.05,h+1.13,v+2.0,.085,1.85,.10,0xe1d1ae);
        for(const s of [-1,1]){
          const aa=f.pt(s*half,v-2.23),bb=f.pt(s*half,v+1.90);
          const cheek=[[aa[0],h+.15,aa[1]],[bb[0],h+.15,bb[1]],[bb[0],h+2.04,bb[1]],[aa[0],h+.18,aa[1]]];
          quad(s<0?cheek:cheek.reverse(),surface,0xc4ad85);
        }
      }
      for(const side of [-1,1]){
        const x=side*7.29;studioGlass(f,x,2.55,.036,6.48,1.52,0);
        f.b(x,1.35,.08,6.91,.14,.20,0x9e6754);
        f.b(x,.59,.025,7.72,.69,.10,0x897965);
      }
      const rack=-7.83;f.b(rack,.29,.49,2.74,.16,.92,0x616f64);f.b(rack,1.10,.42,2.74,.12,.89,0x758076);
      for(const x of [-1.22,1.22])f.b(rack+x,.78,.4,.1,1.21,.81,0x6c7469);
      for(let i=0;i<5;i++)tire(f,rack+(i-2)*.42,1.48,.43,true);
      // A vintage car body in primer on a two-post lift. The service floor
      // beside the workbench remains visually distinct from the public apron.
      const carU=1.12,carV=-4.25;
      f.b(carU,1.25,carV,1.58,.44,3.14,0xab7659);
      f.b(carU,1.52,carV-.1,1.44,.24,2.93,0xb98c69);
      f.b(carU,1.79,carV-.21,1.24,.46,1.41,0x567275);
      f.b(carU,2.035,carV-.20,1.34,.12,1.45,0xb7a489);
      f.b(carU,1.28,carV+1.60,1.53,.12,.14,0xabb2a4);
      for(const s of [-1,1]){
        f.b(carU+s*.52,1.48,carV+1.54,.27,.12,.09,0xe3d4aa);
        f.b(carU+s*.91,1.05,carV-.5,.14,1.75,.24,0x546d73);
        for(const axle of [-.95,.95])tire(f,carU+s*.78,1.23,carV+axle,true);
      }
      lotBlock(f,carU,carV,1.92,3.35);
      const end=-l.width/2+.77;
      f.b(end,3.19,.69,.26,6.10,.28,0x52675e);
      const tip=f.pt(end,1.35);
      for(const s of [-1,1]){
        const flag=frame(tip[0],tip[1],f.yaw+s*Math.PI/2);
        if(s===1)flag.b(0,5.73,0,2.27,1.28,.10,0x5f6151);
        lotPanel(flag,0,5.73,.059,2.18,1.19,'winged wheel',(c,w,h)=>{
          c.fillStyle='#b05037';c.fillRect(0,0,w,h);c.fillStyle='#ead8ad';
          for(const sign of [-1,1])for(let j=0;j<3;j++){c.beginPath();c.moveTo(256+sign*183,26+j*17);c.lineTo(256+sign*38,35+j*16);c.lineTo(256+sign*41,43+j*17);c.closePath();c.fill();}
          c.beginPath();c.arc(256,62,49,0,TAU);c.fill();c.fillStyle='#435b54';c.beginPath();c.arc(256,62,34,0,TAU);c.fill();lettering(c,'S',256,64,45,57,'#ecd8ac','Georgia',900);
        });
      }
    }
  }
  function terracePlant(f,u,base,v,size,palette=0){
    const root=f.pt(u,v),leafColors=palette?[0x486e55,0x789777,0x547c61]:[0x4d705e,0x718e69,0x7d9b74];
    append(lotStone,surface,leafColors[0],root[0],base+.13*size,root[1],size*.48,size*.26,size*.49);
    for(let i=0;i<9;i++){
      const rot=i*2.39996+u*.35,dx=Math.cos(rot),dz=Math.sin(rot),span=(.63+(i%3)*.11)*size,wy=(.58+(i%4)*.14)*size;
      const point=(a,h,b=0)=>[root[0]+dx*a-dz*b,base+h,root[1]+dz*a+dx*b];
      const tip=point(span,wy),spine=point(span*.48,wy*.62),mid=span*.49,w=.105*size;
      // Each half has its own normal, so fleshy leaves catch raking light.
      quad([point(.015,.03,.045*size),point(mid,wy*.49,w),tip,spine],surface,leafColors[i%3]);
      quad([point(.015,.03,-.045*size),spine,tip,point(mid,wy*.49,-w)],surface,leafColors[(i+1)%3]);
    }
  }
  function residencePlanter(f,u,v,length,base=.12){
    f.b(u,base+.24,v,length,.48,1.06,0xb9ac91);
    f.b(u,base+.47,v,length+.11,.10,1.15,0xe0d1b3);f.b(u,base+.53,v,length-.22,.04,.83,0x736e55);
    const count=Math.max(1,Math.floor(length/1.32));
    for(let i=0;i<count;i++)terracePlant(f,u+(i-(count-1)/2)*1.26,base+.54,v,.79+(i%3)*.09,i%2);
  }
  function parkingBay(f,l,h,coastal){
    const back=coastal?5.2:6.35;
    bayShell(f,l,back,h,coastal?0xdcccb2:0xb4ae9b);
    lotApron(f,0,-back+.06,coastal?3.74:4.18,l.opening+1.05,true);
    // A secondary gate sits well back from the portico, with a side wicket,
    // a cluster of wall-mounted call buttons and a ceiling fixture.
    rollerCurtain(f,0,.23,-back+.097,l.opening-.32,2.76,13,coastal?0xc1b49b:0xa9bdb4,false);
    for(const s of [-1,1])f.b(s*(l.opening/2-.16),1.67,-back+.13,.16,2.93,.14,0x5f6962);
    f.b(l.opening/2+.27,1.27,.055,.35,.55,.095,0x636c62);
    f.b(l.opening/2+.27,1.32,.11,.23,.16,.031,0x354e51);
    lotLamp(f,l.opening/2+.27,1.12,.12,.15,true);
  }
  function apartment(f,l){
    const h=4.55;
    parkingBay(f,l,h,false);
    // At street level the pedestrian lobby and car entry occupy separate bays.
    studioGlass(f,-7.35,2.00,.035,6.75,3.46,1);
    for(const s of [-1,1]){f.b(-7.35+s*.78,1.53,.070,.075,2.67,.09,0xb8ac89);f.b(-7.35+s*.17,1.42,.16,.04,.66,.075,0xd9c59b);}
    f.b(-7.35,2.93,.085,1.61,.078,.10,0xb8ac89);
    f.b(7.51,2.15,.12,7.45,3.65,.32,0x918a76);
    for(let i=0;i<13;i++)f.b(4.0+i*.56,2.15,.33,.12,3.60,.22,0xada58c);
    for(const s of [-1,1]){const u=s*4.62;f.b(u,2.24,1.45,.27,4.21,.30,0x786e59);f.b(u,.40,1.45,.51,.52,.56,0xc0b49b);}
    f.b(0,4.43,1.34,11.38,.34,3.16,0x637274);
    f.b(0,4.26,1.48,11.20,.08,2.66,0xd7c7a7);
    lotPanel(f,0,4.44,2.93,6.30,.32,'identity 2',propertyBrand(2));
    for(const u of [-3.25,3.25])lotLamp(f,u,4.16,1.43,1.51);
    residencePlanter(f,8.04,.87,4.24);
    const signU=-10.92,t=f.pt(signU,1.03);
    f.b(signU,2.51,.75,.115,4.71,.11,0x645e50);
    for(const s of [-1,1]){
      const side=frame(t[0],t[1],f.yaw+s*Math.PI/2);
      if(s===1)side.b(0,4.80,0,1.49,1.65,.16,0x9e9272);
      lotPanel(side,0,4.8,.091,1.37,1.52,'parking blade',(c,w,h)=>{
        c.fillStyle='#334d56';c.fillRect(0,0,w,h);c.strokeStyle='#c5b888';c.lineWidth=4;c.strokeRect(8,4,w-16,h-8);
        lettering(c,'P',w/2,56,w*.64,101,'#efe3c4','Arial',700);lettering(c,'PARKING',w/2,110,w*.71,16,'#e4d7b6','Arial',700);
      });
    }
    // Repeated balcony slabs, slender railing stanchions and an offset stair
    // tower create a residential skyline readable beyond the next intersection.
    const core=f.pt(.93,-13.4);
    building(core[0],core[1],19.5,17.0,22.2,0xc3bdab,2,h+.17,false);
    f.b(-10.30,13.6,-13.8,2.9,18.1,15.7,0xba927c);
    f.b(-10.29,23.52,-13.8,2.97,1.85,6.41,0xac8370);
    const lobby=frame(core[0],core[1]+8.57,0);
    for(let level=0;level<5;level++){
      const y=5.06+level*3.40;
      for(const u of [-5.02,3.37]){
        lobby.b(u,y,1.00,6.78,.24,2.10,0xd6c9b1);
        lobby.b(u,y+.67,1.92,6.49,.45,.10,0x879a96);
        for(let j=0;j<4;j++)lobby.b(u+(j-1.5)*2.13,y+.60,1.96,.053,.99,.08,0x657773);
        lobby.b(u,y+1.09,1.93,6.64,.052,.10,0x6c7871);
      }
    }
    const rear=f.pt(-3.2,-14.6);box(rear[0],22.97,rear[1],8.1,1.45,6.5,0xb8ac99);
  }
  function coastalVilla(f,l){
    const h=3.93;
    parkingBay(f,l,h,true);
    for(const s of [-1,1]){
      const u=s*7.5;f.b(u,1.86,.045,7.44,3.41,.19,0xc7b998);
      stoneFace(f,u,1.87,.146,7.42,3.4);
      f.b(u,3.64,.15,7.56,.15,.31,0xe2cfac);

    }
    f.b(0,3.89,.52,12.35,.33,1.73,0xeedbbe);
    for(const u of [-3.60,3.60])lotLamp(f,u,3.68,.83,1.00);
    // A stepped Mediterranean terrace, white parapets and shaded ocean-green
    // glazing span most of the frontage. The garage stays cut into its base.
    f.b(0,h+.20,-9.0,l.width+.25,.39,18.15,0xf1dcc0);
    f.b(-2.49,5.78,-10.96,17.50,3.42,10.3,0xe6cfb1);
    const deck=f.pt(-2.49,-5.78),df=frame(deck[0],deck[1],f.yaw);
    studioGlass(df,0,5.66,.028,15.28,2.63,1);
    for(const u of [-6.57,-2.23,2.23,6.57])df.b(u,5.88,.23,.19,3.07,.37,0xf2e2c5);
    df.b(0,7.48,.49,18,.31,1.38,0xf3ddbc);
    f.b(5.43,6.21,-15.58,9.90,4.35,10.21,0xdabfa0);
    f.b(5.43,8.39,-15.58,10.36,.29,10.69,0xeedbb9);
    const side=f.pt(5.45,-10.43);studioGlass(frame(side[0],side[1],f.yaw),.14,6.80,.04,7.88,2.03,1);
    f.b(0,4.58,-.55,23.83,.80,.40,0xe8d7ba);
    f.b(0,5.0,-.55,24.04,.082,.55,0xf5e7ca);
    missionArcade(f);villaIronwork(f);villaPortico(f);
    const pergola=5.69;
    for(const u of [pergola-3.16,pergola+3.16])for(const v of [-1.65,-5.87])f.b(u,5.84,v,.20,3.06,.20,0x987759);
    for(const v of [-1.65,-5.86])f.b(pergola,7.37,v,7.01,.24,.17,0x926c50);
    for(let i=0;i<11;i++)f.b(pergola-3.39+i*.67,7.54,-3.74,.19,.19,5.41,0xbb9770);
    // Bougainvillea trained up the front post and across the pergola.
    const vine=(u,y,v)=>{const [x,z]=f.pt(u,v);return [x,y,z];};
    const limbs=[[2.54,4.38,-1.60],[2.39,5.19,-1.48],[2.69,6.05,-1.54],[2.45,6.96,-1.48],[2.89,7.48,-1.55],[4.10,7.50,-1.59],[5.29,7.53,-1.59],[6.24,7.46,-1.63]];
    for(let i=1;i<limbs.length;i++)line(...vine(...limbs[i-1]),...vine(...limbs[i]),i<4?.045:.030,0x705739);
    for(let j=0;j<18;j++){
      const along=j/17,over=along>.4;
      const u=over?2.62+(along-.4)*6.13:2.49+.15*Math.sin(j*2.1);
      const y=over?7.43+.13*Math.sin(j*2):4.62+along*6.85;
      const p=vine(u,y,-1.49+.13*Math.sin(j*2.4)),size=.42+.13*Math.sin(j*1.76);
      append(lotStone,surface,j%2?0x546643:0x506840,p[0],y,p[2],size*1.2,size*.78,size*.72,0,j);
      for(let k=0;k<7;k++){
        const a=k*2.4+j*.8,side=Math.cos(a)*size,h=y+Math.sin(a)*size*.70;
        const shape=(x,dy,z)=>vine(u+side+x,h+dy,-1.13+z);
        quad([shape(-.10,0,0),shape(.04,-.095,.026),shape(.19,.10,0),shape(.01,.09,.06)],surface,k%2?0x859258:0x71844e);
        if((j+k)%3!==0){
          const pink=[0xc75a79,0x9e486d,0xde7593][(k+j)%3];
          quad([shape(-.06,.02,.051),shape(.014,-.045,.07),shape(.105,.07,.081),shape(.009,.14,.053)],surface,pink);
        }
      }
    }
    residencePlanter(f,-8.75,-1.57,5.56,4.32);
    residencePlanter(f,8.08,1.02,5.56);
    f.b(-7.46,1.75,.31,5.53,1.14,.26,0x547570);
    lotPanel(f,-7.46,1.75,.456,5.29,.97,'identity 3',propertyBrand(3));
    lotLamp(f,-7.46,2.37,.43,1.16);
    // A low, angled monument can be read before the entire villa comes into
    // view. It sits at the plot corner, well outside the shared entry line.
    const a=f.pt(-10.23,1.04),sideSign=frame(a[0],a[1],f.yaw-.71);
    sideSign.b(0,1.17,0,2.94,2.08,.52,0xc7b69b);
    sideSign.b(0,2.24,0,3.12,.17,.66,0xebd5b2);
    lotPanel(sideSign,0,1.66,.275,2.61,.75,'identity 3',propertyBrand(3));
    terracePlant(f,-9.33,.135,2.08,.80,true);terracePlant(f,-11.2,.13,1.97,.77,true);
  }
  function buildPropertyDistrict(index){
    const l=propertyLots[index],f=frame(l.x,l.z,l.yaw);
    if(index<2)workshop(f,l,index===0);
    else if(index===2)apartment(f,l);
    else coastalVilla(f,l);
    fitHomeStorage(l,index);
  }

    function buyerDrivewayClear(x,z){
    return Math.abs(x-72)<4.5 && z>4 && z<11;
  }

  function buildBuyerGarage(){
    // North-facing receiving dock. Vehicles approach from Ocean Park Road, turn
    // across the apron, then stop between the two painted inspection tracks.
    const f=frame(72,10,Math.PI);
    const steel=0x385955,cream=0xd8ccae,amber=0xebad49,iron=0x414b49;
    function wall(u,v,w,d,h,col){
      f.b(u,h/2+.14,v,w,h,d,col);
      barrier(f,u,v,w,d,h+.14);
    }
    const width=19.4,depth=12;
    wall(-9.55,-6,.30,depth,4.45,cream);
    wall(9.55,-6,.30,depth,4.45,cream);
    wall(0,-11.84,width,.32,4.45,0xc0b597);
    wall(-6.65,0,5.85,.28,4.1,steel);
    wall(6.65,0,5.85,.28,4.1,steel);
    airVolume(72,16,width,depth,4.10,4.63,'motor exchange',true);
    blockCladding(f,0,2.19,-11.667,19.0,3.97,0xe3e0ce);
    for(const side of [-1,1]){
      const inner=boardReturn(f,side*9.393,-6,-side*Math.PI/2);
      blockCladding(inner,0,2.19,.008,11.65,3.97,0xe0e3d5);
      f.b(side*9.351,.82,-6,.041,1.31,11.65,0x657b71);
      f.b(side*9.32,1.51,-6,.065,.099,11.67,amber);
    }
    for(const v of [-2.35,-6.1,-9.65]){
      f.b(0,3.95,v,18.89,.15,.13,0x748078);f.b(0,3.84,v,18.89,.064,.22,0x8c9488);
    }
    f.b(0,4.30,-6,width+.28,.32,depth+.32,0x998f77);
    f.b(0,4.45,0,width+.48,.49,.53,steel);
    f.b(0,4.71,0,width+.58,.09,.56,amber);
    f.b(0,3.79,-.15,7.55,.55,.45,0x83908a);
    for(let i=0;i<6;i++)f.b(0,3.54+i*.075,.094,7.40,.021,.025,0x53635f);
    // An oil-stained inspection slab overlays the exterior sidewalk tiles.
    // Texture weathering is fixed so installing the shop preserves city traffic seeds.
    const slab=textured(canvas(768,512,(c,w,h)=>{
      c.fillStyle='#b0afa0';c.fillRect(0,0,w,h);
      for(let i=0;i<6700;i++){
        const x=(Math.imul(i+3,87211)>>>0)%w,y=(Math.imul(i*i+17,35189)>>>0)%h;
        c.fillStyle=i%3?'rgba(56,59,54,.10)':'rgba(245,236,216,.30)';c.fillRect(x,y,2+(i%4),1);
      }
      for(let i=0;i<6;i++){c.fillStyle='#96988c';c.fillRect(i*w/5,0,1.5,h);}
      for(let i=1;i<4;i++)c.fillRect(0,i*h/4,w,1.5);
      for(const x of [w*.41,w*.59]){
        const g=c.createLinearGradient(x-17,0,x+17,0);g.addColorStop(0,'transparent');
        g.addColorStop(.33,'rgba(56,58,52,.19)');g.addColorStop(.66,'rgba(56,58,52,.17)');g.addColorStop(1,'transparent');
        c.fillStyle=g;c.fillRect(x-17,32,34,h-40);
      }
      c.translate(w,h);c.rotate(Math.PI);
      c.textAlign='center';c.fillStyle='rgba(111,101,68,.68)';c.font='bold 41px Arial';c.fillText('02',w/2,97);
      c.font='bold 11px Arial';c.fillText('APPRAISAL',w/2,111);
    }));
    ground(72,16,18.90,11.74,.143,slab);
    quad([[68.35,.14,8.11],[75.65,.14,8.11],[75.65,.045,7.10],[68.35,.045,7.10]],surface,0xada99a);
    for(const side of [-1,1]){
      f.b(side*3.78,1.85,.06,.20,3.43,.38,iron);
      for(const y of [.48,.99])f.b(side*3.78,y,.27,.23,.18,.065,amber);
      f.b(side*1.71,.156,-6,.085,.012,8.6,0xd2b670);
      f.b(side*1.55,.16,-6,.23,.020,7.60,0x797b70);
      for(let i=0;i<18;i++)f.b(side*1.55,.175,-2.52-i*.40,.19,.01,.034,0xa4a28d);
      for(const v of [-2,-6,-10]){
        f.b(side*2.1,3.94,v,.29,.12,1.71,iron);
        f.b(side*2.1,3.866,v,.17,.035,1.53,0xf1eacf);
      }
    }
    for(const [u,w] of [[-6.60,4.80],[6.65,4.36]]){
      f.b(u,2.00,.17,w,1.69,.11,0xe3d5b5);
      studioGlass(f,u,2.00,.275,w-.15,1.55,0);
      for(const dx of [-.33,0,.33])f.b(u+dx*w,2.0,.29,.052,1.56,.052,steel);
      f.b(u,1.46,.30,w-.145,.047,.052,0xb5b5a1);
      f.b(u,1.14,.32,w+.11,.105,.40,cream);
    }
    // An independently drawn print sheet keeps the existing city sign atlas intact.
    const art=textured(canvas(1024,512,(c,w)=>{
      const signs=[
        ['COASTLINE','MOTOR EXCHANGE   /   PALM VISTA','#eee3c7','#204c48'],
        ['RECEIVING   02','VEHICLE APPRAISAL     •     BY APPOINTMENT','#294a46','#f5ce75'],
        ['COASTLINE   /   02','PULL FORWARD  •  STOP ON MARKS','#e1d4b3','#345752'],
        ['SALES OFFICE','PRE-OWNED  /  SPECIAL INTEREST','#d6c8a5','#385852']
      ];
      signs.forEach(([a,b,bg,ink],i)=>{
        const y=i*128;c.fillStyle=bg;c.fillRect(0,y,w,128);
        lettering(c,a,w/2,y+48,w*.92,67,ink,'Georgia, serif',800);
        lettering(c,b,w/2,y+99,w*.93,23,ink,'Arial, sans-serif',700);
      });
    }));
    function sign(u,y,v,w,h,row){
      const l=f.pt(u-w/2,v),r=f.pt(u+w/2,v),top=1-row*.25-.003,bot=top-.244;
      quad([[l[0],y-h/2,l[1]],[r[0],y-h/2,r[1]],[r[0],y+h/2,r[1]],[l[0],y+h/2,l[1]]],art,0xffffff,[0,bot,1,bot,1,top,0,top]);
    }
    f.b(0,5.05,.14,9.17,1.23,.24,steel);sign(0,5.05,.273,8.97,1.08,0);
    sign(0,4.44,.275,6.12,.41,1);sign(0,2.62,-11.64,5.72,1.02,2);
    sign(-6.6,3.18,.16,4.81,.54,3);
    // Appraisal station, shallow workbench and tool drawers against the rear wall.
    f.b(0,.67,-11.59,width-.5,.40,.09,steel);
    f.b(-5.82,.67,-10.42,2.8,1.00,.74,0x63776a);
    f.b(-5.82,1.21,-10.42,2.94,.12,.89,0xc5b99e);
    for(let n=0;n<3;n++)f.b(-5.82,.44+n*.23,-10.03,2.48,.035,.05,iron);
    f.b(-5.70,1.60,-10.42,.69,.47,.07,iron);
    f.b(-5.70,1.61,-10.37,.59,.34,.025,0x93b7ac);
    for(const u of [-6.1,6.1]){
      const [x,z]=f.pt(u,1.0);
      cyl(x,.58,z,.15,.91,steel);cyl(x,.85,z,.157,.13,amber);
    }
    workbench(f,4.95,-11.05);
    f.b(6.64,.25,-8.65,2.94,.20,.98,steel);
    for(const u of [5.25,8.04]){
      f.b(u,.95,-8.89,.09,1.42,.09,steel);f.b(u,.95,-8.36,.09,1.42,.09,steel);
    }
    for(const y of [.58,1.28])f.b(6.64,y,-8.68,2.91,.08,.86,0x8d9789);
    for(let i=0;i<5;i++)tire(f,5.87+i*.36,1.60,-8.68,true);
    for(let i=0;i<2;i++)f.b(6.08+i*.86,.81,-8.66,.69,.37,.51,i?0x9d8466:0xb1956c);
    barrier(f,6.65,-8.68,2.96,1.04,1.96);
    barrier(f,-5.82,-10.42,3.00,.86,1.8);
    barrier(f,4.95,-10.89,3.00,.85,1.5);
    // Curved steel roller door tracks stay against the wall, clear of the car.
    for(const side of [-1,1]){
      f.b(side*3.77,3.64,-5.94,.05,.12,10.95,iron);
      for(const v of [-3,-6,-9])f.b(side*3.77,3.91,v,.06,.51,.055,iron);
    }
    // A low, flat arrival guide avoids obscuring the car during handover.
    const marks=makeArrivalGuide();
    function makeArrivalGuide(){
      const g=new T.BufferGeometry(),pos=[];
      for(const dz of [-4.25,-1.65,1.05]){
        const z=7+dz;
        for(const side of [-1,1]){
          const a=[72,.186,z+.86],b=[72+side*.94,.186,z+.10];
          const c=[b[0],.186,z-.16],d=[72,.186,z+.59];
          pos.push(...a,...b,...c,...a,...c,...d);
        }
      }
      g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      const m=new T.Mesh(g,new T.MeshBasicMaterial({color:0xffbd50,side:T.DoubleSide,toneMapped:false}));
      m.name='Receiving bay / illuminated apron arrows';m.visible=false;world.add(m);return m;
    }
    return {x:72,z:16,yaw:0,name:'海岸汽车交易所',exit:{x:67.7,z:9},
      contains(x,z){return Math.abs(x-72)<=2.22&&Math.abs(z-16)<=2.3;},
      setActive(active){marks.visible=!!active;}};
  }

    // Small-format print, illuminated glazing and solid geometry use different
  // batches. Each district has its own bounds for street-level frustum culling.
  const businessInk = (() => {
    const designs = [
      ['PACIFIC NATIONAL','B A N K   &   T R U S T','#e5d7af','#283e41','#90723e','bank'],
      ['PACIFIC NATIONAL','C O A S T   B R A N C H','#354e50','#f4e7c7','#c7a767','bank'],
      ['NIGHT DEPOSIT','PACIFIC NATIONAL   •   24 HOUR SERVICE','#324743','#ead8a7','#aa995e','small'],
      ['TELLER SERVICES','01      •      02      •      03','#947553','#fff0c4','#574f3c','small'],
      ['MESA SOUND','RECORDS   /   TAPES   /   HI-FI','#ede2c0','#263c43','#d65b3a','disc'],
      ['EL LIMÓN','T A Q U E R Í A    •    E S T .   1 9 7 4','#f4d36f','#29594e','#be553a','sun'],
      ['TIDE LINE','S U R F B O A R D S   &   R E P A I R','#396f71','#f4e4bf','#d89b62','surf'],
      ['COIN WASH','OPEN 7 DAYS    /    WASH  •  DRY  •  FOLD','#bed3c6','#304c59','#df8060','washer'],
      ['PAPER MOON','B O O K S   •   N E W   A N D   U S E D','#476b60','#f8e3bc','#cfb17a','book'],
      ['Paloma','F L O R E S    /    F L O W E R   S T U D I O','#edc1a2','#624451','#a25857','flower'],
      ['DEEP WATER','MESA SESSIONS    /    LIVE','#244757','#edd0a7','#ca6d48','album'],
      ['HORIZON','HIGH DESERT    /    STEREO','#ca845e','#303e47','#e3c89b','album'],
      ['LATE SUMMER','VOL. 2    /    PALM VISTA','#5c7065','#e4d0a1','#cb965a','album'],
      ['TACOS   3.50','ASADA     •     PESCADO     •     POLLO','#2e4640','#f2ddac','#cc9a61','small'],
      ['OPEN    9—6','WALK IN    •    WELCOME','#49655b','#e7d8ab','#99aa8f','small'],
      ['SURF SERVICE','CUSTOM SHAPES    •    DING REPAIR','#c98261','#fff0c6','#3b6668','surf'],
      ['CIRCULATING LIBRARY','VISTA EDITIONS     •     SINCE 1968','#d9cba6','#50574d','#ac6a4d','small'],
      ['TIME  /  TEMPERATURE','P A C I F I C    N A T I O N A L','#334e51','#e3d7ad','#baa06e','clock'],
      ['FLUFF & FOLD','S A M E   D A Y    S E R V I C E','#e0d8b7','#356465','#b3724d','small'],
      ['TACOS','A L   P A S T O R','#a64630','#fff0c9','#f4c478','blade']
    ];
    const texture=canvas(1024,2048,(ctx)=>{
      designs.forEach(([title,sub,paper,ink,accent,style],i)=>{
        ctx.save();ctx.translate((i%2)*512,Math.floor(i/2)*160);
        ctx.beginPath();ctx.rect(0,0,512,160);ctx.clip();
        ctx.fillStyle=paper;ctx.fillRect(0,0,512,160);
        const path=(pts,fill)=>{ctx.beginPath();pts.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=fill;ctx.fill();};
        const circle=(x,y,r,col)=>{ctx.fillStyle=col;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();};
        ctx.fillStyle=accent;ctx.fillRect(12,12,488,2);ctx.fillRect(12,146,488,2);
        let left=100;
        if(style==='blade'){
          lettering(ctx,'TACOS',256,75,439,106,'#fff0ca','Georgia,serif',900);
          lettering(ctx,'A L   P A S T O R',256,133,340,23,'#f5cd88');
          ctx.restore();return;
        }else if(style==='bank'){
          // A 1960s geometric sail emblem with two brass inlays.
          path([[20,99],[48,43],[48,98]],accent);path([[52,98],[52,36],[85,98]],ink);
          ctx.fillStyle=accent;ctx.fillRect(20,104,67,5);
        }else if(style==='disc'){
          circle(55,76,38,ink);for(const r of [31,24,17]){ctx.strokeStyle=paper;ctx.lineWidth=.9;ctx.beginPath();ctx.arc(55,76,r,.5,4.6);ctx.stroke();}circle(55,76,11,accent);circle(55,76,2,paper);
        }else if(style==='sun'){
          circle(58,75,28,accent);for(let a=0;a<TAU;a+=Math.PI/6){ctx.strokeStyle=accent;ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(58+32*Math.cos(a),75+32*Math.sin(a));ctx.lineTo(58+40*Math.cos(a),75+40*Math.sin(a));ctx.stroke();}
        }else if(style==='surf'){
          ctx.strokeStyle=accent;ctx.lineWidth=5;
          for(const y of [61,76,91]){ctx.beginPath();ctx.moveTo(12,y+10);ctx.bezierCurveTo(43,y+11,49,y-33,86,y-19);ctx.bezierCurveTo(67,y-17,68,y+2,84,y+2);ctx.stroke();}
        }else if(style==='washer'){
          ctx.strokeStyle=ink;ctx.lineWidth=6;ctx.strokeRect(28,42,56,64);circle(56,78,19,accent);circle(56,78,13,paper);ctx.fillStyle=ink;ctx.fillRect(36,50,21,5);
        }else if(style==='book'){
          path([[14,54],[39,50],[56,57],[56,111],[37,102],[14,104]],accent);path([[60,57],[83,47],[96,52],[94,100],[60,110]],ink);
        }else if(style==='flower'){
          for(let a=0;a<TAU;a+=TAU/6)circle(57+18*Math.cos(a),73+18*Math.sin(a),14,accent);circle(57,73,12,ink);
        }else if(style==='album'){
          circle(50,52,22,accent);path([[0,118],[41,62],[79,85],[131,49],[154,108],[161,160],[0,160]],ink);
          for(let j=0;j<4;j++){ctx.fillStyle=paper;ctx.fillRect(j*12,127+j*4,72,2);}
          left=150;
        }else if(style==='clock'){
          left=0;ctx.fillStyle=paper;ctx.fillRect(0,0,512,160);ctx.save();ctx.scale(3.2,1);
          circle(80,80,78,ink);circle(80,80,70,paper);
          for(let j=0;j<12;j++){ctx.save();ctx.translate(80,80);ctx.rotate(j*TAU/12);ctx.fillStyle=ink;ctx.fillRect(-2,-62,4,11);ctx.restore();}
          ctx.strokeStyle=ink;ctx.lineWidth=4;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(57,56);ctx.lineTo(80,80);ctx.lineTo(113,63);ctx.stroke();circle(80,80,4,accent);ctx.restore();
        }else left=0;
        if(style!=='clock'){
          const mid=(left+512)/2;
          // The long enamel signs occupy wider physical panels than their atlas
          // cells; compensate so lettering retains a painted signwriter's aspect.
          const squeeze=[0,1,4,5,6,7,8,9].includes(i)?.58:1;
          ctx.translate(mid,0);ctx.scale(squeeze,1);ctx.translate(-mid,0);
          const family=(style==='bank'||style==='book'||style==='flower')?'Georgia,serif':'Arial,sans-serif';
          lettering(ctx,title,mid,68,490-left,style==='flower'?86:58,ink,family,style==='bank'?600:800);
          lettering(ctx,sub,mid,119,474-left,19,ink,'Arial,sans-serif',700);
        }
        ctx.restore();
      });
    });
    const mat=textured(texture,{emissiveMap:texture});dayGlass.push(mat);
    return (f,u,y,v,w,h,slot) => {
      const x=((slot%2)*512+1)/1024, x2=x+510/1024;
      const y2=1-(Math.floor(slot/2)*160+1)/2048, y0=y2-158/2048;
      const left=f.pt(u-w/2,v),right=f.pt(u+w/2,v);
      quad([[left[0],y-h/2,left[1]],[right[0],y-h/2,right[1]],[right[0],y+h/2,right[1]],[left[0],y+h/2,left[1]]],
        mat,0xffffff,[x,y0,x2,y0,x2,y2,x,y2]);
    };
  })();
  // Clear ground-floor windows retain the actual rooms behind them. Their
  // reflectance increases towards glancing angles without sampling a remote shop.
  const branchGlass=new T.MeshPhongMaterial({color:0xbddbd1,specular:0xc7decf,shininess:70,opacity:.14,transparent:true,depthWrite:false});
  const upperGlazing=new T.ShaderMaterial({
    uniforms:{night:glassUniforms.night,reflection:glassUniforms.reflection,useProbe:glassUniforms.useProbe},vertexShader:`
      varying vec3 pt,nrm;varying vec2 tex;
      void main(){vec4 p=modelMatrix*vec4(position,1.);pt=p.xyz;nrm=normalize(mat3(modelMatrix)*normal);tex=uv;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`
      uniform float night,useProbe;uniform samplerCube reflection;varying vec3 pt,nrm;varying vec2 tex;
      void main(){
        vec3 ray=reflect(normalize(pt-cameraPosition),normalize(nrm));
        float az=atan(ray.x,ray.z),height=ray.y;
        float rim=.035+.085*sin(az*6.+.6)+.052*sin(az*15.);
        float sky=smoothstep(rim-.015,rim+.025,height);
        vec3 horizon=mix(vec3(.15,.22,.22),vec3(.38,.55,.66),sky);
        vec3 street=mix(horizon,vec3(.17,.39,.57),smoothstep(.08,.65,height));
        street=mix(street,textureCube(reflection,ray).rgb,useProbe*.88);
        float frame=1.-smoothstep(0.,.13,min(tex.x,1.-tex.x));
        float interior=.65+.11*step(.53,fract(pt.x*.079+pt.z*.081))+.06*cos(tex.y*44.);
        float unlit=step(.64,fract((floor(pt.x*.47)+floor(pt.z*.43))*.618));
        float blinds=(1.-smoothstep(.02,.065,abs(fract(tex.y*18.)-.36)))*step(.43,tex.y)*unlit;
        vec3 roomTint=mix(vec3(.045,.064,.067)*interior,vec3(.19,.18,.135),blinds*.56);
        float grazing=pow(1.-abs(dot(normalize(pt-cameraPosition),normalize(nrm))),2.);
        vec3 rgb=mix(roomTint,street,.36+.34*grazing)-.013*frame;
        rgb=mix(rgb,vec3(.064,.090,.096)*interior+.025*sky,night);
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  // Reuse the street's time switch so reflective glass follows dusk and night.

  const branchLight=new T.MeshLambertMaterial({color:0xffe8bc,emissive:0xffc77e,emissiveIntensity:0});lamps.push(branchLight);
  const discFace=new T.CircleGeometry(1,28);
  const studioFruit=new T.SphereGeometry(1,6,4);
  function districtDisc(f,u,y,v,r,tint){
    const [x,z]=f.pt(u,v);append(discFace,surface,tint,x,y,z,r,r,1,0,f.yaw);
  }
  function smallLamp(f,u,y,v,w,d){
    const [x,z]=f.pt(u,v);ceilingSources.push({x,z,y:y-.13});
    box(x,y,z,w,.055,d,0xffffff,f.yaw,branchLight);
  }
  function frontPane(f,u,y,v,w,h){
    const [x,z]=f.pt(u,v);panel(x,y,z,w,h,f.yaw,branchGlass);
  }
  function boardReturn(f,u,v,angle){const [x,z]=f.pt(u,v);return frame(x,z,f.yaw+angle);}
  function businessBatch(name,make){
    const prior=batchTarget,local=new Map();
    batchTarget=local;permanentShopBatch=local;
    try{make();}finally{batchTarget=prior;permanentShopBatch=null;}
    const group=new T.Group();group.name=name;group.userData.bakedInWorld=true;
    finishBatch(local,group,name);
    for(const m of group.children)if(m.material===branchGlass||m.material===branchLight||m.material===upperGlazing)m.castShadow=false;
    world.add(group);
  }
  function bankElevation(f,width){
    f.b(0,4.12,.20,width+.2,.28,.73,0xc7b897,stoneFinish);
    f.b(0,4.34,.35,width+.4,.10,.94,0x928467);
    // Two horizontal, inset window bands alternate with projecting limestone
    // mullions and cut the corner on both sides of the upper stories.
    for(const floor of [5.10,8.30]){
      f.b(0,floor+1.0,.018,width-.15,2.03,.105,0x35525c);
      const count=Math.round(width/2.5),bay=(width-.64)/count;
      for(let j=0;j<count;j++){
        const u=(j-(count-1)/2)*bay;
        const win=f.pt(u,.117);panel(win[0],floor+1.04,win[1],bay-.24,1.75,f.yaw,upperGlazing);
        f.b(u,floor+1.59,.126,bay-.24,.065,.08,0x485a5b);
        f.b(u-bay/2,floor+1.0,.12,.145,2.16,.31,0xb2a384,stoneFinish);
      }
      f.b(0,floor-.10,.19,width+.30,.20,.60,0xd5c7aa,stoneFinish);
    }
    f.b(0,11.65,.18,width+.4,.29,.60,0xddccab,stoneFinish);
  }
  function bankLobby(f,mid,w,mode){
    recordRecess(f,mid,w,3.14,3.73);
    const walnut=0x997454,metal=0x706c56,brass=0xb39b63;
    f.b(mid,1.93,-3.10,w,3.65,.16,0xc4ae87);
    f.b(mid,.24,-1.46,w,.23,3.20,0xae9f86);
    f.b(mid,3.63,-1.45,w,.17,3.2,0xd5c6a7);
    for(const sign of [-1,1])f.b(mid+sign*(w/2-.055),1.92,-1.50,.11,3.60,3.17,0xc8b899);
    f.b(mid,1.13,-3.00,w,1.64,.13,walnut,walnutFinish);f.b(mid,2.02,-2.94,w,.09,.13,brass);
    const cols=Math.max(2,Math.round(w/2.65)),seg=w/cols;
    for(let j=0;j<cols;j++){
      const u=mid+(j-(cols-1)/2)*seg;
      frontPane(f,u,1.93,-.08,seg-.08,3.12);
      f.b(u-seg/2,1.93,-.065,.09,3.27,.13,metal);
      f.b(u,2.89,-.013,seg,.065,.12,brass);
      f.b(u,.42,.013,seg,.12,.22,0xcabb99);
      smallLamp(f,u,3.47,-1.94,1.05,.23);
      if(mode==='tellers'){
        f.b(u,.87,-1.89,seg-.08,1.13,.57,walnut,walnutFinish);f.b(u,1.49,-1.87,seg,.12,.76,0xd7c39b);
        f.b(u+.20,1.67,-1.94,.35,.29,.11,0x41534e);
        f.b(u-.30,2.22,-1.96,.07,1.35,.08,brass);
      }else{
        f.b(u,.60,-1.70,.90,.19,.61,0x587871);f.b(u,.90,-1.93,.92,.61,.16,0x628179);
        for(const offset of [-.32,.32])f.b(u+offset,.36,-1.72,.05,.35,.47,brass);
        f.b(u,2.39,-2.98,.82,.95,.11,brass);
        f.b(u,2.40,-2.90,.66,.77,.05,j%2?0x66867e:0xaf815e);
      }
    }
    if(mode==='tellers')businessInk(f,mid,2.54,-2.98,w*.62,.39,3);
  }
  function buildBankDistrict(bank,bankSouth){
    businessBatch('Pacific National / Coast branch',()=>{
      // Preserve the original land parcel and accessible depository on the west
      // sidewalk. The raised upper shell leaves two independent recessed lobbies.
      building(25.5,-22.2,25,20.2,11.8,0xd5c7a7,-1,3.75,false);
      box(33.88,1.93,-22.2,8.21,3.70,20.15,0xb5a381);
      blocks.push({x:33.88,z:-22.2,w:8.21,d:20.15});
      box(14.99,1.94,-32.23,3.98,3.67,.14,0xc9b998);
      box(37.93,1.94,-13.84,.14,3.67,3.52,0xbeaf92);
      bankElevation(bank,20.18);bankElevation(bankSouth,25.02);
      bankSunbreaks(bank,20.18);bankSunbreaks(bankSouth,25.02);
      for(const [lo,hi] of [[-9.80,-1.32],[1.32,9.8]]){
        const span=(hi-lo)/4;
        for(let k=0;k<4;k++){const u=lo+(k+.5)*span;
          frontPane(bank,u,1.97,0,span-.08,2.91);bank.b(u-span/2,1.92,0,.08,3.55,.17,0x796f56);
          bank.b(u,.41,0,span,.52,.29,0xc9b79b,stoneFinish);}
      }
      indoorStock(bank,16.65,()=>bankFloor(bank));
      bankLobby(bankSouth,0,23.91,'tellers');
      bank.b(0,3.18,.33,2.81,.42,.38,0x283e40);
      tag(bank,0,3.18,.528,2.65,.35,'MAIN ENTRY','COAST BRANCH');
      for(const u of [-9.96,-1.48,1.48,9.95]){
        bank.b(u,2.03,.21,.48,3.76,.69,0xdbcaa9,stoneFinish);bank.b(u,.43,.24,.57,.57,.78,0xb7a485);
        for(const q of [-.13,0,.13])bank.b(u+q,2.17,.558,.033,2.75,.021,0xa99878);
      }
      bronzeEntryCanopy(bank);
      // Side entrance is recessed in the glazing, with brass pulls and a canopy.
      const door=-.05;
      for(const s of [-1,1]){
        bankSouth.b(door+s*.73,1.64,.037,1.44,2.73,.12,0x59665c);
        bankSouth.b(door+s*.73,1.84,.109,1.27,2.15,.056,0x70847a);
        bankSouth.b(door+s*.13,1.37,.193,.039,.52,.081,0xd1b575);
      }
      bankSouth.b(door,3.41,.68,4.25,.19,1.56,0x696d5d);
      for(const u of [-1.72,1.72]){
        const a=bankSouth.pt(u,.04),b=bankSouth.pt(u,1.33);
        line(a[0],4.04,a[1],b[0],3.49,b[1],.032,0x786f52);
      }
      for(const u of [-11.91,-7.02,7.03,11.91])bankSouth.b(u,2,.15,.37,3.73,.57,0xe1d1b1);
      bank.b(0,4.03,.49,11.63,.96,.33,0x776a4f);
      businessInk(bank,0,4.06,.663,11.43,.80,0);
      bankSouth.b(0,4.14,.47,13.1,1.03,.32,0x786c55);
      businessInk(bankSouth,0,4.14,.64,12.92,.90,1);
      // The sunlit corner clock turret breaks the flat office silhouette. Its
      // shoulders step back twice and narrow vertical ribs cast readable shadows.
      box(15.22,10.83,-14.30,5.08,5.27,5.03,0xd6c6a6);
      box(15.22,13.45,-14.30,5.26,.21,5.21,0xb5a487);
      box(15.27,13.85,-14.35,3.89,.63,3.84,0xdcc9a3);
      box(15.27,14.31,-14.35,3.42,.30,3.37,0xa99879);
      for(const f of [frame(12.66,-14.30,-Math.PI/2),frame(15.22,-11.76,0)]){
        f.b(0,10.22,.04,2.70,2.77,.16,0xc4b18d);
        businessInk(f,0,10.25,.127,2.38,2.38,17);
        for(const u of [-1.92,-1.68,1.68,1.92])f.b(u,11.20,.10,.105,4.17,.24,0xf0ddba);
        f.b(0,12.72,.035,2.66,.19,.13,0xa99470);
      }
      // A real night-deposit plaque and freestanding queue hardware are visible
      // from the driver side, but occupy neither the target nor the road.
      for(const u of [-3.32,3.30]){
        const q=bank.pt(u,.57);cyl(q[0],.26,q[1],.172,.24,0x777665);cyl(q[0],.72,q[1],.082,.84,0xa99b72);cyl(q[0],1.14,q[1],.105,.075,0xc7ad77);
      }
    });
  }
  function shopRoom(f,width,depth,height,col){
    recordRecess(f,0,width,3.48,3.19);

    f.b(0,(height+3.12)/2,-depth/2,width,height-3.12,depth,col);
    f.b(0,height+.12,-depth/2,width+.10,.23,depth+.18,0xd3bca0);
    f.b(0,.12,-depth/2,width,.055,depth,0xada18c);

    for(const s of [-1,1])f.b(s*(width/2-.09),1.72,-depth/2,.18,3.15,depth,col);
    f.b(0,3.09,-1.68,width-.2,.12,3.40,0xeee1c1);
    f.b(0,1.70,-depth+.10,width-.2,3.00,.13,0xc6bca2);
    for(const u of [-width*.22,width*.22])smallLamp(f,u,2.98,-1.58,1.32,.23);
  }
  function shopFrame(f,width,metal,baseTint,door){
    const doorWidth=1.75;
    const left=-width/2+.20,right=width/2-.20;
    for(const [a,b] of [[left,door-doorWidth/2-.055],[door+doorWidth/2+.055,right]]){
      const n=Math.ceil((b-a)/2.55),bay=(b-a)/n;
      f.b((a+b)/2,.42,-.05,b-a,.55,.21,baseTint);
      f.b((a+b)/2,.70,.004,b-a,.10,.27,0xc7b99b);
      for(let j=0;j<n;j++){
        const u=a+(j+.5)*bay;
        frontPane(f,u,1.78,-.023,bay-.02,2.09);
        f.b(u-bay/2,1.84,.025,.061,2.26,.11,metal);
        f.b(u,2.60,.045,bay,.073,.12,metal);
      }
    }
    for(const s of [-1,1]){
      f.b(s*(width/2-.16),1.76,.034,.27,3.10,.30,baseTint);
      f.b(door+s*.90,1.60,-.15,.088,2.83,.43,metal);
    }
    const leaf=boardReturn(f,door-.85,-.15,Math.PI/2);
    frontPane(leaf,.65,1.63,0,1.30,2.48);
    leaf.b(.65,.36,0,1.30,.22,.07,metal);leaf.b(.65,2.88,0,1.30,.075,.07,metal);
    leaf.b(1.18,1.44,.06,.055,.38,.09,metal);
  }
  function awning(f,width,y,reach,colA,colB){
    const stripes=Math.max(7,Math.round(width/.59)),step=width/stripes;
    // Quarter-barrel profile with a vertical, striped valance below its lip.
    const profile=[[.04,y],[.31*reach,y-.015],[.64*reach,y-.13],[.88*reach,y-.35],[reach,y-.62],[reach,y-.84]];
    for(let i=0;i<stripes;i++){
      const min=-width/2+step*i,max=min+step;
      for(let j=1;j<profile.length;j++){
        const [v0,y0]=profile[j-1],[v1,y1]=profile[j],a=f.pt(min,v0),b=f.pt(max,v0),c=f.pt(max,v1),d=f.pt(min,v1);
        // Exterior winding runs from the low edge up the curve.
        quad([[d[0],y1,d[1]],[c[0],y1,c[1]],[b[0],y0,b[1]],[a[0],y0,a[1]]],clothFinish,i%2?colA:colB,[0,j/5,1,j/5,1,(j-1)/5,0,(j-1)/5]);
      }
    }
    for(const u of [-width*.42,width*.42]){
      const a=f.pt(u,.02),b=f.pt(u,reach-.06);
      line(a[0],y-.97,a[1],b[0],y-.65,b[1],.032,0x786e59);
    }
  }
  function surfBoard(f,u,y,v,h,w,tint,stripe,angle){
    const shape=[[-.48,.07],[-.42,.24],[-.23,.45],[.06,.50],[.29,.36],[.43,.20],[.50,0]];
    const sections=shape.map(([k,b])=>{
      const cy=k*h,cx=cy*Math.sin(angle),yy=y+cy*Math.cos(angle);
      return {l:f.pt(u+cx-b*w,v),r:f.pt(u+cx+b*w,v),m:f.pt(u+cx,v+.045),y:yy};
    });
    for(let i=1;i<sections.length;i++){
      const a=sections[i-1],b=sections[i],pt=(q,k)=>[q[k][0],q.y,q[k][1]];
      quad([pt(a,'l'),pt(a,'m'),pt(b,'m'),pt(b,'l')],surface,tint);
      quad([pt(a,'m'),pt(a,'r'),pt(b,'r'),pt(b,'m')],surface,tint);
    }
    const p=f.pt(u-h*.43*Math.sin(angle),v+.054),q=f.pt(u+h*.43*Math.sin(angle),v+.054);
    line(p[0],y-h*.43*Math.cos(angle),p[1],q[0],y+h*.43*Math.cos(angle),q[1],.015,stripe);
  }
  function recordDisplays(f){
    for(let k=0;k<3;k++){
      const u=-2.39+k*1.72;
      f.b(u,1.04,-1.05,1.42,.68,.74,0x9d7554);
      for(let j=0;j<5;j++){
        const v=-1.30+j*.112;
        f.b(u,1.43,-1.24+j*.11,1.22,.40,.045,[0xa49069,0xb98264,0x63888a,0x7d705c,0xb8ab89][j]);
        if(j===4)businessInk(f,u,1.52,v+.106,1.15,.34,10+k);
      }
      f.b(u,.55,-1.05,1.23,.29,.47,0x836247);
      businessInk(f,u,2.12,-9.25,1.36,1.37,10+k);
    }
  }
  function tacoDisplays(f){
    f.b(-.36,.78,-1.30,6.11,1.20,.73,0x90a194);
    for(let row=0;row<3;row++)for(let j=0;j<15;j++){
      f.b(-3.14+j*.398,.40+row*.33,-.91,.38,.31,.023,(j+row)%4?0xdcb777:0xbc7654);
    }
    f.b(-.36,1.39,-1.29,6.31,.12,.88,0xc6c6b2);
    f.b(1.64,1.62,-1.16,.46,.34,.35,0x475a56);
    businessInk(f,-.62,2.35,-9.44,4.38,.82,13);
    for(const u of [-2.12,-.94,.24]){
      const a=f.pt(u,-.92);cyl(a[0],1.66,a[1],.099,.46,u< -1?0xca6947:0xb5a34c);
      cyl(a[0],1.94,a[1],.051,.11,0xdcccab);
    }
  }
  function laundryDisplays(f,w){
    const n=Math.floor((w-3)/1.12);
    for(let j=0;j<n;j++){
      const u=-w*.5+1.07+j*1.16;
      f.b(u,.86,-1.02,1.05,1.34,.85,0xbec2b6);
      f.b(u,1.43,-.54,.98,.18,.08,0x60706b);
      districtDisc(f,u,.87,-.575,.397,0x777e77);districtDisc(f,u,.87,-.553,.326,0x445b5d);
      districtDisc(f,u+.048,.84,-.541,.224,j%3?0x677a79:0x7e897c);
      f.b(u-.27,1.46,-.482,.18,.055,.05,0xe1d9c2);
    }
    businessInk(f,-.90,2.28,-8.44,4.62,.68,18);
  }
  function floristDisplays(f){
    for(let j=0;j<9;j++){
      const u=-3.60+(j%5)*1.32+(j>4?.25:0),v=j>4?-2.29:-.68;
      const [x,z]=f.pt(u,v);
      cyl(x,.52,z,.24,.56,0x7d8b86);cyl(x,.81,z,.255,.07,0xb8b6a2);
      for(let k=0;k<5;k++){
        const dx=Math.sin(k*2.4+j)*.18,dz=Math.cos(k*2.4+j)*.13,height=1.12+((j+k)%3)*.11;
        line(x,.74,z,x+dx,height,z+dz,.013,0x617a4f);
        append(studioFruit,surface,[0xdca064,0xba6e69,0xe7cc94,0xc9b0aa][(k+j)%4],x+dx,height,z+dz,.106,.095,.11);
      }
    }
  }
  function bookDisplays(f){
    const spines=[0x697a6b,0xe0ba80,0xb0634b,0x65717d,0x94794f,0xb99b71,0x8d6c61];
    for(const [u,v,count] of [[-1.73,-2.89,16],[1.70,-2.88,15],[-2.01,-.89,9]]){
      const length=count*.163+.22,levels=v<-1?3:2;
      f.b(u,.56+levels*.22,v,length,.94+(levels-1)*.42,.38,0x786348);
      for(let k=0;k<levels;k++){
        const yy=.69+k*.47;
        f.b(u,yy,v+.11,length+.05,.068,.46,0xaa8960);
        for(let j=0;j<count;j++){
          const h=.23+((j*3+k)%6)*.035;
          f.b(u-length*.5+.19+j*.162,yy+h/2+.03,v+.168,.134,h,.23,spines[(j+2*k)%spines.length]);
        }
      }
    }
    businessInk(f,0,2.58,-11.22,4.63,.48,16);
  }
  function businessFront(f,width,depth,height,type,body,trimColor,door){
    shopRoom(f,width,depth,height,body);
    indoorStock(f,depth,()=>fitRetail(f,width,depth,door,type));
    shopFrame(f,width,trimColor,body,door);
    finishSunsetShops(f,width,height,type);
    f.b(0,3.78,.08,width-.23,1.03,.28,trimColor);
    businessInk(f,0,3.79,.235,width-.50,.83,type);
    if(type===4){
      recordMasonry(f,width,depth,height);recordDisplays(f);vinylWindow(f);recordShade(f);mesaWaterTank(f,height);
      // A deep blade with a gold-label LP faces approaching traffic both ways.
      f.b(-width*.40,4.87,.92,.09,.11,1.86,0x696b5e);
      const s=boardReturn(f,-width*.40,1.12,Math.PI/2);
      for(const flip of [0,Math.PI]){
        const side=boardReturn(s,0,0,flip);
        districtDisc(side,0,4.92,.09,.91,0x364448);districtDisc(side,0,4.92,.10,.71,0x505350);
        districtDisc(side,0,4.92,.11,.63,0x354345);districtDisc(side,0,4.92,.12,.29,0xd28452);
        districtDisc(side,0,4.92,.13,.061,0x4a504a);
      }
      f.b(3.58,2.95,.55,2.52,.14,1.15,0xb08058);
    }else if(type===5){
      // Twin-faced enamel blade, bracket and sculpted citrus crown. Letters
      // share the retail print sheet and stay legible from both traffic lanes.
      const blade=boardReturn(f,-3.48,1.36,Math.PI/2);
      for(const y of [4.22,5.22])f.b(-3.48,y,.71,.105,.095,1.47,0x595e52);
      blade.b(0,4.91,0,.20,2.06,.18,0x596a57);
      blade.b(0,4.69,0,2.17,.85,.21,0xd9b36d);
      for(const flip of [0,Math.PI]){
        const side=boardReturn(blade,0,0,flip);
        businessInk(side,0,4.69,.114,2.075,.77,19);
      }
      const citrus=(u,y,v)=>{const [x,z]=blade.pt(u,v);return [x,y,z];};
      const rings=[[-.74,.033],[-.65,.13],[-.53,.29],[-.26,.416],[.07,.45],[.39,.376],[.57,.24],[.67,.105],[.75,.038]];
      for(let j=1;j<rings.length;j++)for(let k=0;k<12;k++){
        const skin=(i,n)=>{const [u,r]=rings[i],a=n*TAU/12;return citrus(u,5.65+.13*u+r*Math.cos(a),r*.73*Math.sin(a));};
        quad([skin(j-1,k),skin(j-1,k+1),skin(j,k+1),skin(j,k)],surface,j%3?0xe4ad30:0xedbd41);
      }
      for(const s of [-1,1]){
        const root=citrus(.12,6.02,.015*s),tip=citrus(.82,6.34,.039*s),mid=citrus(.47,6.19,.115*s);
        const top=citrus(.37,6.35,.033*s),low=citrus(.52,6.07,.033*s);
        const leaf=s===1?[root,low,tip,mid]:[mid,tip,low,root];
        quad(leaf,surface,0x4a774e);
        quad(s===1?[root,mid,tip,top]:[top,tip,mid,root],surface,0x769051);
      }
      terracePergola(f);tacoDisplays(f);awning(f,width-.25,3.31,1.35,0x4f8370,0xf3d79a);
      f.b(0,height+.32,-.45,width*.59,.48,.93,0xc87f55);
    }else if(type===6){
      for(let j=0;j<5;j++)surfBoard(f,-3.18+j*.99,1.85,-.88-(j%2)*.55,2.27+(j%3)*.17,.67,
        [0xe7bc74,0x7eaaa1,0xc4816b,0xb2c3a6,0xe6d4ad][j],0x7f644b,(j-2)*.089);
      businessInk(f,-.47,2.46,-9.65,3.00,.52,15);
      f.b(0,3.07,.62,width-.17,.16,1.48,0xc8a076);
      for(let j=0;j<8;j++)f.b(-width*.42+j*width*.12,3.22,.52,.115,.14,1.18,0x886e54);
    }else if(type===7){
      laundryDisplays(f,width);
      f.b(0,3.15,.42,width-.22,.12,.96,0x9eaaa1);
      for(const stripe of [0,.24])f.b(0,height-.67+stripe,.012,width-.2,.071,.12,trimColor);
    }else if(type===8){
      bookDisplays(f);awning(f,width-.28,3.32,1.33,0x769381,0xe6d9b3);
    }else{
      floristDisplays(f);awning(f,width-.28,3.32,1.22,0xb97a70,0xeed2b4);
    }
  }
  function buildRetailDistrict(){
    businessBatch('Sunset Avenue / Mesa Sound, El Limón, Tide Line',()=>{
      businessFront(frame(-82.14,-12.76,0),10.53,9.44,5.02,4,0xc6af8c,0x506057,3.76);
      businessFront(frame(-71.34,-12.86,0),10.96,9.62,4.77,5,0xd7a880,0x568371,4.01);
      businessFront(frame(-61.05,-12.68,0),9.52,9.84,4.56,6,0xc8b89d,0x458383,3.31);
      // Sidewalk seating sits between the service window and parked traffic.
      const patio=frame(-71.34,-12.86,0);
      for(const u of [-2.94,1.91]){
        const table=patio.pt(u,1.86);
        cyl(table[0],.23,table[1],.25,.14,0x65716a);cyl(table[0],.60,table[1],.06,.76,0x7a8073);
        cyl(table[0],1.01,table[1],.53,.09,0xebc38c);
        blocks.push({x:table[0],z:table[1],w:1,d:.94});
        for(const side of [-1,1]){
          const seat=patio.pt(u+side*.72,1.88);
          cyl(seat[0],.41,seat[1],.065,.54,0x676b61);cyl(seat[0],.62,seat[1],.26,.095,0xac7759);
          patio.b(u+side*.91,.85,1.88,.055,.42,.42,0x9e7055);
        }
      }
      const ret=frame(-56.32,-29.58,Math.PI/2);
      businessFront(ret,13.67,8.63,4.35,7,0xd6c9a9,0x728e8a,5.09);
      // A painted return on the first shop gives the row a recognizable corner
      // silhouette; the side canvas is high enough to read over parked traffic.
      const surfSide=frame(-56.27,-17.61,Math.PI/2);
      paintedReturn(surfSide);
      // Service wing and loading dock behind the row, leaving a through alley.
      building(-78.2,-32.16,15.27,8.22,4.23,0xa98f76,-1,3.45,false);
      buildBlackMarket(frame(-78.2,-36.30,Math.PI));
    });
    businessBatch('Coast Avenue / Paper Moon & Paloma Flowers',()=>{
      businessFront(frame(-30.90,-60.10,0),14.60,11.41,5.73,8,0xc5ae8f,0x4b6e62,5.42);
      businessFront(frame(-16.57,-59.85,0),13.85,11.58,4.79,9,0xd1a58d,0x98695b,4.95);
      // The bookshop has an upper loft with actual sills, projecting panes and
      // three shade hoods. Its roof steps above the florist's striped awning.
      building(-30.90,-66.41,13.52,9.40,8.40,0xc9b291,-1,5.77,false);
      const loft=frame(-30.90,-61.69,0);
      for(const u of [-4.57,0,4.57]){
        loft.b(u,7.02,.08,2.88,1.72,.15,0x8d8f7d);
        for(const s of [-1,1])loft.b(u+s*.65,7.04,.185,1.15,1.49,.065,s<0?0x648384:0x809798);
        loft.b(u,6.17,.19,3.13,.16,.49,0xddc9a6);loft.b(u,7.93,.28,3.05,.15,.66,0xa69072);
      }
      building(-25.02,-80.02,22.9,8.54,6.40,0xae9a83,5);
    });
  }

  buildPropertyDistrict(0);
  const bank=frame(12.98,-22.2,-Math.PI/2),bankSouth=frame(25.5,-12.07,0);
  buildBankDistrict(bank,bankSouth);
  // Streamline Moderne cinema, stepped crown, wraparound bands and blade sign.
  building(-25,-24.5,27.0,23.2,9.7,0xd48e70,-1,3.57);
  box(-25,1.84,-25.53,27,3.65,21.14,0x7b6856);
  building(-25,-27,21.6,13,12.7,0xe5aa86,-1,9.7,false);
  const cine=frame(-25,-12.86,0);
  batchTarget=foyerFar;
  const farDoor=cine.pt(0,-1.78);
  panel(farDoor[0],1.80,farDoor[1],23.44,3.30,cine.yaw,shopPanes.cinema);
  cine.b(0,1.57,.19,3.98,2.71,.95,0x806e55);
  batchTarget=foyerNear;
  // The cinema's recessed vestibule is visible under the cantilevered marquee.
  // Doors, ticket glass and counter have distinct silhouettes even across the road.
  for(const side of [-1,1]){
    cine.b(side*12.46,1.86,-.99,2.09,3.68,2.04,0xc28b72);
    for(const u of [4.49,6.05,7.61,9.17]){
      const center=side*u;
      cine.b(center,1.75,-1.86,1.5,3.12,.13,0x8c7657);
      cine.b(center,1.80,-1.77,1.28,2.81,.055,0x3a514f);
      cine.b(center,2.29,-1.725,1.18,1.25,.041,0x687c73);
      cine.b(center,.56,-1.722,1.19,.38,.047,0x745f4a);
      cine.b(center,1.18,-1.68,1.23,.061,.084,0xc4a675);
      cine.b(center+side*.45,1.32,-1.647,.04,.39,.083,0xcab283);
    }
    for(const k of [0,1,2]){
      const u=side*(4.0+k*2.6);
      cine.b(u,3.53,-.18,1.28,.07,.24,0x736f5d);
      cine.b(u,3.479,-.18,.97,.045,.14,0xe5cea1);
    }
    cine.b(side*2.67,1.72,-.73,.31,3.19,1.68,0x926d55);
    cine.b(side*2.67,1.72,.15,.36,3.22,.14,0xd6b183);
  }
  const booth=frame(-25,-12.84,0);
  booth.b(0,.81,.27,3.94,1.29,.97,0x8b594b);
  for(let i=0;i<21;i++)booth.b(-1.84+i*.184,.83,.78,.045,1.13,.061,0xb08467);
  booth.b(0,1.51,.29,4.13,.14,1.18,0xe2c797);
  booth.b(0,1.59,.29,4.22,.055,1.23,0x8a714f);
  booth.b(0,2.35,-.06,3.98,1.53,.31,0x3d5550);
  for(const u of [-1.93,0,1.93])booth.b(u,2.37,.66,.058,1.62,.079,0xaf9b6a);
  pane(booth,0,2.38,.68,3.87,1.54);
  booth.b(0,3.23,.22,4.12,.16,1.14,0xd4b181);
  booth.sign(0,3.23,.803,3.55,.21,'booth-tickets',words('T I C K E T S','','#395c54','#f2dcac','#ae9168'));
  booth.b(.79,1.79,.20,.47,.36,.22,0x9c9378);
  booth.sign(.79,1.80,.32,.37,.19,'till-display',words('24/7','READY','#284744','#cfdbc0','#c1a56e'));
  batchTarget=batches;
  // Terrazzo inset and brass bands extend from under the canopy to the ticket counter.
  const terrazzo=textured(canvas(128,128,(c,w,h)=>{
    c.fillStyle='#a9866e';c.fillRect(0,0,w,h);
    for(let k=0;k<660;k++){
      const x=(k*73.19)%w,y=(k*47.37)%h,sl=1+(k%5)*.33;
      c.fillStyle=['#c4a78a','#bfa98f','#887c65','#d7c8a4'][k%4];
      c.beginPath();c.moveTo(x,y);c.lineTo(x+sl*1.34,y+.2);c.lineTo(x+sl*.37,y+sl);c.fill();
    }
  },true));
  ground(-25,-12.53,24.10,4.68,.140,terrazzo,14,2.65);
  for(const s of [-1,1]){cine.b(0,.149,s*1.85+.34,24.07,.01,.027,0xc4ac79);cine.b(s*11.43,.149,.34,.028,.01,4.60,0xc4ac79);}
  for(const u of [-11,-7,7,11]){cine.b(u,4.95,.24,.55,9.4,.46,0xf4d5ae);cine.b(u+.46,4.95,.20,.18,9.4,.35,0xc88972);}
  for(const y of [7.65,8.15,8.62]){cine.b(0,y,.2,26.4,.17,.44,0x3f7d78);box(-11.42,y,-24.5,.31,.17,22.4,0x3f7d78);}
  // A wide marquee with chamfered returns. Three bronze reveals and a
  // scalloped row of incandescent bulb caps make its thickness readable.
  cine.b(0,4.40,.65,23.40,1.43,1.46,0x427a70);
  cine.b(0,4.40,1.52,21.95,1.37,.60,0x4d7668);
  cine.b(0,3.64,1.00,23.72,.14,2.10,0xc7a369);
  cine.b(0,3.75,1.01,23.57,.10,2.13,0xa58257);
  cine.b(0,5.14,.95,23.75,.16,2.09,0xd9bc89);
  cine.b(0,5.26,.95,23.58,.09,2.01,0xf0d3a1);
  for(const y of [3.84,5.00])cine.b(0,y,1.76,22.42,.065,.26,0xb99766);
  cine.sign(0,4.42,1.86,21.80,1.04,'cinema',(c,w,h)=>{
    c.fillStyle='#ead9b3';c.fillRect(0,0,w,h);
    for(let y=16;y<h-4;y+=21){c.fillStyle='rgba(138,118,83,.15)';c.fillRect(0,y,w,1);}
    c.fillStyle='#295b55';c.fillRect(0,0,w,6);c.fillRect(0,h-7,w,6);
    c.fillStyle='#b5834c';c.fillRect(0,h-21,w,2);
    lettering(c,'V I S T A    C I N E M A',w/2,49,w*.88,55,'#2e5047');
    lettering(c,'SUNSET LIMITED     /     SATURDAY MATINEE     /     4 PM',w/2,92,w*.83,15,'#594f3f','Arial',700);
  });
  for(const side of [-1,1]){
    const x=-25+side*11.35,yaw=side*.63;
    box(x,4.39,-11.39,1.62,1.18,.35,0xe3ca9a,yaw);
    const f=frame(x,-11.39,yaw);f.sign(0,4.40,.185,1.47,.72,'cin-return',words('VISTA','','#e7d1a8','#35685b','#a97c4e'));
  }
  for(let i=0;i<43;i++){
    const x=-25-10.91+i*.519;
    box(x,3.682,-10.94,.135,.033,.115,0x776d51);
    append(diskGeo,surface,0xf1cf88,x,3.644,-10.94,.042,.061,.042);
  }
  cine.b(1.65,10.4,.33,2.05,10.5,.89,0xe7bc64);
  cine.b(1.65,10.4,.91,1.64,10.05,.40,0x327f80);
  // Individually mapped vertical letters keep type upright as the sign rises.
  for(let i=0;i<5;i++){
    const ch='VISTA'[i];
    cine.sign(1.65,14.15-i*1.85,1.13,1.37,1.62,'blade-'+ch,(c,w,h)=>{c.fillStyle='#337d7c';c.fillRect(0,0,w,h);c.save();c.scale(4,1);lettering(c,ch,64,67,103,118,'#ffe7bc');c.restore();});
  }
  for(const u of [-8.2,8.2])cine.sign(u,1.85,.12,1.32,2.6,'cin-poster',(c,w,h)=>{
    c.fillStyle='#e6b961';c.fillRect(0,0,w,h);c.fillStyle='#ce6746';c.beginPath();c.arc(292,53,42,0,TAU);c.fill();
    c.fillStyle='#2d6b66';c.beginPath();c.moveTo(0,83);c.lineTo(151,44);c.lineTo(211,68);c.lineTo(333,43);c.lineTo(512,76);c.lineTo(512,128);c.lineTo(0,128);c.fill();
    lettering(c,'SUNSET',256,101,440,37,'#ffdf9e');
  });
  const eastCine=frame(-11.47,-24.5,Math.PI/2);
  eastCine.sign(0,4.7,.04,17.1,4.45,'cine mural',(c,w,h)=>{
    c.fillStyle='#e9b495';c.fillRect(0,0,w,h); for(let i=0;i<4;i++){c.fillStyle=['#ebbb7e','#d98f68','#c5755e','#69928a'][i];c.fillRect(0,87+i*8,w,8);}
    lettering(c,'Palm Vista',256,55,465,73,'#306c69','Georgia, serif','italic bold');
  });
  // Motor lodge with two exterior corridors, railings, recessed doors and pole sign.
  building(25.5,25.7,17.5,25,7.5,0xe6b695);
  for(let j=0;j<2;j++){
    const base=j*3.42,f=frame(16.72,25.7,-Math.PI/2);
    for(let i=-9.8;i<=10;i+=4.9){f.b(i,base+1.5,.08,1.03,2.65,.13,0x668e83);f.b(i+1.72,base+1.7,.08,1.8,1.38,.14,0x54777a);f.b(i+1.72,base+1.7,.17,.07,1.4,.06,0xd6c8ae);}
    f.b(0,base+.29,.78,25.4,.27,1.8,0xdac9aa);
    if(j){f.b(0,base+1.23,1.6,24.7,.09,.095,0x63978e);for(let u=-12;u<=12;u+=1.2)f.b(u,base+.79,1.6,.055,.89,.055,0x57877f);}
  }
  finishMotorCourt();motorLobby(frame(16.72,25.7,-Math.PI/2));
  motelPylon(frame(12,13,.1));
  // Fill out the remaining neighborhoods, reserving navigable alleys between buildings.
  const brands=[
    ['AGAVE GRILL','TACOS   /   BURRITOS','#f1dfb6','#a95639','#41816d'],
    ['SUNSET PAWN','GOLD  •  WATCHES  •  LOANS','#e2bf72','#5a3530','#994d41'],
    ['COAST HARDWARE','SUPPLIES   &   TOOLS','#e3d6b9','#3e6062','#b75d3c'],
    ['TANGERINE','JUICE BAR   /   CAFE','#f4bc82','#814d3d','#9c7544'],
    ['RADIO PALMS','RECORDS  &  STEREO','#c1c8b1','#3b5a61','#bf794b'],
    ['LAUNDRY','SELF SERVICE   •   OPEN DAILY','#b9d0c0','#447177','#d89856'],
    ['PACIFIC INN','ROOMS   •   POOL','#ead0b1','#536758','#ce7961'],
    ['MARINA DELI','SANDWICHES   &   SODA','#eee1c3','#467364','#b85c45']
  ];
  const houseColors=[0xd6b89d,0xcf9c87,0xb5bcb1,0xdbb79b,0xc2b399,0xdeba95];
  for(const x of [-120,-72,-24,24,72,120])for(const z of [-120,-72,-24,24,72,120]){
    if(Math.abs(x)===24&&Math.abs(z)===24)continue;
    if ((x===-72&&z===24)||(x===72&&z===72)||(x===24&&z===-72)||(x===-24&&z===72)||(x===72&&z===-24)) continue;
    const exterior=Math.abs(x)>100||Math.abs(z)>100;
    if(exterior&&rand()<.22)continue;
    const w=19+rand()*6,d=12+rand()*3,xx=x+(rand()-.5)*4;
    const xn=x<0?1:-1,zn=z<0?1:-1;
    const cityCenter=z<-45&&x>=-24, h=cityCenter?14+rand()*16:5.5+rand()*10;
    const z1=z+zn*7.5, z2=z-zn*9.3;
    // Draw the parcel plan once, so a hand-built frontage does not reshuffle
    // the adjoining blocks, palms or skyline in an existing player's city.
    const upper=pick(houseColors),style=Math.floor(rand()*6),base=pick(houseColors);
    const brand=pick(brands),awning=rand()<.5;
    const rearX=xx+xn*rand()*4,rearH=4.5+rand()*6,rearColor=pick(houseColors),rearStyle=Math.floor(rand()*6);
    const penthouse=h>=19?3+rand()*7:0;
    if((x===-72&&z===-24)||(x===-24&&z===-72))continue;
    if(x===72&&z===24){
      building(rearX,z2,w*.78,9.2,rearH,rearColor,rearStyle);
      continue;
    }
    building(xx,z1,w,d,h,upper,style,3.9);
    box(xx,2,z1,w,4,d,base);
    const f=frame(xx,z1+zn*(d/2+.026),zn>0?0:Math.PI);
    storefront(f,w-.52,...brand,awning);
    building(rearX,z2,w*.78,9.2,rearH,rearColor,rearStyle);
    if(penthouse){
      building(xx,z1,w*.73,d*.73,h+penthouse,0xa5b1ae,3,h,false);
      box(xx,h+penthouse+.61,z1,w*.76,.51,d*.76,0xb1bab7);
    }
  }
  const buyerBay=buildBuyerGarage();
  buildRetailDistrict();
  buildRouteFurniture();
  const homes=[
    {x:-10.6,z:36.8,name:'棕榈街车库',price:0},
    {x:-72,z:10.4,name:'日落修车厂',price:2900},
    {x:24,z:-57.5,name:'市中心公寓',price:6500},
    {x:72,z:57.6,name:'海景别墅',price:11500}
  ];
  for(let i=1;i<homes.length;i++)buildPropertyDistrict(i);
  const respawns={WASTED:{x:-24,z:57.5},BUSTED:{x:72,z:-9.8}};
  for(const [x,z,col,style,sg,label,sub] of [
    [-24,72,0xe1d8c2,4,-1,'MERCY HOSPITAL','EMERGENCY   /   AMBULANCE'],
    [72,-24,0xbbc0b4,2,1,'POLICE DEPARTMENT','PALM VISTA   /   DISTRICT 04']
  ]){
    building(x,z,26,24,11.1,col,style,4.55);box(x,2.3,z,26,4.6,24,col);
    const f=frame(x,z+sg*12.03,sg>0?0:Math.PI);
    storefront(f,23.5,label,sub,'#dbd9c6',sg>0?'#2b5162':'#a54f3f','#8a9b90');
    f.b(0,3.18,1.3,9,.24,3.1,sg>0?0x637e83:0xb76d5b);
    for(const u of [-3.85,3.85])f.b(u,1.52,2.6,.24,3.05,.24,0xaca89a);
  }
  const targets=[
    {x:-10.45,z:8.7,dispense,type:'atm',name:'街头 ATM',cash:850,seconds:3},
    ...indoorTargets,
    {x:-4.8,z:29.0,type:'car',name:'限量跑车车载现金',cash:1900,seconds:4}
  ];
  // Perspective signal beacons have a bright foot/rim and taper through a translucent column.
  const beamTex=canvas(32,128,(c,w,h)=>{
    const grad=c.createLinearGradient(0,0,0,h);grad.addColorStop(0,'rgba(72,255,156,0)');
    grad.addColorStop(.5,'rgba(67,255,152,.065)');grad.addColorStop(1,'rgba(64,252,143,.26)');
    c.fillStyle=grad;c.fillRect(0,0,w,h);
  });
  const beamMat=new T.MeshBasicMaterial({map:beamTex,transparent:true,depthWrite:false,side:T.DoubleSide});
  const ringMat=new T.MeshBasicMaterial({color:0x55f395,transparent:true,opacity:.78,depthWrite:false});
  const beamGeo=new T.CylinderGeometry(1.48,1.62,7.5,28,1,true),ringGeo=new T.RingGeometry(1.45,1.62,32);
  for(let i=0;i<homes.length;i++){
    const H=homes[i], beacon=new T.Group();beacon.position.set(H.x,.128,H.z);
    const beam=new T.Mesh(beamGeo,beamMat);beam.position.y=3.75;beacon.add(beam);
    const ring=new T.Mesh(ringGeo,ringMat);ring.rotation.x=-Math.PI/2;beacon.add(ring);
    beacon.visible=i===0; world.add(beacon);H.beacon=beacon;
  }
    // One cutout sheet serves both the shaded mesh and the sunlight depth pass.
  // The trunk is opaque; the serrated outline and midrib are painted into the frond strip.
  const palmAtlas=canvas(1024,512,(c,w,h)=>{
    let state=174031;
    const sample=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const polygon=(pts,ink)=>{c.fillStyle=ink;c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fill();};
    c.fillStyle='#aa9675';c.fillRect(0,0,244,h);
    for(let band=-1;band<10;band++){
      const y=band*60,offset=band%2?24:0;
      for(let j=-1;j<6;j++){
        const x=j*53+offset;
        polygon([[x-3,y+7],[x+48,y+4],[x+41,y+31],[x+14,y+55],[x+2,y+29]],['#8b795d','#ac936d','#a48c68','#968360'][Math.floor(sample()*4)]);
        c.strokeStyle='#76674e';c.lineWidth=2;c.beginPath();c.moveTo(x-2,y+8);c.quadraticCurveTo(x+5,y+41,x+14,y+54);c.quadraticCurveTo(x+41,y+36,x+47,y+8);c.stroke();
        c.strokeStyle='#c0a77b';c.lineWidth=2;c.beginPath();c.moveTo(x+14,y+51);c.lineTo(x+36,y+27);c.stroke();
      }
    }
    for(let i=0;i<4900;i++){c.fillStyle=sample()>.5?'rgba(47,40,27,.21)':'rgba(238,216,171,.29)';c.fillRect(sample()*242,sample()*512,.6+sample()*2,1+sample()*9);}
    c.clearRect(244,0,780,h);
    const start=265,end=1008,mid=256;
    const blade=(x,y,sign,reach,sweep,ink,edge)=>{
      c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x+18,y+sign*reach*.23,x+sweep*.48,y+sign*reach*.83,x+sweep,y+sign*reach);
      c.bezierCurveTo(x+sweep*.43,y+sign*reach*.96,x+8,y+sign*reach*.43,x-5,y+sign*5);c.closePath();c.fillStyle=ink;c.fill();
      c.strokeStyle=edge;c.lineWidth=1.5;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+sweep*.30,y+sign*reach*.65,x+sweep,y+sign*reach);c.stroke();
    };
    for(let j=0;j<34;j++){
      const t=j/34,x=start+24+t*(end-start-70);
      for(const s of [-1,1]){
        const reach=(.30+.69*Math.sin(Math.PI*(.06+.94*t))**.62)*213*(.85+.14*sample());
        const sweep=Math.min(end-x,35+70*t+14*sample());
        blade(x+s*3,mid,s,reach,sweep,['#52783d','#688743','#597d42','#798f4b','#4c7040'][Math.floor(sample()*5)],'#a2ac64');
      }
    }
    polygon([[start,mid+5],[end-34,mid+1],[end,mid],[end-34,mid-2],[start,mid-5]],'#9aa15a');
    polygon([[start,mid+4],[end,mid],[start,mid]],'#646e41');
    c.fillStyle='#ffffff';c.fillRect(246,0,12,h);
  });
  palmAtlas.anisotropy=4;
  const palmMaterial=textured(palmAtlas,{side:T.DoubleSide,alphaTest:.35});
  const palmShadow=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:palmAtlas,alphaTest:.35,side:T.DoubleSide});
  function palmGeometry(variant,lite=false){
    const positions=[],uv=[],colors=[],indices=[];
    const add=(x,y,z,u,v,tint)=>{
      const c=color(tint);positions.push(x,y,z);uv.push(u,v);colors.push(c.r,c.g,c.b);return positions.length/3-1;
    };
    const fan=variant===1,height=fan?12.15:8.35+variant*.72,lean=(variant-1.45)*.62;
    const stem=h=>[lean*(h/height)**2,h,(variant%2?.47:-.34)*(h/height)**2];
    const slices=lite?7:11,rings=lite?5:9;
    for(let j=0;j<rings;j++){
      const a=j/rings,b=(j+1)/rings;
      const row=[];
      for(const t of [a,b]){
        const ctr=stem(t*height),r=.223+.115*(1-t)**2+.12*Math.exp(-t*30)+.05*Math.exp(-((t-.91)**2)/.006);
        for(let k=0;k<=slices;k++){
          const ang=k*TAU/slices,wx=ctr[0]+r*Math.cos(ang),wz=ctr[2]+r*Math.sin(ang);
          row.push(add(wx,ctr[1],wz,.004+.222*k/slices,t===a?.016:.986,t>.85?0xb9a48a:0xf4ead4));
        }
      }
      for(let k=0;k<slices;k++){const a=row[k],b=row[k+1],c=row[k+slices+1],d=row[k+slices+2];indices.push(a,c,b,b,c,d);}
    }
    const top=stem(height),fronds=lite?12:21,segments=lite?3:8;
    if(fan){
      // California fan palms have a straight petiole and a pleated, circular leaf.
      // Fold each blade around its midrib and turn the outer tips down under gravity.
      const leaves=lite?13:25,fingers=lite?6:13,whiteU=252/1024;
      for(let i=0;i<leaves;i++){
        const a=i*2.399963,dx=Math.cos(a),dz=Math.sin(a),level=i%5;
        const lift=[-.76,.16,.54,.86,1.19][level],length=[1.05,1.30,1.49,1.32,.99][level];
        const radius=[1.15,1.43,1.40,1.24,1.04][level],cr=Math.cos(lift),sr=Math.sin(lift);
        const center=[top[0]+dx*length*cr,height+length*sr,top[2]+dz*length*cr];
        const shade=level===0?[0x7f714a,0x948653,0x806a40]:[0x5b7e55,0x789259,0x849f64];
        const vertex=(x,y,z,ink)=>add(x,y,z,whiteU,.5,ink);
        const start=vertex(top[0]-dz*.042,height,top[2]+dx*.042,0x776d44);
        const end=vertex(...center,shade[0]);
        const side=vertex(top[0]+dz*.042,height,top[2]-dx*.042,0x95864f);
        indices.push(start,end,side);
        for(let k=0;k<fingers;k++){
          const mid=-1.34+(k+.5)*2.68/fingers,step=1.34/fingers;
          const v=(b,r,fold,tint)=>{
            const forward=Math.cos(b)*r,lateral=Math.sin(b)*r;
            const down=r>.8?(.20+.13*Math.sin(i+k*.8))*r*r:0;
            return vertex(center[0]+dx*forward*cr-dz*lateral,center[1]+forward*sr-down+fold,center[2]+dz*forward*cr+dx*lateral,tint);
          };
          const reach=radius*(.91+.09*Math.cos(mid*2))*(.95+.06*Math.sin(i*3+k));
          const l=v(mid-step,reach*.71,0,shade[0]),r=v(mid+step,reach*.71,0,shade[1]);
          const rib=v(mid,reach*.68,.066,shade[2]),tip=v(mid+.015,reach,-.05,shade[1]);
          if(lite)indices.push(end,l,tip,end,tip,r);
          else indices.push(end,l,rib,end,rib,r,l,tip,rib,rib,tip,r);
        }
      }
    }
    for(let j=0;!fan&&j<fronds;j++){
      const ang=j*2.399963+variant*.43,dx=Math.cos(ang),dz=Math.sin(ang);
      const ring=j%4,length=[3.70,3.46,3.02,2.00][ring]*(1+.10*Math.sin(j*2.4+variant));
      const rise=[1.20,1.70,2.32,2.65][ring],droop=[2.16,1.7,1.04,.38][ring];
      const tint=[0xb8c99c,0xecf3c1,0xd6e8ab,0xf6edba][ring];
      const first=positions.length/3;
      for(let k=0;k<=segments;k++){
        const t=k/segments,bend=Math.sin(t*Math.PI)*Math.sin(j+variant)*.29;
        const x=top[0]+dx*(.08+t*length)-dz*bend,z=top[2]+dz*(.08+t*length)+dx*bend;
        const y=height+rise*Math.sin(t*Math.PI*.79)-droop*t*t+(ring-1)*.075;
        const width=(.10+.65*Math.sin(Math.PI*(.06+.89*t))**.70)*(ring===3?.72:1);
        for(const side of [-1,0,1]){
          const forward=.24*t*Math.abs(side);
          add(x-dz*width*side+dx*forward,y-Math.abs(side)*width*(.40+.32*t),z+dx*width*side+dz*forward,
            (263+747*t)/1024,.50+side*.472,tint);
        }
        if(k){const a=first+3*(k-1);indices.push(a,a+1,a+3,a+1,a+4,a+3,a+1,a+2,a+4,a+2,a+5,a+4);}
      }
    }
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();geo.computeBoundingSphere();return geo;
  }

  // Succulent rosettes, dusty trailing leaves and grass flower spikes share
  // the opaque district mesh with their concrete beds.
  const avenueBeds=[];
  function plantAvenueBed(x,z){
    avenueBeds.push({x,z});
    const choose=Math.abs(Math.round(x*17+z*19));
    box(x,.615,z,.77,.035,2.39,0x584c38);
    for(let plant=0;plant<3;plant++){
      const pz=z+(plant-1)*.79,px=x+.075*Math.sin(z+plant),type=(choose+plant)%3;
      const base=.636;
      if(type===0){
        for(let i=0;i<19;i++){
          const ang=i*2.39996+z,dx=Math.cos(ang),dz=Math.sin(ang),inner=i%3===0;
          const l=(inner?.19:.42)*(.84+.15*Math.cos(i*1.3)),h=(inner?.64:.39)*(.91+.14*Math.sin(i));
          const w=inner?.045:.075,center=[px+dx*.14,base+h*.64,pz+dz*.14];
          const b=[px,base,pz],a=[center[0]-dz*w,center[1]-.04,center[2]+dx*w],r=[center[0]+dz*w,center[1]-.04,center[2]-dx*w],tip=[px+dx*l,base+h,pz+dz*l];
          const c=[0x658575,0x729387,0x789587][i%3];
          quad([b,a,tip,center],surface,c);quad([b,center,tip,r],surface,0x496d60);
        }
      }else{
        const count=type===1?29:17;
        for(let i=0;i<count;i++){
          const ang=i*2.39996+px,dx=Math.cos(ang),dz=Math.sin(ang);
          const l=.16+.22*(.5+.5*Math.cos(i*.85)),h=(type===1?.45:.28)+.16*Math.sin(i*1.51);
          const w=type===1?.018:.048,mid=[px+dx*l*.47,base+h,pz+dz*l*.47];
          quad([[px,base,pz],[mid[0]-dz*w,mid[1],mid[2]+dx*w],[px+dx*l,base+h*.69,pz+dz*l],[mid[0]+dz*w,mid[1]-.025,mid[2]-dx*w]],surface,
            type===1?[0x9c995b,0x78844e,0xb5ac75,0x84935e][i%4]:[0x8b9d87,0x657d68,0x768c74][i%3]);
        }
      }
    }
  }

  const palms=[];
  for(const avenue of [-96,-48,0,48,96]){
    for(let block=-2;block<=1;block++)for(const s of [-1,1]){
      for(let i=0;i<(avenue===0?2:1);i++){
        const z=block*48+(avenue===0?(i?35.3:13.4):22+rand()*7);
        const x=avenue+s*9.35;
        // Leave the mart-to-ATM approach and the garage apron open.
        if(avenue===0&&s===-1&&z>0&&z<45)continue;
        palms.push([x,z,.89+rand()*.26]);
      }
      if(avenue!==0||block%2===0)palms.push([block*48+24+(rand()-.5)*8,avenue+s*9.3,.80+rand()*.31]);
    }
  }
  for(const [x,z,s] of [[-9.3,24.9,1.11],[9.6,-17,1.13],[-9.25,-14.7,1.14],[10.0,40.1,.98],[39,-10,1.06],[-39,-10,.94]])palms.push([x,z,s]);
  const palmGroups=new Map();
  for(const [x,z,s] of palms){
    const yaw=rand()*TAU;
    if(propertyDrivewayClear(x,z)||buyerDrivewayClear(x,z))continue;
    const cx=Math.round(x/48)*48,cz=Math.round(z/48)*48,key=cx+','+cz;
    if(!palmGroups.has(key))palmGroups.set(key,{cx,cz,trees:[]});
    palmGroups.get(key).trees.push({x:x-cx,z:z-cz,s,yaw});
    box(x,.144,z,1.46,.045,1.46,0x999b89);box(x,.175,z,1.2,.025,1.2,0x635948);
  }
  const detailedPalms=[0,1,2].map(i=>palmGeometry(i,false));
  const distantPalms=[0,1,2].map(i=>palmGeometry(i,true));
  // r128 reads instance bounds from the geometry. Share the vertex buffers,
  // but give each street corner its own tight bound for camera and sun passes.
  for(const g of [...detailedPalms,...distantPalms])g.computeBoundingBox();
  let clusterIndex=0;
  for(const {cx,cz,trees} of palmGroups.values()){
    const variant=clusterIndex++%3,lod=new T.LOD();lod.position.set(cx,0,cz);
    for(const [g,distance] of [[detailedPalms[variant],0],[distantPalms[variant],42]]){
      const cell=new T.BufferGeometry();
      for(const [name,attr] of Object.entries(g.attributes))cell.setAttribute(name,attr);
      cell.setIndex(g.index);
      const mesh=new T.InstancedMesh(cell,palmMaterial,trees.length);mesh.customDepthMaterial=palmShadow;
      const bounds=new T.Box3(),treeBox=new T.Box3();
      for(let i=0;i<trees.length;i++){
        const t=trees[i];obj.position.set(t.x,.14,t.z);obj.rotation.set(0,t.yaw,0);obj.scale.setScalar(t.s);obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);
        bounds.union(treeBox.copy(g.boundingBox).applyMatrix4(obj.matrix));
      }
      cell.boundingSphere=bounds.getBoundingSphere(new T.Sphere());
      mesh.frustumCulled=true;mesh.name=distance?'Distant palms':'Feather palms';mesh.castShadow=true;mesh.receiveShadow=true;
      lod.addLevel(mesh,distance);mesh.visible=distance===0;
    }
    palmClusters.push(lod);world.add(lod);
  }
  const lampMat=new T.MeshLambertMaterial({color:0xffedcc,emissive:0xffce80,emissiveIntensity:0,vertexColors:true});
  lamps.push(lampMat);
  function pole(dir) {
    cyl(0,.31,0,.18,.50,0x7c8581);cyl(0,3.0,0,.087,5.8,0x838d8a);
    line(0,5.8,0,dir*.51,6.24,0,.074,0x88938d);line(dir*.51,6.24,0,dir*1.64,6.36,0,.068,0x8c9790);
    box(dir*1.7,6.34,0,.72,.18,.32,0x66716f);box(dir*1.7,6.23,0,.59,.045,.252,0xffffff,0,lampMat);
  }
  function hydrant(){
    // Cast barrel, flanged bonnet and threaded nozzle caps share the prop pivot.
    const profile=[[.245,.006],[.255,.04],[.248,.10],[.194,.14],[.18,.26],
      [.18,.76],[.207,.79],[.216,.825],[.212,.866],[.186,.877],[.174,.93],[.123,.995],[.054,1.02]];
    const barrel=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),12);
    append(barrel,surface,0xb84432,0,0,0,1,1,1);barrel.dispose();
    cyl(0,.833,0,.221,.017,0x843e32);
    cyl(0,1.046,0,.052,.08,0x9c8769);
    for(let i=0;i<6;i++){
      const a=i*TAU/6;cyl(.192*Math.cos(a),.872,.192*Math.sin(a),.022,.036,0x8b7964);
    }
    for(const [dx,dz] of [[1,0],[-1,0],[0,1]]){
      const r=dz?.129:.089;
      line(.14*dx,.55,.14*dz,.26*dx,.55,.26*dz,r,0xa73d2e);
      line(.25*dx,.55,.25*dz,.31*dx,.55,.31*dz,r*1.14,0xb1533d);
      line(.30*dx,.55,.30*dz,.344*dx,.55,.344*dz,r*.85,0x9c4636);
      line(.34*dx,.55,.34*dz,.37*dx,.55,.37*dz,r*.36,0x978467);
    }
  }
  function propGeo(builder){
    const temp=new Map();batchTarget=temp;builder();batchTarget=batches;
    return Array.from(temp,([mat,b])=>({mat,g:geometry(b)}));
  }
  const poleGeos=[propGeo(()=>pole(-1)),propGeo(()=>pole(1))], hydrantGeos=propGeo(hydrant);
  const streetLightLocations=[];
  function streetProp(x,z,kind,direction,interactive=true){
    if(kind==='hydrant'&&propertyDrivewayClear(x,z))z-=4.5;
    const gs=kind==='hydrant'?hydrantGeos:poleGeos[direction>0?1:0];
    const lampPoint=kind==='lamp'?{x:x+direction*2.75,z,lit:true}:null;
    if(lampPoint)streetLightLocations.push(lampPoint);
    if(interactive){
      const pivot=new T.Group();pivot.position.set(x,.13,z);world.add(pivot);
      for(const {mat,g} of gs){const m=new T.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;pivot.add(m);}
      const prop={x,z,r:kind==='hydrant'?.40:.35,broken:false,kind,mesh:pivot};
      props.push(prop);if(lampPoint)lampPoint.prop=prop;
    } else {
      for(const {mat,g} of gs)append(g,mat,0xffffff,x,.13,z,1,1,1);
    }
  }
  for(const a of streets)for(let j=-2;j<2;j++){
    const z=j*48+25.5,side=(j%2===0?1:-1),x=a+side*8.12;
    streetProp(x,z,'lamp',-side,Math.abs(x)<65&&Math.abs(z)<65);
    streetProp(a-side*8.10,z+11.6,'hydrant',1,Math.abs(x)<60&&Math.abs(z)<65);
  }
  streetProp(-8.11,15.4,'hydrant',1);streetProp(-8.1,-20.5,'lamp',1);
  // Corner signals and porcelain-green street blades.
  function intersection(x,z,sgn,rich){
    const xx=x+sgn*8.45,zz=z+sgn*8.60;
    cyl(xx,2.85,zz,.105,5.5,0x777d75);cyl(xx,.37,zz,.186,.63,0x7f837b);
    line(xx,5.5,zz,xx-sgn*1.2,6.0,zz,.09,0x848b81);
    line(xx-sgn*1.2,6,zz,xx-sgn*6.4,6,zz,.084,0x7b847c);
    for(const dx of [3.2,6.15]){
      const px=xx-sgn*dx;
      box(px,5.34,zz,.46,1.25,.36,0x484e46);
      for(let k=0;k<3;k++){
        const y=5.72-k*.37;
        box(px,y,zz+sgn*.21,.27,.23,.06,k===Math.abs(Math.round(x/48))%2*2?(k?0x639b67:0xc16448):0x464c42);
        box(px,y+.14,zz+sgn*.23,.32,.055,.21,0x4e554c);
      }
    }
    if(rich){
      const label=x===0?'PALM VISTA BLVD':x<0?'SUNSET AV':'OCEAN PARK RD';
      const f=frame(xx,zz+.13,0);
      f.b(sgn*.58,3.22,0,1.92,.35,.10,0x35604f);
      f.sign(sgn*.58,3.22,.062,1.88,.32,label,words(label,'','#326951','#ebead6','#c4d4b7'));
      const k=frame(xx,zz,-Math.PI/2);
      k.b(sgn*.58,3.63,0,2.08,.36,.10,0x38614f);
      k.sign(sgn*.58,3.63,.06,2.02,.32,'coast ave',words('COAST AVE','','#316650','#f2ebd2','#c3d2b7'));
    }
  }
  for(const x of streets)for(const z of streets)if(Math.abs(x)+Math.abs(z)<150){
    intersection(x,z,1,true);if(Math.abs(x)+Math.abs(z)<70)intersection(x,z,-1,true);
  }
  // Bus shelters and California street furniture.
  function shelter(x,z,yaw){
    const f=frame(x,z,yaw);
    for(const u of [-1.68,1.68]){f.b(u,1.45,0,.10,2.75,.11,0x627a76);f.b(u,1.35,.55,.095,2.6,.095,0x7c8e86);}
    f.b(0,2.88,.18,3.9,.15,1.74,0x839b91);
    f.b(0,.58,.06,3.15,.13,.59,0xa78b6b);
    f.b(-1.13,.33,.02,.12,.55,.51,0x78817b);f.b(1.13,.33,.02,.12,.55,.51,0x78817b);
    f.b(-1.45,1.61,-.06,.67,1.55,.14,0x475f61);
    f.sign(-1.45,1.61,.024,.55,1.38,'bus-ad',(c,w,h)=>{c.fillStyle='#f2c789';c.fillRect(0,0,w,h);c.fillStyle='#d97c59';c.beginPath();c.arc(282,41,29,0,TAU);c.fill();c.fillStyle='#588a80';c.fillRect(0,72,w,56);lettering(c,'COAST',256,96,w*.9,37,'#fff1c9');});
    f.b(2.4,1.50,.3,.075,2.9,.075,0x707e77);
    f.sign(2.4,2.83,.37,.68,.5,'bus',words('BUS','TRANSIT','#3f817c','#fff4cb','#d49d53'));
  }
  shelter(9.9,-33.6,-Math.PI/2);shelter(-60,9.9,Math.PI);shelter(58.1,22,-Math.PI/2);
  for(let i=0;i<38;i++){
    const x=pick(streets)+(rand()>.5?1:-1)*10.7,z=pick([-72,-24,24,72])+rand()*8-4;
    if((Math.abs(x)<12&&z>4&&z<40)||propertyDrivewayClear(x,z)||buyerDrivewayClear(x,z))continue;
    box(x,.36,z,.89,.48,2.55,0xb9b5a4);
    plantAvenueBed(x,z);
    for(let j=0;j<6;j++)rand(); // Keep the original six layout draws after each planter.
  }
  function surveil(x,z,yaw){
    cyl(x,2.75,z,.068,5.2,0x888e88);line(x,5.2,z,x,5.48,z+.38,.06,0x6b7472);
    const mesh=new T.Group();mesh.position.set(x,5.33,z);mesh.rotation.y=yaw;world.add(mesh);
    const m=new T.Mesh(new T.BoxGeometry(.31,.28,.63),new T.MeshLambertMaterial({color:0xe1daca}));
    m.position.set(0,0,.18);m.rotation.x=.31; mesh.add(m);
    const lens=new T.Mesh(new T.BoxGeometry(.17,.16,.1),new T.MeshLambertMaterial({color:0x374848}));lens.position.set(0,-.06,.50);mesh.add(lens);
    const sector=new T.BufferGeometry(),area=[0,0,0];
    for(let j=0;j<=22;j++){const a=-.51+j*1.02/22;area.push(15*Math.sin(a),0,15*Math.cos(a));}
    const ix=[];for(let k=1;k<=22;k++)ix.push(0,k,k+1);
    sector.setAttribute('position',new T.Float32BufferAttribute(area,3));sector.setIndex(ix);
    const cone=new T.Mesh(sector,new T.MeshBasicMaterial({color:0xeb5849,opacity:.095,transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1}));
    cone.position.set(x,.153,z);cone.rotation.y=yaw;world.add(cone);
    cameras.push({x,z,yaw,mesh,cone});
  }
  surveil(-13.7,-10.5,1.18);surveil(10.4,-30.8,.28);surveil(-33,9.7,2.45);
  surveil(39.3,20,Math.PI/2);surveil(-55,-30,Math.PI*.80);
  // Tourism billboard: screen-printed sun, layered coastal ridges, surf and palms.
  function coastalPrint(c,w,h){
    c.fillStyle='#edc596';c.fillRect(0,0,w,h);c.fillStyle='#719c9b';c.fillRect(0,0,w*.52,h);
    c.fillStyle='#f6c273';c.beginPath();c.arc(115,48,33,0,TAU);c.fill();
    for(const [y,ink] of [[76,'#b68371'],[91,'#576f77'],[104,'#397d7f']]){
      c.fillStyle=ink;c.beginPath();c.moveTo(0,y+7);c.lineTo(45,y-12);c.lineTo(82,y-7);c.lineTo(132,y-20);c.lineTo(180,y-6);c.lineTo(222,y-13);c.lineTo(276,y+3);c.lineTo(276,128);c.lineTo(0,128);c.fill();
    }
    for(let i=0;i<4;i++){c.fillStyle='#d5c996';c.fillRect(i*52+25,107+i*4,22,2);}
    function palm(x,y,s){
      c.save();c.translate(x,y);c.scale(s,s);c.strokeStyle='#315d59';c.lineWidth=4;c.beginPath();c.moveTo(0,59);c.quadraticCurveTo(7,25,0,0);c.stroke();c.lineWidth=2.6;
      for(let i=0;i<9;i++){const a=i*Math.PI/4.9-Math.PI*.63;const tx=Math.cos(a)*28,ty=Math.sin(a)*15;c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(tx*.48,ty-10,tx,ty+8);c.stroke();}c.restore();
    }
    palm(40,45,.98);palm(58,58,.67);
    c.fillStyle='#375e5c';c.fillRect(270,0,5,h);
    lettering(c,'PACIFIC',394,39,205,44,'#305d59');lettering(c,'COAST',394,78,211,47,'#305d59');
    lettering(c,'P A L M   V I S T A',394,112,199,15,'#865e46','Arial',800);
    grain(c,w,h,2200,.10);
  }
  function billboard(x,z,y,yaw,print){
    const f=frame(x,z,yaw);
    f.b(0,y-3.5,-.42,.43,6.9,.48,0x798078);f.b(0,y,-.12,11.2,3.64,.39,0x726e60);
    f.sign(0,y,.095,10.93,3.35,'coast-bill',print);
    for(const u of [-3.75,0,3.75]){f.b(u,y-1.91,.18,.10,.12,1.00,0x737e77);f.b(u,y-1.77,.61,.57,.13,.23,0x899087);}
  }
  billboard(-18,-55.7,12.4,.04,coastalPrint);billboard(28,56,10.8,Math.PI+.09,coastalPrint);
  const bankP=frame(11.4,-11.4,-.045);
  bankP.b(0,2.61,0,.24,4.94,.37,0x85958b);bankP.b(0,4.96,0,3.05,1.23,.40,0xaedad0);
  bankP.sign(0,4.96,.21,2.97,1.14,'bank pylon',words('BANK','PACIFIC NATIONAL','#376566','#ffebbc','#c99e54'));
  // Distant skyline has stepped crowns, skyline fins and distinct silhouettes.
  function tower(x,z,w,d,h,style,crown){
    building(x,z,w,d,h,0x91a3a6,style,0,false);
    if(crown){
      building(x,z,w*.81,d*.81,h+4.4,0xb6c1bc,style,h,false);
      building(x,z,w*.53,d*.53,h+7.5,0xa4b2ad,3,h+4.4,false);
      if(crown===2){cyl(x,h+10.6,z,.25,6.3,0x8f9998);cyl(x,h+13.3,z,.09,4.1,0xc6c4af);}
    }
    for(const s of [-1,1]){
      box(x+s*(w*.5-.15),h*.51,z+d*.5+.04,.35,h*.98,.45,0xbed0cd);
      box(x+s*(w*.5-.15),h*.51,z-d*.5-.04,.35,h*.98,.45,0xafbdb9);
    }
    if(w>=15)for(let y=8;y<h-1;y+=6.6)box(x,y,z,w+.20,.29,d+.20,0xa7bab9);
  }
  for(const row of [
    [-2,-157,12,13,34,3,1],[17,-165,15,14,56,3,2],[36,-163,17,14,37,2,0],
    [53,-150,13,13,42,3,1],[-33,-146,15,13,28,4,1],[-53,-152,18,15,26,3,0],
    [74,-157,16,14,32,3,1],[96,-140,14,12,32,2,0],[121,-150,16,15,23,4,0],
    [151,-72,15,14,37,3,1],[147,-49,15,12,44,3,2],[155,-24,19,15,31,2,0],
    [150,6,16,13,25,4,1],[146,53,12,12,29,3,0],
    [-148,43,14,15,26,4,1],[-151,15,13,13,32,2,1],[-152,-16,15,13,26,3,0],
    [-31,154,18,13,23,2,1],[-5,155,14,15,33,3,1],[21,150,18,14,43,3,2],[50,153,15,12,27,4,1]
  ])tower(...row);
    // Chaparral on the north and east rises behind downtown. The southwest
  // quadrant stays low, leaving the coastal neighborhoods open to the sky.
  const brushMap=canvas(512,256,(c,w,h)=>{
    let seed=28653;
    const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const grids=[4,12,32,80].map(n=>Float32Array.from({length:n*n},next));
    const at=(k,u,v)=>{
      const data=grids[k],n=Math.sqrt(data.length),x=(u-Math.floor(u))*n,y=(v-Math.floor(v))*n;
      const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
      const sample=(dx,dy)=>data[((j+dy)%n)*n+(i+dx)%n];
      return (sample(0,0)*(1-a)+sample(1,0)*a)*(1-b)+(sample(0,1)*(1-a)+sample(1,1)*a)*b;
    };
    const im=c.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=x/w,v=y/h,bend=.13*at(0,u,v);
      const brush=.42*at(1,u+bend,v)+.32*at(2,u,v)+.26*at(3,u,v);
      const clump=THREE.MathUtils.smoothstep(brush,.31,.64),ravine=Math.abs(at(0,u,v)-.48);
      const earth=THREE.MathUtils.smoothstep(ravine,.032,.105),rock=clump*earth,grit=(next()-.5)*13;
      const i=(y*w+x)*4;im.data[i]=198-85*rock+grit;im.data[i+1]=179-64*rock+grit;
      im.data[i+2]=141-54*rock+grit;im.data[i+3]=255;
    }
    c.putImageData(im,0,0);
  },true);
  ridgeMaterial=textured(brushMap);
  const ridgeMesh=bucket(ridgeMaterial),segments=128,steps=4;
  function hillProfile(a,band){
    const east=(1+Math.cos(a))*.5,north=(1-Math.sin(a))*.5;
    const coast=1-THREE.MathUtils.smoothstep(Math.cos(a-2.26),.12,.94)*.81;
    const ridge=15+east*14+north*9+6*Math.sin(3*a+.66)+4*Math.cos(7*a-.61)
      +4*Math.sin(14*a+.32)+1.7*Math.sin(28*a+.9);
    return coast*(ridge+band*(18+4*Math.cos(5*a)));
  }
  function hillside(a,f,band){
    const spur=Math.cos(10*a-1.3*f)+.45*Math.cos(21*a+.8*f);
    const front=158+52*band+5*Math.sin(3*a+.31)+3*Math.sin(9*a);
    const r=front+f*(38+3*spur)+3*spur*Math.sin(Math.PI*f);
    const h=hillProfile(a,band)*f+spur*Math.sin(Math.PI*f)*(1.6+f*3);
    return [Math.cos(a)*r,h-.8,Math.sin(a)*r];
  }
  for(let band=0;band<2;band++){
    const offset=ridgeMesh.pos.length/3;
    for(let i=0;i<=segments;i++)for(let j=0;j<=steps;j++){
      const f=j/steps,a=(i%segments)*TAU/segments,pt=hillside(a,f,band);
      const tangent=V(...hillside(a+.002,f,band)).sub(V(...hillside(a-.002,f,band)));
      const rise=V(...hillside(a,f+.004,band)).sub(V(...hillside(a,f-.004,band)));
      const normal=tangent.cross(rise).normalize();
      const drainage=.5+.5*Math.sin(19*a+2*f+1.3*Math.sin(a*6));
      const base=band?0xb5bcb0:0xabb292,straw=band?0xc3c1af:0xdfc8a1;
      const tint=color(base).clone().lerp(color(straw),.17+.56*drainage+.14*f);
      ridgeMesh.pos.push(...pt);ridgeMesh.norm.push(...normal.toArray());ridgeMesh.uv.push(i/segments*(band?24:20),f*.98);ridgeMesh.col.push(tint.r,tint.g,tint.b);
      if(i<segments&&j<steps){
        const k=offset+i*(steps+1)+j,next=k+steps+1;
        ridgeMesh.ix.push(k,next,k+1,k+1,next,next+1);
      }
    }
  }
  // A hillside neighborhood follows two contours. Tall stepped foundations
  // meet the slope, while shallow roofs catch the same light as the city.
  const previousHillBatch=batchTarget;
  batchTarget=new Map([[surface,bucket(surface)]]);
  for(let i=0;i<31;i++){
    const a=-.63+i*.054+(i%3)*.009,f=.48+.17*Math.sin(i*.53)+(i%2)*.19;
    const [x,y,z]=hillside(a,f,0),width=2.65+(i%3)*.67,rot=Math.PI/2-a+(i%3-1)*.21;
    box(x,y-.13,z,width,3.85,2.55,[0xcdbfa0,0xb59f87,0xe0cdb1,0xb6bab0][i%4],rot);
    box(x,y+1.86,z,width+.37,.22,2.87,i%3===0?0x987a61:0xa7a496,rot);
    const face=frame(x,z,rot);face.b(0,y+.99,1.282,width*.68,.68,.057,0x697974);
    if(i%3){const t=hillside(a+.021,f-.015,0);append(ellipt,surface,0x63755c,t[0],t[1]+1.35,t[2],.70,2.16,.76,0,a);}

  }
  batchTarget=previousHillBatch;

  function finishBatch(source,parent,label){
    for(const [mat,b] of source){
      const g=geometry(b);
      if(!mat.transparent&&mat.vertexColors&&!lamps.includes(mat))shadeRecesses(g);
      const mesh=new T.Mesh(g,mat);
      mesh.name=label;mesh.receiveShadow=true;
      // Vertex positions are already baked; moving props animate their parent groups.
      mesh.matrixAutoUpdate=false;
      // The ground extends under the whole city. Draw its opaque layers from
      // top to bottom after the buildings so depth testing rejects buried pixels
      // before sampling pavement textures and filtered sun shadows.
      if(mat===tileMat)mesh.renderOrder=7;
      else if(mat===junctionMat)mesh.renderOrder=8;
      else if(mat===streetMat)mesh.renderOrder=9;
      else if(mat===asphaltPlain)mesh.renderOrder=10;
      mesh.castShadow=mat!==shopGlass&&mat!==asphaltPlain&&mat!==streetMat&&mat!==tileMat&&mat!==junctionMat;
      if(mat===localScenePrint)mesh.castShadow=false;
      // Every hillside is beyond the playable shadow volume. Draw terrain
      // after the city so its texture is sampled only through visible gaps.
      if(mat===ridgeMaterial){mesh.castShadow=false;mesh.receiveShadow=false;mesh.renderOrder=11;}
      const shop=parent.userData.bakedInWorld||label==='Shop fittings';
      if(!mat.transparent&&(shop||parent===world&&mat===surface&&
        (label.startsWith('District ')||label==='Vista Cinema'||label==='Market building')))trimDistrictDraw(mesh,!label.startsWith('District '));
      if(b.depthWalls&&(parent===world||parent.userData.bakedInWorld)){
        const depthGeometry=new T.BufferGeometry();
        depthGeometry.setAttribute('position',g.attributes.position);
        depthGeometry.setIndex(b.depthWalls);
        // Three computes bounds over the whole shared position array. Only
        // the indexed wall vertices bound the occluder we actually draw.
        const bounds=new T.Box3(),point=new T.Vector3();
        for(const i of b.depthWalls)bounds.expandByPoint(point.fromBufferAttribute(g.attributes.position,i));
        depthGeometry.boundingSphere=bounds.getBoundingSphere(new T.Sphere());
        const shell=new T.Mesh(depthGeometry,streetDepthMaterial);
        shell.name='Commercial street wall depth';shell.matrixAutoUpdate=false;shell.renderOrder=-10;
        mesh.add(shell);streetDepthShells.push(shell);
      }
      parent.add(mesh);
    }
  }
  finishBatch(batches,world,'City surfaces');
  for(const [name,map] of districts)finishBatch(map,world,name);
  function finishDetailLevels(label,x,z,levels){
    const lod=new T.LOD();lod.name=label;lod.position.set(x,0,z);
    for(const [map,dist] of levels){
      const group=new T.Group();group.position.set(-x,0,-z);
      finishBatch(map,group,label+(dist?' distant':' detail'));
      lod.addLevel(group,dist);group.visible=dist===0;
    }
    world.add(lod);
  }
  finishDetailLevels('Market merchandise',-15,18.5,[[stockNear,0],[stockStreet,14],[stockFar,36]]);
  finishDetailLevels('Cinema vestibule',-25,-13,[[foyerNear,0],[foyerFar,57]]);
  function setRenderBudget(compact){
    for(const lod of palmClusters)lod.levels[1].distance=compact?30:42;
  }
  // Cheap pools of sodium light keep long nighttime sightlines readable.
  // All lamps share one draw on the ground, including distant avenues.
  const lightPoolTexture=canvas(64,64,(c,w,h)=>{
    const g=c.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
    g.addColorStop(0,'rgba(255,205,132,.36)');g.addColorStop(.47,'rgba(250,178,102,.17)');g.addColorStop(1,'rgba(232,135,76,0)');
    c.fillStyle=g;c.fillRect(0,0,w,h);
  });
  const poolMaterial=new T.MeshBasicMaterial({map:lightPoolTexture,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const poolGeometry=new T.PlaneGeometry(1,1);
  const pools=new T.InstancedMesh(poolGeometry,poolMaterial,streetLightLocations.length);
  for(let i=0;i<streetLightLocations.length;i++){
    const loc=streetLightLocations[i];
    obj.position.set(loc.x,.161,loc.z);obj.scale.set(7.5,9.5,1);obj.rotation.set(-Math.PI/2,0,0);obj.updateMatrix();pools.setMatrixAt(i,obj.matrix);
  }
  pools.onBeforeRender=()=>{
    for(let i=0;i<streetLightLocations.length;i++){
      const loc=streetLightLocations[i],lit=!loc.prop?.broken;
      if(loc.lit===lit)continue;
      loc.lit=lit;obj.position.set(loc.x,.161,loc.z);obj.scale.set(lit?7.5:0,lit?9.5:0,1);
      obj.rotation.set(-Math.PI/2,0,0);obj.updateMatrix();pools.setMatrixAt(i,obj.matrix);pools.instanceMatrix.needsUpdate=true;
    }
  };
  pools.visible=false;pools.renderOrder=1;world.add(pools);
  // A static probe at the shop window captures the actual street, including
  // the opposite motel and skyline. Re-bake only when the sun preset changes.
  const reflectionTarget=new T.WebGLCubeRenderTarget(128,{format:T.RGBAFormat,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const reflectionCamera=new T.CubeCamera(.22,710,reflectionTarget);
  reflectionCamera.position.set(-11.50,1.72,18.64);
  let reflectionKey='';
  function refreshReflection(renderer){
    const tone=scene.children.find(child=>child.isDirectionalLight);
    const key=tone?String(tone.intensity)+'/'+tone.color.getHexString():'day';
    if(reflectionKey===key)return reflectionTarget.texture;
    const previousTarget=renderer.getRenderTarget(),previousFace=renderer.getActiveCubeFace(),previousMip=renderer.getActiveMipmapLevel();
    const shadowAuto=renderer.shadowMap.autoUpdate,shadowDirty=renderer.shadowMap.needsUpdate;
    const hidden=[],lodAuto=[];
    function hide(node){if(node.visible){node.visible=false;hidden.push(node);}}
    try{
      clearCityOcclusion();
      for(const shell of streetDepthShells)hide(shell);
      for(const child of scene.children){
        const dome=child.isMesh&&child.material?.side===T.BackSide;
        if(child!==world&&!child.isLight&&!dome)hide(child);
      }
      world.traverse(node=>{
        if(node.material===shopGlass||node.material===upperGlazing)hide(node);
        if(node.isLOD&&node.autoUpdate){lodAuto.push(node);node.autoUpdate=false;}
      });
      renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=false;
      bakingShopProbe=true;reflectionCamera.updateMatrixWorld(true);reflectionCamera.update(renderer,scene);
      glassUniforms.reflection.value=reflectionTarget.texture;glassUniforms.useProbe.value=1;reflectionKey=key;
    }finally{
      bakingShopProbe=false;
      for(const node of hidden)node.visible=true;
      for(const node of lodAuto)node.autoUpdate=true;
      renderer.shadowMap.autoUpdate=shadowAuto;renderer.shadowMap.needsUpdate=shadowDirty;
      renderer.setRenderTarget(previousTarget,previousFace,previousMip);
    }
    return reflectionTarget.texture;
  }
  function setNight(night){
    glassUniforms.night.value=night?1:0;
    pools.visible=!!night;
    for(const mat of lamps)mat.emissiveIntensity=night?1.8:0;
    for(const mat of dayGlass){mat.emissive.setHex(night?0x272b22:0x000000);mat.emissiveIntensity=night?.60:0;}
  }
    // Sample the low walls, cabinets, trunks and building footprints once. Texels
  // encode lost skylight, independent of sun direction or time of day.
  function buildGroundContact(){
    const size=768,span=254,scale=size/span,mask=new Uint8Array(size*size);
    function stamp(x,z,w,d,reach,strength){
      const hw=w*.5,hd=d*.5,cx=(x+span/2)*scale,cz=(z+span/2)*scale;
      const x0=Math.max(0,Math.floor(cx-(hw+reach)*scale)),x1=Math.min(size-1,Math.ceil(cx+(hw+reach)*scale));
      const z0=Math.max(0,Math.floor(cz-(hd+reach)*scale)),z1=Math.min(size-1,Math.ceil(cz+(hd+reach)*scale));
      for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
        const dx=Math.max(0,Math.abs((i+.5-cx)/scale)-hw),dz=Math.max(0,Math.abs((j+.5-cz)/scale)-hd);
        const q=Math.max(0,1-Math.sqrt(dx*dx+dz*dz)/reach),ix=j*size+i;
        mask[ix]=Math.max(mask[ix],Math.round(255*strength*q*q));
      }
    }
    for(const b of blocks){
      const size=Math.max(b.w,b.d),major=size>6;
      stamp(b.x,b.z,b.w,b.d,major?4.6:1.6,major?.68:.50);
    }
    for(const {cx,cz,trees} of palmGroups.values())for(const tree of trees)stamp(cx+tree.x,cz+tree.z,.40,.40,1.25,.54);
    for(const bed of avenueBeds)stamp(bed.x,bed.z,.87,2.52,.82,.48);
    // The G channel records light under fixed ceiling fixtures, with a short
    // falloff that stays inside the room. Exterior paving reads only contact.
    const light=new Uint8Array(size*size);
    for(const lamp of ceilingSources){
      const r=3.25,cx=(lamp.x+span/2)*scale,cz=(lamp.z+span/2)*scale;
      const x0=Math.max(0,Math.floor(cx-r*scale)),x1=Math.min(size-1,Math.ceil(cx+r*scale));
      const z0=Math.max(0,Math.floor(cz-r*scale)),z1=Math.min(size-1,Math.ceil(cz+r*scale));
      for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
        const dx=(i+.5-cx)/(r*scale),dz=(j+.5-cz)/(r*scale);
        const q=Math.max(0,1-dx*dx-dz*dz),idx=j*size+i;
        light[idx]=Math.min(255,light[idx]+Math.round(q*q*191));
      }
    }
    const pixels=new Uint8Array(size*size*4);
    for(let i=0;i<mask.length;i++){pixels[4*i]=mask[i];pixels[4*i+1]=light[i];pixels[4*i+3]=255;}
    const tex=new T.DataTexture(pixels,size,size,T.RGBAFormat);
    tex.minFilter=tex.magFilter=T.LinearFilter;tex.generateMipmaps=false;tex.needsUpdate=true;
    return tex;
  }
  const cityContact=buildGroundContact();
  // Composite the photographed aggregate and existing markings into the same
  // mip chain during loading. Driving over the paint costs one albedo lookup.
  function bakeRoad(mat,width,depth,pixels){
    const original=mat.map,scan=document.getElementById('asphalt-detail');
    mat.map=canvas(pixels,pixels,(ctx,w,h)=>{
      ctx.drawImage(original.image,0,0,w,h);
      ctx.globalCompositeOperation='overlay';ctx.globalAlpha=.76;
      const nx=Math.max(1,Math.round(width/3.35)),nz=Math.max(1,Math.round(depth/3.35));
      for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)
        ctx.drawImage(scan,i*w/nx,j*h/nz,w/nx+.5,h/nz+.5);
      ctx.globalAlpha=.21;ctx.drawImage(scan,0,0,w,h);ctx.globalCompositeOperation='source-over';
    },true);
    mat.map.anisotropy=2;original.dispose();
  }
  bakeRoad(streetMat,15,25,1024);bakeRoad(junctionMat,48,48,2048);bakeRoad(asphaltPlain,8.57,8.57,512);
  function pavementFinish(mat){
    const previous=mat.onBeforeCompile;
    const road=mat===streetMat||mat===asphaltPlain||mat===junctionMat;
    mat.customProgramCacheKey=()=>road?'pavement-roughness':'pv-baked-paving';
    mat.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      if(road&&mat.isMeshPhongMaterial){
        shader.fragmentShader=shader.fragmentShader.replace('#include <specularmap_fragment>',`#include <specularmap_fragment>
          float mineral=dot(diffuseColor.rgb,vec3(.213,.715,.072));
          specularStrength=.12+.32*smoothstep(.24,.61,mineral);`);
      }else if(road){
        // The baked albedo already separates paint, aggregate and dark repairs.
        // Reuse that sample for the sun lobe instead of a second asphalt lookup.
        shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          float aggregate=dot(diffuseColor.rgb,vec3(.213,.715,.072));
          float wornPaint=smoothstep(.25,.64,aggregate);
          roughnessFactor=mix(.66+.22*smoothstep(.032,.15,aggregate),.53,wornPaint);`);
      }
      shader.uniforms.groundContact={value:cityContact};
      shader.vertexShader='varying vec2 pavingWorld;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\npavingWorld=(modelMatrix*vec4(transformed,1.)).xz;');
      shader.fragmentShader='varying vec2 pavingWorld;uniform sampler2D groundContact;\n'+
        shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
          vec2 bounce=texture2D(groundContact,pavingWorld/254.+.5).rg;
          diffuseColor.rgb*=1.-bounce.r*vec3(.68,.63,.58);
          diffuseColor.rgb*=1.+bounce.g*vec3(.32,.23,.12);`);
    };
  }
  for(const mat of [streetMat,junctionMat,asphaltPlain,tileMat,tileInterior,terrazzo,...Object.values(interiorFloors)])pavementFinish(mat);

  // Street-side broadleaf trees alternate with the ornamental palms. Each
  // spray has open, irregular edges and shares a cutout sheet and shadow pass.
  function plantShadeTrees(){
    let state=83831;
    const noise=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const sheet=canvas(512,512,ctx=>{
      for(let cell=0;cell<4;cell++){
        const ox=256*(cell%2),oy=256*(cell>>1);
        ctx.save();ctx.beginPath();ctx.rect(ox+2,oy+2,252,252);ctx.clip();ctx.translate(ox,oy);
        const leaves=[];
        function twig(x,y,angle,length,level){
          const ex=x+Math.sin(angle)*length,ey=y-Math.cos(angle)*length;
          ctx.lineWidth=level*.75+.70;ctx.strokeStyle=level>1?'#584b32':'#7a7447';
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(ex,ey);ctx.stroke();
          if(level)for(const sign of [-1,1]){
            const k=.48+.39*noise();twig(x+(ex-x)*k,y+(ey-y)*k,angle+sign*(.44+.62*noise()),length*(.60+.22*noise()),level-1);
          }
          if(level<2)for(let j=0;j<12;j++){
            const k=noise(),a=angle+(j%2?1:-1)*(.28+noise());
            leaves.push([x+(ex-x)*k,y+(ey-y)*k,a,10+noise()*16]);
          }
        }
        for(let i=0;i<5;i++)twig(127,231,(-.98+i*.47)+.13*noise(),72+noise()*30,3);
        for(const [x,y,a,l] of leaves){
          ctx.save();ctx.translate(x,y);ctx.rotate(a);
          const c=['#365c36','#436639','#597e45','#779253','#86a363','#a3ae6e'][Math.floor(noise()*6)];
          ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-l*.32,-l*.23,-l*.22,-l*.73,0,-l);ctx.bezierCurveTo(l*.26,-l*.58,l*.23,-l*.22,0,0);ctx.fill();
          ctx.strokeStyle='rgba(215,219,142,.38)';ctx.lineWidth=.7;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-l*.85);ctx.stroke();ctx.restore();
        }
        ctx.restore();
      }
    });
    sheet.anisotropy=2;
    const green=textured(sheet,{side:T.DoubleSide,alphaTest:.4});
    const depth=new T.MeshDepthMaterial({map:sheet,alphaTest:.4,depthPacking:T.RGBADepthPacking,side:T.DoubleSide});
    const sites=[[8.98,25.4],[-9.1,-28.6],[9.15,-31.4],[-76,-9.38],[-53.8,-9.42],[61,57.16],[83.2,57.55],[64.9,9.16],[33.4,-57.2],[-59.8,9.12],[-22.5,39.1],[39.15,20.4],[56.9,-32.2]];
    const groups=new Map(),prev=batchTarget;
    for(const [x,z] of sites){
      if(propertyDrivewayClear(x,z)||buyerDrivewayClear(x,z)||blocks.some(b=>Math.abs(b.x-x)<b.w*.5+.32&&Math.abs(b.z-z)<b.d*.5+.32))continue;
      const key=Math.floor(x/60)+','+Math.floor(z/60);
      if(!groups.has(key))groups.set(key,new Map());
      batchTarget=groups.get(key);
      blocks.push({x,z,w:.36,d:.36,height:3.4});
      box(x,.126,z,1.65,.035,1.65,0x827d6b);box(x,.149,z,1.48,.023,1.48,0x5d5743);
      for(let k=-3;k<=3;k++){box(x+k*.18,.170,z,.063,.022,1.37,0x777967);box(x,.174,z+k*.18,1.37,.017,.044,0x63695a);}
      const twist=noise()*6.28,scale=.9+noise()*.23;
      const branch=(a,b,ra,rb,swirl)=>{
        const ring=(p,r,t)=>[p[0]+r*Math.cos(t),p[1],p[2]+r*Math.sin(t)];
        for(let j=0;j<7;j++){
          const m=swirl+j*TAU/7,n=m+TAU/7;
          quad([ring(a,ra,m),ring(b,rb,m),ring(b,rb,n),ring(a,ra,n)],surface,[0x787359,0x817d60,0x68654e,0x87836c][j%4]);
        }
      };
      const fork=[x+.09,2.70*scale,z-.12];branch([x,.16,z],fork,.28,.17,twist);
      for(let limb=0;limb<7;limb++){
        const a=twist+limb*2.39996,rad=(1.55+.92*noise())*scale;
        const shoulder=[x+Math.cos(a)*rad*.46,(3.15+noise()*.78)*scale,z+Math.sin(a)*rad*.46];
        const end=[x+Math.cos(a)*rad,(4.25+noise()*1.48)*scale,z+Math.sin(a)*rad];
        branch(fork,shoulder,.116,.081,a);branch(shoulder,end,.085,.043,a+.1);
        for(let k=0;k<8;k++){
          const dir=a+k*2.39996,s=.56+noise()*.52;
          const bx=end[0]+Math.cos(dir)*s*.74,bz=end[2]+Math.sin(dir)*s*.74,by=end[1]-.52+noise()*.88;
          const dx=Math.cos(dir+.65),dz=Math.sin(dir+.65),w=.61+noise()*.41,h=.90+noise()*.67;
          const tip=[bx+Math.cos(dir)*.57,by+h,bz+Math.sin(dir)*.57];
          const base=[bx,by-.48,bz],cell=k%4,u=(cell%2)*.5,v=(cell>>1)*.5;
          const tint=by>end[1]?0xfff7dc:0xe0dfbe;
          quad([[base[0]-dx*w,base[1],base[2]-dz*w],[base[0]+dx*w,base[1],base[2]+dz*w],[tip[0]+dx*w,tip[1],tip[2]+dz*w],[tip[0]-dx*w,tip[1],tip[2]-dz*w]],green,tint,[u+.004,v+.004,u+.496,v+.004,u+.496,v+.496,u+.004,v+.496]);
        }
      }
    }
    batchTarget=prev;
    const group=new T.Group();group.name='Avenue shade trees';
    for(const cell of groups.values())finishBatch(cell,group,'Shade trees');
    for(const mesh of group.children)if(mesh.material===green){mesh.customDepthMaterial=depth;mesh.receiveShadow=false}
    world.add(group);
  }
  plantShadeTrees();

  // Occupied rooms share the existing window layout. Sample the light mask only
  // at night. Mullions, a blind and silhouettes on the sill break up the light.
  const windowLamps=[false,true].map(glass=>canvas(128,128,c=>{
    c.fillStyle='#000';c.fillRect(0,0,128,128);
    const x=glass?4:20,y=glass?5:19,w=glass?118:88,h=glass?115:73;
    const light=c.createLinearGradient(0,y,0,y+h);
    light.addColorStop(0,'#fff');light.addColorStop(.28,'#b7b7b7');light.addColorStop(1,'#616161');
    c.fillStyle=light;c.fillRect(x,y,w,h);
    c.fillStyle='#4c4c4c';c.fillRect(x+w*.65,y,w*.35,h*.52);
    for(let i=y+2;i<y+h*.52;i+=4){c.fillStyle='#939393';c.fillRect(x+w*.65,i,w*.35,1);}
    c.fillStyle='#1d1d1d';c.fillRect(x+w*.12,y+h*.81,w*.17,h*.19);
    c.fillRect(x+w*.78,y+h*.88,w*.16,h*.12);
    c.fillStyle='#080808';c.fillRect(x+w*.5-1.4,y,2.8,h);c.fillRect(x,y+h*.68,w,2.4);
  },true));
  facades.forEach((mat,style)=>{
    const prior=mat.onBeforeCompile;
    mat.customProgramCacheKey=()=> 'pv-occupied-windows';
    mat.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);shader.uniforms.afterHours=glassUniforms.night;
      shader.uniforms.windowLamps={value:windowLamps[style===3?1:0]};
      shader.vertexShader='varying float blockOffset;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nblockOffset=dot(position.xz,normal.xz);');
      shader.fragmentShader='uniform float afterHours;uniform sampler2D windowLamps;varying float blockOffset;\n'+
        shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        if(afterHours>.5){
          vec2 panes=vUv*2.0;
          float room=fract(sin(dot(floor(panes),vec2(49.13,17.79))+floor(blockOffset*.62)*3.39)*2573.16);
          vec3 lighting=mix(vec3(1.05,.63,.29),vec3(.57,.78,.88),smoothstep(.70,.97,room));
          totalEmissiveRadiance+=lighting*texture2D(windowLamps,panes).r*step(.43,room)*(.34+.66*room);
        }`);
    };
  });

  // A wall face defines a viewing pyramid. If that pyramid contains the entire
  // bounding box (and its near-field sun shadow), the district batch can be
  // omitted. Door openings never enter the test as filled rectangles.
  const hiddenBatches=[],staticBatches=[];
  // These storefront groups contain world-coordinate meshes. Moving doors,
  // LODs, and local-coordinate props keep their own visibility decisions.
  const candidates=world.children.flatMap(object=>object.userData.bakedInWorld?object.children:[object]);
  for(const mesh of candidates){
    if(!mesh.isMesh||!mesh.visible||mesh.isInstancedMesh||mesh.material.transparent||
       mesh.matrixAutoUpdate||!mesh.geometry?.index||mesh.geometry.index.count<900)continue;
    mesh.geometry.computeBoundingBox();staticBatches.push({mesh,b:mesh.geometry.boundingBox});
  }
  function clearCityOcclusion(){for(const mesh of hiddenBatches)mesh.visible=true;hiddenBatches.length=0;}
  const retailWalls=opaqueWalls.concat(shopWalls);
  const wallFrustum=new T.Frustum(),wallMatrix=new T.Matrix4(),wallBounds=new T.Box3();
  function cullCity(camera){
    clearCityOcclusion();
    const eye=camera.position,faces=[];
    const nearRetail=eye.x>=-119&&eye.x<=65&&Math.abs(eye.z)<38;
    for(const shell of streetDepthShells)shell.visible=nearRetail;
    shopWallFaces.length=0;wallView=camera;
    // Ignore the LOD hierarchy and the scene's dynamic doors. The store shells
    // contribute only immutable boxes authored in world coordinates.
    if(nearRetail){
      camera.updateMatrixWorld();
      wallFrustum.setFromProjectionMatrix(wallMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    }
    for(const wall of nearRetail?retailWalls:opaqueWalls){
      const dx=Math.max(wall.x0-eye.x,0,eye.x-wall.x1),dz=Math.max(wall.z0-eye.z,0,eye.z-wall.z1);
      if(dx*dx+dz*dz>25*25)continue;
      let inView=nearRetail;
      if(inView){
        wallBounds.min.set(wall.x0,wall.low,wall.z0);wallBounds.max.set(wall.x1,wall.high,wall.z1);
        inView=wallFrustum.intersectsBox(wallBounds);
      }
      function add(axis,a,b,c,d){
        const sign=eye[axis]<a?1:eye[axis]>b?-1:0;
        if(!sign)return;
        const gap=((sign===1?a:b)-eye[axis])*sign;
        if(gap<.22||gap>24||d-c<1.1)return;
        const lateral=axis==='x'?'z':'x',side=eye[lateral];
        if(inView&&gap>1){
          shopWallFaces.push({axis,lateral,sign,gap,side,area:(d-c)*(wall.high-wall.low)/(gap*gap),y:eye.y,origin:eye[axis],
            left:(c+.11-side)/gap,right:(d-.11-side)/gap,
            low:(wall.low+.055-eye.y)/gap,high:(wall.high-.065-eye.y)/gap});
        }
        if(!wall.shop)faces.push({axis,sign,gap,origin:eye[axis],side,
          left:c+.11,right:d-.11,low:wall.low+.055,high:wall.high-.065});
      }
      add('x',wall.x0,wall.x1,wall.z0,wall.z1);
      add('z',wall.z0,wall.z1,wall.x0,wall.x1);
    }
    if(shopWallFaces.length>8){
      shopWallFaces.sort((a,b)=>b.area-a.area);shopWallFaces.length=8;
    }
    if(!faces.length)return;
    const sunlight=scene.children.find(n=>n.isDirectionalLight);
    const dy=Math.max(1,sunlight.position.y-sunlight.target.position.y);
    const sx=(sunlight.target.position.x-sunlight.position.x)/dy,sz=(sunlight.target.position.z-sunlight.position.z)/dy;
    for(const {mesh,b} of staticBatches){
      let x0=b.min.x,x1=b.max.x,z0=b.min.z,z1=b.max.z;
      const dx=Math.max(x0-eye.x,0,eye.x-x1),dz=Math.max(z0-eye.z,0,eye.z-z1);
      if(dx+dz<1)continue;
      if(mesh.castShadow&&Math.hypot(dx,dz)<88){
        const height=Math.max(0,b.max.y+.25);
        x0+=Math.min(0,height*sx);x1+=Math.max(0,height*sx);z0+=Math.min(0,height*sz);z1+=Math.max(0,height*sz);
      }
      const low=mesh.castShadow?Math.min(0,b.min.y):b.min.y;
      for(const f of faces){
        const isX=f.axis==='x',a=isX?x0:z0,c=isX?x1:z1;
        const near=f.sign*((f.sign===1?a:c)-f.origin),far=f.sign*((f.sign===1?c:a)-f.origin);
        if(near<=f.gap+.15)continue;
        const k=f.gap/near,l=f.gap/far,left=(isX?z0:x0)-f.side,right=(isX?z1:x1)-f.side;
        if(f.side+Math.min(l*left,k*left)<=f.left||f.side+Math.max(l*right,k*right)>=f.right)continue;
        const y0=low-eye.y,y1=b.max.y-eye.y;
        if(eye.y+Math.min(l*y0,k*y0)<=f.low||eye.y+Math.max(l*y1,k*y1)>=f.high)continue;
        mesh.visible=false;hiddenBatches.push(mesh);break;
      }
    }
  }

  return {installStreetShadowCulling,cullCity,buyerBay,homeFurniture,storageCapacity,garageBays,airVolumes,ceilingSources,updateInteriorVisibility,roomAt,rooms,vaultDoor,vaultCash,marketDealer,blocks,props,lamps,targets,homes,cameras,streets,respawns,setNight,setRenderBudget,refreshReflection,reflectionTexture:reflectionTarget.texture};
}
