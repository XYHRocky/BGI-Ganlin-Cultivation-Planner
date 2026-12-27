import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createPlan } from '../core/planner.js';
import { buildDisplayShortages } from '../core/display-shortages.js';
import { buildCompletionEstimate } from '../core/estimate.js';
import { buildRunSummary } from '../core/report.js';
import { expandTargets } from '../core/requirements.js';
import { parseTargetText } from '../core/target-input.js';
import { buildRouteExecutionPlan, applyFinalRouteInventoryGains } from '../core/route-executor.js';
import { canContinueRoutesAfterResin, classifyExecutionError, isUnsafeRouteFailure } from '../core/error-classifier.js';
import { collectAttemptedMaterialIds } from '../core/task-evidence.js';
import { discoverAutoPathingRoutes } from '../core/routes.js';
import { normalizeScriptSettings } from '../core/settings.js';

const recipes = { high: { resultCount: 1, inputs: [{ id: 'mid', count: 3 }] },
  mid: { resultCount: 1, inputs: [{ id: 'low', count: 3 }] } };
const ids = ['low', 'mid', 'high'];
const materials = Object.fromEntries(ids.map(id => [id, { name: id, status: 'supported', executionType: 'domain',
  domainName: '测试秘境', limited: false, openDays: [0, 1, 2, 3, 4, 5, 6] }]));
function planFor(needs, owned) {
  return createPlan({ targets: [{ id: 'test', requirements: Object.entries(needs).map(([materialId, count]) => ({ materialId, count })) }],
    inventory: { low: 0, mid: 0, high: 0, ...owned }, materials, recipes, today: 1 });
}
const missing = plan => Object.fromEntries(plan.displayShortages.map(item => [item.materialId, item.shortage]));

test('中阶多余库存不能抵扣缺少的低阶，实际调度队列仍存在', () => {
  const plan = planFor({ low: 1, mid: 1 }, { mid: 2 });
  assert.deepEqual(missing(plan), { low: 1 });
  assert.equal(plan.todayQueue.length, 1);
  assert.equal(plan.todayQueue[0].domainName, '测试秘境');
});

test('低阶需求较多时不能把它重新拆成中阶，避免展示缺口也暗含降阶', () => {
  assert.deepEqual(missing(planFor({ low: 5, mid: 1 }, { mid: 2 })), { low: 5 });
});

test('多余最高阶不能抹掉中阶缺口，跨多目标只扣一份共享库存', () => {
  assert.deepEqual(missing(planFor({ mid: 2, high: 1 }, { high: 3 })), { mid: 2 });
  const plan = createPlan({ targets: [
    { id: 'one', requirements: [{ materialId: 'low', count: 4 }] },
    { id: 'two', requirements: [{ materialId: 'mid', count: 1 }] },
  ], inventory: { low: 1, mid: 2 }, materials, recipes, today: 1 });
  assert.deepEqual(missing(plan), { low: 3 });
});

test('保留用户确认的分阶显示：目标3哲学、现有1哲学1指引2教导，缺1/1/1', () => {
  assert.deepEqual(missing(planFor({ high: 3 }, { high: 1, mid: 1, low: 2 })), { high: 1, low: 1, mid: 1 });
  assert.deepEqual(missing(planFor({ high: 1 }, { low: 9 })), {});
});

test('三阶4096组小库存回归：补上展示缺口后能向上合成满足，等价总缺口与原合成规划一致', () => {
  for (let encoded = 0; encoded < 4096; encoded++) {
    const values = Array.from({ length: 6 }, (_, i) => Math.floor(encoded / 4 ** i) % 4);
    const needs = Object.fromEntries(ids.map((id, i) => [id, values[i]]));
    const owned = Object.fromEntries(ids.map((id, i) => [id, values[i + 3]]));
    const plan = planFor(needs, owned);
    const additions = missing(plan);
    const stock = { ...owned };
    for (const [i, id] of ids.entries()) {
      stock[id] += (additions[id] ?? 0) - needs[id];
      assert.ok(stock[id] >= 0, `不能降阶满足：${JSON.stringify({ needs, owned, additions })}`);
      if (i < 2) stock[ids[i + 1]] += Math.floor(stock[id] / 3);
    }
    const value = ids.reduce((sum, id, i) => sum + (additions[id] ?? 0) * 3 ** i, 0);
    const farmValue = plan.shortages.reduce((sum, item) => sum + Math.max(0, item.shortage ?? 0) * 3 ** ids.indexOf(item.materialId), 0);
    assert.equal(value, farmValue);
  }
});

test('库存缺失不被当作合成成功，未知状态仍保留', () => {
  const result = buildDisplayShortages(new Map([['high', 2]]), { high: 1, mid: null, low: 100 }, recipes, materials);
  assert.equal(result[0].materialId, 'high');
  assert.equal(result[0].shortage, 1);
});

function excludedPlan(owned) {
  const definitions = { money: { name: '摩拉', status: 'excluded', executionType: 'none' } };
  return { definitions, plan: createPlan({ targets: [{ id: 'money', requirements: [{ materialId: 'money', count: 100 }] }],
    inventory: owned == null ? {} : { money: owned }, materials: definitions, today: 1 }) };
}

test('范围外材料仍不足或未核对时不估为0天全部完成，也不启动范围外刷取', () => {
  for (const owned of [0, null]) {
    const { definitions, plan } = excludedPlan(owned);
    const estimate = buildCompletionEstimate({ plan, materials: definitions, today: 1 });
    assert.equal(estimate.days, null);
    assert.match(estimate.reason, /可刷材料已齐.*范围外/);
    assert.equal(plan.todayQueue.length, 0);
    const summary = buildRunSummary(plan, definitions, { executionEnabled: true,
      execution: { status: 'skipped', reason: '无候选' }, estimateDays: estimate.days, estimateReason: estimate.reason });
    assert.match(summary, /可刷材料已齐/);
    assert.match(summary, owned == null ? /范围外材料未核对/ : /范围外材料仍不足/);
    assert.doesNotMatch(summary, /培养材料已满足|预计：暂无可靠估算/);
  }
});

