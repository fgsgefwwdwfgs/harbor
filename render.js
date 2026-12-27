// Harbor 4.1.2 · Port preview. Empirical response from the six 8873943
// probes. Color is decoded to linear light. Masks and normals stay linear.
const harborFragment=`
varying vec3 P,N;
varying vec2 tc;
uniform sampler2D a,n,ao,mg,animMap;
uniform vec3 key,tint,ambient;
uniform float strength,fill,normalPower,glow,power,alphaCut,flip,mode,glass;
uniform float exposure,reflection,legacy,emitEnabled,emitPass,maskTime,hasMask;
uniform float maskPower,useMaskColor;
uniform vec4 maskSpeed,animScale,maskColor1,maskColor2;

vec3 emission(vec2 uv,vec3 albedo,float blue){
 if(emitEnabled<.5||blue<=0.)return vec3(0.);
 vec3 radiance=albedo*power;
 if(hasMask>.5){
  // Mode 3 approximation: scroll two layers of the supplied RG mask.
  float r=texture2D(animMap,uv*animScale.xy+maskTime*maskSpeed.xy).r;
  float g=texture2D(animMap,uv*animScale.zw+maskTime*maskSpeed.zw).g;
  vec3 color=mix(albedo*(r+g),maskColor1.rgb*r+maskColor2.rgb*g,useMaskColor);
  radiance+=maskPower*max(color,vec3(0.));
 }
 return radiance*blue*2.35;
}
vec3 skyLight(vec3 ray,float smoothness){
 // A broad horizon and the sun's reflection in darker water. Soften the
 // horizon as the surface becomes rougher; no texture fetches or cubemaps.
 float width=mix(.65,.035,smoothness);
 float sky=smoothstep(-width,width,ray.y);
 float horizon=1.-smoothstep(0.,width+.12,abs(ray.y));
 vec3 skyColor=mix(vec3(.09,.19,.28),vec3(.76,.9,1.),sky);
 skyColor+=vec3(.46,.47,.49)*horizon*smoothness;
 return skyColor*ambient*fill;
}
vec3 displayColor(vec3 c){
 c=max(c*exposure,vec3(0.));
 // Soft shoulder per channel so saturated speculars can approach white.
 c=max(c-vec3(.006,.002,.0),vec3(0.));
 vec3 excess=max(c-.45,vec3(0.));
 return pow(min(c,vec3(.45))+.55*excess/(.55+excess),vec3(1./2.2));
}
void main(){
 vec2 uv0=vec2(tc.x,mix(tc.y,1.-tc.y,flip));
 vec4 d=texture2D(a,uv0);
 if(d.a<alphaCut)discard;
 if(mode==1.){gl_FragColor=vec4(d.rgb,1.);return;}
 if(mode==3.){gl_FragColor=vec4(.33,.83,.78,1.);return;}
 if(emitPass>.5&&power==0.&&hasMask<.5){gl_FragColor=vec4(0.,0.,0.,1.);return;}
 vec3 mat=texture2D(mg,uv0).rgb;
 vec3 base=pow(d.rgb,vec3(2.2));
 vec3 light=emission(uv0,base,mat.b);
 if(emitPass>.5){gl_FragColor=vec4(light*exposure,1.);return;}
 vec3 v=normalize(cameraPosition-P),z=normalize(N),nm=texture2D(n,uv0).xyz*2.-1.;
 // Orient the unperturbed surface first. Flipping after the normal map
 // creates a bright seam when a tilted normal points away from the eye.
 if(dot(z,v)<-.12)z=-z;
 vec3 e1=dFdx(P),e2=dFdy(P);
 vec2 s1=dFdx(uv0),s2=dFdy(uv0);
 vec3 l=cross(e2,z),r=cross(z,e1);
 vec3 t=l*s1.x+r*s2.x,b=l*s1.y+r*s2.y;
 float f=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-16));
 z=normalize(z*max(.15,nm.z)+normalPower*(t*nm.x-b*nm.y)*f);
 if(mode==2.){gl_FragColor=vec4(z*.5+.5,1.);return;}
 float cavity=texture2D(ao,uv0).r;
 float nl=max(dot(z,key),0.);
 float nv=clamp(abs(dot(v,z)),0.,1.);
 float gloss=mat.r;
 float green=mat.g;
 float rim=pow(1.-nv,5.);
 // Old PBS and newer ship materials do not have the same G response.
 float absorption=mix(.94*green*green,0.,legacy);
 float reflectance=mix(.02+.19*gloss*gloss,.015+.31*green*green,legacy);
 vec3 sun=tint*strength;
 vec3 shade=ambient*fill*(vec3(.061,.109,.169)+.19*max(0.,z.y));
 vec3 diffuse=base*(1.-absorption)*(shade+sun*nl*mix(3.65,5.4,legacy));
 float exponent=exp2(3.+7.5*gloss);
 float highlight=pow(clamp(dot(z,normalize(v+key)),0.,1.),exponent);
 vec3 specular=sun*highlight*(exponent+2.)*.11*nl;
 vec3 reflected=skyLight(reflect(-v,z),gloss);
 vec3 specColor=mix(vec3(1.),base,(1.-legacy)*green);
 vec3 fresnel=mix(reflectance*specColor,vec3(.7),rim);
 vec3 c=(diffuse+reflection*fresnel*(specular+reflected*(.08+.92*gloss)))*cavity;
 c+=light+base*glow*smoothstep(.38,.96,max(max(d.r,d.g),d.b));
 if(glass>.5)c=mix(vec3(.04,.1,.17),reflected,.25+.75*rim);
 gl_FragColor=vec4(displayColor(c),1.);
}`;

