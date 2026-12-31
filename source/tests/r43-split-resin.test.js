import test from 'node:test';import assert from 'node:assert/strict';
import {separateDailyLedger} from '../core/resin-ledger.js';
import {runDailyResin} from '../core/daily-resin.js';
import {buildDomainResinPolicy} from '../core/resin.js';
import {createRunExecution} from '../core/execution-outcome.js';
import {effectiveOptions} from '../settings/policy.js';
const now=Date.UTC(2026,11,31,9),uid='100000001',key='record/joint-budget-'+uid+'.json';
const host=()=>{const f=new Map();return {f,file:{IsFile:p=>f.has(p),readTextSync:p=>f.get(p),async writeText(p,v){f.set(p,v)}}}};
const l=(h,b,n=now)=>separateDailyLedger(h.file,uid,8,n,b,0),record=h=>JSON.parse(h.f.get(key));
const base={ganlinV4:true,ganlinCondensed:true,ganlinFragile:true,ganlinFragileLimit:'2',domainTeamName:'测试',artifactTeamName:'测试',bossTeamName:'测试',bossExecutionEnabled:true,resinPolicyV2:{mode:'single',taskLimits:{}}};
const domainPolicy=buildDomainResinPolicy({}),log={info(){},warn(){},error(){}};
const art={executionType:'artifactDomain',status:'supported',domainName:'测试秘境',dailyFallback:true,materials:[]};
const ley={...art,executionType:'leyLine',materialName:'启示之花'};
const boss={executionType:'boss',status:'supported',bossName:'测试Boss',materials:[{materialId:'1',materialName:'材料',shortage:9}]};
const done=t=>createRunExecution({task:t,status:'completed',code:'task_completed',taskRecognizedRewards:{材料:3}});
function run(ledger,over={}){return runDailyResin({plan:{todayQueue:[]},settings:base,recipes:{},domainPolicy,fallback:art,ledger,entries:[],log,prepare:()=>({}),...over})}
test('旧设置不被静默扩大授权，新草稿明确启用分项语义',()=>{
 assert.equal(effectiveOptions({ganlinV4:true,ganlinBudget:'200',ganlinCondensed:true}).ganlinSeparateResin,false);
 assert.equal(effectiveOptions({ganlinV4:true,ganlinBudget:'200',ganlinDrafts:'{"resinModel":"separate-v1"}'}).ganlinSeparateResin,true);
});
test('原粹0仍能用两枚已有浓缩，跨次原粹上限不减少',async()=>{
 const h=host(),g=l(h,0),stock=[2,0];let called=0;
 await run(g,{settings:{...base,ganlinFragile:false},read:async()=>50,readCondensed:async()=>stock.shift(),execute:async e=>{called++;assert.equal(e.config.resinPolicy.originalResin20UseCount+e.config.resinPolicy.originalResin40UseCount,0);assert.equal(e.config.resinPolicy.condensedResinUseCount,2);return done(art)}});
 assert.equal(called,1);assert.equal(g.pending(),0);assert.equal(record(h).used,0);assert.equal(record(h).condensedUsed,2);
 const again=l(h,20);assert.equal(again.remaining(),20);
});
test('原粹20、浓缩1、脆弱1分别计数，不重复计算额外道具',async()=>{
 const h=host(),g=l(h,20),orig=[20,0],c=[1,0],f=[1,0];
 await run(g,{read:async()=>orig.shift(),readCondensed:async()=>c.shift(),readFragile:async()=>f.shift(),execute:async e=>{assert.equal(e.resinBudget.plannedResin,140);return done(art)}});
 const r=record(h);assert.equal(r.used,20);assert.equal(r.condensedUsed,1);assert.equal(r.fragileUsed,1);assert.equal(r.pending,0);assert.equal(g.fragileRemaining(2),1);
});
test('地脉花使用同一分项账本，原粹0时额外道具仍可用',async()=>{
 const h=host(),g=l(h,0),f=[1,0];
 await run(g,{fallback:ley,settings:{...base,ganlinCondensed:false},read:async()=>0,readFragile:async()=>f.shift(),execute:async e=>{assert.equal(e.config.resinPolicy.fragileResinUseCount,1);return createRunExecution({task:ley,status:'unconfirmed',code:'reward_unconfirmed'})}});
 assert.equal(record(h).used,0);assert.equal(record(h).fragileUsed,1);assert.equal(g.pending(),0);
});
test('首领仅用已授权的两枚脆弱补充，三次领奖120点不占原粹额度',async()=>{
 const h=host(),g=l(h,0),orig=[0,60,20,80,40,0],stock=[5,4,4,3];let refills=0,calls=0;
 await run(g,{plan:{todayQueue:[boss]},fallback:null,read:async()=>orig.shift(),readFragile:async()=>stock.shift(),refillBoss:async()=>{refills++;return{attempted:true,obtained:true}},execute:async e=>{calls++;assert.equal(e.config.runCount,1);return done(boss)}});
 const r=record(h);assert.equal(r.used,0);assert.equal(r.fragileUsed,2);assert.equal(r.credit,0);assert.equal(r.pending,0);assert.equal(refills,2);assert.equal(calls,3);
});
test('首领补充剩余20点跨次借给秘境，自然额度20点仍在',async()=>{
 const h=host(),g=l(h,20),orig=[0,60,20],stock=[5,4];
 await run(g,{plan:{todayQueue:[{...boss,materials:[{materialId:'1',materialName:'材料',shortage:3}]}]},fallback:null,read:async()=>orig.shift(),readFragile:async()=>stock.shift(),refillBoss:async()=>({attempted:true,obtained:true}),execute:async()=>done(boss)});
 assert.equal(record(h).credit,20);assert.equal(record(h).used,0);
 const again=l(h,20),o=[40,0];await run(again,{settings:{...base,ganlinCondensed:false,ganlinFragile:false},read:async()=>o.shift(),execute:async e=>{assert.equal(e.resinBudget.plannedResin,40);return done(art)}});
 assert.equal(record(h).used,20);assert.equal(record(h).credit,0);
});
test('用户手动消耗或重新开日，补充信用不能凭空增加',async()=>{
 const h=host(),g=l(h,0);await g.beginSplit({fragile:1,fragileLimit:1,fragileBefore:5,before:0,refill:true});
 await g.finishSplit({original:0,condensed:0,fragile:1,after:60,fragileAfter:4,refillVerified:true});
 const again=l(h,0);await again.observe(40);assert.equal(again.remaining(),40);
 await again.observe(80);assert.equal(again.remaining(),40);
 const tomorrow=l(h,0,now+86400000);assert.equal(tomorrow.remaining(),0);assert.equal(tomorrow.fragileRemaining(1),1);
});
test('旧等价账本保守迁移，未结算项目和中断阻止后续支出',async()=>{
 const h=host();h.f.set(key,JSON.stringify({date:'2026-12-31',used:120,pending:0,fragileUsed:1}));const g=l(h,200);
 assert.equal(g.remaining(),80);assert.equal(g.fragileRemaining(2),1);
 await g.beginSplit({original:20,condensed:1,before:40,condensedBefore:2});
 assert.equal(l(h,200).pending(),80);await assert.rejects(g.beginSplit({original:20,before:40}));
 assert.equal(await g.finishSplit({original:0,condensed:2,fragile:0,after:40}),false);
 assert.equal(l(h,200).pending(),80);assert.equal(l(h,200,now+86400000).pending(),0);
});
test('读取不明、单次测试或关闭树脂不自动花费额外道具',async()=>{
 for(const settings of [{...base,artifactTestSingleRun:true},{...base,ganlinCondensed:false,ganlinFragile:false}]){
  const g=l(host(),0);await run(g,{settings,read:async()=>0,readCondensed:async()=>assert.fail('no read'),readFragile:async()=>assert.fail('no read'),execute:async()=>assert.fail('no dispatch')});
 }
 const g=l(host(),0);await run(g,{read:async()=>0,readCondensed:async()=>null,readFragile:async()=>null,execute:async()=>assert.fail('unverified stock')});
});
test('无法确认实际扣除时保留三项挂账，不再运行下一项',async()=>{
 const h=host(),g=l(h,0),f=[5,3];await run(g,{settings:{...base,ganlinCondensed:false,ganlinFragileLimit:'1'},read:async()=>0,readFragile:async()=>f.shift(),execute:async()=>done(art)});
 assert.equal(g.pending(),60);assert.equal(record(h).fragileUsed,1);
});

test('最后一枚浓缩消失仅在唯一原生授权及真实领奖证据齐全时结算',async()=>{
 for(const [verified,hasReward,origAfter,initial,expectedPending] of [[true,true,36,1,0],[false,true,36,1,60],[true,false,36,1,60],[true,true,15,1,60],[true,true,36,2,120]]){
  const h=host(),g=l(h,0),o=[35,origAfter],c=[initial,null];
  await run(g,{settings:{...base,ganlinFragile:false},read:async()=>o.shift(),readCondensed:async()=>c.shift(),execute:async()=>createRunExecution({task:art,status:'completed',code:'task_completed_untracked',taskRecognizedRewards:hasReward?{摩拉:10575}:{},evidence:{nativeResinVerified:verified}})});
  assert.equal(g.pending(),expectedPending);assert.equal(record(h).used,0);assert.equal(record(h).condensedAfter,null);
 }
});
