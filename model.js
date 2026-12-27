function idOf(str){
 let h=0,k=0, i=0;
 const rot=(x,n)=>x<<n|x>>>(32-n), mix=k=>Math.imul(rot(Math.imul(k,0xcc9e2d51),15),0x1b873593);
 for(;i<str.length;i++){
  k|=str.charCodeAt(i)<<((i%4)*8);
  if(i%4===3){h=Math.imul(rot(h^mix(k),13),5)+0xe6546b64;k=0}
 }
 h^=mix(k)^i;h=Math.imul(h^h>>>16,0x85ebca6b);h=Math.imul(h^h>>>13,0xc2b2ae35);return (h^h>>>16)>>>0
}
// Harbor • ZIP and game archive readers
const T=THREE, $=id=>document.getElementById(id), decoder=new TextDecoder(), sleepFrame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
const base=p=>p.trim().split(/[\\/]/).pop(), stem=p=>base(p).replace(/\.[^\.]+$/,''), lower=p=>base(p).toLowerCase();
function zipRead(a,background=false){
 const [u,w]=binary(a);let end=a.length-22;
 while(end>=Math.max(0,a.length-65557)&&u(end)!==0x06054b50)end--;
 check(end>=0&&u(end)===0x06054b50,'无法读取 ZIP 目录，请使用普通 ZIP 压缩包。');
 let p=u(end+16),total=0,files=[];
 for(let i=0;i<w(end+10);i++){
  check(u(p)===0x02014b50,'ZIP 文件目录损坏或为 ZIP64。');
  const n=w(p+28),name=decoder.decode(a.subarray(p+46,p+46+n)).replace(/\\/g,'/'),method=w(p+10),c=u(p+20),r=u(p+24),offset=u(p+42),flags=w(p+8),expected=u(p+16);
  p+=46+n+w(p+30)+w(p+32);
  if(!/\.(geometry|mfm|visual|dd[s012])$/i.test(name)||/\/lods\/|_lod\d+\./i.test(name))continue;
  check(!(flags&1)&&[0,8].includes(method),'请先去除 ZIP 密码，使用存储或 Deflate 格式。');
  check(r<210*1024*1024&&(total+=r)<1600*1024*1024&&files.length<10000,'模型包过大，请分舰船导入。');
  check(u(offset)===0x04034b50,'ZIP 数据损坏。');
  const start=offset+30+w(offset+26)+w(offset+28);
  files.push({name,get(){
   if(background&&r>=262144)return readInBackground({zip:[a.slice(start,start+c),method,r,expected,base(name)]});
   return inflateEntry(a.subarray(start,start+c),method,r,expected,base(name))
  }})
 }
 check(files.length,'未发现 .geometry 或 .dds 文件。请导入包含 PnFMods 模型或舰体 DDS 贴图的 ZIP。');return files
}
let catalog=null,library=new Map(),setNames=[],prototypeStrings=null;
let readerWorker,readerTimer,requestId=0;
const pendingReads=new Map();
function releaseReader(reason='已切换资源库'){
 clearTimeout(readerTimer);
 readerWorker?.terminate();readerWorker=null;
 for(const p of pendingReads.values())p.reject(Error(reason));
 pendingReads.clear()
}
function idleReader(){
 clearTimeout(readerTimer);
 if(readerWorker&&!pendingReads.size&&!busy)readerTimer=setTimeout(releaseReader,30000)
}
function readInBackground(data){
 clearTimeout(readerTimer);
 if(!readerWorker){
  const url=URL.createObjectURL(new Blob([$('readerSource').textContent],{type:'text/javascript'}));
  try{readerWorker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  readerWorker.onmessage=({data:{id,value,error}})=>{
   const p=pendingReads.get(id);if(!p)return;
   pendingReads.delete(id);if(error)p.reject(Error(error));else p.resolve(value);
   idleReader()
  };
  readerWorker.onerror=e=>releaseReader(e.message||'后台读取游戏资源失败')
 }
 return new Promise((resolve,reject)=>{
  const id=++requestId;
  pendingReads.set(id,{resolve,reject});
  readerWorker.postMessage({id,root:location.href,...data},data.zip?[data.zip[0].buffer]:[])
 })
}
const gameAsset=row=>readInBackground({row});
async function gameStrings(ship,files){
 prototypeStrings=null;
 const row=library.get('assets.bin');if(!row)return;
 const names=files.filter(f=>f.game&&/\.geometry$/i.test(f.name)).map(f=>stem(f.name)+'.visual');
 const {visuals,skeletons,materials}=await readInBackground({row,ship,names});
 prototypeStrings={
  skeleton:name=>skeletons.get(name.toLowerCase()),
  visual:name=>visuals.get(name.toLowerCase()),
  material:name=>materials.get(name)
 }
}
// Lesta visual 的 render-set 表在 assets.bin 的原型库里（不是 .visual 文件）。
// 解析成功但 sets 为空（舰体主 visual 只作索引）返回空数组；找不到返回 null。
function gameVisual(name){
 const db=prototypeStrings;if(!db||typeof db.visual!=='function')return null;
 try{const v=db.visual(name);return Array.isArray(v?.sets)?v.sets:null}catch(e){return null}
}
function gameMaterial(name){
 const db=prototypeStrings;if(!db||typeof db.material!=='function')return null;
 try{return db.material(name)}catch(e){return null}
}
const isSection=n=>/_(Bow|MidFront|MidBack|Stern|Midship|Middle|Hull)\.geometry$/i.test(n);
const shipName=n=>stem(n).replace(/_(Bow|MidFront|MidBack|Stern|Midship|Middle|Hull)$/i,'');
async function gameList(){
 if(catalog)return;
 check(location.protocol==='http:','请通过 Harbor Viewer 桌面程序打开游戏资源库。');
 let rows=await (await fetch('catalog')).json();
 check(rows.length,'当前游戏目录未找到受支持的车辆资源，请在「游戏舰库」重新选择模型版本文件夹。');
 const index=new Map(),ships=new Set();
 for(const row of rows){
  const key=lower(row[0]),prefix=key.split('_',1)[0].split('.',1)[0];
  library.set(key,row);
  if(isSection(key))ships.add(shipName(row[0]));
  if(!index.has(prefix))index.set(prefix,[]);
  index.get(prefix).push(row)
 }
 setNames=[...ships].sort();catalog=index
}
async function includeBase(files,ship){
 await gameList();
 let names=new Set(files.map(f=>lower(f.name).replace(/\.dd\d$/,'.dds'))),f=ship.toLowerCase();
  const spec=typeof HARBOR_MOUNT_SPECS!=='undefined'?HARBOR_MOUNT_SPECS?.[ship]||{}:{};
  const mountStems=new Set(Object.values(spec.mounts||{}).map(v=>stem(v.model||'' ).toLowerCase()).filter(Boolean));
  const prefixes=new Set([f,...mountStems].map(n=>n.split('_',1)[0]));
  let add=[...prefixes].flatMap(p=>catalog.get(p)||[]).filter(([s])=>{
    const n=s.toLowerCase();
      const fileStem=stem(s).toLowerCase();
      let mountFile=false;
      for(const x of mountStems)if(fileStem===x||fileStem.startsWith(x+'_')){mountFile=true;break}
     if(!(n.startsWith(f+'_')||n===f+'.geometry'||mountFile)||/_lod\d+\./i.test(n))return false;
     return mountFile||isSection(s)||n===f+'.geometry'||/_(a|ao|n|mg)\.dd[s012]$/i.test(s)||/\.(visual|mfm|model|primitives)$/i.test(s);
  }).sort((a,b)=>a[0].localeCompare(b[0]));
 for(const row of add){
  let s=row[0],k=lower(s).replace(/\.dd\d$/,'.dds');
   if(names.has(k)||/\.dd[12]$/i.test(s)||/_lod\d+\./i.test(s)||(/_(n|mg|ao)\.dd0$/i.test(s)&&library.has(k)))continue;
  names.add(k);files.push({name:'game/'+s,game:true,get:()=>gameAsset(row)})
 }
 return files
}
// Engine geometry. Map by the identifiers in .visual, not by ordering in the buffers.
const halves=new Float32Array(65536);
for(let i=0;i<65536;i++){let e=i>>10&31,m=i&1023;halves[i]=(i>>15?-1:1)*(e===31?0:e?Math.pow(2,e-15)*(1+m/1024):m/16777216)}
function geometryReader(data){
 const [u,w]=binary(data),buffers=new Map();
 check(u(0)<128&&u(4)<128&&u(8)<20000&&u(12)<20000,'几何体表无效。');
 function buffer(v,id){
  let key=(v?'v':'i')+id;if(buffers.has(key))return buffers.get(key);
  const p=u(v?40:48)+id*(v?32:16),start=p+u(p),len=u(p+(v?24:8)),stride=w(p+(v?28:14));
  check(start+len<=data.length&&(v?stride>=20&&stride<=128&&stride%4===0:[2,4].includes(stride)),'顶点或索引格式不受支持。');
  let raw;
  if(u(start)===0x44434e45){
   let count=u(start+4);check(count*stride<=220*1024*1024,'几何体数据过大。');
   raw=new Uint8Array(count*stride);
   MeshoptDecoder[v?'decodeVertexBuffer':'decodeIndexBuffer'](raw,count,stride,data.subarray(start+8,start+len))
  }else raw=data.slice(start,start+len);
  let b={raw,stride,view:bytesView(raw)};buffers.set(key,b);return b
 }
 function table(v){
  let r=new Map();for(let i=0;i<u(v?8:12);i++){
   let p=u(v?24:32)+16*i;r.set(u(p),{id:w(p+4),start:u(p+8),count:u(p+12)})
  }return r
 }
 const vs=table(true),is=table(false);
 function read(va,ia){
  const v=vs.get(va),ind=is.get(ia);if(!v||!ind)return null;
  const {raw,stride,view}=buffer(true,v.id),ib=buffer(false,ind.id),n=v.count;
  check((v.start+n)*stride<=raw.length&&(ind.start+ind.count)*ib.stride<=ib.raw.length&&n<=4800000&&ind.count%3===0,'模型切片无效。');
  let pos=new Float32Array(n*3),norm=new Float32Array(n*3),uv=new Float32Array(n*2);
  for(let i=0,p=v.start*stride;i<n;i++,p+=stride){
   for(let k=0;k<3;k++){
    let x=view.getFloat32(p+4*k,true);if(!(Math.abs(x)<10000))throw Error('顶点坐标异常。');
    pos[i*3+k]=x;norm[i*3+k]=raw[p+12+k]/127-1
   }
   uv[2*i]=.5+halves[view.getUint16(p+16,true)];
   uv[2*i+1]=.5+halves[view.getUint16(p+18,true)]
  }
  const C=ib.stride===4?Uint32Array:Uint16Array,idx=new C(ib.raw.buffer,ib.raw.byteOffset+ind.start*ib.stride,ind.count).slice();
  for(let k=0;k<idx.length;k++)if(idx[k]>=n)throw Error('索引越界。');
  let g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('normal',new T.BufferAttribute(norm,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(new T.BufferAttribute(idx,1));g.computeBoundingBox();return g
 }
 return {read,vs,is}
}
function parseXML(data){
 check(data.length<5000000,'XML 文件过大');
 let s=decoder.decode(data).replace(/^\uFEFF/,'').trim();
 check(!/<!DOCTYPE/i.test(s),'不支持带 DTD 的 XML。');
 // Numeric PnFMods material filenames are also used as XML root names.
 // Change only a matched wrapper, leaving properties and malformed XML intact.
 const wrapper=/^<(\d+\.mfm)>/i.exec(s);
 if(wrapper&&s.endsWith('</'+wrapper[1]+'>')){
  s='<material>'+s.slice(wrapper[0].length,-wrapper[1].length-3)+'</material>'
 }
 let xml=new DOMParser().parseFromString(s,'application/xml');
 check(!xml.querySelector('parsererror'),'无法读取模型 XML。');return xml
}
const tag=(e,s)=>e.querySelector(s)?.textContent.trim()||'';
function validTransform(mat){
 const determinant=mat.determinant();
 return Number.isFinite(determinant)&&Math.abs(determinant)>=1e-12
}
function fromVisual(xml){
 // A mod can replace a complete hull by collapsing the original rigid
 // nodes. Keep the render sets so we don't fall back to auto-discovery.
 const disabled=new Set();
 visitVisualNodes(xml,(name,mat)=>{if(name&&!validTransform(mat))disabled.add(name)});
 return [...xml.querySelectorAll('renderSet geometry')].map(e=>{
  const nodes=e.parentElement.querySelectorAll(':scope > node');
  const hidden=nodes.length===1&&disabled.has(nodes[0].textContent.trim());
  return {hidden,label:tag(e,'vertices').split('.')[0],mat:tag(e,'mfm'),
   v:idOf(tag(e,'vertices')),i:idOf(tag(e,'primitive'))}
 })
}
async function gameParts(file,geo){
  const s=stem(file),suf=s.split('_').pop(),h=shipName(file);
  if(prototypeStrings){
   const matches=[];
   for(const [v,vertex] of await readInBackground({ids:[...geo.vs.keys()]})){
    if(!vertex.endsWith('.vertices'))continue;
    const label=vertex.slice(0,-9),i=idOf(label+'.indices');
    if(geo.is.has(i))matches.push({label,v,i,mat:h+(/Deck/i.test(label)?'_DeckHouse':'_Hull')+'.mfm'})
   }
   const lod=label=>Number(label.match(/_lod(\d+)/i)?.[1]||0);
   const best=new Map();
   for(const set of matches){
    const key=set.label.replace(/_lod\d+/ig,'');
    if(!best.has(key)||lod(set.label)<lod(best.get(key).label))best.set(key,set)
   }
   if(best.size)return [...best.values()]
  }
 let names=[suf,'Full','Hull','Root','Turret',s];
 for(let n of ['', '_DeckHouse','_Rudder_1','_Rudder_2','_Rudder_3','_Rudder_4','_Net','_glass','_wire','_wire_flagfal','_Deck','_Hull']){
  names.push(suf+n);
  for(let b of ['Bow','Stern','MidFront','MidBack','Midship'])names.push(suf+'_patch_'+b+n)
 }
  let sets=[];
 for(let n of new Set(names)){
  let label=n+'Shape',v=idOf(label+'.vertices'),i=idOf(label+'.indices');
  if(geo.vs.has(v)&&geo.is.has(i))sets.push({label,v,i,mat:h+(/Deck/i.test(n)?'_DeckHouse':'_Hull')+'.mfm'})
 }
  if(!sets.length)sets.push({label:s,mat:h+'_Hull.mfm',v:[...geo.vs.keys()][0],i:[...geo.is.keys()][0]});
 return sets
}
function visitVisualNodes(xml,callback){
 function visit(node,par){
  const name=tag(node,':scope > identifier'),mat=new T.Matrix4();
  for(let j=0;j<4;j++){
   let row=tag(node,':scope > transform > row'+j).split(/\s+/).map(Number);
   if(row.length>=3)for(let i=0;i<3;i++)mat.elements[j*4+i]=row[i];
  }
  mat.premultiply(par);
  callback(name,mat);
  for(const child of node.children)if(child.tagName==='node')visit(child,mat)
 }
 for(let n of xml.documentElement.children)if(n.tagName==='node')visit(n,new T.Matrix4());
}
function hardpoints(xml){
 const out=[];
 visitVisualNodes(xml,(name,mat)=>{
  const r=name.match(/^HP_([A-Z]{1,5})_(\d+)$/);
  if(r)out.push({name,prefix:r[1],num:+r[2],mat})
 });
 return out
}
// DXT fallbacks for GPUs without S3TC. BC7 uses a separate decoder.
function decodeDXT(d,w,h,mode){
 const result=new Uint8Array(w*h*4),rgb=new Uint8Array(16),al=new Uint8Array(8),dv=bytesView(d);
 function color(n,i){rgb[i]=(n>>11)*255/31;rgb[i+1]=(n>>5&63)*255/63;rgb[i+2]=(n&31)*255/31;rgb[i+3]=255}
 for(let y=0,p=0;y<h;y+=4)for(let x=0;x<w;x+=4,p+=mode===1?8:16){
  let b=p+(mode===1?0:8),a=dv.getUint16(b,true),c=dv.getUint16(b+2,true),bits=dv.getUint32(b+4,true);
  color(a,0);color(c,4);
  for(let i=0;i<4;i++){let A=rgb[i],B=rgb[i+4],m=mode===1&&a<=c;rgb[8+i]=m?(A+B)/2:(2*A+B)/3;rgb[12+i]=m?0:(A+2*B)/3}
  if(mode===5){al[0]=d[p];al[1]=d[p+1];let steps=al[0]>al[1]?7:5;
   for(let i=1;i<steps;i++)al[i+1]=((steps-i)*al[0]+i*al[1])/steps;if(steps===5){al[6]=0;al[7]=255}}
  for(let j=0;j<16;j++){
   if(x+j%4>=w||y+(j>>2)>=h)continue;
   let dest=((y+(j>>2))*w+x+j%4)*4,idx=(bits>>>(j*2)&3)*4;
   for(let k=0;k<4;k++)result[dest+k]=rgb[idx+k];
   if(mode===5){let q=p+2+((j*3)>>3);result[dest+3]=al[((d[q]|d[q+1]<<8)>>(j*3&7))&7]}
   if(mode===3)result[dest+3]=((d[p+(j>>1)]>>((j&1)*4))&15)*17
  }
 }
 return result
}
// BC5 unsigned normals contain two BC4 blocks. Reconstruct positive Z for
// the existing RGB normal shader, only after choosing the preview mip.
function decodeBC5(d,w,h,limit,normal){
 // Single-level 4K maps are common. Sample the selected texels directly
 // without allocating a full-resolution RGBA intermediate.
 const scale=Math.max(1,Math.ceil(Math.max(w,h)/limit));
 const width=Math.ceil(w/scale),height=Math.ceil(h/scale);
 const rgba=new Uint8Array(width*height*4),blocks=Math.ceil(w/4);
 for(let y=0,i=0;y<h;y+=scale)for(let x=0;x<w;x+=scale,i+=4){
  const block=((y>>2)*blocks+(x>>2))*16,bit=((y&3)*4+(x&3))*3;
  for(let channel=0;channel<2;channel++){
   const p=block+channel*8,q=p+2+(bit>>3),k=((d[q]|d[q+1]<<8)>>(bit&7))&7;
   const a=d[p],b=d[p+1],steps=a>b?7:5;
   rgba[i+channel]=k<2?d[p+k]:k>steps?(k===6?0:255):Math.round(((steps-k+1)*a+(k-1)*b)/steps)
  }
  const nx=rgba[i]/127.5-1,ny=rgba[i+1]/127.5-1;
  if(normal)rgba[i+2]=Math.round(127.5*(1+Math.sqrt(Math.max(0,1-nx*nx-ny*ny))));
  rgba[i+3]=255
 }
 return {data:rgba,width,height}
}
function dds(data,role){
 const [u]=binary(data),four=decoder.decode(data.subarray(84,88)),dx=four==='DX10'?u(128):0;
 let h=u(12),w=u(16),offset=dx?148:128;
 check(u(0)===0x20534444&&h>0&&w>0&&w<=16384&&h<=16384,'DDS 格式或分辨率异常');
 const bc5=(role==='n'||role==='mg')&&(four==='BC5U'||four==='ATI2'||dx===83);
 const mode=bc5?'BC5':({DXT1:1,DXT3:3,DXT5:5})[four]||({71:1,72:1,74:3,75:3,77:5,78:5,98:7,99:7})[dx];
 check(mode,'不支持的 DDS 编码 '+(dx||four));
 const native=mode!=='BC5'&&renderer.extensions.has(mode===7?'EXT_texture_compression_bptc':'WEBGL_compressed_texture_s3tc');
 const format=({1:T.RGBA_S3TC_DXT1_Format,3:T.RGBA_S3TC_DXT3_Format,5:T.RGBA_S3TC_DXT5_Format,7:T.RGBA_BPTC_Format})[mode];
 const mipCount=Math.max(1,Math.min(15,u(28))),all=[];
 for(let i=0;i<mipCount;i++){
  let size=Math.ceil(w/4)*Math.ceil(h/4)*(mode===1?8:16);
  if(offset+size>data.length)break;
  all.push({width:w,height:h,data:data.subarray(offset,offset+size)});
  offset+=size;h=Math.max(1,h>>1);w=Math.max(1,w>>1)
 }
 check(all.length,'DDS 内容不完整');
 const detailed=$('detail').checked;
 const limit=(role==='a'?2048:512)*((native||bc5)&&detailed?2:1);
 while(all.length>1&&Math.max(all[0].width,all[0].height)>limit)all.shift();
 let top=all[0],t;
 if(native&&format){
  // A subarray keeps all discarded high-resolution mips (or an entire ZIP)
  // alive. Retain just the selected mip chain in that case.
  if(data.buffer.byteLength>2*(offset-(top.data.byteOffset-data.byteOffset))){
   for(const mip of all)mip.data=mip.data.slice()
  }
  t=new T.CompressedTexture(all,top.width,top.height,format);
  if(all.at(-1).width!==1||all.at(-1).height!==1)t.minFilter=T.LinearFilter;
 }else{
  if(bc5)top=decodeBC5(top.data,top.width,top.height,limit,role==='n');
  check(top.width*top.height<=16777216,'软件解码贴图过大');
  const raw=bc5?top.data:mode===7?decodeBC7(top.data,top.width,top.height):decodeDXT(top.data,top.width,top.height,mode);
  t=new T.DataTexture(raw,top.width,top.height,T.RGBAFormat);t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter
 }
 t.userData.mode=mode;t.userData.dim=[u(16),u(12)];t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;t.needsUpdate=true;return t
}
// Raycaster sees triangles even when the fragment shader discarded them.
// Sample one texel from the retained preview mip (no full atlas decode).
function visibleTexel(hit){
 const uniforms=hit.object.material?.uniforms,cut=uniforms?.alphaCut?.value;
 if(!cut||!hit.uv)return true;
 const t=uniforms.a.value,{width:w,height:h}=t.image;
 const coord=(v,n)=>Math.min(n-1,Math.floor((v-Math.floor(v))*n));
 const x=coord(hit.uv.x,w),y=coord(uniforms.flip.value?1-hit.uv.y:hit.uv.y,h);
 if(!t.isCompressedTexture)return t.image.data[(y*w+x)*4+3]>=cut*255;
 const mode=t.userData.mode,size=mode===1?8:16;
 const offset=((y>>2)*Math.ceil(w/4)+(x>>2))*size;
 const block=t.mipmaps[0].data.subarray(offset,offset+size);
 const rgba=mode===7?decodeBC7(block,4,4):decodeDXT(block,4,4,mode);
 return rgba[((y&3)*4+(x&3))*4+3]>=cut*255
}
