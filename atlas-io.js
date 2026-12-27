// Harbor 3.0 | DDS header + CPU decoding for the original-resolution 2D paint canvas.
// Deliberately independent of the WebGL preview mip limit: the 2D canvas and PNG export
// always use the full-size top mip in the file.
function ddsAtlasHeader(data){
 const b=bytesView(data);
 check(data.length>=128&&b.getUint32(0,true)===0x20534444,'不是 DDS 文件');
 const four=String.fromCharCode(data[84],data[85],data[86],data[87]);
 const dx=four==='DX10'?b.getUint32(128,true):0;
 const h=b.getUint32(12,true),w=b.getUint32(16,true);
 const mode=({DXT1:1,DXT3:3,DXT5:5})[four]||({71:1,72:1,74:3,75:3,77:5,78:5,98:7,99:7})[dx];
 check(mode,'2D 画布不支持此 DDS 编码 '+(dx||four));
 check(w>0&&h>0&&w<=16384&&h<=16384&&w*h<=33554432,'DDS 分辨率异常或过大');
 const offset=dx?148:128,size=Math.ceil(w/4)*Math.ceil(h/4)*(mode===1?8:16);
 check(data.length>=offset+size,'DDS 顶层内容不完整');
 return {width:w,height:h,mode,offset,size,codec:mode===7?'BC7':['','DXT1','','DXT3','','DXT5'][mode]};
}
function decodeDXTAtlas(d,w,h,mode){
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
function ddsAtlasPixels(data){
 const h=ddsAtlasHeader(data),block=data.subarray(h.offset,h.offset+h.size);
 let raw=h.mode===7?decodeBC7(block,h.width,h.height):decodeDXTAtlas(block,h.width,h.height,h.mode);
 if(!(raw instanceof Uint8ClampedArray))raw=new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.byteLength);
 return {width:h.width,height:h.height,mode:h.mode,codec:h.codec,data:raw};
}
