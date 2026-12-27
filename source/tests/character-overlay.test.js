import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {extendGuideIdentities,applyCharacterOverlay, addCharacterOptions, selectTravelerTalents, readSupplementalProgress} from '../core/character-overlay.js';
import {readRulebook} from '../core/rulebook.js';
import {createPlan} from '../core/planner.js';
import {discoverAutoPathingRoutes} from '../core/routes.js';
import {legacyCategory} from '../core/legacy-generated.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const json=p=>JSON.parse(read(p+'.json'));
const data=json('data/character-overlay'), base=json('data/rulebook');
// Portable synthetic route directory, no player data or installed BGI is required.
const fixturePaths=[
 '地方特产/至冬/妖精绿艾/测试路线@示例/01.json',
 '地方特产/至冬/植绒草/测试路线@示例/01.json',
 '敌人与魔物/异种合成魔兽/测试路线@示例/01.json',
 '敌人与魔物/肌生晶石的妖精/测试路线@示例/01.json',
];
const directories=new Set();for(const f of fixturePaths){const p=f.split('/');for(let i=1;i<p.length;i++)directories.add(p.slice(0,i).join('/'));}
const localPathing={
 readPaths:p=>[...new Set([...directories,...fixturePaths].filter(x=>x.startsWith(p+'/')&&x.slice(p.length+1).indexOf('/')<0))],
 isFolder:p=>directories.has(p),
 isFile:p=>fixturePaths.includes(p)
};
function setup(version='0.68.0',adjust=()=>{}){
  const rulebook=readRulebook(base), materials=json('data/materials'), recipes=json('data/crafting-recipes');
  const sources=json('data/source-candidates'),bosses=json('data/bettergi-boss-catalog');
  adjust(rulebook,materials,sources);
  const issues=applyCharacterOverlay(data,rulebook,materials,sources,bosses,version);
  const inventory=Object.fromEntries(Object.keys(materials).map(id=>[id,0]));
  return {rulebook,materials,recipes,sources,bosses,issues,inventory};
}
const make=(db,name,level,talents,today=1)=>createPlan({...db,today,targets:[{kind:'character',name,level,talents}]});
const max={current:1,target:90},full={current:1,target:10};
const compare=(actual,source)=>assert.deepEqual(actual,Object.fromEntries(Object.entries(source).map(([stage,rows])=>[stage,rows.map(({id,count})=>({id,count}))])));
test('四人六段突破与每段天赋逐一对照固定提交，三种技能均可计算',()=>{
  const db=setup(), source=json('tools/verified-costs');
  assert.deepEqual(db.issues,{});
  assert.ok(data.sources.data.includes(source.sha));
  for(const c of source.result){
    const entry=db.rulebook.characters[c.name];
    assert.equal(entry.id,c.id);
    compare(entry.ascensionCosts,c.ascensionCosts);compare(entry.talentCosts,c.talentCosts);
    for(const rows of Object.values({...c.ascensionCosts,...c.talentCosts}))for(const row of rows)assert.equal(db.materials[row.id].name,row.name);
    const plan=make(db,c.name,max,{normal:full,skill:full,burst:full});
    assert.equal(plan.requirements[104319],3);
    assert.equal(plan.requirements[c.ascensionCosts.ascend6[2].id],46);
    assert.equal(plan.requirements[c.ascensionCosts.ascend6[3].id],168);
    assert.equal(plan.requirements[c.talentCosts.lvl10[3].id],18);
  }
});
test('70/70 和 70/80 差一阶，80 突破后到 90 不再重复扣除',()=>{
  const db=setup();
  for(const [level,limit,boss,special] of [[70,70,32,105],[70,80,20,60],[80,80,20,60],[80,90,0,0]]){
    const p=make(db,'安娜丝塔夏',{current:level,currentLimit:limit,target:90},{skill:{current:6,target:8}});
    assert.equal(p.requirements[113093]??0,boss);
    assert.equal(p.requirements[101273]??0,special);
    assert.equal(p.requirements[113095],2);
    assert.equal(p.requirements[104367],10);
  }
});
test('版本支持表控制新的世界首领，未知周本与仅有路径的海盘兽不发起任务',()=>{
  const db=setup();
  assert.ok(make(db,'米提亚',max,{skill:full}).todayQueue.some(x=>x.bossName==='浪涛锚定者'));
  assert.ok(make(db,'达妮卡',max,{skill:full},3).todayQueue.some(x=>x.domainName==='荒坠的圣迹'));
  for(const id of [113095,113097])assert.equal(db.materials[id].executionType,'none');
  assert.equal(setup('0.66.0').materials[113093].status,'manual');
  assert.equal(db.sources[113097].bossNames[0],'嵌合海盘兽');
  assert.equal(db.materials[113091].bossName,'嵌合翼骏狮');
});
test('上游定义优先，同名或 ID 冲突隔离，无效材料不映射到错误角色',()=>{
  const db=setup('0.68.0',(r,m,s)=>{
    r.characters['达妮卡']={id:10000147,upstream:true};
    r.characters['其他']={id:10000136};
    m[101273]={name:'不一致'};s[113097]={source:'local'};
  });
  assert.equal(db.rulebook.characters['达妮卡'].upstream,true);
  assert.equal(db.sources[113097].source,'local');
  assert.ok(!db.rulebook.characters['米提亚']&&db.issues['米提亚']);
  assert.ok(!db.rulebook.characters['安娜丝塔夏']&&db.issues['安娜丝塔夏']);
});
test('选择列表唯一、元素分组正确，补录需绑定角色且检查等级与天赋',()=>{
  const options=json('settings').find(x=>x.name==='selectedCharacter').cascadeOptions;
  const before=JSON.stringify(options);
  addCharacterOptions(options,data,base.characters);
  assert.equal(JSON.stringify(options),before);
  assert.equal(new Set(Object.values(options).flat()).size,127);
  for(const [name,entry] of Object.entries(data.characters))assert.ok(options[entry.group].includes(name));
  const req={characterName:'安娜丝塔夏',cultivationMode:'仅培养角色'};
  const character=setup().rulebook.characters['安娜丝塔夏'];
  for(const text of ['达妮卡=70/80,1,1,1','安娜丝塔夏=69/80,1,1,1','安娜丝塔夏=70/70,1,7,1'])
    assert.throws(()=>readSupplementalProgress(text,req,character));
});
test('空荧逐阶核对七元素，岩主普攻与战技分表，未读到元素不能套用默认值',()=>{
  const db=setup(), source=json('tools/verified-traveler');
  assert.ok(data.sources.data.includes(source.sha));
  for(const name of ['空','荧']){
    const c=db.rulebook.characters[name];
    compare(c.ascensionCosts,source.result.find(x=>x.name===name).costs);
    assert.throws(()=>selectTravelerTalents(data,c,'',db.materials));
    for(const [element,t] of Object.entries(data.travelerTalents)){
      selectTravelerTalents(data,c,element,db.materials);
      compare(c.talentCosts,source.result.find(x=>x.key==='talents/'+t.key).costs);
      const p=make(db,name,max,{skill:full});
      assert.equal(p.requirements[100024],168);
      if(element==='火')assert.equal(p.requirements[113063],4);
    }
    selectTravelerTalents(data,c,'Geo',db.materials);
    const p=make(db,name,max,{normal:full,skill:full});
    assert.equal(p.requirements[104301],3);assert.equal(p.requirements[104310],3);
    assert.equal(p.requirements[113005],6);assert.equal(p.requirements[113006],6);
  }
});
test('只读遍历模拟订阅子目录和旧图标，缺少析晶褶伞路线时不替换',()=>{
  const db=setup();
  const {matched,missing}=discoverAutoPathingRoutes({sourceCandidates:db.sources,pathing:localPathing,
    shortages:[101273,101274,101276,112149,112146].map(id=>({materialId:String(id),shortage:1}))});
  for(const id of [101273,101274,101276,112149,112146])assert.ok(legacyCategory(db.materials[id].name));
  for(const id of [101273,101276,112149,112146])assert.ok(matched.find(x=>x.materialId===String(id))?.paths.length);
  assert.ok(missing.some(x=>x.materialId==='101274')||matched.some(x=>x.materialId==='101274'));
  assert.ok(matched.every(x=>x.paths.every(p=>localPathing.isFile(p))));
  console.log('本机订阅',matched.map(x=>[x.name,x.paths.length]),'未匹配',missing.map(x=>x.name));
});

