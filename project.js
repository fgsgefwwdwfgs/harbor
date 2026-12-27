// Harbor painting projects. No persistent worker or texture buffers while browsing.
const paintDialog=$('paintProject');
const channels={
 a:['A · 底色','在这里绘制图案和颜色。组装时从底稿恢复原始 Alpha。'],
 ao:['AO · 遮蔽','环境遮蔽表现缝隙和背光处的阴影，通常保留原图。'],
 mg:['MG · 材质','红通道影响高光，绿通道的反射与压暗表现随材质变化。发光材质还读取蓝通道遮罩。'],
 n:['N · 法线','用方向信息模拟铆钉、接缝和凹凸。普通换色不需要改动。']
};
let paintFolder=null,paintRole='a',paintState={},paintRunning=false,paintWorker=null;
const tokenHex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const psName=key=>key.replace(/\.dds$/i,'.psd');
function paintShipFromZip(a){
 const n=a.length;
 for(let i=n-22;i>=Math.max(0,n-550);i--){
  if(a[i]!==80||a[i+1]!==75||a[i+2]!==5||a[i+3]!==6||i+22+a[i+20]+256*a[i+21]!==n)continue;
  const note=decoder.decode(a.subarray(i+22));
  if(/^Harbor33:[\w.-]{1,128}$/.test(note))return note.slice(9);
  break
 }
 return ''
}
async function projectCall(path,body,raw=false){
 const r=await fetch('project/'+path.split('/').map(encodeURIComponent).join('/'),{
  method:'POST',headers:{'X-Harbor':'project'},body:body||''});
 if(!r.ok)throw Error((await r.json()).error||'本地工程服务异常。');
 return raw?new Uint8Array(await r.arrayBuffer()):r.json()
}
// Folder slots are local to this run. Never trust a path from project.json.
const projectOp=(p,op,file='',body,raw=false)=>projectCall(
 p.folder.slot+'/'+op+'/'+p.id+(file?'/'+file:''),body,raw);
