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
      return Object.fromEntries(p.names.map(name => [name, world.stock[name] ?? 0]));
    },
    RunAutoDomainTask: async p => {
      domains.push(p);
      events.push(p.DomainName);
      if (world.error) throw world.error;
      world.resin -= world.domainSpend ?? (p.OriginalResin20UseCount * 20 + p.OriginalResin40UseCount * 40);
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
    characterDevelopmentTask: { GetCharacter: async () => {
      world.profiles++;
      return { CharacterName: '叶洛亚', ElementType: 'Cryo', Level: world.level, LevelLimit: world.level,
        AttackLevel: 1, SkillLevel: 1, BurstLevel: 1, AttackHasBonus: false, SkillHasBonus: false, BurstHasBonus: false };
    } },
    pathingScript: {
      ReadPathSync: () => [], IsFile: () => true, IsFolder: () => false,
      RunFileFromUser: async path => { events.push(path); world.stock[flower]++; return true; },
    },
    keyPress: key => { assert.equal(key, 'M'); events.push('map'); },
    sleep: async () => {}, OpenCvSharp: { OpenCvSharp: { Rect: class {} } }, RecognitionObject: { OcrThis: {} },
    captureGameRegion: () => ({
      Width: 1920, Height: 1080, Dispose() {},
      DeriveCrop: () => ({ Dispose() {}, FindMulti: () => ({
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
