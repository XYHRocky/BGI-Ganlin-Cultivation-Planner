import test from 'node:test';
import assert from 'node:assert/strict';
import {routeNeeds,verified,chooseParty,ownedCache,withGatherTeam,partyAdapter} from '../core/smart-gather.js';
import {effectiveOptions,exactSubscriptions} from '../settings/policy.js';
import {measureYieldUnits} from '../core/route-batch.js';
const start=['钟离','七七','北斗','芭芭拉'],uid='123456789',team='专用';
const route=(description='',actions=['pick_around'],materials=[])=>routeNeeds(JSON.stringify({info:{description},positions:actions.map(a=>typeof a==='string'?{action:a}:a)}),'采集.json',materials);
const need=route('', ['nahida_collect','pyro_collect','electro_collect']);
test('R3 独立点名和多个元素必须同时满足，最少差分',()=>{
 assert.equal(verified(start,need),false);assert.equal(chooseParty(start,['纳西妲'],need),null);
 const t=chooseParty(start,['纳西妲','安柏','七七'],need);
 assert.ok(verified(t,need));assert.equal(t.filter((x,i)=>x!==start[i]).length,2);
 assert.equal(verified(['钟离','纳西妲','安柏','安柏'],need),false);
 const n=route('必须带钟离和纳西妲');assert.equal(verified(start,n),false);
 assert.ok(verified(start,route('必须带钟离或纳西妲')));
 assert.ok(verified(start,route('推荐纳西妲')));
 assert.ok(!verified(start,route('',['pick_around'],['蒲公英籽'])));
 assert.ok(verified(start,route('',['pick_around'],['烈焰花花蕊'])));
 assert.ok(!verified(start,route('',[{action:'combat_script',action_params:'钟离 hold(e);纳西妲 e'}])));
 for(const f of [()=>route('必须带不存在的角色'),()=>route('', ['other']),()=>route('必须带钟离和北斗或七七'),()=>route('',[{action:'combat_script',action_params:'北斗 e;未知甲 q'}]),()=>routeNeeds('{}')])assert.throws(f);
});
test('R3 账户、缓存有效期、未知库存与虚假拾取',()=>{
 const c=ownedCache();c.set(uid,start,1);assert.deepEqual(c.get(uid,2),start);
 assert.throws(()=>c.get('999999999',2));assert.throws(()=>c.get(uid,60001));assert.throws(()=>c.set('',start,0));
 const objective={scanIds:['1'],count:999,declared:88,fPresses:12};
 assert.equal(measureYieldUnits(objective,{1:5},{1:5},{}),0);
 assert.equal(measureYieldUnits(objective,{1:5},{},{}),null);
 assert.equal(measureYieldUnits(objective,{1:5},{1:8},{}),3);
});
function fixture(){
 const a={team,current:start.slice(),changes:0,closed:0,runs:0,now:()=>10,uid:()=>uid,
  inspect:()=>({team:a.team,names:a.current}),active:()=>a.current,close:()=>a.closed++,
  owned:()=>['安柏','纳西妲'],replace:(i,from,to)=>{assert.equal(a.current[i],from);a.changes++;a.current[i]=to}};
 a.run=()=>withGatherTeam(a,team,need,()=>{a.runs++;assert.ok(verified(a.current,need));return true});
 return a;
}
test('R3 仅专用队，成功复原，错队、未知、失配、取消与超时阻止路线',async()=>{
 const a=fixture();assert.ok(await a.run());assert.deepEqual(a.current,start);assert.equal(a.changes,4);
 for(const fault of [{team:'战斗'},{uid:()=>''},{owned:()=>[]},{current:['钟离']},{active:()=>start},{replace:()=>{}},{owned:()=>{throw Error('超时')}}]){
  const b=Object.assign(fixture(),fault);await assert.rejects(b.run);assert.equal(b.runs,0);
 }
 const b=fixture();const swap=b.replace;b.replace=(...args)=>{swap(...args);if(b.changes===1)throw Error('取消')};
 await assert.rejects(b.run,/取消/);assert.deepEqual(b.current,start);assert.equal(b.runs,0);
 const c=fixture();c.active=()=>{c.team='战斗';return start};await assert.rejects(c.run,/回滚/);assert.equal(c.changes,2);
 const d=fixture();await assert.rejects(()=>withGatherTeam(d,team,need,()=>{throw Error('外部失败')}),/外部失败/);assert.deepEqual(d.current,start);
});
test('R3 专用队设置校验、继承、预览和去重官方路径',()=>{
 assert.throws(()=>effectiveOptions({smartGather:true}));
 assert.throws(()=>effectiveOptions({smartGather:true,gatheringTeamName:team,confirmGatherTeam:team,defaultBattleTeam:team}));
 const s=effectiveOptions({defaultBattleTeam:'甲',bossTeamName:'乙',inventoryPreviewOnly:true,gatheringRouteExecutionEnabled:true});
 assert.equal(s.domainTeamName,'甲');assert.equal(s.bossTeamName,'乙');assert.equal(s.resinEnabled,false);assert.equal(s.gatheringRouteExecutionEnabled,false);
 const path='pathing/地方特产/璃月/清心';assert.deepEqual(exactSubscriptions([{status:'尚未订阅',paths:[path,path,'../x',path+'/..']},{status:'已订阅',paths:[path+'/旧']}]),[path]);
});
test('R3 真适配器检查中文专用队、逐槽详情、换人、复核和回滚，无头像接口时独立复扫', async()=>{
 let slot=-1,pending='',current=start.slice(),runs=0,swaps=0,active=true;
 const buttons=(...a)=>a.map((text,i)=>({text,x:100+i*70,y:200}));
 const api={uid:()=>uid,home:async()=>{slot=-1},sleep:async()=>{},key:()=>{},ocr:(x,y)=>{
  if(y===860)return slot<0?buttons('快速编队','当前队伍',active?team:'别的队伍'):[];
  if(y===840)return buttons(pending||current[slot]);
  if(y===880)return buttons(pending?'更换':'换下');
  if(y===120)return buttons('纳西妲','芭芭拉','北斗','钟离','七七');
  return [];
 },click:(x,y)=>{
  if(y===538)slot=[460,792,1130,1462].indexOf(x);
  else if(y===46)slot=-1;
  else if(y===210)pending=api.ocr(0,120)[(x-110)/70].text;
  else if(y===212){current[slot]=pending;slot=-1;pending='';swaps++}
  else throw Error('未知点击');
 }};
 const run=()=>withGatherTeam(partyAdapter(api,team),team,route('', ['nahida_collect']),()=>{assert.ok(current.includes('纳西妲'));runs++});
 await run();assert.equal(runs,1);assert.equal(swaps,2);assert.deepEqual(current,start);
 active=false;await assert.rejects(run,/已出战/);assert.equal(swaps,2);
 active=true;api.avatars=()=>['七七'];await assert.rejects(run,/出场/);assert.equal(swaps,2);
});

import {compareCatalog} from '../core/inspect-routes.js';
test('R3 快照时间、上游对应版本无精确匹配、未核实及本地路径',()=>{
 const reference={commit:'b',time:'20261224000000',paths:{清心:['pathing/地方特产/璃月/清心']}};
 const idx={commit:'a',time:'20261220000000',reference};
 assert.match(compareCatalog(idx,['清心']).note,/较旧/);
 assert.match(compareCatalog(idx,['不存在']).note,/参考快照无/);
 assert.match(compareCatalog({...idx,time:'20261226000000'},['清心']).note,/未核实/);
 assert.deepEqual(compareCatalog(reference,['清心','清心']).options,reference.paths.清心);
});
