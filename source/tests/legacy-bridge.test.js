import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { legacyCategory, legacyScan } from '../core/legacy-generated.js';
import { scanLegacyFirst, guardNativeCounts } from '../core/legacy-bridge.js';
import { applyInventoryScanResult, buildInventoryScanGroups, normalizeInventoryCountMap } from '../core/inventory.js';
import { isCancellationError } from '../core/error-classifier.js';
import { getHistoricalYields } from '../core/route-batch.js';
import { createRouteCooldownTracker } from '../core/route-cooldown.js';
const read = p => fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source=read('main.js');
const entry=source.slice(source.indexOf('async function scanInventoryItemIds('),source.lastIndexOf('\ntry {'));
const names=['稚嫩的尖齿','老练的坚齿','横行霸者的利齿'];
const ids=['112101','112102','112103'];
const materials=JSON.parse(read('data/materials.json'));
const noop=()=>{};
const quiet={info:noop,warn:noop,error:noop,debug:noop};
class Param {constructor(){this.names=[];this.ItemNames={Add:name=>this.names.push(name)};}}
function harness(scan, native, nativeInventoryOnly=false) {
  const requests=[];
  const deps={scanLegacyFirst:(...args)=>scanLegacyFirst(...args,scan), guardNativeCounts,
    applyInventoryScanResult, buildInventoryScanGroups, normalizeInventoryCountMap, isCancellationError,
    CountInventoryItemParam:Param,ItemIconRecognitionMode:{Item:'Item'},GridScreenName:{},log:quiet,
    settings:{nativeInventoryOnly},dispatcher:{RunCountInventoryItemTask:async p=>{requests.push(p.names);return native(p.names);}}};
  const run=new Function(...Object.keys(deps),entry+'\nreturn scanInventoryItemIds;')(...Object.values(deps));
  return {run,requests};
}
const canceled=Object.assign(new Error('取消'),{code:'cancelled'});
const row=(i,count)=>({name:names[i],count});
test('按分类去重，正常旧值不交给原生，自动分页失败只重试异常子集',async()=>{
  let groups;
  const h=harness(async g=>{groups=g;return [[row(0,'23'),row(1,'?'),{...row(2,0),unmatched:true}]];},
    ()=>{if(h.requests.length===1)throw Error('分页');return {[names[1]]:12,[names[2]]:-1};});
  const result=await h.run([...ids,ids[0]],{},materials,'初始');
  assert.deepEqual(groups['怪物掉落素材'],names);
  assert.deepEqual(h.requests,[names.slice(1),names.slice(1)]);
  assert.deepEqual(result.inventory,{112101:23,112102:12,112103:0});
  assert.deepEqual(result.notFoundNames,[names[2]]);
});
test('禁止把 OCR、缺模板、新材料及原生省略项当 0',async()=>{
  const catalog={...materials,101999:{name:'新版未收录'},101998:{name:'妖精绿艾',legacySupplemental:true}};
  const h=harness(async()=>[[row(0,'?'),row(1,'0'),row(2,'123456'),{name:'妖精绿艾',unmatched:true}]],
    ()=>({[names[0]]:-1,[names[1]]:-2,新版未收录:-1,妖精绿艾:0}));
  const x=await h.run([...ids,'101999','101998'],{},catalog,'初始');
  assert.deepEqual(x.inventory,{});
  assert.equal(x.issueNames.length,5);
  assert.equal(h.requests.length,1);
});
test('原生确认下降也保留此前正库存，分类异常保留已经完成的结果',async()=>{
  const h=harness(async(g,done)=>{done.push(row(0,4),row(1,'2'));throw Error('读图失败');},
    ()=>({[names[1]]:5,[names[2]]:9}));
  const x=await h.run(ids,{112102:7},materials,'批次',{preserveDecreases:true,notFoundAsUnknown:true});
  assert.deepEqual(x.inventory,{112101:4,112102:7,112103:9});
  assert.deepEqual(x.decreasedNames,[names[1]]);
  assert.deepEqual(h.requests,[names.slice(1)]);
});
test('匹配冲突、重复记录与非法文本仅复核对应目标',async()=>{
  const h=harness(async()=>[[row(0,8),row(0,8),{...row(1,2),conflict:true},row(2,'3个')]],()=>({}));
  assert.equal((await h.run(ids,{},materials,'初始')).issueNames.length,3);
  assert.deepEqual(h.requests,[names]);
});
test('原生模式跳过旧扫描，取消不再分栏或发起原生任务',async()=>{
  let called=0;
  const stop=()=>{called++;throw canceled;};
  const old=harness(stop,noop);
  await assert.rejects(old.run(ids,{},materials,'初始'),isCancellationError);
  assert.equal(old.requests.length,0);
  const native=harness(stop,stop,true);
  await assert.rejects(native.run(ids,{},materials,'初始'),isCancellationError);
  assert.equal(native.requests.length,1);
  assert.equal(called,2);
  assert.throws(()=>normalizeInventoryCountMap({get_Item:stop},[{name:'x'}]),isCancellationError);
  assert.throws(()=>createRouteCooldownTracker({ruleData:JSON.parse(read('data/route-cooldown-rules.json')),serverOffsetMs:0,exists:()=>true,read:stop}),isCancellationError);
});
test('历史学习忽略不可信批次、其他目标和漏识别库存',()=>{
  const obj={key:'monster:1',scanIds:['1']};
  const run={inventoryBefore:{1:1},inventoryAfter:{1:200},execution:{routes:[{type:'monster',status:'completed',paths:['x'],materials:[{materialId:'1',name:'材料'}]}]}};
  run.execution.inventoryBeforeIssueNames=['材料'];
  assert.deepEqual(getHistoricalYields([run],obj,{}),[]);
  run.execution.inventoryBeforeIssueNames=[];
  run.execution.routes[0].batchScans=[{trusted:false,paths:1,yieldUnits:null}];
  assert.deepEqual(getHistoricalYields([run],obj,{}),[]);
  run.execution.routes[0].batchObjectiveKey='monster:2';
  assert.deepEqual(getHistoricalYields([run],obj,{}),[]);
});

