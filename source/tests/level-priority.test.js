import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlan } from '../core/planner.js';
import { discoverAutoPathingRoutes } from '../core/routes.js';
import { buildRouteExecutionPlan } from '../core/route-executor.js';
import { compileResinPolicyV2 } from '../core/resin-policy-v2.js';
import { compileResinExecutionQueue, runBoundedResinQueue } from '../core/resin-queue.js';
import { buildDomainResinPolicy } from '../core/resin.js';

const rulebook = {
  characters: { 角色: {
    ascensionCosts: { ascend1: [{ id: 1, count: 2 }, { id: 2, count: 20 }, { id: 9, count: 100 }] },
    talentCosts: { lvl2: [{ id: 2, count: 50 }, { id: 4, count: 3 }] },
  } },
  weapons: { 武器: { ascensionCosts: { ascend1: [{ id: 3, count: 2 }, { id: 5, count: 1 }] } } },
};
const materials = {
  1: { name: '首领材料', status: 'supported', executionType: 'boss', bossName: '急冻树' },
  2: { name: '共享怪物材料', status: 'manual', executionType: 'route' },
  3: { name: '武器突破材料', status: 'supported', executionType: 'domain', domainName: '塞西莉亚苗圃', openDays: [1] },
  4: { name: '天赋书', status: 'supported', executionType: 'domain', domainName: '太山府', limited: true, priority: 100, openDays: [1, 2] },
  5: { name: '高阶怪物材料', status: 'manual', executionType: 'route' },
  9: { name: '摩拉', status: 'excluded' },
};
const recipes = { 5: { resultCount: 1, inputs: [{ id: '2', count: 3 }] } };
const targets = [
  { kind: 'character', name: '角色', level: { current: 20, target: 21 }, talents: { skill: { current: 1, target: 2 } } },
  { kind: 'weapon', name: '武器', level: { current: 20, target: 21 } },
];
const baseInventory = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
const settings = { bossExecutionEnabled: true, bossTeamName: '首领队', domainTeamName: '秘境队' };
function plan(options = {}) {
  return createPlan({ targets, inventory: baseInventory, materials, recipes, rulebook, today: 1, ...options });
}
function queue(value, overrides = {}) {
  const config = { ...settings, ...overrides };
  return compileResinExecutionQueue({ plan: value, settings: config,
    policy: compileResinPolicyV2(config), domainResinPolicy: buildDomainResinPolicy(config) });
}

test('默认按角色突破、武器突破、天赋排序，天赋限时和高权重不抢占突破', () => {
  const value = plan();
  assert.deepEqual(value.todayQueue.map((item) => item.bossName ?? item.domainName), ['急冻树', '塞西莉亚苗圃', '太山府']);
  assert.deepEqual(value.weeklyPlan[1].map((item) => item.cultivationPriority), [0, 0, 1]);
  assert.equal(queue(value).entries[0].task.bossName, '急冻树');
});

test('共享库存合并后只抵扣一次，合成材料够突破后降为天赋优先级', () => {
  const insufficient = plan({ inventory: { ...baseInventory, 2: 20 } });
  assert.equal(insufficient.levelRequirements['2'], 20);
  assert.equal(insufficient.levelRequirements['5'], 1);
  assert.ok(insufficient.displayShortages.filter((item) => ['2', '5'].includes(item.materialId))
    .every((item) => item.cultivationPriority === 0));
  const enough = plan({ inventory: { ...baseInventory, 2: 23 } });
  assert.equal(enough.requirements['2'], 70);
  assert.ok(enough.displayShortages.filter((item) => ['2', '5'].includes(item.materialId))
    .every((item) => item.cultivationPriority === 1));
});

test('多个角色的突破共用同一库存，不会每个目标各抵扣一遍', () => {
  const value = plan({ targets: [targets[0], targets[0]], inventory: { ...baseInventory, 2: 20 } });
  assert.equal(value.levelRequirements['2'], 40);
  assert.equal(value.displayShortages.find((item) => item.materialId === '2').cultivationPriority, 0);
});

