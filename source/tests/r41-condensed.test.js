import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDomainResinPolicy,limitDomainResinPolicyByPoints} from '../core/resin.js';
import {verifiedCondensedCount,settleResin,runDailyResin} from '../core/daily-resin.js';
const policy=buildDomainResinPolicy({domainUseCondensedResin:true});
test('R4.1 凝缩计量60，库存一枚且原粹只能20时，预算200不超配',()=>{
 const p=limitDomainResinPolicyByPoints({...policy,condensedStockLimit:1,originalPointsLimit:20},200);
 assert.equal(p.condensedResinUseCount,1);assert.equal(p.resinBudget.plannedResin,80);
 assert.equal(p.transientResinUseCount,0);assert.equal(p.fragileResinUseCount,0);
});
test('R4.1 只有观察到已确认的额度变化才核销；未知或超配挂账',()=>{
 const b=limitDomainResinPolicyByPoints({...policy,condensedStockLimit:2,originalPointsLimit:0},120).resinBudget;
 const entry={resinBudget:b}; const ok={status:'completed'};
 assert.equal(settleResin(0,1,2,1,entry,ok),60);
 assert.equal(settleResin(0,0,2,0,entry,ok),120);
 assert.equal(settleResin(0,0,2,null,entry,ok),null);
 assert.equal(settleResin(0,0,2,3,entry,ok),null);
 assert.equal(settleResin(0,0,2,2,entry,ok),null);
 assert.equal(settleResin(0,0,2,2,entry,{code:'no_resin'}),0);
 for(const n of [null,-1,-2,1.1,'1',NaN])assert.equal(verifiedCondensedCount(n),null);
});
test('R4.1 混合消耗保守保留全部原粹上限；浓缩不重复算',()=>{
 const b=limitDomainResinPolicyByPoints({...policy,condensedStockLimit:1,originalPointsLimit:40},100).resinBudget;
 assert.equal(settleResin(40,20,2,1,{resinBudget:b},{status:'completed'}),100);
 assert.equal(settleResin(40,39,2,1,{resinBudget:b},{status:'completed'}),null);
});

test('R4.1 原粹0且已确认2个浓缩，实际执行器编译并核销120点',async()=>{
 const task={executionType:'artifactDomain',status:'supported',domainName:'测试秘境',dailyFallback:true,materials:[],shortage:0};
 const ledger={cap:120,hold:0,used:0,remaining(){return this.cap-this.used},pending(){return this.hold},async begin(n,o,c){assert.equal(o,0);assert.equal(c,2);this.hold=n;this.used+=n},async finish(n,o,c){assert.equal(c,0);assert.equal(n,120);this.used-=this.hold-n;this.hold=0;}};
 const counts=[2,0];const entries=[];
 const result=await runDailyResin({plan:{todayQueue:[]},settings:{ganlinV4:true,ganlinCondensed:true,domainTeamName:'测试队',artifactTeamName:'测试队',resinPolicyV2:{mode:'single',taskLimits:{artifactDomain:{maxResin:120}}}},recipes:{},domainPolicy:buildDomainResinPolicy({domainUseCondensedResin:false}),fallback:task,read:async()=>0,readCondensed:async()=>counts.shift(),execute:async entry=>{
  assert.equal(entry.config.resinPolicy.condensedResinUseCount,2);
  assert.equal(entry.config.resinPolicy.originalResinUseCount+entry.config.resinPolicy.originalResin20UseCount+entry.config.resinPolicy.originalResin40UseCount,0);
  return {status:'completed',code:'task_completed',tasks:[{status:'completed',evidence:{}}],warnings:[],rewards:{},taskRecognizedRewards:{}};
 },entries,log:{info(){},warn(){}},ledger});
 assert.equal(entries.length,1);assert.equal(ledger.pending(),0);assert.equal(ledger.used,120);assert.equal(result.status,'completed');
});
test('R4.1 浓缩库存未知且原粹0时不执行',async()=>{
 const ledger={remaining:()=>120,pending:()=>0,begin:()=>assert.fail('no dispatch')};
 const res=await runDailyResin({plan:{todayQueue:[]},settings:{ganlinV4:true,ganlinCondensed:true,artifactTeamName:'测试队',resinPolicyV2:{mode:'single',taskLimits:{artifactDomain:{maxResin:120}}}},recipes:{},domainPolicy:policy,fallback:{executionType:'artifactDomain',domainName:'测试',status:'supported',dailyFallback:true},read:async()=>0,readCondensed:async()=>null,execute:async()=>assert.fail('no dispatch'),entries:[],log:{info(){},warn(){}},ledger});
 assert.equal(res.status,'skipped');
});