const projectBytes=(p,file)=>projectOp(p,'read',file,null,true);
const putProject=(p,file,b)=>projectOp(p,'write',file,b);
function paintTask(bytes,role,psd,levels){
 if(!paintWorker){
  const url=URL.createObjectURL(new Blob([$('paintSource').textContent],{type:'text/javascript'}));
  paintWorker=new Worker(url);URL.revokeObjectURL(url)
 }
 return new Promise((resolve,reject)=>{
  paintWorker.onmessage=({data:r})=>r.error?reject(Error(r.error)):resolve(r.files);
  paintWorker.onerror=e=>reject(Error(e.message||'贴图处理线程异常。'));
  paintWorker.postMessage({bytes,role,psd,levels},psd?[bytes.buffer,psd.buffer]:[bytes.buffer])
 })
}
function paintMessage(msg,failed=false){
 const box=$(paintDialog.open?'projectStatus':'psStatus');
 box.textContent=msg;box.classList.toggle('failed',failed);
 if(failed&&!paintDialog.open)toast(msg)
}
function paintStep(text,i,total){
 const p=$('paintProgress');p.hidden=false;p.max=total;p.value=i;paintMessage((i+1)+' / '+total+'　'+text)
}
async function runPaint(fn){
 if(paintRunning||busy)return;
 paintRunning=true;
 const inline=!paintDialog.open;
 if(inline){
  document.querySelector('header').inert=$('preview').inert=true;
  $('psStatus').textContent='';syncPreviewTools()
 }
 const controls=[...paintDialog.querySelectorAll('button,select,input,textarea')];
 controls.forEach(b=>b.disabled=true);
 try{await fn()}catch(e){paintMessage(e.message||String(e),true)}
 finally{
  if(paintWorker)paintWorker.terminate();paintWorker=null;
  $('paintProgress').hidden=true;paintRunning=false;
  if(inline)document.querySelector('header').inert=$('preview').inert=false;
  controls.forEach(b=>b.disabled=false);paintControls();syncPreviewTools()
 }
}
function sceneMaps(pr){
 const result=new Map();
 for(const [group,g] of pr.groups)g.traverse(o=>{
  const info=o.material?.userData?.atlas,k=info?.texKeys;
  if(info?.kind!=='lit'||!k.a)return;
  const signature=JSON.stringify(k);
  if(!result.has(signature))result.set(signature,{group,keys:{...k}})
 });
 return [...result.values()].sort((a,b)=>Number(/_hull_a\.dds$/i.test(b.keys.a))-Number(/_hull_a\.dds$/i.test(a.keys.a)))
}
function folderEdited(){
 return $('paintDir').value!==(paintFolder?.root||'')
}
function folderControls(){
 const edited=folderEdited();
 $('applyPaintDir').hidden=!edited;
 $('reopen').disabled=paintRunning||edited||!paintFolder||!$('recent').value;
 $('createPaint').disabled=paintRunning||!current||busy||!$('paintDir').value.trim();
 $('dirHint').textContent=edited?'按回车应用路径并更新工程列表。创建时也会使用填写的位置。':
  current?.paint?'切换文件夹只更新列表，当前工程仍保存在原处。':'新工程会在此处创建独立子文件夹。下方列出此处已有的工程。'
}
function paintControls(){
 const project=current?.paint;
 $('createForm').hidden=!!project;$('editForm').hidden=!project;
 folderControls();
 $('projectShip').textContent=current?current.label+'  /  '+current.code:'请先从游戏舰库选择舰船或导入涂装 ZIP';
 $('projectKind').textContent=project?project.id:(current?.archive?'单舰 PnFMods · 保留完整底包':'游戏舰库 · 按原始资源路径替换贴图');
 $('activeLocation').hidden=!project||project.folder.slot===paintFolder?.slot;
 $('activeLocation').textContent=project?'当前工程位置　'+project.folder.root:'';
 if(project)renderChannel()
}
function renderChannel(){
 const p=current.paint,map=p.maps[Number($('paintMap').value)||0];
 if(!map)return;
 const bar=$('channelBar');bar.replaceChildren();
 for(const [role,[title]] of Object.entries(channels)){
  const b=document.createElement('button');b.textContent=title;b.classList.toggle('active',role===paintRole);
  b.disabled=paintRunning||!map.keys[role]||!p.files[map.keys[role]];
  b.onclick=()=>{paintRole=role;renderChannel()};bar.append(b)
 }
 const key=map.keys[paintRole],f=p.files[key],state=key&&paintState[psName(key)];
 $('channelHelp').textContent=channels[paintRole][1];
 $('launchPS').disabled=!f||paintRunning;
 $('launchPS').textContent=state?'编辑 PSD':'生成并编辑 PSD';
 const source=f?.fallback||f?.levels[0];
 $('paintFile').textContent=f?psName(key)+'　'+source.width+' × '+source.height+'　'+(state==='edited'?'已修改':state?'原始':'按需生成'):'此通道没有可编辑的原图。';
 if(f?.fallback)$('channelHelp').textContent+=' 高精度源使用特殊封装，PSD 取可读层。修改此图会放大生成高级别，未修改时仍使用游戏原图。';
 $('paintPolicy').textContent=p.zip?'保留底包的模型、配置与脚本。请只使用可信底包，Harbor 不执行包内脚本。':'仅发布改过的贴图。共享武器贴图可能影响其他舰船，游戏内迷彩也可能覆盖底色。'
}
async function browseProjects(op,value){
 const {ids,root,slot,remembered,cancelled}=await projectCall(op,value);
 if(cancelled)return;
 paintFolder={root,slot};
 $('paintDir').value=$('paintDir').title=root;
 $('recent').replaceChildren(...(ids.length?ids:['']).map(id=>new Option(id||'此处暂无工程',id)));
 const p=current?.paint;
 if(p?.folder.slot===slot)$('recent').value=p.id;
 paintMessage(remembered?'':'已切换文件夹。程序目录无法写入，下次启动请重新选择。',!remembered)
}
async function applyPaintDir(){
 const path=$('paintDir').value.trim();
 check(path.replaceAll('"','').trim(),'请填写完整路径，或点击「恢复默认位置」。');
 await browseProjects('select',path)
}
async function populateProject(){
 const p=current?.paint;
 $('openBuild').hidden=!p?.published;$('showShip').hidden=!p;
 if(!p)$('paintName').value=current?.code||'';
 const folder=paintFolder?.root||'';
 $('paintDir').value=folder;
 $('recent').replaceChildren();
 await browseProjects('list',folder);
 if(!p)return;
 p.lastBuild=(await projectOp(p,'latest')).batch;
 $('openBuild').hidden=!p.lastBuild;
 paintState=await projectOp(p,'status');
 const pick=typeof atlasCurrentKey==='function'?atlasCurrentKey():'';
 const select=$('paintMap');select.replaceChildren();
 for(const [i,m] of p.maps.entries())select.add(new Option(m.group+'　/　'+m.keys.a,i));
 const idx=p.maps[p.selection]?.keys.a===pick?p.selection:p.maps.findIndex(m=>m.keys.a===pick);
 select.selectedIndex=idx>=0?idx:(p.selection||0);paintRole='a';
 const count=Object.values(paintState).filter(x=>x==='edited').length;
 paintMessage(count+' 张 PSD 已修改'+(p.published?'　·　'+p.published:''))
}
function projectHeader(bytes,key){
 check(bytes.length>=128,key+' 文件不完整。');
 const v=bytesView(bytes),width=v.getUint32(16,true),height=v.getUint32(12,true);
 check(v.getUint32(0,true)===0x20534444&&width&&height&&width*height<=33554432,key+' DDS 头不支持。');
 return {width,height,key}
}
async function expandPSD(p,key,source){
 const f=p.files[key];check(f,'未找到对应的工程底稿。');
 const bytes=source||await projectBytes(p,'Base/'+key);
 const [result]=await paintTask(bytes,f.role);
 await putProject(p,'PS/'+psName(key),result.bytes);
 paintState[psName(key)]='original'
}
async function createProject(){
 const pr=current;check(pr&&!pr.paint,'请先载入原始整舰。');
 const name=$('paintName').value.trim();
 check(/^[a-zA-Z0-9_\u4e00-\u9fff-]{1,50}$/.test(name),'工程名称限 1–50 个汉字、字母、数字、下划线或短横线。');
 const maps=sceneMaps(pr),zip=!!pr.archive;
 check(maps.length,'未找到可编辑的底色。');
 if(zip)check(pr.sourceFiles.some(f=>/\/?PnFMods\/.+\.geometry$/i.test(f.name)),'此 ZIP 缺少 PnFMods 模型。请从游戏舰库选择同舰新建。');
 if(folderEdited()||!paintFolder)await applyPaintDir();
 const p={schema:1,id:name+'-'+tokenHex(4),ship:pr.code,build:buildID,zip,maps,files:{},edits:[],folder:paintFolder};
 const tasks=new Map();
 for(const m of maps)for(const [role,key] of Object.entries(m.keys)){
  if(zip&&pr.texOrigin.get(key)!=='mod')continue;
  if(!tasks.has(key))tasks.set(key,role)
 }
 check(tasks.size>0,'此舰没有可用的原始贴图。');
 const location=await projectOp(p,'create');paintState={};
 if(zip){paintMessage('保存原始 ZIP…');await putProject(p,'source.zip',pr.archive)}
 const skipped=[];let i=0,lowCount=0;
 for(const [key,role] of tasks){
  paintStep(key,i++,tasks.size);
  try{
   let bytes,fallback=null;const levels=[];
   if(zip){
    const sources=pr.sourceFiles.filter(f=>!f.game&&lower(f.name)===key);
    check(sources.length,'底包中没有此原图');
    bytes=await sources[0].get();
    for(const copy of sources.slice(1)){
     const other=await copy.get();
     check(other.length===bytes.length&&other.every((v,j)=>v===bytes[j]),'存在内容不同的同名贴图，无法确定要编辑的文件')
    }
    levels.push(projectHeader(bytes,key))
   }else{
    for(const ext of ['dd0','dd1','dd2','dds']){
     const file=key.replace(/dds$/i,ext),row=library.get(file);if(!row)continue;
     const raw=await gameAsset(row),h=projectHeader(raw,file);levels.push(h);
     if(!bytes){
      // Some Lesta high normal maps carry a second packed block stream
      // instead of plain BC7. Never present those bytes as normal BC7 pixels.
      const view=bytesView(raw);
      const packed=role==='n'&&raw.length>=196&&view.getUint32(84,true)===0x30315844&&
       view.getUint32(128,true)===98&&view.getUint32(148,true)===1980&&ext!=='dds';
      if(packed){await putProject(p,'Base/'+file,raw);continue}
      bytes=raw;
      if(levels.length>1){fallback=h;lowCount++}
     }
    }
    check(bytes&&levels.at(-1).key===key,'本机资源缺少 DDS');
   }
   await putProject(p,'Base/'+key,bytes);p.files[key]={role,levels,fallback};
   if(role==='a'||$('fullPSD').checked)await expandPSD(p,key,bytes.buffer===pr.archive?.buffer?bytes.slice():bytes)
  }catch(e){
   if(role==='a'||/空间|磁盘|访问|fetch|network/i.test(e.message))throw Error(key+' · '+e.message);
   delete p.files[key];skipped.push(key+' · '+e.message)
  }
 }
 p.maps=p.maps.filter(m=>p.files[m.keys.a]);check(p.maps.length,'没有可用的工程底色。');
 p.skipped=skipped;
 const {folder,...metadata}=p;
 await putProject(p,'project.json',JSON.stringify(metadata,null,2));
 pr.paint=p;await populateProject();
 paintMessage('已创建 '+Object.keys(paintState).length+' 张 PSD，保留 '+Object.keys(p.files).length+' 张底稿。\n'+location.path+(lowCount?'\n'+lowCount+' 张特殊法线采用可读层，未修改时保留游戏原图。':'')+(skipped.length?'\n跳过辅助贴图：'+skipped.join('、'):''))
}
async function restoreProject(){
 const id=$('recent').value,p=JSON.parse(decoder.decode(await projectBytes({id,folder:paintFolder},'project.json')));
 check(p.schema===1&&p.id===id&&p.maps?.length,'无法识别此 Harbor 涂装工程。');
 p.folder=paintFolder;
 paintMessage('正在重新载入整舰与 PS 文件…');
 await refreshProject(p,false,true);await populateProject();
 paintMessage('已载入 '+id+'，应用 '+current.paint.edits.length+' 张修改。')
}
async function refreshProject(p,publish,reopen=false){
 if(!p.zip)check(p.build===buildID,'游戏资源版本不同，请在舰库选择 '+p.build+'。');
 const states=await projectOp(p,'status');
 for(const key of Object.keys(p.files))if(p.files[key].role==='a')check(states[psName(key)],'缺少底色 PSD，请恢复原名称：'+psName(key));
 const changes=Object.keys(p.files).filter(k=>states[psName(k)]==='edited');
 if(publish)check(changes.length,'未发现已修改的 PSD。请先在 PS 中保存原文件。');
 const batch=tokenHex(6),edits=[];
 for(const [i,key] of changes.entries()){
  paintStep('编码 '+key,i,changes.length);
  const f=p.files[key];
  try{
   const bytes=await projectBytes(p,'Base/'+key),psd=await projectBytes(p,'PS/'+psName(key));
   const files=await paintTask(bytes,f.role,psd,f.levels);
   for(const item of files)await putProject(p,'Preview/'+batch+'/'+item.key,item.bytes);
   edits.push({key,file:files[0].key})
  }catch(e){throw Error(psName(key)+' · '+e.message)}
 }
 const selection=paintDialog.open?Number($('paintMap').value):p.selection;
 const next={...p,batch,edits,selection:reopen?0:selection||0,published:null};
 let src=p.ship,filename=p.ship;
 if(p.zip){
  filename='source.zip';
  if(!reopen)src=current.sourceArgs[0];
  else src=new File([await projectBytes(p,filename)],filename,{type:'application/zip'})
 }
 paintMessage('正在装配三维预览…');
 await loadScene(src,filename,!p.zip,!reopen,next);
 check(current?.paint===next,'整舰回读失败，请检查工程和游戏资源。');
 for(const {key} of edits)check(current.texOrigin.get(key)==='mod','修改未应用到当前模型：'+key);
 paintState=states;$('openBuild').hidden=true;
 if(publish){
  paintMessage('正在组装并回读压缩包…');
  const r=await projectOp(p,'publish',batch+'/'+(p.zip?'zip':p.build));
  next.published=r.path;next.lastBuild=batch;$('openBuild').hidden=false;
  paintMessage('已生成 res_mods 和 Harbor.zip，修改 '+edits.length+' 张贴图。\n'+r.path)
 }else if(!reopen){
  if(paintDialog.open)paintDialog.close();
  const msg=edits.length?'已载入 '+edits.length+' 张 PS 修改':'已刷新 · 未发现已保存的修改';
  paintMessage(msg);toast(msg)
 }
}
$('projectBtn').onclick=()=>{
 if(busy)return toast('请等整舰加载完成。');
 paintDialog.showModal();runPaint(populateProject)
};
paintDialog.oncancel=e=>{if(paintRunning)e.preventDefault()};
$('projectClose').onclick=$('showShip').onclick=()=>paintDialog.close();
$('paintDir').oninput=folderControls;
$('paintDir').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();runPaint(applyPaintDir)}};
$('applyPaintDir').onclick=()=>runPaint(applyPaintDir);
$('choosePaintDir').onclick=()=>runPaint(()=>browseProjects('choose',$('paintDir').value.trim()));
$('defaultPaintDir').onclick=()=>runPaint(()=>browseProjects('select',''));
$('createPaint').onclick=()=>runPaint(createProject);
$('reopen').onclick=()=>runPaint(restoreProject);
$('paintMap').onchange=()=>{current.paint.selection=Number($('paintMap').value);paintRole='a';renderChannel()};
$('launchPS').onclick=()=>runPaint(async()=>{
 const p=current.paint,key=p.maps[Number($('paintMap').value)].keys[paintRole];
 if(!paintState[psName(key)]){paintMessage('正在生成 PSD…');await expandPSD(p,key)}
 const r=await projectOp(p,'edit',psName(key));paintMessage('已交给 PSD 默认应用打开。\n'+r.path)
});
$('openProject').onclick=()=>runPaint(()=>projectOp(current.paint,'folder'));
$('openBuild').onclick=()=>runPaint(()=>projectOp(current.paint,'folder',current.paint.lastBuild));
$('reloadPaint').onclick=()=>runPaint(()=>refreshProject(current.paint,false));
$('buildPaint').onclick=()=>runPaint(()=>refreshProject(current.paint,true));