test('高阶库存不能拆解满足低阶突破需求', () => {
  const value = plan({ inventory: { ...baseInventory, 2: 0, 5: 10 } });
  assert.ok(value.displayShortages.filter((item) => ['2', '5'].includes(item.materialId))
    .every((item) => item.cultivationPriority === 0));
});

test('突破已满足或目标仅含天赋时，天赋仍可执行，不被排除的摩拉阻塞', () => {
  const value = plan({ inventory: { ...baseInventory, 1: 2, 2: 23, 3: 2 } });
  assert.equal(queue(value).entries[0].task.domainName, '太山府');
  const talentOnly = plan({ targets: [{ ...targets[0], level: undefined }] });
  assert.deepEqual(talentOnly.levelRequirements, {});
  assert.equal(talentOnly.todayQueue[0].cultivationPriority, 1);
});

test('武器秘境未开放、Boss 不支持或被禁用时，选择可用天赋秘境', () => {
  const value = plan({ today: 2, materials: { ...materials, 1: { ...materials[1], status: 'manual' } } });
  assert.equal(queue(value).entries[0].task.domainName, '太山府');
  assert.equal(queue(plan({ today: 2 }), { bossExecutionEnabled: false }).entries[0].task.domainName, '太山府');
});

test('原生明确不支持 Boss 后按照等级优先尝试武器秘境，不重复挑战', async () => {
  const tried = [];
  await runBoundedResinQueue(queue(plan()).entries, async (entry) => {
    tried.push(entry.task.bossName ?? entry.task.domainName);
    return entry.task.executionType === 'boss'
      ? { status: 'skipped', code: 'native_unsupported' } : { status: 'completed' };
  });
  assert.deepEqual(tried, ['急冻树', '塞西莉亚苗圃']);
});

test('自定义顺序保留原排序，不被默认等级用途改写', () => {
  const value = plan({ levelFirst: false });
  assert.deepEqual(value.todayQueue.map((item) => item.bossName ?? item.domainName), ['急冻树', '太山府', '塞西莉亚苗圃']);
  const custom = queue(value, {
    resinRuleMode: '按顺序刷多类', resinTaskPriority1: '限时培养秘境｜最多 20 点',
    resinTaskPriority2: '世界 Boss｜最多 40 点', resinTaskPriority3: '普通培养秘境｜最多 20 点',
    resinTaskPriority4: '圣遗物填充｜用完可用树脂', routeTiming: '树脂任务前',
  });
  assert.deepEqual(custom.entries.map((entry) => entry.task.bossName ?? entry.task.domainName), ['太山府', '急冻树', '塞西莉亚苗圃']);
});

test('路线发现传递用途，突破路线优先且同系列不同用途不重复执行', () => {
  const discovered = discoverAutoPathingRoutes({ shortages: [
    { materialId: '2', shortage: 2, cultivationPriority: 1 },
    { materialId: '5', shortage: 1, cultivationPriority: 0 },
  ], sourceCandidates: {
    2: { name: '低阶', type: 'monster' }, 5: { name: '高阶', type: 'monster' },
  }, routeOverrides: { 2: ['相同路线.json'], 5: ['相同路线.json'] }, pathing: { isFile: () => true } });
  const routes = buildRouteExecutionPlan({ matched: [
    { materialId: '99', name: '仅天赋', type: 'monster', paths: ['天赋.json'], cultivationPriority: 1 },
    ...discovered.matched,
  ] }, { routeExecutionEnabled: true, monsterTeamName: '怪物队' }, recipes);
  assert.equal(routes.length, 2);
  assert.deepEqual(routes[0].paths, ['相同路线.json']);
  assert.equal(routes[0].materials.length, 2);
  assert.equal(routes[0].cultivationPriority, 0);
});

test('只接受当前规则名称，废弃模式提示重新配置', () => {
  for (const mode of [undefined, '等级优先（推荐）']) {
    assert.equal(compileResinPolicyV2({ resinRuleMode: mode }).mode, 'single');
  }
  for (const mode of ['一次只刷一类（推荐）', '兼容当前规则', '自定义顺序与上限']) {
    assert.throws(() => compileResinPolicyV2({ resinRuleMode: mode }), /未知的树脂规则模式/);
  }
});
