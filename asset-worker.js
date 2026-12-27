// Single local worker. Keep the full prototype archive off the UI thread and
// send only the current ship's records back. Raw geometry/texture buffers move
// by ownership transfer, so messages don't copy those bytes.
let db;
async function unpackGameAsset(root,[name,id,method,size,expected]){
 const a=await readLocal(new URL('r/'+id,root));let result;
 if(method===6){
  const [u]=binary(a),block=u(36),count=u(32),decompress=await codecs;
  let p=u(0)+8;check(block>0&&count===Math.ceil(size/block)&&block<=32*1024*1024,'无法识别游戏压缩块。');
  result=new Uint8Array(size);
  for(let i=0;i<count;i++){
   const len=u(56+4*i),raw=Math.min(block,size-i*block);
   check(p+len<=a.length,'资源分块不完整');
   result.set(decompress(a.subarray(p,p+len),raw),i*block);p+=len
  }
 }else if(method===5)result=fflate.inflateSync(a,{out:new Uint8Array(size)});
 else if(method===0)result=a;else throw Error('未支持的 PKG 压缩方式 '+method);
 check(result.length===size&&crc(result)===expected,'游戏资源校验失败：'+name);return result
}
function records(ship,names){
 const visuals=new Map(),skeletons=new Map(),materials=new Map();
 const skeleton=name=>{
  try{const sk=db.skeleton(name);if(sk)skeletons.set(name.toLowerCase(),sk)}catch(e){console.warn(name,e)}
 };
 for(const suffix of ['bow','midfront','midback','stern'])skeleton(ship+'_'+suffix+'_ports.visual');
 for(const name of names){
  skeleton(name);
  let visual;
  try{visual=db.visual(name)}catch{continue}
  visuals.set(name.toLowerCase(),visual);
  for(const set of visual.sets){
   if(!set.mat||materials.has(set.mat))continue;
   try{
    const {textures,values,shaderPath,shaderName}=db.material(set.mat);
    materials.set(set.mat,{textures,values,shaderPath,shaderName})
   }catch{} // The viewer also supports lookup by texture stem.
  }
 }
 return {visuals,skeletons,materials}
}
self.onmessage=async({data:{id,root,row,ship,names,ids,zip}})=>{
 try{
  if(zip){
   const value=inflateEntry(...zip);
   self.postMessage({id,value},[value.buffer])
  }else if(ids){
   self.postMessage({id,value:ids.map(i=>[i,db?.stringById(i)||''])});
  }else if(names){
   if(!db)db=new ShipPrototypeDatabase(await unpackGameAsset(root,row));
   self.postMessage({id,value:records(ship,names)});
  }else{
   const value=await unpackGameAsset(root,row);
   self.postMessage({id,value},[value.buffer])
  }
 }catch(e){self.postMessage({id,error:e.message||String(e)})}
};
