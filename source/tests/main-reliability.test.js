import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const mainSource = readFileSync(new URL('main.js', root), 'utf8');
const imports = {};
for (const match of mainSource.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*'([^']+)';/g)) {
  const module = await import(new URL(match[2], root));
  for (const name of match[1].split(',').map((name) => name.trim()).filter(Boolean)) imports[name] = module[name];
}
const script = mainSource.replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g, '');
const sourceData = (name) => readFileSync(new URL(name, root), 'utf8');

/** 主流程与模块使用真实代码，仅游戏接口、通知和写文件使用内存模拟。 */
async function runMock({ character = '沃雅妮莎', version = '0.66.0', error = null, cleanupFails = false,
  beforeMissing = false, endBossCount = 12, endPlantCount = 7,
  weapon = null, settingsOverride = {}, missingWeaponStage = false,
  sampleReport = null, sampleError = null, domainRewards = {}, domainError = null,
  profileLevel = 60, profileError = null, initialInventory = {}, finalInventory = null, hostOverrides = {} } = {}) {
  const files = new Map();
  const notices = [];
  const logs = [];
  const calls = { inventory: 0, profile: 0, sample: 0, boss: [], bossParams: [], domain: [], domainParams: [], routes: [], statue: 0 };
  const plantId = character === '薇斯纳' ? '101277' : '101275';
  const bossId = character === '薇斯纳' ? '113092' : character === '叶洛亚' ? '113080' : '113090';
  const materials = JSON.parse(sourceData('data/materials.json'));
  const plantName = materials[plantId].name;
  const bossName = materials[bossId].name;
  class CountParam {
    constructor() { this.names = []; this.ItemNames = { Add: (value) => this.names.push(value) }; }
  }
  class DomainParam {
    constructor() { this.ResinPriorityList = { Clear() {}, Add() {} }; }
    SetCombatStrategyPath(name) { return `策略/${name}`; }
  }
  const sandbox = {
    ...imports,
    ...(sampleReport || sampleError ? { readTrainingGuideArtifactSample: async name => {
      calls.sample++;
      assert.equal(name, character);
      if (sampleError) throw sampleError;
      return sampleReport;
    } } : {}),
    settings: { executionConfirmed: true, selectedCharacter: character, targetInputMode: '读取档案并执行',
      autoWeaponMode: '仅培养角色', autoCharacterTargetLevel: '90级', autoNormalAttackTargetLevel: '不培养',
      autoElementalSkillTargetLevel: character === '薇斯纳' ? '6' : '不培养', autoElementalBurstTargetLevel: '不培养',
      bossExecutionEnabled: true, bossTeamName: 'Boss队', domainTeamName: '秘境队',
      gatheringRouteExecutionEnabled: true, monsterRouteExecutionEnabled: false, gatheringTeamName: '采集队',
      sendRunSummary: true, useServerWeekday: false, weekday: 3, ...settingsOverride },
    getVersion: () => version, log: { info: message => logs.push(message), warn: message => logs.push(message),
      error: message => logs.push(message) }, sleep: async () => {},
    ServerTime: { GetServerTimeZoneOffset: () => 8 * 3600000 },
    ItemIconRecognitionMode: { Item: 'Item' },
    GridScreenName: { CharacterDevelopmentItems: 'CharacterDevelopmentItems', Materials: 'Materials' },
    CountInventoryItemParam: CountParam, AutoDomainParam: DomainParam, AutoBossParam: class {}, RealtimeTimer: class {},
    characterDevelopmentTask: { GetCharacter: async () => { calls.profile++; if (profileError) throw profileError;
      return ({ CharacterName: character, ElementType: 'Cryo',
    Level: profileLevel, LevelLimit: profileLevel, AttackLevel: 1, SkillLevel: 1, BurstLevel: 1,
      AttackHasBonus: false, SkillHasBonus: false, BurstHasBonus: false,
      ...(weapon ? { WeaponName: weapon, WeaponLevel: 60, WeaponLevelLimit: 60 } : {}) }); } },
    file: {
      CreateDirectory() {},
      IsFile: (name) => files.has(name),
      readTextSync(name) {
        if (files.has(name)) return files.get(name);
        if (name === 'data/route-overrides.json') return JSON.stringify({ [plantId]: ['test/plant.json'] });
        if (name === 'data/rulebook.json' && missingWeaponStage) {
          const rules = JSON.parse(sourceData(name));
          const reference = rules.weapons['银釭'].ascensionCosts;
          rules.costTemplates.push({ ...rules.costTemplates[reference.template] });
          reference.template = rules.costTemplates.length - 1;
          delete rules.costTemplates[reference.template].ascend5;
          return JSON.stringify(rules);
        }
        return sourceData(name);
      },
      writeText: async (name, text) => { files.set(name, text); },
    },
    notification: { Send: async (message) => { notices.push(message); } },
    genshin: { SwitchParty: async () => true, TpToStatueOfTheSeven: async () => {
      calls.statue++;
      if (cleanupFails && calls.statue > 1) throw new Error('神像退场失败');
    } },
    pathingScript: { ReadPathSync: () => [], IsFolder: () => false, IsFile: () => true,
      RunFileFromUser: async (path) => { calls.routes.push(path); } },
    dispatcher: {
      AddTrigger() {},
      RunCountInventoryItemTask: async (param) => {
        assert.equal(param.IconRecognitionMode, 'Item');
        calls.inventory++;
        return Object.fromEntries(param.names.map((name) => [name,
          calls.inventory === 1 ? (beforeMissing && name === plantName ? -1 : initialInventory[name] ?? 0)
            : finalInventory?.[name] ?? (name === plantName ? endPlantCount : name === bossName ? endBossCount : 0)]));
      },
      RunAutoBossTask: async (param) => {
        calls.boss.push(param.BossName);
        calls.bossParams.push(param);
        assert.equal(param.RewardRecognitionEnabled, true);
        if (error) throw error;
        return {};
      },
      RunAutoDomainTask: async (param) => {
        calls.domain.push(param.DomainName); calls.domainParams.push(param);
        if (domainError) throw domainError;
        return domainRewards;
      },
    },
  };
  Object.assign(sandbox, hostOverrides);
  let thrown = null;
  try { await vm.runInNewContext(`(async () => {${script}\n})()`, sandbox); }
  catch (error) { thrown = error; }
  const plan = files.has('record/latest-plan.json') ? JSON.parse(files.get('record/latest-plan.json')) : null;
  return { plan, calls, notices, thrown, bossName, plantName, files, logs };
}

