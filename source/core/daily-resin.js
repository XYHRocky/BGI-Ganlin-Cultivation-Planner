import { estimateDomainResin } from './estimate.js';
import { limitDomainResinPolicyByPoints } from './resin.js';
import { compileEntry } from './resin-queue.js';
import { getTaskPolicyType } from './resin-policy-v2.js';
import { isBossTaskEnabled } from './boss-executor.js';
import { combineRunExecutions, createRunExecution, createExecutionOutcome } from './execution-outcome.js';
import { pendingHint } from '../settings/plan.js';
import { canContinueRoutesAfterResin, isCancellationError, classifyExecutionError } from './error-classifier.js';

// 两版 JS 宿主没有公开原粹数值接口。只接受大地图顶栏唯一、完整的 N/200。
export function parseOriginalResin(lines) {
  const values = lines.map(s => String(s).replace(/\s/g, '').replace('／','/'))
    .filter(s => /^\d{1,3}\/200$/.test(s)).map(s => Number(s.split('/')[0]));
  return values.length === 1 && values[0] <= 200 ? values[0] : null;
}

export async function readMapResin({ home, press, wait, capture, Rect, ocr, log }) {
  await home();
  let cancelled = false;
  try {
    press('M');
    await wait(1100);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await wait(550);
      const screen = capture();
      let bar;
      try {
        const width = Number(screen.Width), height = Number(screen.Height);
        const left = Math.floor(width * 0.50);
        bar = screen.DeriveCrop(new Rect(left, 0, width - left, Math.round(height * 0.12)));
        const hits = bar.FindMulti(ocr);
        const lines = [];
        for (let i = 0; i < hits.Count; i++) {
          const region = hits[i];
          try { lines.push(region.Text); } finally { region.Dispose(); }
        }
        const value = parseOriginalResin(lines);
        if (value != null) return value;
      } finally {
        bar?.Dispose();
        screen.Dispose();
      }
    }
  } catch (error) {
    cancelled = isCancellationError(error);
    if (cancelled) throw error;
    log.warn('[长期计划] 地图树脂识别失败，跳过树脂支出');
  } finally {
    if (!cancelled) await home();
  }
  return null;
}

export function fallbackTask(settings, today, materials, artifacts, version) {
  const value = settings.dailyFallback ?? '保留树脂';
  const task = { dailyFallback: true, day: today, status: 'supported', materials: [], shortage: 0 };
  if (value === '保留树脂') return null;
  if (['经验花（允许已有浓缩）','摩拉花（允许已有浓缩）'].includes(value)) {
    return { ...task, executionType: 'leyLine', materialName: value.startsWith('经验') ? '启示之花' : '藏金之花' };
  }
  const [kind, name] = value.split('｜');
  if (kind === '圣遗物') {
    // 官方 0.69 GameTask/AutoTrackPath/Assets/tp.json，肇史之遗、遥天奉翠华引。仅用于备用。
    if (name === '影蚀的遗伤（0.69+）') {
      const match = /^v?0\.(\d+)\./.exec(String(version));
      if (!match || Number(match[1]) < 69) return null;
      return { ...task, executionType: 'artifactDomain', domainName: '影蚀的遗伤' };
    }
    if (artifacts.domains.includes(name)) return { ...task, executionType: 'artifactDomain', domainName: name };
  }
  if (kind === '培养') {
    const match = Object.values(materials).find(m => m.status === 'supported' && m.executionType === 'domain'
      && m.domainName === name && m.openDays?.includes(today)
      && (today !== 0 || String(m.sundaySelectedValue) === String(settings.dailySunday ?? '1')));
    if (match) return { ...task, executionType: 'domain', domainName: name, sundaySelectedValue: match.sundaySelectedValue };
  }
  return null;
}

function selectCandidates(plan, settings, policy) {
  const candidates = plan.todayQueue.filter(t => t.status === 'supported' &&
    ((t.executionType === 'domain' && settings.trainingDomains!==false) || (t.executionType === 'boss' && isBossTaskEnabled(t, settings)) || (t.executionType==='leyLine'&&settings.ganlinSeparateResin===true)));
  if (policy.mode !== 'custom') return candidates;
  return candidates.sort((a,b) => policy.taskOrder.indexOf(getTaskPolicyType(a)) - policy.taskOrder.indexOf(getTaskPolicyType(b)));
}

