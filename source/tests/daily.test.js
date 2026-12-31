import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';
import vm from 'node:vm';

// 与原主流程回放一致，运行 manifest 指定入口及真实模块。宿主、背包、时钟和记录全部在内存中。
const root = process.env.DAILY_RUNTIME ? pathToFileURL(resolve(process.env.DAILY_RUNTIME) + sep) : new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const code = read(manifest.main);
const imports = {};
for (const m of code.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*'([^']+)';/g)) {
  const module = await import(new URL(m[2], root));
  for (const key of m[1].split(',').map(s => s.trim()).filter(Boolean)) imports[key] = module[key];
}
const entry = '(async()=>{' + code.replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g, '') + '\n})()';
const { DAILY, fallbackTask } = imports;
const { parseOriginalResin } = await import(new URL('core/daily-resin.js',root));
const schema = JSON.parse(read(manifest.settings_ui));
const fields = Object.fromEntries(schema.map(f => [f.name, f.default]));
const book = '「自由」的教导', flower = '劫波莲', boss = '循环式军用月矩核心';
const day = 86400000;
const start = Date.parse('2026-12-20T20:00:00Z'); // 周一服务器时间 04:00
const defaults = {
  nativeInventoryOnly: true, targetInputMode: '材料库存目标（跳过角色识别）',
  materialInventoryTargets: book + '=2;' + flower + '=4', domainTeamName: '秘境甲',
  bossTeamName: '首领甲', gatheringTeamName: '采集甲', gatheringRouteExecutionEnabled: true,
  resinStrategy: '浓缩→原粹→须臾→脆弱', dailyFallback: '圣遗物｜铭记之谷',
};

function fixture(version = '0.69.0') {
  const files = new Map(), logs = [], events = [], domains = [], bosses = [], ley = [];
  const world = { uid: '123456789', stock: { [book]: 1, [flower]: 1 }, resin: 60, level: 90, scans: 0, profiles: 0 };
  const get = key => JSON.parse(files.get('record/' + key + '.json'));
  const state = () => get('daily-state-' + world.uid);
  const info = (...args) => logs.push(args.join(' '));
  const file = {
    IsFile: path => files.has(path),
    readTextSync(path) {
      if (path === 'data/route-overrides.json') return JSON.stringify({101217: ['test/lotus.json']});
      if (files.has(path)) return files.get(path);
      if (path.startsWith('record/')) throw Error('无记录');
      return read(path);
    },
    writeText: async (path, value) => { files.set(path, value); },
  };
  class Domain {
    SetCombatStrategyPath(name){
      events.push('resolve:'+name);
      if(name==='不存在')throw Error('战斗策略不存在。');
      return name==='空返回'?'':'策略/'+name;
    }
    constructor() {
      this.TrainingGuideCalculateRunsEnabled = true;
      this.TrainingGuideFallbackDomainName = '无关秘境';
      this.priority = [];
      this.ResinPriorityList = { Clear: () => { this.priority = []; }, Add: s => this.priority.push(s) };
    }
  }
  class Inventory {
    constructor() { this.names = []; this.ItemNames = { Add: s => this.names.push(s) }; }
  }
  const dispatcher = {
    AddTrigger() {},
    RunCountInventoryItemTask: async p => {
      world.scans++;
      if(world.unreadable)return {};
      const result=Object.fromEntries(p.names.map(name => [name, world.stock[name] ?? 0]));
      if(world.specialMissingWhenZero&&p.names.includes('浓缩树脂')&&!world.stock['浓缩树脂'])result['浓缩树脂']=-1;
      if(world.nativeOverride){
        const {name,value}=world.nativeOverride;
        if(value===undefined)delete result[name];else result[name]=value;
      }
      return result;
    },
    RunAutoDomainTask: async p => {
      domains.push(p);
      events.push(p.DomainName);
      if (world.error) throw world.error;
      world.resin -= world.domainSpend ?? (p.OriginalResin20UseCount * 20 + p.OriginalResin40UseCount * 40);
      if(world.specialNative){for(const [name,used] of [["浓缩树脂",p.CondensedResinUseCount],["脆弱树脂",p.FragileResinUseCount]]){if(used>0){assert.ok(world.stock[name]>=used);world.stock[name]-=used}}}
      if (p.DomainName === '忘却之峡') {
        world.stock[book]++;
        return { [book]: 1 };
      }
      return { 圣遗物: 1 };
    },
    RunAutoBossTask: async p => {
      bosses.push(p);
      world.resin -= 40 * p.RunCount;
      world.stock[boss] += 3 * p.RunCount;
      return { [boss]: 3 * p.RunCount };
    },
    RunAutoLeyLineOutcropTask: async p => { ley.push(p); world.resin -= 20; },
  };
  const env = {
    ...imports, file, dispatcher, getVersion: () => version, log: { info, warn: info, error: info },
    ItemIconRecognitionMode: { Item: 'Item' }, GridScreenName: {}, CountInventoryItemParam: Inventory,
    AutoDomainParam: Domain, AutoBossParam: class {}, AutoLeyLineOutcropParam: class {}, RealtimeTimer: class {},
    ServerTime: { GetServerTimeZoneOffset: () => 8 * 3600000 },
    genshin: {
      Uid: async () => world.uid, ReturnMainUi: async () => {}, TpToStatueOfTheSeven: async () => {},
      SwitchParty: async name => { events.push(name); return true; },
    },
    characterDevelopmentTask: { GetCharacter: async name => {
      world.profiles++;
      return { ...world.weapon, CharacterName: name || '叶洛亚', ElementType: 'Cryo', Level: world.levels?.[name]?.[0]??world.level, LevelLimit: world.levels?.[name]?.[1]??world.level,
        AttackLevel: 1, SkillLevel: 1, BurstLevel: 1, AttackHasBonus: false, SkillHasBonus: false, BurstHasBonus: false };
    } },
    pathingScript: {
      ReadTextSync:()=>JSON.stringify(world.path??{}),ReadPathSync: () => [], IsFile: () => true, IsFolder: () => false,
      RunFileFromUser: async path => { events.push(path); world.stock[flower]++; return true; },
    },
    click:(x,y)=>world.partyClick(x,y),
    keyPress: key => { if(key==='l'&&world.partyOcr)return;assert.equal(key, 'M'); events.push('map'); },
    sleep: async () => {}, OpenCvSharp: { OpenCvSharp: { Rect: class {constructor(x,y){this.x=x;this.y=y}} } }, RecognitionObject: { OcrThis: {} },
    captureGameRegion: () => ({
      Width: 1920, Height: 1080, Dispose() {},
      DeriveCrop: ({x,y}) => ({ Dispose() {}, FindMulti: () => world.partyOcr?world.partyOcr(x,y):({
        Count: 1, 0: { Text: world.resin + '/200', Dispose() {} },
      }) }),
    }),
  };
  // 每次都重新创建脚本实例，组之间只共享本地文件和模拟世界状态。
  const run = (action, raw = {}) => vm.runInNewContext(entry, { ...env, Date,
    settings: { ...fields, executionConfirmed: true, dailyAction: action, ...raw } });
  const save = raw => run(DAILY.save, { ...defaults, ...raw });
  return { world, run, save, state, files, logs, events, domains, bosses, ley, get };
}

