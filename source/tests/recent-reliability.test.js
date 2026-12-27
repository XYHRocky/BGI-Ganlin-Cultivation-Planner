import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBossCompatibility, validateBossCatalogCompatibility } from '../core/boss-compatibility.js';
import { canContinueRoutesAfterResin, classifyBossTaskError, isCancellationError } from '../core/error-classifier.js';
import { runBossTaskWithSafeExit } from '../core/boss-safety.js';
import { applyRunRewardEvidence, collectAttemptedMaterialIds } from '../core/task-evidence.js';
import { createRunExecution } from '../core/execution-outcome.js';
import { compileResinExecutionQueue, runBoundedResinQueue } from '../core/resin-queue.js';
import { compileResinPolicyV2 } from '../core/resin-policy-v2.js';
import { buildDomainResinPolicy } from '../core/resin.js';
import { buildRunSummary, buildNotificationMessages, formatEmailNotification } from '../core/report.js';
import { buildCompletionEstimate } from '../core/estimate.js';
import { applyFinalRouteInventoryGains } from '../core/route-executor.js';
import { readFileSync } from 'node:fs';

const logger = { info() {}, warn() {} };
const materials = {
  boss: { name: '焰中不灭花枝', status: 'supported', executionType: 'boss', bossName: '不灭衍生造物' },
  pearl: { name: '原海麟角', status: 'supported', executionType: 'boss', bossName: '千年珍珠骏麟' },
  snow: { name: '游离者的裂甲', status: 'supported', executionType: 'boss', bossName: '游雪的护刃' },
  plant: { name: '植绒草', status: 'manual', executionType: 'none' },
  weekly: { name: '狂人的约束', status: 'supported', executionType: 'weeklyBoss' },
  low: { name: '「荣光」的教导', status: 'supported', executionType: 'domain', domainName: '荒坠的圣迹' },
  mid: { name: '「荣光」的指引', status: 'supported', executionType: 'domain', domainName: '荒坠的圣迹' },
  high: { name: '「荣光」的哲学', status: 'supported', executionType: 'domain', domainName: '荒坠的圣迹' },
};
const recipes = { mid: { inputs: [{ id: 'low', count: 3 }] }, high: { inputs: [{ id: 'mid', count: 3 }] } };
const bossTask = { executionType: 'boss', bossName: '不灭衍生造物', materialId: 'boss:不灭衍生造物', materials: [{ materialId: 'boss', shortage: 20 }] };
const catalog = { bosses: ['游雪的护刃'], compatibility: { 游雪的护刃: { unsupportedVersions: ['0.66.0'], reason: '原生接口明确拒绝' } } };

test('已知不支持记录仅影响对应版本，映射和原数据不被修改', () => {
  validateBossCatalogCompatibility(catalog);
  const result = applyBossCompatibility(materials, catalog, '0.66.0');
  assert.equal(result.snow.status, 'manual');
  assert.match(result.snow.reason, /0\.66\.0.*手动/);
  assert.equal(result.snow.bossName, '游雪的护刃');
  assert.equal(materials.snow.status, 'supported');
  assert.equal(applyBossCompatibility(materials, catalog, '0.66.1').snow.status, 'supported');
  assert.throws(() => validateBossCatalogCompatibility({ ...catalog, bosses: [] }), /兼容记录/);
});

test('普通培养也能在原生明确拒绝后依次替补且候选不重复', async () => {
  const settings = { bossExecutionEnabled: true, bossTeamName: '打怪队', domainTeamName: '秘境队' };
  const other = { ...bossTask, bossName: '千年珍珠骏麟', materialId: 'boss:千年珍珠骏麟', materials: [{ materialId: 'pearl', shortage: 39 }] };
  const queue = compileResinExecutionQueue({ plan: { todayQueue: [{ ...bossTask, status: 'supported' }, { ...other, status: 'supported' }, { ...other, status: 'supported' }] }, settings,
    policy: compileResinPolicyV2(settings), domainResinPolicy: buildDomainResinPolicy(settings) });
  const calls = [];
  await runBoundedResinQueue(queue.entries, async (entry) => {
    calls.push(entry.task.bossName);
    return createRunExecution({ task: entry.task, status: calls.length === 1 ? 'skipped' : 'completed', code: calls.length === 1 ? 'native_unsupported' : 'task_completed' });
  });
  assert.deepEqual(calls, ['不灭衍生造物', '千年珍珠骏麟']);
});

