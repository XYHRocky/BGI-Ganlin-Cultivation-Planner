import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareLegacyRouteMovement,resolveRouteCompletionEvidence} from '../core/route-executor.js';
const route={info:{map_name:'Teyvat',map_match_method:'SIFT'},positions:[{x:0,y:0,type:'teleport'},{x:100,y:0,type:'path'},{x:50,y:0,type:'path'},{x:100,y:0,type:'target'}]};
const sleep=async()=>{};
const prep=()=>prepareLegacyRouteMovement(()=>JSON.stringify(route),()=>({X:-10,Y:0}));
test('回环、共享终点的原版路线可以按实际移动记录CD',async()=>{
 let restored=false;
 const p=await prep();
 const e=await resolveRouteCompletionEvidence({},p,(map,method)=>{assert.equal(map,'Teyvat');assert.equal(method,'SIFT');assert.ok(restored);return {X:100,Y:0}},sleep,{allowOpaqueLegacyResult:true,restoreMainUi:async()=>{restored=true}});
 assert.equal(e.kind,'legacy-movement');assert.equal(e.distance,110);
});
test('旧版缺地图名默认Teyvat，显式非法地图不猜测',async()=>{
 assert.equal((await prepareLegacyRouteMovement(()=>JSON.stringify({info:{},positions:route.positions}),()=>({X:0,Y:0}))).mapName,'Teyvat');
 assert.equal(await prepareLegacyRouteMovement(()=>JSON.stringify({info:{map_name:42}}),()=>({X:0,Y:0})),null);
 assert.equal(await prepareLegacyRouteMovement(()=>'{bad',()=>({X:0,Y:0})),null);
});
test('5单位移动门槛保持旧版规则，静止不记CD',async()=>{
 const p=await prep();
 assert.equal(await resolveRouteCompletionEvidence(undefined,p,()=>({X:-6,Y:0}),sleep),null);
 assert.equal((await resolveRouteCompletionEvidence(undefined,p,()=>({X:-5,Y:0}),sleep)).kind,'legacy-movement');
});
test('原生明确成功与失败、未知对象均不被误写为成功',async()=>{
 const p=await prep();
 assert.equal((await resolveRouteCompletionEvidence(true,null,null,null)).kind,'native');
 assert.equal(await resolveRouteCompletionEvidence(false,p,()=>({X:100,Y:0}),sleep),null);
 assert.equal(await resolveRouteCompletionEvidence({Success:false},p,()=>({X:100,Y:0}),sleep,{allowOpaqueLegacyResult:true}),null);
 assert.equal(await resolveRouteCompletionEvidence({},p,()=>({X:100,Y:0}),sleep),null);
});
test('定位缺失按原版超过10秒的兜底规则，短时不记录',async()=>{
 const p=await prepareLegacyRouteMovement(()=>JSON.stringify(route),()=>null);
 assert.equal(await resolveRouteCompletionEvidence(undefined,p,()=>null,sleep,{startedAtMs:0,now:()=>10000}),null);
 assert.equal((await resolveRouteCompletionEvidence(undefined,p,()=>null,sleep,{startedAtMs:0,now:()=>10001})).kind,'legacy-duration-fallback');
});
test('取消或者回主界面失败不记CD',async()=>{
 const p=await prep();
 const cancel=async()=>{const e=Error('cancelled');e.name='AbortError';throw e};
 await assert.rejects(()=>resolveRouteCompletionEvidence(undefined,p,()=>({X:100,Y:0}),cancel),/cancelled/);
 assert.equal(await resolveRouteCompletionEvidence(undefined,p,()=>({X:100,Y:0}),sleep,{restoreMainUi:async()=>{throw Error('ui unavailable')}}),null);
});
test('关闭CD时不再要求定位或终点证据',async()=>{
 const result=await resolveRouteCompletionEvidence({},null,null,sleep,{allowOpaqueLegacyResult:true,cooldownEnabled:false});
 assert.equal(result.kind,'native-returned');
 assert.equal(await resolveRouteCompletionEvidence(false,null,null,sleep,{cooldownEnabled:false}),null);
});