test('不选择长期计划时走原入口，预览不写长期设置，不显示重复体力提示', async () => {
  const h = fixture();
  h.world.uid = null;
  await h.run(fields.dailyAction, { targetInputMode: '预览目标（不执行）', selectedCharacter: '叶洛亚', autoWeaponMode: '仅培养角色' });
  assert.equal(h.world.profiles, 1);
  assert.equal(h.files.has('record/daily-plans.json'), false);
  assert.equal(h.logs.some(x => x.includes('重复的体力')), false);
  assert.deepEqual(h.events, []);
});

test('双入口独立启停，按账号读取，预览或未确认不能间接授权', async () => {
  const h = fixture();
  await h.run(DAILY.resin);
  assert.equal(h.files.size, 0);
  await assert.rejects(h.save({ executionConfirmed: false }), /确认/);
  await assert.rejects(h.save({ resinStrategy: '仅浓缩' }), /允许原粹/);
  await assert.rejects(h.save({ targetInputMode: '预览目标（不执行）' }), /预览/);
  await h.save();
  assert.equal(h.events.length, 0);
  assert.equal(h.logs.filter(x => x.includes('重复的体力')).length, 1);
  h.world.uid = '222222222';
  await h.run(DAILY.gather);
  assert.equal(h.world.scans, 0);
  await h.save({ routeCooldownAccount: '乙', gatheringTeamName: '采集乙' });
  await h.run(DAILY.gather);
  assert.ok(h.events.includes('采集乙'));
  assert.ok(!h.events.includes('map'));
  await h.run(DAILY.disable);
  const scans = h.world.scans;
  await h.run(DAILY.resin);
  assert.equal(h.world.scans, scans);
  h.world.uid = '123456789';
  await h.run(DAILY.gather);
  assert.ok(h.events.includes('采集甲'));
  assert.equal(h.world.stock[flower], 3);
  h.world.uid = 0;
  await assert.rejects(h.run(DAILY.resin), /UID/);
});

test('两版树脂 OCR 只接受完整唯一读数，未知不支出', async () => {
  assert.equal(parseOriginalResin(['52 ／ 200']), 52);
  for (const lines of [[], ['1/4'], ['200/200','60/200'], ['230/200'], ['10200']]) assert.equal(parseOriginalResin(lines), null);
  const h = fixture();
  h.world.resin = null;
  await h.save();
  await h.run(DAILY.resin);
  assert.equal(h.domains.length, 0);
  assert.equal(h.state().stages.resin.code, 'resin_unreadable');
});

// 仅在独立 QA 传入本地原版路径时，在无文件、无游戏接口的 VM 中验证其 identification 分支。
// 随包不带依赖源码。普通回归以原生配置组契约模拟“下一项”，不把模拟结果写回插件。
async function nextCommission(n) {
  if (!process.env.DAILY_COMMISSION_SOURCE) return { requiredSuccesses: 4 - n };
  const source = readFileSync(process.env.DAILY_COMMISSION_SOURCE, 'utf8');
  const start = source.indexOf('export async function identification(');
  const end = source.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const result = await vm.runInNewContext('(' + source.slice(start + 7, end + 2) + ')([])', {
    log: { info() {}, debug() {}, warn() {}, error() {} }, isCancellationError: () => false,
    genshin: { returnMainUi() {}, claimEncounterPointsRewards() { calls.push('points'); } },
    loadGlobalConfig: () => ({checkEncounterPoints:true}), loadSupportedCommissions: () => [],
    initCommissionReferenceData() {}, enterCommissionScreen: () => true,
    readDailyCommissionRewardCount: () => { calls.push('progress'); return n; },
    recognizeCommissions: () => { calls.push('missions'); return [{supported:true}]; },
    saveCommissionsData: tasks => tasks,
  });
  assert.deepEqual(calls, n === 4 ? ['points','progress'] : ['points','progress','missions']);
  return result;
}

