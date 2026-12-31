import { prepareAutomaticProfileRequest, readCharacterProfile, buildAutomaticProfileTargets } from './character-profile.js';
import { selectTravelerTalents } from './character-overlay.js';
import { expandTargets } from './requirements.js';
import { estimateDomainResin } from './estimate.js';
import { validatePlan, assertKey } from '../settings/plan.js';
import { serverDate } from './daily.js';

export function readGoals(raw,file) {
  if (!raw.planJson?.trim()) return null;
  if(raw.planKey) assertKey(raw.planKey);
  return validatePlan(raw.planJson,JSON.parse(file.readTextSync('settings/plan.schema.json')));
}
export function mergeWeapon(map,target,key,owner) {
  const old=map.get(key);
  if (!old) { target.owner=owner; map.set(key,target); return true; }
  const rank=(p,k)=>p[k]*2+Number(!!p[k+'Ascended']||p[k+'Limit']>p[k]);
  if(old.name!==target.name || rank(old.level,'current')!==rank(target.level,'current'))
    throw Error('共享武器的名称或当前进度冲突，请按实际武器分配共享编号');
  if(rank(target.level,'target')>rank(old.level,'target')) old.level=target.level;
  return false;
}
export async function readJoint({goals,service,rulebook,materials,overlay,recovery}) {
  const targets=[], summary=[], targetOutcomes=[], weapons=new Map();
  const names=goals.heroes.filter(h=>h.enabled!==false).map(h=>h.name);
  if(!names.length) throw Error('全部角色已停用，未执行');
  for(const h of goals.heroes.filter(h=>h.enabled!==false)){
    const w=h.weapon, manual=w && w.name!=='当前';
    const s={selectedCharacter:h.name,targetInputMode:'自动档案识别后执行',
      autoCharacterTargetLevel:String(h.level||20),autoNormalAttackTargetLevel:h.talents[0]||'不培养',
      autoElementalSkillTargetLevel:h.talents[1]||'不培养',autoElementalBurstTargetLevel:h.talents[2]||'不培养',
      autoWeaponMode:!w?'仅培养角色':manual?'培养角色和指定武器':'培养角色和当前佩戴武器',
      selectedWeapon:w?.name,autoWeaponTargetLevel:String(w?.target||90),
      weaponLevelRange:manual?w.current+(w.currentAscend?'后':'')+'>'+w.target+(w.ascend?'后':''):''};
    const req=prepareAutomaticProfileRequest(s,rulebook);
    const profile=await readCharacterProfile(service,req,new Date(),recovery);
    selectTravelerTalents(overlay,rulebook.characters[h.name],profile.elementType,materials);
    const gen=buildAutomaticProfileTargets(profile,s,rulebook,req);
    const failed=gen.targetOutcomes.find(o=>o.status==='failed');
    if(failed) throw Error(h.name+' 档案不完整，未执行：'+failed.message);
    summary.push(h.name+' · '+(h.level?h.level+'级'+(h.ascend?'已突破':''):'跳过等级')+' · 天赋 '+h.talents.join('/'));
    for(const target of gen.targets){
      target.owner=h.name;
      if(target.kind==='character' && !h.level) delete target.level;
      if(target.level && !(target.kind==='weapon' && manual)){
        const l=target.level, goal=target.kind==='character'?h:w;
        l.targetLimit=goal.ascend?l.targetLimit:l.target;
        if(l.target<=l.current && !(l.target===l.current && l.targetLimit>l.currentLimit)) delete target.level;
      }
      if(!target.level && !Object.keys(target.talents??{}).length) continue;
      if(target.kind==='weapon' && !mergeWeapon(weapons,target,w.shared?'shared:'+w.shared:'name:'+target.name,h.name)) continue;
      targets.push(target);
    }
    targetOutcomes.push({kind:'character',name:h.name,status:targets.some(t=>t.owner===h.name)?'pending':'completed',component:'joint'});
  }
  expandTargets(targets,rulebook);
  return {targets,names,targetOutcomes,targetSummary:summary,mode:'联合养成'};
}

