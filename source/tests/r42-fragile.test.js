import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDomainResinPolicy,limitDomainResinPolicyByPoints} from '../core/resin.js';
import {dailyLedger} from '../core/joint.js';
import {runDailyResin,settleFragileResin,verifiedFragileCount} from '../core/daily-resin.js';
import {effectiveOptions} from '../settings/policy.js';
import {readMode} from '../settings/r4.js';
const policy=buildDomainResinPolicy({domainUseCondensedResin:false});
const base={ganlinV4:true,ganlinFragile:true,ganlinFragileLimit:'2',domainTeamName:'测试队',artifactTeamName:'测试队',resinPolicyV2:{mode:'single',taskLimits:{artifactDomain:{maxResin:240}}}};
const t={executionType:'artifactDomain',status:'supported',domainName:'测试',dailyFallback:true,materials:[],shortage:0};
function fixture(){const m=new Map();return {m,file:{IsFile:p=>m.has(p),readTextSync:p=>m.get(p),async writeText(p,v){m.set(p,v)}}}}
const date=Date.UTC(2026,11,31,9),uid='100000001';
const completed={status:'completed',code:'task_completed',tasks:[{status:'completed',evidence:{}}],warnings:[],rewards:{},taskRecognizedRewards:{}};
test('脆弱开关拒绝非布尔、负数、分数或超限',()=>{
 for(const n of ['-1','1.5','1001','x'])assert.throws(()=>effectiveOptions({...base,ganlinFragileLimit:n}));
 assert.throws(()=>effectiveOptions({...base,ganlinFragile:'true'}));
 for(const x of [null,-1,1.1,'2'])assert.equal(verifiedFragileCount(x),null);
});
test('脆弱原生各类次数严格受库存及限量约束',()=>{
 const p=limitDomainResinPolicyByPoints({...policy,priority:['原粹树脂','脆弱树脂'],originalPointsLimit:40,fragileResinUseCount:2,fragileStockLimit:1},240);
 assert.equal(p.fragileResinUseCount,1);assert.equal(p.resinBudget.plannedResin,100);assert.equal(p.transientResinUseCount,0);
});
test('每日脆弱账本跨多次运行、挂账和不同服务器日',async()=>{
 const f=fixture(),l=dailyLedger(f.file,uid,8,date,200,0);
 assert.equal(l.fragileRemaining(2),2);await l.begin(120,0,null,2,5,2);
 assert.equal(l.fragileRemaining(2),0);assert.equal(l.pending(),120);
 await l.finish(60,0,null,1,4);assert.equal(l.pending(),0);assert.equal(l.remaining(),140);
 let same=dailyLedger(f.file,uid,8,date,200,0);assert.equal(same.fragileRemaining(2),1);
 await assert.rejects(same.begin(120,0,null,2,4,2));await same.begin(60,0,null,1,4,2);
 await same.finish(null,0,null,null,null);assert.equal(same.pending(),60);
 same=dailyLedger(f.file,uid,8,date,200,0);assert.equal(same.fragileRemaining(2),0);
 const next=dailyLedger(f.file,uid,8,date+86400000,200,0);assert.equal(next.fragileRemaining(2),2);
});
test('明确授权且原粹0，最多使用2个脆弱，消耗120不超每日预算',async()=>{
 const f=fixture(),l=dailyLedger(f.file,uid,8,date,200,0),stock=[5,3];
 const out=await runDailyResin({plan:{todayQueue:[]},settings:base,recipes:{},domainPolicy:policy,fallback:t,read:async()=>0,readFragile:async()=>stock.shift(),execute:async e=>{
 assert.equal(e.config.resinPolicy.fragileResinUseCount,2);
 assert.equal(e.config.resinPolicy.transientResinUseCount,0);assert.equal(e.resinBudget.plannedResin,120);return structuredClone(completed);
 },entries:[],log:{info(){},warn(){}},ledger:l});
 assert.equal(out.status,'completed');assert.equal(l.pending(),0);assert.equal(l.fragileRemaining(2),0);assert.equal(l.remaining(),80);
});
test('默认关闭、未知库存、预算不足、未授权数量时不使用脆弱',async()=>{
 for(const [s,b,stock] of [[{...base,ganlinFragile:false},200,5],[base,200,null],[base,40,5],[{...base,ganlinFragileLimit:'0'},200,5]]){
 const f=fixture(),l=dailyLedger(f.file,uid,8,date,b,0);
 const out=await runDailyResin({plan:{todayQueue:[]},settings:s,recipes:{},domainPolicy:policy,fallback:t,read:async()=>0,readFragile:async()=>stock,execute:async()=>assert.fail('不得使用'),entries:[],log:{info(){},warn(){}},ledger:l});
 assert.equal(out.status,'skipped');assert.equal(l.pending(),0);
 }
});
test('原粹足够，不读取或使用脆弱；无目标不使用',async()=>{
 const f=fixture(),l=dailyLedger(f.file,uid,8,date,60,0);const read=[60,0];let calls=0;
 await runDailyResin({plan:{todayQueue:[]},settings:base,recipes:{},domainPolicy:policy,fallback:t,read:async()=>read.shift(),readFragile:async()=>assert.fail('无需脆弱'),execute:async e=>{calls++;assert.equal(e.config.resinPolicy.fragileResinUseCount,0);return structuredClone(completed)},entries:[],log:{info(){},warn(){}},ledger:l});assert.equal(calls,1);
 const l2=dailyLedger(fixture().file,uid,8,date,200,0);await runDailyResin({plan:{todayQueue:[]},settings:base,recipes:{},domainPolicy:policy,fallback:null,read:async()=>0,readFragile:async()=>assert.fail('无目标'),execute:async()=>assert.fail('无目标'),entries:[],log:{info(){},warn(){}},ledger:l2});
});
test('脆弱混合消耗核销、数量不明时不得释放挂账',()=>{
 const p=limitDomainResinPolicyByPoints({...policy,priority:['原粹树脂','脆弱树脂'],originalPointsLimit:40,fragileResinUseCount:2,fragileStockLimit:1},100);
 const e={resinBudget:p.resinBudget};
 assert.deepEqual(settleFragileResin(40,20,null,null,5,4,e,completed),{points:100,fragile:1});
 for(const n of [null,3,6])assert.equal(settleFragileResin(40,20,null,null,5,n,e,completed),null);
});
test('AI只允许明确且完整树脂授权，不允许错误数量或每日方案越权',()=>{
 const db={materials:['钩钩果']},plan={version:4,mode:'material',materials:[{name:'钩钩果',count:5}],budget:100,resin:{condensed:false,fragile:true,fragileDailyMax:1}};
 assert.equal(readMode(plan,db,()=>{},{}),plan);
 for(const resin of [{fragile:true},{...plan.resin,fragileDailyMax:-1},{...plan.resin,fragile:'yes'}])assert.throws(()=>readMode({...plan,resin},db,()=>{},{}));
 assert.throws(()=>readMode({version:4,mode:'daily',name:'test',connect:false,tasks:[{name:'mail',enabled:true}],resin:plan.resin},db,()=>{},{}));
});

test('0.68/0.69 native Strict budget never mixes original tiers and caps each native count',()=>{
 const p=limitDomainResinPolicyByPoints({...policy,strictNativeBudget:true,originalPointsLimit:100},100);
 assert.equal(p.originalResin20UseCount,5);assert.equal(p.originalResin40UseCount,0);assert.equal(p.resinBudget.plannedResin,100);
 const q=limitDomainResinPolicyByPoints({...policy,strictNativeBudget:true,originalPointsLimit:80},80);
 assert.equal(q.originalResin20UseCount,0);assert.equal(q.originalResin40UseCount,2);
 const f=limitDomainResinPolicyByPoints({...policy,strictNativeBudget:true,priority:['脆弱树脂'],fragileResinUseCount:1000,fragileStockLimit:1000},60000);
 assert.equal(f.fragileResinUseCount,999);assert.equal(f.resinBudget.plannedResin,59940);
});
