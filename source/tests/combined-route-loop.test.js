import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deriveRouteObjective,evaluateRouteObjective,estimateRouteBatch,measureYieldUnits,getHistoricalYields} from '../core/route-batch.js';
import {createRouteCooldownTracker} from '../core/route-cooldown.js';
import {createExecutionOutcome} from '../core/execution-outcome.js';
import {prepareLegacyRouteMovement,resolveRouteCompletionEvidence} from '../core/route-executor.js';
const get=x=>JSON.parse(readFileSync(new URL(`../data/${x}.json`,import.meta.url),'utf8'));
const materials=get('materials'),recipes=get('crafting-recipes'),rules=get('route-cooldown-rules');
const code=readFileSync(new URL('../main.js',import.meta.url),'utf8');
const start=code.indexOf('async function executeMatchedRoutes('),end=code.indexOf('function buildSkippedRouteRecord',start);
const body=code.slice(start,end).trim();
function harness({count=7,requireHigh=10,gainHigh=1,seedHistory=true,failAt=0,falseAt=0,unknownAt=0}){
  const paths=Array.from({length:count},(_,i)=>`敌人与魔物/纳塔龙众/${i+1}.json`);
  const route={type:'monster',partyName:'木偶队',name:'龙众材料',materials:[{materialId:'112103',name:'横行霸者的利齿',shortage:requireHigh}],scanMaterialIds:['112101','112102','112103'],paths};
  const goal={'112102':18,'112103':requireHigh};const initial={'112101':0,'112102':18,'112103':0};let stock={...initial};
  const obj=deriveRouteObjective(route,goal,recipes), history=seedHistory?[{execution:{routes:[{batchObjectiveKey:obj.key,batchScans:[{trusted:true,paths:2,yieldUnits:18}]}]}}]:[];
  const store=new Map(), run=[], scans=[], messages=[];
  const deps={
    buildRouteExecutionPlan:()=>[route],createRouteCooldownTracker,prepareLegacyRouteMovement,resolveRouteCompletionEvidence,
    deriveRouteObjective,evaluateRouteObjective,estimateRouteBatch,measureYieldUnits,getHistoricalYields,
    createExecutionOutcome,ServerTime:{GetServerTimeZoneOffset:()=>8*3600000},
    file:{IsFile:p=>store.has(p),readTextSync:p=>p==='data/route-cooldown-rules.json'?JSON.stringify(rules):store.get(p),writeText:async(p,s)=>store.set(p,s)},
    dispatcher:{AddTrigger:()=>{}},RealtimeTimer:class{},log:{info:(...args)=>messages.push(args),warn:()=>{},error:()=>{}},
    buildSkippedRouteRecord:(_route,_materials,reason)=>({status:'skipped',stage:'preflight',reason,paths:[],materials:[]}),
    switchTaskParty:async()=>true,
    pathingScript:{IsFile:()=>true,RunFileFromUser:async()=>{}},
    runSubscribedRouteFile:async(_native,p)=>{run.push(p);if(failAt&&run.length===failAt)throw new Error('native failure');if(run.length===falseAt)return false;if(run.length===unknownAt)return undefined;stock['112103']+=gainHigh;return true;},
    scanInventoryItemIds:async()=>{scans.push(run.length);return {inventory:{...stock},issueNames:[],notFoundNames:[],decreasedNames:[]}},
    isCancellationError:()=>false,withExecutionContext:e=>e,classifyExecutionError:()=>({status:'failed',message:'native failure',severity:'fatal',code:'external_task_error',stage:'task'}),isUnsafeRouteFailure:r=>r.status==='failed',
  };
  const actual=new Function(...Object.keys(deps),`return (${body})`)(...Object.values(deps));
  const go=()=>actual({},{routeCooldownEnabled:true,routeCooldownAccount:'test',routeBatchEnabled:true,routeBatchMax:4},materials,recipes,{}, {requirements:goal,initialInventory:initial,history,initialIssueNames:[]});
  return {go,run,scans,store,paths,stock};
}
test('actual main route loop: one missing purple, executes one route, scans and stops',async()=>{const h=harness({requireHigh:1});const r=await h.go();assert.equal(h.run.length,1);assert.deepEqual(h.scans,[1]);assert.equal(r.records[0].stoppedAtTarget,true);assert.equal(r.records[0].paths.length,1);assert.equal(r.records[0].targetSkippedPaths.length,6);});
test('actual main route loop: target far, groups 4 routes before scan, avoids extra final scan',async()=>{const h=harness({requireHigh:10,count:7});await h.go();assert.equal(h.run.length,7);assert.deepEqual(h.scans,[4]);});
test('actual main route loop: zero material gains do not halt eligible routes',async()=>{const h=harness({requireHigh:1,count:3,gainHigh:0});await h.go();assert.equal(h.run.length,3);assert.deepEqual(h.scans,[1,2]);});
test('actual main route loop: restart skips completed routes, no extra inventory scans',async()=>{const h=harness({requireHigh:10,count:3});await h.go();const r=await h.go();assert.equal(h.run.length,3);assert.equal(h.scans.length,0);assert.equal(r.records[0].status,'skipped');assert.equal(r.records[0].cooldownSkippedPaths.length,3);});
test('actual main route loop: failing route not marked complete, successful prior route remains',async()=>{const h=harness({requireHigh:10,count:4,failAt:2});await h.go();const c=createRouteCooldownTracker({exists:p=>h.store.has(p),read:p=>h.store.get(p),write:async()=>{},ruleData:rules,account:'test',serverOffsetMs:8*3600000});const route={type:'monster',materials:[{name:'横行霸者的利齿'}]};assert.equal(c.decision(route,h.paths[0]).ready,false);assert.equal(c.decision(route,h.paths[1]).ready,true);});
test('native false leaves CD ready and continues later paths',async()=>{const h=harness({requireHigh:10,count:3,falseAt:2});const r=await h.go();const c=createRouteCooldownTracker({exists:p=>h.store.has(p),read:p=>h.store.get(p),write:async()=>{},ruleData:rules,account:'test',serverOffsetMs:8*3600000});const route={type:'monster',materials:[{name:'横行霸者的利齿'}]};assert.equal(h.run.length,3);assert.equal(r.records[0].nativeUnconfirmedPaths[0].path,h.paths[1]);assert.equal(c.decision(route,h.paths[0]).ready,false);assert.equal(c.decision(route,h.paths[1]).ready,true);assert.equal(c.decision(route,h.paths[2]).ready,false);});
test('old void return does not mark cooldown',async()=>{const h=harness({requireHigh:10,count:2,unknownAt:1});const r=await h.go();const c=createRouteCooldownTracker({exists:p=>h.store.has(p),read:p=>h.store.get(p),write:async()=>{},ruleData:rules,account:'test',serverOffsetMs:8*3600000});const route={type:'monster',materials:[{name:'横行霸者的利齿'}]};assert.equal(r.records[0].nativeUnconfirmedPaths.length,1);assert.equal(c.decision(route,h.paths[0]).ready,true);assert.equal(c.decision(route,h.paths[1]).ready,false);});
test('successful zero yield still records CD',async()=>{const h=harness({requireHigh:1,count:2,gainHigh:0});await h.go();const c=createRouteCooldownTracker({exists:p=>h.store.has(p),read:p=>h.store.get(p),write:async()=>{},ruleData:rules,account:'test',serverOffsetMs:8*3600000});const route={type:'monster',materials:[{name:'横行霸者的利齿'}]};assert.equal(c.decision(route,h.paths[0]).ready,false);assert.equal(c.decision(route,h.paths[1]).ready,false);});
