/* Procedural actors. A rigid articulated part shares one vertex-colour batch. */
const StreetModels = (() => {
  const pigment = new Map();
  const bodyMaterial = new THREE.MeshPhongMaterial({vertexColors:true, shininess:8, specular:0x181b1c});
  const carMaterial = new THREE.MeshPhongMaterial({vertexColors:true, shininess:65, specular:0x575e64});
  const black = '#1b2227', rubber = '#191c21', chrome = '#bdc5c5';
  const vector = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  let civilianIndex = 0, plateCounter = 0, lampCount = 0;
  function rgb(color) {
    if (!pigment.has(color)) pigment.set(color,new THREE.Color(color).convertSRGBToLinear());
    return pigment.get(color);
  }
  class Batch {
    constructor() { this.p = []; this.c = []; this.round = []; }
    tri(a,b,c,color) {
      const dye=rgb(color);
      this.p.push(...a,...b,...c);
      for(let i=0;i<3;i++) this.c.push(dye.r,dye.g,dye.b);
    }
    face(a,b,c,d,color) { this.tri(a,b,c,color); this.tri(a,c,d,color); }
    box(x,y,z,w,h,d,color,rx=0,ry=0,rz=0) {
      const bounds=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
      matrix.makeRotationFromEuler(new THREE.Euler(rx,ry,rz));
      const points=bounds.map(p=>{vector.set(p[0]*w*.5,p[1]*h*.5,p[2]*d*.5).applyMatrix4(matrix);return [vector.x+x,vector.y+y,vector.z+z];});
      for (const [a,b,c,d] of [[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]]) this.face(points[a],points[b],points[c],points[d],color);
    }
    // Elliptical sections ordered bottom to top: height, half-width, half-depth, centre x,z.
    loft(rings,color,segments=10) {
      const loops=rings.map(([y,w,d,x=0,z=0])=>Array.from({length:segments},(_,i)=>{
        const t=2*Math.PI*(i+.5)/segments; return [x+Math.cos(t)*w,y,z+Math.sin(t)*d];
      }));
      // Join the light across elliptical rings while keeping caps and stitched edges sharp.
      const normals=loops.map((loop,k)=>loop.map((q,i)=>{
        const prev=loop[(i+segments-1)%segments],next=loop[(i+1)%segments];
        const low=loops[Math.max(0,k-1)][i],high=loops[Math.min(loops.length-1,k+1)][i];
        const tx=next[0]-prev[0],tz=next[2]-prev[2],dy=high[1]-low[1];
        const nx=dy*tz,ny=(high[2]-low[2])*tx-(high[0]-low[0])*tz,nz=-dy*tx;
        const length=Math.hypot(nx,ny,nz)||1;return [nx/length,ny/length,nz/length];
      }));
      const offset=this.p.length,smoothed=[];
      for (let k=1;k<loops.length;k++) for(let i=0;i<segments;i++) {
        const j=(i+1)%segments;this.face(loops[k-1][i],loops[k][i],loops[k][j],loops[k-1][j],color);
        smoothed.push(...normals[k-1][i],...normals[k][i],...normals[k][j],...normals[k-1][i],...normals[k][j],...normals[k-1][j]);
      }
      this.round.push({offset,smoothed});
      const first=loops[0], last=loops[loops.length-1];
      for(let j=1;j<segments-1;j++){this.tri(first[0],first[j],first[j+1],color);this.tri(last[0],last[j+1],last[j],color);}
    }
    mesh(parent,x=0,y=0,z=0,material=bodyMaterial) {
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));
      geometry.computeVertexNormals();
      for(const span of this.round)geometry.attributes.normal.array.set(span.smoothed,span.offset);
      geometry.computeBoundingSphere();
      const part=new THREE.Mesh(geometry,material);part.position.set(x,y,z);part.castShadow=true;
      parent?.add(part);return part;
    }
  }
  // A distant actor costs a single draw call, including the wheels or limbs.
  function distantPerson(skin,hair,jacket,pants,sleeve,uniform,swat,shortSleeves,hat){
    const part=new Batch();
    part.loft([[.85,.163,.115],[.98,.202,.141],[1.22,.223,.154],[1.37,.234,.14],[1.44,.115,.09]],jacket,8);
    part.loft([[1.425,.057,.054],[1.51,.058,.059]],skin,8);
    part.loft([[1.477,.058,.068,0,-.014],[1.54,.10,.094,0,-.008],[1.665,.118,.119],[1.714,.098,.097]],skin,8);
    part.loft([[1.648,.118,.117,0,.012],[1.704,.107,.108,0,.009],[1.759,.044,.053]],hat||hair,8);
    if(hat)part.box(0,1.659,-.120,.170,.012,.092,hat,-.08);
    for(const side of [-1,1]){
      const x=side*.101;
      part.loft([[.105,.069,.074,x,side*.032],[.34,.079,.083,x,side*.022],[.52,.077,.077,x],[.78,.098,.102,x],[.92,.096,.10,x]],pants,6);
      part.loft([[.01,.081,.141,x,-.04+side*.032],[.064,.084,.143,x,-.04+side*.032],[.132,.071,.071,x,side*.032]],uniform?'#26292b':'#bcb8a6',6);
      const wrist=side*.258;
      part.loft([[.834,.034,.035,wrist,side*.035],[.904,.044,.043,wrist,side*.033]],skin,6);
      part.loft([[.90,.043,.053,wrist,side*.033],[1.115,.058,.064,side*.259]],shortSleeves?skin:sleeve,6);
      part.loft([[1.110,.059,.065,side*.259],[1.28,.083,.085,side*.239],[1.384,.073,.067,side*.219]],sleeve,6);
    }
    if(swat)part.box(0,1.2,-.128,.34,.27,.072,'#374248');
    return part.mesh(null);
  }
  function twoLevels(near,far,distance) {
    const lod=new THREE.LOD();lod.addLevel(near,0);lod.addLevel(far,distance);return lod;
  }
  function group(parent,x=0,y=0,z=0) { const o=new THREE.Group();o.position.set(x,y,z);parent.add(o);return o; }
  // A shared, wrapped cloth atlas supplies the broad drag folds first and a
  // fine yarn grain up close. A fourth white band leaves buttons and skin clean.
  let cloth;
  function garmentMaterial(){
    if(cloth)return cloth;
    const cv=document.createElement('canvas');cv.width=512;cv.height=512;
    const ctx=cv.getContext('2d'),pixels=ctx.createImageData(512,512);
    let seed=7127;
    for(let y=0;y<512;y++)for(let x=0;x<512;x++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const band=y>>7,warp=((x+(y>>1))%4===0?-5:2),yarn=((x+y*2)%7===0?3:0);
      const gr=band===3?255:Math.round(239+(seed/4294967296-.5)*14+warp+yarn);
      const i=(y*512+x)*4;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=gr;pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);
    // Atlas bands are jacket, sleeve, and jeans, each from shoulder to hem.
    const paths=[
      [[0,20,37,38,52,31],[123,30,96,37,80,64],[132,30,157,42,160,60],[247,83,206,94,193,108],
       [256,79,289,88,313,112],[14,104,48,94,75,88],[250,107,199,100,174,108],[391,29,361,43,355,55],[382,97,409,93,448,89],[495,111,464,100,444,104]],
      [[6,77,50,82,104,64],[100,87,148,73,170,83],[144,96,193,92,224,81],[230,54,265,63,304,55],[350,75,393,84,438,68],[393,106,424,94,457,97]],
      [[20,21,47,36,87,38],[128,9,111,27,84,37],[203,25,190,37,178,48],[206,102,249,92,277,98],
       [252,109,288,104,317,87],[358,26,397,38,422,44],[367,100,404,86,444,84],[483,106,452,110,429,106]]];
    ctx.lineCap='round';
    function stroke(line,shiftX,shiftY,w,color){
      ctx.beginPath();ctx.moveTo(shiftX+line[0],shiftY+line[1]);ctx.quadraticCurveTo(shiftX+line[2],shiftY+line[3],shiftX+line[4],shiftY+line[5]);
      ctx.lineWidth=w;ctx.strokeStyle=color;ctx.stroke();
    }
    paths.forEach((lines,row)=>{
      ctx.save();ctx.beginPath();ctx.rect(0,row*128,512,128);ctx.clip();
      for(const o of [-512,0,512])for(const path of lines){
        stroke(path,o,row*128,8,'rgba(52,57,59,.08)');
        stroke(path,o,row*128,3,'rgba(33,41,46,.14)');
        stroke(path,o,row*128-2,2,'rgba(255,255,255,.53)');
      }
      for(const x of [128,384]){
        ctx.fillStyle='rgba(56,57,53,.19)';ctx.fillRect(x,row*128,2,128);
        ctx.fillStyle='rgba(252,252,243,.9)';
        for(let y=2;y<125;y+=5)ctx.fillRect(x+3,row*128+y,1,2);
      }
      ctx.restore();
    });
    const texture=new THREE.CanvasTexture(cv);texture.wrapS=THREE.RepeatWrapping;texture.anisotropy=4;
    cloth=new THREE.MeshPhongMaterial({vertexColors:true,map:texture,shininess:6,specular:0x090b0b});
    return cloth;
  }
  function dress(part,row,yMin,yMax,w,d,skin){
    const g=part.geometry,pos=g.attributes.position,c=g.attributes.color,uv=new Float32Array(pos.count*2);
    for(let i=0;i<pos.count;i+=3){
      let min=1,max=0;
      for(let k=i;k<i+3;k++){
        const u=(Math.atan2(pos.getX(k)/w,pos.getZ(k)/d)/(Math.PI*2)+1)%1;
        min=Math.min(min,u);max=Math.max(max,u);uv[k*2]=u;
        const clean=skin&&Math.abs(c.getX(k)-skin.r)<.00002&&Math.abs(c.getY(k)-skin.g)<.00002;
        const y=Math.max(.006,Math.min(.994,(pos.getY(k)-yMin)/(yMax-yMin)));
        uv[k*2+1]=clean?.125:(3-row+y)/4;
      }
      if(max-min>.5)for(let k=i;k<i+3;k++)if(uv[k*2]<.5)uv[k*2]++;
    }
    g.setAttribute('uv',new THREE.BufferAttribute(uv,2));part.material=garmentMaterial();
    return part;
  }
  const paintCache=new Map();
  function graphic(id,w,h,paint) {
    if(paintCache.has(id))return paintCache.get(id);
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    paint(canvas.getContext('2d'),w,h);
    const tex=new THREE.CanvasTexture(canvas);tex.encoding=THREE.sRGBEncoding;tex.anisotropy=4;
    const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
    paintCache.set(id,mat);return mat;
  }
  function decal(parent,mat,x,y,z,w,h,ry=0,rx=0) {
    const p=new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);p.position.set(x,y,z);p.rotation.set(rx,ry,0,'YXZ');parent.add(p);return p;
  }
  function backGraphic() {
    return graphic('surf-club',256,256,c=>{
      c.fillStyle='#e6ca88'; c.beginPath();c.arc(128,105,76,0,Math.PI*2);c.fill();
      c.fillStyle='#e67746';c.beginPath();c.arc(128,105,64,0,Math.PI*2);c.fill();
      c.save();c.beginPath();c.arc(128,105,63,0,Math.PI*2);c.clip();
      for(let i=0;i<6;i++){c.fillStyle=i%2?'#ffcc78':'#e39a54';c.fillRect(58,104+i*8,144,5);}
      c.fillStyle='#204c4b'; c.beginPath(); c.moveTo(55,145);c.quadraticCurveTo(105,110,149,146);c.lineTo(210,165);c.lineTo(55,185);c.fill();
      c.lineCap='round';c.lineWidth=6;c.strokeStyle='#244847';c.beginPath();c.moveTo(104,145);c.quadraticCurveTo(107,115,101,81);c.stroke();
      for(const [x,y] of [[74,76],[73,93],[87,65],[111,64],[127,81],[127,97]]){c.beginPath();c.moveTo(101,81);c.quadraticCurveTo((101+x)*.5,Math.min(y,78)-14,x,y);c.quadraticCurveTo((101+x)*.5,Math.min(y,78)-1,101,81);c.fill();} c.restore();
      c.textAlign='center';c.lineJoin='round';c.strokeStyle='#214139';c.fillStyle='#fff0c5';c.lineWidth=6;c.font='italic bold 40px Georgia';c.strokeText('West Coast',128,170);c.fillText('West Coast',128,170);
      c.font='bold 15px sans-serif';c.fillText('S U R F   C L U B',128,195);
    });
  }
  // A four-face atlas is baked locally. The sculpt and the projected albedo
  // share the same eye, nose and lip landmarks across all four performances.
  let castMaterial;
  function skinFinish(){
    if(castMaterial)return castMaterial;
    const image=document.getElementById('cast-faces');
    if(!image?.naturalWidth)return null;
    const map=new THREE.Texture(image);map.encoding=THREE.sRGBEncoding;
    map.anisotropy=4;map.needsUpdate=true;
    const m=new THREE.MeshPhongMaterial({map,vertexColors:true,shininess:18,specular:0x080808});
    m.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float portraitWeight; varying float vPortraitWeight;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvPortraitWeight=portraitWeight;');
      shader.fragmentShader='varying float vPortraitWeight;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','').replace('#include <color_fragment>',
        '#include <color_fragment>\nvec3 portrait=mapTexelToLinear(texture2D(map,vUv)).rgb;\ndiffuseColor.rgb=mix(diffuseColor.rgb,portrait,clamp(vPortraitWeight,0.0,1.0));');
    };
    castMaterial=m;return m;
  }
  function sculptFace(head,skin,cover=false,medium=false){
    // Each ring is y, half width, half depth, centre z. More rings at the
    // eyelids, alar crease and lips keep a readable profile near the camera.
    const rings=[[-.010,.057,.066,-.022],[.004,.074,.088,-.025],[.019,.087,.097,-.025],
      [.035,.097,.105,-.025],[.050,.106,.111,-.023],[.062,.111,.116,-.023],
      [.071,.115,.117,-.021],[.083,.12,.122,-.016],[.097,.126,.125,-.012],
      [.108,.131,.127,-.009],[.123,.135,.13,-.007],[.14,.140,.131,-.004],
      [.156,.142,.134,-.002],[.170,.143,.134,0],[.184,.143,.136,.001],
      [.199,.142,.138,.003],[.22,.142,.140,.003],[.249,.14,.14,.007],
      [.27,.134,.134,.010],[.30,.115,.116,.015],[.328,.085,.09,.018],[.343,.045,.05,.018]];
    const angles=[];
    const frontSteps=medium?8:24,backSteps=medium?4:8;
    for(let i=0;i<=frontSteps;i++)angles.push(-Math.PI+i*Math.PI/frontSteps);
    for(let i=1;i<=backSteps;i++)angles.push(i*Math.PI/backSteps);
    function bell(x,y,cx,cy,w,h){return Math.exp(-(((x-cx)/w)**2+((y-cy)/h)**2));}
    function vertex(row,a){
      const [y,w,d,cz]=row,x=Math.cos(a)*w,ax=Math.abs(x),f=Math.max(0,-Math.sin(a));
      const bridge=.012*bell(x,y,0,.153,.016,.051);
      const nose=.032*bell(x,y,0,.119,.022,.024)+.015*bell(ax,y,.022,.108,.015,.013);
      const socket=-.012*bell(ax,y,.051,.164,.027,.016)+.010*bell(ax,y,.052,.19,.036,.014);
      const cheek=.012*bell(ax,y,.072,.13,.033,.025);
      const lips=.009*bell(x,y,0,.068,.043,.014)+.005*bell(x,y,0,.051,.032,.011);
      let nz=cz+Math.sin(a)*d-f*f*(bridge+nose+socket+cheek+lips);
      if(cover){
        // Use the same underlying sculpt at each vertex and offset outward.
        // A thicker rim at the nape clears the static hair silhouette.
        nz+=Math.sin(a)*(.012+.008*(1-f));return [x*1.073,y-.003,nz];
      }
      return [x,y,nz];
    }
    const levels=medium?[0,2,5,8,10,13,16,18,20,21].map(i=>rings[i]):cover?rings.filter(r=>r[0]<=.22):rings;
    if(cover)levels.unshift([-.051,.070,.069,-.009]);
    const loops=levels.map(r=>angles.map(a=>vertex(r,a)));
    const count=angles.length-1;
    const directions=loops.map((loop,k)=>loop.map((q,j)=>{
      const l=loop[(j+count-1)%count],r=loop[(j+1)%count];
      const bottom=loops[Math.max(k-1,0)][j],top=loops[Math.min(k+1,loops.length-1)][j];
      const tangent=new THREE.Vector3(r[0]-l[0],r[1]-l[1],r[2]-l[2]);
      return new THREE.Vector3(top[0]-bottom[0],top[1]-bottom[1],top[2]-bottom[2]).cross(tangent).normalize().toArray();
    }));
    const offset=head.p.length,smoothed=[];
    for(let k=1;k<loops.length;k++)for(let j=1;j<angles.length;j++){
      head.face(loops[k-1][j-1],loops[k][j-1],loops[k][j],loops[k-1][j],skin);
      smoothed.push(...directions[k-1][j-1],...directions[k][j-1],...directions[k][j],
        ...directions[k-1][j-1],...directions[k][j],...directions[k-1][j]);
    }
    head.round.push({offset,smoothed});return head.p.length/3;
  }
  let maskMaterial,maskGeometry;
  function knitFinish(){
    if(maskMaterial)return maskMaterial;
    const material=new THREE.MeshPhongMaterial({color:rgb('#282d30'),shininess:5,specular:0x050505});
    material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 vMaskP;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvMaskP=position;');
      shader.fragmentShader='varying vec3 vMaskP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 eye=vec2((abs(vMaskP.x)-.055)/.043,(vMaskP.y-.163)/.019);
        eye.y+=.13*eye.x;
        float r=length(eye);
        if(vMaskP.z<-.085 && r<1.)discard;
        float rim=(1.-smoothstep(1.,1.23,r))*step(vMaskP.z,-.085);
        float u=atan(vMaskP.x,vMaskP.z);
        vec2 stitch=vec2(u*42.,vMaskP.y*1390.);
        float grain=sin(stitch.x+sin(stitch.y)*.81)*cos(stitch.y);
        float soft=smoothstep(.26,1.15,gl_FragCoord.w);
        float seam=exp(-180.*abs(vMaskP.x))*.13*step(vMaskP.z,-.12);
        diffuseColor.rgb*=.97+.085*grain*soft-.44*rim+seam;
      `);
    };
    maskMaterial=material;return material;
  }
  function applyPortrait(part,faceCount,index){
    const geo=part.geometry,pos=geo.attributes.position,uv=new Float32Array(pos.count*2),weight=new Float32Array(pos.count);
    const ramp=(x,a,b)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
    for(let i=0;i<faceCount;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      // Do not wrap the frontal photograph onto the ear or the back of the neck.
      const u=.5-x/.222,v=.2575+(.165-y)*4.9;
      const pad=.004,clampTex=a=>Math.max(pad,Math.min(1-pad,a));
      uv[i*2]=((index%2)+clampTex(u))*.5;uv[i*2+1]=1-((index>>1)+clampTex(v))*.5;
      weight[i]=ramp(-z,.032,.087)*ramp(u,-.10,.13)*(1-ramp(u,.87,1.10))*
        ramp(y,-.003,.025)*(1-ramp(y,.207,.257));
    }
    geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));geo.setAttribute('portraitWeight',new THREE.BufferAttribute(weight,1));
    polishBody(geo);
    part.material=skinFinish();
  }
  // At street distance a cheek occupies a handful of pixels. Keep the head
  // rig, eye landmarks, cap brim and atlas, dropping the close-up sculpt.
  const mediumHeads=new Map();
  function streetHead(portrait,skin,hair,hat,swat){
    const key=[portrait,hair,hat,swat].join('/');
    if(!mediumHeads.has(key)){
      const head=new Batch(),faceCount=sculptFace(head,skin,false,true);
      const hairLoop=(a,h,r,w)=>[w*Math.cos(a),h-r*Math.sin(a),.009+w*Math.sin(a)];
      for(let i=0;i<8;i++){
        const a=(i+.5)*Math.PI/4,b=a+Math.PI/4;
        const l=hairLoop(a,.171,.078,.143),r=hairLoop(b,.171,.078,.143);
        const lt=hairLoop(a,.255,.007,.142),rt=hairLoop(b,.255,.007,.142);
        head.face(l,lt,rt,r,hair);
        head.tri(lt,[0,.35,.013],rt,hair);
      }
      for(const side of [-1,1])head.loft([[.106,.010,.012,side*.132,.007],
        [.147,.020,.026,side*.14,.006],[.180,.012,.019,side*.133,.006]],skin,5);
      if(swat){
        head.loft([[.168,.155,.158],[.219,.164,.164],[.306,.142,.143],[.377,.048,.052]],'#405053',8);
        head.box(0,.171,-.145,.225,.051,.034,'#212e38');
      }else if(hat){
        head.loft([[.208,.151,.149,0,.007],[.248,.15,.145],[.307,.126,.117],[.345,.055,.068]],hat,8);
        for(let i=0;i<4;i++){
          const tip=j=>{const q=j*.5-1;return [q*.133,.216+.012*(1-q*q),-.147-.083*(1-q*q)];};
          const l=tip(i),r=tip(i+1),a=[l[0],l[1]+.003,-.11],b=[r[0],r[1]+.003,-.11];
          head.face(l,a,b,r,hat);head.face(r,b,a,l,hat);
        }
      }
      const part=head.mesh(null);applyPortrait(part,faceCount,portrait);mediumHeads.set(key,part.geometry);
    }
    const part=new THREE.Mesh(mediumHeads.get(key),skinFinish());
    part.castShadow=true;part.visible=false;part.name='head.street';return part;
  }
  // A sleeve shares its upper inside edge with the chest. The outside and elbow
  // follow the arm, so raising it stretches the armhole instead of opening a gap.
  let sleeveMaterial;
  function fittedSleeve(batch,core,arm,elbow,side,short){
    const clothPart=dress(batch.mesh(null),1,short?-.25:-.44,.09,.086,.083);
    const geo=clothPart.geometry,pos=geo.attributes.position;
    const weights=new Float32Array(pos.count*4),indices=new Uint16Array(pos.count*4);
    for(let i=0;i<pos.count;i++){
      const height=THREE.MathUtils.smoothstep(pos.getY(i),-.115,.075);
      const inside=THREE.MathUtils.smoothstep(-side*pos.getX(i),-.048,.107);
      const chest=height*(.09+.91*inside);
      const fore=short?0:1-THREE.MathUtils.smoothstep(pos.getY(i),-.29,-.170);
      weights[4*i]=chest;weights[4*i+1]=1-chest-fore;weights[4*i+2]=fore;
      indices[4*i+1]=1;indices[4*i+2]=2;
    }
    geo.setAttribute('skinIndex',new THREE.BufferAttribute(indices,4));
    geo.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
    if(!sleeveMaterial){sleeveMaterial=clothPart.material.clone();sleeveMaterial.skinning=true;}
    const part=new THREE.SkinnedMesh(geo,sleeveMaterial);
    core.add(part);part.position.copy(arm.position);core.updateMatrixWorld(true);
    part.bind(new THREE.Skeleton([core,arm,elbow]));part.castShadow=true;part.frustumCulled=false;
  }

  // Points follow each phalanx, with an elliptical section normal to its path.
  // All three hand shapes share topology and blend on the GPU in one draw.
  const handForms=new Map(),handMaterial=new THREE.MeshPhongMaterial({
    vertexColors:true,shininess:12,specular:0x241a15,morphTargets:true,morphNormals:true
  });
  function finger(batch,path,dye){
    const previous=new THREE.Vector3(),next=new THREE.Vector3(),dir=new THREE.Vector3();
    const lateral=new THREE.Vector3(),depth=new THREE.Vector3(),facets=7;
    const rings=path.map(([x,y,z,r],i)=>{
      previous.fromArray(path[Math.max(0,i-1)]);next.fromArray(path[Math.min(path.length-1,i+1)]);
      dir.subVectors(next,previous).normalize();
      lateral.set(1,0,0).addScaledVector(dir,-dir.x).normalize();depth.crossVectors(lateral,dir);
      return Array.from({length:facets},(_,j)=>{
        const angle=2*Math.PI*j/facets,c=r*Math.cos(angle),s=r*.86*Math.sin(angle);
        return [x+c*lateral.x+s*depth.x,y+c*lateral.y+s*depth.y,z+c*lateral.z+s*depth.z];
      });
    });
    const normals=rings.map((row,i)=>row.map(p=>new THREE.Vector3(p[0]-path[i][0],p[1]-path[i][1],p[2]-path[i][2]).normalize().toArray()));
    const offset=batch.p.length,smoothed=[];
    for(let i=1;i<rings.length;i++)for(let j=0;j<facets;j++){
      const k=(j+1)%facets;batch.face(rings[i-1][j],rings[i][j],rings[i][k],rings[i-1][k],dye);
      const a=normals[i-1],b=normals[i];smoothed.push(...a[j],...b[j],...b[k],...a[j],...b[k],...a[k]);
    }
    batch.round.push({offset,smoothed});
    const last=rings[rings.length-1];for(let j=1;j<facets-1;j++)batch.tri(last[0],last[j+1],last[j],dye);
  }
  function articulatedHand(side,dye,glove){
    const key=[side,dye,glove].join('/');let geo=handForms.get(key);
    if(!geo){
      function shape(open,grip){
        const b=new Batch();
        b.loft([[-.073,.029,.011,side*.005,-.005],[-.065,.039,.015,side*.002,-.004],[-.053,.042,.017],[-.038,.039,.019],
          [-.021,.034,.020,-side*.002],[-.008,.029,.020],[.009,.027,.020],[.021,.023,.017],[.030,.014,.013]],dye,12);
        const palmCount=b.p.length/3;
        for(let j=0;j<4;j++){
          const baseX=side*(.0285-j*.019),length=[.064,.071,.066,.053][j],r=[.0097,.0101,.0094,.0081][j];
          let x=baseX,y=-.06+(j===3?.009:0),z=-.003;
          const path=[[x,y+.010,z,r*.83],[x,y,z,r]];
          for(let k=0;k<4;k++){
            const angle=.06+(1-open)*(.20+j*.082+k*.25)+grip*(.38+k*.57);
            const segment=length*[.39,.29,.23,.09][k];
            x+=side*(1.45-j)*segment*(.07+.20*open);
            y-=segment*Math.cos(angle);z-=segment*Math.sin(angle);
            path.push([x,y,z,r*[1.03,.86,.73,.22][k]]);
          }
          finger(b,path,dye);
          // The nail follows the distal phalanx in all three shapes.
          if(!glove){
            const a=path[3],c=path[4],dy=c[1]-a[1],dz=c[2]-a[2],len=Math.hypot(dy,dz);
            const ny=dz/len,nz=-dy/len,t=.73,px=a[0]+(c[0]-a[0])*t,py=a[1]+dy*t,pz=a[2]+dz*t;
            const nail='#'+rgb(dye).clone().lerp(rgb('#c59c86'),.25).convertLinearToSRGB().getHexString();
            b.box(px,py+ny*r*.73,pz+nz*r*.73,r*1.05,r*1.10,.0016,nail,Math.atan2(dz,dy),0,0);
          }
        }
        const thumb=[
          [side*.020,-.018,-.004,.016],[side*.033,-.030,-.011,.015],
          [side*(.046+.012*open-.008*grip),-.041,-.020-.008*grip,.012],
          [side*(.048+.024*open-.022*grip),-.057+.006*open,-.027-.014*grip,.010],
          [side*(.048+.028*open-.026*grip),-.060+.007*open,-.028-.015*grip,.004]];
        finger(b,thumb,dye);
        const geom=b.mesh(null).geometry,p=geom.attributes.position,uv=new Float32Array(p.count*2);
        for(let j=0;j<p.count;j++){
          const face=j<palmCount&&p.getZ(j)<-.007;
          uv[j*2]=face?.50+side*p.getX(j)*8:.015;
          uv[j*2+1]=face?.92+p.getY(j)*10:.015;
        }
        geom.setAttribute('uv',new THREE.BufferAttribute(uv,2));return geom;
      }
      geo=shape(0,0);
      const poses=[shape(1,0),shape(0,1)];
      geo.morphAttributes.position=poses.map(g=>g.attributes.position);
      geo.morphAttributes.normal=poses.map(g=>g.attributes.normal);
      handForms.set(key,geo);
    }
    if(!handMaterial.map){
      const cv=document.createElement('canvas');cv.width=cv.height=128;
      const ctx=cv.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,128,128);
      const pad=ctx.createRadialGradient(72,65,4,72,65,53);pad.addColorStop(0,'#ffe9dd');pad.addColorStop(1,'#fff');
      ctx.fillStyle=pad;ctx.fillRect(8,8,112,112);ctx.lineCap='round';
      for(const [x,y,cx,cy,ex,ey] of [[24,70,54,54,91,62],[27,84,54,73,88,72],[93,36,66,48,64,78],[41,41,48,50,53,54]]){
        ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(cx,cy,ex,ey);ctx.strokeStyle='#dcbfb0';ctx.lineWidth=1.6;ctx.stroke();
      }
      handMaterial.map=new THREE.CanvasTexture(cv);handMaterial.needsUpdate=true;
    }
    const part=new THREE.Mesh(geo,handMaterial);part.castShadow=true;return part;
  }

  function apronFront(batch,surface,clerk){
    const front=-Math.PI/2;
    function panel(y0,y1,width,lift,dye,skew=0){
      // Angular panels follow the underlying shirt, even at the belly and bust.
      const count=Math.max(3,Math.ceil((y1-y0)/.012));
      const grid=Array.from({length:count+1},(_,k)=>{
        const t=k/count,y=y0+(y1-y0)*t;
        return Array.from({length:17},(_,i)=>{
          const u=(i-8)/8,angle=front+(typeof skew==='function'?skew(t):skew)+u*width(t);
          const folds=.003*(1-t)*Math.cos(u*9+4*t);
          const pt=surface(y,angle,lift+folds);
          if(y<.949){pt[0]*=1+(.949-y)*1.4;pt[2]-=(.949-y)*.10;}
          return pt;
        });
      });
      for(let k=1;k<grid.length;k++)for(let j=1;j<17;j++){
        batch.face(grid[k-1][j-1],grid[k][j-1],grid[k][j],grid[k-1][j],dye);
      }
    }
    panel(.85,1.34,t=>1.12-.53*THREE.MathUtils.smoothstep(t,.4,.86),.009,'#5e7359');
    panel(.851,.86,()=>1.12,.012,'#465d49');
    for(const side of [-1,1]){
      panel(1.322,1.447,()=>.091,.010,'#3e6457',t=>side*(.48+.43*t));
      panel(1.32,1.335,()=>.096,.015,'#a99e7a',side*.49);
    }
    if(clerk){
      panel(1.095,1.168,t=>.22+.038*t,.014,'#455d49',-.28);
      panel(1.16,1.17,()=>.26,.017,'#9c8868',-.28);
      panel(1.276,1.301,()=>.176,.014,'#e6d3a3',.265);
      panel(1.280,1.284,()=>.10,.018,'#84634e',.265);
    }
  }
  const steeringRadius=.152, wheelTilt=.571;
  function wheelContact(side,steer){
    const a=(side<0?Math.PI-.23:.23)+steer*.84;
    const radial=steeringRadius*Math.sin(a);
    return {x:steeringRadius*Math.cos(a),y:1.338+radial*Math.cos(wheelTilt),z:-.31+radial*Math.sin(wheelTilt)};
  }
  function cutJacket(batch,shell,hero,tailored,tint,shade){
    const hem=hero?.927:tailored?.898:.949;
    const profile=[[hem,.178,.128],[hem+.027,.184,.135],[hem+.054,.188,.139],
      [1.012,hero?.209:.191,.147],[1.065,hero?.202:.186,.140],[1.13,.195,.149],
      [1.235,.217,.165],[1.31,.226,.157],[1.365,.218,.138],[1.40,.179,.115],
      [1.432,.123,.092],[1.446,.079,.077]].sort((a,b)=>a[0]-b[0]);
    const profileAt=y=>{
      let i=1;while(i<profile.length-1&&profile[i][0]<y)i++;
      const l=profile[i-1],h=profile[i],t=THREE.MathUtils.clamp((y-l[0])/(h[0]-l[0]),0,1);
      return [l[1]+t*(h[1]-l[1]),l[2]+t*(h[2]-l[2])];
    };
    function surface(y,a,lift=0){
      const [w,d]=profileAt(y),cs=Math.cos(a),sn=Math.sin(a);
      const drape=THREE.MathUtils.smoothstep(y,hem+.05,hem+.088);
      const tuck=Math.exp(-(((y-1.045)/.115)**2));
      const crease=(.007*Math.sin(a*7+(y-1)*14)+.004*Math.sin(11*a-23*y))*tuck;
      const sideFold=.005*Math.cos((y-1.31)*60+2.2*sn)*cs**4*Math.exp(-(((y-1.29)/.09)**2));
      const r=drape*(crease+sideFold);
      return [(w+r+lift)*cs,y,(d+r+lift)*sn-.003*Math.max(0,-sn)];
    }
    function normal(y,a){
      const top=surface(y+.0007,a),bottom=surface(y-.0007,a),next=surface(y,a+.002),prev=surface(y,a-.002);
      const v=new THREE.Vector3().fromArray(top).sub(new THREE.Vector3().fromArray(bottom));
      return v.cross(new THREE.Vector3().fromArray(next).sub(new THREE.Vector3().fromArray(prev))).normalize().toArray();
    }
    const heights=[...new Set([...profile.map(r=>r[0]),hem+.009,hem+.015,hem+.037,1.032,1.084,1.155,1.19,1.278,1.338])].sort((a,b)=>a-b);
    const seg=32,rows=heights.map(y=>Array.from({length:seg},(_,i)=>surface(y,i*2*Math.PI/seg)));
    const nrm=heights.map(y=>Array.from({length:seg},(_,i)=>normal(y,i*2*Math.PI/seg)));
    const offset=batch.p.length,smoothed=[];
    for(let k=1;k<rows.length;k++)for(let i=0;i<seg;i++){
      const j=(i+1)%seg,low=heights[k-1]-hem;
      const rib=hero&&low<.053;
      const dye=rib?(low>=.009&&low<.015||low>=.027&&low<.037?'#c6b890':'#354e43'):shell;
      batch.face(rows[k-1][i],rows[k][i],rows[k][j],rows[k-1][j],dye);
      smoothed.push(...nrm[k-1][i],...nrm[k][i],...nrm[k][j],...nrm[k-1][i],...nrm[k][j],...nrm[k-1][j]);
    }
    batch.round.push({offset,smoothed});
    function strip(y0,y1,a0,a1,width,depth,dye){
      const cuts=[0,1,...heights.filter(y=>y>y0&&y<y1).map(y=>(y-y0)/(y1-y0)),...Array.from({length:11},(_,i)=>(i+1)/12)].sort((a,b)=>a-b);
      for(let i=1;i<cuts.length;i++){
        const point=(u,edge)=>surface(y0+(y1-y0)*u,a0+(a1-a0)*u+edge*width,depth);
        batch.face(point(cuts[i-1],-1),point(cuts[i],-1),point(cuts[i],1),point(cuts[i-1],1),dye);
      }
    }
    const front=-Math.PI/2;
    if(hero){
      strip(hem+.001,1.439,front,front,.068,.0018,'#324e44');
      strip(hem+.006,1.430,front,front,.011,.0034,'#ac9876');
      for(const sign of [-1,1]){
        strip(1.042,1.133,front+sign*.49,front+sign*.89,.053,.0028,'#9f9577');
        strip(1.045,1.129,front+sign*.49,front+sign*.89,.023,.004,'#31483e');
        strip(1.31,1.431,front+sign*1.10,front+sign*.69,.010,.002,shade(shell,.77));
      }
    }
    if(!hero){
      for(const sign of [-1,1]){
        const points=[[1.441,.26],[1.439,.82],[1.382,.76],[1.367,.51]].map(([y,a])=>surface(y,front+sign*a,.004));
        if(sign>0)points.reverse();batch.face(...points,tint);batch.face(...points.reverse(),tint);
      }
    }
    return surface;
  }
  function embroideredBack(parent,surface){
    const g=new THREE.PlaneGeometry(1,1,18,14),pos=g.attributes.position,uv=g.attributes.uv;
    for(let i=0;i<pos.count;i++){
      const angle=Math.PI/2-(uv.getX(i)-.5)*1.66,y=1.09+uv.getY(i)*.28;
      pos.setXYZ(i,...surface(y,angle,.0025));
    }
    g.computeVertexNormals();g.computeBoundingSphere();parent.add(new THREE.Mesh(g,backGraphic()));
  }
  function makePerson(kind,color) {
    const mesh=new THREE.Group(), core=group(mesh);
    const hero=kind==='player', uniform=kind==='police'||kind==='swat', swat=kind==='swat';
    const n=civilianIndex++,portrait=hero?0:kind==='bankCaller'?1:kind==='marketClerk'?2:n%4;
    const skin=['#b3795a','#915a3d','#af7459','#bc8166'][portrait];
    const tailored=kind==='bankCaller'||kind==='teller';
    const jacket=hero?'#236454':tailored?'#394d55':uniform?(swat?'#343e43':'#223748'):(color??'#a0584e');
    const sleeve=hero?'#ded3ae':tailored?'#a8b8ba':jacket, pants=hero?'#435362':uniform?'#2c3742': ['#444c54','#675a4e','#546071'][n%3];
    const hair=hero?'#31241e':['#332b28','#46362d','#49372a'][n%3];
    const shortSleeves=!hero&&!swat&&!tailored&&(uniform||kind==='marketClerk'||n%3===0);
    const shade=(color,amount)=>'#'+rgb(color).clone().multiplyScalar(amount).convertLinearToSRGB().getHexString();
    const jacketSeam=shade(jacket,.68),pantsSeam=shade(pants,.70);
    const torso=new Batch();
    torso.loft([[.80,.153,.093],[.835,.187,.111],[.876,.204,.126],[.91,.201,.128],[.97,.181,.127],[1.04,.169,.116]],pants,18);
    const drape=cutJacket(torso,jacket,hero,tailored,shade(sleeve,1.07),shade);
    torso.loft([[1.42,.079,.073],[1.496,.074,.069],[1.52,.073,.067]],skin,16);
    torso.loft([[1.416,.104,.092],[1.435,.098,.086],[1.459,.086,.077],[1.466,.082,.076]],hero?'#355747':jacket,18);
    if(hero){
      torso.loft([[1.447,.096,.084],[1.451,.094,.083]],'#b3aa8d',18);
      const patch=drape(1.285,-2.13,.005);
      torso.box(...patch,.049,.037,.005,'#c8be9b',.02,.51,-.06);
      torso.box(patch[0]-.002,patch[1]+.001,patch[2]-.004,.031,.009,.004,'#466556',.02,.51,-.06);
    }else if(uniform){
      torso.loft([[.94,.198,.144],[.99,.199,.146]],'#1a2025');
      torso.box(0,.966,-.14,.063,.036,.018,chrome);
      torso.box(-.117,1.31,-.145,.046,.061,.014,'#d2aa57');
      torso.box(.13,1.28,-.137,.07,.075,.025,black);
      torso.box(-.18,1.411,-.047,.092,.022,.09,black);
      if(swat){torso.box(0,1.19,-.149,.32,.27,.075,'#263136');for(let i=-1;i<=1;i++)torso.box(i*.095,1.14,-.205,.078,.13,.045,'#465051');}
    }
    if(tailored){
      torso.face([0,1.228,-.17],[-.093,1.41,-.117],[0,1.443,-.093],[.093,1.41,-.117],'#b2c4c5');
      torso.face([0,1.238,-.17],[.017,1.272,-.169],[.009,1.41,-.126],[-.011,1.41,-.126],'#694943');
      for(const side of [-1,1]){
        const a=[0,1.212,-.165],b=[side*.052,1.29,-.166],c=[side*.132,1.381,-.126],d=[side*.086,1.41,-.119];
        if(side>0)torso.face(a,d,c,b,'#445b63');else torso.face(b,c,d,a,'#445b63');
        torso.box(side*.118,1.104,-.13,.07,.013,.015,'#263a42',0,-side*.40);
      }
      torso.box(0,1.075,.147,.31,.019,.009,'#344249');
      torso.box(0,1.075,.153,.041,.024,.012,'#958575');
    }
    const marketClerk=kind==='marketClerk',marketCustomer=kind==='marketShopper'||kind==='marketRunner';
    if(kind==='clerk'||kind==='teller'||marketClerk){
      if(kind==='clerk'||marketClerk){
        apronFront(torso,drape,marketClerk);
      }else{
        torso.box(0,1.28,-.157,.045,.23,.020,'#955841');
      }
      if(kind==='teller')torso.box(.108,1.31,-.155,.083,.033,.006,'#d9cba3',0,-.25);
    }
    if(!hero&&!uniform){
      // Tucked shirt, button placket and a waist belt break up the plain civilian torso.
      if(!tailored&&!['marketClerk','clerk'].includes(kind)){
        torso.box(0,1.22,-.161,.016,.284,.012,jacketSeam,-.02);
        for(let i=0;i<4;i++)torso.box(.001,1.113+i*.061,-.169,.010,.010,.006,'#c8bfa6');
        torso.face([.058,1.306,-.156],[.132,1.31,-.124],[.13,1.25,-.134],[.091,1.234,-.156],jacketSeam);
      }
      torso.loft([[.934,.19,.14],[.964,.197,.143]],'#4c4136',12);
      torso.box(0,.949,-.143,.053,.025,.010,'#aea08a');
    }
    const trunk=dress(torso.mesh(core),0,.91,1.45,.217,.148,rgb(skin));
    if(hero)embroideredBack(trunk,drape);
    const headPivot=group(core,0,1.477,0),head=new Batch();
    headPivot.scale.set(.82,.84,.89);
    const jaw=shade(skin,.83),lip=shade(skin,.59),hairLight=shade(hair,1.19);
    const faceCount=skinFinish()?sculptFace(head,skin):0;
    if(!faceCount)head.loft([[-.01,.052,.068,0,-.027],[.011,.079,.090,0,-.030],[.045,.103,.107,0,-.022],
      [.083,.116,.122,0,-.014],[.131,.136,.129,0,-.009],[.171,.142,.135],[.211,.14,.137,0,.002],
      [.263,.136,.137,0,.010],[.305,.11,.114,0,.014],[.342,.049,.069,0,.018]],skin,16);
    // The hairline slopes down towards the nape. This avoids a cap of hair floating at ear height.
    for(let i=0;i<16;i++){
      const section=j=>{
        const a=(j+.5)*Math.PI/8,side=Math.cos(a),back=Math.sin(a);
        return [[.143*side,.171-.078*back,.008+.14*back],[.149*side,.24-.018*back,.01+.140*back],
          [.13*side,.298,.014+.132*back],[.082*side,.337,.016+.085*back],[.025*side,.348,.024+.030*back]];
      };
      const l=section(i),r=section(i+1);
      for(let k=0;k<4;k++)head.face(l[k],l[k+1],r[k+1],r[k],i%4===1?hairLight:hair);
    }
    for(const side of [-1,1]){
      const x=v=>side*v;
      if(!faceCount){
      const panel=(a,b,c,d,dye)=>{if(side<0)head.face(d,c,b,a,dye);else head.face(a,b,c,d,dye);};
      // Eye sockets, folded lids and an iris on the forward-facing plane.
      const eye=(u,y)=>[x(u),y,-.144+(u-.036)*.40];
      panel(eye(.026,.167),eye(.050,.177),eye(.078,.164),eye(.053,.155),jaw);
      panel(eye(.029,.163),eye(.049,.171),eye(.077,.164),eye(.050,.158),'#d5bb9b');
      head.box(x(.051),.164,-.142,.013,.011,.006,'#352c27',0,-side*.32);
      panel(eye(.025,.182),eye(.041,.194),eye(.080,.187),eye(.083,.177),hair);
      }
      head.loft([[.100,.011,.014,x(.130),.009],[.132,.020,.026,x(.137),.006],
        [.173,.017,.025,x(.138),.004],[.183,.014,.018,x(.130),.004]],skin,8);
      head.box(x(.148),.146,.002,.006,.035,.021,jaw,0,0,side*.11);
      head.loft([[.116,.011,.015,x(.129),.025],[.167,.016,.029,x(.136),.024],[.209,.016,.041,x(.131),.027]],hair,8);
    }
    if(!faceCount){
    // A continuous bridge tapers into a tip and the softer wings of the nose.
    head.loft([[.097,.015,.012,0,-.141],[.109,.026,.019,0,-.149],[.123,.021,.023,0,-.151],
      [.151,.014,.015,0,-.138],[.178,.014,.009,0,-.127]],skin,10);
    for(const s of [-1,1])head.box(s*.015,.106,-.161,.010,.004,.008,lip);
    head.loft([[.055,.021,.007,0,-.123],[.062,.038,.008,0,-.13],[.069,.027,.007,0,-.131]],shade(skin,.85),10);
    head.face([-.034,.068,-.133],[-.011,.072,-.140],[.032,.068,-.133],[0,.065,-.141],lip);
    }
    if(swat){
      head.loft([[.17,.155,.158],[.205,.166,.165],[.29,.154,.154],[.355,.111,.12],[.38,.053,.064]],'#405053',12);
      head.box(0,.172,-.144,.23,.053,.038,'#212e38');
      for(const side of [-1,1])head.box(side*.146,.145,0,.028,.109,.095,'#303c3f');
    }else if(hero||uniform||n%4===1){
      const hat=hero?'#263d36':uniform?'#26333d':'#a8a99c';
      head.loft([[.207,.149,.144,0,.009],[.223,.153,.153,0,.004],[.255,.15,.146],[.31,.125,.119],[.347,.057,.068]],hat,16);
      head.loft([[.209,.151,.15,0,.004],[.221,.154,.154,0,.003]],shade(hat,.72),16);
      for(let i=0;i<8;i++){
        const edge=j=>{const q=j/4-1;return [q*.134,.216+.013*(1-q*q),-.147-.084*(1-q*q)];};
        const l=edge(i),r=edge(i+1),a=[l[0],l[1]+.003,-.111],b=[r[0],r[1]+.003,-.111];
        head.face(l,a,b,r,hat);head.face(r,b,a,l,shade(hat,.66));
      }
      if(uniform)head.box(0,.263,-.128,.040,.049,.016,'#c3a34e');
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4;
        const strip=(r,y,z)=>[Math.cos(a)*r,y,Math.sin(a)*r+z];
        const points=[strip(.151,.225,.005),strip(.147,.254,.004),strip(.124,.308,0),strip(.064,.341,0)];
        for(let k=1;k<points.length;k++){
          const low=points[k-1],hi=points[k],x=-Math.sin(a)*.0018,z=Math.cos(a)*.0018;
          const quad=[low,hi,[hi[0]+x,hi[1],hi[2]+z],[low[0]+x,low[1],low[2]+z]];
          head.face(...quad,shade(hat,1.52));head.face(...quad.reverse(),shade(hat,1.52));
        }
      }
      if(hero){
        head.box(0,.24,.15,.091,.025,.009,'#cfb78c');
        head.box(-.008,.253,-.148,.009,.032,.004,'#c5b487',0,0,-.30);
        head.box(.009,.253,-.148,.009,.032,.004,'#c5b487',0,0,.30);
      }
    }
    const headPart=head.mesh(headPivot);headPart.name='head';
    const hc=headPart.geometry.attributes.color,hp=headPart.geometry.attributes.position,baseSkin=rgb(skin);
    for(let i=0;i<hc.count;i++){
      if(Math.abs(hc.getX(i)-baseSkin.r)>.00002||Math.abs(hc.getY(i)-baseSkin.g)>.00002)continue;
      const x=Math.abs(hp.getX(i)),h=hp.getY(i),z=hp.getZ(i);
      const front=Math.max(0,Math.min(1,(-z-.005)/.087));
      const hollow=Math.exp(-((h-.165)**2/.00048+(x-.058)**2/.00077));
      const beard=(hero||uniform||n%3===1)?Math.max(0,1-Math.abs(h-.044)/.075)*front:0;
      const cheek=Math.exp(-((h-.116)**2/.00095+(x-.082)**2/.00132))*front;
      const shade=1-.20*hollow*front-.22*beard;
      hc.setXYZ(i,baseSkin.r*(shade+.035*cheek),baseSkin.g*(shade-.026*cheek),baseSkin.b*(shade+.06*beard-.028*cheek));
    }
    if(faceCount){
      applyPortrait(headPart,faceCount,portrait);
      if(!hero){
        const hat=uniform?'#26333d':n%4===1?'#a8a99c':null;
        headPivot.add(twoLevels(headPart,streetHead(portrait,skin,hair,hat,swat),8.5));
      }
    }
    if(!maskGeometry){
      const cover=new Batch();sculptFace(cover,'#343638',true);
      maskGeometry=cover.mesh(null).geometry;
    }
    const mask=new THREE.Mesh(maskGeometry,knitFinish());mask.castShadow=true;mask.visible=false;headPivot.add(mask);
    const arms=[], knees=[], hips=[], elbows=[],ankles=[],wrists=[],handMeshes=[];
    for(const s of [-1,1]){
      const arm=group(core,s*.228,1.347,0);arm.name=s<0?'shoulder.L':'shoulder.R';arms.push(arm);
      const elbow=group(arm,s*.028,-.23,0);elbow.name=s<0?'elbow.L':'elbow.R';elbows.push(elbow);
      const upper=new Batch(),longHem=hero?'#314d40':jacketSeam;
      const rows=[[-.227,.057,.062,s*.028,.004],[-.195,.064,.069,s*.022,.005],
        [-.173,.069,.068,s*.019,.003],[-.116,.077,.081,s*.010,.004],[-.054,.085,.091,-s*.002,.006],
        [-.001,.086,.092,-s*.012,.005],[.032,.081,.084,-s*.026,.003],[.058,.066,.070,-s*.047,.004],
        [.081,.048,.052,-s*.071,.005],[.091,.029,.034,-s*.091,.006]];
      if(shortSleeves){
        rows.unshift([-.241,.060,.064,s*.028,.003]);
        upper.loft([[-.246,.060,.065,s*.028,.003],[-.237,.061,.065,s*.028,.003]],jacketSeam,14);
      }else{
        rows.unshift([-.414,.039,.038,s*.028],[-.398,.045,.044,s*.029,.003],[-.382,.043,.045,s*.03,.001],
          [-.337,.053,.054,s*.033,.003],[-.289,.060,.062,s*.034,.006],[-.258,.054,.055,s*.03,.003]);
        upper.loft([[-.441,.035,.036,s*.028],[-.432,.038,.038,s*.028],[-.408,.041,.041,s*.028]],longHem,14);
        if(hero)for(const y of [-.435,-.423])upper.loft([[y,.039,.039,s*.028],[y+.003,.040,.040,s*.028]],'#b6aa8a',14);
      }
      upper.loft(rows,sleeve,14);
      if(hero)upper.box(s*.075,-.059,.010,.010,.045,.047,'#376453',0,0,-s*.09);
      fittedSleeve(upper,core,arm,elbow,s,shortSleeves);
      const hand=swat?'#32383c':skin;
      if(shortSleeves){
        const fore=new Batch();
        fore.loft([[-.215,.022,.019,0,-.003],[-.201,.028,.023,0,-.003],[-.175,.033,.030,0,-.004],
          [-.136,.043,.040,s*.004,-.004],[-.096,.052,.050,s*.007,-.003],
          [-.054,.055,.056,s*.006,.003],[-.021,.051,.055,s*.003,.006],[.014,.047,.049,0,.007],[.035,.037,.041,0,.005]],skin,14);
        fore.mesh(elbow);
      }
      const wrist=group(elbow,0,-.207,-.003);wrist.name=s<0?'wrist.L':'wrist.R';wrists.push(wrist);
      const palm=articulatedHand(s,hand,swat);wrist.add(palm);handMeshes.push(palm);
      const hip=group(core,s*.106,.883,0); hips.push(hip);
      const thigh=new Batch();thigh.loft([[-.367,.082,.086],[-.305,.089,.093],[-.125,.101,.103],[.019,.101,.106]],pants);
      const pocketZ=.084;
      thigh.face([-.056,-.015,pocketZ],[.063,-.015,pocketZ],[.053,-.107,pocketZ+.009],[.01,-.125,pocketZ+.012],pantsSeam);
      thigh.face([-.05,-.023,pocketZ+.003],[.056,-.023,pocketZ+.003],[.047,-.102,pocketZ+.012],[.01,-.117,pocketZ+.014],pants);
      if(hero)thigh.box(s*.084,-.062,.044,.018,.104,.083,'#4b5b66',0,0,-s*.08);
      dress(thigh.mesh(hip),2,-.37,.02,.096,.10);const knee=group(hip,0,-.349,0);knees.push(knee);
      const shin=new Batch();shin.loft([[-.404,.079,.081],[-.341,.073,.078],[-.202,.080,.083,0,.013],[-.062,.081,.088],[.014,.082,.082]],pants);
      shin.loft([[-.406,.077,.081],[-.387,.082,.084,0,-.003],[-.374,.079,.079,0,.002]],pantsSeam);
      shin.tri([s*.069,-.056,-.054],[-s*.049,-.083,-.072],[s*.044,-.069,-.072],pantsSeam);
      const shoe=hero?'#dad9c7':tailored?'#46413d':uniform?'#26292b':'#bdbbb0';
      const footBatch=hero?new Batch():shin;
      footBatch.loft([[-.524,.091,.150,0,-.049],[-.495,.093,.158,0,-.049],[-.453,.086,.147,0,-.047],[-.411,.076,.095,0,-.014],[-.373,.074,.081,0,.002]],shoe);
      footBatch.loft([[-.526,.090,.154,0,-.050],[-.495,.092,.159,0,-.049]],uniform||tailored?'#25282a':'#d6c8a7');
      if(hero){
        footBatch.box(0,-.444,-.124,.094,.013,.042,'#65766b',-.3);footBatch.box(0,-.415,-.094,.084,.012,.024,'#ebe2cc',-.36);
        const ankle=group(knee,0,-.4,0);ankles.push(ankle);
        footBatch.mesh(ankle,0,.4,0).name=s<0?'shoe.L':'shoe.R';
      }
      dress(shin.mesh(knee),2,-.406,.014,.077,.083);
    }
    const sack=new Batch();sack.loft([[-.22,.152,.105],[-.188,.237,.137],[-.09,.276,.157],[.065,.273,.153],[.163,.182,.098],[.211,.072,.068],[.244,.074,.062]],'#65724b',12);
    sack.loft([[.17,.101,.075],[.192,.098,.072]],'#aa9059');
    sack.box(0,-.043,.151,.102,.062,.012,'#c0af7c');
    const bag=sack.mesh(core,0,1.16,.221);bag.visible=false;
    const toolMount=group(elbows[1],0,-.255,-.013),tools={};
    for(const type of ['crowbar','pistol','smg']){
      const kit=new Batch();
      if(type==='crowbar'){
        kit.box(0,.054,-.173,.023,.026,.47,'#7c3e37',-.15);kit.box(0,.003,-.399,.024,.111,.025,'#9c9a92',-.45);kit.box(0,.060,.070,.025,.025,.061,'#aca79c');
      }else{
        const long=type==='smg';kit.box(0,.051,-.094,.051,.066,long?.31:.17,'#333a40');kit.box(0,-.009,-.059,.047,.13,.061,'#20262d',-.24);
        kit.box(0,.051,long?-.287:-.22,.039,.039,long?.13:.12,'#262d31');
        if(long){kit.box(0,-.007,-.156,.045,.131,.051,'#3f4649');kit.box(0,.055,.117,.053,.046,.15,'#414a4d');}
      }
      tools[type]=kit.mesh(toolMount);tools[type].visible=false;
    }
    const indoorActor=marketClerk||marketCustomer||['clerk','teller','caller','browser','bankCaller','bankVisitor'].includes(kind);
    let phone,parcel;
    if(indoorActor){
      const item=new Batch();
      item.box(0,-.26,-.018,.052,.118,.024,'#303d40');item.box(0,-.26,-.033,.042,.084,.005,'#8cbab4');
      phone=item.mesh(elbows[1]);phone.visible=false;
      const goods=new Batch(),paper=kind==='teller'||kind==='bankCaller'||kind==='bankVisitor';
      if(marketClerk||marketCustomer){
        // A sealed carton reads consistently in the customer's hand and over the scanner.
        goods.box(0,-.292,-.049,.098,.139,.070,'#cf8d4a');
        goods.box(0,-.287,-.086,.083,.079,.005,'#f0dfac');
        goods.box(0,-.274,-.09,.074,.024,.005,'#3c746c');
        for(let j=0;j<6;j++)goods.box(-.029+j*.010,-.314,-.091,.003+(j%2)*.002,.020,.003,'#4e5044');
        goods.box(0,-.219,-.049,.085,.010,.061,'#eac384');
      }else{
        goods.box(0,-.283,-.037,paper?.15:.089,paper?.012:.095,paper?.11:.071,paper?'#e3d2ac':'#bb8252');
        goods.box(0,-.281,-.075,.065,.026,.008,'#e4ce89');
      }
      parcel=goods.mesh(elbows[1]);parcel.visible=false;
    }
    let equipped='',lastLoot=-1,phase=n*1.64;
    function equip(masked,loot,weapon='crowbar'){
      mask.visible=!!masked;bag.visible=loot>0;
      if(lastLoot!==loot && loot>0){const k=.69+Math.min(.65,Math.sqrt(loot/16000)*.65);bag.scale.set(k,k,k);}
      lastLoot=loot;
      const next=(masked||uniform)?weapon:'';
      if(next!==equipped){for(const name in tools)tools[name].visible=name===next;equipped=next;}
    }
    const downAxis=new THREE.Vector3(0,-1,0),lowerRest=new THREE.Vector3(0,-.275,-.012), lowerAxis=lowerRest.clone().normalize();
    const upperRest=[new THREE.Vector3(-.028,-.23,0),new THREE.Vector3(.028,-.23,0)];
    const upperLength=upperRest[0].length(),lowerLength=lowerRest.length();
    const upperAxes=upperRest.map(rest=>rest.clone().normalize());
    const reachTarget=new THREE.Vector3(),ray=new THREE.Vector3(),bend=new THREE.Vector3(),joint=new THREE.Vector3(),axis=new THREE.Vector3();
    const shoulderInverse=new THREE.Quaternion(),upperQ=new THREE.Quaternion(),lowerQ=new THREE.Quaternion(),invCore=new THREE.Quaternion();
    const sat=x=>Math.max(0,Math.min(1,x));
    function ease(a,b,p){const k=sat((p-a)/(b-a));return k*k*(3-2*k);}
    function mix(a,b,w){return a+(b-a)*w;}
    const wristRest=new THREE.Vector3(0,-.207,-.003),wristAxis=wristRest.clone().normalize();
    const contactOffset=new THREE.Vector3(),wristTarget=new THREE.Vector3();
    const handRotation=new THREE.Quaternion(),parentRotation=new THREE.Quaternion(),handBasis=new THREE.Matrix4();
    const across=new THREE.Vector3(),lengthwise=new THREE.Vector3(),outside=new THREE.Vector3();
    const handEuler=new THREE.Euler();
    // In actor space, the palm stays on the rim while the wrist follows behind it.
    function gripFrame(i,steer){
      const side=i===0?-1:1,a=(side<0?Math.PI-.23:.23)+steer*.84;
      outside.set(Math.cos(a),Math.sin(a)*Math.cos(wheelTilt),Math.sin(a)*Math.sin(wheelTilt));
      lengthwise.set(0,-Math.sin(wheelTilt),Math.cos(wheelTilt));
      across.crossVectors(lengthwise,outside).normalize();
      return handRotation.setFromRotationMatrix(handBasis.makeBasis(across,lengthwise,outside));
    }
    // Two-bone analytic reach. Targets arrive in character-root coordinates, independent of torso sway.
    function reach(i,target,weight,atWrist=false){
      const foreLength=atWrist?wristRest.length():lowerLength;
      if(weight<=0)return;
      const shoulder=arms[i].position;
      reachTarget.set(target.x,target.y,target.z).sub(core.position).applyQuaternion(invCore);
      ray.copy(reachTarget).sub(shoulder);const distance=ray.length();
      if(distance<.0001)return;
      ray.divideScalar(distance);
      const d=Math.max(.04,Math.min(upperLength+foreLength-.001,distance));
      const along=(upperLength*upperLength-foreLength*foreLength+d*d)/(2*d);
      const rise=Math.sqrt(Math.max(0,upperLength*upperLength-along*along));
      // Keep elbows low and outboard, including at mask contact above the shoulder.
      bend.set(i===0?-.73:.73,-1,.24).addScaledVector(ray,-bend.dot(ray)).normalize();
      joint.copy(shoulder).addScaledVector(ray,along).addScaledVector(bend,rise);
      upperQ.setFromUnitVectors(upperAxes[i],axis.copy(joint).sub(shoulder).normalize());
      axis.copy(shoulder).addScaledVector(ray,d).sub(joint).normalize();
      lowerQ.setFromUnitVectors(atWrist?wristAxis:lowerAxis,axis).premultiply(shoulderInverse.copy(upperQ).invert());
      arms[i].quaternion.slerp(upperQ,weight);elbows[i].quaternion.slerp(lowerQ,weight);
    }
    function pose(t,speed=0,run=0,attack=0,gesture=null,stridePhase=null){
      const v=sat(Math.abs(speed)),gaitPhase=(stridePhase??t*(7.8+3.6*run))+phase;
      const swing=Math.sin(gaitPhase)*v,impact=sat(attack);
      const type=gesture?.type,p=sat(gesture?.phase??0),w=sat(gesture?.weight??1),side=gesture?.side===1?1:-1;
      const seated=type==='seated',gettingIn=type==='enter'||type==='exit',entry=type==='exit'?1-p:p;
      const sit=seated?w:gettingIn?ease(.24,.50,entry)*w:0;
      if(phone){phone.visible=type==='calling';parcel.visible=type==='serving'||type==='paperwork'||type==='browsing'&&p>.48||type==='checkout'&&p>=.13&&p<.77;}
      const workPose=type==='checkout'||type==='openTill'||type==='duck'||type==='paperwork'||type==='waiting'||type==='serving'||type==='browsing'||type==='calling'||type==='surrender';
      const useHands=workPose||type==='gate'||type==='terminal'||type==='mask'||type==='startle'||gettingIn||seated;
      core.position.set(0,(.014*Math.sin(t*1.8+phase)*(1-v)+Math.abs(Math.cos(gaitPhase))*.034*v)*(1-sit),0);
      core.rotation.set(-v*(.045+.065*run),-swing*.061,-swing*.027);
      headPivot.rotation.set(0,Math.sin(t*.67+phase)*.08*(1-v),0);
      for(let i=0;i<2;i++){
        const s=i===0?-1:1,gait=swing*s;
        const lift=type==='surrender'?w:0,forward=sit*.029;
        arms[i].position.set(s*(.222-.011*lift),1.347+.036*lift-.009*gait,-forward-.021*gait);
        wrists[i].rotation.set(.045+.085*gait,s*(1.06+.09*gait),-s*.05,'YXZ');
        handMeshes[i].morphTargetInfluences[0]=0;
        handMeshes[i].morphTargetInfluences[1]=equipped&&i===1&&!useHands?.74:0;
        hips[i].rotation.set(gait*(.59+.27*run),swing*.082,0);
        if(ankles[i])ankles[i].rotation.set(0,0,0);
        knees[i].rotation.set(-Math.max(0,-gait)*(.58+.44*run),0,0);
        arms[i].rotation.set(-gait*(.56+.27*run),s*.046,s*(.09+v*.025));
        elbows[i].rotation.set(.13+v*(.23+.48*run)-gait*.16,0,0);
      }
      toolMount.visible=!useHands||w<.14;
      if(equipped==='pistol'||equipped==='smg'){
        arms[1].rotation.x=.42+impact*.82;elbows[1].rotation.x=.63+impact*.10;
        toolMount.rotation.x=-arms[1].rotation.x-elbows[1].rotation.x;
      }else{toolMount.rotation.x=0;if(impact>0){arms[1].rotation.x=.12+impact*1.65;arms[1].rotation.z=-impact*.42;elbows[1].rotation.x=.32+impact*.48;}}
      if(!useHands||w<=0)return;
      let hands,handWeight=w;
      if(type==='gate'){
        const lower=p*w;
        headPivot.rotation.x=-.28*lower;core.rotation.x-=.26*lower;core.position.y-=.16*lower;
        for(let i=0;i<2;i++){hips[i].rotation.x+=.69*lower;knees[i].rotation.x-=1.2*lower;}
        hands=[{x:-.255,y:1.14-.41*lower,z:-.33},{x:.255,y:1.14-.41*lower,z:-.33}];
      }else if(type==='surrender'){
        headPivot.rotation.x=.08*w;
        hands=[{x:-.358,y:1.747+.006*Math.sin(t*2),z:-.11},{x:.366,y:1.762,z:-.087}];
      }else if(type==='duck'){
        const h=w*(.29+.017*Math.sin(t*2.6));
        core.position.y-=h;core.rotation.x-=.19*w;headPivot.rotation.x=-.17*w;
        const thigh=Math.acos(sat(1-h/.88));
        for(let i=0;i<2;i++){hips[i].rotation.x+=thigh;knees[i].rotation.x-=thigh*1.76;}
        hands=[{x:-.17,y:1.35-h,z:-.20},{x:.19,y:1.46-h,z:-.16}];
      }else if(type==='openTill'){
        const slide=ease(.23,.79,p),release=ease(.74,1,p);
        headPivot.rotation.x=-.22*w;core.rotation.x-=.15*w;
        hands=[{x:-.12,y:1.25,z:-.37},{x:.06,y:1.20+.03*release,z:-.29-.22*slide+.12*release}];
      }else if(type==='checkout'){
        // Pick, sweep past the scanner, lower into the bag, return to the keypad.
        const scan=ease(.15,.55,p),drop=ease(.56,.77,p),home=ease(.79,1,p);
        const x=mix(mix(.28,-.07,scan),.25,home);
        headPivot.rotation.x=-.14*w;headPivot.rotation.y=mix(-.16,.19,scan)*(1-home);
        hands=[{x:-.22,y:1.16+.07*drop,z:-.32},{x,y:1.23+.075*Math.sin(scan*Math.PI)-.13*drop+.13*home,z:-.29-.10*scan+.08*home}];
      }else if(type==='calling'){
        headPivot.rotation.z=.10*w;
        hands=[{x:-.22,y:1.03,z:-.14},{x:.15,y:1.61,z:-.045}];
      }else if(type==='serving'){
        const sweep=Math.sin(p*2*Math.PI);
        headPivot.rotation.x=-.13*w;
        hands=[{x:-.19,y:1.20,z:-.34},{x:.08+sweep*.14,y:1.27+.038*Math.cos(p*2*Math.PI),z:-.41}];
      }else if(type==='paperwork'){
        headPivot.rotation.x=-.20*w;
        hands=[{x:-.08,y:1.21,z:-.29},{x:.045+.05*Math.sin(2*Math.PI*p),y:1.23,z:-.30}];
      }else if(type==='waiting'){
        hands=[{x:-.12,y:1.04,z:-.19},{x:.08,y:1.03,z:-.20}];
      }else if(type==='browsing'){
        const pick=.5-.5*Math.cos(p*2*Math.PI);
        headPivot.rotation.y=.14*Math.sin(p*2*Math.PI);
        hands=[{x:-.18,y:1.05,z:-.17},{x:.21,y:1.17+.20*pick,z:-.19-.22*pick}];
      }else if(type==='mask'){
        const rise=ease(0,.43,p)*(1-ease(.63,1,p));
        headPivot.rotation.x=-.095*rise*w;
        hands=[{x:-.116,y:1.62,z:-.122},{x:.116,y:1.62,z:-.122}];handWeight*=rise;
      }else if(type==='terminal'){
        core.rotation.x-=.14*w;core.position.z+=.09*w;headPivot.rotation.x-=.13*w;
        const tap=Math.sin(p*12*Math.PI);
        hands=[{x:-.175,y:1.28,z:-.41},{x:.105+.03*Math.sin(p*8*Math.PI),y:1.06+.022*tap,z:-.37-.025*tap}];
      }else if(type==='startle'){
        const flinch=Math.sin(Math.PI*p)*w;
        core.rotation.x=.11*flinch;core.rotation.z=.10*flinch*side;
        headPivot.rotation.y=side*.30*flinch;
        hands=[{x:-.27,y:1.35,z:-.28},{x:.28,y:1.43,z:-.22}];handWeight=w*ease(.02,.28,p)*(1-ease(.70,1,p));
      }else{
        const tuck=gettingIn?Math.sin(Math.PI*ease(.22,.88,entry))*w:0;
        core.rotation.x=mix(core.rotation.x,.32,sit)-.11*tuck;
        core.rotation.z=-side*.21*tuck;core.rotation.y=-side*.25*tuck;
        // Lean around the hip rather than rotating the entire person at the ankle.
        const pivot=axis.set(0,.883,0).applyQuaternion(core.quaternion);
        core.position.y+=.883-pivot.y-.12*tuck;core.position.z-=pivot.z;core.position.x-=pivot.x;
        headPivot.rotation.x=-.21*sit-.18*tuck;
        for(let i=0;i<2;i++){
          const s=i===0?-1:1,lead=s===-side?1:.55;
          hips[i].rotation.x=mix(hips[i].rotation.x,1.31,sit)+.57*tuck*lead;
          hips[i].rotation.z=-s*(.09*sit+.15*tuck);
          knees[i].rotation.x=mix(knees[i].rotation.x,-.93,sit)-.65*tuck*lead;
        }
        const wheel=[wheelContact(-1,gesture.steer||0),wheelContact(1,gesture.steer||0)];
        const handle={x:-side*.35,y:1.13,z:-.20};
        hands=wheel;const handIndex=side<0?1:0;
        const onHandle=gettingIn?1-ease(.50,.83,entry):0;
        if(onHandle){const a=wheel[handIndex];hands[handIndex]={x:mix(a.x,handle.x,onHandle),y:mix(a.y,handle.y,onHandle),z:mix(a.z,handle.z,onHandle)};}
        handWeight*=seated?1:ease(0,.20,entry);
      }
      const gripBlend=gettingIn?ease(.08,.15,entry)*(1-ease(.225,.30,entry)):1;
      if(gettingIn&&gesture.hands){
        const hand=gesture.hands[0]||gesture.hands[1];
        if(hand){
          // Squat into a low sports-door handle while preserving the planted foot heights.
          const drop=Math.min(.34,Math.max(0,1.14-hand.y)*.84)*handWeight*gripBlend;
          core.position.y-=drop;
          const len=.874-drop;
          const thighBend=Math.acos(Math.max(-1,Math.min(1,(.349*.349+len*len-.525*.525)/(.698*len))));
          const lowerBend=Math.acos(Math.max(-1,Math.min(1,(.525*.525+len*len-.349*.349)/(1.05*len))));
          for(let i=0;i<2;i++){hips[i].rotation.x+=thighBend;knees[i].rotation.x-=thighBend+lowerBend;}
        }
      }
      invCore.copy(core.quaternion).invert();
      if(hero&&(gettingIn||seated)){
        const gate=seated?1:ease(0,.075,entry);
        const seatY=gesture.seatHeight??-.52;
        const rootY=gesture.rootHeight??seatY*(seated?1:ease(.28,.52,entry));
        for(let i=0;i<2;i++){
          const sideSign=i===0?-1:1;
          const lift=seated?1:ease(.245+(sideSign===side?.015:0),.355,entry);
          const fold=seated?1:ease(.33+(sideSign===side?.02:0),.50,entry);
          // Raise each sole above the sill before lateral travel, then rest it on the footwell.
          const footY=mix(.009,.313,lift)+.115*(gettingIn?Math.sin(Math.PI*ease(.27,.90,entry)):0)*lift;
          const footZ=-fold*(i===1?.55:.50);
          reachTarget.set(sideSign*(.106+fold*.046),footY+.126-rootY,footZ)
            .sub(core.position).applyQuaternion(invCore);
          const hip=hips[i],knee=knees[i],ankle=ankles[i];
          ray.copy(reachTarget).sub(hip.position);
          const d=Math.max(.06,Math.min(.7489,ray.length()));ray.normalize();
          const along=(.349*.349-.4*.4+d*d)/(2*d),rise=Math.sqrt(Math.max(0,.349*.349-along*along));
          axis.set(0,0,-1).applyQuaternion(invCore);
          bend.copy(axis).addScaledVector(ray,-axis.dot(ray)).normalize();
          joint.copy(hip.position).addScaledVector(ray,along).addScaledVector(bend,rise);
          upperQ.setFromUnitVectors(downAxis,axis.copy(joint).sub(hip.position).normalize());
          lowerQ.setFromUnitVectors(downAxis,axis.copy(hip.position).addScaledVector(ray,d).sub(joint).normalize())
            .premultiply(shoulderInverse.copy(upperQ).invert());
          hip.quaternion.slerp(upperQ,gate);knee.quaternion.slerp(lowerQ,gate);
          // Independently level the shoe; the shins can angle forwards without plunging a heel.
          lowerQ.copy(core.quaternion).multiply(hip.quaternion).multiply(knee.quaternion).invert();
          ankle.quaternion.slerp(lowerQ,gate);
        }
      }
      for(let i=0;i<2;i++){
        const base=hands[i],specified=gesture.hands?.[i];
        const target=specified?{x:mix(base.x,specified.x,gripBlend),y:mix(base.y,specified.y,gripBlend),z:mix(base.z,specified.z,gripBlend)}:base;
        const gripping=seated||gettingIn&&entry>.50;
        const orient=type==='surrender'?handWeight:gripping?handWeight*(seated?1:ease(.50,.88,entry)):0;
        if(orient>0){
          const sign=i===0?-1:1,raising=type==='surrender';
          if(raising)handRotation.setFromEuler(handEuler.set(-.09,sign*.13,sign*(Math.PI-.14),'YXZ'));
          else gripFrame(i,gesture.steer||0);
          // Surrender targets are palm centres. Grip targets are the cylindrical
          // space between the palm pad and curled second phalanges.
          contactOffset.set(0,raising?-.063:-.076,raising?-.005:-.027).applyQuaternion(handRotation);
          wristTarget.copy(target).sub(contactOffset);
          if(orient<1)reach(i,target,handWeight*(1-orient));
          reach(i,wristTarget,orient,true);
          parentRotation.copy(core.quaternion).multiply(arms[i].quaternion).multiply(elbows[i].quaternion).invert();
          wrists[i].quaternion.slerp(parentRotation.multiply(handRotation),orient);
          handMeshes[i].morphTargetInfluences[raising?0:1]=orient;
        }else{
          reach(i,target,handWeight);
          // Keep the root of the fingers aligned with the existing prop socket.
          wrists[i].rotation.y*=1-handWeight*.90;
        }
      }
    }
    function muzzle(out){
      toolMount.updateWorldMatrix(true,false);
      return out.set(0,.051,equipped==='smg'?-.352:-.28).applyMatrix4(toolMount.matrixWorld);
    }
    if(uniform)equip(false,0,swat?'smg':'pistol');
    if(!hero){
      const headwear=swat?'#405053':uniform?'#26333d':n%4===1?'#a8a99c':null;
      const far=distantPerson(skin,hair,jacket,pants,sleeve,uniform,swat,shortSleeves,headwear);pose(0,0);
      return {mesh:twoLevels(mesh,far,32),pose,equip,muzzle};
    }
    return {mesh,pose,equip,muzzle};
  }
  function rim(batch,side,radius,halfWidth) {
    const steps=28,hub=side*halfWidth;
    const point=(x,r,t)=>[x,r*Math.cos(t),r*Math.sin(t)];
    function ring(x0,r0,x1,r1,shade,outward){
      for(let i=0;i<steps;i++){
        const a=i*Math.PI*2/steps,b=(i+1)*Math.PI*2/steps;
        const v=[point(x0,r0,a),point(x0,r0,b),point(x1,r1,b),point(x1,r1,a)];
        if(outward<0)v.reverse();batch.face(...v,shade);
      }
    }
    ring(-halfWidth,radius*.88,-halfWidth*.77,radius,rubber,1);
    ring(-halfWidth*.77,radius,halfWidth*.77,radius,'#242829',1);
    ring(halfWidth*.77,radius,halfWidth,radius*.88,rubber,1);
    ring(hub,radius*.88,hub*1.012,radius*.70,'#282c2d',side);
    ring(hub*1.012,radius*.70,hub*1.031,radius*.648,chrome,side);
    ring(hub*1.031,radius*.648,hub*.80,radius*.592,'#5a6466',side);
    ring(hub*.78,radius*.598,hub*.78,.002,'#383f42',side);
    ring(hub*.86,radius*.50,hub*.86,radius*.25,'#85857e',side);
    ring(hub*1.002,radius*.853,hub*1.009,radius*.835,'#414544',side);
    ring(hub*.875,radius*.468,hub*.875,radius*.454,'#555956',side);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      const v=[point(hub*.88,radius*.443,a-.038),point(hub*.88,radius*.486,a-.025),
        point(hub*.88,radius*.486,a+.025),point(hub*.88,radius*.443,a+.038)];
      if(side<0)v.reverse();batch.face(...v,'#494f50');
    }
    for(let i=0;i<5;i++){
      const a=i*Math.PI*2/5;
      for(const d of [-1,1]){
        const v=[point(hub*1.035,radius*.18,a+d*.25),point(hub*1.035,radius*.18,a+d*.04),
          point(hub*.99,radius*.65,a+d*.33),point(hub*1.005,radius*.65,a+d*.45)];
        if(d*side<0)v.reverse();batch.face(...v,'#bac3c4');batch.face(v[3],v[2],v[1],v[0],'#9fa8a8');
      }
    }
    ring(hub*1.05,radius*.216,hub*1.07,.001,'#858f91',side);
    for(let i=0;i<5;i++){const a=i*Math.PI*2/5;batch.box(hub*1.081,radius*.142*Math.cos(a),radius*.142*Math.sin(a),.008,.015,.015,'#465056');}
  }
  function plateGraphic(n) {
    return graphic('plate'+n,256,96,(c,w,h)=>{
      c.fillStyle='#ddd9c8';c.fillRect(0,0,w,h);c.strokeStyle='#8e9290';c.lineWidth=5;c.strokeRect(3,3,w-6,h-6);
      c.textAlign='center';c.fillStyle='#aa5149';c.font='italic bold 21px Georgia';c.fillText('San Andreas',w*.5,23);
      c.fillStyle='#233147';c.font='bold 49px monospace';c.fillText(['SUN 284','7VQH 192','4LGC 771','PALM 38','GT  073'][n],w*.5,74);
    });
  }
  function patrolDoor() {
    return graphic('patrol-door',512,180,(c,w,h)=>{
      c.fillStyle='#27313a';c.textAlign='center';c.font='italic bold 91px sans-serif';c.fillText('POLICE',w*.56,104);
      c.font='bold 21px sans-serif';c.fillText('L O S   S A N T O S',w*.55,138);
      c.fillStyle='#ad8b42';c.beginPath();for(let i=0;i<12;i++){const a=i*Math.PI/6-Math.PI/2,r=i%2?26:43;const x=51+r*Math.cos(a),y=83+r*Math.sin(a);if(i)c.lineTo(x,y);else c.moveTo(x,y);}c.fill();
      c.fillStyle='#48493d';c.beginPath();c.arc(51,83,13,0,Math.PI*2);c.fill();
    });
  }
  // A tiny shared reflection probe. Its six faces are sampled in world space as cars turn.
  function reflectionProbe(){
    const size=64, canvases=[];
    const bases=[[1,0,0,0,0,-1,0,-1,0],[-1,0,0,0,0,1,0,-1,0],
      [0,1,0,1,0,0,0,0,1],[0,-1,0,1,0,0,0,0,-1],
      [0,0,1,1,0,0,0,-1,0],[0,0,-1,-1,0,0,0,-1,0]];
    for(const b of bases){
      const cv=document.createElement('canvas');cv.width=cv.height=size;const ctx=cv.getContext('2d');
      const im=ctx.createImageData(size,size);
      for(let iy=0;iy<size;iy++)for(let ix=0;ix<size;ix++){
        const u=2*(ix+.5)/size-1,v=2*(iy+.5)/size-1;
        let x=b[0]+b[3]*u+b[6]*v,y=b[1]+b[4]*u+b[7]*v,z=b[2]+b[5]*u+b[8]*v;
        const l=Math.hypot(x,y,z);x/=l;y/=l;z/=l;
        const heading=Math.atan2(z,x),cell=Math.floor((heading+Math.PI)*13);
        const height=.025+.20*Math.abs(Math.sin(cell*19.382))**3;
        const warm=(1+Math.cos(heading-.85))*.5;
        let col;
        if(y<-.20)col=[53,55,54];
        else if(y<-.035)col=[127+34*warm,127+18*warm,120];
        else if(y<height){const shade=82+Math.abs(Math.sin(cell*3.7))*52;col=[shade+15*warm,shade+7*warm,shade+4];}
        else{const sky=Math.min(1,Math.max(0,y));col=[219-114*sky,226-62*sky,215+9*sky];}
        const idx=4*(iy*size+ix);im.data[idx]=col[0];im.data[idx+1]=col[1];im.data[idx+2]=col[2];im.data[idx+3]=255;
      }
      ctx.putImageData(im,0,0);canvases.push(cv);
    }
    const tex=new THREE.CubeTexture(canvases);tex.encoding=THREE.sRGBEncoding;tex.needsUpdate=true;return tex;
  }
  let carFinish;
  function setStreetReflection(texture){
    const f=finishes();
    if(!texture||f.glass.envMap===texture)return;
    // The daylight/time preset already captures this cubemap for shop windows.
    for(const m of [f.enamel,f.metal,f.glass]){m.envMap=texture;m.needsUpdate=true;}
  }
  function finishes(){
    if(carFinish)return carFinish;
    const envMap=reflectionProbe();
    const enamel=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.22,metalness:.30,envMap,envMapIntensity:.90});
    const metal=new THREE.MeshPhongMaterial({vertexColors:true,shininess:95,specular:0x908a80,envMap,combine:THREE.MixOperation,reflectivity:.28});
    const trim=new THREE.MeshPhongMaterial({vertexColors:true,shininess:9,specular:0x15191c});
    const glass=new THREE.MeshPhongMaterial({vertexColors:true,transparent:true,opacity:.40,depthWrite:false,
      color:0x617b83,specular:0xa1b6c1,shininess:130,envMap,combine:THREE.MixOperation,reflectivity:.42});
    // Laminated glass has an unobstructed view at normal incidence and picks
    // up a strong skyline reflection when seen edge-on.
    glass.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>',
        '#include <alphamap_fragment>\nfloat grazing = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\ndiffuseColor.a *= 0.78 + 1.53 * grazing * grazing;');
    };
    carFinish={enamel,metal,trim,glass,night:false};return carFinish;
  }
  function setCarNight(night){
    const f=finishes();if(f.night===night)return;f.night=night;
    f.enamel.envMapIntensity=night?.25:.90;f.metal.reflectivity=night?.10:.28;f.glass.reflectivity=night?.17:.42;
  }
  // Separate the painted skin, bright metal and cabin trim while preserving a shared batch per finish.
  function finishBatch(paint,police){
    const groups=new Map(),materials=finishes();
    const classify=c=>c===paint||(police&&c==='#eeeae0')?'enamel':c===chrome?'metal':'trim';
    function get(c){const key=classify(c);if(!groups.has(key))groups.set(key,new Batch());return groups.get(key);}
    return {face(a,b,c,d,dye){get(dye).face(a,b,c,d,dye)},tri(a,b,c,dye){get(dye).tri(a,b,c,dye)},
      box(x,y,z,w,h,d,dye,rx=0,ry=0,rz=0){get(dye).box(x,y,z,w,h,d,dye,rx,ry,rz)},
      mesh(parent){for(const [name,b] of groups){const part=b.mesh(parent,0,0,0,materials[name]);if(name==='enamel')polishBody(part.geometry);}}};
  }
  // Average only adjacent paint planes with a shallow break angle. Door seams,
  // grille recesses and hard spoiler edges keep their stamped-in silhouette.
  function polishBody(geometry){
    const pos=geometry.attributes.position,n=geometry.attributes.normal,groups=new Map();
    for(let i=0;i<pos.count;i++){
      const key=Math.round(pos.getX(i)*1e4)+','+Math.round(pos.getY(i)*1e4)+','+Math.round(pos.getZ(i)*1e4);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    }
    const original=n.array.slice();
    for(const ids of groups.values())for(const i of ids){
      const a=i*3,ix=original[a],iy=original[a+1],iz=original[a+2];let x=0,y=0,z=0;
      for(const j of ids){
        const b=j*3,nx=original[b],ny=original[b+1],nz=original[b+2];
        if(nx*ix+ny*iy+nz*iz>.81){x+=nx;y+=ny;z+=nz;}
      }
      const d=Math.hypot(x,y,z);
      if(d>0)n.setXYZ(i,x/d,y/d,z/d);
    }
  }
  const tireCache=new Map();
  function coastRallyNumber(){
    return graphic('coast-rally-73',256,256,(c,w,h)=>{
      c.fillStyle='#f4e7be';c.beginPath();c.arc(128,128,118,0,Math.PI*2);c.fill();
      c.strokeStyle='#404f48';c.lineWidth=5;c.stroke();
      c.fillStyle='#37473f';c.textAlign='center';c.font='bold 20px sans-serif';c.fillText('COAST RALLY',w/2,75);
      c.font='italic bold 107px Georgia';c.fillText('73',w/2,168);
      c.fillStyle='#aa5b38';c.fillRect(82,190,92,7);
    });
  }

  // Condition marks are built once and revealed at appraisal thresholds.
  // Light scuffs expose the primer; progressively heavier contact splits the
  // rear lens and leaves cracks on the sloping rear glass.
  function collectorDetails(shell) {
    const money=new Batch();
    for(let i=0;i<2;i++){
      const x=.40+i*.037,z=.015+i*.092,y=.424+i*.059;
      money.box(x,y,z,.235,.048,.12,'#889775',0,.09);
      money.box(x+.01,y+.003,z,.047,.052,.123,'#e3c67f',0,.09);
      money.box(x-.065,y+.026,z,.043,.004,.073,'#566c59',0,.09);
    }
    const cash=money.mesh(shell);cash.name='Cash / passenger seat';
    const layers=[];
    for(let k=0;k<3;k++){
      const wear=new Batch();
      const x=k===1?.53:-.57,y=.43+(k%2)*.08;
      for(let i=0;i<4;i++){
        const base=x+i*.026,level=y+i*.018;
        wear.tri([base-.102,level,2.184],[base+.135-i*.024,level+.024,2.186],
          [base-.052,level+.014,2.186],i%2?'#a59b8e':'#635e5a');
      }
      if(k>0){
        wear.box(.69,.551,2.213,.23,.042,.014,'#542f2e',0,0,-.06);
        wear.box(.72,.554,2.222,.093,.019,.012,'#827374',0,0,-.09);
      }
      if(k===2){
        const point=(x,t)=>[x,.78+.507*t,1.486-.810*t];
        const links=[[-.35,.30,-.48,.42],[-.48,.42,-.47,.61],[-.48,.42,-.62,.47],
          [-.35,.30,-.22,.27],[-.22,.27,-.14,.13],[-.35,.30,-.40,.08],[-.35,.30,-.24,.53]];
        for(const [ax,at,bx,bt] of links){
          const v=[point(ax-.004,at),point(bx-.004,bt),point(bx+.004,bt),point(ax+.004,at)];
          wear.face(...v,'#c6cccc');wear.face(...v.reverse(),'#c6cccc');
        }
      }
      const part=wear.mesh(shell);part.castShadow=false;part.visible=false;part.name='Impact wear '+(k+1);layers.push(part);
    }
    return {showCash(on){cash.visible=!!on;},setCondition(hp){
      for(const [i,limit] of [96,75,45].entries())layers[i].visible=hp<limit;
    }};
  }

  function makeCar(kind,color) {
    const duty=kind==='serviceCruiser';if(duty)kind='police';
    const mesh=new THREE.Group(),tactical=kind==='swatVan';
    const shell=group(mesh),police=kind==='police'||tactical,collector=kind==='collector',sport=kind==='sport'||collector,suv=kind==='suv'||tactical;
    const paint=police?'#252c33':color??'#b04035',white=tactical?'#38494d':'#eeeae0';
    const halfW=sport?.98:suv?.99:.94,halfL=sport?2.18:suv?2.24:2.25;
    const rimR=suv?.395:sport?.343:.355, belt=suv?1.05:sport?.73:.87;
    const roof=suv?1.82:sport?1.31:1.46,roofFront=sport?-.36:-.49,roofRear=suv?1.52:sport?.67:.75;
    const windowFront=sport?-1.11:-1.05, windowRear=suv?1.79:1.48;
    const body=finishBatch(paint,police),windows=new Batch(),finish=finishes();
    // Hood, door sill, boot and bumpers have distinct crown and taper profiles.
    const backDivision=sport?.46:.18;
    const sections=[[-halfL,halfW*.88,.32,belt-.18],[-halfL+.17,halfW*.98,.26,belt-.105],[-1.30,halfW,.245,belt-.04],[-.75,halfW*1.005,.24,belt],[backDivision,halfW*1.005,.24,belt+.014],[.94,halfW*.999,.245,belt+.03],[halfL-.24,halfW*.983,.29,belt+.02],[halfL,halfW*.915,.35,belt-.049]];
    const lidSkin=duty?new Batch():null;
    const hingeY=belt+.035;
    const profiles=sections.map(([z,w,base,top])=>[[-w*.89,base,z],[w*.89,base,z],[w,base+.11,z],[w,top-.106,z],[w*.95,top,z],[0,top+.018,z],[-w*.95,top,z],[-w,top-.106,z],[-w,base+.11,z]]);
    const lerp=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);
    const archRadius=rimR+.046;
    const arcCuts=[];
    const axleSpacing=suv?1.42:sport?1.32:1.37;
    for(const axle of [-axleSpacing,axleSpacing])for(let k=0;k<=9;k++)arcCuts.push(axle+archRadius*Math.cos(k*Math.PI/9));
    for(let i=1;i<profiles.length;i++){
      const start=sections[i-1][0],end=sections[i][0];
      const cuts=[start,...[windowFront,windowRear,...arcCuts].filter(z=>z>start&&z<end).sort((a,b)=>a-b),end];
      for(let part=1;part<cuts.length;part++){
        const mid=(cuts[part-1]+cuts[part])*.5;
        const f0=(cuts[part-1]-start)/(end-start),f1=(cuts[part]-start)/(end-start);
        const axle=mid<0?-axleSpacing:axleSpacing;
        const inArch=Math.abs(mid-axle)<archRadius;
        if(inArch){
          for(const side of [-1,1]){
            const edge=(t,z)=>{
              const hood=lerp(profiles[i-1][side>0?4:6],profiles[i][side>0?4:6],t);
              const arc=Math.sqrt(Math.max(0,archRadius*archRadius-(z-axle)**2));
              const y=rimR+.005+arc,weight=arc/archRadius,wx=side*(halfW+.008+.037*weight);
              // Retain a shoulder above the tire at the arch crown. Connecting
              // the raised lip straight to the lower hood used to invert the skin.
              const ridgeY=Math.max(hood[1]-.012,y+.045);
              return {hood,shoulder:[side*(halfW-.015),ridgeY,z],lip:[wx,y+.026,z],
                edge:[wx+side*.003,y,z],liner:[side*(halfW-.15),y-.012,z]};
            };
            const a=edge(f0,cuts[part-1]),b=edge(f1,cuts[part]);
            const skin=(p,q,r,t,col)=>{if(side>0)body.face(t,r,q,p,col);else body.face(p,q,r,t,col);};
            skin(a.edge,b.edge,b.lip,a.lip,paint);
            skin(a.lip,b.lip,b.shoulder,a.shoulder,paint);
            skin(a.shoulder,b.shoulder,b.hood,a.hood,paint);
            skin(a.liner,b.liner,b.edge,a.edge,'#24282a');
          }
        }
        for(let j=0;j<profiles[i].length;j++){
          if(inArch&&(j>=1&&j<=3||j>=6&&j<=8))continue;
          if(i===4&&((j>=1&&j<=3)||(j>=6&&j<=8)))continue;
          const k=(j+1)%profiles[i].length;
          let a=lerp(profiles[i-1][j],profiles[i][j],f0),b=lerp(profiles[i-1][k],profiles[i][k],f0);
          let c=lerp(profiles[i-1][k],profiles[i][k],f1),d=lerp(profiles[i-1][j],profiles[i][j],f1);
          if(mid>windowFront&&mid<windowRear&&(j===4||j===5)){
            if(j===4){b=lerp(a,b,.064);c=lerp(d,c,.064);}else{a=lerp(b,a,.064);d=lerp(c,d,.064);}
          }
          if(duty&&mid>windowRear&&(j===4||j===5)){
            // Leave the outer lip on the shell and hinge the original painted deck.
            const left=j===4?lerp(a,b,.16):lerp(b,a,.16);
            const right=j===4?lerp(d,c,.16):lerp(c,d,.16);
            const rel=p=>[p[0],p[1]-hingeY,p[2]-windowRear];
            const corners=j===4?[left,b,c,right]:[a,left,right,d];
            lidSkin.face(...corners.map(rel),paint);
            if(j===4){b=left;c=right;}else{a=left;d=right;}
          }
          body.face(a,b,c,d,j===0?'#282c2e':paint);
        }
      }
    }
    for(let j=1;j<profiles[0].length-1;j++){
      const end=profiles.length-1;body.tri(profiles[0][0],profiles[0][j+1],profiles[0][j],paint);
      body.tri(profiles[end][0],profiles[end][j],profiles[end][j+1],paint);
    }
    const sillWidth=halfW*.905,roofW=halfW*(suv?.83:sport?.74:.77);
    const bottomY=belt+.018,topY=roof-.039;
    const lb=[-sillWidth,bottomY,windowFront],rb=[sillWidth,bottomY,windowFront],lt=[-roofW,topY,roofFront],rt=[roofW,topY,roofFront];
    const rearBL=[-sillWidth,bottomY+.018,windowRear],rearBR=[sillWidth,bottomY+.018,windowRear],rearTL=[-roofW,topY,roofRear],rearTR=[roofW,topY,roofRear];
    // Bow the windscreen across its width. The dark edge is solid ceramic
    // frit, with a narrow blue upper sun band and clear centre glass.
    function windscreen(bl,br,tl,tr,side){
      function point(u,v,lift=0){
        const low=lerp(bl,br,u),high=lerp(tl,tr,u),q=lerp(low,high,v);
        const curve=4*u*(1-u)*(.026+.025*Math.sin(Math.PI*v));
        q[2]+=side*(curve+lift);q[1]+=.017*4*u*(1-u)*v;return q;
      }
      const us=[0,.022,.25,.5,.75,.978,1],vs=[0,.043,.84,.966,1];
      for(let row=0;row<vs.length-1;row++)for(let col=0;col<us.length-1;col++){
        const a=point(us[col],vs[row]),b=point(us[col],vs[row+1]),c=point(us[col+1],vs[row+1]),d=point(us[col+1],vs[row]);
        const border=col===0||col===us.length-2||row===0||row===vs.length-2;
        const target=border?body:windows,tint=border?'#252e31':row===2?'#768a87':'#c5cfd1';
        if(side<0)target.face(a,b,c,d,tint);else target.face(d,c,b,a,tint);
      }
    }
    windscreen(lb,rb,lt,rt,-1);windscreen(rearBL,rearBR,rearTL,rearTR,1);
    const roofColor=police?white:paint;
    const roofRows=[roofFront-.018,roofFront+.075,(roofFront+roofRear)*.5,roofRear-.095,roofRear+.012];
    const roofCols=[-1,-.88,0,.88,1];
    function crown(i,j){
      const x=roofCols[j],end=i===0||i===4,shoulder=Math.abs(x);
      return [x*roofW*(end?.985:1.019),roof+.007+(end?-.021:.011)-.029*shoulder**4,roofRows[i]];
    }
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)body.face(crown(i,j),crown(i+1,j),crown(i+1,j+1),crown(i,j+1),roofColor);
    for(let j=0;j<4;j++){
      const a=crown(0,j),b=crown(0,j+1),c=crown(4,j),d=crown(4,j+1);
      body.face(a,b,[b[0],topY-.006,b[2]],[a[0],topY-.006,a[2]],roofColor);
      body.face(d,c,[c[0],topY-.006,c[2]],[d[0],topY-.006,d[2]],roofColor);
    }
    for(const [a,b,edge] of [[lb,lt,-1],[rb,rt,1],[rearBL,rearTL,-1],[rearBR,rearTR,1]]){
      const lip=-edge*.023;
      const v=[a,b,[b[0]+lip,b[1],b[2]],[a[0]+lip,a[1],a[2]]];
      body.face(...v,'#333d3e');body.face(...v.reverse(),'#333d3e');
    }
    for(const s of [-1,1]){
      body.box(s*.36,bottomY+.033,windowFront+.026,.43,.014,.013,'#353c3c',0,s*.12,0);
      body.box(s*.35,roof-.076,roofFront+.08,.33,.027,.14,'#777166');
    }
    body.box(0,roof-.117,roofFront+.053,.144,.055,.048,'#323b3e');
    const hipY=sport?.36:belt-.45,hipZ=sport?.26:.16;
    body.box(0,.249,.17,sillWidth*1.96,.058,2.28,'#292e30');
    // A dashboard, two sculpted seats, centre tunnel and steering wheel are visible through the glazing.
    body.box(0,belt-.055,windowFront+.117,sillWidth*1.91,.148,.36,'#323b3c',-.065);
    body.box(0,belt-.191,windowFront+.25,sillWidth*1.84,.19,.18,'#454743');
    body.box(-halfW*.41,belt+.015,windowFront+.204,.42,.088,.21,'#222a2b',-.13);
    body.box(-halfW*.41,belt+.016,windowFront+.315,.29,.046,.014,'#858879',-.13);
    body.box(0,belt-.24,-.21,.21,.12,.84,'#3c4141',-.03);
    body.box(0,belt-.154,-.24,.045,.105,.040,'#767772',-.13);
    const seatOffset=halfW*.41;
    for(const s of [-1,1]){
      const sx=s*seatOffset,trim=sport?'#5c4940':suv?'#6b6250':'#545756';
      body.box(sx,hipY-.03,hipZ-.10,.60,.112,.64,trim,.065);
      body.box(sx,hipY+.222,hipZ+.21,.59,.54,.13,trim,.21);
      body.box(sx,hipY+.54,hipZ+.275,.283,.15,.13,trim,.13);
      for(const ss of [-1,1]){
        body.box(sx+ss*.241,hipY+.005,hipZ-.13,.077,.079,.49,'#373b38',.05);
        body.box(sx+ss*.241,hipY+.237,hipZ+.13,.067,.39,.078,'#383b39',.19);
      }
      for(let n=0;n<4;n++)body.box(sx,hipY+.074+n*.080,hipZ+.133+n*.017,.36,.009,.013,'#777469',.21);
    }
    if(!sport){body.box(0,hipY-.008,.93,sillWidth*1.74,.11,.48,'#454946');body.box(0,hipY+.20,1.14,sillWidth*1.71,.43,.13,'#515650',.20);}
    const wheelY=hipY+.455,wheelZ=hipZ-.31,wheelX=-seatOffset;
    body.box(wheelX,wheelY-.097,(wheelZ+windowFront+.26)*.5,.082,.108,wheelZ-windowFront-.24,'#353739',-.18);
    const column=group(shell,wheelX,wheelY,wheelZ);column.rotation.x=wheelTilt;
    const steering=group(column);steering.name='steeringWheel';
    const rimPart=new Batch(),sectionCount=32,sectionSides=8;
    function rimPoint(i,j){
      const a=i*2*Math.PI/sectionCount,b=j*2*Math.PI/sectionSides;
      const r=steeringRadius+.012*Math.cos(b);
      return [r*Math.cos(a),r*Math.sin(a),.012*Math.sin(b)];
    }
    for(let i=0;i<sectionCount;i++)for(let j=0;j<sectionSides;j++)
      rimPart.face(rimPoint(i,j),rimPoint(i+1,j),rimPoint(i+1,j+1),rimPoint(i,j+1),'#303335');
    for(const a of [0,Math.PI,Math.PI*1.5]){
      rimPart.box(.080*Math.cos(a),.080*Math.sin(a),-.006,.124,.021,.018,'#454a49',0,0,a);
    }
    rimPart.box(0,0,.001,.083,.072,.032,'#4e5453');rimPart.mesh(steering);
    const hingeZ=-.78,doors=[];
    for(const s of [-1,1]){
      const door=finishBatch(paint,police),doorGlass=new Batch(),par=group(shell,s*halfW,0,hingeZ);par.name=s<0?'door.L':'door.R';doors.push(par);
      const dx=s*halfW,dz=hingeZ;
      const x=s*halfW,xbase=s*sillWidth,xtop=s*roofW;
      const sidePanel=(bucket,points,shade,offsetX=0,offsetZ=0)=>{const p=points.map(v=>[v[0]-offsetX,v[1],v[2]-offsetZ]);if(s>0)p.reverse();bucket.face(...p,shade);};
      const window=(bucket,z0,z1,roof0,roof1,shade,offsetX=0,offsetZ=0)=>sidePanel(bucket,[[xbase,bottomY,z0],[xbase,bottomY,z1],[xtop,topY,roof1],[xtop,topY,roof0]],shade,offsetX,offsetZ);
      window(door,backDivision-.054,backDivision,backDivision-.043,backDivision,black,dx,dz);
      window(body,backDivision,backDivision+.050,backDivision,backDivision+.047,black);
      window(doorGlass,windowFront+.07,backDivision-.052,roofFront+.071,backDivision-.041,'#cfdbdc',dx,dz);
      window(windows,backDivision+.048,windowRear-.12,backDivision+.045,roofRear-.091,'#a0b5bf');
      // Distinct body-coloured A and C pillars, chrome sill and recessed handles.
      window(body,windowFront-.018,windowFront+.041,roofFront-.018,roofFront+.041,paint);
      window(door,windowFront+.042,windowFront+.070,roofFront+.042,roofFront+.073,'#393f41',dx,dz);
      window(body,windowRear-.12,windowRear,roofRear-.091,roofRear,paint);
      const rows=[[.247,.89],[.286,.96],[belt-.26,1.003],[belt-.14,1.010],[belt-.05,.988],[belt+.012,.925]];
      for(let k=0;k<rows.length-1;k++){
        const [ya,wa]=rows[k],[yb,wb]=rows[k+1],za=-.747,zb=backDivision-.006;
        sidePanel(door,[[s*halfW*wa,ya,za],[s*halfW*wa,ya,zb],[s*halfW*wb,yb,zb],[s*halfW*wb,yb,za]],police?white:paint,dx,dz);
      }
      body.box(x,belt-.248,(backDivision+1.14)*.5,.041,.38,1.14-backDivision,police?white:paint);
      door.box(s*(halfW+.021)-dx,belt-.106,backDivision-.137-dz,.034,.033,.141,chrome);
      if(!sport)body.box(s*(halfW+.024),belt-.106,.984,.039,.033,.139,chrome);
      door.box(s*(sillWidth+.018)-dx,belt+.03,(windowFront+backDivision)*.5-dz,.047,.025,backDivision-windowFront,chrome);
      body.box(s*(sillWidth+.018),belt+.041,(backDivision+windowRear)*.5,.041,.025,windowRear-backDivision,chrome);
      door.box(s*(halfW+.056)-dx,belt+.104,-.70-dz,.19,.078,.127,black);
      door.box(s*(halfW+.14)-dx,belt+.119,-.69-dz,.144,.09,.176,paint);
      door.box(s*(halfW-.035)-dx,belt-.224,(backDivision-.75)*.5-dz,.041,.28,backDivision+.71,'#40423e');
      door.box(s*(halfW-.065)-dx,belt-.183,(backDivision-.65)*.5-dz,.075,.052,.38,'#69645a');
      if(collector)decal(par,coastRallyNumber(),s*.018,belt-.224,-.18-dz,.33,.33,s*Math.PI/2);
      door.mesh(par);
      const pane=doorGlass.mesh(par,0,0,0,finish.glass);pane.castShadow=false;pane.renderOrder=2;
      body.box(s*(halfW-.006),.286,.04,.048,.071,2.46,sport?paint:'#343c40');
      if(police&&!tactical)decal(par,patrolDoor(),s*(halfW+.028)-dx,belt-.25,-.29-dz,.89,.315,s*Math.PI*.5);
    }
    // Recessed intake, pressed hood channels and bright shoulders follow the taper of each nose.
    for(const s of [-1,1]){
      const ridge=[
        [s*halfW*.68,belt-.147,-halfL+.07],[s*halfW*.62,belt+.009,-1.24],
        [s*halfW*.37,belt+.014,-1.25],[s*halfW*.38,belt-.125,-halfL+.09]
      ];
      if(s>0)ridge.reverse();body.face(...ridge,paint);
      body.box(s*halfW*.77,belt-.284,-halfL-.030,.226,.063,.043,'#262b2d');
      for(let i=0;i<3;i++)body.box(s*halfW*.77,belt-.307+i*.020,-halfL-.055,.195,.007,.007,'#6c7170');
      body.box(s*halfW*.83,belt-.232,-halfL+.070,.12,.036,.13,'#c87d38');
    }
    body.box(0,.326,-halfL+.008,halfW*1.68,.046,.103,sport?'#2b3031':police?'#25292c':chrome);
    body.box(0,.378,halfL+.006,halfW*1.63,.085,.078,chrome);
    body.box(0,belt-.253,-halfL-.023,.83,.137,.056,'#1c2226');
    for(let i=-2;i<=2;i++)body.box(i*.148,belt-.244,-halfL-.055,.020,.085,.014,'#78888e');
    body.box(0,belt-.184,halfL+.020,.53,.169,.018,'#252b2d');
    const nightBatch=new Batch();
    for(const s of [-1,1]){
      if(sport){
        body.box(s*.674,belt-.208,-halfL-.027,.342,.068,.036,'#454943');
        body.box(s*.674,belt-.208,-halfL-.047,.288,.042,.016,'#c88549');
        nightBatch.box(s*.625,.656,-halfL+.161,.324,.070,.018,'#ffecbe');
      }else{
        body.box(s*(halfW*.666),belt-.184,-halfL-.023,.40,.117,.072,black);
        body.box(s*(halfW*.666),belt-.178,-halfL-.062,.333,.078,.021,'#849799');
        for(const dx of [-.078,.078]){
          body.box(s*(halfW*.666)+dx,belt-.178,-halfL-.078,.107,.054,.017,'#cbd6cd');
          body.box(s*(halfW*.666)+dx,belt-.180,-halfL-.088,.063,.037,.006,'#91a4a5');
        }
        body.box(s*(halfW*.666),belt-.142,-halfL-.074,.334,.012,.011,'#e2e7d7');
        nightBatch.box(s*(halfW*.666),belt-.178,-halfL-.075,.30,.069,.012,'#ffe2a9');
      }
      body.box(s*(halfW*.844),belt-.181,-halfL-.054,.057,.089,.028,'#e5a441');
      body.box(s*(halfW*.653),belt-.156,halfL+.024,.411,.104,.048,'#9e2e29');
      body.box(s*(halfW*.505),belt-.158,halfL+.051,.076,.059,.016,'#d7ba9b');
      body.box(s*.62,.282,halfL-.015,.122,.091,.211,'#404548');
    }
    if(sport){
      // A low wraparound chin, pop-up headlamp pods and a ribbed hatch
      // give the coupe a distinct 1980s silhouette in the chase camera.
      const nose=-halfL;
      const noseRing=(y,z,w)=>[[-w*.89,y,z-.045],[-w,y,z+.105],[w,y,z+.105],[w*.89,y,z-.045]];
      const bottom=noseRing(.225,nose-.10,.96),top=noseRing(.33,nose-.073,.945);
      body.face(bottom[3],bottom[0],top[0],top[3],paint);
      body.face(top[1],top[2],top[3],top[0],paint);
      body.face(bottom[0],bottom[1],top[1],top[0],paint);
      body.face(bottom[2],bottom[3],top[3],top[2],paint);
      body.box(0,.271,nose-.135,.93,.071,.031,black);
      for(const side of [-1,1]){
        const x=side*.625,front=nose+.20,back=front+.39;
        body.face([x-.195,.704,front],[x-.177,.659,back],[x+.177,.659,back],[x+.195,.704,front],paint);
        body.face([x-.195,.611,front],[x-.177,.637,back],[x-.177,.659,back],[x-.195,.704,front],paint);
        body.face([x+.195,.704,front],[x+.177,.659,back],[x+.177,.637,back],[x+.195,.611,front],paint);
        body.box(x,.655,front,.399,.109,.046,black);
        body.box(x,.656,front-.026,.333,.078,.014,'#ccd2bf');
        for(let j=-2;j<=2;j++)body.box(x+j*.047,.655,front-.035,.006,.067,.008,'#849ba0');
        body.box(side*.697,.267,nose-.132,.216,.054,.026,'#cbb67e');
        body.box(side*.983,.248,.02,.099,.092,1.78,paint);
        body.box(side*1.016,.259,-.01,.040,.026,1.64,'#353a3a');
        // Form a rear-quarter side intake behind the working door.
        const intakeX=side*(halfW+.031);
        body.box(intakeX,.533,.745,.042,.177,.402,black,-.06);
        for(let j=0;j<3;j++)body.box(intakeX+side*.027,.479+j*.052,.744,.017,.014,.364,'#626865',-.06);
        body.box(side*.67,.29,halfL+.064,.165,.079,.161,'#555a57');
        body.box(side*.67,.29,halfL+.149,.122,.049,.013,black);
      }
      for(let i=0;i<6;i++){
        const t=(i+.24)/6,z=roofRear+(windowRear-roofRear)*t;
        const y=topY+(bottomY+.018-topY)*t+.024;
        body.box(0,y,z,(roofW+(sillWidth-roofW)*t)*1.92,.031,.093,'#313b3c',.11);
      }
      for(const s of [-1,1])body.box(s*.62,belt+.095,1.84,.055,.16,.086,black);
      body.box(0,belt+.194,1.84,halfW*1.74,.054,.246,paint,-.067);
      for(let i=0;i<5;i++)body.box(0,belt+.03,1.47+i*.057,.69,.018,.028,'#394349');
    }
    if(suv){for(const s of [-1,1])body.box(s*.66,roof+.045,.53,.052,.072,1.85,'#373e40');for(const z of [-.21,1.22]) body.box(0,roof+.068,z,1.42,.044,.068,black);}
    if(police){body.box(0,roof+.071,.10,.96,.073,.174,black);body.box(0,roof+.122,.10,.86,.063,.148,'#c2bdb0');body.box(-.54,belt+.118,1.68,.015,.466,.015,black,0,0,-.06);}
    if(tactical){
      const mark=graphic('swat-response',320,96,ctx=>{
        ctx.fillStyle='#23333a';ctx.fillRect(0,0,320,96);ctx.fillStyle='#ebecde';ctx.textAlign='center';
        ctx.font='bold 61px sans-serif';ctx.fillText('SWAT',160,62);
        ctx.fillStyle='#e8bd74';ctx.font='bold 17px sans-serif';ctx.fillText('PALM VISTA   /   R-05',160,86);
      });
      for(const side of [-1,1]){
        body.box(side*.964,1.33,.94,.11,.69,1.47,'#354449');
        body.box(side*1.018,1.55,.94,.014,.14,1.04,'#172a32');
        for(const z of [.53,.78,1.04,1.30])body.box(side*1.03,1.55,z,.02,.17,.035,'#607079');
        body.box(side*1.01,.36,.08,.19,.10,2.88,'#39474a');
        decal(shell,mark,side*1.028,1.17,.92,1.34,.41,side*Math.PI/2);
        body.box(side*.61,.68,-2.32,.10,.74,.15,'#46585b');
      }
      body.box(0,.76,-2.36,1.62,.09,.10,'#425055');
      body.box(0,1.87,.91,1.56,.11,1.16,'#495858');
      body.box(-.47,2.10,1.36,.02,.47,.02,'#1d2525');
    }
    // Inlaid cream racing stripes follow the hood's crown instead of slicing
    // through the windscreen. Reuse the same geometry on the one-draw far LOD.
    function collectorStripes(batch){
      if(!collector)return;
      for(const [left,right,tint] of [[-.31,-.15,'#f4e7c5'],[-.118,-.078,'#dbb776']]){
        const stations=[[-2.17,.574],[-2.01,.642],[-1.30,.709],[-1.13,.721]];
        const paintStrip=rows=>{
          for(let i=1;i<rows.length;i++){
            const [z0,y0]=rows[i-1],[z1,y1]=rows[i];
            batch.face([left,y0,z0],[left,y1,z1],[right,y1,z1],[right,y0,z0],tint);
          }
        };
        paintStrip(stations);
        paintStrip(roofRows.map((z,i)=>[z,crown(i,2)[1]+.004]));
        paintStrip([[1.53,.776],[1.94,.765],[2.16,.705]]);
        batch.box((left+right)/2,belt+.225,1.84,right-left,.007,.244,tint,-.067);
      }
    }
    collectorStripes(body);
    let supplyLocker=null;
    if(duty){
      const hinge=group(shell,0,hingeY,windowRear);
      lidSkin.box(0,-.025,.34,1.37,.035,.62,'#353b3c');
      lidSkin.mesh(hinge);
      const liner=new Batch(),z=(windowRear+halfL)*.5;
      liner.box(0,.58,z,1.55,.08,.76,'#242b2c');
      for(const x of [-.76,.76])liner.box(x,.72,z,.04,.27,.74,'#313738');
      liner.box(0,.71,windowRear+.02,1.54,.26,.04,'#303837');liner.mesh(shell);
      const packs=[];
      for(let i=0;i<4;i++){
        const pack=new Batch();
        pack.box(0,0,0,.30,.16,.42,'#556247');
        pack.box(0,.08,0,.28,.012,.14,'#d6caa0');
        pack.box(.072,.089,0,.055,.008,.115,'#46504d');
        packs.push(pack.mesh(shell,-.53+i*.35,.71,z));
      }
      let opening=0;
      supplyLocker=(near,count,dt)=>{
        opening=THREE.MathUtils.clamp(opening+(near?1:-1)*dt*3,0,1);
        hinge.rotation.x=-1.32*opening*(2-opening);
        packs.forEach((pack,i)=>{pack.visible=opening>.015&&count>i*12;});
      };
    }
    const details=collector?collectorDetails(shell):null;
    body.mesh(shell);
    const fixedGlass=windows.mesh(shell,0,0,0,finish.glass);fixedGlass.castShadow=false;fixedGlass.renderOrder=2;
    const litLamps=nightBatch.mesh(shell,0,0,0,new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false}));litLamps.visible=false;litLamps.castShadow=false;
    decal(shell,plateGraphic(collector?4:plateCounter++%4),0,belt-.18,halfL+.033,.427,.151);
    const wheels=[];
    for(const s of [-1,1])for(const axle of [-1,1]){
      const z=axle*axleSpacing,mount=group(shell,s*(halfW-.088),rimR+.005,z),key=rimR+'/'+s;
      if(!tireCache.has(key)){
        const tire=new Batch();rim(tire,s,rimR,.128);
        tireCache.set(key,tire.mesh(null,0,0,0,finish.trim).geometry);
      }
      const wheel=new THREE.Mesh(tireCache.get(key),finish.trim);wheel.castShadow=true;mount.add(wheel);
      wheels.push({mount,wheel,front:axle<0});
    }
    const lights=[];
    if(police){for(const s of [-1,1]){
      const mat=new THREE.MeshBasicMaterial({color:s<0?0xdd302f:0x235ddb,toneMapped:false});
      const lens=new THREE.Mesh(new THREE.BoxGeometry(.33,.085,.163),mat);lens.position.set(s*.258,roof+.133,.10);shell.add(lens);
      let light;
      if(lampCount<2){light=new THREE.PointLight(s<0?0xff2621:0x2766ff,0,10,2);shell.add(light);lampCount++;}
      lights.push({s,mat,light,lens});
    }}
    let wheelAngle=0,priorT=null;
    const anchors=(side=-1,doorAmount=0)=>{
      const s=side>0?1:-1,yaw=s*Math.max(0,Math.min(1,doorAmount))*1.13;
      const arm=backDivision-.137-hingeZ,dx=s*.021;
      return {handle:{x:s*halfW+dx*Math.cos(yaw)+arm*Math.sin(yaw),y:belt-.106,z:hingeZ-dx*Math.sin(yaw)+arm*Math.cos(yaw)},
        stand:{x:s*(halfW+.42),y:0,z:backDivision+.04},sill:{x:s*(halfW-.12),y:.08,z:hipZ+.035},
        seat:{x:-seatOffset,y:hipY-.883,z:hipZ}};
    };
    function animate(t,speed=0,steer=0,siren=false,night=false,door=0,side=-1,motion=null){
      const dt=priorT===null?0:Math.max(0,Math.min(.15,t-priorT));priorT=t;
      steering.rotation.z=steer*.84;
      wheelAngle=(wheelAngle-speed*dt/rimR)%(2*Math.PI);
      for(const wheel of wheels){wheel.wheel.rotation.x=wheelAngle;if(wheel.front)wheel.mount.rotation.y=steer*.43;}
      shell.rotation.z=motion?.roll??Math.max(-.045,Math.min(.045,steer*speed*.002));
      shell.rotation.x=motion?.pitch??0;
      const open=Math.max(0,Math.min(1,door))*1.13;
      doors[0].rotation.y=side<=0?-open:0;doors[1].rotation.y=side>=0?open:0;
      setCarNight(!!night);
      litLamps.visible=!!night||!!motion?.alarmFlash;
      for(const lamp of lights){const active=siren&&Math.sin(t*13)*lamp.s>.05;
        lamp.mat.color.setHex(lamp.s<0?(active?0xff6658:0x882f32):(active?0x739dff:0x284c81));
        if(lamp.light){lamp.light.visible=!!siren;lamp.light.intensity=active?1.7:0;lamp.light.position.set(lamp.s*.3+Math.sin(t*8)*.38,roof+.16,.1+Math.cos(t*8)*.38);}
      }
    }
    // The distant shell uses the same transverse sections, roof line, axles
    // and paint as the live car. Cab fittings and wheel spokes are subpixel here.
    const proxy=new Batch();
    for(let i=1;i<profiles.length;i++){
      for(let j=0;j<profiles[i].length;j++){
        const k=(j+1)%profiles[i].length;
        const color=police&&i===4&&j!==0?white:j===0?rubber:paint;
        proxy.face(profiles[i-1][j],profiles[i-1][k],profiles[i][k],profiles[i][j],color);
      }
    }
    for(const [i,reverse] of [[0,true],[profiles.length-1,false]]){
      const ring=profiles[i];
      for(let j=1;j<ring.length-1;j++){
        if(reverse)proxy.tri(ring[0],ring[j+1],ring[j],paint);
        else proxy.tri(ring[0],ring[j],ring[j+1],paint);
      }
    }
    const windowTint='#536e79';
    proxy.face(lb,lt,rt,rb,windowTint);proxy.face(rearBL,rearBR,rearTR,rearTL,windowTint);
    proxy.face(lt,rearTL,rearTR,rt,roofColor);
    proxy.face(lb,rearBL,rearTL,lt,windowTint);proxy.face(rb,rt,rearTR,rearBR,windowTint);
    for(const side of [-1,1]){
      proxy.box(side*(roofW+sillWidth)*.50,(topY+bottomY)*.50,.15,.04,topY-bottomY,.095,black,0,0,side*.20);
      proxy.box(side*halfW*.68,belt-.18,-halfL-.012,.33,.095,.038,'#c5c9bd');
      proxy.box(side*halfW*.66,belt-.16,halfL+.012,.40,.10,.038,'#9e2e29');
      for(const axle of [-1,1]){
        const z=axle*(suv?1.42:sport?1.32:1.37);
        const outer=side*(halfW+.04),inner=side*(halfW-.17);
        const point=(x,i,r)=>[x,rimR+.005+r*Math.cos(i*Math.PI/6),z+r*Math.sin(i*Math.PI/6)];
        for(let k=0;k<12;k++){
          const a=side>0?k:k+1,b=side>0?k+1:k;
          proxy.face(point(inner,a,rimR),point(inner,b,rimR),point(outer,b,rimR),point(outer,a,rimR),rubber);
          proxy.face(point(outer,a,rimR),point(outer,b,rimR),point(outer,b,rimR*.59),point(outer,a,rimR*.59),rubber);
          proxy.tri([outer,rimR+.005,z],point(outer,a,rimR*.59),point(outer,b,rimR*.59),'#a3aaab');
        }
      }
    }
    collectorStripes(proxy);
    if(sport)proxy.box(0,belt+.19,1.84,halfW*1.74,.054,.246,paint,-.067);
    if(police)proxy.box(0,roof+.079,.10,.96,.095,.174,black);
    const lod=twoLevels(mesh,proxy.mesh(null,0,0,0,carMaterial),40);
    // Flashing light bars, night lamps and their lights are visible at either distance.
    lod.add(litLamps); for(const lamp of lights){lod.add(lamp.lens);if(lamp.light)lod.add(lamp.light);}
    return {mesh:lod,animate,anchors,supplyLocker,...details};
  }
  // Barricades share their geometry across carried, standing and knocked-down instances.
  const gateModels=new Map();
  function makeGate(unit,width){
    if(!gateModels.has(unit)){
      const b=new Batch(),stripe=unit==='swat'?'#334857':'#e87743';
      b.box(0,.73,0,width,.49,.13,'#e7e7da');
      b.box(0,.975,0,width,.045,.17,'#a6abad');
      b.box(0,.48,0,width,.043,.155,'#465963');
      for(let k=-2;k<=2;k++)b.box(k*.74,.73,0,.29,.49,.137,stripe,0,0,-.36);
      for(const s of [-1,1]){
        const x=s*(width/2-.25);
        b.box(x,.36,0,.073,.69,.12,'#535d5e');
        b.box(x,.086,0,.25,.10,.59,'#364143');
        b.box(x,1,0,.15,.07,.15,'#353f43');
        b.loft([[1.026,.075,.075,x],[1.12,.065,.065,x],[1.145,.042,.042,x]],'#ffc472',8);
        for(const face of [-1,1])b.box(x,.775,face*.077,.13,.078,.012,'#ecae62');
      }
      gateModels.set(unit,b.mesh(null));
    }
    return gateModels.get(unit).clone();
  }
  return {makePerson,makeCar,makeGate,setStreetReflection};
})();
function createPerson(kind,color){return StreetModels.makePerson(kind,color);}
function createCar(kind,color){return StreetModels.makeCar(kind,color);}
