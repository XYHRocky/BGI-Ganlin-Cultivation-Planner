import test from 'node:test';
import assert from 'node:assert/strict';
import { appendArtifactFallbackTask, shouldReadRoleArtifactFallback } from '../core/artifact-executor.js';
import { combineRunExecutions, createRunExecution } from '../core/execution-outcome.js';
import { compileResinPolicyV2 } from '../core/resin-policy-v2.js';
import { buildRunSummary } from '../core/report.js';
import {
  compileResinExecutionQueue,
  MAX_RESIN_QUEUE_TASKS,
  runBoundedResinQueue,
  shouldStopResinQueue,
} from '../core/resin-queue.js';
import { buildDomainResinPolicy, limitDomainResinPolicyByPoints } from '../core/resin.js';

const tasks = {
  boss: {
    materialId: 'boss', materialName: '首领材料', executionType: 'boss', bossName: '急冻树',
    status: 'supported', materials: [{ materialId: 'boss', materialName: '首领材料', shortage: 6 }],
  },
  limited: {
    materialId: 'limited', materialName: '限时材料', executionType: 'domain', domainName: '太山府',
    limited: true, status: 'supported', materials: [], day: 1,
  },
  domain: {
    materialId: 'domain', materialName: '普通材料', executionType: 'domain', domainName: '塞西莉亚苗圃',
    limited: false, status: 'supported', materials: [], day: 1,
  },
  artifact: {
    materialId: 'artifact:月童的库藏', materialName: '月童的库藏', executionType: 'artifactDomain',
    domainName: '月童的库藏', limited: false, status: 'supported', materials: [],
  },
};

const settings = {
  bossExecutionEnabled: true,
  bossTeamName: 'Boss队',
  domainTeamName: '秘境队',
  artifactDomainEnabled: true,
  artifactTeamName: '圣遗物队',
};

test('角色填充默认关闭，未解析目标停止；只把支持且已启用的培养任务视为优先候选', () => {
  const enabled = { ...settings, roleArtifactFillEnabled: true };
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [] }, settings), false);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [] }, enabled, { incomplete: true }), false);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [] }, enabled, { allSatisfied: true }), true);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [tasks.domain] }, enabled), false);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [tasks.boss] }, enabled), false);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [tasks.boss] }, { ...enabled, bossExecutionEnabled: false }), true);
  assert.equal(shouldReadRoleArtifactFallback({ todayQueue: [{ ...tasks.boss, status: 'manual' }] }, enabled), true);
});

test('圣遗物单次队列和执行器使用相同的1次上限、20原粹，不再显示全部预算', () => {
  const singleSettings = { ...settings, artifactTestSingleRun: true };
  const queue = compileResinExecutionQueue({ plan: { todayQueue: [tasks.artifact] }, settings: singleSettings,
    policy: compileResinPolicyV2(singleSettings), domainResinPolicy: buildDomainResinPolicy(singleSettings) });
  const entry = queue.entries[0];
  assert.equal(entry.maxClaims, 1);
  assert.equal(entry.config.resinPolicy.maxClaims, 1);
  assert.equal(entry.config.resinPolicy.boundedResinType, '原粹树脂');
  assert.equal(entry.config.resinPolicy.originalResin20UseCount, 1);
  assert.equal(entry.config.resinPolicy.condensedResinUseCount, 0);
  assert.equal(shouldStopResinQueue(createRunExecution({ task: tasks.artifact,
    status: 'completed', code: 'task_completed_untracked' }), entry), false);
});

function customPolicy(overrides = {}) {
  return compileResinPolicyV2({
    ...settings,
    resinRuleMode: '按顺序刷多类',
    resinTaskPriority1: '世界 Boss｜最多 40 点',
    resinTaskPriority2: '限时培养秘境｜最多 120 点',
    resinTaskPriority3: '普通培养秘境｜最多 180 点',
    resinTaskPriority4: '圣遗物填充｜用完可用树脂',
    routeTiming: '树脂任务后',
    ...overrides,
  });
}

test('自定义模式按四类优先级编译有界队列', () => {
  const result = compileResinExecutionQueue({
    plan: { todayQueue: [tasks.domain, tasks.boss, tasks.artifact, tasks.limited] },
    settings,
    policy: customPolicy(),
    domainResinPolicy: buildDomainResinPolicy(settings),
  });
  assert.equal(result.entries.length, MAX_RESIN_QUEUE_TASKS);
  assert.deepEqual(result.entries.map((entry) => entry.category), [
    'boss', 'limitedDomain', 'domain', 'artifactDomain',
  ]);
  assert.equal(result.entries[0].config.specifyRunCount, true);
  assert.equal(result.entries[0].config.runCount, 1);
  assert.equal(result.entries[1].config.resinPolicy.condensedResinUseCount, 2);
  assert.equal(result.entries[1].config.resinPolicy.originalResinUseCount, 0);
  assert.equal(result.entries[2].config.resinPolicy.condensedResinUseCount, 3);
  assert.equal(result.entries[3].config.resinPolicy.boundedResinType, undefined);
});

