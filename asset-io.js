const bytesView=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
function check(ok,why){if(!ok)throw Error(why)}
function binary(a){const d=bytesView(a);return [p=>d.getUint32(p,true),p=>d.getUint16(p,true)]}
const zipCRC=new Uint32Array(256).map((_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)*0xedb88320);return i});
function crc(data){let x=-1;for(let i=0;i<data.length;i++)x=(x>>>8)^zipCRC[(x^data[i])&255];return (x^-1)>>>0}
async function readLocal(url){let r=await fetch(url);check(r.ok,'本地资源读取失败，请重新打开程序。');return new Uint8Array(await r.arrayBuffer())}
function inflateEntry(input,method,r,expected,name){
 const raw=method===0?input:fflate.inflateSync(input,{out:new Uint8Array(r)});
 check(raw.length===r&&crc(raw)===expected,'校验失败：'+name);
 return raw
}