test('范围外库存已满足可以正常完成，Boss等可估算项目仍正常给出预计', () => {
  const { definitions, plan } = excludedPlan(100);
  assert.equal(buildCompletionEstimate({ plan, materials: definitions, today: 1 }).days, 0);
  const boss = { name: '首领素材', status: 'supported', executionType: 'boss', bossName: '急冻树', openDays: [0,1,2,3,4,5,6] };
  plan.displayShortages.push({ materialId: 'boss', shortage: 6, status: 'supported', material: boss });
  const estimate = buildCompletionEstimate({ plan, materials: { ...definitions, boss }, today: 1 });
  assert.equal(estimate.details[0].estimatedClaims, 2);
});

test('手动等级不改变既定突破前语义，显式后缀才计入临界突破', () => {
  const rules = { characters: { 测试角色: { ascensionCosts: { ascend1: [{ id: 1, count: 3 }] } } } };
  for (const [text, count] of [['测试角色:20>20', 0], ['测试角色:20>20后', 1]]) {
    const result = expandTargets(parseTargetText(text, rules), rules);
    assert.equal(result[0].requirements.length, count);
  }
});

test('路线缺队伍或无JSON产生可辨识的配置阶段，不再阻止安全的后续操作', () => {
  for (const route of [
    { name: '特产', type: 'localSpecialty', paths: ['a.json'] },
    { name: '特产', type: 'localSpecialty', paths: [] },
  ]) {
    let failure;
    try { buildRouteExecutionPlan({ matched: [route] }, { routeExecutionEnabled: true,
      gatheringTeamName: route.paths.length ? '' : '采集队' }); }
    catch (error) { failure = classifyExecutionError(error); }
    assert.equal(failure.code, 'config_invalid');
    assert.equal(failure.stage, 'preflight');
    assert.equal(failure.severity, 'warning');
    assert.equal(isUnsafeRouteFailure(failure), false);
    assert.equal(canContinueRoutesAfterResin({ status: 'completed', tasks: [], routes: [failure] }), true);
  }
});

test('未知路线异常、伪装成preflight的其他错误以及取消仍停止，不宽泛放行', () => {
  for (const failure of [
    { status: 'failed', code: 'external_task_error', stage: 'task' },
    { status: 'failed', code: 'external_task_error', stage: 'preflight' },
    { status: 'failed', code: 'cancelled', stage: 'preflight' },
  ]) {
    assert.equal(isUnsafeRouteFailure(failure), true);
    assert.equal(canContinueRoutesAfterResin({ status: 'completed', tasks: [], routes: [failure] }), false);
  }
});

test('尚未执行的preflight路线不归入尝试材料，也不分配其他任务带来的增长', () => {
  const record = { name: '低阶', type: 'monster', stage: 'preflight', status: 'failed', code: 'config_invalid',
    paths: ['a.json'], materials: [{ materialId: 'low', name: 'low' }] };
  assert.deepEqual(collectAttemptedMaterialIds({ tasks: [], routes: [record] }, materials), []);
  assert.equal(applyFinalRouteInventoryGains([record], { low: 1 }, { low: 5 })[0].gained.low, 0);
});

test('公开页移除批量指南开关，旧配置为true时仍明确拒绝而非假装执行', () => {
  const schema = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
  assert.equal(schema.some(item => item.name === 'appendTrainingGuide'), false);
  assert.throws(() => normalizeScriptSettings({ appendTrainingGuide: true }), /公开版暂不支持/);
});

const autoRoot = 'C:\\BetterGI\\User\\AutoPathing';
const validFile = path.win32.join(autoRoot, '地方特产', 'a.json');
function discover(override, supported = true) {
  let autoScans = 0;
  const result = discoverAutoPathingRoutes({ shortages: [{ materialId: 'plant', shortage: 2 }],
    sourceCandidates: { plant: { name: '特产', type: 'localSpecialty', routeNames: ['特产'] } },
    routeOverrides: { plant: override }, pathing: { isFile: value => supported && path.win32.resolve(autoRoot, value) === validFile,
      isFolder: () => false, readPaths: () => { autoScans++; return []; } } });
  return { result, autoScans };
}

test('保留目录内相对路径和绝对路径，均通过官方文件校验再标为可执行', () => {
  for (const value of ['地方特产/a.json', validFile, [' 地方特产/a.json ', '地方特产/a.json']]) {
    const { result } = discover(value);
    assert.equal(result.matched.length, 1);
    assert.equal(result.matched[0].source, 'manualOverride');
    assert.equal(result.matched[0].paths.length, 1);
  }
});

test('目录外、父目录越界、错误文件、混合无效值不回退自动路线，也不冒充已适配', () => {
  for (const value of ['C:/Other/a.json', '../../Other/a.json', '地方特产/missing.json', '地方特产', 12,
    ['地方特产/a.json', 12], ['地方特产/a.json', '不存在.json']]) {
    const { result, autoScans } = discover(value);
    assert.equal(result.matched.length, 0);
    assert.equal(result.missing.length, 1);
    assert.match(result.missing[0].reason, /覆盖路线不可用.*未改跑其他路线/);
    assert.equal(autoScans, 0);
  }
  assert.equal(discover(validFile, false).result.matched.length, 0);
});