// Keep the PSD target bound to the live material, never to a stale dialog.
let previewProject='',previewKey='';
function selectPreviewMap(keys){
 const p=current.paint;
 const i=p.maps.findIndex(m=>Object.keys(channels).every(r=>m.keys[r]===keys[r]));
 p.selection=i>=0?i:p.maps.findIndex(m=>m.keys.a===keys.a);
 $('psStatus').textContent=''
}
function activePreviewMap(){
 const p=current?.paint;if(!p)return null;
 const key=atlas.enabled&&atlas.pr===current?atlas.key:'';
 let index=p.selection??0;
 if(key&&p.maps[index]?.keys.a!==key)index=p.maps.findIndex(m=>m.keys.a===key);
 if(index<0)return null;
 p.selection=index;
 return p.maps[index]
}
function syncPreviewTools(){
 const p=current?.paint,isProject=!!p,locked=busy||paintRunning;
 $('quickRefresh').hidden=!p;$('quickRefresh').disabled=locked;
 $('psTools').hidden=!p&&!(current&&atlas.enabled);
 $('psActions').hidden=!p;$('connectProject').hidden=isProject;
 $('connectProject').disabled=locked;
 document.body.classList.toggle('has-project',isProject);
 $('stage').querySelector('.browse-hint').textContent=p?'　单击舰体查看图纸':'　开启 2D 画布可精确定位';
 const map=activePreviewMap(),selected=map?.keys.a||'';
 if(previewProject!==(p?.id||'')||previewKey!==selected){
  previewProject=p?.id||'';previewKey=selected;
  $('psStatus').textContent=''
 }
 $('psGroup').textContent=map?.group||'';
 if(!p)return;
 const rows=$('psActions').children;
 for(const row of rows){
  const role=row.dataset.role,key=map?.keys[role],file=p.files[key];
  const name=key?psName(key):'',state=file&&paintState[name],src=file?.fallback||file?.levels[0];
  const pending=file&&!state,unavailable=!file||pending&&role==='a';
  row.classList.toggle('unavailable',!!unavailable);
  row.querySelector('.psSize').textContent=src?src.width+' × '+src.height:'';
  row.querySelector('.psFilename').textContent=file?name:key?'工程未收录此贴图':'无对应文件';
  const info=!file?'':pending?(unavailable?'缺失':'待生成'):state==='edited'?'已修改':file.fallback?'低分辨率':'';
  row.querySelector('.psState').textContent=info;
  for(const b of row.querySelectorAll('button')){
   b.disabled=locked||unavailable;
   const action=b.dataset.action==='reveal'?'在文件资源管理器中定位':'编辑';
   b.title=unavailable?'没有可用的 PSD':(pending?'生成并':'')+action+' '+name;
   b.setAttribute('aria-label',channels[role][0]+' · '+b.title)
  }
 }
}
for(const [role,[title,help]] of Object.entries(channels)){
 const row=document.createElement('div');row.dataset.role=role;row.className='psFile';
 row.innerHTML='<div class="psLine"><strong></strong><span class="psSize"></span><span class="psState"></span><button data-action="reveal">定位</button><button data-action="edit">编辑</button></div><div class="psFilename"></div>';
 const label=row.querySelector('strong');label.textContent=title.replace(' · ',' ');label.title=help;
 for(const b of row.querySelectorAll('button'))b.onclick=()=>runPaint(()=>accessPreviewPSD(b.dataset.action,role));
 $('psActions').append(row)
}
async function accessPreviewPSD(action,role){
 const p=current.paint,key=activePreviewMap()?.keys[role];
 check(key&&p.files[key],'请先定位工程贴图。');
 const name=psName(key);
 if(!paintState[name]){
  check(role!=='a','未找到底色工作文件：'+name);
  paintMessage('正在生成 '+name+'…');await expandPSD(p,key)
 }
 await projectOp(p,action,name);
 paintMessage(action==='reveal'?'已请求资源管理器选中此文件':'已交给 PSD 默认应用打开')
}
$('connectProject').onclick=()=>$('projectBtn').click();
$('quickRefresh').onclick=()=>runPaint(async()=>{
 document.querySelector('#preview>aside').scrollTop=0;
 paintMessage('正在检查已保存的 PSD…');
 await refreshProject(current.paint,false)
});
