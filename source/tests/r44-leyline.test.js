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

import {augmentLeylineMaterials,parseMaterialInventoryTargets} from '../core/manual-material-targets.js';
import {buildPlan} from '../core/scheduler.js';
import {buildDisplayShortages} from '../core/display-shortages.js';
import {resolveLeyLineRoute,selectLeyLineReward,runAuthorizedLeyLine} from '../core/leyline-compat.js';
const resource={executionType:'leyLine',status:'supported',materialId:'202',materialName:'摩拉',leyLineKind:'藏金之花',stockGoal:1000000};
test('R4.4 显式库存目标正确生成地脉花缺口，未确认不运行',()=>{
 const materials={'202':{name:'摩拉',status:'excluded'}};augmentLeylineMaterials(materials);
 const p=parseMaterialInventoryTargets('摩拉=1000000;大英雄的经验=100',materials,{},{});const req=new Map(p.targets[0].requirements.map(x=>[x.materialId,x.count]));
 const plan=buildPlan(buildDisplayShortages(req,{'202':900000}, {},materials),1);
 assert.equal(plan.todayQueue.length,1);assert.equal(plan.todayQueue[0].stockGoal,1000000);assert.equal(plan.todayQueue[0].leyLineKind,'藏金之花');
 assert.equal(plan.manualItems[0].materialId,'104003');
});
test('R4.4 达标停止且不误刷备用树脂',async()=>{
 const g=l(host(),200),original=[200,160,120],counts=[900000,960000,960000,1020000];let claims=0;
 const r=await run(g,{plan:{todayQueue:[resource]},fallback:null,settings:{...base,ganlinSeparateResin:true,ganlinFragile:false,ganlinCondensed:false},read:async()=>original.shift(),readResource:async()=>counts.shift(),prepare:()=>({legacyLeyLine:true}),execute:async(e,p)=>{claims++;assert.equal(e.maxClaims,1);assert.equal(p.authorization.points,40);return createRunExecution({task:resource,status:'unconfirmed',code:'reward_unconfirmed'})}});
 assert.equal(claims,2);assert.equal(g.pending(),0);assert.equal(g.remaining(),120);
});
test('R4.4 未确认库存不领、无法识别领奖不会扣除预留',async()=>{
 for(const readResource of [async()=>null,async()=>1000000,async()=>1]){
 const g=l(host(),40);let calls=0;
 await run(g,{plan:{todayQueue:[resource]},fallback:null,settings:{...base,ganlinSeparateResin:true,ganlinFragile:false,ganlinCondensed:false},read:async()=>40,readResource,prepare:()=>({legacyLeyLine:true}),execute:async()=>{calls++;return createRunExecution({task:resource,status:'skipped',code:'legacy_no_claim'})}});
 assert.equal(g.remaining(),40);assert.equal(g.pending(),0);assert.ok(calls<=1);
 }
});
const row=(text,x,y,width=150,height=30)=>({text,x,y,width,height});
const rows=[row('激活地脉之花',900,150),row('20点原粹树脂',500,380),row('使用',1250,380),row('浓缩树脂',500,500),row('使用',1250,500),row('脆弱树脂',500,620),row('使用',1250,620)];
const icons={'浓缩树脂':[row('',400,500,30,30)],'脆弱树脂':[row('',400,620,30,30)]};
test('R4.4 奖励必须匹配授权树脂与上限、标题、唯一图标',()=>{
 assert.equal(selectLeyLineReward(rows,{type:'original20',points:20},icons).cost,20);
 assert.equal(selectLeyLineReward([...rows,row('40点原粹树脂',500,740),row('使用',1250,740)],{type:'original40',points:40},icons).cost,40);
 assert.equal(selectLeyLineReward(rows.map(r=>r.text==='20点原粹树脂'?{...r,text:'40点原粹树脂'}:r),{type:'original20',points:20},icons),null);
 assert.equal(selectLeyLineReward(rows,{type:'condensed',points:60},icons).y,515);
 assert.equal(selectLeyLineReward(rows,{type:'condensed',points:60},{}),null);
 assert.equal(selectLeyLineReward(rows.slice(1),{type:'fragile',points:60},icons),null);
 assert.equal(selectLeyLineReward([...rows,row('使用',1300,500)],{type:'condensed',points:60},icons),null);
});
test('R4.4 领取只点一次，截图变化则零次，干跑不进战斗',async()=>{
 for(const mode of ['ok','changed','dry']){
 let click=0,read=0,fights=0,homes=0;
 const io={findRoute:async()=>({rel:'a'}),followRoute:async()=>{},confirmOutcrop:async()=>true,openOutcrop:async()=>{},confirmFight:async()=>true,fight:async()=>{fights++},confirmBlossom:async()=>true,openBlossom:async()=>{},wait:async()=>{},home:async()=>{homes++},rewardSnapshot:async()=>({rows:++read===2&&mode==='changed'?rows.slice(1):rows,icons}),clickReward:async()=>{click++}};
 await runAuthorizedLeyLine({authorization:{type:'condensed',points:60},io,dryRun:mode==='dry'});
 assert.equal(click,mode==='ok'?1:0);assert.equal(fights,mode==='dry'?0:1);assert.equal(homes,1);
 }
});
test('R4.4 路线只选择唯一附近直达路径，错误点位或危险动作不运行',()=>{
 const db={blossoms:[{id:1,region:'蒙德',position:{x:100,y:100}}],teleports:[],edges:[{target:1,route:'assets/pathing/test.json'}]};
 const route={positions:[{type:'teleport',x:1,y:2},{type:'target',x:100,y:100}]};
 assert.equal(resolveLeyLineRoute(db,{x:105,y:100},'蒙德',()=>route).rel,'pathing/test.json');
 assert.equal(resolveLeyLineRoute(db,{x:200,y:100},'蒙德',()=>route),null);
 assert.equal(resolveLeyLineRoute(db,{x:105,y:100},'蒙德',()=>({...route,positions:[{...route.positions[0],action:'fight'},route.positions[1]]})),null);
});

