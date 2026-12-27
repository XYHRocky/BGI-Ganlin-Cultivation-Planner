import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expandTargets, validateCalculationTargets } from '../core/requirements.js';
import { buildRunSummary, buildNotificationMessages, formatEmailNotification } from '../core/report.js';
import { createPlan } from '../core/planner.js';
import { applyRunRewardEvidence } from '../core/task-evidence.js';
import { buildRunRecord } from '../core/history.js';
import { readRulebook } from '../core/rulebook.js';

const rules = readRulebook(JSON.parse(readFileSync(new URL('../data/rulebook.json', import.meta.url))));
const materials = { plant: { name: '植绒草', status: 'supported', executionType: 'gathering' },
  low: { name: '低阶书', status: 'supported', executionType: 'domain', domainName: '书本秘境' },
  high: { name: '高阶书', status: 'supported', executionType: 'domain', domainName: '书本秘境' },
  weekly: { name: '周本材料', status: 'manual', executionType: 'weeklyBoss' } };
const recipes = { high: { inputs: [{ id: 'low', count: 3 }], resultCount: 1 } };

test('真实规则库有银釭90级成本，银剑上限70；不自动替换OCR返回的名称', () => {
  assert.equal(rules.weapons['银釭'].rarity, 4);
  assert.equal(rules.weapons['银剑'].rarity, 2);
  assert.ok(expandTargets([{ kind: 'weapon', name: '银釭', level: { current: 60, target: 90 } }], rules)[0].requirements.length > 0);
  assert.ok(expandTargets([{ kind: 'weapon', name: '银剑', level: { current: 60, target: 70 } }], rules)[0].requirements.length > 0);
  for (const level of [{ current: 60, target: 90 }, { current: 60, target: 70, targetAscended: true },
    { current: 70, target: 70, currentAscended: true }, { current: 60, target: 70, currentLimit: 80 }]) {
    assert.throws(() => expandTargets([{ kind: 'weapon', name: '银剑', level }], rules), /最高70级/);
  }
});

test('单个目标成本缺失原子失败，不混入部分需求；其他目标仍完整保留', () => {
  const broken = structuredClone(rules);
  delete broken.weapons['银釭'].ascensionCosts.ascend5;
  const targets = [
    { kind: 'weapon', name: '银釭', level: { current: 60, target: 90 } },
    { kind: 'character', name: '申鹤', level: { current: 60, target: 90 } },
  ];
  const result = validateCalculationTargets(targets, broken);
  assert.deepEqual(result.targets, [targets[1]]);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0].message, /ascend5/);
  assert.deepEqual(expandTargets(result.targets, broken), expandTargets([targets[1]], rules));
});

function summarizePlant(afterCount, { afterUnknown = false } = {}) {
  const execution = { status: 'completed', tasks: [], taskRecognizedRewards: {},
    routes: [{ name: '植绒草', status: 'completed', paths: ['plant.json'], materials: [{ materialId: 'plant' }] }] };
  const inventory = applyRunRewardEvidence(execution, { materials, trackedMaterialIds: ['plant'],
    inventoryBefore: { plant: 0 }, inventoryAfter: { plant: afterCount },
    inventoryBeforeIssueNames: ['植绒草'], inventoryAfterIssueNames: afterUnknown ? ['植绒草'] : [] });
  const plan = { requirements: { plant: 105 }, displayShortages: [{ materialId: 'plant', shortage: Math.max(0, 105 - inventory.plant) }] };
  return { execution, plan, text: buildRunSummary(plan, materials, { executionEnabled: true, execution, recipes }) };
}

test('10月11日回放：开始未知、结束215可确认已足够，但不能报获得215', () => {
  const { text, execution, plan } = summarizePlant(215);
  assert.match(text, /植绒草：已足够；开始识别失败，本次增长未知/);
  assert.deepEqual(execution.trackedRewards, {});
  assert.doesNotMatch(text, /植绒草×215|请先更新当前等级/);
  const record = buildRunRecord({ plan, execution, inventoryBefore: {}, inventoryAfter: {} });
  assert.deepEqual(record.execution.inventoryBeforeIssueNames, ['植绒草']);
  assert.deepEqual(record.execution.inventoryAfterIssueNames, []);
});

test('结束可信但不足时显示剩余缺口；结束未知不把旧库存当作精确缺口', () => {
  assert.match(summarizePlant(80).text, /植绒草：还缺×25；开始识别失败，本次增长未知/);
  const unknown = summarizePlant(215, { afterUnknown: true }).text;
  assert.match(unknown, /植绒草：缺口未确认/);
  assert.doesNotMatch(unknown, /植绒草：已足够|仍缺材料\n• 无/);
});