test('领奖超时安全退场后允许路线，但未知异常、退场失败和取消不允许', async () => {
  const cleanup = {};
  const taskError = new Error('超时未找到征讨之花领奖界面');
  await assert.rejects(runBossTaskWithSafeExit({ runTask: async () => { throw taskError; }, teleportToStatue: async () => {}, logger, cleanupState: cleanup }), (error) => error === taskError);
  assert.equal(cleanup.status, 'succeeded');
  const error = classifyBossTaskError(taskError, bossTask, cleanup);
  assert.equal(error.code, 'reward_ui_timeout');
  const execution = createRunExecution({ task: bossTask, status: 'failed', code: error.code, evidence: error.evidence });
  assert.equal(canContinueRoutesAfterResin(execution), true);
  execution.tasks[0].evidence.cleanup.status = 'failed';
  assert.equal(canContinueRoutesAfterResin(execution), false);
  assert.equal(canContinueRoutesAfterResin(createRunExecution({ task: bossTask, status: 'failed', code: 'external_task_error', evidence: { cleanup: { status: 'succeeded' } } })), false);
  let teleportCalls = 0;
  const cancelled = new Error('The operation was canceled.');
  assert.equal(isCancellationError(cancelled), true);
  await assert.rejects(runBossTaskWithSafeExit({ runTask: async () => { throw cancelled; }, teleportToStatue: async () => { teleportCalls++; }, logger, cleanupState: cleanup }));
  assert.equal(teleportCalls, 0);
  assert.equal(cleanup.status, 'cancelled');
  assert.equal(canContinueRoutesAfterResin(createRunExecution({ task: bossTask, status: 'failed', code: 'cancelled' })), false);
});

test('合成链关联全部阶级；明确跳过的任务和未执行周本不进入收益范围', () => {
  const execution = createRunExecution({ task: { executionType: 'domain', domainName: '荒坠的圣迹', materials: [{ materialId: 'high' }] }, status: 'completed' });
  assert.deepEqual(new Set(collectAttemptedMaterialIds(execution, materials, recipes, Object.keys(materials))), new Set(['low', 'mid', 'high']));
  const skipped = createRunExecution({ task: bossTask, status: 'skipped', code: 'native_unsupported' });
  assert.deepEqual(collectAttemptedMaterialIds(skipped, materials, recipes, Object.keys(materials)), []);
});

test('路线收益不能把没有领奖的 Boss 改成完成；无关周本漏识别不影响收益判断', () => {
  const execution = createRunExecution({ task: bossTask, status: 'unconfirmed', code: 'reward_unconfirmed' });
  execution.routes = [{ name: '植绒草', status: 'unconfirmed', paths: [{ path: '植绒草.json' }], materials: [{ materialId: 'plant' }] }];
  applyRunRewardEvidence(execution, { materials, recipes, trackedMaterialIds: Object.keys(materials), inventoryBefore: { boss: 0, plant: 0, weekly: 0 }, inventoryAfter: { boss: 0, plant: 63, weekly: 0 }, inventoryAfterIssueNames: ['狂人的约束'] });
  assert.deepEqual(execution.trackedRewards, { 植绒草: 63 });
  assert.equal(execution.tasks[0].status, 'unconfirmed');
  assert.equal(execution.inventoryRecognitionFailed, false);
  assert.deepEqual(execution.inventoryBackgroundIssueNames, ['狂人的约束']);
});