test('主入口模拟七个服务器日，换日、开放日、库存变化、冷却、复跑与独立补委托', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: start - 1 });
  const h = fixture();
  await h.save();
  h.world.resin = 0;
  await h.run(DAILY.resin);
  assert.equal(h.state().date, '2026-12-20');
  assert.equal(h.state().stages.resin.code, 'no_resin');
  assert.equal((await nextCommission(1)).requiredSuccesses, 3);
  const summaries = [];
  for (let i = 0; i < 7; i++) {
    t.mock.timers.setTime(start + i * day);
    h.world.resin = [60, 40, 19, 60, 0, 20, 40][i];
    // 玩家在周二、周日自行用了书，次日不会从昨天的记录恢复旧数量。
    if (i === 1 || i === 6) h.world.stock[book] = 1;
    const count = h.domains.length;
    const previousScans = h.world.scans;
    if (i % 2 === 0) await h.run(DAILY.gather);
    await h.run(DAILY.resin);
    const progress = [2,4,3,1,4,0,4][i];
    const { requiredSuccesses } = await nextCommission(progress);
    if (i % 2) await h.run(DAILY.gather);
    assert.equal(h.state().date, '2026-12-' + (21 + i));
    assert.ok(h.state().stages.resin && h.state().stages.gather);
    assert.ok(h.world.scans > previousScans);
    const tasks = h.domains.slice(count).map(p => p.DomainName);
    summaries.push([tasks.join('+'), h.world.stock[flower], requiredSuccesses]);
    if (i === 0) {
      const paths = h.events.filter(s => s === 'test/lotus.json').length;
      await h.run(DAILY.gather);
      await h.run(DAILY.resin);
      assert.equal(h.events.filter(s => s === 'test/lotus.json').length, paths);
      assert.equal(h.domains.length, 2);
      assert.equal((await nextCommission(4)).requiredSuccesses, 0);
    }
  }
  assert.deepEqual(summaries, [
    ['忘却之峡+铭记之谷',2,2], ['铭记之谷',2,0], ['',3,1], ['忘却之峡+铭记之谷',3,3],
    ['',4,0], ['铭记之谷',4,4], ['忘却之峡+铭记之谷',4,0],
  ]);
  assert.equal(h.domains.at(-2).SundaySelectedValue, '1');
  assert.equal(h.events.filter(e => e === 'test/lotus.json').length, 3);
  assert.equal(h.logs.filter(x => x.includes('重复的体力')).length, 1);
  assert.ok(h.logs.some(x => x.includes('凯瑟琳奖励未确认')));
  assert.ok(!JSON.stringify(h.state()).includes('inventory'));
  for (const p of h.domains) {
    assert.deepEqual(p.priority, ['原粹树脂']);
    assert.ok(!p.AutoArtifactSalvage && !p.TrainingGuideCalculateRunsEnabled && !p.TrainingGuideFallbackDomainName);
    assert.equal(p.FragileResinUseCount + p.TransientResinUseCount + p.CondensedResinUseCount + p.OriginalResinUseCount, 0);
  }
});

for (const version of ['0.68.0','0.69.0']) {
  test(version + ' 角色档案重读，达标可用备用，0.68 不调新秘境', async () => {
    const h = fixture(version);
    await h.save({ targetInputMode:'读取档案并执行', autoWeaponMode:'仅培养角色', selectedCharacter:'叶洛亚',
      dailyFallback:'圣遗物｜影蚀的遗伤（0.69+）' });
    await h.run(DAILY.resin);
    await h.run(DAILY.gather);
    assert.equal(h.world.profiles, 2);
    assert.deepEqual(h.domains.map(p=>p.DomainName), version === '0.68.0' ? [] : ['影蚀的遗伤']);
    assert.equal((await nextCommission(3)).requiredSuccesses, 1);
  });

  test(version + ' 首领缺口限一次，余量实读，树脂不足 40 时保留培养优先级', async () => {
    const h = fixture(version);
    h.world.stock[boss] = 17;
    h.world.resin = 77;
    await h.save({ materialInventoryTargets:boss+'=20', bossRunMode:'连续刷取 Boss' });
    await h.run(DAILY.resin);
    assert.equal(h.bosses.length,1);
    assert.equal(h.bosses[0].RunCount,1);
    assert.equal(h.bosses[0].UseTransientResin || h.bosses[0].UseFragileResin,false);
    assert.equal(h.domains[0].OriginalResin20UseCount,1);
    assert.equal(h.world.resin,17);
    const first = h.get('latest-plan').execution.tasks[0].evidence;
    assert.deepEqual([first.originalBefore,first.originalAfter],[77,37]);
    h.world.stock[boss] = 17;
    h.world.resin = 20;
    await h.run(DAILY.resin);
    assert.equal(h.bosses.length,1);
    assert.equal(h.world.resin,0);
    assert.equal(h.domains.length,2);
  });
}

