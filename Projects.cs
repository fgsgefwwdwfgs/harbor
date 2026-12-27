using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;

partial class Harbor {
    static string HeaderLine(Stream input){
        var line=new StringBuilder();
        for(int i=0;i<16384;i++){
            int c=input.ReadByte();
            if(c<0)throw new EndOfStreamException();
            if(c==10)return line.ToString();
            if(c!=13)line.Append((char)c);
        }
        throw new Exception("请求头过长。");
    }
    static readonly Regex ProjectID=new Regex(@"^[\w-]{1,65}-[0-9a-f]{8}$");
    static readonly Regex MapFile=new Regex(@"^[\w.-]{1,110}\.dd[012s]$",RegexOptions.IgnoreCase);
    static string Child(string parent,string name){
        if(!Regex.IsMatch(name,@"^[\w.()+ -]{1,140}$")||name.EndsWith(".")||name.EndsWith(" ")||
           Regex.IsMatch(name,@"^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)",RegexOptions.IgnoreCase))throw new Exception("不安全的文件名："+name);
        string p=Path.Combine(parent,name);
        if((Directory.Exists(p)||File.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("不允许使用链接目录或文件。");
        return p;
    }
    static string Subdir(string dir,string name){
        string p=Child(dir,name);Directory.CreateDirectory(p);return p;
    }
    static void ReceiveFile(Stream reader,int length,string dest){
        if(File.Exists(dest))throw new Exception("文件已存在，拒绝覆盖。");
        string temp=Path.Combine(Path.GetDirectoryName(dest),Guid.NewGuid().ToString("N")+".part");
        try{
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){
                var bytes=new byte[65536];
                while(length>0){
                    int n=reader.Read(bytes,0,Math.Min(bytes.Length,length));
                    if(n<=0)throw new EndOfStreamException();
                    f.Write(bytes,0,n);length-=n;
                }
            }
            File.Move(temp,dest);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    static string Stamp(string path){
        var f=new FileInfo(path);return f.LastWriteTimeUtc.Ticks+"-"+f.Length;
    }
    static string PsdName(string name){
        if(!Regex.IsMatch(name,@"^[\w.-]{1,110}\.psd$",RegexOptions.IgnoreCase))throw new Exception("请选择 PSD。");
        return name;
    }
    // Each open project keeps its own session slot, even when another window
    // browses a different folder containing a copy with the same project ID.
    static readonly List<string> projectFolders=new List<string>();
    static string DefaultProjects(){return Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects");}
    static string ProjectRoot(string value){
        string path=value.Trim().Trim('"').Replace('/','\\');
        if(value=="")return Child(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects");
        if(!Regex.IsMatch(path,@"^(?:[a-zA-Z]:\\|\\\\[^\\?.][^\\]*\\[^\\]+)")||path.Any(Char.IsControl))
            throw new Exception(@"请填写文件夹的完整路径，例如 D:\舰绘工程。");
        string root=Path.GetFullPath(path);
        if(root.Length>Path.GetPathRoot(root).Length)root=root.TrimEnd('\\');
        if(String.Equals(root,DefaultProjects(),StringComparison.OrdinalIgnoreCase))return Child(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects");
        if(!Directory.Exists(root))throw new Exception("工程文件夹不存在或无法访问，请重新选择："+root);
        if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0)throw new Exception("请选择实际文件夹，不使用链接目录。");
        return root;
    }
    static byte[] BrowseProjects(string op,Stream reader,int length){
        if(length>8192)throw new Exception("文件夹路径过长。");
        var bytes=new BinaryReader(reader).ReadBytes(length);
        if(bytes.Length!=length)throw new EndOfStreamException();
        string value=new UTF8Encoding(false,true).GetString(bytes);
        string config=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects.folder");
        if(op=="list"&&value==""&&File.Exists(config)){
            config=Child(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects.folder");
            if(new FileInfo(config).Length>8192)throw new Exception("上次的工程路径无效，请重新选择。");
            value=File.ReadAllText(config);
        }
        if(op=="choose"){
            string initial=Directory.Exists(value)?value:AppDomain.CurrentDomain.BaseDirectory;
            value=ChooseFolder("选择存放涂装工程的文件夹。每个工程会单独创建子文件夹。",initial,true);
            if(value=="")return JSON(new{cancelled=true});
        }
        string root=ProjectRoot(value);
        var ids=Directory.Exists(root)?Directory.GetDirectories(root).Select(x=>Path.GetFileName(x))
            .Where(id=>ProjectID.IsMatch(id)&&File.Exists(Child(Child(root,id),"project.json")))
            .OrderByDescending(id=>File.GetCreationTimeUtc(Path.Combine(root,id,"project.json"))).ToArray():new string[0];
        int slot;bool remembered=true;
        lock(projectFolders){
            slot=projectFolders.IndexOf(root);
            if(slot<0){slot=projectFolders.Count;projectFolders.Add(root);}
            if(op!="list"){
                // A read-only program directory must not prevent using another drive.
                try{
                    config=Child(AppDomain.CurrentDomain.BaseDirectory,"Harbor-Projects.folder");
                    File.WriteAllText(config,root==DefaultProjects()?"":root);
                }catch(IOException){remembered=false;}
                 catch(UnauthorizedAccessException){remembered=false;}
            }
        }
        return JSON(new{ids=ids,root=root,slot=slot,remembered=remembered});
    }
    static byte[] ProjectRequest(string s,Stream reader,int length,out Entry entry){
        entry=null;
        if(s=="list"||s=="select"||s=="choose")return BrowseProjects(s,reader,length);
        int slash=s.IndexOf('/'),slot;string root;
        lock(projectFolders){
            if(slash<1||!Int32.TryParse(s.Substring(0,slash),out slot)||slot<0||slot>=projectFolders.Count)
                throw new Exception("工程位置已失效，请重新选择文件夹。");
            root=projectFolders[slot];
        }
        root=ProjectRoot(root);
        var a=s.Substring(slash+1).Split('/').Select(x=>Uri.UnescapeDataString(x)).ToArray();
        if(a.Length<2||!ProjectID.IsMatch(a[1]))throw new Exception("工程标识无效。");
        string dir=Child(root,a[1]),op=a[0];
        if(op=="create"){
            if(Directory.Exists(dir))throw new Exception("请更换工程名。");
            Directory.CreateDirectory(dir);Subdir(dir,"PS");Subdir(dir,"Base");
            return JSON(new{path=dir});
        }
        if(!Directory.Exists(dir))throw new Exception("找不到工程。");
        string ps=Child(dir,"PS");
        if(op=="latest"){
            string builds=Child(dir,"Builds");
            string lastBuild=Directory.Exists(builds)?Directory.GetDirectories(builds)
             .Select(x=>Path.GetFileName(x)).Where(x=>Regex.IsMatch(x,@"^[0-9a-f]{12}$")&&File.Exists(Child(Child(builds,x),"Harbor.zip")))
             .OrderByDescending(x=>File.GetLastWriteTimeUtc(Path.Combine(builds,x,"Harbor.zip"))).FirstOrDefault():null;
            return JSON(new{batch=lastBuild});
        }
        if(op=="status"){
            var state=new Dictionary<string,string>();
            foreach(string f in Directory.GetFiles(ps,"*.psd")){
                string name=Path.GetFileName(f),path=Child(ps,PsdName(name)),stamp=Child(Child(dir,"Base"),name+".stamp");
                state[name]=File.Exists(stamp)&&File.ReadAllText(stamp)==Stamp(path)?"original":"edited";
            }
            return JSON(state);
        }
        if(op=="folder"||op=="edit"||op=="reveal"){
            string p=dir;
            if(op=="edit"||op=="reveal"){
                p=Child(ps,PsdName(a[2]));
                if(!File.Exists(p))throw new Exception("找不到 PSD，请检查原文件名："+a[2]);
                if(op=="reveal"){
                    string explorer=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe");
                    Process.Start(new ProcessStartInfo(explorer,"/select,\""+p+"\""){UseShellExecute=false});
                    return JSON(new{path=p});
                }
            }else if(a.Length==3){
                if(!Regex.IsMatch(a[2],@"^[0-9a-f]{12}$"))throw new Exception("发布编号无效。");
                p=Child(Child(dir,"Builds"),a[2]);
                if(!Directory.Exists(p))throw new Exception("没有发布文件。");
            }
            try{Process.Start(new ProcessStartInfo(p){UseShellExecute=true});}
            catch{throw new Exception("无法打开，请将 PSD 默认应用设为 Photoshop。文件在 "+p);}
            return JSON(new{path=p});
        }
        if(op=="publish"){
            if(a.Length!=4||!Regex.IsMatch(a[2],@"^[0-9a-f]{12}$"))throw new Exception("发布请求无效。");
            return Publish(dir,a[2],a[3]);
        }
        string dest=null;
        if(a.Length==3&&(a[2]=="project.json"||a[2]=="source.zip"))dest=Child(dir,a[2]);
        if(a.Length==4&&a[2]=="PS")dest=Child(ps,PsdName(a[3]));
        if(a.Length==4&&a[2]=="Base"&&MapFile.IsMatch(a[3]))dest=Child(Child(dir,"Base"),a[3]);
        if(a.Length==5&&a[2]=="Preview"&&Regex.IsMatch(a[3],@"^[0-9a-f]{12}$")&&MapFile.IsMatch(a[4]))
            dest=Child(Subdir(Subdir(dir,"Preview"),a[3]),a[4]);
        if(dest==null)throw new Exception("工程文件类型无效。");
        if(op=="read"){
            entry=new Entry(dest,0,checked((int)new FileInfo(dest).Length));return null;
        }
        if(op!="write"||length==0)throw new Exception("无效的文件操作。");
        ReceiveFile(reader,length,dest);
        if(a[2]=="PS"){
            string stamp=Child(Child(dir,"Base"),a[3]+".stamp");
            using(var f=new StreamWriter(new FileStream(stamp,FileMode.CreateNew,FileAccess.Write)))f.Write(Stamp(dest));
        }
        return JSON(new{ok=true});
    }
    // Reconstruct actual resource paths only when exporting. Keep the large
    // name/parent table out of the normal viewer and the persistent catalog.
    static Dictionary<string,string> ResourcePaths(IEnumerable<string> keys,string build){
        string folder;
        lock(gate){if(version==""||build!=version)throw new Exception("请切回建工程时的游戏版本。");folder=Folder();}
        var wanted=new HashSet<string>(keys,StringComparer.OrdinalIgnoreCase);
        var paths=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(string idx in Directory.GetFiles(Path.Combine(folder,"idx"),"*.idx")){
            if(!Regex.IsMatch(Path.GetFileName(idx),@"^(vehicles|z_vehicles_events|basecontent|system_data)",RegexOptions.IgnoreCase))continue;
            byte[] b=File.ReadAllBytes(idx);
            if(b.Length<48||Encoding.ASCII.GetString(b,0,4)!="ISFP")continue;
            int n=BitConverter.ToInt32(b,16),start=16+BitConverter.ToInt32(b,32);
            var table=new Dictionary<ulong,int>();var matched=new List<int>();
            for(int i=0;i<n;i++){
                int p=start+32*i;table[BitConverter.ToUInt64(b,p+16)]=p;
                if(wanted.Contains(ReadName(b,p,0)))matched.Add(p);
            }
            foreach(int p in matched){
                string key=ReadName(b,p,0),path=key;int parent=p;
                for(int depth=0;depth<32&&table.TryGetValue(BitConverter.ToUInt64(b,parent+24),out parent);depth++)
                    path=ReadName(b,parent,0)+"/"+path;
                if(!path.StartsWith("content/",StringComparison.OrdinalIgnoreCase))continue;
                if(paths.ContainsKey(key)&&!String.Equals(paths[key],path,StringComparison.OrdinalIgnoreCase))throw new Exception("存在同名资源，无法自动选择："+key);
                paths[key]=path;
            }
        }
        foreach(string name in wanted)if(!paths.ContainsKey(name))throw new Exception("找不到资源路径："+name);
        return paths;
    }
    static string Destination(string root,string path){
        var names=path.Split('/');
        for(int i=0;i<names.Length-1;i++)root=Subdir(root,names[i]);
        return Child(root,names.Last());
    }
    static byte[] Publish(string dir,string batch,string build){
        string preview=Child(Child(dir,"Preview"),batch);
        var changed=Directory.GetFiles(preview).Select(x=>Path.GetFileName(x)).Where(n=>MapFile.IsMatch(n))
            .ToDictionary(n=>n,n=>Child(preview,n),StringComparer.OrdinalIgnoreCase);
        if(changed.Count==0)throw new Exception("没有已保存的修改。");
        string builds=Subdir(dir,"Builds"),output=Child(builds,batch);
        if(Directory.Exists(output))throw new Exception("此版本已生成。");
        string staging=Subdir(builds,batch+".partial"),mods=Subdir(staging,"res_mods");
        if(build=="zip"){
            var used=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool main=false,info=false,loader=false;long total=0;
            using(var zip=ZipFile.OpenRead(Child(dir,"source.zip"))){
                if(zip.Entries.Count>20000)throw new Exception("压缩包条目过多。");
                foreach(var e in zip.Entries){
                    string full="/"+e.FullName.Replace('\\','/');
                    int at=full.IndexOf("/res_mods/",StringComparison.OrdinalIgnoreCase);
                    if(at<0||full.EndsWith("/"))continue;
                    string rel=full.Substring(at+10);
                    bool isLoader=rel.Equals("PnFModsLoader.py",StringComparison.OrdinalIgnoreCase);
                    if(!isLoader&&!rel.StartsWith("PnFMods/",StringComparison.OrdinalIgnoreCase))continue;
                    if(!Regex.IsMatch(rel,@"\.(dds|mfm|visual|primitives|geometry|model|info|splash|tx|py|xml|json|png|txt|zip|tmp)$",RegexOptions.IgnoreCase))
                        throw new Exception("底包有未支持的文件，请检查："+rel);
                    if((total+=e.Length)>1800L*1024*1024||e.Length>256L*1024*1024)throw new Exception("底包解压尺寸超限。");
                    loader|=isLoader;main|=Regex.IsMatch(rel,@"^PnFMods/[^/]+/Main\.py$",RegexOptions.IgnoreCase);
                    info|=rel.EndsWith("/compile.info",StringComparison.OrdinalIgnoreCase);
                    string target=Destination(mods,rel),replacement;
                    string leaf=Path.GetFileName(rel);
                    if(changed.TryGetValue(leaf,out replacement)){
                        // Match every repeated copy against the project's actual
                        // source before replacing any shared default texture.
                        using(var original=File.OpenRead(Child(Child(dir,"Base"),leaf)))
                        using(var saved=e.Open()){
                            if(original.Length!=e.Length)throw new Exception("底包贴图尺寸已改变："+leaf);
                            var x=new byte[65536];var y=new byte[65536];int n;
                            while((n=saved.Read(x,0,x.Length))>0){
                                if(original.Read(y,0,n)!=n)throw new Exception("底稿已损坏："+leaf);
                                for(int j=0;j<n;j++)if(x[j]!=y[j])throw new Exception("同名贴图内容不同："+leaf);
                            }
                            if(original.Position!=original.Length)throw new Exception("原图不完整："+leaf);
                        }
                        used.Add(leaf);
                        File.Copy(replacement,target);
                    }else using(var src=e.Open())using(var dest=new FileStream(target,FileMode.CreateNew,FileAccess.Write)){
                        byte[] buf=new byte[65536];long count=0;int got;
                        while((got=src.Read(buf,0,buf.Length))!=0){
                            count+=got;if(count>e.Length)throw new Exception("底包文件长度错误。");
                            dest.Write(buf,0,got);
                        }
                        if(count!=e.Length)throw new Exception("底包文件不完整。");
                    }
                }
            }
            if(!main||!loader||!info||used.Count!=changed.Count)throw new Exception("需要完整的单舰 PnFMods 底包、加载器和对应 DDS。");
        }else{
            var paths=ResourcePaths(changed.Keys,build);
            foreach(var kv in changed)File.Copy(kv.Value,Destination(mods,paths[kv.Key]));
        }
        string result=Child(staging,"Harbor.zip");
        using(var archive=ZipFile.Open(result,ZipArchiveMode.Create)){
            foreach(string file in Directory.GetFiles(mods,"*",SearchOption.AllDirectories))
                archive.CreateEntryFromFile(file,file.Substring(staging.Length+1).Replace('\\','/'),CompressionLevel.Fastest);
        }
        // A ZIP comment lets Harbor reload a texture-only pack even when the
        // only modification is a shared gun. No extra files in res_mods.
        if(build!="zip"){
            var meta=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(Child(dir,"project.json")));
            string ship=(string)meta["ship"];
            if(!Regex.IsMatch(ship,@"^[\w.-]{1,128}$"))throw new Exception("舰船编号无效。");
            byte[] note=Encoding.UTF8.GetBytes("Harbor33:"+ship);
            using(var file=new FileStream(result,FileMode.Open,FileAccess.Write)){
                file.Seek(-2,SeekOrigin.End);file.WriteByte((byte)note.Length);file.WriteByte((byte)(note.Length>>8));file.Write(note,0,note.Length);
            }
        }
        using(var verify=ZipFile.OpenRead(result)){
            foreach(var e in verify.Entries)using(var src=e.Open())src.CopyTo(Stream.Null);
        }
        Directory.Move(staging,output);
        return JSON(new{path=output,count=changed.Count});
    }
}