function compileDailyEntry(task, points, settings, domainPolicy) {
  if (task.executionType === 'leyLine') {
    if(settings.ganlinV4){
      const p=limitDomainResinPolicyByPoints(domainPolicy,points);
      return {task,queueId:'leyLine:'+task.materialName,category:'leyLine',config:{resinPolicy:p},maxClaims:p.maxClaims,maxResin:points,resinBudget:p.resinBudget,daily:true};
    }
    return { task, queueId: 'leyLine:' + task.materialName, category: 'leyLine', config: {},
      maxClaims: points / 20, maxResin: points, resinBudget: { maxResin: points, plannedResin: points,
        unallocatedResin: 0, allocations: [{ type: 'original20', label: '原粹等价', count: points / 20, pointsPerUse: 20 }] } };
  }
  const category = getTaskPolicyType(task);
  const policy = { taskLimits: { [category]: { maxResin: points } } };
  const options = task.dailyFallback ? { ...settings, artifactDomainEnabled: true,
    artifactTeamName: settings.artifactTeamName?.trim() || settings.domainTeamName,
    artifactCombatStrategyName: settings.artifactCombatStrategyName?.trim() || settings.domainCombatStrategyName } : settings;
  return { ...compileEntry(task, policy, options, domainPolicy), daily: true };
}

// 用本次读取的余额编译每一项，后续任务重新读数。授权上限、预分配、观测值分别记录。
export function verifiedCondensedCount(value) {
  return Number.isSafeInteger(value)&&value>=0&&value<=100 ? value : null;
}
export function settleResin(originalBefore,originalAfter,condensedBefore,condensedAfter,entry,result) {
  const cap=entry.resinBudget?.plannedResin??entry.maxResin;
  const uses=entry.resinBudget?.allocations?.find(x=>x.type==='condensed')?.count??0;
  const originalCap=(entry.resinBudget?.allocations??[]).filter(x=>x.type.startsWith('original')).reduce((s,x)=>s+x.count*x.pointsPerUse,0);
  if(!uses)return null;
  if(![originalBefore,originalAfter,condensedBefore,condensedAfter].every(Number.isSafeInteger))return null;
  const c=condensedBefore-condensedAfter,o=originalBefore-originalAfter;
  if(c<0||c>uses||o>originalCap||o>0&&o%20!==0)return null;
  if(o<0&&originalCap!==0)return null;
  const points=c*60+Math.max(0,o);
  if(points>cap)return null;
  if(points===0)return result.code==='no_resin'&&o===0?0:null;
  if(result.status!=='completed'&&!(entry.task?.executionType==='leyLine'&&entry.config?.resinPolicy?.strictNativeBudget&&result.code==='reward_unconfirmed'&&result.status==='unconfirmed'))return null;
  // When a mixed run can consume original, conservatively retain its authorized maximum:
  // natural regeneration can mask consumption. Never release unproven budget.
  return c*60+originalCap;
}
// Native domain fragile resin is a direct 60-point reward claim. Never use the boss boolean replenish option.
export function verifiedFragileCount(value){return Number.isSafeInteger(value)&&value>=0&&value<=99999?value:null}
export function settleFragileResin(originalBefore,originalAfter,condensedBefore,condensedAfter,fragileBefore,fragileAfter,entry,result){
 const allocations=entry.resinBudget?.allocations??[];
 const fc=allocations.find(a=>a.type==='fragile')?.count??0;
 const cc=allocations.find(a=>a.type==='condensed')?.count??0;
 const oc=allocations.filter(a=>a.type.startsWith('original')).reduce((n,a)=>n+a.count*a.pointsPerUse,0);
 if(!fc||![originalBefore,originalAfter,fragileBefore,fragileAfter].every(Number.isSafeInteger)||cc&&![condensedBefore,condensedAfter].every(Number.isSafeInteger))return null;
 const f=fragileBefore-fragileAfter,c=cc?condensedBefore-condensedAfter:0,o=originalBefore-originalAfter;
 if(f<0||f>fc||c<0||c>cc||o>oc||o>0&&o%20!==0||o<0&&oc!==0)return null;
 const observed=(f+c)*60+Math.max(0,o),cap=entry.resinBudget.plannedResin;
 if(observed>cap)return null;
 if(observed===0)return result.code==='no_resin'&&o===0?{points:0,fragile:0}:null;
 if(result.status!=='completed'&&!(entry.task?.executionType==='leyLine'&&entry.config?.resinPolicy?.strictNativeBudget&&result.code==='reward_unconfirmed'&&result.status==='unconfirmed'))return null;
 return {points:(f+c)*60+oc,fragile:f};
}
// Native boss replenishment fills towards storage cap. Instead, reserve precisely one item,
// read back the single use, then charge only actually claimed 40-point rewards.
async function runBossBudget({task,remaining,settings,domainPolicy,ledger,fragileLimit,read,readFragile,refillBoss,execute,entries,log,limit}){
 const results=[];
 const planned=compileDailyEntry(task,40,settings,domainPolicy);
 let tracked=planned.config.trackedMaterials.map(x=>({...x}));
 const rounds=Math.min(planned.config.shortageRunCount,Math.floor((limit??ledger.remaining())/40));
 const pending=message=>createRunExecution({task,status:'unconfirmed',code:'budget_pending',stage:'reward',message});
 for(let i=0;i<rounds&&ledger.remaining()>=40&&tracked.length;i++){
  if(remaining===null)break;
  if(remaining<40){
   if(ledger.fragileRemaining(fragileLimit)<1)break;
   const stock=verifiedFragileCount(await readFragile());
   if(stock===null||stock<1)break;
   await ledger.begin(40,remaining,null,1,stock,fragileLimit,'replenish');
   const refill=await refillBoss(remaining);
   if(!refill?.attempted){await ledger.finish(0,remaining,null,0,stock);break}
   const after=await read(),afterStock=verifiedFragileCount(await readFragile());
   if(!refill.obtained||afterStock!==stock-1||!Number.isSafeInteger(after)||after-remaining<60||after-remaining>62){
     results.push(pending('首领补充树脂未确认；保留单个脆弱与40点挂账，停止后续树脂'));break;
   }
   await ledger.finish(0,after,null,1,afterStock);
   if(ledger.pending()){results.push(pending(pendingHint));break}
   remaining=after;
   log.info('[甘霖] 首领补充一个脆弱已核对；实际40点领奖另计预算');
  }
  const target={...task,materials:tracked};
  const entry=compileDailyEntry(target,40,settings,domainPolicy);
  entries.push(entry);await ledger.begin(40,remaining);
  const result=await execute(entry,null);results.push(result);
  const after=await read();
  const evidence=result.tasks?.[0]?.evidence;
  if(evidence)Object.assign(evidence,{originalBefore:remaining,originalAfter:after});
  if(result.code==='native_unsupported'){await ledger.finish(0,after);break}
  // A confirmed single claim accounts for 40 even when regeneration masks 1–2 points.
  if(result.status!=='completed'||!canContinueRoutesAfterResin(result)||!Number.isSafeInteger(after)||remaining-after<38||remaining-after>40){
   result.warnings.push(createExecutionOutcome({status:'unconfirmed',code:'budget_pending',stage:'reward',message:pendingHint}));break;
  }
  await ledger.finish(40,after);remaining=after;
  const rewards=result.taskRecognizedRewards??{};
  if(tracked.some(m=>!Number.isSafeInteger(rewards[m.materialName])||rewards[m.materialName]<=0))break;
  tracked=tracked.map(m=>({...m,shortage:Math.max(0,m.shortage-rewards[m.materialName])})).filter(m=>m.shortage>0);
 }
 return {results,remaining};
}

