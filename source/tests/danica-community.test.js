import test from 'node:test';
import assert from 'node:assert/strict';
import { runDanicaCommunityBoss, isDanicaCommunityBoss, DANICA_BOSS } from '../community-danica/adapter.js';
const mock = (result = false) => {
  const calls = [];
  return { calls, deps: { navigateToBoss: async()=>calls.push('go'), runAutoFight: async()=>calls.push('fight'), autoNavigateToReward: async()=>calls.push('find'), takeReward: async()=>{calls.push('claim');return result}, pause: async()=>calls.push('pause') } };
};
test('仅0.68.0达妮卡首领走社区备用',()=>{assert.equal(isDanicaCommunityBoss(DANICA_BOSS,'0.68.0'),true);assert.equal(isDanicaCommunityBoss('浪涛锚定者','0.68.0'),false);assert.equal(isDanicaCommunityBoss(DANICA_BOSS,'0.69.0'),false)});
test('单次只调用一次原版领奖',async()=>{const {calls,deps}=mock();assert.deepEqual(await runDanicaCommunityBoss({bossName:DANICA_BOSS,runCount:1},deps),{claimed:1,insufficientResin:false});assert.deepEqual(calls,['go','fight','find','claim'])});
test('树脂不足立即结束，不再打下一次',async()=>{const {calls,deps}=mock(true);assert.deepEqual(await runDanicaCommunityBoss({bossName:DANICA_BOSS,runCount:3},deps),{claimed:0,insufficientResin:true});assert.equal(calls.filter(x=>x==='claim').length,1)});
test('异常领奖不重试',async()=>{const {calls,deps}=mock();deps.takeReward=async()=>{calls.push('claim');throw new Error('uncertain')};await assert.rejects(runDanicaCommunityBoss({bossName:DANICA_BOSS,runCount:2},deps));assert.equal(calls.filter(x=>x==='claim').length,1)});
test('按现有预算执行次数',async()=>{const {calls,deps}=mock();assert.equal((await runDanicaCommunityBoss({bossName:DANICA_BOSS,runCount:2},deps)).claimed,2);assert.equal(calls.filter(x=>x==='claim').length,2)});
import fs from 'node:fs';
import { applyCharacterOverlay } from '../core/character-overlay.js';
import { readRulebook } from '../core/rulebook.js';
import { parseMaterialInventoryTargets } from '../core/manual-material-targets.js';
import { createPlan } from '../core/planner.js';
const json = name => JSON.parse(fs.readFileSync(new URL('../data/'+name+'.json', import.meta.url), 'utf8'));
test('手动输入破损的燧石目标与角色模式共用同一首领队列',()=>{
 const rulebook=readRulebook(json('rulebook')), materials=json('materials'), recipes=json('crafting-recipes'), sourceCandidates=json('source-candidates'), catalog=json('bettergi-boss-catalog');
 applyCharacterOverlay(json('character-overlay'),rulebook,materials,sourceCandidates,catalog,'0.68.0',true);
 assert.equal(materials[113097].executionType,'boss');
 const manual=parseMaterialInventoryTargets('破损的燧石=40',materials,recipes,sourceCandidates);
 const plan=createPlan({targets:manual.targets,inventory:{113097:6},materials,recipes,rulebook,today:5});
 const task=plan.todayQueue.find(x=>x.bossName===DANICA_BOSS);
 assert.ok(task);
 assert.equal(task.materials[0].shortage,34);
 const met=createPlan({targets:manual.targets,inventory:{113097:40},materials,recipes,rulebook,today:5});
 assert.equal(met.todayQueue.some(x=>x.bossName===DANICA_BOSS),false);
 const role=createPlan({targets:[{kind:'character',name:'达妮卡',level:{current:60,currentLimit:60,target:90}}],inventory:Object.fromEntries(Object.keys(materials).map(id=>[id,id==='113097'?6:0])),materials,recipes,rulebook,today:5});
 assert.equal(role.todayQueue.find(x=>x.bossName===DANICA_BOSS).materials[0].shortage,34);
});

test('0.69 手动燧石目标走原生队列，不走社区补丁',()=>{
 const rulebook=readRulebook(json('rulebook')), materials=json('materials'), recipes=json('crafting-recipes'), sourceCandidates=json('source-candidates'), catalog=json('bettergi-boss-catalog');
 applyCharacterOverlay(json('character-overlay'),rulebook,materials,sourceCandidates,catalog,'0.69.0',false);
 const manual=parseMaterialInventoryTargets('破损的燧石=40',materials,recipes,sourceCandidates);
 const plan=createPlan({targets:manual.targets,inventory:{113097:6},materials,recipes,rulebook,today:5});
 assert.equal(plan.todayQueue.find(x=>x.bossName===DANICA_BOSS).materials[0].shortage,34);
 assert.equal(isDanicaCommunityBoss(DANICA_BOSS,'0.69.0'),false);
});