test('有限秘境按点数分配，不会给每种树脂重复预算', () => {
  const limited = limitDomainResinPolicyByPoints(buildDomainResinPolicy({
    domainUseCondensedResin: false,
    domainUseOriginalResin: true,
    domainUseTransientResin: true,
  }), 80);
  assert.deepEqual(limited.priority, ['原粹树脂']);
  assert.equal(limited.originalResin40UseCount, 2);
  assert.equal(limited.transientResinUseCount, 0);
  assert.equal(limited.maxClaims, 2);
  assert.throws(() => limitDomainResinPolicyByPoints(buildDomainResinPolicy({
    domainUseCondensedResin: false,
    domainUseOriginalResin: false,
  }), 20), /无法执行/);
});

test('同类多个目标只选择排序最前一项并留下明确原因', () => {
  const anotherDomain = { ...tasks.domain, materialId: 'domain-2', domainName: '震雷连山密宫' };
  const result = compileResinExecutionQueue({
    plan: { todayQueue: [tasks.domain, anotherDomain] },
    settings,
    policy: customPolicy(),
    domainResinPolicy: buildDomainResinPolicy(settings),
  });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].task.domainName, '塞西莉亚苗圃');
  assert.equal(result.omitted.length, 1);
  assert.equal(result.omitted[0].code, 'same_category_deferred');
});

test('默认等级优先模式只编译当天第一个已启用任务', () => {
  const result = compileResinExecutionQueue({
    plan: { todayQueue: [tasks.boss, tasks.limited, tasks.domain] },
    settings,
    policy: compileResinPolicyV2(settings),
    domainResinPolicy: buildDomainResinPolicy(settings),
  });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].task.bossName, '急冻树');
  assert.equal(result.entries[0].config.specifyRunCount, true);
  assert.equal(result.entries[0].config.runCount, 2);
  assert.equal(result.entries[0].maxClaims, 2);
});

test('圣遗物空奖励只报告领奖未确认，不误称未获培养目标材料', () => {
  const execution = createRunExecution({ task: tasks.artifact,
    status: 'unconfirmed', code: 'reward_unconfirmed', message: '原生奖励为空' });
  const summary = buildRunSummary({ todayQueue: [], displayShortages: [], weeklyStrategy: [] }, {},
    { executionEnabled: true, execution });
  assert.match(summary, /本次结果：圣遗物领奖未确认/);
  assert.doesNotMatch(summary, /未确认获得目标材料|树脂不足|奖励识别故障/);
});

test('培养任务有收益而后续圣遗物未领奖时，结果保留各自含义', () => {
  const execution = combineRunExecutions([
    createRunExecution({ task: tasks.boss, status: 'completed', code: 'reward_confirmed' }),
    createRunExecution({ task: tasks.artifact, status: 'unconfirmed', code: 'reward_unconfirmed' }),
  ]);
  execution.appliedGains = true;
  execution.trackedRewards = { 首领材料: 3 };
  const summary = buildRunSummary({ todayQueue: [], displayShortages: [], weeklyStrategy: [] }, {},
    { executionEnabled: true, execution });
  assert.match(summary, /已确认部分培养材料收益；圣遗物领奖未确认/);
  assert.match(summary, /首领材料×3/);
  assert.doesNotMatch(summary, /未确认获得目标材料/);
  // 结束背包或路线确认了材料增长，整体可完成，但不能覆盖圣遗物单项未领奖。
  execution.status = 'completed';
  assert.match(buildRunSummary({}, {}, { executionEnabled: true, execution }), /已确认部分培养材料收益；圣遗物领奖未确认/);
  execution.inventoryRecognitionFailed = true;
  assert.match(buildRunSummary({}, {}, { executionEnabled: true, execution }), /部分材料增长无法确认；圣遗物领奖未确认/);
  execution.status = 'failed';
  execution.reason = '神像退场失败';
  assert.match(buildRunSummary({}, {}, { executionEnabled: true, execution }), /执行失败|任务失败/);
});