// 直接执行生成模块与 main.js。仅伪造 BGI 宿主的文件、像素、OCR、键鼠和路线接口。
function host(stock,config={}) {
  const files=new Map(), requests=[],paths=[],logs=[],reads=[];
  const stats={bags:0,frames:0,pressed:false};
  const mat=name=>({name,cols:64,rows:64,empty:()=>false,Get:()=>({Item0:20,Item1:65,Item2:98})});
  const asset=p=>{
    if(!p.startsWith('legacy/assets/')||p.includes('..')||!fs.existsSync(new URL('../'+p,import.meta.url)))throw Error('路径错误 '+p);
    reads.push(p);
    return p.split('/').pop().replace(/\.png$/,'');
  };
  function frame(){
    stats.frames++;
    let closed=false;
    return {dispose(){if(closed)throw Error('重复释放');closed=true;stats.frames--;},
      SrcMat:{...mat('frame'),cols:1920,rows:1080},DeriveCrop:frame,
      find({template}){
        const n=template.name, pos=Object.keys(stock).indexOf(n);
        const match=['Bagpack','Materials','CultivationItems','Food','XP'].includes(n)||pos>=0;
        return {x:120+Math.max(pos,0)*146,y:140,width:64,height:64,isExist:()=>match};
      },
      findMulti({x}){
        if(config.cancelOcr)throw canceled;
        const value=Object.values(stock)[Math.round((x-119)/146)];
        const a=value===null?[]:[{text:String(value)},{text:String(value)}];
        a.count=a.length;return a;
      }};
  }
  Object.assign(globalThis,{
    settings:{executionConfirmed:true,targetInputMode:'材料库存目标（跳过角色识别）',materialInventoryTargets:'纳塔龙众=0,18,2',
      monsterRouteExecutionEnabled:true,monsterTeamName:'测试',gatheringRouteExecutionEnabled:false,domainExecutionEnabled:false,
      routeBatchEnabled:true,routeCooldownEnabled:true,useServerWeekday:false,weekday:3,sendRunSummary:false,...config.settings},
    log:Object.fromEntries(Object.keys(quiet).map(k=>[k,(...a)=>logs.push(a.join(' '))])),
    getVersion:()=> '0.66.0',CountInventoryItemParam:Param,GridScreenName:{},ItemIconRecognitionMode:{Item:'Item'},
    RealtimeTimer:class {},AutoDomainParam:class {},ServerTime:{GetServerTimeZoneOffset:()=>28800000},
    OpenCvSharp:{OpenCvSharp:{Vec3b:{}}},RecognitionObject:{TemplateMatch:template=>({template}),Ocr:x=>({x})},
    captureGameRegion:frame,keyPress:key=>{assert.equal(key,'B');stats.bags++;},
    click:noop,moveMouseTo:noop,moveMouseBy:noop,leftButtonDown:()=>{stats.pressed=true;},leftButtonUp:()=>{stats.pressed=false;},
    sleep:async()=>{if(config.cancelDrag&&stats.pressed)throw canceled;},
    genshin:{returnMainUi:async()=>{},SwitchParty:async()=>true,TpToStatueOfTheSeven:async()=>{}},
    file:{ReadImageMatSync:p=>mat(asset(p)),readTextSync:p=>{
      if(p.startsWith('legacy/'))asset(p);
      if(p.startsWith('record/')){if(files.has(p))return files.get(p);throw Error('missing');}
      if(p==='data/route-overrides.json')return JSON.stringify(Object.fromEntries(ids.map(id=>[id,['敌人与魔物/纳塔龙众/a.json','敌人与魔物/纳塔龙众/b.json']])));
      return read(p);
    },IsFile:p=>files.has(p),CreateDirectory:noop,writeText:async(p,s)=>{files.set(p,s);}},
    dispatcher:{AddTrigger:noop,RunCountInventoryItemTask:async p=>{requests.push(p.names);return config.native?.(p.names)??{};}},
    pathingScript:{ReadPathSync:()=>[],IsFile:()=>true,IsFolder:()=>false,RunFileFromUser:async p=>{paths.push(p);stock[names[2]]++;return true;}},
  });
  return {files,requests,paths,logs,reads,stats};
}
test('真实旧扫描含图标、颜色、数字替换、缺图标、OCR失败与相对路径',async()=>{
  const mock=host({[names[0]]:'2O',[names[1]]:null});
  const r=await legacyScan({'怪物掉落素材':names});
  const byName=Object.fromEntries(r.flat().map(x=>[x.name,x]));
  assert.equal(byName[names[0]].count,'20');
  assert.equal(byName[names[1]].count,'?');
  assert.equal(byName[names[2]].unmatched,true);
  assert.equal(mock.stats.frames,0);
  assert.equal(mock.stats.pressed,false);
  assert.ok(mock.reads.includes('legacy/assets/养成道具.txt'));
  assert.ok(mock.reads.some(p=>p.startsWith('legacy/assets/regions/')));
  assert.equal(legacyCategory('妖精绿艾'),'一般素材');
  for(const [a,b] of [['晶蝶','晶核'],['白铁矿','白铁块'],['铁矿','铁块']])assert.equal(legacyCategory(a),legacyCategory(b));
});
test('真实旧扫描取消会释放截图和鼠标',async()=>{
  for(const opt of [{cancelOcr:true},{cancelDrag:true}]){
    const h=host({[names[0]]:11},opt);
    await assert.rejects(legacyScan({'怪物掉落素材':[names[0]]}),isCancellationError);
    assert.deepEqual(h.stats,{bags:1,frames:0,pressed:false});
  }
});
test('用户手动目标入口到实际旧扫描、三档预留、CD、提前停止及历史不重复确认',async()=>{
  const h=host(Object.fromEntries(names.map((n,i)=>[n,[6,18,1][i]])));
  await import('../main.js?manual');
  const report=JSON.parse(h.files.get('record/latest-plan.json'));
  const history=JSON.parse(h.files.get('record/history.json'))[0];
  assert.deepEqual(h.requests,[],h.logs.filter(x=>x.includes('异常')).join('\n'));
  assert.equal(h.paths.length,1,h.logs.slice(-14).join('\n'));
  assert.equal(h.stats.bags,2);
  assert.equal(h.stats.frames,0);
  assert.equal(history.inventoryBefore['112103'],1);
  assert.equal(history.inventoryAfter['112103'],2);
  assert.equal(history.execution.trackedRewards[names[2]],1);
  assert.equal(history.execution.routes[0].stoppedAtTarget,true);
  assert.equal(history.execution.routes[0].gained[names[2]],1);
  assert.equal(history.execution.routes[0].status,'completed');
  assert.equal(report.displayShortages.length,0);
  assert.ok([...h.files.keys()].some(p=>p.includes('route-cooldowns-')));
});