test('主流程回放10-16：叶洛亚核心已有17缺3，原生Boss参数只允许领奖一次', async () => {
  const result = await runMock({ character: '叶洛亚', profileLevel: 80, endBossCount: 20,
    initialInventory: { 循环式军用月矩核心: 17 }, settingsOverride: { gatheringRouteExecutionEnabled: false } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.bossParams.length, 1);
  assert.equal(result.calls.bossParams[0].SpecifyRunCount, true);
  assert.equal(result.calls.bossParams[0].RunCount, 1);
  assert.equal(result.plan.executionQueue[0].maxClaims, 1);
  assert.equal(result.calls.inventory, 2);
  assert.equal(result.plan.execution.trackedRewards.循环式军用月矩核心, 3);
});

test('主流程回放10-15：焦点失败邮件提示回到游戏，不误附OCR建议或继续刷取', async () => {
  const result = await runMock({ profileError: new Error('当前获取焦点的窗口不是原神') });
  assert.ok(result.thrown);
  assert.equal(result.calls.inventory + result.calls.boss.length + result.calls.domain.length + result.calls.routes.length, 0);
  assert.equal(result.notices.length, 1);
  assert.match(result.notices[0], /解锁电脑.*原神切到前台/);
  assert.doesNotMatch(result.notices[0], /OCR V6/);
});

test('主流程：领奖超时但神像退场成功，继续采集并保存失败与12个花枝', async () => {
  const result = await runMock({ error: new Error('超时未找到征讨之花领奖界面') });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.inventory, 2);
  assert.deepEqual(result.calls.routes, ['test/plant.json'], JSON.stringify(result.plan.routes));
  assert.equal(result.plan.execution.tasks[0].status, 'failed');
  assert.equal(result.plan.execution.tasks[0].evidence.cleanup.status, 'succeeded');
  assert.equal(result.plan.execution.trackedRewards[result.bossName], 12);
  assert.equal(result.plan.execution.trackedRewards[result.plantName], 7);
  assert.ok(result.notices.length > 0);
  assert.ok(result.notices.every((notice) => notice.length <= 500 && !/已开始|计划已就绪/.test(notice)));
});

test('主流程：退场失败或未知异常不继续路线，也不打开结束背包', async () => {
  for (const config of [{ cleanupFails: true, error: new Error('超时未找到征讨之花领奖界面') },
    { error: new Error('未知接口异常') }]) {
    const result = await runMock(config);
    assert.equal(result.thrown, null);
    assert.equal(result.calls.inventory, 1);
    assert.equal(result.calls.routes.length, 0);
    assert.equal(result.plan.execution.tasks[0].status, 'failed');
    assert.equal(result.plan.execution.inventoryChecked, false);
  }
});

test('主流程：0.66.0 已知不支持的游雪 Boss 不调用，普通培养仍刷秘境和路线', async () => {
  const result = await runMock({ character: '薇斯纳' });
  assert.equal(result.thrown, null);
  assert.deepEqual(result.calls.boss, []);
  assert.ok(result.calls.domain.length > 0);
  assert.equal(result.calls.routes.length, 1);
  assert.ok(result.plan.manualItems.some((item) => item.materialId === '113092'));
});

