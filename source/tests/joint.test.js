import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allocate,mergeWeapon,weeklyPlan,dailyLedger,jointSummary} from '../core/joint.js';
import {inspectRoutes} from '../core/inspect-routes.js';
import {validatePlan} from '../settings/plan.js';
const target=(owner,materialId,count)=>({owner,requirements:[{materialId,count}]});
const recipes={b:{inputs:[{id:'a',count:3}],resultCount:1}};
test('共享库存先保留低品质，3:1 折算仅用一次，未知与零区分',()=>{
 const run=a=>allocate(['A','B'],[target('A','b',2),target('B','a',2),target('B','b',1)],{},{a,b:0},{},recipes);
 assert.deepEqual(run(5).rows.map(r=>r.percent),[50,66]);
 assert.deepEqual(run(0).rows.map(r=>r.percent),[0,0]);
 assert.deepEqual(run(null).rows.map(r=>r.percent),[null,null]);
 assert.equal(run(5).rank.b,0);
});
test('武器相同实例只算最高目标，同名不同编号可单列，进度冲突拒绝',()=>{
 const map=new Map(), w=(target,current=20)=>({name:'剑',level:{current,target}});
 assert.ok(mergeWeapon(map,w(60),'x','A'));assert.equal(mergeWeapon(map,w(90),'x','B'),false);
 assert.equal(map.get('x').level.target,90);assert.throws(()=>mergeWeapon(map,w(90,40),'x','B'),/冲突/);
 assert.ok(mergeWeapon(map,w(90),'y','B'));
});
test('周本按确切类型合并，同周只规划一次，折扣按优先级，跨周作废',()=>{
 const rows=['a','b','a','c','d'].map(id=>({missing:[{id,name:id,count:2}]}));
 const weekly={enabled:true,week:'2026-12-21',discounts:1,claimed:['Z'],available:['X','Y'],reserve:true};
 const run=(day,w)=>weeklyPlan({rows},{a:'X',b:'X',c:'Y',d:'Z'},w,day);
 const x=run('2026-12-27',weekly);assert.deepEqual(x.groups[0].items,{a:4,b:2});
 assert.deepEqual(x.groups.map(g=>g.cost),[30,60,0]);assert.equal(x.reserve,90);
 for(const v of [run('2026-12-28',weekly),run('2026-12-21')]){assert.equal(v.reserve,0);assert.ok(v.groups.every(g=>g.manual && g.runs===null))}
});
test('原粹按账号、04:00 日切、实际消耗和中断挂账',async()=>{
 const m=new Map(),file={IsFile:k=>m.has(k),readTextSync:k=>m.get(k),writeText:async(k,v)=>m.set(k,v)};
 const l=(i=1,t=0)=>dailyLedger(file,i,28800000,Date.parse('2026-12-20T19:59Z')+t,120,30);
 const a=l();await a.begin(60);assert.equal(l().remaining(),30);await a.finish(20);assert.equal(l().remaining(),70);
 await a.begin(40);assert.equal(l().remaining(),30);assert.equal(l(2).remaining(),90);assert.equal(l(1,60000).remaining(),90);
});
test('路线预检按已达、未知、缺订阅、无匹配区分',()=>{
 const plan={requirements:{1:2,2:3,3:4,4:5},displayShortages:[2,3,4].map(materialId=>({materialId}))};
 const rec=Object.fromEntries([1,2,3,4].map(i=>[i,{name:'花'+i,type:'localSpecialty'}]));
 const r=inspectRoutes({plan,settings:{},materials:rec,sources:rec,inventory:{2:null,3:0,4:1},
 file:{IsFile:()=>true,readTextSync:()=>JSON.stringify({commit:'demo',paths:{花3:['pathing/X']}})}});
 assert.deepEqual(r.items.map(i=>i.status),['目标已达或可折算','库存未识别','尚未订阅','无可靠匹配']);
});
test('首领按角色优先级执行，材料齐全后交给下一位',()=>{
 const plan={todayQueue:['b','a'].map(materialId=>({executionType:'boss',bossName:materialId,materials:[{materialId,shortage:1}]})),displayShortages:[]};
 const run=a=>jointSummary({joint:{names:['A','B'],targets:[target('A','a',1),target('B','b',1)]},goals:{},rulebook:{},inventory:{a,b:0},materials:{},recipes:{},plan,table:{},date:'2026-12-25'});
 assert.equal(run(0).today[0],'a');assert.equal(run(1).today[0],'b');
});
test('示例通过，未知键、重复及越界拒绝，周本默认关闭',()=>{
 const get=n=>JSON.parse(readFileSync(new URL('../settings/'+n+'.json',import.meta.url)));
 const p=get('example'),s=get('plan.schema');assert.ok(!validatePlan(p,s).weekly?.enabled);
 for(const x of [{heroes:[...p.heroes,...p.heroes]},{budget:-1},{command:'no'}])assert.throws(()=>validatePlan({...p,...x},s));
});

test('利齿旧版模板与原生字典联合复核，冲突下的零不能确认，正值才接受',async()=>{
 const {scanLegacyFirst,guardNativeCounts}=await import('../core/legacy-bridge.js');
 const name='横行霸者的利齿',items=[{materialId:'112103',name}];
 const primary=await scanLegacyFirst(items,{},false,{info(){},warn(){}},'测试',async groups=>{
   assert.ok(groups['怪物掉落素材'].includes(name));return [[{name,count:0}]];
 });
 assert.equal(primary.reasons.get(name),'数量异常');
 for(const v of [0,-1,undefined,-2,24]){
   const x=guardNativeCounts({[name]:v},items,primary.reasons,{});
   assert.equal(x[name],v===24?24:-2);
 }
});