test('角色档案入口按名称回填真实旧扫描读数，复核列表不含成功项',async()=>{
  const cfg={selectedCharacter:'叶洛亚',targetInputMode:'读取档案并执行',autoWeaponMode:'仅培养角色',
    autoCharacterTargetLevel:'90级',autoNormalAttackTargetLevel:'不培养',autoElementalSkillTargetLevel:'不培养',
    autoElementalBurstTargetLevel:'不培养',monsterRouteExecutionEnabled:false,gatheringRouteExecutionEnabled:false,
    bossRunMode:'关闭 Boss'};
  const item='循环式军用月矩核心';
  const h=host({[item]:17},{settings:cfg,native:list=>Object.fromEntries(list.map(n=>[n,1000]))});
  globalThis.characterDevelopmentTask={GetCharacter:async()=>({CharacterName:'叶洛亚',ElementType:'Cryo',Level:80,LevelLimit:80,
    AttackLevel:1,SkillLevel:1,BurstLevel:1,AttackHasBonus:false,SkillHasBonus:false,BurstHasBonus:false})};
  await import('../main.js?role');
  const record=JSON.parse(h.files.get('record/history.json'))[0];
  assert.equal(record.inventoryBefore['113080'],17,h.logs.filter(x=>x.includes('异常')).join(' '));
  assert.equal(h.requests.length,1);
  assert.ok(!h.requests.flat().includes(item));
  assert.equal(h.stats.bags,1);
  assert.equal(h.stats.frames,0);
  assert.equal(h.paths.length,0);
  assert.equal(JSON.parse(h.files.get('record/latest-plan.json')).displayShortages.find(x=>x.materialId==='113080').shortage,3);
});
test('后续路线使末批缓存失效，最终复核低于批次库存也不回滚',async()=>{
  const stock=Object.fromEntries(names.map((n,i)=>[n,[6,18,1][i]]));
  const h=host(stock,{settings:{materialInventoryTargets:'纳塔龙众=0,18,5'},native:()=>({[names[2]]:1})});
  let runs=0;
  pathingScript.RunFileFromUser=async()=>{stock[names[2]]=++runs===1 ? 2 : 1;return true;};
  await import('../main.js?changed');
  const record=JSON.parse(h.files.get('record/history.json'))[0];
  assert.equal(runs,2);
  assert.equal(h.stats.bags,3);
  assert.deepEqual(h.requests,[[names[2]]]);
  assert.equal(record.inventoryAfter['112103'],2);
  assert.ok(record.execution.inventoryAfterIssueNames.includes(names[2]));
  assert.equal(record.execution.trackedRewards[names[2]],undefined);
});
test('原生开关在真实入口生效，未确认的旧库补充材料不盲刷',async()=>{
  const h=host({},{settings:{nativeInventoryOnly:true,materialInventoryTargets:'妖精绿艾=105'},native:()=>({妖精绿艾:-1})});
  await import('../main.js?nativeOnly');
  assert.equal(h.stats.bags,0);
  assert.deepEqual(h.requests,[['妖精绿艾']]);
  assert.equal(h.paths.length,0);
  const item=JSON.parse(h.files.get('record/latest-plan.json')).displayShortages[0];
  assert.equal(item.status,'unknown');
  assert.equal(item.owned,null);
});
test('单个分类失败时仍可按字典接口复核，值为正才覆盖旧异常',async()=>{
  const h=harness(()=>{throw Error('资源不可用');},()=>({get_Item:()=>7}));
  assert.deepEqual((await h.run(ids,{},materials,'初始')).inventory,{112101:7,112102:7,112103:7});
  assert.equal(h.requests.length,1);
});

test('单项原生格式损坏不丢弃其它有效结果或重扫整页',async()=>{
  const h=harness(noop,()=>({[names[0]]:'16',[names[1]]:'',[names[2]]:false}),true);
  const scan=await h.run(ids,{},materials,'初始');
  assert.deepEqual(scan.inventory,{112101:16});
  assert.deepEqual(scan.issueNames,names.slice(1));
  assert.equal(h.requests.length,1);
});
test('本地同步资源清单均可定位，生成模块没有跨插件访问或旧主流程',()=>{
  const code=read('core/legacy-generated.js');
  const folders=JSON.parse(code.match(/^const folders=(.*);$/m)[1]);
  const listed=Object.values(folders).flat();
  assert.ok(listed.length>=746);
  for(const p of listed){
    assert.match(p,/^legacy\/assets\/(images|regions)\//);
    assert.ok(!p.includes('..')&&fs.existsSync(new URL('../'+p,import.meta.url)));
  }
  assert.doesNotMatch(code,/writeFile|writeText|runBagFlipCalib|pathingScript|dispatcher\.|eval\(|history_record|overwrite_record|ReadPathSync/);
  assert.match(code,/materialInfo.push\(\{ name, count: null, unmatched: true \}\)/);
});
