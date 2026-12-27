from pathlib import Path
import re, subprocess,zipfile,os,json
base=Path(__file__).resolve().parent
os.chdir(base)
out=base/'_build'
out.mkdir(exist_ok=True)
def read(p):return Path(p).read_text('utf-8')
three=read('three/build/three.min.js')
orbit=read('three/examples/jsm/controls/OrbitControls.js').replace('import {','const {',1).replace("} from 'three';","} = THREE;").replace('export { OrbitControls };','')
bc=read('tex/build/esm/bc7.js').replace("import { BiReader } from 'bireader';",'''class BiReader{
 constructor(bytes){this.bytes=bytes;this.i=0}
 ubit(n){let p=this.i>>>3, x=this.bytes[p]|(this.bytes[p+1]<<8);let r=(x>>>(this.i&7))&((1<<n)-1);this.i+=n;return r}
 skip(_,n){this.i+=n}
}''').replace('export function','function')
ooz=read('ooz/build/ooz.js').replace('export default Module;','const oozFactory=Module;').replace('import.meta.url','location.href')+'\n'+read('ooz/index.js').split('\n',1)[1].replace('export function','function')
ozx=read('oozextract/package/oozextract.js').replace('export class Extractor','class Extractor')
ooz+='\n;;const __ozExtractor=(()=>{'+ozx+'\nreturn Extractor.new()})();\nconst __decodeOoz=decompressUnsafe;\nconst __decodeFinal=(data,rawSize)=>{try{return __decodeOoz(data,rawSize)}catch(first){try{const r=__ozExtractor.extract(data,rawSize);if(r.length===rawSize)return r}catch(second){console.warn(\"oz fallback: \"+(second&&(second.message||second)))}throw first}};\n'
licenses='\n\n'.join(p+'\n'+read(p) for p in ['three/LICENSE','meshopt/LICENSE.md','fflate/LICENSE','tex/LICENSE','ooz/LICENSE'])
mounts=Path('gameparams-mount-specs.json').read_text('utf-8') if Path('gameparams-mount-specs.json').exists() else (Path('gameparams-all-mounts.json').read_text('utf-8') if Path('gameparams-all-mounts.json').exists() else '{}')
data='const HARBOR_MOUNT_SPECS='+mounts+';\n'
script=data+'\n'.join(read(p) for p in ['asset-io.js','model.js','render.js','studio.js','project.js','atlas.js'])
worker='const codecs=(async()=>{'+ooz+'\nreturn __decodeFinal})();\n'
worker+=';\n'.join(read(p) for p in ['fflate/umd/index.js','asset-io.js','prototypes.js','asset-worker.js'])
scripts='<script type="text/plain" id="readerSource">'+worker.replace('</script','<\\/script')+'</script>'
atlasWorker=bc+'\n;\n'.join(read(p) for p in ['asset-io.js','atlas-io.js','atlas-worker.js'])
scripts+='<script type="text/plain" id="atlasSource">'+atlasWorker.replace('</script','<\\/script')+'</script>'
# Share the small BC5 decoder and the existing BC7/DXT code with the PSD worker.
model=read('model.js')
paint=bc+'\n;'+read('asset-io.js')+'\n;'+read('atlas-io.js')+'\n;'+model[model.index('function decodeBC5('):model.index('function dds(')]+read('paint-worker.js')
scripts+='<script type="text/plain" id="paintSource">'+paint.replace('</script','<\\/script')+'</script>'
scripts+=''.join('<script>\n'+s.replace('</script','<\\/script')+'\n</script>' for s in [three,read('fflate/umd/index.js'),read('meshopt/meshopt_decoder.js'),orbit,bc,script])
raw=read('app.html').replace('/*CSS*/',read('app.css')).replace('<!--BUNDLE-->',scripts+'\n<!--\n'+licenses.replace('--','- -')+'\n-->')
version='4.1.2'
product='Harbor-Viewer-'+version
sdk=[Path('webview2')/name for name in ['Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt']]
(out/'webview2').mkdir(exist_ok=True)
for item in sdk:
    (out/item).write_bytes(item.read_bytes())
bundle=out/f'app-bundle-{version}.html'
bundle.write_text(raw,encoding='utf8')
exe=out/(product+'.exe')
config=out/(exe.name+'.config')
config.write_bytes(Path('Harbor.exe.config').read_bytes())
subprocess.run([r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe','/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
   '/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll',
   '/r:'+str(sdk[0]),'/r:'+str(sdk[1]),'/win32manifest:Harbor.manifest',
   '/resource:'+str(bundle)+',app.html','/out:'+str(exe),'Harbor.cs','Projects.cs','StudioWindow.cs'],check=True)
with zipfile.ZipFile(out/(product+'-portable.zip'),'w',compression=zipfile.ZIP_DEFLATED) as z:
  z.write(exe,exe.name)
  z.write(config,config.name)
  for item in sdk:z.write(item)
with zipfile.ZipFile(out/(product+'-source.zip'),'w',compression=zipfile.ZIP_DEFLATED) as z:
  for p in sorted(base.rglob('*')):
   rel=p.relative_to(base)
   if not p.is_file() or rel.parts[0]=='_build' or p.suffix=='.pyc' or '__pycache__' in rel.parts:continue
   z.write(p,rel.as_posix(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
print(product+' built in '+str(out))
