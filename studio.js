// Harbor | interactive ship viewer
for(let b of document.querySelectorAll('[data-i]'))b.insertAdjacentHTML('afterbegin','<svg class="icon"><use href="#i-'+b.dataset.i+'"/></svg>');
let timeout;
function toast(s){clearTimeout(timeout);$('toast').textContent=s;$('toast').hidden=false;timeout=setTimeout(()=>$('toast').hidden=true,5800)}
function download(blob,name){
 let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000)
}
let renderer,scene=new T.Scene(),camera=new T.PerspectiveCamera(33,1,.006,350),controls,ground,current,busy=false;
const vp=$('viewport'),V=T.Vector3;
// Fixed material response matches the four original sliders at reset.
const shared={exposure:{value:1},reflection:{value:1},normalPower:{value:1},glow:{value:0},emitEnabled:{value:1},emitPass:{value:0},maskTime:{value:0},key:{value:new V()},strength:{value:1},tint:{value:new V()},fill:{value:.44},ambient:{value:new V()},mode:{value:0},flip:{value:0}};
const vert=`
varying vec3 P,N;varying vec2 tc;
void main(){
 vec4 p=modelMatrix*vec4(position,1.0);P=p.xyz;tc=uv;N=normalize(mat3(modelMatrix)*normal);
 gl_Position=projectionMatrix*viewMatrix*p;
}`;
const frag=`
varying vec3 P,N;varying vec2 tc;
uniform sampler2D a,n,ao,mg;
uniform vec3 key,tint,ambient;
uniform float strength,fill,normalPower,glow,power,alphaCut,flip,mode,glass;
void main(){
 vec2 uv0=vec2(tc.x,mix(tc.y,1.-tc.y,flip));
 vec4 d=texture2D(a,uv0);
 if(d.a<alphaCut)discard;
 vec3 v=normalize(cameraPosition-P),z=normalize(N),nm=texture2D(n,uv0).xyz*2.-1.;
 vec3 e1=dFdx(P),e2=dFdy(P);
 vec2 s1=dFdx(uv0),s2=dFdy(uv0);
 vec3 l=cross(e2,z),r=cross(z,e1);
 vec3 t=l*s1.x+r*s2.x,b=l*s1.y+r*s2.y;
 float f=inversesqrt(max(max(dot(t,t),dot(b,b)),1e-16));
 z=normalize(z*max(0.22,nm.z)+normalPower*(t*nm.x-b*nm.y)*f);
 if(dot(z,v)<-0.12)z=-z;
 vec3 mat=texture2D(mg,uv0).rgb;
 float cavity=mix(1.,texture2D(ao,uv0).r,.85);
 float gloss=mat.g,metal=mat.r;
 vec3 base=pow(d.rgb,vec3(2.2));
 float diff=max(dot(z,key),0.),back=max(dot(z,normalize(vec3(-.5,.4,-.7))),0.);
 float spec=pow(max(dot(z,normalize(v+key)),0.),mix(10.,125.,gloss));
 float rim=pow(1.-abs(dot(v,z)),3.);
 vec3 c=base*cavity*(ambient*fill*(.86+.31*z.y)+tint*diff*strength+vec3(.21,.27,.35)*back*fill);
 c+=mix(vec3(.12),base,.43*metal)*spec*strength*(.22+gloss)*tint;
 c+=ambient*(.012+.04*metal)*rim*fill;
 c+=base*max(power,0.)*(1.-d.a);
 c+=base*glow*smoothstep(.38,.96,max(max(d.r,d.g),d.b));
 if(glass>.5)c=mix(vec3(.09,.21,.26),vec3(.8,.93,1.),rim);
 c=max(c,vec3(0.));float peak=max(c.r,max(c.g,c.b));if(peak>.68)c*=(.68+.32*(1.-exp(-3.125*(peak-.68))))/peak;
 c=pow(c,vec3(1./2.2));
 if(mode==1.)c=d.rgb;
 if(mode==2.)c=z*.5+.5;
 if(mode==3.)c=vec3(.33,.83,.78);
 gl_FragColor=vec4(c,1.);
}`;
function pixel(rgb){let t=new T.DataTexture(new Uint8Array([...rgb,255]),1,1);t.needsUpdate=true;return t}
const neutral={anim:pixel([0,0,0]),a:pixel([133,151,161]),n:pixel([128,128,255]),ao:pixel([255,255,255]),mg:pixel([100,75,0])};
function createGround(){
 let mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{showGrid:{value:1}},
 vertexShader:`varying vec2 q;void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec2 q;uniform float showGrid;
 float line(vec2 p){vec2 d=abs(fract(p-.5)-.5)/max(fwidth(p),vec2(.0001));return 1.-min(min(d.x,d.y),1.);}
 void main(){
  float g=(line(q)*.11+line(q/5.)*.09)*showGrid*(1.-smoothstep(7.,23.,length(q)));
  float s=.48*exp(-pow(abs(q.x)/1.5,2.)-pow(abs(q.y)/8.,4.));
  gl_FragColor=vec4(mix(vec3(.57,.75,.81),vec3(.01,.04,.07),s/max(g+s,.0001)),g+s);
 }`});
 ground=new T.Mesh(new T.PlaneGeometry(90,90),mat);ground.rotation.x=-Math.PI/2;ground.position.y=-.86;scene.add(ground)
}
let queued=false;
function render(){if(renderer&&controls){drawPort();$('needle').style.transform='rotate('+(controls.getAzimuthalAngle()*180/Math.PI)+'deg)'}}
function nodeHardpoints(ship,warnings){
  // 真正的挂点在 Lesta 原型库的 SkeletonPrototype 里：每艘船的分段骨架
  // （<ship>_bow_ports.visual 等）带节点名、父子关系和 4x4 局部矩阵。
  // 旧版从 blob 里扫描“像节点表”的字节段，既缺主炮节点，坐标也不可信。
  const db=prototypeStrings;if(!db||typeof db.skeleton!=='function')return [];
  const key=String(ship).toLowerCase(),out=[];
  const worlds=sk=>{
   const world=new Array(sk.nodes.length),resolve=(i,depth)=>{
    if(world[i])return world[i];
    const n=sk.nodes[i],m=new T.Matrix4().fromArray(Array.isArray(n.matrix)&&n.matrix.length===16?n.matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    const par=n.parent;if(par!==null&&par!==undefined&&par>=0&&par<sk.nodes.length&&par!==i&&depth<64)m.premultiply(resolve(par,depth+1));
    world[i]=m;return m
   };return resolve
  };
  for(const suffix of ['bow','midfront','midback','stern']){
   let sk=null;try{sk=db.skeleton(key+'_'+suffix+'_ports.visual')}catch(e){warnings.push('挂点骨架 '+suffix+' · '+e.message)}
   if(!sk?.nodes?.length)continue;
   const resolve=worlds(sk);
   for(let i=0;i<sk.nodes.length;i++){
    const n=sk.nodes[i],r=/^HP_([A-Z]{1,6})_(\d+)$/.exec(n.name||'');
    if(!r||r[1]==='FX')continue;
    out.push({name:n.name,prefix:r[1],num:+r[2],mat:resolve(i,0)});
   }
  }
  // 复合挂点 HP_AGM_3_HP_AGA_4 是“挂在主炮塔模型上的防空炮”：船骨架里只有
  // 父节点 HP_AGM_3，子节点 HP_AGA_4 在炮塔模型自己的骨架里（AGM034_… .visual）。
  // 世界矩阵 = 父节点世界矩阵 × 武器骨架内该节点的父子链矩阵。
  const specs=typeof HARBOR_MOUNT_SPECS!=='undefined'?HARBOR_MOUNT_SPECS?.[ship]?.mounts:null;
  if(specs){
   const parents=new Map(out.map(p=>[p.name,p])),cache=new Map(),missing=new Set();
   for(const mountName of Object.keys(specs)){
    const at=mountName.indexOf('_HP_',3);if(at<0)continue;
    const parentName=mountName.slice(0,at),childName=mountName.slice(at+1);
    const parent=parents.get(parentName),model=specs[parentName]?.model;
    const child=/^HP_([A-Z]{1,6})_(\d+)$/.exec(childName);
    if(!parent||!model||!child)continue;
    const modelStem=stem(model).toLowerCase();
    let gun=cache.get(modelStem);
    if(gun===undefined){gun=null;try{gun=db.skeleton(stem(model)+'.visual')}catch(e){warnings.push('武器骨架 '+stem(model)+' · '+e.message)}cache.set(modelStem,gun)}
    if(!gun?.nodes?.length)continue;
    const idx=gun.nodes.findIndex(n=>n.name===childName);
    if(idx<0){missing.add(mountName);continue}
    out.push({name:mountName,prefix:child[1],num:+child[2],mat:parent.mat.clone().multiply(worlds(gun)(idx,0)),parent:parentName});
   }
   if(missing.size)warnings.push('武器骨架缺少子节点，未放置：'+[...missing].join('、'));
  }
  if(out.length)warnings.push('使用 Lesta 原型库挂点骨架，共 '+out.length+' 个节点。');
  return out;
}
// Some gun meshes are authored with a reflected local Z axis. The sockets,
// muzzle markers and nested AA mounts are already in skeleton coordinates.
// Convert only the mesh, before applying the ship's individual mount matrix.
function gunDepthScale(name,xml,warnings){
 if(!/^[a-z]g[msa]\d/i.test(name))return 1;
 if(xml){
  const root=[...xml.querySelectorAll('node > identifier')].find(n=>n.textContent.trim()==='Root_BlendBone');
  const row=root&&tag(root.parentElement,':scope > transform > row2');
  return row&&Number(row.split(/\s+/)[2])<-.99?-1:1
 }
 try{
  const sk=prototypeStrings?.skeleton(stem(name)+'.visual');
  const bind=sk?.nodes.find(n=>n.name==='Root_BlendBone');
  return bind?.matrix[10]<-.99?-1:1
 }catch(e){warnings.push('炮塔骨架 '+name+' · '+e.message);return 1}
}
// Limit the work spent on intermediate camera positions. Still frames and
// saved views always use the full canvas size. Avoid queuing GPU work faster
// than a slow renderer can finish the previous frame.
let interacting=false,moving=false,restoreTimer,lastMotionFrame=0,fence=null;
const fullRatio=()=>Math.min(2,window.devicePixelRatio||1);
function finishMotion(){
 clearTimeout(restoreTimer);
 if(fence){renderer.getContext().deleteSync(fence);fence=null}
 if(!moving)return;
 moving=false;
 if(renderer.getPixelRatio()!==fullRatio())renderer.setPixelRatio(fullRatio());
 draw()
}
function cameraChanged(){
 if(interacting&&current&&!current.detail){
  moving=true;clearTimeout(restoreTimer);
  restoreTimer=setTimeout(finishMotion,180)
 }
 draw()
}
function draw(){
 if(!queued){queued=true;requestAnimationFrame(paint)}
}
function paint(now){
 queued=false;
 if($('preview').hidden||!renderer)return;
 if(moving){
  const gl=renderer.getContext();
  if(now-lastMotionFrame<32)return draw();
  if(fence){
   if(gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)return draw();
   gl.deleteSync(fence);fence=null
  }
  const ratio=Math.min(fullRatio(),Math.sqrt(480000/Math.max(1,vp.clientWidth*vp.clientHeight)));
  if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio);
  lastMotionFrame=now;render();
  if(gl.fenceSync)fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
 }else render()
}
function resize(){
 if(!renderer||!vp.clientWidth||!vp.clientHeight)return;
 camera.aspect=vp.clientWidth/vp.clientHeight;camera.updateProjectionMatrix();renderer.setSize(vp.clientWidth,vp.clientHeight,false);draw()
}
function initGL(){
 try{
  renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(fullRatio());vp.appendChild(renderer.domElement);
  controls=new OrbitControls(camera,renderer.domElement);controls.minDistance=.07;controls.maxDistance=66;controls.zoomSpeed=1.05;
  controls.addEventListener('start',()=>interacting=true);
  controls.addEventListener('end',()=>{interacting=false;draw()});
  controls.addEventListener('change',cameraChanged);
  createGround();camera.position.set(15,7,7);controls.update();new ResizeObserver(resize).observe(vp);resize();
  renderer.domElement.addEventListener('dblclick',e=>{
   if(!current)return;
   let box=vp.getBoundingClientRect(),mouse=new T.Vector2(2*(e.clientX-box.x)/box.width-1,1-2*(e.clientY-box.y)/box.height);
   let ray=new T.Raycaster();ray.setFromCamera(mouse,camera);
   let hits=ray.intersectObjects(current.root.children.filter(c=>c.visible),true);
   const target=hits.find(visibleTexel);if(!target)return;let hit=target.point;
   camera.position.sub(controls.target).multiplyScalar(.4).add(hit);controls.target.copy(hit);controls.update();mark('cameraBar',null)
   })
   const viewportCanvas=renderer.domElement;
   let pickStart=null;
   function endPick(){
    pickStart=null;viewportCanvas.classList.remove('dragging');
    viewportCanvas.removeEventListener('pointermove',trackPick)
   }
   function trackPick(e){
    if(pickStart&&e.pointerId===pickStart.id&&Math.hypot(e.clientX-pickStart.x,e.clientY-pickStart.y)>5){
     pickStart.dragged=true;viewportCanvas.classList.add('dragging');
     viewportCanvas.removeEventListener('pointermove',trackPick)
    }
   }
   viewportCanvas.addEventListener('pointerdown',e=>{
    if(!atlasIsEnabled()&&!current?.paint)return;
    if(!e.isPrimary){endPick();return}
    pickStart={id:e.pointerId,x:e.clientX,y:e.clientY,button:e.button};
    viewportCanvas.addEventListener('pointermove',trackPick)
   });
   viewportCanvas.addEventListener('pointercancel',endPick);
   viewportCanvas.addEventListener('lostpointercapture',endPick);
   renderer.domElement.addEventListener('pointerup',e=>{
    if(!pickStart||pickStart.id!==e.pointerId)return;
    const start=pickStart;endPick();
    if(start.dragged||start.button!==0||e.button!==0||Math.hypot(e.clientX-start.x,e.clientY-start.y)>5||!current)return;
    if(busy||(!atlasIsEnabled()&&!current.paint))return;
    let box=renderer.domElement.getBoundingClientRect(),mouse=new T.Vector2(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height);
    let ray=new T.Raycaster();ray.setFromCamera(mouse,camera);let hits=ray.intersectObjects(current.root.children.filter(c=>c.visible),true);
    const target=hits.find(visibleTexel);
    if(target){if(typeof atlasPick3D==='function')atlasPick3D(target)}else if(typeof atlasMiss3D==='function')atlasMiss3D()
   });
 }catch(e){$('empty').hidden=false;$('empty').textContent='无法启动 WebGL。请在 Edge 中启用图形加速并重新打开。';renderer=null}
}
function mark(id,b){for(let x of $(id).children)x.classList.toggle('active',x===b)}
function focus(view){
 if(!current||!controls)return;
 const extra=current.groups.get('附加模型'),local=view==='extra'&&extra;
 let box=new T.Box3().setFromObject(current.root),dir={home:[1,.44,-.52],port:[-1,.025,0],star:[1,.025,0],bow:[1,.01,-.78],deck:[1e-4,1,0],extra:[1,.76,.48]}[view];
 if(local){
  extra.visible=true;layerUI();
  box.makeEmpty();for(let mesh of extra.children)if(mesh.geometry.boundingBox.max.z< -3.5)box.union(mesh.geometry.boundingBox);
  if(box.isEmpty())box.setFromObject(extra);else box.applyMatrix4(current.root.matrixWorld);
 }
 let mid=box.getCenter(new V()),sz=box.getSize(new V()),aim=new V(...dir).normalize(),side=new V().crossVectors(camera.up,aim).normalize(),up=new V().crossVectors(aim,side);
 if(view==='bow')mid.z-=sz.z*.105;
 let tan=Math.tan(camera.fov*Math.PI/360),dist=.1;
 for(let i=0;i<8;i++){
  let p=new V(sz.x*(i&1?.5:-.5),sz.y*(i&2?.5:-.5),sz.z*(i&4?.5:-.5));
  if(view==='bow')p.z+=sz.z*.105;
  dist=Math.max(dist,p.dot(aim)+Math.max(Math.abs(p.dot(side))/camera.aspect*1.09,Math.abs(p.dot(up))*1.42)/tan)
 }
 if(view==='home'){dist*=.905;mid.z-=Math.min(sz.z*.072,1.1);mid.y-=.11}
 camera.position.copy(mid).addScaledVector(aim,dist);controls.target.copy(mid);controls.update();draw();
 mark('cameraBar',document.querySelector('[data-cam="'+view+'"]'))
}
const rangeSpecs=[['light','主光强度',0,240,92,'%'],['angle','光源方位',-180,180,-26,'°']];
for(let [k,l,min,max,val,s] of rangeSpecs){
 let div=document.createElement('div');div.innerHTML='<div class="row"><label for="'+k+'">'+l+'</label><output id="o'+k+'"></output></div><input type="range" id="'+k+'" min="'+min+'" max="'+max+'" value="'+val+'">';$('ranges').append(div);$(k).oninput=lighting
}
function lighting(){
 let env=$('env').selectedIndex,rad=+$('angle').value*Math.PI/180;
 let [a,b,fill,y,sky]=[
 [[1,.97,.92],[.84,.97,1.1],.57,1.18,'#405763,#253744,#14202a'],
 [[1,.64,.38],[.8,.78,1.1],.41,.38,'#745142,#40353d,#1c202b'],
 [[.39,.71,1.12],[.4,.61,1],.21,.6,'#243652,#0e1c32,#09111e'],
 [[1,1,1],[1,1,1],.77,1.3,'#606976,#454f59,#29323b']
 ][env];
 shared.key.value.set(Math.cos(rad),env===0&&!portMode() ? .88 : y,Math.sin(rad)).normalize();shared.fill.value=fill;shared.tint.value.fromArray(a);shared.ambient.value.fromArray(b);
 shared.strength.value=+$('light').value/100;
 for(let [k,l,min,max,val,s] of rangeSpecs){let v=+$(k).value;$('o'+k).textContent=v+s;$(k).style.background='linear-gradient(to right,#64caba '+100*(v-min)/(max-min)+'%,#374957 0%)'}
 $('stage').style.background='radial-gradient(ellipse at 50% 42%,'+sky+')';draw()
}
function mode(m){
 shared.mode.value=+m;mark('modes',document.querySelector('[data-mode="'+m+'"]'));
 if(current)for(let mat of current.materials.values())mat.wireframe=+m===3;syncAnimation();draw()
}
function dispose(pr){
 if(!pr)return;scene.remove(pr.root);
 for(let g of pr.geos)g.dispose();for(let t of pr.textures.values())t.dispose();for(let m of pr.materials.values())m.dispose()
}
function identify(s){let a=stem(s).split('_');return a.slice(1).join(' ').replace(/ (19|20)\d\d$/,'')||s}
function waitStatus(s){$('progress').textContent=s;return sleepFrame()}
function layerUI(){
 let area=$('layers');area.replaceChildren();
 for(let [name,group] of current.groups){
  let r=document.createElement('div');r.className='row';
  r.innerHTML='<label>'+name+' <span class="num">'+group.children.length+'</span><div class="spacer"></div><input type="checkbox"></label>';
  let input=r.querySelector('input');input.checked=group.visible;input.onchange=()=>{group.visible=input.checked;draw()};area.append(r)
 }
}
function clearSettings(){
 for(let [k,l,min,max,val] of rangeSpecs)$(k).value=val;
 $('env').selectedIndex=$('shading').selectedIndex=0;
 $('emission').checked=$('bloom').checked=true;$('playMask').checked=false;
 lighting();mode(0);syncPort();focus('home')
}

