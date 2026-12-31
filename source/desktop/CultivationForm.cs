using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Web.Script.Serialization;

public sealed class CultivationForm : Form {
  const string Origin="https://cultivation.invalid";
  readonly WebView2 web=new WebView2();
  readonly GroupSettings store;
  readonly JavaScriptSerializer serializer=new JavaScriptSerializer();
  CoreWebView2Environment env;
  bool safeClose;
  public CultivationForm(string root){
    store=new GroupSettings(root);
    Text="甘霖养成规划助手";
    StartPosition=FormStartPosition.CenterScreen; ClientSize=new Size(760,640); MinimumSize=SizeFromClientSize(new Size(480,360));
    web.Dock=DockStyle.Fill;Controls.Add(web);
    Shown+=async delegate{
      try{
        var profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"BGICultivation","SettingsWebView");
        env=await CoreWebView2Environment.CreateAsync(null,profile,new CoreWebView2EnvironmentOptions("--disable-background-networking"));
        await web.EnsureCoreWebView2Async(env);
        var core=web.CoreWebView2;
        core.Settings.AreHostObjectsAllowed=false;core.Settings.AreDevToolsEnabled=false;
        core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.IsWebMessageEnabled=false;
        core.Settings.IsStatusBarEnabled=false;core.Settings.IsPasswordAutosaveEnabled=false;
        core.Settings.IsGeneralAutofillEnabled=false;core.Settings.AreBrowserAcceleratorKeysEnabled=false;
        core.NavigationStarting+=(s,e)=>{e.Cancel=e.Uri!=Origin+"/index.html";};
        core.NewWindowRequested+=(s,e)=>{e.Handled=true;};
        core.DownloadStarting+=(s,e)=>{e.Cancel=true;};
        core.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
        core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
        core.WebResourceRequested+=Serve;
        core.Navigate(Origin+"/index.html");
      }catch(Exception){MessageBox.Show("请检查 Microsoft Edge WebView2 Runtime 和本地组件，或改用 BGI 右键设置。",Text);safeClose=true;Close();}
    };
    FormClosing+=(s,e)=>{if(!safeClose&&e.CloseReason==CloseReason.UserClosing&&MessageBox.Show("关闭后会丢弃未保存的更改，继续吗？",Text,MessageBoxButtons.YesNo)!=DialogResult.Yes)e.Cancel=true;};
  }
  static bool Dark(){
    var light=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1);
    return Convert.ToInt32(light)==0;
  }
  void Reply(CoreWebView2WebResourceRequestedEventArgs e,byte[] bytes,int status,string type){
    e.Response=env.CreateWebResourceResponse(new MemoryStream(bytes,false),status,status==200?"OK":"Blocked",
      "Content-Type: "+type+"; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");
  }
  void Json(CoreWebView2WebResourceRequestedEventArgs e,string body,int code=200){Reply(e,Encoding.UTF8.GetBytes(body),code,"application/json");}
  void Serve(object sender,CoreWebView2WebResourceRequestedEventArgs e){
    try{
      var req=e.Request;
      if(!req.Uri.StartsWith(Origin+"/",StringComparison.Ordinal)){Json(e,"{}",403);return;}
      var path=req.Uri.Substring(Origin.Length+1);
      if(req.Method=="GET"){
        if(path=="__bgi/context"){Json(e,serializer.Serialize(new {theme=Dark()?"dark":"light",desktop=true}));return;}
        if(path=="__bgi/settings"){Json(e,store.Read());return;}
        if(path=="desktop/guide"){
          using(var dialog=new SaveFileDialog{Filter="Markdown|*.md",FileName="甘霖-AI指南.md"}){
            bool saved=dialog.ShowDialog()==DialogResult.OK;
            if(saved){var bytes=store.Asset("AI-guide.md");using(var fs=new FileStream(dialog.FileName,FileMode.CreateNew,FileAccess.Write,FileShare.None))fs.Write(bytes,0,bytes.Length);}
            Json(e,serializer.Serialize(new{saved=saved}));return;
          }
        }
        if(path=="desktop/strategy"){Json(e,store.PickStrategy());return;}
        if(path=="desktop/flows"){Json(e,store.Flows());return;}
        var data=store.Asset(path);
        if(data==null){Json(e,"{}",404);return;}
        Reply(e,data,200,path.EndsWith(".png")?"image/png":path.EndsWith(".md")?"text/markdown":path.EndsWith(".js")?"text/javascript":path.EndsWith(".css")?"text/css":path.EndsWith(".html")?"text/html":"application/json");return;
      }
      if(req.Method=="POST"&&path=="__bgi/close"){
        Json(e,"{}");safeClose=true;BeginInvoke((Action)Close);return;
      }
      if(req.Method=="POST"&&(path=="__bgi/settings"||path=="desktop/flows")){
        var content=req.Content;
        if(content==null){Json(e,"{}",400);return;}
        if(content.CanSeek)content.Position=0;
        using(var r=new StreamReader(content,new UTF8Encoding(false,true))){
          if(path=="desktop/flows"){Json(e,store.CommitFlow(r.ReadToEnd()));return;}
          store.Save(r.ReadToEnd());
        }
        Json(e,"{}");return;
      }
      Json(e,"{}",405);
    }catch(InvalidOperationException ex){Json(e,serializer.Serialize(new {error=ex.Message}),409);}
    catch(Exception){Json(e,serializer.Serialize(new {error="无法安全读写主配置组。请退出 BGI 后重新打开，或使用原生右键设置。"}),409);}
  }
  [STAThread] public static void ShowConfig(string root){
    Application.EnableVisualStyles();
    using(var w=new CultivationForm(root))w.ShowDialog();
  }
}