// R4.3: callers authorize each kind independently. Only the native allocation uses
// equivalent points internally. No converted item consumes the daily natural-resin cap.
const splitPoints=entry=>{
 const a=entry.resinBudget?.allocations??[];
 return {original:a.filter(x=>x.type.startsWith('original')||x.type==='bossOriginal').reduce((n,x)=>n+x.count*x.pointsPerUse,0),
 condensed:a.find(x=>x.type==='condensed')?.count??0,fragile:a.find(x=>x.type==='fragile')?.count??0};
};
const validBalance=n=>Number.isSafeInteger(n)&&n>=0&&n<=200;
const pendingOutcome=(task,message=pendingHint)=>createRunExecution({task,status:'unconfirmed',code:'budget_pending',stage:'reward',message});
function splitStop(result){return result.status==='failed'||!canContinueRoutesAfterResin(result)}
function splitEvidence(result,before,after,entry){
 if(result.tasks?.[0])Object.assign(result.tasks[0].evidence,{originalBefore:before,originalAfter:after,dailyFallback:!!entry?.task?.dailyFallback,resinAllocation:entry?splitPoints(entry):undefined});
}
async function separateBoss({task,remaining,settings,domainPolicy,ledger,fragileLimit,allowFragile,read,readFragile,refillBoss,execute,entries,log,limit}){
 const results=[],initial=compileDailyEntry(task,40,settings,domainPolicy);
 let tracked=initial.config.trackedMaterials.map(x=>({...x}));
 const rounds=Math.min(initial.config.shortageRunCount,settings.bossTestSingleRun?1:Infinity,Math.floor((limit??60000)/40));
 for(let i=0;i<rounds&&tracked.length;i++){
  if(!validBalance(remaining)||ledger.pending())break;
  if(Math.min(remaining,ledger.remaining())<40){
   if(!allowFragile||settings.bossTestSingleRun||typeof refillBoss!=='function'||ledger.fragileRemaining(fragileLimit)<1)break;
   // Do not refill when the existing balance is already enough; the original portion
   // may be deliberately limited by the player, and a refill must not fill the storage.
   if(remaining>=40)break;
   const stock=verifiedFragileCount(await readFragile());if(stock==null||stock<1)break;
   await ledger.beginSplit({fragile:1,fragileBefore:stock,before:remaining,fragileLimit,refill:true});
   const refill=await refillBoss(remaining);
   if(!refill?.attempted){await ledger.finishSplit({original:0,condensed:0,fragile:0,after:remaining,fragileAfter:stock});break}
   const after=await read(),afterStock=verifiedFragileCount(await readFragile());
   if(!refill.obtained||afterStock!==stock-1||!validBalance(after)||after-remaining<60||after-remaining>62){results.push(pendingOutcome(task,'补充未确认，保留脆弱挂账并停止'));break}
   if(!await ledger.finishSplit({original:0,condensed:0,fragile:1,after,fragileAfter:afterStock,refillVerified:true})){results.push(pendingOutcome(task));break}
   remaining=after;log.info('[甘霖] 已核实单个脆弱，产生60点补充额度');
  }
  if(Math.min(remaining,ledger.remaining())<40)break;
  const entry=compileDailyEntry({...task,materials:tracked},40,settings,domainPolicy);
  entries.push(entry);const before=remaining;await ledger.beginSplit({original:40,before});
  const result=await execute(entry,null);results.push(result);
  const after=await read();splitEvidence(result,before,after,entry);
  if(result.code==='native_unsupported'){await ledger.finishSplit({original:0,condensed:0,fragile:0,after:validBalance(after)?after:before});break}
  if(result.status!=='completed'||splitStop(result)||!validBalance(after)||before-after<38||before-after>40){
   result.warnings.push(createExecutionOutcome({status:'unconfirmed',code:'budget_pending',stage:'reward',message:pendingHint}));break;
  }
  await ledger.finishSplit({original:40,condensed:0,fragile:0,after});remaining=after;
  const rewards=result.taskRecognizedRewards??{};
  if(tracked.some(m=>!Number.isSafeInteger(rewards[m.materialName])||rewards[m.materialName]<=0))break;
  tracked=tracked.map(m=>({...m,shortage:Math.max(0,m.shortage-rewards[m.materialName])})).filter(m=>m.shortage>0);
 }
 return {results,remaining};
}
export async function runSeparateDailyResin({plan,settings,recipes,domainPolicy,fallback,read,readCondensed,readFragile,refillBoss,execute,entries,log,ledger,prepare,readResource=null}){
 if(ledger.pending())return pendingOutcome(null);
 const policy=settings.resinPolicyV2,tasks=selectCandidates(plan,settings,policy).sort((a,b)=>a.ownerPriority-b.ownerPriority);
 if(fallback)tasks.push(fallback);
 const results=[],used=new Set(),fragileLimit=Number(settings.ganlinFragileLimit??0);
 const allowFragile=settings.ganlinFragile===true&&Number.isSafeInteger(fragileLimit)&&fragileLimit>0&&fragileLimit<=1000&&typeof readFragile==='function';
 let remaining=await read();if(!validBalance(remaining))return createRunExecution({status:'skipped',code:'resin_unreadable',message:'原粹库存未确认'});
 await ledger.observe(remaining);
 for(let ti=0;ti<tasks.length;ti++){
  const task=tasks[ti],stockTarget=task.executionType==='leyLine'&&Number.isSafeInteger(task.stockGoal)&&task.stockGoal>0;
  if(!validBalance(remaining)||ledger.pending())break;
  const category=task.executionType==='leyLine'?'leyLine:'+(task.materialId??task.materialName):getTaskPolicyType(task);
  if(!stockTarget&&!task.dailyFallback&&used.has(category))continue;
  const resourceBefore=stockTarget&&typeof readResource==='function'?await readResource(task.materialName):null;
  if(stockTarget&&(!Number.isSafeInteger(resourceBefore)||resourceBefore<0||resourceBefore>=task.stockGoal))continue;
  const limit=Math.min(60000,policy.taskLimits[category]?.maxResin??60000);
  if(task.executionType==='boss'){
   if(!(settings.bossOverrides?.[task.bossName]?.partyName?.trim()||settings.bossTeamName?.trim()))continue;
   const run=await separateBoss({task,remaining,settings,domainPolicy,ledger,fragileLimit,allowFragile,read,readFragile,refillBoss,execute,entries,log,limit});
   results.push(...run.results);remaining=run.remaining;
   if(policy.mode==='custom')used.add(category);
   if(ledger.pending()||run.results.some(r=>r.status==='failed'||r.status==='unconfirmed'||splitStop(r)))break;
   continue;
  }
  if(!['domain','artifactDomain','leyLine'].includes(task.executionType))continue;
  if(task.executionType==='domain'&&(!settings.domainTeamName?.trim()||settings.domainExecutionEnabled===false)||task.executionType==='artifactDomain'&&!(settings.artifactTeamName?.trim()||settings.domainTeamName?.trim()))continue;
  const single=task.executionType==='domain'&&settings.domainTestSingleRun||task.executionType==='artifactDomain'&&settings.artifactTestSingleRun;
  const stock=(!single&&settings.ganlinCondensed===true&&typeof readCondensed==='function')?verifiedCondensedCount(await readCondensed()):null;
  const original=Math.floor(Math.min(remaining,ledger.remaining())/20)*20;
  const need=!task.dailyFallback&&task.executionType==='domain'?estimateDomainResin(task,recipes):60000;
  if(need<=0)continue;
  const ordinary=original+(stock??0)*60;
  // Condensed/fragile are indivisible items. If one is permitted for the target,
  // the last claim may exceed the estimated need, but not an explicit task cap.
  const fragNeed=Math.max(0,Math.min(need,limit)-ordinary);
  const fragStock=!single&&allowFragile&&fragNeed>0&&limit>=60&&ledger.fragileRemaining(fragileLimit)>0?verifiedFragileCount(await readFragile()):null;
  const frag=fragStock==null?0:Math.min(fragStock,ledger.fragileRemaining(fragileLimit),999,Math.ceil(fragNeed/60));
  const available=ordinary+frag*60;
  let desired=need;
  if(stock>0&&desired<60)desired=60;
  if(frag>0&&need>ordinary)desired=Math.max(desired,ordinary+frag*60);
  let points=Math.floor(Math.min(single?20:limit,available,desired)/20)*20;
  if(task.ganlinDomainsLeft>1){points=Math.ceil(points/20/task.ganlinDomainsLeft)*20;if(stock>0||frag>0)points=Math.min(limit,available,Math.max(points,60))}
  if(points<20)continue;
  const bounded={...domainPolicy,strictNativeBudget:true,priority:[...(stock>0?['浓缩树脂']:[]),'原粹树脂',...(frag>0?['脆弱树脂']:[])],
    originalResinUseCount:9999,originalPointsLimit:original,condensedResinUseCount:stock??0,condensedStockLimit:stock??0,fragileResinUseCount:frag,fragileStockLimit:frag,transientResinUseCount:0};
  // Avoid dispatch when the split contains no complete claim; an old single-run
  // override can otherwise bypass the independently checked original balance.
  if(single&&original<20)continue;
  if(original<20&&points<60)continue;
  let entry,param;
  try{entry=compileDailyEntry(task,points,settings,bounded);param=prepare?.(entry);
   if(task.executionType==='leyLine'&&!param)throw Error('未验证地脉花分项接口');}
  catch(error){const failure=classifyExecutionError(error,{stage:'preflight',code:'config_invalid'});results.push(createRunExecution({task,...failure,evidence:{dispatched:false,originalBefore:remaining}}));break}
  if(param?.legacyLeyLine||stockTarget){
   const a=entry.resinBudget?.allocations?.[0];if(!a||!['original20','original40','condensed','fragile'].includes(a.type))break;
   const one={...a,count:1},resinBudget={maxResin:a.pointsPerUse,plannedResin:a.pointsPerUse,unallocatedResin:0,allocations:[one]};
   entry={...entry,maxClaims:1,maxResin:a.pointsPerUse,resinBudget,config:{...entry.config,resinPolicy:{...entry.config.resinPolicy,resinBudget,maxClaims:1}}};
   if(param?.legacyLeyLine)param={...param,authorization:{type:a.type,points:a.pointsPerUse}};
   else{const p={...bounded,priority:[a.type==='condensed'?'浓缩树脂':a.type==='fragile'?'脆弱树脂':'原粹树脂'],originalPointsLimit:a.type.startsWith('original')?a.pointsPerUse:0,condensedResinUseCount:a.type==='condensed'?1:0,condensedStockLimit:a.type==='condensed'?1:0,fragileResinUseCount:a.type==='fragile'?1:0,fragileStockLimit:a.type==='fragile'?1:0};entry=compileDailyEntry(task,a.pointsPerUse,settings,p);param=prepare?.(entry)}
  }
  const caps=splitPoints(entry);if(!caps.original&&!caps.condensed&&!caps.fragile)continue;
  const before=remaining;await ledger.beginSplit({...caps,before,condensedBefore:stock,fragileBefore:fragStock,fragileLimit});entries.push(entry);
  const result=await execute(entry,param);results.push(result);
  if(result.code==='legacy_no_claim'){await ledger.finishSplit({original:0,condensed:0,fragile:0,after:before,condensedAfter:stock,fragileAfter:fragStock});break}
  if(result.code==='native_unsupported'){await ledger.finishSplit({original:0,condensed:0,fragile:0,after:before,condensedAfter:stock,fragileAfter:fragStock});continue}
  if(splitStop(result))break;
  const after=await read(),cAfter=caps.condensed?verifiedCondensedCount(await readCondensed()):null,fAfter=caps.fragile?verifiedFragileCount(await readFragile()):null;
  splitEvidence(result,before,after,entry);
  let dc=caps.condensed&&cAfter!==null?stock-cAfter:caps.condensed?null:0;const df=caps.fragile&&fAfter!==null?fragStock-fAfter:caps.fragile?null:0,dO=validBalance(after)?before-after:null;
  // Last item disappearance: the real 0.69 run logged one condensed claim,
  // recognized rewards, original 35→36, but both inventory scans returned not-found.
  // Only resolve the RESERVED item if a positively read-back, exclusive, single
  // native domain claim returned actual rewards. Do not call a missing scan "zero".
  const soleCondensedClaim=dc===null&&stock===1&&caps.condensed===1&&caps.original===0&&caps.fragile===0&&entry.maxClaims===1&&
    ['domain','artifactDomain'].includes(task.executionType)&&result.status==='completed'&&
    result.tasks?.[0]?.evidence?.nativeResinVerified===true&&Object.values(result.taskRecognizedRewards??{}).some(v=>Number.isSafeInteger(v)&&v>0)&&dO!==null&&dO<=0;
  if(soleCondensedClaim){dc=1;result.tasks[0].evidence.resinSettlement='sole_condensed_verified_native_reward_stock_unknown';log.info('[甘霖] 唯一授权浓缩已领奖；最后一枚背包未找到，按单枚预留保守结算，不伪造零库存。')}
  const valid=Number.isSafeInteger(dc)&&dc>=0&&dc<=caps.condensed&&Number.isSafeInteger(df)&&df>=0&&df<=caps.fragile&&dO!==null&&dO<=caps.original;
  const positive=valid&&(dc+df>0||dO>0),noClaim=valid&&result.code==='no_resin'&&!dc&&!df&&dO<=0;
  const trusted=result.status==='completed'||task.executionType==='leyLine'&&result.status==='unconfirmed'&&result.code==='reward_unconfirmed';
  if((positive&&trusted)||noClaim){
   // Natural regeneration can obscure actual spend. Retain original cap when uncertain,
   // but settle each additional item exactly from the independently confirmed delta.
   const orig=noClaim?0:caps.original===0?0:dO>0&&dO%20===0&&!caps.condensed&&!caps.fragile?dO:caps.original;
   await ledger.finishSplit({original:orig,condensed:dc,fragile:df,after,condensedAfter:cAfter,fragileAfter:fAfter,settlement:soleCondensedClaim?'sole_condensed_verified_native_reward_stock_unknown':'inventory_delta'});
  }else await ledger.finishSplit({after,condensedAfter:cAfter,fragileAfter:fAfter});
  if(ledger.pending()){result.warnings.push(createExecutionOutcome({status:'unconfirmed',code:'budget_pending',stage:'reward',message:pendingHint}));break}
  remaining=after;
  if(stockTarget){
   const resourceAfter=await readResource(task.materialName);
   if(!Number.isSafeInteger(resourceAfter)||resourceAfter<=resourceBefore)break;
   if(resourceAfter<task.stockGoal&&results.length<1000)tasks.splice(ti+1,0,task);
   continue;
  }
  if(policy.mode==='custom'||single)used.add(category);
  if(task.dailyFallback){
   if(param?.legacyLeyLine&&result.tasks?.[0]?.evidence?.attempted===true&&!ledger.pending()&&results.length<1000)tasks.push(task);
   else break;
  }
 }
 return results.length?combineRunExecutions(results):createRunExecution({status:'skipped',code:'no_candidate',message:'当前目标没有可用的已授权树脂'});
}

