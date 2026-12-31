using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using Obj=System.Collections.Generic.Dictionary<string,object>;

public sealed class GroupSettings {
  public const string Plugin="GenshinCultivationPlanner-Community";
  public const string Group="角色一键养成增强版";
  readonly string groupFile, backups, assets;
  readonly JavaScriptSerializer json=new JavaScriptSerializer();
  readonly HashSet<string> fields=new HashSet<string>();
  byte[] original;
  Obj group,project,initial;
  string bound="";
  public string LastBackup {get;private set;}
  public static void RequireIdle(){
    foreach(var n in new[]{"BetterGI","BetterGenshinImpact"}){
      using(var p=Process.GetProcessesByName(n).FirstOrDefault()){
        if(p!=null)throw new InvalidOperationException("请先退出 BGI（包括托盘），再打开桌面配置。未更改任何文件。");
      }
    }
  }
  static string Safe(string path){
    if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new InvalidOperationException("设置目录有链接，已取消。");
    return path;
  }
  static string Text(Obj o,string k){
    object x;
    return o!=null&&o.TryGetValue(k,out x)?x as string??"":"";
  }
  static Obj GetSettings(Obj p){
    object x;
    if(!p.TryGetValue("jsScriptSettingsObject",out x)||x==null)return new Obj();
    if(!(x is Obj))throw new InvalidOperationException("配置对象格式异常。");
    return (Obj)x;
  }
  static string Decode(byte[] b){return new UTF8Encoding(false,true).GetString(b).TrimStart('\uFEFF');}
  public GroupSettings(string path){
    RequireIdle();
    var root=Safe(Path.GetFullPath(path));
    Safe(Path.Combine(root,"BetterGI.exe"));
    var user=Safe(Path.Combine(root,"User"));
    userDir=user;groups=Path.Combine(user,"ScriptGroup");flowDir=Path.Combine(user,"OneDragon");
    var plugin=Safe(Path.Combine(Safe(Path.Combine(user,"JsScript")),Plugin));
    var manifest=json.DeserializeObject(File.ReadAllText(Safe(Path.Combine(plugin,"manifest.json")))) as Obj;
    if(Text(manifest,"version")!="1.0.0"||Text(manifest,"settings_html")!="settings/index.html"||
       (!Text(manifest,"description").Contains("R4") && Text(manifest,"name")!="甘霖养成规划助手"))throw new InvalidOperationException("未找到配套的甘霖养成规划助手 1.0，请先检查安装。");
    assets=Safe(Path.Combine(plugin,"settings"));
    groupFile=Safe(Path.Combine(Safe(Path.Combine(user,"ScriptGroup")),Group+".json"));
    backups=Path.Combine(user,"BGICommunityBackups");
    original=File.ReadAllBytes(groupFile);
    group=json.DeserializeObject(Decode(original)) as Obj;
    if(Text(group,"name")!=Group)throw new InvalidOperationException("配置组名称不符，未写入。");
    var match=((object[])group["projects"]).OfType<Obj>().Where(p=>Text(p,"folderName")==Plugin&&Text(p,"type")=="Javascript").ToArray();
    if(match.Length!=1)throw new InvalidOperationException("主组中没有唯一的增强版入口。请用 BGI 原生设置。");
    project=match[0];initial=GetSettings(project);
    var action=Text(initial,"dailyAction");
    if(action.Contains("智能树脂")||action.Contains("智能材料"))throw new InvalidOperationException("独立每日组不接受桌面编辑。");
    bound=Text(initial,"planKey");
    foreach(Obj f in (object[])json.DeserializeObject(File.ReadAllText(Safe(Path.Combine(plugin,"settings.json")))))
        if(Text(f,"type")!="separator")fields.Add(Text(f,"name"));
  }
  void Fresh(){
    RequireIdle();
    Safe(Path.GetDirectoryName(groupFile));
    if(!File.ReadAllBytes(Safe(groupFile)).SequenceEqual(original))throw new InvalidOperationException("配置组已有变更，请重新打开。");
    if(File.Exists(Path.Combine(assets,"..","record","daily-plans.json.lock")))throw new InvalidOperationException("AI 正在更新共享计划。");
  }
  public string Read(){Fresh();return json.Serialize(initial);}
  public byte[] Asset(string name){
    if(!new[]{"index.html","style.css","app.js","plan.js","fields.json","plan.schema.json","example.json","catalog.json","policy.js","r4.js","ganlin.json","AI-guide.md","ganyu.png","modes.schema.json"}.Contains(name)
       && !(Regex.IsMatch(bound,"\\A[0-9a-f]{16,32}\\z")&&(name=="routes-"+bound+".json"||name=="progress-"+bound+".json"||name=="view-"+bound+".json")))return null;
    var f=Path.Combine(assets,name);
    return File.Exists(f)?File.ReadAllBytes(Safe(f)):null;
  }
  public void Save(string payload){
    if(payload.Length>524288)throw new InvalidOperationException("设置内容过长。");
    var incoming=json.DeserializeObject(payload) as Obj;
    if(incoming==null||!incoming.ContainsKey("planJson")||!(incoming["planJson"] is string))throw new InvalidOperationException("配置格式错误。");
    var plan=Text(incoming,"planJson");
    if(plan!=""){
      var obj=json.DeserializeObject(plan) as Obj;
      if(obj==null||!obj.ContainsKey("heroes")||!(obj["heroes"] is object[])||((object[])obj["heroes"]).Length==0)throw new InvalidOperationException("联合目标格式错误。");
    }
    var key=Text(incoming,"planKey");
    if(!Regex.IsMatch(key,"\\A[0-9a-f]{16,32}\\z")||(bound!=""&&bound!=key))throw new InvalidOperationException("绑定码不符。");
    var next=new Obj(initial);
    foreach(var pair in incoming){
      if(!fields.Contains(pair.Key))continue;
      if(!(pair.Value is string)&&!(pair.Value is bool)&&!(pair.Value is int))throw new InvalidOperationException("设置类型不符。");
      next[pair.Key]=pair.Value;
    }
    var mode=Text(next,"dailyAction");
    if(mode.Contains("智能树脂")||mode.Contains("智能材料"))throw new InvalidOperationException("每日独立入口请在 BGI 中配置。");
    using(var lck=new FileStream(groupFile+".cultivation.lock",FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose)){
      Fresh();
      var view=Asset("view-"+key+".json");
      if(view!=null){
        var v=json.DeserializeObject(Decode(view)) as Obj;
        if(v==null||!v.ContainsKey("rev")||Convert.ToString(v["rev"])!=Convert.ToString(next["planRev"]))throw new InvalidOperationException("共享计划已更新，请重开核对。");
      }
      var id=Guid.NewGuid().ToString("N");
      Directory.CreateDirectory(backups);
      var save=Path.Combine(Safe(backups),"cultivation-group-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+id+".json");
      string temp=groupFile+"."+id+".tmp";
      try{
        project["jsScriptSettingsObject"]=next;
        var bytes=new UTF8Encoding(false,true).GetBytes(json.Serialize(group));
        using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){output.Write(bytes,0,bytes.Length);output.Flush(true);}
        Fresh();
        File.Replace(temp,groupFile,save);
        LastBackup=save;original=bytes;initial=next;bound=key;
      }finally{if(File.Exists(temp))File.Delete(temp);}
    }
  }

