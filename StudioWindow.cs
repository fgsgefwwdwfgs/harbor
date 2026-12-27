// Harbor | native preview window. GPL-3.0-or-later
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

partial class Harbor {
    static readonly string sdk=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"webview2");
    static void ShowStudio(string url,bool testWindow){
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
        var area=Screen.PrimaryScreen.WorkingArea;
        var ink=Color.FromArgb(15,23,30);
        Exception failure=null;
        using(var form=new Form{
            Text="舰绘 4.1.2 · Korabli 涂装工作室",BackColor=ink,
            StartPosition=FormStartPosition.CenterScreen,
            Size=new Size(Math.Min(1540,area.Width),Math.Min(940,area.Height)),
            MinimumSize=new Size(900,560),
            WindowState=area.Width<1540||area.Height<940?FormWindowState.Maximized:FormWindowState.Normal
        })
        using(var view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=ink})
        using(var label=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,
                ForeColor=Color.FromArgb(106,224,203),Text="舰绘  ·  正在打开三维预览…"}){
            form.Controls.Add(view);form.Controls.Add(label);label.BringToFront();
            form.Shown+=async (sender,e)=>{
                try{
                    string data=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Harbor-WebView2");
                    Directory.CreateDirectory(data);
                    if(testWindow)Console.WriteLine("WebView2 "+CoreWebView2Environment.GetAvailableBrowserVersionString()+" / "+data);
                    var environment=await CoreWebView2Environment.CreateAsync(null,data);
                    if(testWindow)Console.WriteLine("Environment ready");
                    if(form.IsDisposed)return;
                    await view.EnsureCoreWebView2Async(environment);
                    if(testWindow)Console.WriteLine("Controller ready");
                    if(form.IsDisposed)return;
                    var core=view.CoreWebView2;
                    core.Settings.AreHostObjectsAllowed=false;
                    core.Settings.IsStatusBarEnabled=false;
                    core.NewWindowRequested+=(s,ev)=>ev.Handled=true;
                    core.NavigationStarting+=(s,ev)=>{
                        if(!ev.Uri.StartsWith(url,StringComparison.Ordinal))ev.Cancel=true;
                    };
                    core.NavigationCompleted+=async (s,ev)=>{
                        if(form.IsDisposed||label.IsDisposed||!label.Visible)return;
                        if(!ev.IsSuccess){
                            failure=new Exception("预览页加载失败："+ev.WebErrorStatus);
                            form.Close();return;
                        }
                        label.Hide();view.Focus();
                        if(testWindow){
                            try{
                                var watch=Stopwatch.StartNew();
                                while(!form.IsDisposed){
                                    var state=await core.ExecuteScriptAsync(@"(()=>{
                                      if(typeof renderer==='undefined'||!renderer||busy||(!current&&$('empty').hidden))return null;
                                      return {title:document.title,model:current?.code,triangles:current?.count,
                                        controls:rangeSpecs.map(x=>x[0]),folder:!!$('choosePaintDir')};
                                    })()");
                                    if(state!=null&&state.Contains("\"folder\":true")){
                                        Console.WriteLine(state);break;
                                    }
                                    if(watch.Elapsed.TotalSeconds>60)throw new TimeoutException("预览初始化超时。");
                                    await System.Threading.Tasks.Task.Delay(250);
                                }
                            }catch(Exception ex){failure=ex;}
                            if(!form.IsDisposed)form.Close();
                        }
                    };
                    core.Navigate(url);
                }catch(Exception ex){
                    if(form.IsDisposed)return;
                    failure=ex;form.Close();
                }
            };
            Application.Run(form);
        }
        if(failure!=null)System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(failure).Throw();
    }
    static void OpenExternal(string url,Exception failure){
        string edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),@"Microsoft\Edge\Application\msedge.exe");
        try{
            if(File.Exists(edge))Process.Start(new ProcessStartInfo(edge,"--app="+url+" --window-size=1540,940"){UseShellExecute=true});
            else Process.Start(new ProcessStartInfo(url){UseShellExecute=true});
        }catch(Exception e){
            throw new Exception("无法打开预览。请检查程序旁的 webview2 文件夹及 WebView2 运行时。\n"+failure.Message+"\n"+e.Message);
        }
    }
}