test('主流程：升级后重新判断支持，原生拒绝可替补秘境且不退场', async () => {
  const result = await runMock({ character: '薇斯纳', version: '0.66.1', error: new Error('暂不支持首领：游雪的护刃') });
  assert.equal(result.thrown, null);
  assert.deepEqual(result.calls.boss, ['游雪的护刃']);
  assert.equal(result.calls.domain.length, 1);
  assert.equal(result.calls.statue, 1);
  assert.equal(result.plan.execution.tasks[0].code, 'native_unsupported');
  assert.equal(result.plan.execution.tasks[0].status, 'skipped');
});

test('主流程：开始漏识别不把结束已有的特产库存算成采集收益', async () => {
  const result = await runMock({ beforeMissing: true, endPlantCount: 122 });
  assert.equal(result.thrown, null);
  assert.equal(result.plan.execution.trackedRewards[result.plantName], undefined);
  assert.equal(result.plan.execution.routes[0].code, 'quantity_unknown');
});

test('主流程：用户取消不退场、不继续路线或结束背包', async () => {
  const result = await runMock({ error: new Error('The operation was canceled.') });
  assert.equal(result.calls.statue, 1);
  assert.equal(result.calls.inventory, 1);
  assert.equal(result.calls.routes.length, 0);
  assert.equal(result.plan.execution.tasks[0].code, 'cancelled');
});

