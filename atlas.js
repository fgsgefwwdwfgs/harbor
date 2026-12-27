// Harbor 3.0 | 2D paint canvas + 3D → UV → original-resolution texture linkage.
// The editable picture is the base-colour (diffuse) map of each visible material,
// including extra models shipped inside a paint ZIP.
let atlas={pr:null,index:new Map(),entries:[],groupByMesh:new Map(),key:'',lastKey:'',enabled:false,status:'idle',error:'',
 worker:null,workerId:0,token:0,source:null,width:0,height:0,codec:'',origin:'',
 pendingDecodes:new Map(),fitScale:1,zoom:1,ox:0,oy:0,hit:null,pendingHit:null,drag:null};
const atlasView=(()=>{let pending=false;return {schedule(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;let changed=atlasSyncSize();if(!changed)atlasRender()})}}})();
let atlasResizeObserver=null;

function atlasMessage(t){const e=$('atlasMsg');e.textContent=t||'';e.hidden=!t}
function atlasSyncSize(){
 const cv=$('atlasCanvas'),wrap=$('atlasWrap');if(!cv||!wrap)return false;
 const r=wrap.getBoundingClientRect();if(r.width<40||r.height<40)return false;
 const dpr=Math.min(2,window.devicePixelRatio||1);let w=Math.round(r.width*dpr),h=Math.round(r.height*dpr),cap=2048;
 if(w>cap||h>cap){const k=Math.min(cap/w,cap/h);w=Math.round(w*k);h=Math.round(h*k)}
 w=Math.max(64,w);h=Math.max(64,h);
 if(cv.width===w&&cv.height===h)return false;
 cv.width=w;cv.height=h;atlasFit();return true
}
function atlasFit(){
 if(!atlas.enabled||atlas.status!=='ready'||!atlas.source)return;
 const cv=$('atlasCanvas');if(cv.width<2||cv.height<2)return;
 atlas.fitScale=Math.min(cv.width/atlas.width,cv.height/atlas.height);
 atlas.zoom=1;atlas.ox=(cv.width-atlas.width*atlas.fitScale)/2;atlas.oy=(cv.height-atlas.height*atlas.fitScale)/2;
 atlasRender()
}
function atlasHitTiles(job){
 const us=job.tri.map(p=>p.u),vs=job.tri.map(p=>p.v),u0=Math.min(...us),u1=Math.max(...us),v0=Math.min(...vs),v1=Math.max(...vs);
 let na=Math.floor(-u1)+1,nb=Math.ceil(1-u0)-1,ma=Math.floor(-v1)+1,mb=Math.ceil(1-v0)-1;
 if(nb<na){na=nb=Math.floor(.5-(u0+u1)/2)} if(mb<ma){ma=mb=Math.floor(.5-(v0+v1)/2)}
 na=Math.max(-16,na);nb=Math.min(16,nb);ma=Math.max(-16,ma);mb=Math.min(16,mb);
 const out=[];
 for(let n=na;n<=nb;n++)for(let m=ma;m<=mb;m++){out.push(job.tri.map(p=>[(p.u+n)*atlas.width,(p.v+m)*atlas.height]));if(out.length>=49)return out}
 return out
}
function atlasRender(){
 const cv=$('atlasCanvas');if(!cv||!atlas.enabled)return;const ctx=cv.getContext('2d');
 ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.fillStyle='#0b131b';ctx.fillRect(0,0,cv.width,cv.height);
 if(atlas.status!=='ready'||!atlas.source||!atlas.fitScale)return;
 const s=atlas.fitScale*atlas.zoom,dx=atlas.ox,dy=atlas.oy,dw=atlas.width*s,dh=atlas.height*s;
 ctx.imageSmoothingEnabled=atlas.zoom<4;ctx.imageSmoothingQuality='high';
 ctx.drawImage(atlas.source,dx,dy,dw,dh);
 ctx.strokeStyle='rgba(106,224,203,.32)';ctx.lineWidth=1;ctx.strokeRect(dx+.5,dy+.5,dw-1,dh-1);
 const job=atlas.hit;if(!job||job.key!==atlas.key)return;
 const tiles=atlasHitTiles(job);if(!tiles.length)return;
 // dim everything except the picked face, then draw the face(s) at full colour.
 ctx.fillStyle='rgba(4,9,14,.61)';ctx.fillRect(0,0,cv.width,cv.height);
 for(const t of tiles){
  ctx.save();ctx.beginPath();t.forEach((p,i)=>i?ctx.lineTo(dx+p[0]*s,dy+p[1]*s):ctx.moveTo(dx+p[0]*s,dy+p[1]*s));ctx.closePath();ctx.clip();ctx.drawImage(atlas.source,dx,dy,dw,dh);ctx.restore()
 }
 ctx.save();ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=Math.max(1.7,Math.min(3,cv.width/600));
 ctx.strokeStyle='#ffd487';ctx.shadowColor='rgba(255,170,50,.95)';ctx.shadowBlur=11;
 for(const t of tiles){ctx.beginPath();t.forEach((p,i)=>i?ctx.lineTo(dx+p[0]*s,dy+p[1]*s):ctx.moveTo(dx+p[0]*s,dy+p[1]*s));ctx.closePath();ctx.stroke()}
 ctx.restore();
 // Constant-size reticle on the exact sampled texel coordinate.
 const mx=dx+job.u*atlas.width*s,my=dy+job.v*atlas.height*s,rr=Math.max(7,Math.min(15,cv.width/95)),lw=Math.max(1.5,cv.width/700);
 ctx.save();ctx.lineCap='round';
 ctx.strokeStyle='rgba(8,17,23,.93)';ctx.lineWidth=lw+2.4;ctx.beginPath();ctx.arc(mx,my,rr+1.6,0,6.2832);ctx.stroke();
 ctx.beginPath();ctx.moveTo(mx-rr-7,my);ctx.lineTo(mx-rr+1.5,my);ctx.moveTo(mx+rr-1.5,my);ctx.lineTo(mx+rr+7,my);ctx.moveTo(mx,my-rr-7);ctx.lineTo(mx,my-rr+1.5);ctx.moveTo(mx,my+rr-1.5);ctx.lineTo(mx,my+rr+7);ctx.stroke();
 ctx.strokeStyle='#fff4cf';ctx.lineWidth=lw;ctx.beginPath();ctx.arc(mx,my,rr,0,6.2832);ctx.stroke();
 ctx.beginPath();ctx.moveTo(mx-rr-7,my);ctx.lineTo(mx-rr+1.5,my);ctx.moveTo(mx+rr-1.5,my);ctx.lineTo(mx+rr+7,my);ctx.moveTo(mx,my-rr-7);ctx.lineTo(mx,my-rr+1.5);ctx.moveTo(mx,my+rr-1.5);ctx.lineTo(mx,my+rr+7);ctx.stroke();
 ctx.restore()
}
function atlasFocusHit(job){
 if(atlas.status!=='ready'||!atlas.source)return;
 const cv=$('atlasCanvas');atlas.fitScale=Math.min(cv.width/atlas.width,cv.height/atlas.height);
 const us=job.tri.map(p=>p.u),vs=job.tri.map(p=>p.v);
 const span=Math.max((Math.max(...us)-Math.min(...us))*atlas.width*atlas.fitScale,(Math.max(...vs)-Math.min(...vs))*atlas.height*atlas.fitScale,.5);
 atlas.zoom=Math.min(48,Math.max(3,Math.min(cv.width,cv.height)*.27/span));
 atlas.ox=cv.width/2-job.u*atlas.width*atlas.fitScale*atlas.zoom;
 atlas.oy=cv.height/2-job.v*atlas.height*atlas.fitScale*atlas.zoom
}
function atlasUI(){
 const entries=atlas.entries||[],has=!!atlas.pr;
 $('atlasCount').textContent=entries.length?entries.length+' 张底色涂装':'';
 $('atlasPick').disabled=!entries.length;
 const e=atlas.index.get(atlas.key);let meta='';
 if(atlas.status==='loading')meta='正在读取并解码原始分辨率贴图…';
 else if(atlas.status==='error')meta='无法打开：'+atlas.error;
 else if(atlas.status==='ready')meta=`${atlas.width} × ${atlas.height} px　·　${atlas.codec}　·　${atlas.origin==='mod'?'来自素材包':'来自本机游戏'}　·　${e?e.uses:0} 个网格共用`;
 else if(has)meta=entries.length?'请选择一张底色涂装。':'这个模型没有可用的底色贴图。';
 $('atlasMeta').textContent=meta;
 $('atlasPng').disabled=atlas.status!=='ready';$('atlasFit').disabled=atlas.status!=='ready';
 for(const b of $('atlasList').querySelectorAll('button[data-key]'))b.classList.toggle('active',b.dataset.key===atlas.key);
 const hit=atlas.hit&&atlas.status==='ready'&&atlas.hit.key===atlas.key;let text='';
 if(hit){const h=atlas.hit;text=`已定位　${h.group} / ${h.meshName}\n${h.matName}\nUV ${h.u.toFixed(4)}, ${h.v.toFixed(4)}　→　源像素 ${Math.floor(h.u*atlas.width)}, ${Math.floor(h.v*atlas.height)}`}
 else if(atlas.status==='loading'&&atlas.pendingHit)text='已选中 3D 表面，贴图载入后自动定位……';
 else text=has?'单击 3D 表面，在此高亮对应的贴图三角形并定位到源像素。':'导入模型后在这里查看涂装的 2D 画布。';
 $('atlasHit').textContent=text;$('atlasHit').classList.toggle('on',!!hit);
 syncPreviewTools()
}
function atlasCategory(groups){
 if(groups.has('附加模型'))return '附加模型';
 if(groups.has('舰体与船舵')||groups.has('甲板与上层建筑'))return '舰体与甲板';
 if(groups.has('炮塔与副炮')||groups.has('雷达与测距仪'))return '武器与外设';
 return '其他'
}
function atlasBuildOptions(){
 const sel=$('atlasPick');sel.replaceChildren();const list=$('atlasList');list.replaceChildren();
 const by={};for(const e of atlas.entries)(by[e.category]??=[]).push(e);
 for(const cat of ['舰体与甲板','附加模型','武器与外设','其他']){
  const items=by[cat];if(!items)continue;items.sort((a,b)=>a.key.localeCompare(b.key));
  const g=document.createElement('optgroup');g.label=cat+' · '+items.length;
  for(const e of items){const o=document.createElement('option');o.value=e.key;o.textContent=e.key+(e.uses>1?'　（'+e.uses+' 处）':'');g.append(o)}
  sel.append(g)
 }
 const extras=by['附加模型']||[];
 if(extras.length){
  const lbl=document.createElement('div');lbl.className='atlas-chips-label';lbl.textContent='附加模型底色';list.append(lbl);
  const chips=document.createElement('div');chips.className='atlas-chips';
  for(const e of extras){const b=document.createElement('button');b.type='button';b.className='atlas-chip';b.dataset.key=e.key;b.title=e.key;b.textContent=e.key.replace(/_a\.dds$/i,'');b.onclick=()=>{if($('atlasPick').value!==e.key)$('atlasPick').value=e.key;atlasSelect(e.key)};chips.append(b)}
  list.append(chips)
 }
 list.hidden=!extras.length
}
function resetAtlas(pr,prefer='',restore=null){
 if(!atlas.enabled)return;
 try{
  atlasAbortDecode();atlas.pr=pr;atlas.index=new Map();atlas.entries=[];atlas.groupByMesh=new Map();atlas.key='';
  atlasDropSource();
  atlas.status='idle';atlas.error='';atlas.hit=null;atlas.pendingHit=null;atlas.width=0;atlas.height=0;atlas.codec='';atlas.origin='';atlas.zoom=1;atlas.ox=0;atlas.oy=0;atlas.fitScale=1;
  for(const [gname,g] of pr.groups)g.traverse(o=>{
   if(!o.isMesh)return;const a=o.material?.userData?.atlas;if(!a)return;const key=a.texKeys?.a;if(!key)return;
   let e=atlas.index.get(key);if(!e){e={key,groups:new Set(),materials:new Set(),uses:0};atlas.index.set(key,e)}
   e.groups.add(gname);e.materials.add(o.material.name||'material');e.uses++;atlas.groupByMesh.set(o,gname)
  });
  for(const e of atlas.index.values()){e.category=atlasCategory(e.groups);atlas.entries.push(e)}
  atlasBuildOptions();
  const pick=prefer&&atlas.index.has(prefer)?prefer:(atlas.entries.find(e=>/_hull_a\.dds$/.test(e.key))||atlas.entries.find(e=>e.category==='舰体与甲板')||atlas.entries[0])?.key;
  atlas.lastKey=pick||'';
  atlasSyncSize();
  if(pick){atlasSelect(pick,restore?.key===pick?{restore,hit:restore.hit}:{})}else{atlasUI();atlasMessage(atlas.pr?'这个模型没有可用的底色贴图。':'导入模型后在这里查看涂装的 2D 画布。');atlasRender()}
 }catch(e){console.error('atlas reset',e);atlas.status='error';atlas.error=e.message||String(e);atlasMessage('2D 画布不可用 · '+atlas.error)}
}
function atlasSceneChanged(pr,prefer='',keepView=false){
 if(!atlas.enabled)return;
 let restore=null;
 if(keepView&&pr.paint&&pr.paint.id===atlas.pr?.paint?.id&&prefer===atlas.key&&atlas.status==='ready'){
  const {key,hit,ox,oy,zoom,fitScale,width,height}=atlas,cv=$('atlasCanvas');
  restore={key,hit,ox,oy,zoom,fitScale,width,height,cw:cv.width,ch:cv.height}
 }
 resetAtlas(pr,prefer,restore)
}
function atlasIsEnabled(){return atlas.enabled}
function atlasAbortDecode(){
 atlas.token++;
 for(const cancel of [...atlas.pendingDecodes.values()])cancel();
 atlas.pendingDecodes.clear();
 if(atlas.worker){atlas.worker.terminate();atlas.worker=null}
}
function atlasDropSource(){
 if(atlas.source){atlas.source.width=1;atlas.source.height=1;atlas.source=null}
}
function atlasRelease(){
 atlasAbortDecode();
 atlas.pr=null;atlas.index=new Map();atlas.entries=[];atlas.groupByMesh=new Map();atlas.key='';atlas.status='idle';atlas.error='';atlas.hit=null;atlas.pendingHit=null;
 atlasDropSource();atlas.width=0;atlas.height=0;atlas.codec='';atlas.origin='';atlas.fitScale=1;atlas.zoom=1;atlas.ox=0;atlas.oy=0;
 atlas.drag=null;
 const cv=$('atlasCanvas');if(cv){cv.style.cursor='';cv.width=64;cv.height=64}
 $('atlasPick').replaceChildren();$('atlasPick').disabled=true;$('atlasList').replaceChildren();$('atlasList').hidden=true;
 $('atlasCoords').textContent='';$('atlasCount').textContent='';$('atlasHit').textContent='';$('atlasHit').classList.remove('on');$('atlasMeta').textContent='';atlasMessage('');
}
function atlasCurrentKey(){return atlas.key||''}
async function atlasReadFile(key,pr){
 let f=pr.sourceFiles.find(f=>lower(f.name).replace(/^game\//,'').replace(/\.dd\d$/,'.dds')===key);
 if(!f){await gameList();const row=library.get(key.replace(/\.dds$/,'.dd0'))||library.get(key);check(row,'本机舰库未找到 '+key);let raw=await gameAsset(row);return {bytes:raw instanceof Uint8Array?raw:new Uint8Array(raw),origin:'game'}}
 const raw=await f.get();return {bytes:raw instanceof Uint8Array?raw:new Uint8Array(raw),origin:f.game?'game':(pr.texOrigin.get(key)||'mod')}
}
function atlasWorker(){
 if(atlas.worker)return atlas.worker;
 const src=$('atlasSource').textContent;
 atlas.worker=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
 return atlas.worker
}
function atlasDecode(bytes){
 return new Promise((resolve,reject)=>{
  let w;try{w=atlasWorker()}catch(e){reject(e);return}
  const id=++atlas.workerId;
  const cleanup=()=>{w.removeEventListener('message',onMessage);w.removeEventListener('error',onError);atlas.pendingDecodes.delete(id)};
  const onMessage=ev=>{if(ev.data.id!==id)return;cleanup();ev.data.error?reject(new Error(ev.data.error)):resolve(ev.data.value)};
  const onError=ev=>{cleanup();reject(new Error(ev.message||'解码线程异常'))};
  w.addEventListener('message',onMessage);w.addEventListener('error',onError);
  atlas.pendingDecodes.set(id,()=>{cleanup();reject(new Error('2D 解码已取消'))});
  w.postMessage({id,buffer:bytes.buffer},[bytes.buffer])
 })
}
async function atlasSelect(key,opts={}){
 const pr=atlas.pr;if(!pr||!atlas.index.has(key))return;
 if(atlas.status==='loading'&&atlas.key===key){if(opts.hit)atlas.pendingHit=opts.hit;atlasUI();return}
 const token=++atlas.token;atlas.key=key;atlas.status='loading';atlas.error='';atlas.hit=null;atlas.pendingHit=opts.hit||null;atlasDropSource();atlas.width=0;atlas.height=0;atlas.codec='';atlas.origin='';
 if($('atlasPick').value!==key)$('atlasPick').value=key;
 atlasUI();atlasMessage('正在载入 '+key+' …');atlasRender();
 try{
  const payload=await atlasReadFile(key,pr);if(token!==atlas.token)return;
  atlasMessage('正在解码 '+key+' …');
  const bytes=payload.bytes.slice();
  const d=await atlasDecode(bytes);if(token!==atlas.token)return;
  for(let i=3,n=d.data.length;i<n;i+=4)d.data[i]=255; // base colour is shown opaque, like the lit 3D shader
  const c=document.createElement('canvas');c.width=d.width;c.height=d.height;c.getContext('2d').putImageData(new ImageData(d.data,d.width,d.height),0,0);
  atlas.source=c;atlas.width=d.width;atlas.height=d.height;atlas.codec=d.codec;atlas.origin=payload.origin;atlas.status='ready';atlas.fitScale=1;
  const hit=atlas.pendingHit;atlas.pendingHit=null;
  const view=opts.restore,cv=$('atlasCanvas');
  if(view&&view.hit===hit&&view.width===d.width&&view.height===d.height&&view.cw===cv.width&&view.ch===cv.height){
   atlas.hit=hit;atlas.zoom=view.zoom;atlas.fitScale=view.fitScale;atlas.ox=view.ox;atlas.oy=view.oy
  }else if(hit){atlas.hit=hit;atlasFocusHit(hit)}else atlasFit();
  atlasMessage('');atlasUI();atlasRender()
 }catch(e){
  if(token!==atlas.token)return;console.error('atlas decode',e);atlas.status='error';atlas.error=e&&e.message?e.message:String(e);atlasUI();atlasMessage('无法解码 2D 画布 · '+atlas.error);atlasRender()
 }
}
function atlasPick3D(hit){
 if(!atlas.enabled&&!current?.paint)return;
 const mesh=hit.object,a=mesh.material?.userData?.atlas;
 if(!a||!a.texKeys?.a){toast('此处没有底色贴图，无法定位到 2D 画布。');return}
 if(a.kind&&a.kind!=='lit'){toast('该部件使用线框或玻璃材质，没有可定位的底色涂装。');return}
 const key=a.texKeys.a;
 const uv=hit.uv,geo=mesh.geometry,uvAttr=geo.attributes.uv,index=geo.index;
 if(!uv||!uvAttr||hit.faceIndex==null){toast('该网格没有可用的 UV，无法定位到 2D 画布。');return}
 if(!atlas.enabled)atlasSetEnabled(true,key);
 if(!atlas.index.has(key)){toast('这张贴图不在 2D 画布索引中。');return}
 if(current?.paint){
  selectPreviewMap(a.texKeys);
  document.querySelector('#preview>aside').scrollTop=0
 }
 const i0=index?index.getX(hit.faceIndex*3):hit.faceIndex*3,i1=index?index.getX(hit.faceIndex*3+1):hit.faceIndex*3+1,i2=index?index.getX(hit.faceIndex*3+2):hit.faceIndex*3+2;
 const job={key,u:uv.x,v:uv.y,tri:[{u:uvAttr.getX(i0),v:uvAttr.getY(i0)},{u:uvAttr.getX(i1),v:uvAttr.getY(i1)},{u:uvAttr.getX(i2),v:uvAttr.getY(i2)}],meshName:mesh.name||stem(a.name||'mesh'),matName:mesh.material.name||'',group:atlas.groupByMesh.get(mesh)||'其他'};
 if(atlas.status==='ready'&&atlas.key===key){atlas.hit=job;atlasFocusHit(job);atlasUI();atlasRender()}
 else if(atlas.status==='loading'&&atlas.key===key){atlas.pendingHit=job;atlasUI()}
 else{if($('atlasPick').value!==key)$('atlasPick').value=key;atlasSelect(key,{hit:job})}
}
function atlasMiss3D(){if(atlas.enabled&&atlas.hit){atlas.hit=null;atlasUI();atlasRender()}}
function atlasExportPng(){
 if(atlas.status!=='ready'||!atlas.source)return;
 atlas.source.toBlob(blob=>{
  if(!blob){toast('导出 PNG 失败');return}
  const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=atlas.key.replace(/\.dds$/i,'.png');document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
  toast('已导出原尺寸 PNG · '+atlas.width+' × '+atlas.height)
 },'image/png')
}
function atlasSetEnabled(v,prefer=''){
 v=!!v;if(atlas.enabled===v)return;
 atlas.enabled=v;const toggle=$('atlasToggle');if(toggle)toggle.checked=v;document.body.classList.toggle('atlas-on',v);
 $('paintPane').hidden=!v;
 if(!v)atlasRelease();
 else{
  const pr=typeof current==='object'&&current?current:null;
  if(pr)resetAtlas(pr,prefer||pr.paint?.maps[pr.paint.selection||0]?.keys.a||atlas.lastKey);else{atlasUI();atlasRender()}
 }
 syncPreviewTools();
 requestAnimationFrame(()=>{resize();if(v){if(!atlasSyncSize()&&atlas.status==='ready')atlasRender()}})
}
function atlasSetPaneVisible(v){atlasSetEnabled(v)}
function atlasInit(){
 $('atlasToggle').addEventListener('change',e=>atlasSetEnabled(e.target.checked));
 $('atlasHide').onclick=()=>atlasSetEnabled(false);
 $('atlasPick').onchange=e=>atlasSelect(e.target.value);
 $('atlasFit').onclick=()=>atlasFit();
 $('atlasPng').onclick=()=>atlasExportPng();
 const cv=$('atlasCanvas');
 cv.addEventListener('dblclick',()=>{if(atlas.status==='ready')atlasFit()});
 cv.addEventListener('wheel',e=>{
  if(atlas.status!=='ready')return;e.preventDefault();
  const r=cv.getBoundingClientRect(),mx=(e.clientX-r.left)*cv.width/r.width,my=(e.clientY-r.top)*cv.height/r.height;
  const nz=Math.min(64,Math.max(1,atlas.zoom*Math.exp(-e.deltaY*.0015)));if(Math.abs(nz-atlas.zoom)<.0001)return;
  const k=nz/atlas.zoom;atlas.ox=mx-(mx-atlas.ox)*k;atlas.oy=my-(my-atlas.oy)*k;atlas.zoom=nz;atlasRender()
 },{passive:false});
 cv.addEventListener('pointerdown',e=>{if(atlas.status!=='ready'||e.button!==0)return;atlas.drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:atlas.ox,oy:atlas.oy};try{cv.setPointerCapture(e.pointerId)}catch(_){}cv.style.cursor='grabbing'});
 cv.addEventListener('pointermove',e=>{
  const r=cv.getBoundingClientRect(),px=(e.clientX-r.left)*cv.width/r.width,py=(e.clientY-r.top)*cv.height/r.height;
  if(atlas.drag&&e.pointerId===atlas.drag.id){const k=cv.width/r.width;atlas.ox=atlas.drag.ox+(e.clientX-atlas.drag.x)*k;atlas.oy=atlas.drag.oy+(e.clientY-atlas.drag.y)*k;atlasRender()}
  if(atlas.status==='ready'&&atlas.source){const s=atlas.fitScale*atlas.zoom,x=Math.floor((px-atlas.ox)/s),y=Math.floor((py-atlas.oy)/s);$('atlasCoords').textContent=x>=0&&y>=0&&x<atlas.width&&y<atlas.height?`源像素 ${x}, ${y}`:''}else $('atlasCoords').textContent=''
 });
 const release=e=>{if(atlas.drag&&e.pointerId===atlas.drag.id){atlas.drag=null;cv.style.cursor='';try{cv.releasePointerCapture(e.pointerId)}catch(_){}}};
 cv.addEventListener('pointerup',release);cv.addEventListener('pointercancel',release);
 cv.addEventListener('pointerleave',()=>{$('atlasCoords').textContent=''});
 if(typeof ResizeObserver!=='undefined'){atlasResizeObserver=new ResizeObserver(()=>atlasView.schedule());atlasResizeObserver.observe($('atlasWrap'))}
 atlasUI();if(atlas.enabled){atlasSyncSize();atlasRender()}
}
window.__harborAtlas=atlas;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',atlasInit);else atlasInit();
startup()