test('编译整条队列时会提前发现后续任务配置缺失', () => {
  assert.throws(() => compileResinExecutionQueue({
    plan: { todayQueue: [tasks.boss, tasks.artifact] },
    settings: { ...settings, artifactTeamName: '' },
    policy: customPolicy(),
    domainResinPolicy: buildDomainResinPolicy(settings),
  }), /未配置圣遗物秘境队伍/);
});

test('自定义模式允许把圣遗物作为培养任务后的最后兜底', () => {
  const plan = { todayQueue: [tasks.domain] };
  appendArtifactFallbackTask(plan, {
    ...settings, artifactDomainName: '月童的库藏',
  }, customPolicy());
  assert.deepEqual(plan.todayQueue.map((task) => task.executionType), ['domain', 'artifactDomain']);
  assert.match(plan.todayQueue.at(-1).reason, /多类树脂规则/);

  const defaultPlan = { todayQueue: [tasks.domain] };
  appendArtifactFallbackTask(defaultPlan, {
    ...settings, artifactDomainName: '月童的库藏',
  }, compileResinPolicyV2(settings));
  assert.deepEqual(defaultPlan.todayQueue.map((task) => task.executionType), ['domain']);
});

test('未确认、失败或明确无树脂会停止后续树脂队列', () => {
  assert.equal(shouldStopResinQueue(createRunExecution({
    task: tasks.domain, status: 'completed', code: 'task_completed', message: '完成',
  })), false);
  assert.equal(shouldStopResinQueue(createRunExecution({
    task: tasks.domain, status: 'unconfirmed', code: 'reward_unconfirmed', message: '未知',
  })), true);
  assert.equal(shouldStopResinQueue(createRunExecution({
    task: tasks.domain, status: 'failed', code: 'external_task_error', message: '失败',
  })), true);
  assert.equal(shouldStopResinQueue(createRunExecution({
    task: tasks.domain, status: 'skipped', code: 'no_resin', message: '树脂不足',
  })), true);
  assert.equal(shouldStopResinQueue(createRunExecution({
    task: tasks.domain, status: 'completed', code: 'task_completed', message: '完成',
  }), { maxClaims: null }), true);
});

test('有界运行器在完成时继续，在未确认时停止且不会循环调用', async () => {
  const entries = [
    { queueId: '1', maxClaims: 1 },
    { queueId: '2', maxClaims: 1 },
    { queueId: '3', maxClaims: 1 },
  ];
  const called = [];
  const results = await runBoundedResinQueue(entries, async (entry, index) => {
    called.push(entry.queueId);
    return createRunExecution({
      task: tasks.domain,
      status: index === 1 ? 'unconfirmed' : 'completed',
      code: index === 1 ? 'reward_unconfirmed' : 'task_completed',
      message: index === 1 ? '未知' : '完成',
    });
  });
  assert.deepEqual(called, ['1', '2']);
  assert.equal(results.length, 2);

  const unboundedCalled = [];
  await runBoundedResinQueue([
    { queueId: 'all', maxClaims: null },
    { queueId: 'later', maxClaims: 1 },
  ], async (entry) => {
    unboundedCalled.push(entry.queueId);
    return createRunExecution({
      task: tasks.domain, status: 'completed', code: 'task_completed', message: '完成',
    });
  });
  assert.deepEqual(unboundedCalled, ['all']);
});

test('连续任务结果合并奖励、警告和任务顺序且不重复计数', () => {
  const first = createRunExecution({
    task: tasks.boss, status: 'completed', code: 'task_completed', message: 'Boss完成',
    taskRecognizedRewards: { 首领材料: 3 }, rewards: { 首领材料: 3 },
  });
  const second = createRunExecution({
    task: tasks.domain, status: 'completed', code: 'task_completed', message: '秘境完成',
    taskRecognizedRewards: { 普通材料: 2 }, rewards: { 普通材料: 2 },
  });
  const combined = combineRunExecutions([first, second]);
  assert.equal(combined.status, 'completed');
  assert.equal(combined.task, tasks.boss);
  assert.equal(combined.taskCount, 2);
  assert.deepEqual(combined.tasks.map((task) => task.targetName), ['急冻树', '塞西莉亚苗圃']);
  assert.deepEqual(combined.taskRecognizedRewards, { 首领材料: 3, 普通材料: 2 });
  const summary = buildRunSummary({
    todayQueue: [], displayShortages: [], weeklyStrategy: [], manualItems: [],
  }, {}, { executionEnabled: true, execution: combined });
  assert.match(summary, /世界 Boss：急冻树\n/);
  assert.match(summary, /培养秘境：塞西莉亚苗圃\n/);
});