// 账本仅在本次内存中计算。低品质需求全体保留后，余料方可向上折算。
import {prepared,cost} from '../settings/r4.js';
export function allocate(names,targets,book,stock,materials,recipes){
  const needs=[], balances={...stock}, rank={}, rows=names.map(name=>({name,items:[],need:0,missing:[],unknown:[],short:0}));
  expandTargets(targets,book).forEach(({requirements},i)=>{
    const owner=names.indexOf(targets[i].owner);
    for(const {materialId:id,count} of requirements){
      if(materials[id]?.status!=='excluded') needs.push({owner,id,count});else rows[owner].items.push({name:materials[id]?.name??id,excluded:true});
    }
  });
  const input=id=>recipes[id]?.inputs?.length===1 && recipes[id].resultCount===1 ? recipes[id].inputs[0] : null;
  const chain=id=>{const ids=[String(id)];while(input(id)){id=String(input(id).id);if(ids.includes(id)) throw Error('配方循环');ids.push(id)}return ids};
  function take(id,n){
    const got=Math.min(balances[id],n);
    balances[id]-=got;
    const r=input(id);
    return got+(r && n>got ? take(String(r.id),(n-got)*r.count)/r.count:0);
  }
  needs.sort((a,b)=>chain(a.id).length-chain(b.id).length || a.owner-b.owner);
  for(const {id,count,owner} of needs){
    const row=rows[owner], family=chain(id), name=materials[id]?.name??id;
    row.need+=count;
    const info={name,need:count,have:null,weight:cost(materials[id],count,family.length-1)};row.items.push(info);
    if(family.some(k=>!Number.isSafeInteger(stock[k])||stock[k]<0)){row.unknown.push(name);continue}
    const gap=count-take(id,count);info.have=count-gap;
    if(gap>1e-8){
      row.short+=gap;
      row.missing.push({id,name,count:Math.ceil(gap-1e-8)});
      for(const k of family)rank[k]=Math.min(rank[k]??Infinity,owner);
    }
  }
  for(const row of rows){
    row.prepared=prepared(row.items);
    row.inventoryStatus=row.unknown.length?'unknown':'confirmed';
    row.percent=row.unknown.length?null:row.need?Math.floor(100*(1-row.short/row.need)+1e-7):100;
  }
  return {rows,rank};
}