test('预分配不能充当消耗。60 预算实际只用 20，余额 40 才进入备用', async t => {
  t.mock.timers.enable({apis:['Date'],now:start});
  const h = fixture();
  h.world.domainSpend = 20;
  await h.save({ materialInventoryTargets:book+'=40' });
  await h.run(DAILY.resin);
  const plan = h.get('latest-plan');
  assert.deepEqual(plan.executionQueue.map(e => e.resinBudget.plannedResin), [60,40]);
  assert.deepEqual(plan.execution.tasks.map(t => t.evidence.originalAfter), [40,20]);
  assert.equal(plan.execution.tasks[1].evidence.dailyFallback,true);
});

test('地脉花按原生类型执行，不启动合成或补树脂，保留模式不调用', async () => {
  for (const [choice, expected] of [['经验花（允许已有浓缩）','启示之花'],['摩拉花（允许已有浓缩）','藏金之花'],['保留树脂',null]]) {
    const h = fixture();
    await h.save({ materialInventoryTargets:flower+'=1', dailyFallback:choice });
    await h.run(DAILY.resin);
    assert.equal(h.ley.length, expected ? 1 : 0);
    if (!expected) continue;
    const p = h.ley[0];
    assert.equal(p.LeyLineOutcropType,expected);
    assert.equal(p.Count,3);
    assert.ok([p.IsGoToSynthesizer,p.UseTransientResin,p.UseFragileResin,p.IsResinExhaustionMode].every(v=>v===false));
    assert.equal(h.state().stages.resin.status,'unconfirmed');
  }
});

test('失败及中断留痕，下次重扫，关闭后不再执行，未确认的领奖不伪报', async () => {
  const h = fixture();
  await h.save({ materialInventoryTargets:flower+'=1' });
  h.world.error = new Error('模拟调用失败');
  await h.run(DAILY.resin);
  assert.equal(h.state().stages.resin.status,'failed');
  h.world.error = Object.assign(new Error('操作已取消'),{code:'cancelled'});
  await assert.rejects(h.run(DAILY.resin), /操作已取消/);
  assert.equal(h.state().stages.resin.status,'interrupted');
  const state = h.state();
  state.stages.resin = { status:'running' };
  h.files.set('record/daily-state-'+h.world.uid+'.json', JSON.stringify(state));
  h.world.error = null;
  h.world.resin = 0;
  await h.run(DAILY.resin);
  assert.equal(h.state().lastIssue.code,'unfinished');
  assert.equal(h.state().stages.resin.code,'no_resin');
  assert.equal(h.domains.length,2);
  await h.run(DAILY.disable);
  await h.run(DAILY.resin);
  assert.equal(h.domains.length,2);
});

test('备用培养秘境按日历选组，周日使用选定序号', () => {
  const materials = JSON.parse(read('data/materials.json'));
  const options = { dailyFallback:'培养｜忘却之峡', dailySunday:'3' };
  const group = day => fallbackTask(options,day,materials,{},'0.69.0').sundaySelectedValue;
  assert.deepEqual([0,1,2,3,4,5,6].map(group),['3','1','2','3','1','2','3']);
});

for(const version of ['0.68.0','0.69.0'])test(version+' 联合入口 · 双组共享账号计划，达标后按余额兜底，日内不超支',async()=>{
 const h=fixture(version);
 const plan={heroes:['叶洛亚','欧洛伦'].map(name=>({name,level:90,talents:[0,0,0]})),budget:20,fallback:'圣遗物｜铭记之谷'};
 const config={targetInputMode:'读取档案并执行',planKey:'abcdefabcdef1234',planRev:'0',planJson:JSON.stringify(plan)};
 await h.save(config);await h.run(DAILY.resin);await h.run(DAILY.gather);await h.run(DAILY.resin);
 assert.equal(h.world.profiles,6);assert.equal(h.world.resin,40);
 const report=h.get('joint-progress-123456789');
 assert.deepEqual(report.rows.map(x=>x.percent),[100,100]);
 assert.equal(report.rev,1);
 await assert.rejects(h.save(config),/较新/);
 h.world.uid='223456789';await assert.rejects(h.save({...config,routeCooldownAccount:'乙'}),/绑定|账号/);
});