async function run(name,progress='',element='雷',config={}) {
  const records=new Map(),calls={profile:0,native:0};
  const noop=()=>{};
  Object.assign(globalThis,{
    settings:{executionConfirmed:true,selectedCharacter:name,targetInputMode:'读取档案并执行',autoWeaponMode:'仅培养角色',
      overlayProgress:progress,autoCharacterTargetLevel:'90级',autoNormalAttackTargetLevel:'不培养',
      autoElementalSkillTargetLevel:'8',autoElementalBurstTargetLevel:'不培养',nativeInventoryOnly:true,
      domainExecutionEnabled:false,bossRunMode:'关闭 Boss',monsterRouteExecutionEnabled:false,gatheringRouteExecutionEnabled:false,
      useServerWeekday:false,weekday:1,sendRunSummary:false,...config},
    log:{info:noop,warn:noop,error:noop,debug:noop},getVersion:()=> '0.68.0',
    ServerTime:{GetServerTimeZoneOffset:()=>28800000},GridScreenName:{},ItemIconRecognitionMode:{Item:'Item'},
    CountInventoryItemParam:class{constructor(){this.names=[];this.ItemNames={Add:n=>this.names.push(n)};}},
    file:{CreateDirectory:noop,IsFile:p=>records.has(p),readTextSync:p=>{if(records.has(p))return JSON.stringify(records.get(p));if(p.startsWith('record/'))throw Error('首次运行');return read(p);},
      writeText:async(p,t)=>{records.set(p,JSON.parse(t));}},
    characterDevelopmentTask:{GetCharacter:async n=>{calls.profile++;if(config.missing)throw Error('未找到目标角色 '+n+'。');return {CharacterName:n,ElementType:element,Level:70,LevelLimit:70,
      AttackLevel:1,SkillLevel:6,BurstLevel:1,AttackHasBonus:false,SkillHasBonus:false,BurstHasBonus:false};}},
    dispatcher:{RunCountInventoryItemTask:async param=>{calls.native++;return Object.fromEntries(param.names.map(k=>[k,k.startsWith('「')||['贤医的假面','扭曲的枯枝','赝作的树脂','龙王之冕'].includes(k)?500:0]));}},
    pathingScript:{ReadPathSync:localPathing.readPaths,IsFolder:localPathing.isFolder,IsFile:localPathing.isFile},
  });
  await import('../main.js?overlay='+encodeURIComponent(name+progress+element+JSON.stringify(config)));
  return {calls,plan:records.get('record/latest-plan.json'),profile:records.get('record/latest-profile.json'),records};
}
test('实际角色入口补录安娜丝塔夏、达妮卡，使用正式物品 ID，读取已订阅路线且不刷取',async()=>{
  const a=await run('安娜丝塔夏','安娜丝塔夏=70/70,1,6,1');
  assert.equal(a.calls.profile,0);assert.equal(a.calls.native,1);
  assert.equal(a.profile.profile.source,'手动补录当前进度');
  assert.equal(a.records.has('record/prefarm-observed.json'),false);
  assert.equal(a.plan.requirements[101273],105);
  assert.ok(a.plan.routes.matched.some(x=>x.materialId==='101273'&&x.paths.length>0));
  assert.ok(a.plan.routes.matched.some(x=>x.name==='源生嵌合体'));
  const d=await run('达妮卡','达妮卡=70/80,1,6,1');
  assert.equal(d.plan.requirements[113097],20);
  assert.ok(d.plan.routes.matched.some(x=>x.materialId==='101276'));
  assert.ok(!d.plan.todayQueue.some(x=>x.bossName==='嵌合海盘兽'));
});
test('真实入口读取模拟原生档案，旅行者缺元素、奇偶均停止，预览不读取背包',async()=>{
  for(const name of ['米提亚','瓦列里','空','荧']){
    const result=await run(name);
    assert.equal(result.calls.profile,1);assert.equal(result.calls.native,1);
    if(name==='米提亚')assert.ok(result.plan.routes.missing.some(x=>x.materialId==='101274')||result.plan.routes.matched.some(x=>x.materialId==='101274'));
    if(name==='瓦列里')assert.equal(result.plan.requirements[113091],32);
    if(name==='空'||name==='荧')assert.equal(result.plan.requirements[113017],2);
  }
  await assert.rejects(run('空','',''),/无法确认旅行者/);
  await assert.rejects(run('安娜丝塔夏','','冰',{missing:true,allowUnowned:true}),/未找到目标角色/);
  await assert.rejects(run('奇偶·女性'),/千星奇域/);
  const preview=await run('达妮卡','达妮卡=70/80,1,6,1','雷',{targetInputMode:'预览目标（不执行）'});
  assert.equal(preview.calls.native,0);assert.equal(preview.plan,undefined);
});