export function weeklyPlan(alloc,table,weekly,date) {
  const monday=new Date(date+'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  const week=monday.toISOString().slice(0,10);
  const verified=weekly?.week===week && weekly.enabled===true;
  const groups=new Map();
  for(const r of alloc.rows)for(const item of r.missing){
    const name=table[item.id];
    if(!name)continue;
    if(!groups.has(name))groups.set(name,{name,items:{},manual:true});
    const g=groups.get(name);
    g.items[item.name]=(g.items[item.name]??0)+item.count;
  }
  let discounts=verified?weekly.discounts:0,reserve=0;
  for(const g of groups.values()){
    g.status=!weekly?.enabled?'关闭':!verified?'本周未核对':weekly.claimed.includes(g.name)?'已领（手填）':weekly.available.includes(g.name)?'可领（手填）':'未知';
    g.runs=g.status.startsWith('可领')?1:g.status.startsWith('已领')?0:null;
    g.cost=g.runs===1?(discounts-->0?30:60):g.runs===0?0:null;
    g.reason='未验证战斗及领奖，手动处理';
    if(verified && weekly.reserve)reserve+=g.cost??0;
  }
  return {week,reserve,groups:[...groups.values()]};
}

export function jointSummary({joint,goals,rulebook,inventory,materials,recipes,plan,table,date}) {
  const a=allocate(joint.names,joint.targets,rulebook,inventory,materials,recipes);
  const priority=t=>Math.min(999,...(t.materials??[]).map(m=>a.rank[m.materialId]??999));
  plan.todayQueue.sort((x,y)=>priority(x)-priority(y));
  for(const task of plan.todayQueue){
    task.ownerPriority=priority(task);
    const row=a.rows[task.ownerPriority];
    if(row && ['boss','domain'].includes(task.executionType))row.estimate=(row.estimate??0)+(task.executionType==='boss'
      ?40*Math.ceil(Math.max(...task.materials.map(m=>m.shortage))/3):estimateDomainResin(task,recipes));
  }
  for(const r of [...(plan.routes?.matched??[]),...(plan.routes?.missing??[])])r.cultivationPriority=a.rank[r.materialId]??999;
  return {rows:a.rows,weekly:weeklyPlan(a,table,goals.weekly,date),unknown:a.rows.some(r=>r.unknown.length),
    today:plan.todayQueue.map(t=>t.bossName??t.domainName),closed:plan.displayShortages.filter(s=>s.shortage>0&&s.material?.openDays&&!s.material.openDays.includes(plan.today)).map(s=>s.material.name)};
}

// 先记入本次授权，若进程中断则保留该额度，正常返回后按余额变化结算。
export function dailyLedger(file,uid,offset,now,budget,reserve){
  const date=serverDate(now,offset),path='record/joint-budget-'+uid+'.json';
  let state=file.IsFile(path)?JSON.parse(file.readTextSync(path)):null;
  if(state && (!/^\d{4}-\d{2}-\d{2}$/.test(state.date)||state.date>date||
    !Number.isSafeInteger(state.used)||state.used<0||!Number.isSafeInteger(state.pending??0)||
    (state.pending??0)<0||(state.pending??0)>state.used||!Number.isSafeInteger(state.fragileUsed??0)||(state.fragileUsed??0)<0||!Number.isSafeInteger(state.fragilePending??0)||(state.fragilePending??0)<0||(state.fragilePending??0)>(state.fragileUsed??0)||(state.fragilePending??0)>0&&!(state.pending>0)))throw Error('原粹预算记录异常');
  const prior=state?.date!==date && state?.pending?state:null;
  if(!state||state.date!==date)state={date,used:0};
  const write=async()=>{const s=JSON.stringify(state);await file.writeText(path,s,false);if(file.readTextSync(path)!==s)throw Error('预算保存未确认')};
  return {
    remaining:()=>Math.max(0,(budget??200)-state.used-reserve),
    pending:()=>state.pending??0,
    fragileRemaining:limit=>Math.max(0,limit-(state.fragileUsed??0)),
    async begin(cap,before=null,condensedBefore=null,fragileCap=0,fragileBefore=null,fragileLimit=0,fragileMode='direct'){
      if(this.pending())throw Error('仍有未确认挂账');
      if(!Number.isSafeInteger(cap)||cap<=0||cap>this.remaining())throw Error('超出当日剩余预算');
      if(!Number.isSafeInteger(fragileCap)||fragileCap<0||(fragileMode==='direct'?fragileCap*60>cap:fragileMode!=='replenish'||fragileCap!==1||cap!==40)||fragileCap>0&&(!Number.isSafeInteger(fragileLimit)||fragileCap>this.fragileRemaining(fragileLimit)||!Number.isSafeInteger(fragileBefore)||fragileBefore<fragileCap))throw Error('超出脆弱树脂授权');
      if(prior){
        const archive='record/joint-budget-'+uid+'-'+prior.date+'.json';
        const value=JSON.stringify(prior);
        if(!file.IsFile(archive))await file.writeText(archive,value,false);
        if(file.readTextSync(archive)!==value)throw Error('上个服务器日的未确认挂账未能安全归档');
      }
      state.used+=cap;state.pending=cap;state.current=cap;
      state.fragileUsed=(state.fragileUsed??0)+fragileCap;state.fragilePending=fragileCap;state.fragileMode=fragileMode;state.fragileBefore=fragileBefore;state.fragileAfter=null;
      state.originalBefore=before;state.originalAfter=null;state.condensedBefore=condensedBefore;state.condensedAfter=null;
      await write();
    },
    async finish(delta,after=null,condensedAfter=null,fragileActual=null,fragileAfter=null){
      if(!state.current||state.pending!==state.current)throw Error('缺少对应预算预留');
      state.originalAfter=after;state.condensedAfter=condensedAfter;state.fragileAfter=fragileAfter;
      const f=state.fragilePending??0;
      if(Number.isSafeInteger(delta)&&delta>=0&&delta<=state.current&&(!f||Number.isSafeInteger(fragileActual)&&fragileActual>=0&&fragileActual<=f&&(state.fragileMode==='replenish'||fragileActual*60<=delta))){
        state.fragileUsed=(state.fragileUsed??0)-(f-(fragileActual??0));state.fragilePending=0;
        state.used+=delta-state.current;state.pending=0;delete state.current;
      }
      await write();
    },
  };
}