  // Only IDs, task names and enable flags cross the desktop boundary.
  const string Resin="角色养成增强版｜智能树脂与每日补委托", Gather="角色养成增强版｜智能材料采集";
  readonly Dictionary<string,string> flowPaths=new Dictionary<string,string>();
  readonly Dictionary<string,byte[]> flowBytes=new Dictionary<string,byte[]>();
  string flowDir,groups;
  string Token(){return Guid.NewGuid().ToString("N");}
  Obj LoadFlow(byte[] data){
    var f=json.DeserializeObject(Decode(data)) as Obj;
    if(f==null||String.IsNullOrWhiteSpace(Text(f,"Name"))||!(f["TaskEnabledList"] is Obj)||!(f["TaskDefinitions"] is Obj)||!(f["TaskOrder"] is object[]))
      throw new InvalidOperationException("一条龙配置格式不支持。");
    var d=(Obj)f["TaskDefinitions"];var flags=(Obj)f["TaskEnabledList"];var seen=new HashSet<string>();
    foreach(var raw in (object[])f["TaskOrder"]){
      var id=raw as string;
      if(String.IsNullOrWhiteSpace(id)||!seen.Add(id)||String.IsNullOrWhiteSpace(Text(d,id))||!(flags[id] is bool))throw new InvalidOperationException("任务顺序、名称或状态不完整。");
    }
    if(seen.Count!=d.Count||seen.Count!=flags.Count)throw new InvalidOperationException("任务定义与排列不一致。");
    return f;
  }
  object[] Rows(Obj f){
    var d=(Obj)f["TaskDefinitions"];var flags=(Obj)f["TaskEnabledList"];
    return ((object[])f["TaskOrder"]).Select(i=>{var name=(string)d[(string)i];int k=ClashKind(name);return (object)new{id=(string)i,name=name,enabled=flags[(string)i],conflict=k==1,conflictProblem=k==2};}).ToArray();
  }
  readonly Dictionary<string,byte[]> groupSnapshot=new Dictionary<string,byte[]>();
  const string NewResin="甘霖养成规划助手｜智能树脂与养成",Commission="甘霖养成规划助手｜智能补委托",NewGather="甘霖养成规划助手｜智能材料采集";
  static readonly string[] Smart={NewResin,Commission,NewGather};
  static readonly string[] Clash={"合成树脂","自动秘境","自动首领讨伐","自动地脉花","自动幽境危战",Resin,Gather,"每日-历练点不足补委托","自动每日委托","测试-0.9.6智能树脂","测试-0.9.6智能材料采集"};
  int ClashKind(string name){
    if(Smart.Contains(name))return 0;
    if(!String.IsNullOrWhiteSpace(name)&&Path.GetFileName(name)==name&&!name.Contains(":")){
      try{var path=Path.Combine(Safe(groups),name+".json");if(File.Exists(path)){
        var def=json.DeserializeObject(Decode(File.ReadAllBytes(Safe(path)))) as Obj;
        if(Text(def,"name")==name&&def["projects"] is object[]){var enabled=((object[])def["projects"]).OfType<Obj>().Where(x=>Text(x,"status")=="Enabled").ToArray();
          var count=enabled.Count(x=>Text(x,"type")=="Javascript"&&(Text(x,"folderName")==Plugin||Text(x,"folderName")=="AutoCommissionNova"));
          if(count>0)return count==enabled.Length?1:2;
        }
      }}catch{if(Clash.Contains(name))return 2;}
    }
    return Clash.Contains(name)?1:0;
  }
  string userDir;
  public string Strategy(string file,bool allowCopy){
    Fresh();
    var root=Safe(Path.Combine(userDir,"AutoFight"));
    var input=Safe(Path.GetFullPath(file));
    var parent=Path.GetDirectoryName(input);
    while(!String.IsNullOrEmpty(parent)){Safe(parent);parent=Path.GetDirectoryName(parent);}
    var name=Path.GetFileName(input);
    if(input.StartsWith(@"\\")||input.Substring(2).Contains(":")||!Regex.IsMatch(name,@"^[\p{L}\p{N} _()（）·-]+\.(txt|json)$",RegexOptions.IgnoreCase)||new FileInfo(input).Length>524288||new FileInfo(input).Length==0)throw new InvalidOperationException("只支持本地 TXT / JSON 策略，请检查文件名或大小。");
    var bytes=File.ReadAllBytes(input);var text=Decode(bytes);
    if(text.Contains("\0")||String.IsNullOrWhiteSpace(text))throw new InvalidOperationException("无效文本。");
    if(input.EndsWith(".json",StringComparison.OrdinalIgnoreCase))json.DeserializeObject(text);
    if(input.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase))return input.Substring(root.Length+1).Replace('\\','/');
    if(!allowCopy)throw new InvalidOperationException("需确认复制。");
    var dest=Path.Combine(root,name);var tmp=Path.Combine(root,Token()+".tmp");
    if(File.Exists(dest))throw new InvalidOperationException("同名策略已存在，不覆盖。");
    Fresh();try{using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))f.Write(bytes,0,bytes.Length);
      Fresh();File.Move(tmp,dest);}finally{if(File.Exists(tmp))File.Delete(tmp);}
    return name;
  }
  public string PickStrategy(){
    using(var picker=new System.Windows.Forms.OpenFileDialog()){
      picker.Filter="本地策略|*.txt;*.json";picker.InitialDirectory=Path.Combine(userDir,"AutoFight");
      if(picker.ShowDialog()!=System.Windows.Forms.DialogResult.OK)return "{}";
      if(!picker.FileName.StartsWith(picker.InitialDirectory+"\\",StringComparison.OrdinalIgnoreCase)
        &&System.Windows.Forms.MessageBox.Show("只导入自己信任的策略。复制到 BGI 的 AutoFight 目录？同名文件不会被覆盖。","确认导入",System.Windows.Forms.MessageBoxButtons.YesNo)!=System.Windows.Forms.DialogResult.Yes)return "{}";
      return json.Serialize(new {name=Strategy(picker.FileName,true)});
    }
  }
  // 以首个新增 GUID 定位不可变收据。即使 BGI 重写 JSON 也无需自定义 OneDragon 字段。
  Obj Receipt(Obj f){
    var d=(Obj)f["TaskDefinitions"];
    var ids=d.Where(x=>Smart.Contains(x.Value as string)).ToArray();
    if(ids.Length==0)return null;
    if(ids.Length!=3||Smart.Any(t=>ids.Count(k=>(string)k.Value==t)!=1))throw new InvalidOperationException("方案存在部分或重复接入。");
    var id=ids.First(x=>(string)x.Value==NewResin).Key;
    if(!Regex.IsMatch(id,"^[a-fA-F0-9-]{36}$"))throw new InvalidOperationException("接入标识不符。");
    var path=Path.Combine(Safe(backups),"ganlin-"+id+".json");
    if(!File.Exists(path))throw new InvalidOperationException("缺少接入凭据，不能推断归属。");
    var rec=(Obj)json.DeserializeObject(Decode(File.ReadAllBytes(Safe(path))));
    if(Text(rec,"name")!=Text(f,"Name")||ids.Any(x=>Text((Obj)rec["added"],x.Key)!=(string)x.Value))throw new InvalidOperationException("接入记录与当前方案不符。");
    return rec;
  }
  object Info(Obj f){
    try{
      var rec=Receipt(f);return new {connected=rec!=null,restore=rec==null?null:rec["restore"],problem=""};
    }catch{return new{connected=false,problem="接入记录不完整，请在 BGI 核对后再操作。"};}
  }
  string VerifyNew(string name,Obj p){
    if(Text(p,"type")!="Javascript"||Text(p,"status")!="Enabled"||!Object.Equals(p["runNum"],1))return "";
    var s=GetSettings(p);
    if(name==Commission){
      var manifest=Path.Combine(Safe(Path.Combine(Safe(Path.Combine(userDir,"JsScript")),"AutoCommissionNova")),"manifest.json");
      var m=(Obj)json.DeserializeObject(File.ReadAllText(Safe(manifest)));
      return Text(m,"version")=="1.0.5"&&Text(p,"folderName")=="AutoCommissionNova"&&Object.Equals(s["checkEncounterPoints"],true)&&Object.Equals(s["showConfigEditor"],false)&&Text(s,"runMode")=="运行自动每日委托"?"已核对":"";
    }
    return Text(p,"folderName")==Plugin&&Text(s,"dailyAction")==(name==NewResin?Resin:Gather)&&Object.Equals(s["executionConfirmed"],true)?"已核对":"";
  }
  string GroupState(string name){
    try{
      Safe(groups);
      var file=Safe(Path.Combine(groups,name+".json"));
      var data=File.ReadAllBytes(file);
      if(groupSnapshot.ContainsKey(name)&&!groupSnapshot[name].SequenceEqual(data))return "";
      groupSnapshot[name]=data;
      var definition=json.DeserializeObject(Decode(data)) as Obj;
      if(Text(definition,"name")!=name)return "";
      var list=((object[])definition["projects"]).Cast<Obj>().ToArray();
      if(Smart.Contains(name))return list.Length==1?VerifyNew(name,list[0]):"";
      if(list.Length<1||list.Length>(name==Resin?2:1))return "";
      var p=list[0];var s=GetSettings(p);
      if(Text(p,"folderName")!=Plugin||Text(p,"type")!="Javascript"||Text(p,"status")!="Enabled"||Text(s,"dailyAction")!=name||!Object.Equals(s["executionConfirmed"],true)||!Object.Equals(p["runNum"],1))return "";
      if(list.Length==1)return "已核对组";
      var c=list[1];if(Text(c,"folderName")!="AutoCommissionNova"||Text(c,"type")!="Javascript")return "";
      if(Text(c,"status")=="Disabled")return "补委托未启用";
      var sc=GetSettings(c);
      if(Text(c,"status")!="Enabled"||!Object.Equals(sc["checkEncounterPoints"],true)||!Object.Equals(sc["showConfigEditor"],false)||!Object.Equals(c["runNum"],1))return "";
      return "独立补委托已启用，请核对地区、队伍和历练点";
    }catch{return "";}
  }
  Dictionary<string,string> FlowNames(){
    Safe(flowDir);
    var names=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    foreach(var p in Directory.GetFiles(flowDir,"*.json")){
      var f=json.DeserializeObject(Decode(File.ReadAllBytes(Safe(p)))) as Obj;
      var name=Text(f,"Name").Trim();
      if(name==""||names.ContainsKey(name))throw new InvalidOperationException("一条龙名称缺失或重复，请先在 BGI 处理。");
      names.Add(name,p);
    }
    return names;
  }
  public string Flows(){
    Fresh();groupSnapshot.Clear();flowPaths.Clear();flowBytes.Clear();
    var list=new List<object>();
    if(Directory.Exists(flowDir))foreach(var pair in FlowNames()){
      var token=Token();var bytes=File.ReadAllBytes(Safe(pair.Value));var f=LoadFlow(bytes);
      if(Text(f,"Name")!=pair.Key)throw new InvalidOperationException("方案名称变化，请重载。");
      flowPaths.Add(token,pair.Value);flowBytes.Add(token,bytes);
      list.Add(new {token=token,name=pair.Key,rows=Rows(f),info=Info(f),resume=Text(f,"NextTaskId")!=""});
    }
    return json.Serialize(new{items=list,ready=Smart.All(t=>GroupState(t)!=""),resin=GroupState(Resin),gather=GroupState(Gather)});
  }
  string undoPath,undoFile; byte[] undoData,undoExpected;
  public string CommitFlow(string req){
    Fresh();
    var request=json.DeserializeObject(req) as Obj;
    var token=Text(request,"token");
    if(!flowPaths.ContainsKey(token)||!Object.Equals(request["confirm"],true))throw new InvalidOperationException("请重新选择并确认方案。");
    var path=flowPaths[token];var before=flowBytes[token];var f=LoadFlow(before);
    var name=Text(f,"Name");
    if(name!=Text(request,"name")||Text(f,"NextTaskId")!="")throw new InvalidOperationException("名称不符或有断点，请在 BGI 处理。");
    bool undo=Text(request,"action")=="undo";
    byte[] after;
    if(undo){
      if(path!=undoPath||!before.SequenceEqual(undoExpected)||!File.ReadAllBytes(Safe(undoFile)).SequenceEqual(undoData))throw new InvalidOperationException("回滚基线变化，请保留备份。");
      after=undoData;
    }else{
      var d=(Obj)f["TaskDefinitions"];var flags=(Obj)f["TaskEnabledList"];
      var order=new List<string>();var active=new List<string>();
      var rec=Receipt(f);
      var joining=Text(request,"action")=="connect";var removing=Text(request,"action")=="disconnect";
      if((joining&&rec!=null)||(removing&&rec==null))throw new InvalidOperationException("方案接入状态变化。");
      var added=new Obj();var restore=new Obj();
      if(joining){
        if(Smart.Any(x=>GroupState(x)==""))throw new InvalidOperationException("需要先创建并核验三个独立组及补委托配置。");
        foreach(var pair in d){int k=ClashKind((string)pair.Value);if(k==2&&Object.Equals(flags[pair.Key],true))throw new InvalidOperationException("混合任务组含有重复养成/补委托，请先拆分或停用。");if(k==1)restore[pair.Key]=new Obj{{"name",pair.Value},{"enabled",flags[pair.Key]}};}
      }
      if(removing){
        foreach(var pair in (Obj)rec["added"]){d.Remove(pair.Key);flags.Remove(pair.Key);}
        foreach(var pair in (Obj)rec["restore"]){
          var saved=(Obj)pair.Value;
          if(Text(d,pair.Key)!=Text(saved,"name")||!Object.Equals(flags[pair.Key],false))throw new InvalidOperationException("原体力任务发生变更，停止恢复。");
          flags[pair.Key]=saved["enabled"];
        }
      }
      var existing=d.Count;
      foreach(Obj row in (object[])request["rows"]){
        string id=Text(row,"id"),task=Text(row,"name");
        if(id==""){
          if((joining?!Smart.Contains(task):task!=Resin&&task!=Gather)||d.Values.Contains(task)||GroupState(task)=="")throw new InvalidOperationException("新增项目只接受已核验的独立组。");
          id=Guid.NewGuid().ToString();d.Add(id,task);if(joining)added.Add(id,task);
        }else if(Text(d,id)!=task||!flags.ContainsKey(id))throw new InvalidOperationException("任务身份不符。");
        if((removing||joining&&!added.ContainsKey(id))&&(!Object.Equals(row["enabled"],joining&&restore.ContainsKey(id)?false:flags[id])||id!=((object[])f["TaskOrder"]).Cast<string>().Where(k=>d.ContainsKey(k)).ElementAt(order.Count(k=>!added.ContainsKey(k)))))throw new InvalidOperationException("不允许附带其他修改。");
        if(order.Contains(id)||!(row["enabled"] is bool))throw new InvalidOperationException("重复任务或状态错误。");
        order.Add(id);flags[id]=row["enabled"];
        if((bool)flags[id]){
          if((task==Resin||task==Gather||Smart.Contains(task))&&(active.Contains(task)||GroupState(task)==""))throw new InvalidOperationException("养成组重复、缺失或配置不安全。");
          active.Add(task);
        }
      }
      if(order.Count!=d.Count||order.Count<existing)throw new InvalidOperationException("不能移除原有任务。");
      if(active.Contains(Resin)&&active.Any(t=>new[]{"合成树脂","自动秘境","自动首领讨伐","自动幽境危战","自动地脉花"}.Contains(t)))throw new InvalidOperationException("检测到重复体力任务，请先停用冲突项。");
      if(joining){
        var sequence=order.Select(k=>Text(d,k)).ToList();
        if(added.Count!=3||Smart.Any(x=>!active.Contains(x))||active.Contains(Gather)||sequence.Count(x=>x=="领取每日奖励")!=1||sequence.IndexOf(Commission)+1!=sequence.IndexOf("领取每日奖励"))throw new InvalidOperationException("缺少独立组或补委托顺序不符。");
      }
      if((rec!=null&&!removing||joining)&&active.Any(k=>ClashKind(k)>0))throw new InvalidOperationException("检测到重复体力或采集任务。");
      if(!removing&&(rec!=null||joining)){
        var seq=order.Select(k=>Text(d,k)).ToList();
        if(seq.IndexOf("领取每日奖励")<0||seq.IndexOf(Commission)>seq.IndexOf("领取每日奖励"))throw new InvalidOperationException("补委托应在领取每日奖励前。");
      }
      if(joining){
        Directory.CreateDirectory(backups);
        string key=added.First(x=>(string)x.Value==NewResin).Key;
        var proof=Encoding.UTF8.GetBytes(json.Serialize(new{name=name,added=added,restore=restore}));
        using(var dest=new FileStream(Path.Combine(Safe(backups),"ganlin-"+key+".json"),FileMode.CreateNew,FileAccess.Write,FileShare.None)){dest.Write(proof,0,proof.Length);dest.Flush(true);}
      }
      f["TaskOrder"]=order.ToArray();after=Encoding.UTF8.GetBytes(json.Serialize(f));
    }
    LoadFlow(after);
    var temp=path+"."+Token()+".tmp";Directory.CreateDirectory(backups);
    var backup=Path.Combine(Safe(backups),"one-dragon-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Token()+".json");
    using(var guard=new FileStream(path+".cultivation.lock",FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose)){
      try{
        using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(after,0,after.Length);stream.Flush(true);}
        Fresh();var names=FlowNames();
        if(!names.ContainsKey(name)||names[name]!=path||!before.SequenceEqual(File.ReadAllBytes(Safe(path))))throw new InvalidOperationException("方案改名、删除或内容变化，未写入。");
        if(!undo)foreach(var row in Rows(LoadFlow(after))){
          var current=(Obj)json.DeserializeObject(json.Serialize(row));var task=Text(current,"name");
          if((task==Resin||task==Gather||Smart.Contains(task))&&Object.Equals(current["enabled"],true)&&GroupState(task)=="")
            throw new InvalidOperationException("独立组已变化，未写入。");
        }
        RequireIdle();File.Replace(temp,path,backup);
        undoPath=undo?null:path;undoFile=backup;undoData=before;undoExpected=after;
        flowBytes[token]=after;
        var saved=LoadFlow(after);
        return json.Serialize(new {rows=Rows(saved),info=Info(saved),canUndo=!undo,backup=Path.GetFileName(backup)});
      }finally{if(File.Exists(temp))File.Delete(temp);}
    }
  }
}