test('联合入口以三天赋实算周本，禁用角色不读，预留后不超支，不自动征讨',async()=>{
 const h=fixture();
 const date=imports.serverDate(Date.now(),28800000);
 const monday=new Date(date+'T00:00Z');monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
 const week=monday.toISOString().slice(0,10),available=['深入风龙废墟'];
 const heroes=[{name:'迪卢克',level:0,talents:[6,9,9]},{name:'欧洛伦',level:90,talents:[0,0,0],enabled:false}];
 const weekly={enabled:true,week,available,claimed:[],discounts:1,reserve:true,teams:{深入风龙废墟:{team:'队伍',strategy:'策略'}}};
 await h.save({targetInputMode:'读取档案并执行',planKey:'1234123412341234',planRev:'0',planJson:JSON.stringify({heroes,budget:40,weekly})});
 await h.run(DAILY.resin);const r=h.get('joint-progress-123456789');
 assert.equal(h.world.profiles,1);assert.equal(r.weekly.reserve,30);
 assert.deepEqual(r.weekly.groups[0].items,{'东风之翎':8});
 assert.equal(h.world.resin,60);assert.equal(h.bosses.length,0);
 assert.ok(h.files.has('settings/progress-1234123412341234.json'));
 await h.run(DAILY.gather);assert.ok(h.get('joint-progress-123456789').routes.items.length);
});
test('联合入口重读两个角色，突破档位和指定武器共同计算',async()=>{
 const h=fixture();h.world.level=80;
 const heroes=['迪卢克','雷泽'].map((name,i)=>({name,level:80,ascend:!!i,talents:[0,0,0],weapon:{name:'狼的末路',current:20,target:90}}));
 await h.save({targetInputMode:'读取档案并执行',planJson:JSON.stringify({heroes,budget:0})});
 await h.run(DAILY.gather);const r=h.get('joint-progress-123456789');
 assert.equal(h.world.profiles,2);assert.equal(r.rows.length,2);
 assert.ok(r.rows[0].need>0&&r.rows[1].need>0);
 const p=h.get('latest-profile');
 assert.equal(p.targets.filter(t=>t.kind==='weapon').length,1);
 assert.equal(p.targets.filter(t=>t.kind==='character').length,1);
});

test('联合入口识别失败保留未知，不把缺失库存当作可支出的零',async()=>{
 const h=fixture();h.world.unreadable=true;
 await h.save({targetInputMode:'读取档案并执行',planJson:JSON.stringify({heroes:[{name:'迪卢克',level:0,talents:[6,9,9]}],budget:100})});
 await h.run(DAILY.resin);
 const p=h.get('joint-progress-123456789');
 assert.equal(p.rows[0].percent,null);
 assert.ok(p.unknown);assert.equal(h.world.resin,60);assert.equal(h.domains.length,0);
});

test('当前武器与指定武器共享编号，最高目标生效，冲突阻止支出',async()=>{
 const h=fixture();h.world.weapon={WeaponName:'狼的末路',WeaponLevel:20,WeaponLevelLimit:20};
 const heroes=['迪卢克','雷泽'].map((name,i)=>({name,level:0,talents:[0,0,0],weapon:i?{name:'狼的末路',current:20,target:90,shared:'same'}:{name:'当前',target:60,shared:'same'}}));
 await h.save({targetInputMode:'读取档案并执行',planJson:JSON.stringify({heroes,budget:0})});
 await h.run(DAILY.gather);
 const p=h.get('latest-profile');
 assert.equal(p.targets.length,1);assert.equal(p.targets[0].level.target,90);
 h.world.weapon.WeaponLevel=19;
 await assert.rejects(h.run(DAILY.resin),/冲突/);assert.equal(h.world.resin,60);
});