export async function runDailyResin({ plan, settings, recipes, domainPolicy, fallback, read, readCondensed=null, readFragile=null, refillBoss=null, execute, entries, log, ledger = null, prepare = null, readResource=null }) {
  if(ledger?.separate)return runSeparateDailyResin({plan,settings,recipes,domainPolicy,fallback,read,readCondensed,readFragile,refillBoss,execute,entries,log,ledger,prepare,readResource});
  if(ledger?.pending?.()){
    log.warn('[联合预算] {message}',pendingHint);
    return createRunExecution({status:'unconfirmed',code:'budget_pending',stage:'preflight',message:pendingHint});
  }
  const policy = settings.resinPolicyV2;
  const tasks = selectCandidates(plan, settings, policy);
  if (ledger) tasks.sort((a,b)=>a.ownerPriority-b.ownerPriority);
  if (fallback) tasks.push(fallback);
  const results = [];
  const used = new Set();
  let remaining = await read();
  const before = remaining;
  const useCondensed=!!(ledger&&settings.ganlinV4&&settings.ganlinCondensed===true&&typeof readCondensed==='function');
  const fragileLimit=Number(settings.ganlinFragileLimit??0);
  const useFragile=!!(ledger&&settings.ganlinV4&&settings.ganlinFragile===true&&Number.isSafeInteger(fragileLimit)&&fragileLimit>0&&fragileLimit<=1000&&typeof readFragile==='function'&&typeof ledger.fragileRemaining==='function');
  if (before != null) log.info('[长期计划] 当前原粹 {amount}，先处理今日可执行培养缺口', before);
  for (const task of tasks) {
    if (remaining == null) break;
    const category = getTaskPolicyType(task);
    const unit = category === 'boss' ? 40 : 20;
    if(task.executionType==='boss'&&useFragile&&typeof refillBoss==='function'&&!settings.bossTestSingleRun){
      if(used.has(category))continue;
      if(!(settings.bossOverrides?.[task.bossName]?.partyName?.trim()||settings.bossTeamName?.trim()))continue;
      const run=await runBossBudget({task,remaining,settings,domainPolicy,ledger,fragileLimit,read,readFragile,refillBoss,execute,entries,log,limit:policy.taskLimits[category]?.maxResin});
      results.push(...run.results);remaining=run.remaining;
      if(policy.mode==='custom')used.add(category);
      if(ledger.pending()||run.results.some(r=>r.status==='failed'||r.status==='unconfirmed'||!canContinueRoutesAfterResin(r)))break;
      continue;
    }
    const allowCondensed=useCondensed&&['domain','artifactDomain','leyLine'].includes(task.executionType)&&!settings.domainTestSingleRun&&!settings.artifactTestSingleRun&&ledger.remaining()>=60;
    const stock=allowCondensed?verifiedCondensedCount(await readCondensed()):null;
    if(allowCondensed&&stock===null)log.warn('[甘霖] 浓缩库存未确认，改为仅原粹');
    if (!task.dailyFallback && used.has(category)) continue;
    const ordinaryAvailable=Math.floor(remaining/20)*20+(stock??0)*60;
    const limit = !task.dailyFallback || category === 'artifactDomain'
      ? policy.taskLimits[category]?.maxResin : null;
    const need = !task.dailyFallback && task.executionType === 'domain'
      ? estimateDomainResin(task, recipes) : (ledger?ledger.remaining():remaining);
    const allowance=ledger?ledger.remaining():remaining;
    const desired=Math.min(allowance,limit??allowance,need);
    const fragPossible=useFragile&&['domain','artifactDomain','leyLine'].includes(task.executionType)&&!settings.domainTestSingleRun&&!settings.artifactTestSingleRun&&desired-ordinaryAvailable>=60&&ledger.fragileRemaining(fragileLimit)>0;
    const fragileStock=fragPossible?verifiedFragileCount(await readFragile()):null;
    const fragileCap=fragileStock===null?0:Math.min(fragileStock,ledger.fragileRemaining(fragileLimit),Math.floor((desired-ordinaryAvailable)/60));
    if(fragPossible&&fragileStock===null)log.warn('[甘霖] 脆弱树脂库存未确认，不使用');
    const available=remaining+(stock??0)*60+fragileCap*60;
    if(available<unit)continue;
    if(ledger){
      const reason = !settings.ganlinV4&&task.executionType==='leyLine' && allowance<Math.floor(remaining/20)*20 ? '原生地脉花不能可靠限制到授权余额'
        : task.executionType==='domain' && (!settings.domainTeamName?.trim() || settings.domainExecutionEnabled===false) ? '培养秘境未启用或缺队伍'
        : task.executionType==='artifactDomain' && !(settings.artifactTeamName?.trim()||settings.domainTeamName?.trim()) ? '缺少圣遗物队伍'
        : task.executionType==='boss' && !(settings.bossOverrides?.[task.bossName]?.partyName?.trim()||settings.bossTeamName?.trim()) ? '缺少首领队伍'
        : '';
      if(reason){log.warn('[联合] 已跳过 {target} · {reason}',task.bossName??task.domainName??task.materialName,reason);continue}
    }
    const usable=Math.min(available,allowance,limit??available,need);
    const points=task.ganlinDomainsLeft?Math.ceil(Math.floor(usable/unit)/task.ganlinDomainsLeft)*unit:Math.floor(usable/unit)*unit;
    if (points < unit) continue;
    const stockAllowed=stock!==null&&stock>0&&points>=60;
    const fragileAllowed=fragileCap>0&&points>=60;
    if(remaining<20&&!stockAllowed&&!fragileAllowed)continue;
    const boundedPolicy=settings.ganlinV4&&['domain','artifactDomain','leyLine'].includes(task.executionType)?{...domainPolicy,strictNativeBudget:true,priority:[...(stockAllowed?['浓缩树脂']:[]),'原粹树脂',...(fragileAllowed?['脆弱树脂']:[])],
      condensedResinUseCount:stockAllowed?stock:0,condensedStockLimit:stockAllowed?stock:0,originalPointsLimit:remaining,
      transientResinUseCount:0,fragileResinUseCount:fragileAllowed?fragileCap:0,fragileStockLimit:fragileAllowed?fragileCap:0}:domainPolicy;
    const entry = compileDailyEntry(task, points, settings, boundedPolicy);
    const condensedAllocated=entry.resinBudget?.allocations?.some(a=>a.type==='condensed')===true;
    const fragileAllocated=entry.resinBudget?.allocations?.find(a=>a.type==='fragile')?.count??0;
    let param=null;
    try{param=prepare?.(entry)}
    catch(error){
      const failure=classifyExecutionError(error,{stage:'preflight',code:'config_invalid'});
      log.error('[策略预检] {reason}',failure.message);
      results.push(createRunExecution({task,...failure,evidence:{...failure.evidence,dispatched:false,originalBefore:remaining,originalAfter:null}}));
      break;
    }
    entries.push(entry);
    log.info('[长期计划] {kind} {name}，预分配至多 {cap} 原粹，实际消耗待核对',
      task.dailyFallback ? '备用' : '培养', task.domainName ?? task.bossName ?? task.materialName, entry.maxResin);
    const cap=entry.resinBudget?.plannedResin??entry.maxResin;
    if(ledger)await ledger.begin(cap,remaining,condensedAllocated?stock:null,fragileAllocated,fragileAllocated?fragileStock:null,fragileLimit);
    const result = await execute(entry,param);
    results.push(result);
    if (result.tasks[0]) Object.assign(result.tasks[0].evidence, {
      originalBefore: remaining, originalAfter: null, dailyFallback: !!task.dailyFallback,
    });
    if (result.code === 'native_unsupported') { if(ledger)await ledger.finish(0,null,null,0); continue; }
    if (result.status === 'failed' || !canContinueRoutesAfterResin(result)) {
      if(ledger)log.warn('[联合预算] {message}',pendingHint);
      break;
    }
    if (policy.mode === 'custom' || entry.config.testSingleRun) used.add(category);
    const previous = remaining;
    remaining = await read();
    const afterCondensed=condensedAllocated?verifiedCondensedCount(await readCondensed()):null;
    const afterFragile=fragileAllocated?verifiedFragileCount(await readFragile()):null;
    if(ledger){
      const delta=remaining==null?null:previous-remaining;
      const confirmed=delta!=null && delta>0 && delta<=cap && (delta%unit===0||entry.task.executionType==='leyLine'&&entry.config?.resinPolicy?.strictNativeBudget);
      const noClaim=result.code==='no_resin' && remaining===previous;
      const fragileResult=fragileAllocated?settleFragileResin(previous,remaining,stock,afterCondensed,fragileStock,afterFragile,entry,result):null;
      const final=fragileAllocated?fragileResult?.points??null:condensedAllocated?settleResin(previous,remaining,stock,afterCondensed,entry,result):confirmed?(entry.task.executionType==='leyLine'&&entry.config?.resinPolicy?.strictNativeBudget?cap:delta):noClaim?0:null;
      await ledger.finish(final,remaining,afterCondensed,fragileResult?.fragile??null,afterFragile);
      if(ledger.pending()){
        log.warn('[联合预算] {message}',pendingHint);
        result.warnings.push(createExecutionOutcome({status:'unconfirmed',code:'budget_pending',stage:'reward',message:pendingHint}));
      }
    }
    if (result.tasks[0]) result.tasks[0].evidence.originalAfter = remaining;
    log.info('[长期计划] 原粹观测 {before} → {after}（可能含自然恢复）', previous, remaining ?? '未确认');
    if (ledger?.pending?.() || remaining == null || task.dailyFallback) break;
    if (result.code === 'no_resin' && remaining >= unit) break;
    if (result.status === 'unconfirmed' && remaining >= previous && result.code !== 'no_resin') break;
  }
  const combined = results.length ? combineRunExecutions(results) : createRunExecution({
    status: 'skipped', code: before == null ? 'resin_unreadable' : before < 20 ? 'no_resin' : 'no_candidate',
    message: before == null ? '原粹读数未确认，未支出' : before < 20 ? '原粹不足一次，未补充' : '没有可执行需求，保留原粹',
  });
  if (remaining == null) combined.warnings.push(createExecutionOutcome({ status: 'unconfirmed',
    code: 'resin_unreadable', stage: 'inventory', message: '无法确认原粹余额，停止后续树脂任务' }));
  if (!results.length) log.info('[长期计划] {reason}', combined.message);
  return combined;
}