async function assemble(pr,files,ship,fromGame=false){
 let refs=new Map(),warnings=pr.warnings,missing=new Set(),hp=[];
 const add=(name,item)=>{
  if(!pr.groups.has(name)){let g=new T.Group();pr.root.add(g);pr.groups.set(name,g)}
  pr.groups.get(name).add(item)
 };
 const geoFiles=files.filter(f=>/\.geometry$/i.test(f.name)), variants=[...new Set(geoFiles.filter(f=>isSection(f.name)).map(f=>shipName(f.name)))];
 if(variants.length>1)warnings.push('多舰包当前选取 '+ship+'。建议每个 ZIP 仅含一艘战舰。');
 for(let f of files){
  let k=lower(f.name).replace(/\.dd\d$/,'.dds');
  if(!refs.has(k))refs.set(k,f)
 }
  const tex=async(path,role)=>{
   let k=lower(path).replace(/\.dd\d$/,'.dds'),f=refs.get(k),fresh=false;
   if(!f&&!pr.textures.has(k)){
    try{await gameList();let row=library.get(k);if(row){f={get:()=>gameAsset(row)};fresh=true}}catch(e){}
   }
   if(pr.textures.has(k))return pr.textures.get(k);
   if(!f){if(role==='a')missing.add(k);return neutral[role]}
   try{
    const bytes=await f.get();let t;
    try{t=dds(bytes,role)}catch(err){
     if(role!=='n'||f.game||fresh)throw err;
     try{
      await gameList();const row=library.get(k)||library.get(k.replace(/\.dds$/,'.dd0'));
      if(!row)throw err;
      t=dds(await gameAsset(row),role);fresh=true;
      warnings.push(k+' 包内法线无法解码，取自本机游戏贴图。')
     }catch{throw err}
    }
    t.userData.key=k;pr.textures.set(k,t);pr.texOrigin.set(k,f.game||fresh?'game':'mod');if(fresh&&role==='a')warnings.push(k+' 取自本机游戏贴图。');return t
   }catch(e){warnings.push(k+' · '+e.message);return neutral[role]}
 };
 pr.litCount=0;pr.animated=0;pr.maskNotes=[];pr.fxList=[];pr.disabledSections=[];
 async function material(p){
  let k=lower(p),stem0=stem(p).replace(/_skinned$/i,'');
  if(pr.materials.has(k))return pr.materials.get(k);
  const xml=refs.get(k),m=xml?readMaterialXML(parseXML(await xml.get())):gameMaterial(p);
  const props=m?.textures||{};
  const {fx,emissive,animated,uniforms,values}=portProperties(m);
  const alphaTest=values.alphaTestEnable;
  const alphaRef=Number.isFinite(values.alphaReference)?Math.max(0,Math.min(255,values.alphaReference))/255:.33;
  const cut=/alpha|grid/i.test(k+fx),wire=/wire/i.test(k+fx),glass=/glass/i.test(k);
  const threshold=glass?0:alphaTest?alphaRef:cut?.33:0;
  const texKeys={};
  Object.assign(uniforms,shared,{alphaCut:{value:threshold},glass:{value:glass?1:0}});
  if(emissive){
   if(animated){
    const path=props.animMap;
    const mask=path&&(refs.has(lower(path))||!xml)?await tex(path,'anim'):neutral.anim;
    if(mask!==neutral.anim){
     uniforms.animMap.value=mask;uniforms.hasMask.value=1;pr.animated++
    }else pr.maskNotes.push(k+' · 缺少或无法读取 '+(path?base(path):'animMap')+'，仅显示静态发光。')
   }else if(values.emissionAnimationMode){
    pr.maskNotes.push(k+' · 动态模式 '+values.emissionAnimationMode+' 暂不支持，仅显示静态发光。')
   }
  }
  if(uniforms.power.value>0||uniforms.hasMask.value)pr.litCount++;
  const known=/^(?:PBS(?:_|\.)|ship_(?:emissive_)?material|grid_alpha|wire_material|glass_material)/i.test(base(fx));
  pr.fxList.push(k+' · '+(base(fx)||'未识别着色器')+(known?'':' · 使用通用近似')+
    (emissive?' · 发光强度 '+uniforms.power.value+(uniforms.hasMask.value?' · 动态遮罩 3':''):''));
  for(let [role,prop] of [['a','diffuseMap'],['n','normalMap'],['mg','metallicGlossMap'],['ao','ambientOcclusionMap']]){
   let source=props[prop]||stem0+'_'+role+'.dds';
   let t=wire||glass?neutral[role]:await tex(source,role);uniforms[role]={value:t};
   if(t!==neutral[role])texKeys[role]=t.userData.key||lower(source).replace(/\.dd\d$/,'.dds')
  }
  let mat=new T.ShaderMaterial({uniforms,vertexShader:vert,fragmentShader:harborFragment,side:T.DoubleSide});
  mat.name=k;mat.userData.fx=fx;mat.userData.atlas={texKeys,kind:wire?'wire':glass?'glass':'lit'};pr.materials.set(k,mat);return mat
 }
  for(let f of files.filter(f=>/_ports\.visual$/i.test(f.name)&&(!ship||lower(f.name).startsWith(ship.toLowerCase())))){
   try{hp.push(...hardpoints(parseXML(await f.get())))}catch(e){warnings.push(base(f.name)+' · '+e.message)}
  }
  if(!hp.length&&(fromGame||files.some(f=>f.game&&isSection(f.name))))hp.push(...nodeHardpoints(ship,warnings));
  const hiddenModels=new Set();
  let mounts=new Map(),mountModels=new Map(),sections=geoFiles.filter(f=>shipName(f.name).toLowerCase()===ship.toLowerCase()&&(isSection(f.name)||lower(f.name)===ship.toLowerCase()+'.geometry'));
  let hullFiles=sections.length?sections:geoFiles.filter(f=>/\/ship\//i.test(f.name)||geoFiles.length===1||/^[a-z]s[abcdu]\d/i.test(base(f.name)));
 if(!hullFiles.length)hullFiles=[geoFiles[0]];
 const spec=HARBOR_MOUNT_SPECS[ship]?.mounts;
 // ZIP skeletons store child sockets on the turret, not in the ship's ports.
 // Extract only the pairs specified for this hull, before filtering models.
 if(spec&&hp.length&&!fromGame){
  const parents=new Map(hp.map(p=>[p.name,p])),sockets=new Map();
  for(const name of Object.keys(spec)){
   const i=name.indexOf('_HP_',3);if(i<0||parents.has(name))continue;
   const parent=name.slice(0,i),point=parents.get(parent),model=spec[parent]?.model;
   if(!point||!model)continue;
   const visual=refs.get(stem(model).toLowerCase()+'.visual');if(!visual||visual.game)continue;
   if(!sockets.has(visual)){
    try{sockets.set(visual,hardpoints(parseXML(await visual.get())))}
    catch(e){warnings.push(base(visual.name)+' · '+e.message);sockets.set(visual,[])}
   }
   const child=sockets.get(visual).find(c=>c.name===name.slice(i+1));
   if(child)hp.push({...child,name,parent,mat:point.mat.clone().multiply(child.mat)})
  }
 }
 const wantedStems=new Set(hp.map(p=>stem(spec?.[p.name]?.model||'').toLowerCase()));
 let used=new Set();
 for(let f of [...hullFiles,...geoFiles.filter(f=>!hullFiles.includes(f))]){
  const hull=hullFiles.includes(f),name=base(f.name),prefix=name.match(/^([A-Z]{1,5})\d/)?.[1],visual=refs.get(lower(name).replace('.geometry','.visual'));
   const modelStem=stem(name).toLowerCase();
   if(!hull&&/_dead$/i.test(modelStem)&&!wantedStems.has(modelStem))continue;
   if(!hull&&!hp.some(p=>p.prefix===prefix)&&!wantedStems.has(modelStem))continue;
  await waitStatus('装配模型　'+stem(name).slice(0,32));
  try{
   const geo=geometryReader(await f.get());
   const xml=visual?parseXML(await visual.get()):null;
   let sets=xml?fromVisual(xml):[];
   // A segmented ship's empty root visual declares sockets only. Using its
   // first buffer as an extra hull overlays the painted sections in grey.
   if(!sets.length&&xml&&hull&&modelStem===ship.toLowerCase()&&sections.length>1&&
      [...xml.querySelectorAll('node > identifier')].some(n=>n.textContent.trim()==='HP_Bow'))continue;
   if(!sets.length){
    // 原版模型的 render-set 在 assets.bin 的原型库；主舰 visual 通常是空索引。
    const lv=f.game?gameVisual(stem(name)+'.visual'):null;
    if(lv)sets=lv;else sets=await gameParts(name,geo);
   }
   const depthScale=hull||(!xml&&!f.game)?1:gunDepthScale(name,xml,warnings);
   let parts=[];
   for(let set of sets){
    if(/_crack|_hide|_destroy|razlom/i.test(set.label+' '+set.mat))continue;
    if(set.hidden){pr.disabledSections.push(set.label);continue}
    let g=geo.read(set.v,set.i);
    if(!g){warnings.push('未匹配网格 '+set.label);continue}
    const size=g.boundingBox.getSize(new V());
    if(size.length()<.003){g.dispose();continue}
    pr.geos.add(g);
    let mat=await material(set.mat||stem(name)+'.mfm'),item=new T.Mesh(g,mat);
    item.name=set.label;
    if(hull){
     let layer=/misc_|\/misc\//i.test(set.label+set.mat)?'附加模型':/wire|grid|_net/i.test(set.label+set.mat)?'缆线与格栅':/DeckHouse|glass/i.test(set.label+set.mat)?'甲板与上层建筑':'舰体与船舵';
     add(layer,item);used.add(name)
    }else{
     if(set.skinned!==false)item.scale.z=depthScale;
     parts.push(item)
    }
   }
   if(!hull&&sets.length&&sets.every(set=>set.hidden))hiddenModels.add(modelStem);
    if(parts.length){
     if(!mounts.has(prefix))mounts.set(prefix,[]);
     const entry={name,parts};mounts.get(prefix).push(entry);
     mountModels.set(stem(name).toLowerCase(),entry)
   }
  }catch(e){warnings.push(name+' · '+e.message);console.warn(name,e)}
 }
 pr.disabledMounts=[];pr.hiddenEquipment=[];
 let approx=new Set(),placed=0,placedNames=new Set();
  for(let point of hp){
   if(spec&&!Object.prototype.hasOwnProperty.call(spec,point.name))continue;
   const wanted=spec?.[point.name]?.model;
   if(wanted&&hiddenModels.has(stem(wanted).toLowerCase())){
    pr.hiddenEquipment.push(point.name);placedNames.add(point.name);continue
   }
   let exact=wanted&&mountModels.get(stem(wanted).toLowerCase());
   let choices=exact?[exact]:mounts.get(point.prefix);if(!choices?.length)continue;
   // Some mods collapse unwanted weapons to zero. Decomposing that matrix
   // divides by zero and would poison the bounds for the entire ship.
   if(!validTransform(point.mat)){
    pr.disabledMounts.push(point.name);placedNames.add(point.name);continue
   }
  let chosen=choices[0];
  if(choices.length>1){
   approx.add(point.prefix);
   let byId=point.prefix==='ZRS'?[40,149,149,153,33,9,141,141,150,36,36,36,36,141,141,33,120,120,148,40][point.num-1]:point.prefix==='ZF'?[151,38,151][point.num-1]:0;
   chosen=choices.find(a=>byId&&a.name.startsWith(point.prefix+String(byId).padStart(3,'0')))||choices[(point.num-1)%choices.length]
  }
  for(let part of chosen.parts){
   let item=part.clone();item.applyMatrix4(point.mat);item.name=point.name;
   add(/G[MST]|GA|GT/.test(point.prefix)?'炮塔与副炮':'雷达与测距仪',item)
  }
  placed++;placedNames.add(point.name);used.add(chosen.name)
 }
 if(spec&&hp.length){const left=Object.keys(spec).filter(n=>!placedNames.has(n));if(left.length)warnings.push('有 '+left.length+' 个挂点因缺少本机模型或占位模型而留空：'+left.join('、'));}
 if(approx.size)warnings.push([...approx].join('、')+' 有多个设备型号，按挂点类别估配。');
 if(!placed)warnings.push('未装配外挂设备。当前显示包中可定位的几何体。');
 if(missing.size)warnings.push('未找到底色，使用灰色替代：'+[...missing].join('、'));
 check(pr.groups.size>0,'无法装配此模型。'+(warnings[0]||'请检查模型包和贴图。'));
 pr.code=ship;pr.label=identify(ship);pr.files=used.size;pr.placed=placed;
 pr.count=0;pr.root.traverse(o=>{if(o.isMesh)pr.count+=o.geometry.index.count/3});
 pr.notes=Array.from(used)
}
async function loadScene(src,filename,fromGame=false,keepView=false,paint=null){
 if(busy)return;
 if(!renderer){toast('WebGL 不可用，请开启图形加速');return}
 busy=true;syncAnimation();$('empty').hidden=true;$('loading').hidden=false;$('detail').disabled=$('open').disabled=$('library').disabled=true;
 syncPreviewTools();
  let pr={sourceArgs:[src,filename,fromGame],detail:$('detail').checked,groups:new Map(),geos:new Set(),textures:new Map(),texOrigin:new Map(),materials:new Map(),warnings:[],root:new T.Group()};
 try{
  await waitStatus('正在读取 '+filename);
  await MeshoptDecoder.ready;
  let files=[],ship,source;
  if(fromGame){
    ship=src;files=await includeBase([],ship);source='本机游戏 · 原版舰体'
  }else{
   check(src.size<600*1024*1024,'ZIP 超过 600 MB，请按单舰分包。');
   const a=new Uint8Array(await src.arrayBuffer());
   files=zipRead(a,true);pr.archive=a;pr.paths=files.filter(f=>/\.dds$/i.test(f.name)).map(f=>f.name);
   let gf=files.filter(f=>/\.geometry$/i.test(f.name));
   let g=gf.find(f=>isSection(f.name))||gf.find(f=>/\/ship\//i.test(f.name))||gf[0];
   let skin=files.find(f=>/_(Hull|DeckHouse)_a\.dd[s012]$/i.test(f.name));
   const exported=!gf.length&&paintShipFromZip(a);
   ship=exported||(g?shipName(g.name):skin?stem(skin.name).replace(/_(Hull|DeckHouse)_a$/i,''):'');
   check(ship,'没有找到舰体模型。纯贴图 ZIP 需要以游戏资源名命名的 _Hull_a.dds 或 _DeckHouse_a.dds。');
   source=filename;
   if(exported||(!gf.some(f=>isSection(f.name))&&skin)||(gf.some(f=>isSection(f.name))&&gf.filter(f=>isSection(f.name)).length<4)){
    let n=files.length;
    try{await includeBase(files,ship);if(files.length>n)source+='  +  游戏资源'}
   catch(e){if(!gf.length)throw e;pr.warnings.push('未能补充游戏模型。')}
   }
  }
  check(files.some(f=>/\.geometry$/i.test(f.name)),'游戏库中无对应模型，请确认舰名与当前客户端一致。');
  pr.paint=paint;
  if(paint){
   check(paint.ship===ship,'工程与载入的舰船不一致。');
   const extra=paint.edits.map(e=>({name:e.key,get:()=>projectBytes(paint,'Preview/'+paint.batch+'/'+e.file)}));
   files=[...extra,...files];source+='  ·  '+paint.id+'  /  '+extra.length+' 张修改'
  }
  pr.sourceFiles=files;
  prototypeStrings=null;
  if(files.some(f=>f.game&&/\.geometry$/i.test(f.name))){
   await waitStatus('正在读取舰船骨架与材质…');
   await gameStrings(ship,files)
  }
  await assemble(pr,files,ship,fromGame);await waitStatus('正在准备材质…');
  const prev=current;current=pr;pr.root.scale.z=-1;scene.add(pr.root);dispose(prev);pr.root.updateMatrixWorld(true);
  $('shipcode').textContent=ship.split('_')[0]+'　/　'+(fromGame?'GAME MODEL':'MOD PREVIEW');$('vessel').textContent=pr.label;
  $('assetName').textContent=source;
  $('tris').textContent=pr.count.toLocaleString('zh-CN')+' 个三角面';
  $('info').textContent=pr.files+' 个模型文件　·　'+pr.textures.size+' 张贴图　·　'+pr.placed+' 个挂点';
  $('reportText').textContent=[pr.code,...pr.warnings,...pr.maskNotes,
   ...(pr.disabledMounts.length?['已跳过 '+pr.disabledMounts.length+' 个无效或零缩放挂点。']:[]),
   ...(pr.hiddenEquipment.length?['模型已隐藏的设备挂点：'+pr.hiddenEquipment.length]:[]),
   ...(pr.disabledSections.length?['已跳过无效或零缩放网格：'+pr.disabledSections.join('、')]:[]),
   '','材质与着色器',...pr.fxList,'','已装配文件',...pr.notes].join('\n');
  $('extraBtn').hidden=!pr.groups.has('附加模型');
  if(keepView){
   for(const [name,g] of pr.groups)g.visible=prev.groups.get(name)?.visible??true;
   mode(shared.mode.value);syncPort()
  }else{shared.maskTime.value=0;clearSettings()}
  layerUI();
  if(typeof atlasSceneChanged==='function')atlasSceneChanged(pr,prev&&prev.code===ship&&typeof atlasCurrentKey==='function'?atlasCurrentKey():'',keepView);
 }catch(e){console.error(e);toast('读取失败 · '+e.message);if(pr!==current)dispose(pr);if(!current)$('empty').hidden=false}
 finally{busy=false;syncAnimation();idleReader();$('loading').hidden=true;$('detail').disabled=$('open').disabled=$('library').disabled=false;
  if(current)$('detail').checked=current.detail;syncPreviewTools()}
}
$('open').onclick=$('firstOpen').onclick=()=>$('zip').click();
$('zip').onchange=e=>{let file=e.target.files[0];if(file)loadScene(file,file.name);e.target.value=''};
$('detail').onchange=()=>{if(current)loadScene(...current.sourceArgs,true,current.paint)};
$('grid').onchange=()=>{ground.material.uniforms.showGrid.value=+$('grid').checked;draw()};
$('env').onchange=lighting;
$('reverseLight').onclick=()=>{const el=$('angle');el.value=+el.value+(+el.value<0?180:-180);lighting()};
for(const id of ['shading','emission','bloom','playMask'])$(id).onchange=syncPort;
document.addEventListener('visibilitychange',syncAnimation);
$('all').onclick=()=>{if(current){for(let g of current.groups.values())g.visible=true;layerUI();draw()}};
$('reset').onclick=clearSettings;
for(let b of $('modes').children)b.onclick=()=>mode(b.dataset.mode);
for(let b of $('cameraBar').children)b.onclick=()=>focus(b.dataset.cam);
$('save').onclick=()=>{
 if(!current)return toast('请先导入模型');
 finishMotion();render();const c=document.createElement('canvas'),s=renderer.domElement;c.width=s.width;c.height=s.height;
 let ctx=c.getContext('2d'),g=ctx.createRadialGradient(c.width/2,c.height*.45,0,c.width/2,c.height*.45,c.width*.69);
 let cols=[['#405763','#14202a'],['#745142','#1c202b'],['#243652','#09111e'],['#606976','#29323b']][$('env').selectedIndex];
 cols.forEach((x,i)=>g.addColorStop(i,x));ctx.fillStyle=g;ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(s,0,0);
 c.toBlob(b=>download(b,current.code+'-预览.png'))
};
const resultsPane=$('matches');
let filteredShips=[],shown=0;
function appendMatches(){
 const items=document.createDocumentFragment();
 const end=Math.min(shown+36,filteredShips.length);
 while(shown<end){
  const b=document.createElement('button');b.textContent=filteredShips[shown++];items.append(b)
 }
 resultsPane.append(items)
}
function matches(){
 const q=$('search').value.toLowerCase().trim()
  .replace('米开朗基罗','michelangelo').replace('里约热内卢','rio_de_janeiro').replace(/\s+/g,'_');
 filteredShips=q?setNames.filter(s=>s.toLowerCase().includes(q)):setNames;
 shown=0;resultsPane.replaceChildren();resultsPane.scrollTop=0;
 if(!filteredShips.length)resultsPane.textContent='没有匹配项，请尝试资源代号。';
 else appendMatches()
}
resultsPane.onscroll=()=>{
 if(shown<filteredShips.length&&resultsPane.scrollTop+resultsPane.clientHeight>=resultsPane.scrollHeight-250)appendMatches()
};
resultsPane.onfocusin=e=>{if(e.target===resultsPane.lastElementChild)appendMatches()};
resultsPane.onclick=e=>{
 const ship=e.target.closest('button')?.textContent;
 if(ship){$('ships').close();loadScene(ship,ship,true)}
};
$('search').oninput=e=>{if(!e.isComposing)matches()};
$('search').addEventListener('compositionend',matches);
$('close').onclick=()=>$('ships').close();
$('library').onclick=async()=>{
 $('ships').showModal();$('search').focus();
 try{await gameList();$('version').textContent='Korabli　/　'+buildID+'　·　'+setNames.length+' 个舰体资源　·　只读';matches()}
 catch(e){$('version').textContent=e.message}
};
function scanLock(state){
 for(let id of ['chooseDir','scanDir','modelDir','search','close'])$(id).disabled=state;
 $('matches').inert=state;
}
$('chooseDir').onclick=async()=>{
 scanLock(true);
  try{let data=await(await fetch('choose')).json();if(data.path){$('modelDir').value=data.path;$('version').textContent='点击「扫描模型」更新舰库。'}}
 catch{$('version').textContent='无法打开选择器，请手动粘贴版本路径。'}
 finally{scanLock(false)}
};
$('scanDir').onclick=async()=>{
 scanLock(true);$('version').textContent='正在扫描舰船索引和资源包…';
 try{
  const info=await(await fetch('scan?dir='+encodeURIComponent($('modelDir').value.trim()))).json();
  check(!info.error,info.error);
  releaseReader();buildID=info.version;$('modelDir').value=info.path;catalog=null;library.clear();setNames=[];prototypeStrings=null;$('matches').replaceChildren();
  await gameList();$('search').value='';matches();
  $('version').textContent='扫描完成 · '+buildID+' · '+setNames.length+' 个舰体资源';
 }catch(e){$('version').textContent=e.message+' 当前舰库版本：'+buildID}
 finally{scanLock(false)}
};
let buildID='';
async function startup(){
 initGL();lighting();
 if(location.protocol==='http:'){
  setInterval(()=>fetch('ping').catch(()=>{}),20000);
  try{let info=await (await fetch('info')).json();buildID=info.version;$('modelDir').value=info.path}catch(e){toast(e.message)}
 }
 if(buildID){
  try{
   $('loading').hidden=false;$('progress').textContent='正在读取本机游戏舰库…';
   await gameList();
   const montana=setNames.find(name=>name.toLowerCase()==='asb017_montana_1945');
   if(montana){await loadScene(montana,montana,true);if(current)return}
  }catch(e){console.warn('未能自动载入原版蒙大拿：'+e.message)}
  finally{$('loading').hidden=true}
 }
 $('empty').hidden=false
}