const liveTime=Date.parse('2026-12-30T07:16:39Z');
const liveConfig=(strategy='',heroes=[{name:'北斗',level:0,talents:[6,6,6]}])=>({
  targetInputMode:'读取档案并执行',planKey:'abcdabcdabcd1234',planRev:'0',
  planJson:JSON.stringify({heroes,budget:60,fallback:'保留树脂'}),
  domainTeamName:'模拟队',domainCombatStrategyName:strategy,domainRunMode:'单次测试',
});
function setupLive(t,version){
  t.mock.timers.enable({apis:['Date'],now:liveTime});
  const h=fixture(version);
  h.world.resin=71;
  h.world.levels={'北斗':[50,60],'欧洛伦':[80,80]};
  return h;
}
for(const version of ['0.68.0','0.69.0']){
  test(version+' 北斗太山府 · 自动匹配允许成功，提示在切队前，单次原粹复核',async t=>{
    const h=setupLive(t,version);
    await h.save(liveConfig());await h.run(DAILY.resin);
    assert.equal(h.domains[0].DomainName,'太山府');
    assert.equal(h.domains[0].CombatStrategyPath,undefined);
    assert.ok(h.logs.some(s=>s.includes('自动匹配可能找不到脚本')));
    assert.equal(h.world.resin,51);assert.equal(h.get('joint-budget-123456789').pending,0);
  });
  test(version+' 显式策略预检先于切队，按名称解析一次后传递至原生执行器',async t=>{
    const h=setupLive(t,version);
    await h.save(liveConfig('已保存的策略'));await h.run(DAILY.resin);
    const events=h.events.filter(x=>x==='模拟队'||x.startsWith('resolve:'));
    assert.deepEqual(events,['resolve:已保存的策略','模拟队']);
    assert.equal(h.domains[0].CombatStrategyPath,'策略/已保存的策略');
    assert.equal(h.get('joint-budget-123456789').used,20);
  });
}
test('显式策略无效或解析器拒绝，在切队、挂账、传送前停止',async t=>{
  const h=setupLive(t);
  for(const [i,name] of ['../越界','不存在','空返回'].entries()){
    await h.save({...liveConfig(name),planRev:String(i)});await h.run(DAILY.resin);
    const p=h.get('latest-plan');
    assert.equal(p.execution.code,'strategy_invalid');
    assert.equal(p.execution.tasks[0].evidence.dispatched,false);
    assert.equal(p.execution.stage,'preflight');
    assert.equal(h.domains.length,0);assert.ok(!h.events.includes('模拟队'));
    assert.ok(!h.files.has('record/joint-budget-123456789.json'));
  }
});
test('挑战前未匹配战斗脚本 · 71→未知，保留20挂账，即使剩余额度足够也不重试，04:00换日归档',async t=>{
  const h=setupLive(t);
  h.world.error=Error('未匹配到任何战斗脚本');
  await h.save(liveConfig());await h.run(DAILY.resin);
  const first=h.get('joint-progress-123456789'),result=h.get('latest-plan').execution;
  assert.equal(result.code,'strategy_unmatched');assert.equal(result.status,'failed');
  assert.equal(first.code,result.code);assert.match(first.reason,/队伍与树脂/);
  const {originalBefore,originalAfter,rewardConfirmed}=result.tasks[0].evidence;
  assert.deepEqual([originalBefore,originalAfter,rewardConfirmed],[71,null,false]);
  const ledger=h.get('joint-budget-123456789');assert.deepEqual([ledger.used,ledger.pending,ledger.current],[20,20,20]);
  h.world.error=null;await h.run(DAILY.resin);
  assert.equal(h.domains.length,1);assert.equal(h.get('latest-plan').execution.code,'budget_pending');
  assert.deepEqual(h.get('joint-budget-123456789'),ledger);
  t.mock.timers.setTime(Date.parse('2026-12-30T20:00:00Z'));
  await h.save({...liveConfig(),planRev:'1',planJson:JSON.stringify({heroes:[{name:'北斗',level:0,talents:[6,6,6]}],budget:20,fallback:'圣遗物｜铭记之谷'})});
  await h.run(DAILY.resin);assert.equal(h.domains.length,2);
  assert.deepEqual(h.get('joint-budget-123456789-2026-12-30'),ledger);
  assert.equal(h.get('joint-budget-123456789').date,'2026-12-31');
});
test('余额差仅19点不武断确认，保留授权且中止备用',async t=>{
  const h=setupLive(t);h.world.domainSpend=19;
  const c=liveConfig();c.planJson=c.planJson.replace('保留树脂','圣遗物｜铭记之谷');
  await h.save(c);await h.run(DAILY.resin);
  const l=h.get('joint-budget-123456789');assert.deepEqual([l.used,l.pending,l.originalAfter],[20,20,52]);
  assert.equal(h.domains.length,1);assert.ok(h.get('latest-plan').execution.warnings.some(w=>w.code==='budget_pending'));
});
test('北斗和欧洛伦 · 利齿未确认时独立展示，保持整单阻断，显式零及重扫成功才恢复',async t=>{
  const h=setupLive(t),tooth='横行霸者的利齿';
  await h.save(liveConfig('',[{name:'北斗',level:0,talents:[6,6,6]},{name:'欧洛伦',level:80,ascend:true,talents:[0,0,0]}]));
  for(const [value,reason] of [[undefined,/字典缺项/],[-2,/数量未识别/],[-1,/未找到/],['bad',/数量无效/]]){
    h.world.nativeOverride={name:tooth,value};
    await h.run(DAILY.resin);
    const p=h.get('joint-progress-123456789'),plan=h.get('latest-plan');
    assert.equal(p.rows[0].inventoryStatus,'confirmed');assert.deepEqual(p.rows[0].unknown,[]);
    assert.equal(p.rows[1].inventoryStatus,'unknown');assert.equal(p.rows[1].percent,null);
    const found=p.inventoryChecks.find(x=>x.name===tooth);
    assert.match(found.native,reason);assert.equal(found.legacy,'原生模式');
    const item=plan.shortages.find(x=>x.materialId==='112103');
    assert.deepEqual([item.status,item.owned,item.shortage,item.required],['unknown',null,null,24]);
    assert.equal(plan.execution.code,'inventory_unconfirmed');assert.equal(h.domains.length,0);
    await h.run(DAILY.gather);assert.equal(h.get('latest-plan').execution.routes.length,0);
  }
  h.world.nativeOverride={name:tooth,value:0};
  await h.run(DAILY.resin);
  const final=h.get('joint-progress-123456789');
  assert.equal(final.unknown,false);assert.equal(final.rows[1].missing.find(x=>x.name===tooth).count,24);
  assert.equal(h.domains.length,1);
});