// MFM properties use the same names as native MaterialPrototype fields.
function readMaterialXML(x){
 const textures={},values={};
 for(const prop of x.querySelectorAll('property')){
  const name=prop.firstChild?.textContent.trim(),node=prop.firstElementChild;
  if(!node||!name)continue;
  const raw=node.textContent.trim();
  if(!raw)continue;
  switch(node.tagName){
   case 'Texture':textures[name]=raw;break;
   case 'Bool':values[name]=/^(true|1)$/i.test(raw);break;
   case 'Int':case 'Float':if(Number.isFinite(+raw))values[name]=+raw;break;
   case 'Vector4':values[name]=raw.split(/\s+/).map(Number);break;
  }
 }
 return {textures,values,shaderPath:tag(x,'fx')}
}
function portProperties(m){
 const fx=m?.shaderPath||m?.shaderName||'',v=m?.values||{};
 const legacy=/^pbs(?:_|\.)/i.test(base(fx));
 const emissive=/[_/]emissive(?:_|\.)/i.test(fx);
 const clamp=(x,max)=>Number.isFinite(x)?Math.min(max,Math.max(0,x)):0;
 const power=emissive?clamp(v.emissivePower??v.emissiveIntensity??v.g_emissivePower??1,64):0;
 const animated=emissive&&v.emissionAnimationMode===3;
 const vector=(key,defaults)=>{
  const a=v[key];
  return {value:new T.Vector4(...(Array.isArray(a)&&a.length===4&&a.every(Number.isFinite)?a:defaults))}
 };
 const uniforms={
  legacy:{value:+legacy},power:{value:power},hasMask:{value:0},animMap:{value:neutral.anim},
  maskPower:{value:clamp(v.animEmissionPower??1,64)},useMaskColor:{value:+(v.emissionColorMode===1)},
  maskSpeed:vector('maskSpeed',[0,0,0,0]),animScale:vector('animScale',[1,1,1,1]),
  maskColor1:vector('maskColor1',[1,1,1,1]),maskColor2:vector('maskColor2',[1,1,1,1])
 };
 return {fx,legacy,emissive,animated,uniforms,values:v}
}