test('R4.4 已开启的地脉挑战直接接续，禁止重复交互',async()=>{
 let opened=0, fought=0, clicked=0;
 const io={findRoute:async()=>({rel:'a'}),followRoute:async()=>{},isFightActive:async()=>true,confirmOutcrop:async()=>{throw Error('不应再次检测溢口')},openOutcrop:async()=>{opened++},confirmFight:async()=>true,fight:async()=>{fought++},confirmBlossom:async()=>true,openBlossom:async()=>{},wait:async()=>{},home:async()=>{},rewardSnapshot:async()=>({rows,icons}),clickReward:async()=>{clicked++}};
 await runAuthorizedLeyLine({authorization:{type:'original20',points:20},io});
 assert.deepEqual([opened,fought,clicked],[0,1,1]);
});

test('R4.4 实机领奖页只选20个原粹，不点脆弱和原石',()=>{
 const a=[row('地脉之花',878,250,163,49),row('激活地脉之花以收取秘宝。',790,345,325,35),row('请选择激活方式',874,383,173,29),row('使用20个原粹树脂',668,480,209,29),row('使用',1242,480,55,33),row('使用1个脆弱树脂，获取3次产出',673,607,334,27),row('使用',1240,606,55,30),row('使用50原石，获取3次产出',674,719,287,28),row('使用',1240,731,55,30)];
 const exact=selectLeyLineReward(a,{type:'original20',points:20},{});
 assert.deepEqual([exact.x,exact.y,exact.cost],[1270,497,20]);
 assert.equal(selectLeyLineReward(a,{type:'original40',points:40},{}),null);
 assert.equal(selectLeyLineReward(a,{type:'fragile',points:60},{}),null);
 assert.equal(selectLeyLineReward(a.filter(x=>!['请选择激活方式','激活地脉之花以收取秘宝。'].includes(x.text)),{type:'original20',points:20},{}),null);
});

test('地脉花可使用官方图中的连续移动路线，禁止危险动作和循环',()=>{
 const db={blossoms:[{id:1,region:'蒙德',position:{x:100,y:100}},{id:2,region:'蒙德',position:{x:200,y:200}}],teleports:[{id:3,region:'蒙德',position:{x:0,y:0}}],edges:[{source:3,target:1,route:'assets/pathing/a.json'},{source:1,target:2,route:'assets/pathing/b.json'},{source:2,target:1,route:'assets/pathing/c.json'}]};
 const a={positions:[{type:'teleport',x:0,y:0},{type:'target',x:100,y:100}]},b={positions:[{type:'path',x:105,y:105},{type:'path',x:200,y:200}]};
 const read=p=>p.endsWith('a.json')?a:p.endsWith('b.json')?b:{positions:[{type:'path',x:200,y:200},{type:'target',x:100,y:100}]};
 assert.deepEqual(resolveLeyLineRoute(db,{x:200,y:200},'蒙德',read).paths,['pathing/a.json','pathing/b.json']);
 b.positions[1].action='fight';assert.equal(resolveLeyLineRoute(db,{x:200,y:200},'蒙德',read),null);
});