test('R2 原生右键表单仅使用已验证控件，沿用同一组字段',()=>{
 assert.equal(manifest.settings_ui,'settings.json');assert.equal(manifest.settings_html,'settings/index.html');
 assert.equal(schema[4].name,'planJson');assert.ok(schema[0].label.includes('R4'));
 assert.ok(schema.every(x=>['separator','input-text','checkbox','select','multi-checkbox','cascade-select'].includes(x.type)));
 assert.equal(fields.executionConfirmed,false);assert.equal(fields.dailyAction,DAILY.off);
 assert.deepEqual(schema.slice(6,8).map(x=>x.name),['domainTeamName','domainCombatStrategyName']);
});
for(const version of ['0.68.0','0.69.0'])test(version+' 原生简写读同组草稿，默认零预算，长期仅保存入库为规范联合 JSON，重开后共用',async t=>{
 const h=setupLive(t,version);
 const group={name:'模拟主入口',projects:[{type:'Javascript',folderName:'RockyCultivationV1Validation',
   jsScriptSettingsObject:{...fields,executionConfirmed:true,planJson:'北斗 80+ 6/9/9；欧洛伦 90',domainTeamName:'模拟队',domainCombatStrategyName:'模拟策略',preserved:'keep',nativeInventoryOnly:true}}]};
 const raw=JSON.parse(JSON.stringify(group)).projects[0].jsScriptSettingsObject;
 await h.run(DAILY.off,raw);
 assert.equal(h.world.profiles,2);assert.equal(h.domains.length,0);assert.equal(h.world.resin,71);
 const progress=h.get('joint-progress-123456789');
 assert.equal(progress.budget,0);assert.deepEqual(progress.rows.map(x=>x.name),['北斗','欧洛伦']);
 await h.run(DAILY.save,{...raw,dailyAction:DAILY.save});
 const c=h.get('daily-plans').profiles['123456789'].config;
 assert.equal(c.domainCombatStrategyName,'模拟策略');
 const plan=JSON.parse(c.planJson);assert.equal(plan.budget,0);
 assert.deepEqual(plan.heroes[0],{name:'北斗',level:80,talents:[6,9,9],ascend:true});
 assert.deepEqual(plan.heroes[1].talents,[0,0,0]);assert.equal(plan.weekly,undefined);
 await h.run(DAILY.resin);await h.run(DAILY.gather);
 assert.equal(h.world.resin,71);assert.equal(h.world.profiles,6);
 assert.equal(raw.preserved,'keep');assert.equal(raw.planJson,'北斗 80+ 6/9/9；欧洛伦 90');
});
test('R2 无效简写不授权、不回落单角色、不写入长期设置',async()=>{
 const h=fixture();
 for(const planJson of ['北斗 80+ 8/11/9','北斗 90；北斗 60','不存在 80','北斗 90；原粹9007199254740992','北斗 90；原粹20；原粹40','北斗 90+','北斗 90；；欧洛伦 90','北斗 90；未知命令']){
  await assert.rejects(h.run(DAILY.off,{planJson}));
  await assert.rejects(h.run(DAILY.save,{planJson}));
 }
 await assert.rejects(h.run(DAILY.off,{planJson:'北斗 90',targetInputMode:'材料库存目标（跳过角色识别）'}),/清空联合/);
 assert.equal(h.world.profiles,0);assert.equal(h.world.scans,0);assert.equal(h.domains.length,0);
 assert.equal(h.files.has('record/daily-plans.json'),false);
});
test('R2 显式预算和天赋简写按既有策略传入原生任务，未勾授权不启动',async t=>{
 const h=setupLive(t);
 const raw={...liveConfig('已保存的策略'),planJson:'北斗 0 6/6/6; 原粹20',nativeInventoryOnly:true};
 await assert.rejects(h.run(DAILY.off,{...raw,executionConfirmed:false}),/确认/);
 assert.equal(h.world.profiles,0);
 await h.run(DAILY.off,raw);
 assert.equal(h.domains[0].CombatStrategyPath,'策略/已保存的策略');assert.equal(h.world.resin,51);
});

for(const version of ['0.68.0','0.69.0']){
 test(version+' R3 联合主入口仅生成计划、关闭树脂与关闭培养秘境不触发原粹执行',async t=>{
  const h=setupLive(t,version);
  for(const opt of [{inventoryPreviewOnly:true},{resinEnabled:false},{trainingDomains:false}])
   await h.run(DAILY.off,{...liveConfig(),planJson:'北斗 0 6/6/6；原粹20',nativeInventoryOnly:true,dailyFallback:'保留树脂',...opt});
  assert.equal(h.domains.length,0);assert.equal(h.world.resin,71);assert.ok(h.world.scans>0);
 });
 test(version+' R3 专用队未确认拒绝主组与每日保存',async()=>{
  const h=fixture(version);
  for(const action of [DAILY.off,DAILY.save])await assert.rejects(h.run(action,{selectedCharacter:'北斗',smartGather:true,gatheringTeamName:'专用',confirmGatherTeam:'不匹配'}),/专用采集队/);
  assert.equal(h.world.profiles,0);assert.equal(h.events.length,0);
 });
}

for(const version of ['0.68.0','0.69.0']){
 test(version+' R3 专用队原生入口正确四人放行、重跑冷却，错误身份及硬条件未满足零路线',async()=>{
  const cfg={smartGather:true,confirmGatherTeam:'采集甲',planKey:'1234567890abcdef',planRev:'0'};
  for(const failure of ['','错队','缺人','未知库存','目标已达']){
   const h=fixture(version);
   const names=['纳西妲','钟离','北斗','七七'];let slot=-1;
   h.world.path={info:{description:failure==='缺人'?'必须带钟离和安柏':'必须带钟离和北斗'},positions:[{action:'pick_around'}]};
   if(failure==='未知库存')h.world.unreadable=true;
   if(failure==='目标已达')h.world.stock[flower]=4;
   h.world.partyClick=(x,y)=>{slot=y===538?[460,792,1130,1462].indexOf(x):-1};
   h.world.partyOcr=(x,y)=>{
    const texts=y===860&&slot<0?['快速编队','当前队伍',failure==='错队'?'其他队':'采集甲']:y===880?['换下']:y===840?[names[slot]]:[];
    return Object.assign(texts.map((Text,i)=>({Text,X:4+i*120,Y:15})),{Count:texts.length})
   };
   await h.save(cfg);
   await h.run(DAILY.gather);
   const paths=()=>h.events.filter(e=>e==='test/lotus.json').length;
   assert.equal(paths(),failure?0:1,failure+JSON.stringify(h.logs.slice(-9)));
   if(!failure){
    await h.run(DAILY.gather);assert.equal(paths(),1);assert.equal(h.world.stock[flower],2);
    assert.ok(h.files.has('settings/routes-'+cfg.planKey+'.json'));
   }
   assert.equal(h.world.resin,60);
  }
 });
}

