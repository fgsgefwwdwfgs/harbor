// Harbor 3.0 | dedicated full-resolution DDS decoder worker (never blocks model input or orbit rendering).
self.onmessage=({data})=>{
 try{
  const r=ddsAtlasPixels(new Uint8Array(data.buffer));
  self.postMessage({id:data.id,value:r},[r.data.buffer]);
 }catch(e){self.postMessage({id:data.id,error:e&&e.message?e.message:String(e)})}
};
