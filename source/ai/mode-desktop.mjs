import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readMode,connection,applyOrder,taskNames,groupSets} from '../settings/r4.js';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const moduleKeys=['inventoryPreviewOnly','resinEnabled','trainingDomains','gatheringRouteExecutionEnabled','monsterRouteExecutionEnabled','ganlinBudget','ganlinLeyLineCountry','ganlinSkipMissing','dailyFallback','ganlinCondensed','ganlinFragile','ganlinFragileLimit'];
function invoke(base,q){
  if(process.platform!=='win32')throw Error('仅 Windows 支持桌面配置');
  const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const file=path.join(import.meta.dirname,'mode-bridge.ps1');
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-File',file],{input:JSON.stringify(q),encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,env:{...process.env,GANLIN_AI_ROOT:base}});
  if(r.status!==0)throw Error(r.stderr?.trim()||'桌面配置接口未成功，请确认 BGI 已退出');
  return JSON.parse(r.stdout.trim());
}
const readDraft=s=>JSON.parse(s.ganlinDrafts||'{}');
const modeOf=s=>s.planJson?'hero':s.runPurpose==='仅刷角色圣遗物'?'artifact':String(s.targetInputMode).startsWith('材料库存')?'material':'hero';
function safePlan(s){try{return s.planJson?JSON.parse(s.planJson):readDraft(s).plan??null}catch{return null}}
function publicGroup(s){return {mode:modeOf(s),hero:safePlan(s),material:s.materialInventoryTargets??'',resinModel:readDraft(s).resinModel??"legacy",artifact:JSON.parse(s.ganlinSets||'null')??readDraft(s).sets??[],budget:Number(s.ganlinBudget??200),dailyAction:s.dailyAction??'常规运行',modules:Object.fromEntries(moduleKeys.filter(k=>s[k]!=null).map(k=>[k,s[k]])),executionConfirmed:s.executionConfirmed===true}}
function groupPayload(s,p,db,version){
  const drafts=readDraft(s),old=modeOf(s);
  drafts[old]=Object.fromEntries(moduleKeys.filter(k=>s[k]!=null).map(k=>[k,s[k]]));
  if(s.planJson)drafts.plan=JSON.parse(s.planJson);
  if(s.ganlinSets)drafts.sets=JSON.parse(s.ganlinSets);
  delete drafts.skipProof;
  const normal={inventoryPreviewOnly:false,resinEnabled:true,trainingDomains:true,gatheringRouteExecutionEnabled:p.mode!=='artifact',monsterRouteExecutionEnabled:p.mode!=='artifact',ganlinBudget:'200',ganlinLeyLineCountry:'蒙德',ganlinSkipMissing:false,dailyFallback:'保留树脂',ganlinCondensed:false,ganlinFragile:false,ganlinFragileLimit:'2'};
  const next={...normal,...(drafts[p.mode]??{})};
  next.ganlinBudget=String(p.budget??p.plan?.budget??200);
  if(p.resin){next.ganlinCondensed=p.resin.condensed;next.ganlinFragile=p.resin.fragile;next.ganlinFragileLimit=String(p.resin.fragileDailyMax);if(p.resin.leyLineCountry!==undefined)next.ganlinLeyLineCountry=p.resin.leyLineCountry}
  next.ganlinV4=true;next.ganlinCurrent=true;if(p.resin||drafts.resinModel==="separate-v1"||!next.ganlinCondensed&&!next.ganlinFragile)drafts.resinModel="separate-v1";next.ganlinSkipMissing=false;
  next.dailyAction='常规运行';
  next.planKey=s.planKey||sha(['ganlin',s,p]).slice(0,32);
  next.planRev=String(s.planRev??0);
  next.resinStrategy='仅原粹';
  next.runPurpose=p.mode==='artifact'?'仅刷角色圣遗物':'正常培养';
  next.targetInputMode=p.mode==='material'?'材料库存目标（跳过角色识别）':'读取档案并执行';
  next.planJson='';
  next.ganlinSets='';
  if(p.mode==='hero'){
    const h={...p.plan,budget:p.plan.budget??200};
    next.dailyFallback=h.fallback??next.dailyFallback;
    next.planJson=JSON.stringify(h);
    drafts.plan=h;
  }else if(p.mode==='material'){
    next.materialInventoryTargets=p.materials.map(x=>x.name+'='+x.count).join(';');
  }else {
    groupSets(p.sets,db.sets,version);next.ganlinSets=JSON.stringify(p.sets);drafts.sets=p.sets;
    next.gatheringRouteExecutionEnabled=false;next.monsterRouteExecutionEnabled=false;
  }
  drafts[p.mode]=Object.fromEntries(moduleKeys.map(k=>[k,next[k]]));
  if(p.mode!=='artifact')drafts.savedDaily=p.mode;
  next.ganlinDrafts=JSON.stringify(drafts);
  return next;
}
export function previewMode(snapshot,p,db,version){
  const s=JSON.parse(snapshot.group);
  if(p.mode!=='daily'){
    const payload=groupPayload(s,p,db,version);
    return {kind:'group',expected:snapshot.group,payload,before:publicGroup(s),after:publicGroup({...s,...payload})};
  }
  const matches=snapshot.flows.filter(f=>f.name===p.name);
  if(matches.length!==1)throw Error('一条龙方案名称必须精确、唯一');
  const f=matches[0];
  if(f.resume||f.info?.problem)throw Error('方案存在断点或接入异常');
  const change=!!f.info?.connected!==p.connect;
  if(change&&p.connect&&!snapshot.ready)throw Error('请先创建并核对三个独立任务');
  const expected=!change?f.rows:p.connect?connection(f.rows):f.rows.filter(t=>!taskNames.includes(t.name)).map(t=>({...t,enabled:f.info.restore?.[t.id]?.enabled??t.enabled}));
  const rows=applyOrder(expected,p.tasks);
  if(change&&rows.some((r,i)=>r.name!==expected[i].name||r.enabled!==expected[i].enabled))throw Error('接入/取消与改序启停必须分别确认');
  return {kind:'flow',expected:f.stamp,name:f.name,action:change?(p.connect?'connect':'disconnect'):'edit',rows,before:{name:f.name,connected:!!f.info.connected,rows:f.rows},after:{name:f.name,connected:p.connect,rows}};
}
export function desktopModeCommand(op,arg,base,db,validate,schema,version){
  const snapshot=invoke(base,{op:'read'});
  if(op==='mode-read')return {group:publicGroup(JSON.parse(snapshot.group)),daily:snapshot.flows.map(({name,rows,info,resume})=>({name,rows,connected:!!info?.connected,problem:info?.problem??'',restore:info?.restore??null,resume})),ready:snapshot.ready,canLaunch:false};
  const p=readMode(arg.plan,db,validate,schema);
  const draft=previewMode(snapshot,p,db,version);
  const confirm=sha([p,draft.kind,draft.expected,draft.payload??draft.rows]);
  if(op==='mode-diff')return {before:draft.before,after:draft.after,confirm,canLaunch:false};
  if(op!=='mode-apply'||arg.confirm!==confirm)throw Error('先核对对应预览，再确认完全相同的计划');
  const r=invoke(base,draft.kind==='group'?{op:'group',expected:draft.expected,payload:draft.payload}:{op:'flow',expected:draft.expected,name:draft.name,action:draft.action,rows:draft.rows});
  return {stored:true,result:r,backup:r.backup,canLaunch:false};
}
