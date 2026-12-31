import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash,randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {readMode} from '../settings/r4.js';
import {desktopModeCommand} from './mode-desktop.mjs';
import {effectiveOptions} from '../settings/policy.js';
import { validatePlan,assertKey,publicPlan,pendingHint,strategyIssue } from '../settings/plan.js';
const parse=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const fingerprint=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,24);
const schema=parse(new URL('../settings/plan.schema.json',import.meta.url));
const plugin='GenshinCultivationPlanner-Community';
function locate(){
  const dirs=process.env.BGI_ROOT?[process.env.BGI_ROOT]:[path.resolve(import.meta.dirname,'../../../..'),
    ...['Desktop/原神/BetterGI','Desktop/BetterGI','Downloads/BetterGI','AppData/Local/Programs/BetterGI'].map(p=>path.resolve(os.homedir(),p))];
  const found=[...new Set(dirs.map(d=>path.resolve(d)).filter(d=>fs.existsSync(path.join(d,'BetterGI.exe'))&&fs.existsSync(path.join(d,'User/JsScript',plugin,'manifest.json'))))];
  if(found.length!==1)throw Error('无法唯一定位增强版，请用安装后同目录的工具或设置 BGI_ROOT');
  const base=found[0],root=path.join(base,'User/JsScript',plugin);
  for(const p of ['User','User/JsScript','User/JsScript/'+plugin,'User/JsScript/'+plugin+'/record','User/JsScript/'+plugin+'/settings'])
    if(fs.lstatSync(path.join(base,p)).isSymbolicLink())throw Error('拒绝重解析路径');
  const m=parse(path.join(root,'manifest.json'));
  if(m.version!=='1.0.0'||m.settings_html!=='settings/index.html')throw Error('仅支持增强版 1.0 的本地计划');
  return {root,base,m};
}
function hostVersion(base){
  if(process.platform!=='win32')return null;
  const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command','[Diagnostics.FileVersionInfo]::GetVersionInfo($env:BGI_QA_BINARY).ProductVersion'],
    {encoding:'utf8',windowsHide:true,timeout:8000,env:{...process.env,BGI_QA_BINARY:path.join(base,'BetterGI.exe')}});
  return r.stdout?.trim().match(/^v?(\d+\.\d+\.\d+)/)?.[1]??null;
}
function idle(){
  if(process.platform!=='win32')throw Error('仅 Windows 支持写入');
  const r=spawnSync(path.join(process.env.SystemRoot,'System32/tasklist.exe'),['/FO','CSV','/NH'],{encoding:'utf8',windowsHide:true,timeout:8000});
  if(r.status!==0||!r.stdout.includes('","')||/^"Better(?:GI|GenshinImpact)\.exe"/im.test(r.stdout))throw Error('BGI 正在运行或状态未知。请退出 BGI 再交接计划');
}
function atomic(p,data){
  const tmp=p+'.'+randomUUID()+'.tmp';
  const fd=fs.openSync(tmp,'wx');
  try{fs.writeFileSync(fd,JSON.stringify(data,null,2));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  fs.renameSync(tmp,p);
}
function safe(p){if(fs.existsSync(p)&&fs.lstatSync(p).isSymbolicLink())throw Error('拒绝链接');return p}
function current(file){return fs.existsSync(safe(file))?parse(file):{version:1,profiles:{}}}
// 仅检查已绑定配置中的普通战斗脚本。绝不枚举目录、返回路径或接收客户端提供的路径。
function strategyStatus(base,config){
  const check=(raw)=>{
    const name=String(raw??'').trim();
    if(!name)return 'host_default';
    if(strategyIssue(name))return 'invalid';
    if(name==='根据队伍自动选择'||/^auto:/i.test(name))return 'auto_match_unverified';
    if(/^keymouse:/i.test(name))return 'host_only';
    const parts=name.split(/[/\\]/);
    if(parts.length>12||name.length>240)return 'invalid';
    let dir=path.join(base,'User');
    try{
      for(const part of ['AutoFight',...parts.slice(0,-1)]){
        dir=path.join(dir,part);
        const d=fs.lstatSync(dir);
        if(d.isSymbolicLink()||!d.isDirectory())return 'unverified';
      }
      const last=parts.at(-1);
      for(const file of (/\.(txt|json)$/i.test(last)?[last]:[last+'.json',last+'.txt'])){
        const entry=fs.lstatSync(path.join(dir,file),{throwIfNoEntry:false});
        if(entry)return entry.isFile()&&!entry.isSymbolicLink()?'file_present':'unverified';
      }
      return 'file_not_found_or_builtin';
    }catch{return 'unverified'}
  };
  return {domainTeamConfigured:!!config.domainTeamName?.trim(),domain:check(config.domainCombatStrategyName),
    artifact:check(config.artifactCombatStrategyName),boss:check(config.bossCombatStrategyName),
    note:'只核对已保存的文件名。内置策略、自动匹配、实际队伍和脚本内容需在 BGI 中确认。'};
}
function budgetView(data){
  if(!data)return null;
  const view={budgetMode:data.budgetMode==='separate-v1'?'separate-v1':null,date:/^\d{4}-\d{2}-\d{2}$/.test(data.date)?data.date:null};
  for(const k of ['used','pending','current','originalBefore','originalAfter','condensedBefore','condensedAfter','fragileUsed','fragilePending','fragileBefore','fragileAfter','condensedUsed','condensedPending','credit'])view[k]=Number.isSafeInteger(data[k])?data[k]:null;
  return view;
}
export function command(op,arg={}){
  if(op==='mode-schema')return parse(new URL('../settings/modes.schema.json',import.meta.url));
  if(op==='candidate'||op==='validate'&&arg.plan?.version===4){
    const proposal=readMode(arg.plan,parse(new URL('../settings/ganlin.json',import.meta.url)),validatePlan,schema);
    return {proposal,requiresUserImport:true,canLaunch:false,stored:false};
  }
  if(op==='schema')return schema;
  if(op==='validate')return validatePlan(arg.plan,schema);
  if(op==='example')return parse(new URL('../settings/example.json',import.meta.url));
  const {root,base,m}=locate();
  if(['mode-read','mode-diff','mode-apply'].includes(op))return desktopModeCommand(op,arg,base,parse(new URL('../settings/ganlin.json',import.meta.url)),validatePlan,schema,hostVersion(base));
  const record=n=>safe(path.join(root,'record',n+'.json'));
  const file=record('daily-plans'),state=current(file);
  if(state.version!==1||!state.profiles)throw Error('共享计划版本异常');
  const original=JSON.stringify(state);
  const accounts=Object.values(state.profiles).map(e=>({key:e.config.planKey||null,rev:Number(e.config.planRev||0),enabled:e.enabled}));
  if(op==='list'||(op==='doctor'&&!arg.key)){
    const scripts=[plugin,'AutoCommissionNova','WeeklyBoss'].filter(n=>fs.existsSync(path.join(base,'User/JsScript',n,'manifest.json')));
    let writable=true;try{idle()}catch{writable=false}
    return {version:m.version,bgiVersion:hostVersion(base),taskControl:false,scripts,accounts,writable,control:'仅本地计划。启动、停止请使用 BGI 调度器',unbound:'无绑定码时请先在完整养成组运行一次仅保存'};
  }
  if(op==='materials'){
    const materials=parse(path.join(root,'data/materials.json'));
    const ext=parse(path.join(root,'data/character-overlay.json'));
    for(const id of Object.keys(ext.materials))materials[id]??={name:ext.materialNames[id]};
    return Object.entries(materials).filter(([,m])=>m.name.includes(String(arg.name??''))).map(([id,m])=>({id,name:m.name,source:m.domainName??m.bossName??m.executionType}));
  }
  const key=assertKey(arg.key);
  const matches=Object.entries(state.profiles).filter(([,e])=>e.config.planKey===key);
  if(matches.length!==1||!/^[1-9]\d{8,9}$/.test(matches[0][0]))throw Error('未找到唯一绑定，请在增强版中保存长期设置');
  const [uid,e]=matches[0],view=publicPlan(e),rev=view.rev;
  if(op==='read')return view;
  const ledgerPath=record('joint-budget-'+uid);
  const ledgerNow=fs.existsSync(ledgerPath)?budgetView(parse(ledgerPath)):null;
  const safety=ledgerNow?.pending?{ledger:ledgerNow,warning:pendingHint}:null;
  const modules=()=>{
    const s=effectiveOptions(e.config);
    return {smartGather:!!s.smartGather,inventoryPreviewOnly:!!s.inventoryPreviewOnly,resinEnabled:s.resinEnabled!==false,trainingDomains:s.trainingDomains!==false,canLaunch:false,canEditTeams:false};
  };
  if(op==='doctor')return {modules:modules(),combat:strategyStatus(base,e.config),safety,taskControl:false};
  if(op==='progress'){
    const f=record('joint-progress-'+uid);
    if(!fs.existsSync(f))return {status:'暂无盘点',safety};
    const {time,stage,rows,weekly,closed,today,routes,ledger,budget,rev:r,inventoryChecks,unknown,code}=parse(f);
    return {time,stage,rows,weekly,closed,today,routes,ledger:ledgerNow??budgetView(ledger),budget,stale:r!==rev,
      unknown:unknown??rows?.some(x=>x.unknown?.length),inventoryChecks,code,safety};
  }
  if(!['diff','apply','undo','undo-preview'].includes(op))throw Error('不支持此操作');
  if(!Number.isSafeInteger(arg.rev)||rev!==arg.rev)throw Error('修订冲突，请重新读取');
  const undo=op.startsWith('undo');
  const backup=i=>record('backup-'+key+'-'+i);
  if(undo&&!fs.existsSync(backup(rev-1)))throw Error('没有可撤销的上一版');
  const patch=undo?parse(backup(rev-1)):null;
  const plan=undo&&patch.plan===null?null:validatePlan(undo?patch.plan:arg.plan,schema);
  if(plan&&!plan.heroes.some(h=>h.enabled!==false))throw Error('请至少启用一个角色，停用计划请在 BGI 操作');
  const next={...view,legacy:plan?undefined:patch?.legacy,rev:rev+1,plan,fallback:undo?patch.fallback:plan.fallback??view.fallback};
  if(!schema.properties.fallback.enum.includes(next.fallback))throw Error('备用项目无效');
  const flags=modules();
  const confirm=fingerprint([undo,view,next,flags,e.config]);
  if(op==='diff'||op==='undo-preview')return {before:view,after:next,confirm,safety,modules:flags,combat:strategyStatus(base,e.config),warning:plan?.weekly?.enabled?'仅手动规划，部分周本依赖专用队伍或策略，未实测可能打不过':'周本关闭'};
  if(arg.confirm!==confirm)throw Error('请先预览并确认对应变更');
  idle();
  const lock=file+'.lock',fd=fs.openSync(lock,'wx');
  try{
    if(fingerprint(current(file))!==fingerprint(state))throw Error('配置已变化，请重试');
    const live=record('daily-state-'+uid);
    if(fs.existsSync(live)&&Object.values(parse(live).stages??{}).some(x=>x.status==='running'))throw Error('有阶段未结束，请先通过 BGI 恢复');
    if(!fs.existsSync(backup(rev)))fs.writeFileSync(backup(rev),JSON.stringify(view),{flag:'wx'});
    else if(fingerprint(parse(backup(rev)))!==fingerprint(view))throw Error('旧备份冲突');
    e.config.planJson=plan?JSON.stringify(plan):'';
    e.config.planRev=String(rev+1);
    e.config.dailyFallback=next.fallback;
    idle();
    if(fingerprint(current(file))!==fingerprint(JSON.parse(original)))throw Error('并发写入冲突');
    atomic(file,state);
    try{atomic(safe(path.join(root,'settings','view-'+key+'.json')),next)}
    catch{return {...next,warning:'权威记录已更新，窗口投影未更新，请先重新打开检查，勿重试提交'}}
    return next;
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const [op,arg]=process.argv.slice(2);
    const input=arg==='-'?fs.readFileSync(0,'utf8'):arg||'{}';
    console.log(JSON.stringify(command(op,JSON.parse(input.replace(/^\uFEFF/,''))),null,2));
  }catch(e){console.error(e.code?'文件操作失败 '+e.code:e.message);process.exitCode=1}
}