test('主流程：银剑识别与90级目标冲突，武器失败不阻断角色及结束邮件', async () => {
  const result = await runMock({ weapon: '银剑', settingsOverride: {
    autoWeaponMode: '培养角色和当前佩戴武器', autoWeaponTargetLevel: '90级',
  } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.inventory, 2);
  assert.equal(result.calls.boss.length, 1);
  assert.ok(result.plan.targetOutcomes.some((item) => item.kind === 'weapon' && item.status === 'failed'));
  assert.match(result.notices.join(''), /银剑/);
  assert.match(result.notices.join(''), /最高70级/);
});

test('主流程：全部目标无效时不读背包、不刷取，失败邮件保留武器名称', async () => {
  const result = await runMock({ settingsOverride: {
    autoWeaponMode: '仅培养指定武器', selectedWeapon: '银剑', weaponLevelRange: '60>90',
  } });
  assert.ok(result.thrown);
  assert.equal(result.calls.inventory, 0);
  assert.equal(result.calls.boss.length + result.calls.domain.length + result.calls.routes.length, 0);
  assert.match(result.notices.join(''), /银剑/);
  assert.match(result.notices.join(''), /运行失败/);
});

test('主流程：四星武器成本缺失只跳过武器，不保留部分需求或影响有效角色', async () => {
  const result = await runMock({ weapon: '银釭', missingWeaponStage: true, settingsOverride: {
    autoWeaponMode: '培养角色和当前佩戴武器', autoWeaponTargetLevel: '90级',
  } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.inventory, 2);
  assert.equal(result.calls.boss.length, 1);
  assert.ok(result.plan.targetOutcomes.some((item) => item.name === '银釭' && item.component === 'calculation' && item.status === 'failed'));
  assert.ok(!result.plan.targetOutcomes.some((item) => item.name === '银釭' && item.status === 'pending'));
  assert.match(result.notices.join(''), /ascend5/);
});

test('主流程：开始特产未知、结束215不冒充增长，邮件按实际缺口告知已足够', async () => {
  const result = await runMock({ beforeMissing: true, endPlantCount: 215 });
  assert.equal(result.thrown, null);
  assert.match(result.notices.join(''), new RegExp(`${result.plantName}：已足够；开始识别失败，本次增长未知`));
  assert.equal(result.plan.execution.trackedRewards[result.plantName], undefined);
  assert.deepEqual(result.plan.execution.inventoryBeforeIssueNames, [result.plantName]);
  assert.deepEqual(result.plan.execution.inventoryAfterIssueNames, []);
});

test('发布入口拒绝旧诊断用途，零游戏调用且不发送开始通知', async () => {
  const result = await runMock({ settingsOverride: { runPurpose: '圣遗物推荐采样（只读）' } });
  assert.match(result.thrown?.message, /未知的运行用途/);
  assert.equal(result.calls.profile + result.calls.inventory + result.calls.sample + result.calls.boss.length + result.calls.domain.length, 0);
  assert.equal(result.notices.length, 0);
});

test('发布入口缺少背包接口时在读取角色和写记录前停止', async () => {
  for (const hostOverrides of [{ CountInventoryItemParam: undefined }, { ItemIconRecognitionMode: undefined }]) {
    const result = await runMock({ hostOverrides });
    assert.match(result.thrown?.message, /缺少必需接口/);
    assert.equal(result.calls.profile + result.calls.inventory + result.calls.sample + result.calls.boss.length + result.calls.domain.length, 0);
    assert.equal(result.files.size, 0);
    assert.equal(result.notices.length, 1);
  }
});

const artifactFixture = () => JSON.parse(sourceData('tests/fixtures/artifact-guide-voyanisa.json'));
const roleArtifactSettings = { runPurpose: '仅刷角色圣遗物', artifactTeamName: '圣遗物队',
  roleArtifactSource: '提升指南第一项推荐', roleArtifactRunMode: '单次（20原粹）' };

const pointBudgetSettings = {
  resinRuleMode: '按顺序刷多类', resinTaskPriority1: '世界 Boss｜最多 80 点',
  resinTaskPriority2: '限时培养秘境｜最多 100 点', resinTaskPriority3: '普通培养秘境｜最多 100 点',
  resinTaskPriority4: '圣遗物填充｜最多 100 点',
};

test('点数预算完整入口：圣遗物100点预分配一浓缩和一次40原粹，保存预算而非实耗', async () => {
  const result = await runMock({ domainRewards: { 守望者之盔: 1 }, settingsOverride: {
    ...roleArtifactSettings, ...pointBudgetSettings, roleArtifactRunMode: '按树脂规则',
    roleArtifactSource: '手动指定套装', roleArtifactSet: '千岩牢固',
  } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.domainParams.length, 1);
  assert.equal(result.calls.profile + result.calls.inventory + result.calls.sample + result.calls.boss.length, 0);
  const param = result.calls.domainParams[0];
  assert.equal(param.CondensedResinUseCount, 1);
  assert.equal(param.OriginalResin40UseCount, 1);
  assert.equal(param.OriginalResin20UseCount + param.OriginalResinUseCount
    + param.TransientResinUseCount + param.FragileResinUseCount, 0);
  const record = JSON.parse(result.files.get('record/latest-artifact-run.json'));
  assert.equal(record.maxResin, 100);
  assert.equal(record.resinBudget.plannedResin, 100);
  assert.equal(record.execution.tasks[0].evidence.maxResin, 100);
  assert.equal(record.usedResin, undefined);
  assert.equal(result.notices.length, 1);
});

test('点数预算完整入口：正常培养秘境沿用100点，仍只读前后两次背包', async () => {
  const result = await runMock({ character: '薇斯纳', domainRewards: { '「荣光」的教导': 2 },
    settingsOverride: { ...pointBudgetSettings, weekday: 3, bossExecutionEnabled: false,
      gatheringRouteExecutionEnabled: false } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.domainParams.length, 1);
  assert.equal(result.calls.inventory, 2);
  const param = result.calls.domainParams[0];
  assert.equal(param.CondensedResinUseCount, 1);
  assert.equal(param.OriginalResin40UseCount, 1);
  assert.equal(param.OriginalResinUseCount + param.OriginalResin20UseCount, 0);
  const entry = result.plan.executionQueue.find(item => item.executionType === 'domain');
  assert.equal(entry.maxResin, 100);
  assert.equal(entry.resinBudget.plannedResin, 100);
  const history = JSON.parse(result.files.get('record/history.json'));
  assert.equal(history.at(-1).execution.tasks[0].evidence.resinBudget.plannedResin, 100);
});

test('非法点数在正常培养读取档案前拒绝，不会当成无限预算', async () => {
  const result = await runMock({ settingsOverride: { ...pointBudgetSettings, resinTaskPriority1: '世界 Boss｜最多 20 点' } });
  assert.match(result.thrown?.message, /40点整数倍/);
  assert.equal(result.calls.profile + result.calls.inventory + result.calls.sample
    + result.calls.boss.length + result.calls.domain.length + result.calls.routes.length, 0);
});

test('仅允许浓缩而预算20点时，不读取指南或执行战斗，不擅自使用原粹', async () => {
  const result = await runMock({ sampleReport: artifactFixture(), settingsOverride: {
    ...roleArtifactSettings, ...pointBudgetSettings, roleArtifactRunMode: '按树脂规则',
    resinTaskPriority4: '圣遗物填充｜最多 20 点', resinStrategy: '仅浓缩',
  } });
  assert.match(result.thrown?.message, /增加上限或允许使用原粹/);
  assert.equal(result.calls.profile + result.calls.inventory + result.calls.sample
    + result.calls.boss.length + result.calls.domain.length, 0);
});

test('点数任务奖励为空时保留未确认结果，不自动补预算或再次调用秘境', async () => {
  const result = await runMock({ settingsOverride: {
    ...roleArtifactSettings, ...pointBudgetSettings, roleArtifactRunMode: '按树脂规则',
    roleArtifactSource: '手动指定套装', roleArtifactSet: '千岩牢固',
  } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.domain.length, 1);
  const record = JSON.parse(result.files.get('record/latest-artifact-run.json'));
  assert.equal(record.execution.status, 'unconfirmed');
  assert.equal(record.execution.tasks[0].evidence.resinBudget.plannedResin, 100);
  assert.equal(record.execution.tasks[0].evidence.usedResin, undefined);
  assert.match(result.notices.join(''), /领奖未确认/);
});

for (const routeTiming of ['树脂任务前', '树脂任务后']) {
  test(`${routeTiming}漏填采集队伍，不阻断Boss和结束背包复核，仍报告路线失败`, async () => {
    const result = await runMock({ endBossCount: 6, settingsOverride: {
      ...pointBudgetSettings, routeTiming, gatheringTeamName: '',
    } });
    assert.equal(result.thrown, null);
    assert.equal(result.calls.boss.length, 1);
    assert.equal(result.calls.routes.length, 0);
    assert.equal(result.calls.inventory, 2);
    assert.equal(result.plan.execution.routes[0].stage, 'preflight');
    assert.equal(result.plan.execution.routes[0].code, 'config_invalid');
    assert.equal(result.plan.execution.routes[0].status, 'failed');
    assert.equal(result.plan.execution.inventoryChecked, true);
    assert.equal(result.plan.execution.trackedRewards[result.bossName], 6);
    assert.match(result.notices.join(''), /未配置采集队伍/);
    assert.doesNotMatch(result.notices.join(''), /前序任务未安全恢复/);
  });

  test(`${routeTiming}发生未知路线执行异常仍停止，不把真实风险当作配置警告`, async () => {
    const result = await runMock({ settingsOverride: { ...pointBudgetSettings, routeTiming }, hostOverrides: {
      pathingScript: { ReadPathSync: () => [], IsFolder: () => false, IsFile: () => true,
        RunFileFromUser: async () => { throw new Error('未知路线执行异常'); } },
    } });
    assert.equal(result.thrown, null);
    assert.equal(result.calls.inventory, 1);
    assert.equal(result.calls.boss.length, routeTiming === '树脂任务前' ? 0 : 1);
    assert.equal(result.plan.execution.routes[0].stage, 'task');
    assert.equal(result.plan.execution.routes[0].status, 'failed');
    assert.match(result.notices.join(''), /未知路线执行异常/);
  });
}

test('角色圣遗物完整入口：真实OCR回放后只调用山脊守望一次，沿用队伍策略、20原粹且不开分解', async () => {
  const result = await runMock({ sampleReport: artifactFixture(), domainRewards: { 摩拉: 2525, 守望者之盔: 1 }, settingsOverride: {
    ...roleArtifactSettings, artifactRunMode: '关闭圣遗物填充', artifactCombatStrategyName: '现有策略',
    targetInputMode: '无效旧模式', autoWeaponMode: '错误模式', bossOverridesEnabled: true,
    bossOverridesText: '无效文本', autoCharacterTargetLevel: '错误等级',
  } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.sample, 1);
  assert.deepEqual(result.calls.domain, ['山脊守望']);
  assert.equal(result.calls.profile + result.calls.inventory + result.calls.boss.length + result.calls.routes.length, 0);
  const param = result.calls.domainParams[0];
  assert.equal(param.PartyName, '圣遗物队');
  assert.equal(param.CombatStrategyPath, '策略/现有策略');
  assert.equal(param.OriginalResin20UseCount, 1);
  assert.equal(param.OriginalResinUseCount + param.OriginalResin40UseCount + param.CondensedResinUseCount
    + param.TransientResinUseCount + param.FragileResinUseCount, 0);
  assert.equal(param.RewardRecognitionEnabled, true);
  assert.equal(param.AutoArtifactSalvage, false);
  assert.equal(result.notices.length, 1);
  assert.match(result.notices[0], /千岩牢固/);
  assert.match(result.notices[0], /山脊守望/);
  assert.doesNotMatch(result.notices[0], /已开始|布局待确认|毕业/);
  assert.ok(!result.files.has('record/history.json'));
  assert.ok(!result.files.has('record/latest-plan.json'));
  const record = JSON.parse(result.files.get('record/latest-artifact-run.json'));
  assert.equal(record.maxClaims, 1);
  assert.equal(record.resinPolicy.boundedResinType, '原粹树脂');
  assert.ok(result.logs.every(message => !message.includes('该任务使用“全部”预算')));
  assert.equal(record.execution.status, 'completed');
  assert.equal(record.recommendationVerified, true);
  assert.equal(record.recommendation.setName, '千岩牢固');
  assert.equal(record.execution.taskRecognizedRewards.守望者之盔, 1);
});

test('角色圣遗物：手选套装不读取指南，也不会被角色等级已满或武器读取失败阻断', async () => {
  const result = await runMock({ settingsOverride: { ...roleArtifactSettings, roleArtifactSource: '手动指定套装',
    roleArtifactSet: '黄金剧团', roleArtifactRunMode: '按树脂规则', resinStrategy: '仅原粹' } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.sample, 0);
  assert.equal(result.calls.profile + result.calls.inventory, 0);
  assert.deepEqual(result.calls.domain, ['罪祸的终末']);
  assert.equal(result.calls.domainParams[0].OriginalResinUseCount, 9999);
  assert.equal(result.calls.domainParams[0].CondensedResinUseCount, 0);
  assert.match(result.notices.join(''), /手动指定套装/);
  assert.match(result.notices.join(''), /领奖未确认/);
});

test('角色圣遗物：自定义领取上限沿用圣遗物一项，不触发其他树脂任务', async () => {
  const result = await runMock({ settingsOverride: { ...roleArtifactSettings, roleArtifactSource: '手动指定套装',
    roleArtifactSet: '千岩牢固', roleArtifactRunMode: '按树脂规则', resinStrategy: '仅原粹',
    resinRuleMode: '按顺序刷多类', resinTaskPriority1: '世界 Boss｜最多 40 点',
    resinTaskPriority2: '限时培养秘境｜最多 20 点', resinTaskPriority3: '普通培养秘境｜最多 20 点',
    resinTaskPriority4: '圣遗物填充｜最多 40 点' } });
  assert.equal(result.thrown, null);
  assert.deepEqual(result.calls.domain, ['山脊守望']);
  assert.equal(result.calls.domainParams[0].OriginalResin40UseCount, 1);
  assert.equal(result.calls.domainParams[0].OriginalResinUseCount, 0);
  assert.equal(result.calls.boss.length + result.calls.routes.length, 0);
});

test('角色圣遗物：无确认不操作；无队伍或树脂配置错误在指南读取前停止', async () => {
  const unconfirmed = await runMock({ sampleReport: artifactFixture(), settingsOverride: { ...roleArtifactSettings, executionConfirmed: false } });
  assert.ok(unconfirmed.thrown);
  assert.equal(unconfirmed.calls.sample + unconfirmed.calls.statue + unconfirmed.calls.domain.length, 0);
  assert.equal(unconfirmed.files.size + unconfirmed.notices.length, 0);
  for (const override of [{ artifactTeamName: '' }, { resinRuleMode: '错误配置' },
    { roleArtifactSource: '手动指定套装', roleArtifactSet: '未选择套装' }]) {
    const result = await runMock({ sampleReport: artifactFixture(), settingsOverride: { ...roleArtifactSettings, ...override } });
    assert.ok(result.thrown);
    assert.equal(result.calls.sample + result.calls.statue + result.calls.domain.length, 0);
    assert.equal(result.notices.length, 1);
  }
});

test('角色圣遗物：推荐失败、两件组合、套装不支持或映射冲突均不刷取，不用旧配置兜底', async () => {
  for (const mutate of [
    report => { report.ok = false; report.error = { message: '未找到角色' }; },
    report => { report.cleanup.status = 'failed'; },
    report => { report.snapshots.first.regions.find(row => row.text.startsWith('方案一')).text = '方案一:千岩牢固x2 花海甘露之光x2'; },
    report => { report.snapshots.first.regions.find(row => row.y === 711).text = '成功挑战「祝圣秘境：错误」获得';
      report.snapshots.second.regions.find(row => row.y === 711).text = '成功挑战「祝圣秘境：错误」获得'; },
  ]) {
    const report = artifactFixture(); mutate(report);
    const result = await runMock({ sampleReport: report, settingsOverride: { ...roleArtifactSettings, artifactRunMode: '正式｜月童的库藏' } });
    assert.ok(result.thrown);
    assert.equal(result.calls.domain.length + result.calls.statue + result.calls.boss.length + result.calls.routes.length, 0);
    assert.equal(result.notices.length, 1);
  }
  const unsupported = await runMock({ settingsOverride: { ...roleArtifactSettings,
    roleArtifactSource: '手动指定套装', roleArtifactSet: '角斗士的终幕礼' } });
  assert.ok(unsupported.thrown);
  assert.equal(unsupported.calls.domain.length, 0);
});

test('角色圣遗物：原生执行失败只记录一次、仅发结束失败结果；取消不发邮件', async () => {
  const failed = await runMock({ sampleReport: artifactFixture(), domainError: new Error('战斗失败'),
    settingsOverride: roleArtifactSettings });
  assert.equal(failed.thrown, null);
  assert.equal(failed.calls.domain.length, 1);
  assert.equal(failed.calls.inventory + failed.calls.routes.length, 0);
  assert.equal(failed.notices.length, 1);
  assert.match(failed.notices[0], /未完成；战斗失败/);
  assert.equal(JSON.parse(failed.files.get('record/latest-artifact-run.json')).execution.status, 'failed');
  const cancelled = await runMock({ sampleError: Object.assign(new Error('操作已取消'), { code: 'cancelled' }),
    settingsOverride: roleArtifactSettings });
  assert.ok(cancelled.thrown);
  assert.equal(cancelled.calls.domain.length + cancelled.notices.length, 0);
  const combatCancelled = await runMock({ sampleReport: artifactFixture(), domainError: new Error('The operation was canceled.'),
    settingsOverride: roleArtifactSettings });
  assert.ok(combatCancelled.thrown);
  assert.equal(combatCancelled.calls.domain.length, 1);
  assert.equal(combatCancelled.notices.length, 0);
});

const roleFillSettings = { runPurpose: '正常培养', roleArtifactFillEnabled: true,
  bossExecutionEnabled: false, artifactTeamName: '圣遗物队', artifactRunMode: '关闭圣遗物填充',
  roleArtifactSource: '提升指南第一项推荐', roleArtifactRunMode: '单次（20原粹）' };

test('正常培养填充空奖励：邮件说明圣遗物领奖未确认，不凭空奖励推断树脂不足', async () => {
  for (const endPlantCount of [0, 7]) {
    const result = await runMock({ sampleReport: artifactFixture(), settingsOverride: roleFillSettings, endPlantCount });
    assert.equal(result.thrown, null);
    assert.equal(result.calls.domain.length, 1);
    assert.equal(result.plan.execution.tasks[0].status, 'unconfirmed');
    assert.notEqual(result.plan.execution.code, 'no_resin');
    assert.match(result.notices.join(''), /圣遗物领奖未确认/);
    assert.doesNotMatch(result.notices.join(''), /未确认获得目标材料|树脂不足|奖励识别故障/);
    if (endPlantCount > 0) assert.match(result.notices.join(''), /确认收益/);
  }
});

test('正常培养角色填充：无培养树脂任务时复用指南和执行器、继续路线，次数不继承独立单次', async () => {
  const result = await runMock({ sampleReport: artifactFixture(), domainRewards: { 金铜时晷: 1 },
    settingsOverride: { ...roleFillSettings, resinStrategy: '仅原粹' } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.profile, 1);
  assert.equal(result.calls.inventory, 2);
  assert.equal(result.calls.sample, 1);
  assert.deepEqual(result.calls.domain, ['山脊守望']);
  assert.equal(result.calls.routes.length, 1);
  assert.equal(result.calls.domainParams[0].OriginalResinUseCount, 9999);
  assert.equal(result.calls.domainParams[0].OriginalResin20UseCount, 0);
  assert.equal(result.calls.domainParams[0].AutoArtifactSalvage, false);
  assert.equal(result.plan.roleArtifactFill.status, 'completed');
  assert.equal(result.plan.roleArtifactFill.recommendation.setName, '千岩牢固');
  assert.match(result.notices.join(''), /角色圣遗物填充/);
  assert.match(result.notices.join(''), /金铜时晷×1/);
  assert.match(result.notices.join(''), /仍缺材料/);
  assert.doesNotMatch(result.notices.join(''), /已开始|角色圣遗物刷取<br>/);
  assert.ok(!result.files.has('record/latest-artifact-run.json'));
  const history = JSON.parse(result.files.get('record/history.json'));
  assert.equal(history.at(-1).roleArtifactFill.recommendation.setName, '千岩牢固');
  assert.equal(result.plan.execution.trackedRewards.金铜时晷, undefined);
});

test('角色填充严格材料优先：即使高级顺序把圣遗物放前面，也不读取指南或占用Boss/天赋机会', async () => {
  const custom = { resinRuleMode: '按顺序刷多类', resinTaskPriority1: '圣遗物填充｜最多 20 点',
    resinTaskPriority2: '世界 Boss｜最多 40 点', resinTaskPriority3: '限时培养秘境｜最多 20 点',
    resinTaskPriority4: '普通培养秘境｜最多 20 点' };
  const boss = await runMock({ sampleReport: artifactFixture(), settingsOverride: {
    ...roleFillSettings, ...custom, bossExecutionEnabled: true } });
  assert.equal(boss.thrown, null);
  assert.equal(boss.calls.sample + boss.calls.domain.length, 0);
  assert.equal(boss.calls.boss.length, 1);
  assert.equal(boss.plan.roleArtifactFill.status, 'deferred');
  const domain = await runMock({ character: '薇斯纳', settingsOverride: {
    ...roleFillSettings, ...custom, bossExecutionEnabled: false } });
  assert.equal(domain.thrown, null);
  assert.equal(domain.calls.sample, 0);
  assert.deepEqual(domain.calls.domain, ['荒坠的圣迹']);
  assert.equal(domain.plan.roleArtifactFill.status, 'deferred');
});

test('全部等级天赋目标已达到：主动角色填充仍执行，不恢复材料背包或路线', async () => {
  const result = await runMock({ profileLevel: 90, sampleReport: artifactFixture(), domainRewards: { 金铜时晷: 1 },
    settingsOverride: roleFillSettings });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.inventory + result.calls.routes.length + result.calls.boss.length, 0);
  assert.equal(result.calls.sample, 1);
  assert.deepEqual(result.calls.domain, ['山脊守望']);
  assert.equal(result.plan.roleArtifactFill.status, 'completed');
  assert.equal(result.notices.length, 1);
  assert.match(result.notices[0], /角色圣遗物填充/);
});

test('安全返回后的推荐失败或配置缺项只跳过填充，不阻断路线、不回退旧填充秘境', async () => {
  const unreadable = artifactFixture(); unreadable.ok = false; unreadable.error = { message: '没有完整推荐' };
  for (const config of [
    { sampleReport: unreadable },
    { settingsOverride: { artifactTeamName: '' } },
    { settingsOverride: { roleArtifactSource: '手动指定套装', roleArtifactSet: '角斗士的终幕礼' } },
  ]) {
    const result = await runMock({ ...config, settingsOverride: { ...roleFillSettings,
      artifactRunMode: '正式｜月童的库藏', ...config.settingsOverride } });
    assert.equal(result.thrown, null);
    assert.equal(result.calls.domain.length, 0);
    assert.equal(result.calls.routes.length, 1);
    assert.equal(result.plan.roleArtifactFill.status, 'skipped');
    assert.match(result.notices.join(''), /已跳过角色圣遗物填充/);
    assert.ok(!result.plan.todayQueue.some(task => task.executionType === 'artifactDomain'));
  }
});

test('读取取消或安全返回失败时停止，不继续路线、战斗或结束背包', async () => {
  const unsafe = artifactFixture(); unsafe.cleanup.status = 'failed';
  const failed = await runMock({ sampleReport: unsafe, settingsOverride: roleFillSettings });
  assert.ok(failed.thrown);
  assert.equal(failed.calls.inventory, 1);
  assert.equal(failed.calls.domain.length + failed.calls.routes.length, 0);
  const cancelled = await runMock({ sampleError: Object.assign(new Error('操作已取消'), { code: 'cancelled' }),
    settingsOverride: roleFillSettings });
  assert.ok(cancelled.thrown);
  assert.equal(cancelled.calls.routes.length + cancelled.calls.domain.length + cancelled.notices.length, 0);
});

test('手选填充不读取指南；关闭开关保留旧填充；预览与未确认不读推荐或刷取', async () => {
  const manual = await runMock({ settingsOverride: { ...roleFillSettings,
    roleArtifactSource: '手动指定套装', roleArtifactSet: '黄金剧团' } });
  assert.equal(manual.thrown, null);
  assert.equal(manual.calls.sample, 0);
  assert.deepEqual(manual.calls.domain, ['罪祸的终末']);
  const legacy = await runMock({ sampleReport: artifactFixture(), settingsOverride: {
    ...roleFillSettings, roleArtifactFillEnabled: false, artifactRunMode: '正式｜月童的库藏' } });
  assert.equal(legacy.thrown, null);
  assert.equal(legacy.calls.sample, 0);
  assert.deepEqual(legacy.calls.domain, ['月童的库藏']);
  assert.equal(legacy.plan.roleArtifactFill, undefined);
  for (const override of [{ executionConfirmed: false }, { targetInputMode: '预览目标（不执行）' }]) {
    const result = await runMock({ sampleReport: artifactFixture(), settingsOverride: { ...roleFillSettings, ...override } });
    assert.equal(result.calls.sample + result.calls.domain.length + result.calls.routes.length, 0);
    assert.equal(result.notices.length, 0);
  }
});

test('路线收益不能掩盖圣遗物奖励为空：合并摘要独立提示领奖未确认', async () => {
  const result = await runMock({ sampleReport: artifactFixture(), settingsOverride: roleFillSettings });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.routes.length, 1);
  assert.equal(result.plan.roleArtifactFill.status, 'unconfirmed');
  assert.match(result.notices.join(''), /领奖未确认/);
  assert.ok(result.plan.execution.trackedRewards[result.plantName] > 0);
});

test('培养等级未完成但材料库存已齐：无培养树脂任务时仍可角色填充', async () => {
  const materials = JSON.parse(sourceData('data/materials.json'));
  const inventory = Object.fromEntries(Object.values(materials).map(item => [item.name, 9999]));
  const result = await runMock({ initialInventory: inventory, finalInventory: inventory,
    sampleReport: artifactFixture(), domainRewards: { 金铜时晷: 1 }, settingsOverride: {
      ...roleFillSettings, bossExecutionEnabled: true } });
  assert.equal(result.thrown, null);
  assert.equal(result.calls.sample, 1);
  assert.deepEqual(result.calls.domain, ['山脊守望']);
  assert.equal(result.calls.boss.length + result.calls.routes.length, 0);
  assert.equal(result.plan.roleArtifactFill.status, 'completed');
});
