import { createRouteCooldownTracker } from './route-cooldown.js';
export function inspectRoutes({plan,materials,sources,settings,offset,file,inventory}) {
  const index=file.IsFile('data/route-index.json') ? JSON.parse(file.readTextSync('data/route-index.json')) : {};
  const tracker=createRouteCooldownTracker({enabled:settings.routeCooldownEnabled!==false && !!plan.routes?.matched?.length,
    ruleData:plan.routes?.matched?.length?JSON.parse(file.readTextSync('data/route-cooldown-rules.json')):null,
    serverOffsetMs:offset,account:settings.routeCooldownAccount,exists:p=>file.IsFile(p),read:p=>file.readTextSync(p)});
  const list=[];
  for(const id of Object.keys(plan.requirements)){
    const source=sources[id];
    if(!source || !['localSpecialty','monster'].includes(source.type))continue;
    if(!plan.displayShortages.some(x=>String(x.materialId)===id))list.push({name:materials[id].name,status:'目标已达或可折算'});
  }
  for(const s of plan.displayShortages){
    const id=String(s.materialId),name=materials[id]?.name;
    const m=plan.routes?.matched?.find(x=>String(x.materialId)===id);
    const missing=plan.routes?.missing?.find(x=>String(x.materialId)===id);
    const source=sources[id];
    if(!m&&!missing&&!['localSpecialty','monster'].includes(source?.type))continue;
    const {options,note,referencePaths}=compareCatalog(index,source?.routeNames??[name]);
    let status='无可靠匹配',expires=null;
    if(s.status==='unknown'||inventory[id]==null)status='库存未识别';
    else if(plan.routes?.error)status='路线读取失败';
    else if(m){
      const decisions=m.paths.map(p=>tracker.decision({type:m.type,materials:[{name}]},p));
      const enabled=m.type==='monster'?settings.monsterRouteExecutionEnabled:settings.gatheringRouteExecutionEnabled;
      if(!decisions.some(d=>d.ready)){status='冷却';expires=decisions.map(d=>d.nextRefreshAt).sort()[0]}
      else status=enabled?'已订阅':'已订阅，未启用';
    }else if(missing?.source==='manualOverride')status='覆盖路径无效';
    else if(options.length)status='尚未订阅';
    else if(!index.commit)status='缺少官方索引';
    list.push({name,status,expires,...(status==='无可靠匹配'?{note,referencePaths}:{}),paths:status==='尚未订阅'?options:[]});
  }
  return {source:index.commit??null,reference:index.reference?.commit??null,items:list};
}

// 仅比较经过构建元数据核验的精确目录。快照中的缺失不表示线上永远没有路线。
export function compareCatalog(index,names){
 const lookup=obj=>[...new Set(names.flatMap(n=>Object.hasOwn(obj?.paths??{},n)?obj.paths[n]:[]))];
 const options=lookup(index),ref=index.reference,known=lookup(ref);
 if(options.length)return {options,note:'本地官方目录精确匹配'};
 if(!index.commit)return {options,note:'缺少本地官方索引，先更新仓库'};
 if(ref?.commit&&ref.time>index.time&&known.length)return {options,note:'本地快照较旧，请先更新仓库',referencePaths:known};
 if(ref?.commit&&ref.time>=index.time&&!known.length)return {options,note:'官方参考快照无同名路线，当前线上未核实'};
 return {options,note:'本地未匹配，上游未核实'};
}
