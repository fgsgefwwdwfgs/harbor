// Harbor | local Windows host. GPL-3.0-or-later
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Linq;
using System.Text;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;

[assembly: AssemblyVersion("4.1.2.0")]
[assembly: AssemblyFileVersion("4.1.2.0")]
[assembly: AssemblyProduct("Harbor Viewer")]
[assembly: AssemblyTitle("舰绘 Harbor Viewer 4.1.2")]

partial class Harbor {
    static string game = @"C:\games\Korabli";
    static string route, host, version="";
    static DateTime last = DateTime.UtcNow;
    static byte[] html, listing;
    static readonly object gate = new object();
    static List<Entry> files=new List<Entry>();
    class Entry {
        public string path;
        public long offset;
        public int size;
        public Entry(string path, long offset, int size){this.path=path;this.offset=offset;this.size=size;}
    }
    static byte[] JSON(object o){
        return Encoding.UTF8.GetBytes(new JavaScriptSerializer{MaxJsonLength=50000000}.Serialize(o));
    }
    static string ReadName(byte[] d,int p,int delta){
        int len=BitConverter.ToInt32(d,p+delta);
        if(len<=1 || len>512) return "";
        return Encoding.UTF8.GetString(d,checked(p+delta+BitConverter.ToInt32(d,p+delta+8)),len-1);
    }
    static void IndexOne(string idx, List<object[]> list){
        byte[] d=File.ReadAllBytes(idx);
        if (Encoding.ASCII.GetString(d,0,4)!="ISFP")return;
        int count=BitConverter.ToInt32(d,16),nfile=BitConverter.ToInt32(d,20),npkg=BitConverter.ToInt32(d,24);
        int paths=16+BitConverter.ToInt32(d,32),metadata=16+BitConverter.ToInt32(d,40),pkgs=16+BitConverter.ToInt32(d,48);
        var names=new Dictionary<ulong,string>();
        var packs=new Dictionary<ulong,string>();
        for(int i=0;i<count;i++){
            int p=paths+32*i;
            string s=ReadName(d,p,0);
            // The old indexer kept only hull geometry and textures.  That made
            // the browser incapable of loading the visual/mfm records that
            // describe HP_* mounts and their turret/device materials. Keep
            // the complete vehicle render metadata; the front-end still
            // filters LODs and selects only the records needed by the ship.
            if(s=="assets.bin"||Regex.IsMatch(s,@"\.(geometry|visual|mfm|model|primitives|dd[012s])$",RegexOptions.IgnoreCase))
                names[BitConverter.ToUInt64(d,p+16)]=s;
        }
        for(int i=0;i<npkg;i++){
            int p=pkgs+24*i;
            string name=ReadName(d,p,0);
            if(!Regex.IsMatch(name,@"^(vehicles_[\w.-]+|basecontent_[\w.-]+|system_data[\w.-]*|z_vehicles_events_[\w.-]+)\.pkg$",RegexOptions.IgnoreCase))continue;
            string pkg=Path.Combine(game,"res_packages",name);
            if(File.Exists(pkg))packs[BitConverter.ToUInt64(d,p+16)]=pkg;
        }
        for(int i=0;i<nfile;i++){
            int p=metadata+i*48;
            string name, pkg;
            if(!names.TryGetValue(BitConverter.ToUInt64(d,p),out name)||!packs.TryGetValue(BitConverter.ToUInt64(d,p+8),out pkg))continue;
            int size=BitConverter.ToInt32(d,p+32),raw=BitConverter.ToInt32(d,p+40);
            if(raw<1||raw>320*1024*1024||size<1||size>320*1024*1024)continue;
            list.Add(new object[]{name,files.Count,BitConverter.ToInt32(d,p+24),raw,BitConverter.ToUInt32(d,p+36)});
            files.Add(new Entry(pkg,BitConverter.ToInt64(d,p+16),size));
        }
    }
    static byte[] Index(){
        lock(gate){
            if(listing!=null)return listing;
            var list=new List<object[]>();
            if(version!="")foreach(string idx in Directory.GetFiles(Path.Combine(game,"bin",version,"idx"),"*.idx").Where(x=>Path.GetFileName(x).StartsWith("vehicles",StringComparison.OrdinalIgnoreCase)||Path.GetFileName(x).StartsWith("basecontent",StringComparison.OrdinalIgnoreCase)||Path.GetFileName(x).StartsWith("z_vehicles_events",StringComparison.OrdinalIgnoreCase)||Path.GetFileName(x).Equals("system_data.idx",StringComparison.OrdinalIgnoreCase))){
                try{IndexOne(idx,list);}catch(Exception){/* skip an incompatible archive */}
            }
            listing=JSON(list);
            return listing;
        }
    }
    static string Folder(){return Path.Combine(game,"bin",version);}
    static string ChooseFolder(string description,string initial,bool allowNew){
        string selected="";
        Exception error=null;
        var thread=new Thread(new ThreadStart(delegate{
            try{
                using(var dialog=new FolderBrowserDialog()){
                    dialog.Description=description;
                    dialog.ShowNewFolderButton=allowNew;
                    dialog.SelectedPath=initial;
                    if(dialog.ShowDialog()==DialogResult.OK)selected=dialog.SelectedPath;
                }
            }catch(Exception e){error=e;}
        }));
        thread.SetApartmentState(ApartmentState.STA);thread.Start();thread.Join();
        if(error!=null)throw new Exception("无法打开文件夹选择器，请粘贴完整路径。",error);
        return selected;
    }
    static byte[] Choose(){
        return JSON(new{path=ChooseFolder(@"选择 Korabli\bin 下的数字版本文件夹",Folder(),false)});
    }
    static byte[] Scan(string value){
        lock(gate){
            string oldgame=game,oldversion=version;
            var oldfiles=files;var oldlist=listing;
            try{
                var dir=new DirectoryInfo(Uri.UnescapeDataString(value).Trim().Trim('"').TrimEnd('\\','/'));
                if(!Regex.IsMatch(dir.FullName,@"^[A-Za-z]:\\")||!Regex.IsMatch(dir.Name,@"^\d+$")||dir.Parent==null||!dir.Parent.Name.Equals("bin",StringComparison.OrdinalIgnoreCase))
                    throw new Exception(@"请选择 Korabli\bin 下的数字版本文件夹。");
                string idx=Path.Combine(dir.FullName,"idx");
                if(!Directory.Exists(idx)||Directory.GetFiles(idx,"vehicles*.idx").Length==0)throw new Exception("该版本没有舰船索引，请选择包含 idx 的完整版本。");
                game=dir.Parent.Parent.FullName;version=dir.Name;
                if(!Directory.Exists(Path.Combine(game,"res_packages")))throw new Exception("游戏目录缺少 res_packages。");
                files=new List<Entry>();listing=null;Index();
                if(!files.Any(x=>x.path!=null)||!Encoding.UTF8.GetString(listing).Contains(".geometry"))throw new Exception("未找到匹配的模型资源，请检查版本和资源包。");
                return JSON(new{path=Folder(),version=version});
            }catch(Exception e){
                game=oldgame;version=oldversion;files=oldfiles;listing=oldlist;
                return JSON(new{error=e.Message});
            }
        }
    }
    static void Respond(TcpClient socket){
        try{
            using(socket){
                socket.ReceiveTimeout=4000;socket.SendTimeout=45000;
                using(var stream=socket.GetStream()){
                    var reader=new BufferedStream(stream,16384);
                    string first=HeaderLine(reader),h="",line;
                    string origin="";int length=-1;bool projectRequest=false;
                    for(int i=0;i<80;i++){
                        line=HeaderLine(reader);if(String.IsNullOrEmpty(line))break;
                        if(line.StartsWith("Host:",StringComparison.OrdinalIgnoreCase))h=line.Substring(5).Trim();
                        if(line.StartsWith("Origin:",StringComparison.OrdinalIgnoreCase))origin=line.Substring(7).Trim();
                        if(line.StartsWith("Content-Length:",StringComparison.OrdinalIgnoreCase))length=Int32.Parse(line.Substring(15).Trim());
                        if(line.Equals("X-Harbor: project",StringComparison.OrdinalIgnoreCase))projectRequest=true;
                        if(line.StartsWith("Sec-Fetch-Site: cross-site",StringComparison.OrdinalIgnoreCase))return;
                    }
                    if(first==null||h!=host)return;
                    bool post=first.StartsWith("POST ");
                    if(!post&&!first.StartsWith("GET "))return;
                    string s=first.Split(' ')[1],type="application/octet-stream",status="200 OK";
                    if(!s.StartsWith(route,StringComparison.Ordinal))return;
                    s=s.Substring(route.Length);
                    lock(gate)last=DateTime.UtcNow;
                    Entry entry=null;byte[] data=null;
                    if(post){
                        if(!projectRequest||origin!="http://"+host||!s.StartsWith("project/")||length<0||length>600*1024*1024)return;
                        try{data=ProjectRequest(s.Substring(8),reader,length,out entry);}
                        catch(Exception e){status="400 Bad Request";data=JSON(new{error=e.Message});entry=null;}
                    }
                    if(s==""){data=html;type="text/html; charset=utf-8";}
                    if(s=="choose"){data=Choose();type="application/json";}
                    if(s.StartsWith("scan?dir=")){data=Scan(s.Substring(9));type="application/json";}
                    if(s=="info"){data=JSON(new{path=Folder(),version=version});type="application/json";}
                    if(s=="ping")data=new byte[0];
                    if(s=="catalog"){data=Index();type="application/json";}
                    int id;
                    lock(gate)if(s.StartsWith("r/") && Int32.TryParse(s.Substring(2),out id) && id>=0 && listing!=null && id<files.Count)entry=files[id];
                    if(entry==null&&data==null){data=new byte[0];status="404 Not Found";}
                    long len=entry!=null?entry.size:data.Length;
                    var header=Encoding.ASCII.GetBytes("HTTP/1.1 "+status+"\r\nContent-Type: "+type+"\r\nContent-Length: "+len+"\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\n\r\n");
                    stream.Write(header,0,header.Length);
                    if(entry!=null){
                        using(var file=new FileStream(entry.path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite)){
                            file.Position=entry.offset;byte[] b=new byte[65536];
                            while(len>0){int n=file.Read(b,0,(int)Math.Min(len,b.Length));if(n==0)break;stream.Write(b,0,n);len-=n;}
                        }
                    }else stream.Write(data,0,data.Length);
                }
            }
        }catch(Exception){socket.Close();}
    }
    static void Serve(TcpListener server,int timeout){
        while(true){
            if(server.Server.Poll(500000,SelectMode.SelectRead)){
                var socket=server.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem(_=>Respond(socket));
            }else if(timeout>0){
                lock(gate)if((DateTime.UtcNow-last).TotalSeconds>timeout)return;
            }
        }
    }
    [STAThread] static void Main(string[] args){
        try{
            using(Stream r=Assembly.GetExecutingAssembly().GetManifestResourceStream("app.html")){
                using(var m=new MemoryStream()){r.CopyTo(m);html=m.ToArray();}
            }
            if(Directory.Exists(Path.Combine(game,"bin"))){
                version=Directory.GetDirectories(Path.Combine(game,"bin")).Select(x=>Path.GetFileName(x)).Where(x=>Regex.IsMatch(x,@"^\d{1,12}$")&&Directory.Exists(Path.Combine(game,"bin",x,"idx"))).OrderByDescending(x=>Int64.Parse(x)).FirstOrDefault()??"";
            }
            var server=new TcpListener(IPAddress.Loopback,0);server.Start();
            host="127.0.0.1:"+((IPEndPoint)server.LocalEndpoint).Port;
            route="/"+Guid.NewGuid().ToString("N")+"/";
            string url="http://"+host+route;
            bool test=args.Length==1 && args[0]=="--test";
            if(test){
                Console.WriteLine(url);Serve(server,300);server.Stop();return;
            }
            // Keep the UI on the main STA. In desktop mode the server lives
            // exactly as long as the window, even if the computer sleeps.
            var api=new Thread(()=>Serve(server,0)){IsBackground=true};
            api.Start();
            bool testWindow=args.Length==1&&args[0]=="--test-window";
            try{
                ShowStudio(url,testWindow);
            }catch(Exception error){
                if(testWindow){Console.Error.WriteLine(error);Environment.ExitCode=1;return;}
                // The original 4.0 browser app is still available if the
                // optional WebView2 runtime or the adjacent SDK is missing.
                OpenExternal(url,error);
                while(true){
                    Thread.Sleep(1000);
                    lock(gate)if((DateTime.UtcNow-last).TotalSeconds>140)break;
                }
            }
        } catch(Exception e){if(args.Length==0)MessageBox.Show(e.Message,"舰绘");else Console.Error.WriteLine(e.Message);Environment.ExitCode=1;}
    }
}
