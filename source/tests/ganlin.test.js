import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepared,cost,groupSets,budget,readMode,routeScopeItems,connection,applyOrder,current} from '../settings/r4.js';
import {validatePlan} from '../settings/plan.js';
import {effectiveOptions} from '../settings/policy.js';
const db=JSON.parse(readFileSync(new URL('../settings/ganlin.json',import.meta.url))),schema=JSON.parse(readFileSync(new URL('../settings/plan.schema.json',import.meta.url)));
test('甘霖 四格舍入、逐项齐全与未知',()=>{
 for(const [have,cells,color] of [[0,0,'empty'],[25,1,'red'],[50,2,'orange'],[75,3,'yellow'],[87.5,4,'yellow'],[90,4,'yellow'],[100,4,'green'],[null,0,'gray']]){
  const g=prepared([{need:100,have,weight:1}]);assert.equal(g.cells,cells);assert.equal(g.color,color);
 }
 assert.equal(prepared([{need:1,have:1,weight:9999},{need:1,have:0,weight:1}]).color,'yellow');
 assert.equal(prepared([{need:1,have:1,weight:1},{excluded:true}]).color,'green');
 assert.equal(prepared([{excluded:true}]).color,'gray');
 assert.ok(cost({executionType:'boss'},1,0)>cost({name:'摩拉'},60000,0));
});
test('甘霖 套装跨域去重、版本与无上限预算',()=>{
 const sets=['肇史之遗','被怜爱的少女','遥天奉翠华引'];
 const rows=groupSets(sets,db.sets,'0.69.0');assert.equal(rows.length,2);assert.equal(rows[0].sets.length,2);
 assert.throws(()=>groupSets(sets,db.sets,'0.68.0'));
 for(const n of [-1,0.1,null,'10',NaN,Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>budget(n));
 assert.equal(budget(310),310);assert.equal(budget(),200);
 assert.equal(effectiveOptions({ganlinV4:true,ganlinCondensed:true}).resinStrategy,'仅原粹');
 assert.equal(effectiveOptions({ganlinV4:true,ganlinCurrent:true}).domainTeamName,current);
});
test('甘霖 按模块缩小查找范围，不混入非路线目标',()=>{
 const plan={displayShortages:[{materialId:1},{materialId:2}],requirements:{1:5,2:7}};
 const r=routeScopeItems(plan,{1:{type:'monster'},2:{type:'localSpecialty'}},{ganlinV4:true,gatheringRouteExecutionEnabled:true});
 assert.deepEqual(r.requirements,{2:7});assert.equal(r.displayShortages.length,1);
});
test('甘霖 AI 四模式候选共用校验，不允许越权和编辑脚本',()=>{
 const examples=[{mode:'hero',plan:{heroes:[{name:'北斗',level:90,talents:[1,9,9]}],budget:350}},{mode:'material',materials:[{name:'钩钩果',count:3}],budget:0},{mode:'artifact',sets:['被怜爱的少女']},{mode:'daily',name:'模拟',connect:false,tasks:[{name:'邮件',enabled:true}]}];
 for(const p of examples){
  p.version=4;assert.deepEqual(readMode(p,db,validatePlan,schema),p);
  assert.throws(()=>readMode({...p,command:'launch'},db,validatePlan,schema));
 }
 assert.throws(()=>readMode({...examples[1],materials:[{name:'钩钩果',count:0}]},db,validatePlan,schema));
 assert.throws(()=>readMode({...examples[2],sets:['未知']},db,validatePlan,schema));
 const rows=[{id:'a',name:'自动秘境',enabled:true},{id:'b',name:'领取每日奖励',enabled:true}];
 const ar=connection(rows);assert.equal(ar.length,5);assert.equal(ar[0].enabled,false);assert.equal(rows[0].enabled,true);
 assert.throws(()=>connection(ar));assert.throws(()=>applyOrder(rows,[{name:'错误'},{name:'领取每日奖励'}]));
});

import {skipProof,checkModules,blockRoutes} from '../settings/policy.js';
test('甘霖 预检使用授权模块，盘点不执行，跳过只适用同目标同模块同缺口',()=>{
 const s={ganlinV4:true,gatheringRouteExecutionEnabled:true,inventoryPreviewOnly:true,materialInventoryTargets:'钩钩果=10'};
 assert.equal(effectiveOptions(s).gatheringRouteExecutionEnabled,false);
 assert.equal(checkModules(s).gatheringRouteExecutionEnabled,true);
 assert.equal(checkModules({...s,gatheringRouteExecutionEnabled:false},{routeFlags:s}).gatheringRouteExecutionEnabled,true);
 const report={items:[{status:'尚未订阅',name:'钩钩果'}]};
 assert.ok(blockRoutes(s,report));s.ganlinSkipMissing=true;
 s.ganlinDrafts=JSON.stringify({skipProof:skipProof(s,['钩钩果'])});
 assert.ok(!blockRoutes(s,report));assert.ok(blockRoutes({...s,monsterRouteExecutionEnabled:true},report));
 assert.ok(blockRoutes({...s,materialInventoryTargets:'钩钩果=20'},report));
 assert.ok(blockRoutes(s,{items:[{name:'钩钩果',status:'库存未识别'}]}));
 assert.ok(blockRoutes(s,{items:[{name:'落落莓',status:'尚未订阅'}]}));
});

test('一条龙接入停用已有补委托及动态识别的同功能组，混合组禁止直接接入',()=>{const rows=[{id:'a',name:'每日-历练点不足补委托',enabled:true},{id:'b',name:'自定义补委托',enabled:true,conflict:true},{id:'c',name:'领取每日奖励',enabled:true}];const next=connection(rows);assert.equal(next[0].enabled,false);assert.equal(next[1].enabled,false);assert.throws(()=>connection([...rows,{id:'d',name:'混合组',enabled:true,conflictProblem:true}]));});

import {routeImportUri} from '../settings/policy.js';
test('一键补订阅复制官方原生订阅URI而不是普通目录文本',()=>{const a=['pathing/地方特产/微光角菌/测试+目录','pathing/敌人与魔物/丘丘人'];const u=new URL(routeImportUri(a));assert.equal(u.protocol,'bettergi:');const json=decodeURIComponent(Buffer.from(u.searchParams.get('import'),'base64').toString('utf8'));assert.deepEqual(JSON.parse(json),a);assert.throws(()=>routeImportUri(['pathing/地方特产/../坏目录']));});
