(async function(){
  try{
    await Promise.all(['sandstone-sheet','paving-scan','coastal-sky','asphalt-detail','cast-faces','district-prints','storefront-finishes'].map(id=>document.getElementById(id).decode()));
    launchLooty();
    document.getElementById('startup').hidden=true;
  }catch(error){
    console.error(error);
    document.querySelector('#startup span').textContent='启动失败，请确认 assets 目录完整，浏览器已启用 WebGL。 '+error.message;
  }
})();