test('9月29日回放：Boss 失败但已获得12个花枝，保留失败及真实收益', () => {
  const execution = createRunExecution({ task: bossTask, status: 'failed', code: 'reward_ui_timeout', message: '超时未找到征讨之花领奖界面' });
  applyRunRewardEvidence(execution, { materials, recipes, trackedMaterialIds: Object.keys(materials), inventoryBefore: { boss: 0 }, inventoryAfter: { boss: 12 } });
  assert.equal(execution.status, 'failed');
  assert.equal(execution.tasks[0].status, 'failed');
  assert.deepEqual(execution.trackedRewards, { 焰中不灭花枝: 12 });
  const summary = buildRunSummary({ displayShortages: [] }, materials, { executionEnabled: true, execution });
  assert.match(summary, /任务失败，但已确认部分收益/);
  assert.match(summary, /焰中不灭花枝×12/);
});

test('9月30日回放：原海麟角39→24，无重复累计', () => {
  const execution = createRunExecution({ task: { ...bossTask, bossName: '千年珍珠骏麟', materials: [{ materialId: 'pearl' }] }, status: 'completed', taskRecognizedRewards: { 原海麟角: 15 } });
  applyRunRewardEvidence(execution, { materials, recipes, trackedMaterialIds: Object.keys(materials), inventoryBefore: { pearl: 1 }, inventoryAfter: { pearl: 16 } });
  assert.equal(execution.trackedRewards.原海麟角, 15);
  assert.equal(39 - execution.trackedRewards.原海麟角, 24);
  assert.deepEqual(execution.rewardDiscrepancies, []);
});

test('开始未找到材料时不把结束的既有库存当成收益，提示数量无法确认', () => {
  const execution = createRunExecution({ task: bossTask, status: 'unconfirmed', code: 'reward_unconfirmed' });
  applyRunRewardEvidence(execution, { materials, recipes, trackedMaterialIds: ['boss'], inventoryBefore: { boss: 0 }, inventoryAfter: { boss: 32 }, inventoryBeforeIssueNames: ['焰中不灭花枝'] });
  assert.deepEqual(execution.trackedRewards, {});
  const text = buildRunSummary({ displayShortages: [] }, materials, { executionEnabled: true, execution });
  assert.match(text, /数量无法确认/);
  const pages = buildNotificationMessages(text.repeat(7));
  assert.ok(pages.every((page) => page.length <= 500));
  assert.equal(pages.map((page) => page.replace(/^结束摘要 \d+\/\d+<br>/, '')).join(''), formatEmailNotification(text.repeat(7)));
});

test('周日同一秘境不同奖励组选项分别保留，重复候选仍只尝试一次', async () => {
  const first = { executionType: 'domain', status: 'supported', domainName: '太山府', sundaySelectedValue: '2', day: 0, materials: [] };
  const second = { ...first, sundaySelectedValue: '3' };
  const settings = { domainTeamName: '秘境队' };
  const queue = compileResinExecutionQueue({ plan: { todayQueue: [first, second, second] }, settings,
    policy: compileResinPolicyV2(settings), domainResinPolicy: buildDomainResinPolicy(settings) });
  const calls = [];
  await runBoundedResinQueue(queue.entries, async (entry) => {
    calls.push(entry.task.sundaySelectedValue);
    return createRunExecution({ task: entry.task, status: 'skipped', code: 'native_unsupported' });
  });
  assert.deepEqual(calls, ['2', '3']);
});

test('Boss 成功但退场失败也必须停止后续树脂任务', async () => {
  const cleanup = {};
  const rewards = await runBossTaskWithSafeExit({ runTask: async () => ({ 焰中不灭花枝: 3 }),
    teleportToStatue: async () => { throw new Error('传送失败'); }, logger, cleanupState: cleanup });
  assert.equal(cleanup.status, 'failed');
  const calls = [];
  await runBoundedResinQueue([{ queueId: '1', maxClaims: 1 }, { queueId: '2', maxClaims: 1 }], async (entry) => {
    calls.push(entry.queueId);
    return createRunExecution({ task: bossTask, status: 'completed', taskRecognizedRewards: rewards, evidence: { cleanup } });
  });
  assert.deepEqual(calls, ['1']);
});