test('角色选择同步指南身份，已有身份不被补充数据替换',()=>{
  const catalog=json('guide-reader/data/guide-identities');
  const original=catalog.characters['空'];
  extendGuideIdentities(catalog,data);
  assert.equal(catalog.characters['空'],original);
  for(const name of ['安娜丝塔夏','达妮卡','米提亚','瓦列里'])assert.equal(catalog.characters[name].combatSkills.length,3);
  assert.equal(Object.keys(catalog.characters).length,126);
});

test('0.69.0 官方原生同时支持女皇和达妮卡；0.68 不强制升级',()=>{
  for(const version of ['0.69.0','v0.69.0','0.69.0.0']){
    const db=setup(version);
    assert.equal(db.materials[113093].executionType,'boss');
    assert.equal(db.materials[113097].executionType,'boss');
    assert.ok(db.bosses.bosses.includes('嵌合海盘兽'));
    assert.ok(make(db,'达妮卡',{current:60,currentLimit:60,target:90},{}).todayQueue.some(x=>x.bossName==='嵌合海盘兽'));
    assert.ok(make(db,'安娜丝塔夏',{current:70,currentLimit:70,target:90},{}).todayQueue.some(x=>x.bossName==='浪涛锚定者'));
  }
  assert.equal(setup('0.68.0').materials[113097].executionType,'none');
  assert.equal(setup('0.70.0').materials[113097].executionType,'none');
});