// Blur only visible emissive pixels, using all other surfaces as depth
// occluders. The main render and PNG export keep their original resolution.
function createHalo(){
 const source=new T.WebGLRenderTarget(1,1),blur=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
 const screen=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
 const material=new T.ShaderMaterial({
  uniforms:{image:{value:null},stepUV:{value:new T.Vector2()},finalPass:{value:0}},
  vertexShader:`varying vec2 pos;void main(){pos=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`
   varying vec2 pos;uniform sampler2D image;uniform vec2 stepUV;uniform float finalPass;
   vec3 pairAt(float d){return texture2D(image,pos+d*stepUV).rgb+texture2D(image,pos-d*stepUV).rgb;}
   void main(){
    vec3 c=.227027*texture2D(image,pos).rgb+.316216*pairAt(1.384615)+.070270*pairAt(3.230769);
    if(finalPass>.5)c*=.9;
    gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));
   }`,
  depthTest:false,depthWrite:false,transparent:true,blending:T.CustomBlending,
  blendSrc:T.OneFactor,blendDst:T.OneMinusSrcColorFactor,
  blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor
 });
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),material);quad.frustumCulled=false;screen.add(quad);
 return {
  render(){
   const canvas=renderer.domElement,u=material.uniforms;
   const w=Math.max(1,Math.ceil(canvas.width/3)),h=Math.max(1,Math.ceil(canvas.height/3));
   source.setSize(w,h);blur.setSize(w,h);
   const wasVisible=ground.visible,auto=renderer.autoClear;
   try{
    ground.visible=false;shared.emitPass.value=1;
    renderer.setRenderTarget(source);renderer.render(scene,camera);
    ground.visible=wasVisible;shared.emitPass.value=0;
    u.image.value=source.texture;u.stepUV.value.set(1/w,0);u.finalPass.value=0;
    renderer.setRenderTarget(blur);renderer.render(screen,ortho);
    renderer.setRenderTarget(null);renderer.render(scene,camera);
    u.image.value=blur.texture;u.stepUV.value.set(0,1/h);u.finalPass.value=1;
    renderer.autoClear=false;renderer.render(screen,ortho)
   }finally{
    shared.emitPass.value=0;ground.visible=wasVisible;renderer.autoClear=auto;renderer.setRenderTarget(null)
   }
  },
  dispose(){quad.geometry.dispose();material.dispose();source.dispose();blur.dispose()}
 }
}

let halo=null,maskTimer=0,maskStarted=0;
function releaseHalo(){halo?.dispose();halo=null}
function syncAnimation(){
 clearTimeout(maskTimer);maskTimer=0;
 const now=performance.now();
 if(maskStarted)shared.maskTime.value+=(now-maskStarted)*.001;
 maskStarted=0;
 if(!current?.animated||!$('playMask').checked||document.hidden||$('preview').hidden||
    busy||!portMode()||shared.mode.value!==0||!shared.emitEnabled.value)return;
 maskStarted=now;
 maskTimer=setTimeout(()=>{syncAnimation();draw()},50)
}
const portMode=()=>$('shading').selectedIndex===0;
function drawPort(){
 if(current?.litCount&&portMode()&&shared.emitEnabled.value&&$('bloom').checked&&
    !moving&&!interacting&&shared.mode.value===0){
  if(!halo)halo=createHalo();
  halo.render()
 }else renderer.render(scene,camera)
}
function syncPort(){
 const port=portMode(),enabled=port&&!!current?.litCount;
 $('emissionTools').hidden=!enabled;$('animRow').hidden=!current?.animated;
 $('bloom').disabled=$('playMask').disabled=!$('emission').checked;
 shared.emitEnabled.value=+$('emission').checked;
 if(!enabled||!shared.emitEnabled.value||!$('bloom').checked)releaseHalo();
 $('lightingInfo').textContent=port?'港口光照为近似模拟，调整仅影响预览。'+
  (current?.litCount?'已识别 '+current.litCount+' 个发光材质。':'')+
  (current?.maskNotes.length?'部分动态效果仅显示静态发光，见读取详情。':''):'经典预览使用 3.4 光照。';
 if(current)for(const m of current.materials.values()){
  const fragment=port?harborFragment:frag;
  if(m.fragmentShader!==fragment){m.fragmentShader=fragment;m.needsUpdate=true}
 }
 lighting();syncAnimation()
}