test('怪物路线也纳入完整合成系列，未执行或切队失败路线不统计收益', () => {
  const execution = createRunExecution({ status: 'skipped' });
  execution.routes = [{ status: 'unconfirmed', attemptedPaths: ['怪物.json'], materials: [{ materialId: 'high' }] }];
  assert.deepEqual(new Set(collectAttemptedMaterialIds(execution, materials, recipes)), new Set(['low', 'mid', 'high']));
  const record = { name: '怪物', status: 'skipped', stage: 'party', materials: [{ materialId: 'low', name: materials.low.name }] };
  const result = applyFinalRouteInventoryGains([record], { low: 0 }, { low: 8 });
  assert.equal(result[0].status, 'skipped');
  assert.equal(result[0].gained[materials.low.name], 0);
});

test('未执行圣遗物与其他材料的库存变化不混入培养收益', () => {
  const execution = createRunExecution({ task: { executionType: 'artifactDomain', domainName: '月童的库藏' },
    status: 'completed', taskRecognizedRewards: { 焰中不灭花枝: 12, 摩拉: 5000 } });
  applyRunRewardEvidence(execution, { materials, trackedMaterialIds: Object.keys(materials), inventoryBefore: { boss: 0 }, inventoryAfter: { boss: 12 } });
  assert.deepEqual(execution.trackedRewards, {});
  assert.equal(execution.tasks[0].status, 'completed');
});

test('失败 Boss 暂不估算自动完成，其余秘境保留可估算部分', () => {
  const plan = { displayShortages: [{ materialId: 'boss', shortage: 8 }, { materialId: 'low', shortage: 22 }],
    execution: createRunExecution({ task: bossTask, status: 'failed', code: 'reward_ui_timeout' }) };
  const estimateMaterials = { ...materials, low: { ...materials.low, openDays: [0, 1, 4] } };
  const estimate = buildCompletionEstimate({ plan, materials: estimateMaterials, today: 1 });
  assert.ok(Number.isFinite(estimate.days));
  assert.ok(estimate.details.every((item) => item.sourceType !== 'boss'));
  assert.match(estimate.reason, /需先处理/);
  const summary = buildRunSummary(plan, estimateMaterials, { executionEnabled: true, execution: plan.execution,
    estimateDays: estimate.days, estimateReason: estimate.reason, estimateDetails: estimate.details });
  assert.match(summary, /秘境预计：/);
  assert.doesNotMatch(summary, /Boss预计：/);
});

test('生成数据保留版本兼容记录和新版地方特产来源，不改已有用户设置', () => {
  const readData = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url)));
  const catalog = readData('bettergi-boss-catalog.json');
  validateBossCatalogCompatibility(catalog);
  assert.deepEqual(catalog.compatibility.游雪的护刃.unsupportedVersions, ['0.66.0']);
  assert.deepEqual(readData('materials.json')['113092'].unsupportedVersions, ['0.66.0']);
  for (const id of ['101275', '101277']) assert.equal(readData('source-candidates.json')[id].type, 'localSpecialty');
});

test('仅路线运行确认增长时，邮件不写成任务未完成；路线未知失败则停止游戏动作', () => {
  const execution = createRunExecution({ status: 'skipped', code: 'no_candidate' });
  execution.routes = [{ name: '植绒草', status: 'unconfirmed', paths: [{ path: '采集.json' }], materials: [{ materialId: 'plant', name: '植绒草' }] }];
  applyRunRewardEvidence(execution, { materials, trackedMaterialIds: ['plant'], inventoryBefore: { plant: 0 }, inventoryAfter: { plant: 7 } });
  execution.routes = applyFinalRouteInventoryGains(execution.routes, { plant: 0 }, { plant: 7 });
  assert.match(buildRunSummary({ displayShortages: [] }, materials, { executionEnabled: true, execution }), /已确认路线材料收益/);
  execution.routes[0].status = 'failed';
  execution.routes[0].stage = 'task';
  assert.equal(canContinueRoutesAfterResin(execution), false);
});