test('合成链进度沿用实际折算：低阶库存足够时不宣称高阶仍缺，任一阶未知则不估算', () => {
  const targets = [{ requirements: [{ materialId: 'high', count: 3 }] }];
  const plan = createPlan({ targets, materials, recipes, rulebook: {}, inventory: { low: 7, high: 1 }, today: 1 });
  const execution = { status: 'completed', inventoryChecked: true, inventoryAfterIssueNames: [],
    inventoryUnrecognizedNames: ['高阶书'], inventoryGainIssues: [{ name: '高阶书', beforeUnknown: true }],
    inventoryObservedAfter: { low: 7, high: 1 } };
  assert.match(buildRunSummary(plan, materials, { execution, recipes }), /高阶书：已足够；开始识别失败/);
  const unknown = buildRunSummary(plan, materials, { execution: { ...execution, inventoryAfterIssueNames: ['低阶书'] }, recipes,
    estimateDays: 2, estimateDetails: [{ sourceType: 'domain', materialNames: ['高阶书'], estimatedDays: 2 }] });
  assert.match(unknown, /高阶书：缺口未确认/);
  assert.match(unknown, /库存未确认，暂不估算/);
  assert.doesNotMatch(unknown, /秘境预计/);
  const lowProgress = buildRunSummary(plan, materials, { execution: { ...execution,
    inventoryUnrecognizedNames: ['低阶书'], inventoryGainIssues: [{ name: '低阶书', beforeUnknown: true }] }, recipes });
  assert.match(lowProgress, /低阶书：已足够；开始识别失败/);
});

test('结束周本材料未找到只影响周本缺口，不污染路线收益或输出长扫描警告', () => {
  const execution = { status: 'completed', tasks: [], taskRecognizedRewards: {},
    routes: [{ name: '植绒草', status: 'completed', paths: ['plant.json'], materials: [{ materialId: 'plant' }] }],
    warnings: [{ code: 'inventory_scan_failed', message: '结束背包未能确认部分库存；未参与本次刷取的材料不影响收益判断' }] };
  applyRunRewardEvidence(execution, { materials, trackedMaterialIds: ['plant', 'weekly'],
    inventoryBefore: { plant: 10, weekly: 0 }, inventoryAfter: { plant: 20, weekly: 0 }, inventoryAfterIssueNames: ['周本材料'] });
  const text = buildRunSummary({ requirements: { plant: 105, weekly: 2 },
    displayShortages: [{ materialId: 'plant', shortage: 85 }, { materialId: 'weekly', shortage: 2 }],
    manualItems: [{ materialId: 'weekly', shortage: 2, material: materials.weekly }] }, materials, { executionEnabled: true, execution });
  assert.match(text, /已确认路线材料收益/);
  assert.match(text, /周本需手动获取\n• 周本材料：缺口未确认/);
  assert.doesNotMatch(text, /结束背包未能|周本材料×2|部分路线未确认/);
});

test('邮件移除重复规则和状态；Boss预计简写、候选只列Boss名，分封无损', () => {
  const execution = { status: 'unconfirmed', task: { executionType: 'boss', bossName: '陆巡舰' },
    warnings: [{ code: 'inventory_history_conflict', targetName: '植绒草', message: '历史库存148，请先更新当前等级' }] };
  const text = buildRunSummary({ todayQueue: [{ executionType: 'boss', bossName: '陆巡舰', materials: [{ materialName: '核心', shortage: 19 }] }],
    displayShortages: [{ materialId: 'plant', shortage: 25 }] }, materials, { executionEnabled: true, execution,
    estimateDays: 1, estimateReason: '无法估算全部', estimateDetails: [{ sourceType: 'boss', requiredOpenDays: 2,
      estimatedClaims: 7, estimatedResin: 280 }] });
  assert.match(text, /本次结果：未确认获得目标材料/);
  assert.match(text, /Boss预计：约2天，7次／280树脂/);
  assert.match(text, /今日可刷\n• 陆巡舰/);
  assert.doesNotMatch(text, /调度规则|任务结果未确认|（未确认）|可估算部分|历史库存148|核心|请先更新当前等级/);
  const long = text + Array.from({ length: 50 }, (_, index) => `\n• 完整材料${index}×${index}`).join('');
  const pages = buildNotificationMessages(long);
  assert.ok(pages.every((page) => page.length <= 500));
  assert.equal(pages.map((page) => page.replace(/^结束摘要 \d+\/\d+<br>/, '')).join(''), formatEmailNotification(long));
});

test('多项任务不能用采集收益掩盖未确认Boss，也不重复给任务名称加括号', () => {
  const text = buildRunSummary({}, materials, { executionEnabled: true, execution: {
    status: 'completed', code: 'reward_confirmed', task: { executionType: 'boss', bossName: '陆巡舰' },
    tasks: [{ taskType: 'boss', targetName: '陆巡舰', status: 'unconfirmed' }],
    routes: [{ name: '植绒草', status: 'completed' }], trackedRewards: { 植绒草: 10 }, inventoryChecked: true, appliedGains: true,
  } });
  assert.match(text, /陆巡舰：未确认获得目标材料/);
  assert.match(text, /确认收益\n• 植绒草×10/);
  assert.doesNotMatch(text, /陆巡舰（未确认）/);
});
