// r128 uses a separable four-by-four PCF kernel. WebGL2 can evaluate the
// identical sixteen comparisons as four weighted, bilinear hardware lookups.
function installSunFilter(renderer,sun,scene){
  if(!renderer.capabilities.isWebGL2)return ()=>{};
  const gl=renderer.getContext(), depthUniform={value:null};
  const filters=new Map();
  const compareSource=`
    #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF_SOFT) && NUM_DIR_LIGHT_SHADOWS == 1
      uniform highp sampler2DShadow sunCompare;
      float sampleCitySun(sampler2D packedMap,vec2 size,float bias,float radius,vec4 coord){
        vec3 p=coord.xyz/coord.w;
        p.z+=bias;
        if(any(lessThan(p.xy,vec2(0.0)))||any(greaterThan(p.xy,vec2(1.0)))||p.z>1.0)return 1.0;
        vec2 f=fract(p.xy*size+0.5), base=p.xy-f/size;
        vec2 left=2.0-f, right=1.0+f;
        vec2 lo=base+(-1.0+1.0/left)/size, hi=base+(1.0+f/right)/size;
        return (left.x*left.y*texture(sunCompare,vec3(lo,p.z))
          +right.x*left.y*texture(sunCompare,vec3(hi.x,lo.y,p.z))
          +left.x*right.y*texture(sunCompare,vec3(lo.x,hi.y,p.z))
          +right.x*right.y*texture(sunCompare,vec3(hi,p.z)))/9.0;
      }
    #else
      #define sampleCitySun getShadow
    #endif
  `;
  function patch(mat){
    if(filters.has(mat))return;
    const prior=mat.onBeforeCompile;
    filters.set(mat,prior);
    mat.onBeforeCompile=function(shader,context){
      prior.call(this,shader,context);
      const token='#include <shadowmap_pars_fragment>';
      if(!shader.fragmentShader.includes(token))return;
      shader.uniforms.sunCompare=depthUniform;
      shader.fragmentShader=shader.fragmentShader.replace(token,token+'\n'+compareSource);
      for(const chunk of ['shadowmask_pars_fragment','lights_fragment_begin']){
        const directional=THREE.ShaderChunk[chunk].replace('getShadow( directionalShadowMap','sampleCitySun( directionalShadowMap');
        shader.fragmentShader=shader.fragmentShader.replace('#include <'+chunk+'>',directional);
      }
    };
    mat.needsUpdate=true;
  }
  let supported=true;
  function allocate(){
    if(!supported)return;
    const size=sun.shadow.mapSize.x,previous=renderer.getRenderTarget();
    const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
    const target=new THREE.WebGLRenderTarget(size,size,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
    const texture=new THREE.DepthTexture(size,size,THREE.UnsignedIntType);
    texture.minFilter=texture.magFilter=THREE.LinearFilter;
    target.depthTexture=texture;
    renderer.setRenderTarget(target);
    supported=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    if(supported){
      // THREE r128 exposes the texture handle but predates DepthTexture.compareFunction.
      const binding=gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D,renderer.properties.get(texture).__webglTexture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
      gl.bindTexture(gl.TEXTURE_2D,binding);
      sun.shadow.map=target;depthUniform.value=texture;
    }
    renderer.setRenderTarget(previous,face,mip);
    if(!supported){
      target.dispose();sun.shadow.map=null;depthUniform.value=null;
      for(const [mat,prior] of filters){mat.onBeforeCompile=prior;mat.needsUpdate=true;}
      filters.clear();
    }
    renderer.shadowMap.needsUpdate=true;
  }
  allocate();
  if(supported){
    scene.traverse(node=>{
      if(node.receiveShadow&&node.material){
        if(Array.isArray(node.material))node.material.forEach(patch);else patch(node.material);
      }
    });
    renderer.domElement.addEventListener('webglcontextrestored',()=>{
      // The lost context already freed its attachments. Its GL handles
      // cannot be deleted through the newly restored context.
      sun.shadow.map=null;allocate();
    });
  }
  return allocate;
}
