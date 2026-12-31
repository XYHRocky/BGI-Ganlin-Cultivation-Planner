// 仅分流和收紧授权。旧配置缺省仍走旧执行器。
import {current,budget,leyLineCountries} from './r4.js';
export function effectiveOptions(raw) {
 const s={...raw};
 if(s.ganlinV4){
  if(!/^\d+$/.test(String(s.ganlinBudget??200)))throw Error('预算格式不正确');
  budget(Number(s.ganlinBudget??200));s.ganlinLeyLineCountry=s.ganlinLeyLineCountry??'蒙德';if(!leyLineCountries.includes(s.ganlinLeyLineCountry))throw Error('未知地脉花地区');s.resinStrategy='仅原粹';
  // Only an explicitly re-saved configuration can widen a legacy shared budget.
  let model;try{model=JSON.parse(s.ganlinDrafts||'{}')?.resinModel}catch{}
  s.ganlinSeparateResin=model==='separate-v1';
  if(s.ganlinCondensed!=null&&typeof s.ganlinCondensed!=='boolean')throw Error('浓缩开关格式错误');
  if(s.ganlinFragile!=null&&typeof s.ganlinFragile!=='boolean')throw Error('脆弱开关格式错误');
  const f=String(s.ganlinFragileLimit??'2');if(!/^\d+$/.test(f)||!Number.isSafeInteger(Number(f))||Number(f)>1000)throw Error('每日脆弱树脂数量须为0至1000的整数');
  if(s.ganlinCurrent){
   if(!s.smartGather&&!s.gatheringTeamName?.trim())s.gatheringTeamName=current;
   if(!s.defaultBattleTeam?.trim())s.defaultBattleTeam=current;
  }
 }
 for(const k of ['resinEnabled','trainingDomains','inventoryPreviewOnly','smartGather','reduceMotion']){
  if(s[k]!=null&&typeof s[k]!=='boolean')throw Error(k+' 开关格式错误');
 }
 const team=String(s.defaultBattleTeam||'').trim();
 for(const k of ['domainTeamName','bossTeamName','monsterTeamName','artifactTeamName'])if(team&&!s[k]?.trim())s[k]=team;
 if(s.smartGather){
  const name=String(s.gatheringTeamName||'').trim();
  if(!name||name!==s.confirmGatherTeam||name!==s.gatheringTeamName||/[\r\n]/.test(name))throw Error('请填写专用采集队并再次输入完全相同的名称');
  if([s.domainTeamName,s.bossTeamName,s.monsterTeamName,s.artifactTeamName,team].some(x=>x?.trim()===name)||s.bossOverridesEnabled&&s.bossOverridesText?.includes(name))throw Error('专用采集队不能兼任战斗队');
 }
 if(s.inventoryPreviewOnly){s.gatheringRouteExecutionEnabled=false;s.monsterRouteExecutionEnabled=false;s.routeExecutionEnabled=false;s.resinEnabled=false}
 if(s.resinEnabled===false){
  s.bossRunMode='关闭 Boss';s.roleArtifactFillEnabled=false;s.artifactRunMode='关闭圣遗物填充';s.dailyFallback='保留树脂';s.trainingDomains=false;
 }
 if(s.trainingDomains===false)s.domainExecutionEnabled=false;
 return s;
}
export function exactSubscriptions(items){
 return [...new Set(items.filter(i=>i.status==='尚未订阅').flatMap(i=>i.paths??[]).filter(p=>typeof p==='string'&&/^pathing\/(地方特产|敌人与魔物)\//u.test(p)&&!/[\\:#?\x00-\x1f]/.test(p)&&p.split('/').every(k=>k&&k!=='.'&&!k.includes('..'))))];
}

export function routeImportUri(paths){
 const clean=exactSubscriptions([{status:'尚未订阅',paths}]);if(!Array.isArray(paths)||!clean.length||clean.length!==new Set(paths).size)throw Error('订阅目录无效');
 return 'bettergi://script?import='+encodeURIComponent(btoa(encodeURIComponent(JSON.stringify(clean))));
}

export function routeScope(s){
 // 仅涉及目标，不记录账户、队伍、策略或本机路径。
 if(s.planJson?.trim())return {joint:String(s.planJson).trim()};
 return Object.fromEntries(['runPurpose','targetInputMode','selectedCharacter','materialInventoryTargets','selectedWeapon','weaponLevelRange','autoNormalAttackTargetLevel','autoElementalSkillTargetLevel','autoElementalBurstTargetLevel','overlayProgress','autoCharacterTargetLevel','autoWeaponMode','autoWeaponTargetLevel'].map(k=>[k,String(s[k]??'')]));
}

export function checkModules(raw,daily){
 if(!raw.ganlinV4)return raw;
 const flags=daily?.routeFlags??raw;
 return {...raw,gatheringRouteExecutionEnabled:flags.gatheringRouteExecutionEnabled===true,monsterRouteExecutionEnabled:flags.monsterRouteExecutionEnabled===true};
}
export function skipProof(s,names){
 return JSON.stringify([routeScope(s),!!s.gatheringRouteExecutionEnabled,!!s.monsterRouteExecutionEnabled,[...new Set(names)].sort()]);
}
export function blockRoutes(raw,report){
 if(!raw.ganlinV4||!report)return false;
 if(report.items.some(x=>['库存未识别','路线读取失败'].includes(x.status)))return true;
 const missing=report.items.filter(x=>['覆盖路径无效','尚未订阅','无可靠匹配','缺少官方索引'].includes(x.status));
 if(!missing.length)return false;
 try{return raw.ganlinSkipMissing!==true||JSON.parse(raw.ganlinDrafts).skipProof!==skipProof(raw,missing.map(x=>x.name))}
 catch{return true}
}
