import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDomainResinPolicy,configureStrictLeyLineResin,limitDomainResinPolicyByPoints} from '../core/resin.js';
import {dailyLedger} from '../core/joint.js';
import {runDailyResin} from '../core/daily-resin.js';
import {refillOneFragile} from '../core/fragile-replenish.js';
import {createRunExecution} from '../core/execution-outcome.js';
const date=Date.UTC(2026,11,31,9),uid='100000001',policy=buildDomainResinPolicy({});
const log={info(){},warn(){},error(){}};
function ledger(b=200){const m=new Map();return dailyLedger({IsFile:p=>m.has(p),readTextSync:p=>m.get(p),async writeText(p,v){m.set(p,v)}},uid,8,date,b,0)}
const base={ganlinV4:true,ganlinFragile:true,ganlinFragileLimit:'2',ganlinCondensed:true,bossExecutionEnabled:true,bossTeamName:'测试队',domainTeamName:'测试队',resinPolicyV2:{mode:'single',taskLimits:{}}};
const ley={executionType:'leyLine',status:'supported',materialName:'启示之花',dailyFallback:true,materials:[]};
const boss={executionType:'boss',status:'supported',bossName:'测试Boss',materials:[{materialId:'1',materialName:'测试材料',shortage:9}]};
test('地脉花精确授权：60浓缩+60脆弱+40原粹，无奖励字典仍按库存变化核销',async()=>{
 const l=ledger(160),o=[40,0],c=[2,1],f=[4,3];
 // Limit available condensed to one; enough room to allocate fragile.
 c[0]=1;c[1]=0;
 const result=await runDailyResin({plan:{todayQueue:[]},settings:base,recipes:{},domainPolicy:policy,fallback:ley,read:async()=>o.shift(),readCondensed:async()=>c.shift(),readFragile:async()=>f.shift(),execute:async e=>{
  assert.deepEqual(e.resinBudget.allocations.map(a=>[a.type,a.count]),[['condensed',1],['original40',1],['fragile',1]]);
  return createRunExecution({task:ley,status:'unconfirmed',code:'reward_unconfirmed'});
 },entries:[],log,ledger:l});assert.equal(result.status,'unconfirmed');assert.equal(l.pending(),0);assert.equal(l.remaining(),0);assert.equal(l.fragileRemaining(2),1);
});
test('原生地脉花严格回读：各类次数和档位；旧版缺接口或错误读回拒绝',()=>{
 const p=limitDomainResinPolicyByPoints({...policy,strictNativeBudget:true,priority:['原粹树脂','脆弱树脂'],originalPointsLimit:20,fragileResinUseCount:1,fragileStockLimit:1},80);
 const donor={ResinPriorityList:{Clear(){},Add(){}},ResolveResinUsage(){this.ResinUsage={Mode:'PerType',OriginalTier:'Only20',Counts:{Original:this.OriginalResin20UseCount,Condensed:this.CondensedResinUseCount,Transient:this.TransientResinUseCount,Fragile:this.FragileResinUseCount}}}};
 const param={ResolveResinUsage(){},TargetItems:{Clear(){}}};
 assert.equal(configureStrictLeyLineResin(param,donor,p),param);
 assert.deepEqual(param.ResinUsage.Counts,{Original:1,Condensed:0,Transient:0,Fragile:1});
 assert.throws(()=>configureStrictLeyLineResin({},donor,p));
 assert.throws(()=>configureStrictLeyLineResin({ResolveResinUsage(){this.ResinUsage.Counts.Fragile=2}},donor,p));
});
test('首领3次、两枚脆弱，原粹60补充不双计；实际领奖120点与脆弱2个',async()=>{
 const l=ledger(120),o=[0,60,20,80,40,0],f=[5,4,4,3];let refills=0,calls=0;
 await runDailyResin({plan:{todayQueue:[boss]},settings:base,recipes:{},domainPolicy:policy,read:async()=>o.shift(),readFragile:async()=>f.shift(),refillBoss:async()=>{refills++;return {attempted:true,obtained:true}},execute:async e=>{calls++;assert.equal(e.config.runCount,1);return createRunExecution({task:boss,status:'completed',code:'task_completed',taskRecognizedRewards:{'测试材料':3}})},entries:[],log,ledger:l});
 assert.equal(refills,2);assert.equal(calls,3);assert.equal(l.remaining(),0);assert.equal(l.fragileRemaining(2),0);assert.equal(l.pending(),0);
});
test('首领补充未知或多用，保留40挂账与一枚权限，绝不打怪或再次使用',async()=>{
 const l=ledger(120),o=[0,120],f=[5,3];let calls=0;
 const out=await runDailyResin({plan:{todayQueue:[boss]},settings:base,recipes:{},domainPolicy:policy,read:async()=>o.shift(),readFragile:async()=>f.shift(),refillBoss:async()=>{calls++;return {attempted:true,obtained:true}},execute:async()=>assert.fail('禁止领奖'),entries:[],log,ledger:l});
 assert.equal(calls,1);assert.equal(out.code,'budget_pending');assert.equal(l.pending(),40);
});
test('首领预算不足40、未授权、未知库存均不得打开补充面板',async()=>{
 for(const [b,s,f] of [[20,base,5],[120,{...base,ganlinFragile:false},5],[120,base,null],[120,{...base,ganlinFragileLimit:'0'},5]]){
  await runDailyResin({plan:{todayQueue:[boss]},settings:s,recipes:{},domainPolicy:policy,read:async()=>0,readFragile:async()=>f,refillBoss:async()=>assert.fail('禁止补充'),execute:async()=>assert.fail('禁止领奖'),entries:[],log,ledger:ledger(b)});
 }
});
function mockUi(quantity='1',selected='脆弱树脂',obtain=true){
 let clicks=0,home=0;const io={openMap:async()=>true,templateClick:async()=>true,wait:async()=>{},home:async()=>{home++},dismiss:async()=>{},click:async()=>{clicks++},words:async r=>({834:['补充原粹树脂'],906:[selected],1131:['使用'],875:['快捷使用'],915:['使用数量',quantity],1121:['使用'],924:obtain?['获得']:[]}[r[0]]??[])};
 return {io,counts:()=>({clicks,home})};
}
test('补充面板只允许明确一枚，跳过未知数量/选错道具，最多一次确认',async()=>{
 for(const [q,selected,obtain,expected] of [['1','脆弱树脂',true,2],['2','脆弱树脂',true,1],['?','脆弱树脂',true,1],['1','原石',true,0],['1','脆弱树脂',false,2]]){
  const m=mockUi(q,selected,obtain),out=await refillOneFragile(m.io);
  assert.equal(m.counts().clicks,expected);assert.equal(m.counts().home,1);assert.equal(!!out.obtained,expected===2&&obtain);
 }
});
