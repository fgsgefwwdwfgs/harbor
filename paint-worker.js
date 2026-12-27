// Project I/O runs only while a project command is active. PSD stores the
// RGB composite. The original DDS alpha remains separate from PS transparency.
function psdRGB({data,width,height}){
 const size=width*height,out=new Uint8Array(40+3*size),v=bytesView(out);
 v.setUint32(0,0x38425053);v.setUint16(4,1);v.setUint16(12,3);
 v.setUint32(14,height);v.setUint32(18,width);v.setUint16(22,8);v.setUint16(24,3);
 for(let c=0;c<3;c++)for(let i=0;i<size;i++)out[40+c*size+i]=data[4*i+c];
 return out
}
function readComposite(psd,img){
 const v=bytesView(psd),{width:w,height:h,data}=img;
 check(psd.length>=40&&v.getUint32(0)===0x38425053&&v.getUint16(4)===1,'需要标准 PSD 文件（不支持 PSB）。');
 check(v.getUint16(22)===8&&v.getUint16(24)===3&&v.getUint16(12)>=3,'请使用 RGB 颜色、8 位/通道。');
 check(v.getUint32(14)===h&&v.getUint32(18)===w,'尺寸已改变，请恢复为 '+w+' × '+h+' px。');
 let p=26;
 const fail='缺少完整的合成图。请在 Photoshop 开启「最大限度兼容 PSD 和 PSB 文件」后保存。';
 for(let i=0;i<3;i++){
  check(p+4<=psd.length,'PSD 文件不完整。');
  const end=p+4+v.getUint32(p);check(end<=psd.length,fail);
  if(i===1){
   // Photoshop image resource 1057 explicitly flags a placeholder composite.
   for(let q=p+4;q+12<=end;){
    const id=v.getUint16(q+4),name=1+psd[q+6];q+=6+name+(name&1);
    check(q+4<=end,fail);const size=v.getUint32(q);q+=4;
    if(id===1057&&size>=5)check(psd[q+4]===1,fail);
    q+=size+(size&1);check(q<=end,fail)
   }
  }
  p=end
 }
 check(p+2<=psd.length,fail);
 const method=v.getUint16(p),table=p+2;p=table;
 if(method===0){
  check(p+w*h*3<=psd.length,fail);
  for(let c=0;c<3;c++)for(let i=0;i<w*h;i++)data[4*i+c]=psd[p++]
 }else if(method===1){
  p+=2*h*v.getUint16(12);check(p<=psd.length,fail);
  for(let c=0;c<3;c++)for(let y=0;y<h;y++){
   const end=p+v.getUint16(table+2*(c*h+y));let x=0;
   check(end<=psd.length,fail);
   while(p<end){
    const code=psd[p++];if(code===128)continue;
    const count=code<128?code+1:257-code;
    check(x+count<=w&&p+(code<128?count:1)<=end,fail);
    if(code<128){for(let j=0;j<count;j++)data[(y*w+x++)*4+c]=psd[p++]}
    else{const value=psd[p++];for(let j=0;j<count;j++)data[(y*w+x++)*4+c]=value}
   }
   check(x===w,fail)
  }
 }else throw Error('合成图压缩方式不受支持。请用 Photoshop 保存 RGB 8 位兼容 PSD。')
}
function decodeSource(bytes,role){
 const v=bytesView(bytes),four=v.getUint32(84,true);
 const dx=four===0x30315844;
 if(four===0x55354342||four===0x32495441||(dx&&v.getUint32(128,true)===83)){
  const w=v.getUint32(16,true),h=v.getUint32(12,true),raw=bytes.subarray(dx?148:128);
  check(v.getUint32(0,true)===0x20534444&&w>0&&h>0&&w<=16384&&h<=16384&&w*h<=33554432&&raw.length>=Math.ceil(w/4)*Math.ceil(h/4)*16,'BC5 数据不完整');
  return decodeBC5(raw,w,h,16384,role==='n')
 }
 return ddsAtlasPixels(bytes)
}
function reduceImage({data,width,height},role){
 const w=Math.max(1,width>>1),h=Math.max(1,height>>1),dst=new Uint8Array(w*h*4);
 for(let y=0,d=0;y<h;y++)for(let x=0;x<w;x++,d+=4){
  const p=4*(2*y*width+2*x),q=p+(width>1?4:0),step=height>1?width*4:0;
  for(let c=0;c<4;c++)dst[d+c]=(data[p+c]+data[q+c]+data[p+step+c]+data[q+step+c]+2)>>2;
  if(role==='n'){
   const a=dst[d]-127.5,b=dst[d+1]-127.5,c=dst[d+2]-127.5,k=127.5/(Math.sqrt(a*a+b*b+c*c)||1);
   dst[d]=Math.round(127.5+a*k);dst[d+1]=Math.round(127.5+b*k);dst[d+2]=Math.round(127.5+c*k)
  }
 }
 return {width:w,height:h,data:dst}
}
function pack565(a,p){
 return (Math.round(a[p]*31/255)<<11)|(Math.round(a[p+1]*63/255)<<5)|Math.round(a[p+2]*31/255)
}
function unpack565(pal,p,c){
 pal[p]=(c>>11)*255/31;pal[p+1]=(c>>5&63)*255/63;pal[p+2]=(c&31)*255/31
}
// Choose the longest RGB axis in each 4x4 block, then minimise squared error
// over the four interpolated colours. BC3 alpha indices are independent.
function encodeBlocks({data:a,width:w,height:h},bc1){
 const out=new Uint8Array(Math.ceil(w/4)*Math.ceil(h/4)*(bc1?8:16)),v=bytesView(out);
 const offsets=new Uint32Array(16),pal=new Float32Array(12);
 for(let y=0,p=0;y<h;y+=4)for(let x=0;x<w;x+=4){
  let min=255,max=0;
  for(let j=0;j<16;j++){
   const i=4*(Math.min(y+(j>>2),h-1)*w+Math.min(x+(j&3),w-1));offsets[j]=i;
   min=Math.min(min,a[i+3]);max=Math.max(max,a[i+3])
  }
  if(!bc1){
   out[p]=max;out[p+1]=min;
   if(max!==min){
    for(let j=0;j<16;j++){
     const t=Math.round((max-a[offsets[j]+3])*7/(max-min)),code=t===0?0:t===7?1:t+1;
     const b=p+2+((3*j)>>3),bits=code<<((3*j)&7);
     out[b]|=bits&255;if(b<p+7)out[b+1]|=bits>>8
    }
   }
   p+=8
  }
  const cut=bc1&&min<128;
  if(cut&&max<128){v.setUint32(p+4,0xffffffff,true);p+=8;continue}
  let lo=offsets[0],hi=lo;
  if(cut)for(const i of offsets)if(a[i+3]>=128){hi=i;break}
  for(let pass=0;pass<2;pass++){
   let best=-1;lo=hi;
   for(let j=0;j<16;j++){
    const i=offsets[j];if(cut&&a[i+3]<128)continue;
    const r=a[i]-a[lo],g=a[i+1]-a[lo+1],b=a[i+2]-a[lo+2],d=r*r+g*g+b*b;
    if(d>best){best=d;hi=i}
   }
  }
  let c0=pack565(a,hi),c1=pack565(a,lo);
  if(cut?c0>c1:c0<c1){const c=c1;c1=c0;c0=c}
  v.setUint16(p,c0,true);v.setUint16(p+2,c1,true);
  if(c0!==c1||cut){
   unpack565(pal,0,c0);unpack565(pal,3,c1);
   for(let k=0;k<3;k++){pal[6+k]=(2*pal[k]+pal[3+k])/3;pal[9+k]=(pal[k]+2*pal[3+k])/3}
   if(cut)for(let k=0;k<3;k++)pal[6+k]=(pal[k]+pal[3+k])/2;
   let codes=0;
   for(let j=0;j<16;j++){
    const i=offsets[j];let best=Infinity,index=0;
    if(cut&&a[i+3]<128){codes|=3<<(2*j);continue}
    for(let k=0;k<(cut?9:12);k+=3){
     const r=a[i]-pal[k],g=a[i+1]-pal[k+1],b=a[i+2]-pal[k+2],d=r*r+g*g+b*b;
     if(d<best){best=d;index=k/3}
    }
    codes|=index<<(2*j)
   }
   v.setUint32(p+4,codes,true)
  }
  p+=8
 }
 return out
}
function makeDDS(w,h,blocks,bc1){
 const out=new Uint8Array(128+blocks.reduce((s,b)=>s+b.length,0)),v=bytesView(out);
 const u=(pos,n)=>v.setUint32(pos,n,true),multi=blocks.length>1;
 u(0,0x20534444);u(4,124);u(8,multi?0xa1007:0x81007);u(12,h);u(16,w);
 u(20,blocks[0].length);u(28,blocks.length);u(76,32);u(80,4);
 u(84,bc1?0x31545844:0x35545844);u(108,multi?0x401008:0x1000);
 let p=128;for(const b of blocks){out.set(b,p);p+=b.length}
 ddsAtlasHeader(out);return out
}
function assembleDDS(img,psd,role,levels){
 readComposite(psd,img);
 if(role==='n'&&img.width<levels[0].width){
  const {width,height}=levels[0];
  check(width*height<=33554432&&width*img.height===height*img.width,'法线分级尺寸异常。');
  const data=new Uint8Array(width*height*4);
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++){
   const j=4*(Math.floor(y*img.height/height)*img.width+Math.floor(x*img.width/width));
   for(let c=0;c<4;c++)data[i++]=img.data[j+c]
  }
  img={width,height,data}
 }
 const bc1=img.mode===1;
 const files=[];
 for(let i=0;i<levels.length;i++){
  const {width:w,height:h,key}=levels[i],blocks=[];
  check(w===img.width&&h===img.height,'分级贴图尺寸与原始文件不一致：'+key);
  do{
   blocks.push(encodeBlocks(img,bc1));
   if(img.width===1&&img.height===1)break;
   img=reduceImage(img,role)
  }while(i===levels.length-1||img.width!==levels[i+1].width||img.height!==levels[i+1].height);
  files.push({key,bytes:makeDDS(w,h,blocks,bc1)})
 }
 return files
}
self.onmessage=({data:m})=>{
 try{
  const img=decodeSource(m.bytes,m.role);
  const files=m.psd?assembleDDS(img,m.psd,m.role,m.levels):[{bytes:psdRGB(img)}];
  self.postMessage({files},files.map(f=>f.bytes.buffer))
 }catch(e){self.postMessage({error:e.message||String(e)})}
}
