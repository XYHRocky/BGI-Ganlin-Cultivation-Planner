import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareLegacyRouteEndpoint,resolveRouteCompletionEvidence} from '../core/route-executor.js';
const route={info:{map_name:'Teyvat'},positions:[{x:0,y:0,type:'teleport'},{x:50,y:0,type:'path'},{x:90,y:0,type:'path'},{x:100,y:0,type:'target'}]};
const prep=()=>prepareLegacyRouteEndpoint(()=>JSON.stringify(route),()=>({X:-10,Y:0}));
const sleep=async()=>{};
test('void result and independent final coordinates produce inferred completion',async()=>{const e=await resolveRouteCompletionEvidence(undefined,await prep(),()=>({X:99,Y:0}),sleep);assert.equal(e.kind,'endpoint-inferred');assert.equal(e.distance,1)});
test('native true sufficient; native false never overridden',async()=>{assert.equal((await resolveRouteCompletionEvidence(true,null,null,null)).kind,'native');assert.equal(await resolveRouteCompletionEvidence(false,await prep(),()=>({X:99,Y:0}),sleep),null)});
test('same starting position, loop, malformed data and nonmovement end do not prove completion',async()=>{assert.equal(await prepareLegacyRouteEndpoint(()=>JSON.stringify(route),()=>({X:100,Y:0})),null);const loop={...route,positions:[{x:100,y:0,type:'teleport'},...route.positions]};assert.equal(await prepareLegacyRouteEndpoint(()=>JSON.stringify(loop),()=>({X:-10,Y:0})),null);assert.equal(await prepareLegacyRouteEndpoint(()=>'{bad',()=>({X:0,Y:0})),null);assert.equal(await prepareLegacyRouteEndpoint(()=>JSON.stringify({...route,positions:[...route.positions,{x:100,y:0,type:'orientation'}]}),()=>({X:0,Y:0})),null)});
test('cancellation and poor end location cannot invent success',async()=>{const pending=await prep();assert.equal(await resolveRouteCompletionEvidence(undefined,pending,()=>({X:55,Y:0}),sleep),null);let i=0;assert.equal(await resolveRouteCompletionEvidence(undefined,pending,()=>({X:++i===1?99:55,Y:0}),sleep),null);await assert.rejects(()=>resolveRouteCompletionEvidence(undefined,pending,()=>({X:99,Y:0}),async()=>{const e=new Error('cancelled');e.name='AbortError';throw e}),/cancelled/)});

test('legacy route with missing map uses documented Teyvat fallback and short terminal cluster', async()=>{
  const old={info:{bgi_version:'0.42.0'},positions:[{x:3435.74,y:-1470.66,type:'teleport'},{x:3329.41,y:-1479.33,type:'target'},{x:3329.4,y:-1485.36,type:'path'},{x:3331.17,y:-1491.76,type:'path'},{x:3335.74,y:-1492.34,type:'target'}]};
  const p=await prepareLegacyRouteEndpoint(()=>JSON.stringify(old),map=>{assert.equal(map,'Teyvat');return {x:2297,y:-824}});
  assert.equal(p.mapName,'Teyvat');assert.equal((await resolveRouteCompletionEvidence(undefined,p,map=>{assert.equal(map,'Teyvat');return {X:3335.74,Y:-1492.34}},sleep)).kind,'endpoint-inferred');
});
test('mapName alias, explicit invalid map and blank map',async()=>{
  const p=await prepareLegacyRouteEndpoint(()=>JSON.stringify({...route,info:{mapName:'SeaOfBygoneEras'}}),map=>{assert.equal(map,'SeaOfBygoneEras');return {x:-10,y:0}});assert.equal(p.mapName,'SeaOfBygoneEras');
  assert.equal(await prepareLegacyRouteEndpoint(()=>JSON.stringify({...route,info:{map_name:42}}),()=>({x:-10,y:0})),null);
  assert.equal((await prepareLegacyRouteEndpoint(()=>JSON.stringify({...route,info:{map_name:' '}}),()=>({x:-10,y:0}))).mapName,'Teyvat');
});
test('ambiguous return to an earlier endpoint stays unconfirmed',async()=>{const r={info:{},positions:[{x:0,y:0,type:'teleport'},{x:100,y:0,type:'path'},{x:50,y:0,type:'path'},{x:100,y:0,type:'target'}]};assert.equal(await prepareLegacyRouteEndpoint(()=>JSON.stringify(r),()=>({x:-10,y:0})),null)});
test('legacy endpoint restores main UI, waits through default cache, then requires two near samples',async()=>{
  let restored=false,reads=0;const pauses=[],logs=[];const result=await resolveRouteCompletionEvidence(undefined,await prep(),()=>{assert.ok(restored);reads++;return reads===1?null:{X:100,Y:0}},async ms=>pauses.push(ms),{restoreMainUi:async()=>{restored=true},diagnose:d=>logs.push(d)});
  assert.equal(result.kind,'endpoint-inferred');assert.equal(reads,3);assert.deepEqual(pauses,[10,1100,1100,1100,10]);assert.equal(logs.filter(d=>d.code==='position-sample').length,3);
});
test('nonboolean opaque native result is diagnosed and never treated as success',async()=>{
  const logs=[];assert.equal(await resolveRouteCompletionEvidence({},await prep(),()=>({x:100,y:0}),sleep,{diagnose:d=>logs.push(d)}),null);assert.equal(logs[0].code,'native-unknown-type');assert.equal(logs[0].nativeType,'object');
});
test('main UI recovery failure or late cancellation cannot write CD',async()=>{
  const logs=[];const p=await prep();assert.equal(await resolveRouteCompletionEvidence(undefined,p,()=>({x:100,y:0}),sleep,{restoreMainUi:async()=>{throw Error('ui not available')},diagnose:d=>logs.push(d)}),null);assert.equal(logs[0].code,'main-ui-unavailable');let count=0;await assert.rejects(()=>resolveRouteCompletionEvidence(undefined,p,()=>({x:100,y:0}),async()=>{if(++count===4){const e=Error('cancelled');e.name='AbortError';throw e}}),/cancelled/);
});
test('real observed legacy 0.68 opaque Task return reaches endpoint verification only when opted in',async()=>{
  const reports=[];const p=await prep();let restored=false;
  const evidence=await resolveRouteCompletionEvidence({},p,()=>{assert.ok(restored);return {X:100,Y:0}},sleep,{allowOpaqueLegacyResult:true,restoreMainUi:async()=>{restored=true},diagnose:e=>reports.push(e)});
  assert.equal(evidence.kind,'endpoint-inferred');assert.equal(reports[0].code,'legacy-opaque-void');
  assert.equal(await resolveRouteCompletionEvidence({},p,()=>({X:60,Y:0}),sleep,{allowOpaqueLegacyResult:true}),null);
  assert.equal(await resolveRouteCompletionEvidence({Success:false},p,()=>({X:100,Y:0}),sleep,{allowOpaqueLegacyResult:true}),null);
  assert.equal(await resolveRouteCompletionEvidence(false,p,()=>({X:100,Y:0}),sleep,{allowOpaqueLegacyResult:true}),null);
  assert.equal(await resolveRouteCompletionEvidence({},p,()=>({X:100,Y:0}),sleep),null);
});