for(const version of ['0.68.0','0.69.0']){
 test(version+' R4 真实套装入口合并、当前队伍、共享预算、日内复跑',async()=>{
  const h=fixture(version);
  const cfg={ganlinV4:true,ganlinCurrent:true,ganlinBudget:'40',ganlinSets:JSON.stringify(['被怜爱的少女','翠绿之影','冰风迷途的勇士']),runPurpose:'仅刷角色圣遗物'};
  await h.run(DAILY.off,cfg);
  assert.deepEqual(h.domains.map(d=>d.DomainName),['铭记之谷','芬德尼尔之顶'],JSON.stringify(h.logs.slice(-4)));
  assert.equal(h.world.resin,20);assert.equal(h.world.profiles,0);assert.equal(h.world.scans,0);
  assert.equal(h.get('joint-budget-'+h.world.uid).used,40);
  await h.run(DAILY.off,cfg);assert.equal(h.domains.length,2);
  await h.run(DAILY.off,{...defaults,ganlinV4:true,ganlinCurrent:true,ganlinBudget:'40',gatheringRouteExecutionEnabled:false,dailyFallback:'保留树脂'});
  assert.equal(h.domains.length,2);
 });
 test(version+' R4 挂账、未知账号及预览均不调用秘境',async()=>{
  const h=fixture(version);
  const cfg={ganlinV4:true,ganlinCurrent:true,ganlinBudget:'60',ganlinSets:JSON.stringify(['被怜爱的少女']),runPurpose:'仅刷角色圣遗物'};
  await h.run(DAILY.off,{...cfg,inventoryPreviewOnly:true});
  h.world.uid=null;await assert.rejects(h.run(DAILY.off,cfg));assert.equal(h.domains.length,0);
  h.world.uid='123456789';h.world.domainSpend=0;await h.run(DAILY.off,cfg);await h.run(DAILY.off,cfg);
  assert.ok(h.get('joint-budget-'+h.world.uid).pending>0);assert.equal(h.domains.length,1);
 });
}

test('R4.3 实际入口零原粹预算，独立浓缩选项仍运行且不会重复扣原粹',async()=>{
 const h=fixture('0.69.0');h.world.resin=0;h.world.stock['浓缩树脂']=1;h.world.specialNative=true;
 const cfg={ganlinV4:true,ganlinCurrent:true,ganlinBudget:'0',ganlinCondensed:true,ganlinFragile:false,ganlinDrafts:'{"resinModel":"separate-v1"}',ganlinSets:JSON.stringify(['被怜爱的少女']),runPurpose:'仅刷角色圣遗物'};
 await h.run(DAILY.off,cfg);assert.equal(h.domains.length,1,JSON.stringify(h.logs.slice(-5)));assert.equal(h.world.stock['浓缩树脂'],0);
 const ledger=h.get('joint-budget-'+h.world.uid);assert.equal(ledger.budgetMode,'separate-v1');assert.equal(ledger.used,0);assert.equal(ledger.condensedUsed,1);assert.equal(ledger.pending,0);
 await h.run(DAILY.off,cfg);assert.equal(h.domains.length,1);
});

test('R4.3.1 实测日志回放：最后一枚浓缩领奖，原粹35→36，背包未找到，独立结算不挂账',async()=>{
 const h=fixture('0.69.0');h.world.resin=35;h.world.stock['浓缩树脂']=1;h.world.specialNative=true;h.world.specialMissingWhenZero=true;h.world.domainSpend=-1;
 const cfg={ganlinV4:true,ganlinCurrent:true,ganlinBudget:'0',ganlinCondensed:true,ganlinFragile:false,ganlinDrafts:'{"resinModel":"separate-v1"}',ganlinSets:JSON.stringify(['肇史之遗']),runPurpose:'仅刷角色圣遗物'};
 await h.run(DAILY.off,cfg);assert.equal(h.domains.length,1,JSON.stringify(h.logs.slice(-5)));assert.equal(h.world.stock['浓缩树脂'],0);assert.equal(h.world.resin,36);
 const ledger=h.get('joint-budget-'+h.world.uid);assert.equal(ledger.used,0);assert.equal(ledger.condensedUsed,1);assert.equal(ledger.condensedAfter,null);assert.equal(ledger.pending,0);assert.equal(ledger.settlement,'sole_condensed_verified_native_reward_stock_unknown');
 await h.run(DAILY.off,cfg);assert.equal(h.domains.length,1);
});
