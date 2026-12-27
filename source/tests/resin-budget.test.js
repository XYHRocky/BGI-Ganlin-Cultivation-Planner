import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyDomainResinPolicyToParam, buildDomainResinPolicy, limitDomainResinPolicyByPoints } from '../core/resin.js';
import { compileResinPolicyV2, formatResinPolicyPreview } from '../core/resin-policy-v2.js';
import { buildResinQueueRecord, compileResinExecutionQueue, formatResinExecutionLimit, runBoundedResinQueue } from '../core/resin-queue.js';
import { buildRunRecord } from '../core/history.js';
import { createRunExecution } from '../core/execution-outcome.js';

const names = ['世界 Boss', '限时培养秘境', '普通培养秘境', '圣遗物填充'];
const settings = { bossExecutionEnabled: true, bossTeamName: '首领队', domainTeamName: '秘境队',
  artifactDomainEnabled: true, artifactTeamName: '圣遗物队' };
const tasks = [
  { executionType: 'boss', bossName: '急冻树', status: 'supported', materials: [{ materialId: 'boss', shortage: 30 }] },
  { executionType: 'domain', domainName: '太山府', day: 1, limited: true, status: 'supported' },
  { executionType: 'domain', domainName: '塞西莉亚苗圃', day: 1, limited: false, status: 'supported' },
  { executionType: 'artifactDomain', domainName: '月童的库藏', status: 'supported' },
];
function pointSettings(overrides = {}) {
  return { ...settings, resinRuleMode: '按顺序刷多类',
    ...Object.fromEntries(names.map((name, i) => [`resinTaskPriority${i + 1}`, `${name}｜最多 ${i === 0 ? 80 : 100} 点`])),
    ...overrides };
}
function queue(overrides = {}) {
  const raw = pointSettings(overrides);
  return compileResinExecutionQueue({ plan: { todayQueue: tasks }, settings: raw,
    policy: compileResinPolicyV2(raw), domainResinPolicy: buildDomainResinPolicy(raw) });
}
const allocatedPoints = (p) => p.originalResin20UseCount * 20 + p.originalResin40UseCount * 40
  + p.condensedResinUseCount * 60 + p.transientResinUseCount * 60 + p.fragileResinUseCount * 60;

test('有限预算只接受点数，不把旧次数静默换算成新预算', () => {
  assert.throws(() => compileResinPolicyV2(pointSettings({ resinTaskPriority2: '限时培养秘境｜2 次' })), /树脂上限/);
  const policy = compileResinPolicyV2(pointSettings());
  assert.deepEqual(policy.taskLimits.boss, { maxResin: 80 });
  assert.deepEqual(policy.taskLimits.limitedDomain, { maxResin: 100 });
  assert.deepEqual(policy.taskLimits.domain, { maxResin: 100 });
  const preview = formatResinPolicyPreview(policy);
  assert.match(preview.order, /世界 Boss（最多 80 点）/);
  assert.match(preview.order, /限时培养秘境（最多 100 点）/);
  assert.equal(Object.isFrozen(policy.taskLimits.domain), true);
});

test('点数必须明确单位，拒绝零数、负数、小数、非整数倍和过大额度', () => {
  for (const value of ['0 点', '-20 点', '20.5 点', '30 点', '60020 点', '20 点数', 'NaN 点']) {
    assert.throws(() => compileResinPolicyV2(pointSettings({ resinTaskPriority2: `限时培养秘境｜${value}` })), /上限/);
  }
  for (const value of ['20 点', '60 点', '100 点']) {
    assert.throws(() => compileResinPolicyV2(pointSettings({ resinTaskPriority1: `世界 Boss｜${value}` })), /40点整数倍/);
  }
  for (const value of ['20 点', '最多20点', '最多 60000 点']) {
    assert.ok(compileResinPolicyV2(pointSettings({ resinTaskPriority2: `限时培养秘境｜${value}` })).taskLimits.limitedDomain.maxResin > 0);
  }
});

for (const [points, condensed, original40, original20] of [
  [20, 0, 0, 1], [40, 0, 1, 0], [60, 1, 0, 0], [80, 1, 0, 1],
  [100, 1, 1, 0], [120, 2, 0, 0], [180, 3, 0, 0], [200, 3, 0, 1],
]) {
  test(`${points}点按浓缩60、原粹40或20分配，不重复给每种树脂完整预算`, () => {
    const p = limitDomainResinPolicyByPoints(buildDomainResinPolicy({}), points);
    assert.equal(p.condensedResinUseCount, condensed);
    assert.equal(p.originalResin40UseCount, original40);
    assert.equal(p.originalResin20UseCount, original20);
    assert.equal(p.originalResinUseCount, 0);
    assert.equal(p.transientResinUseCount + p.fragileResinUseCount, 0);
    assert.equal(allocatedPoints(p), points);
    assert.equal(p.resinBudget.plannedResin, points);
    assert.equal(p.resinBudget.maxResin, points);
    assert.equal(p.maxClaims, condensed + original40 + original20);
  });
}

test('仅原粹100点拆为40点两次和20点一次，清除继承的普通次数', () => {
  const p = limitDomainResinPolicyByPoints(buildDomainResinPolicy({ domainUseCondensedResin: false }), 100);
  assert.deepEqual(p.priority, ['原粹树脂']);
  assert.equal(p.originalResin40UseCount, 2);
  assert.equal(p.originalResin20UseCount, 1);
  assert.equal(p.originalResinUseCount, 0);
  assert.equal(p.condensedResinUseCount, 0);
});

test('仅浓缩80点最多一个，不进位或偷偷启用原粹；不足60点提前拒绝', () => {
  const base = buildDomainResinPolicy({ domainUseOriginalResin: false });
  const p = limitDomainResinPolicyByPoints(base, 80);
  assert.equal(p.condensedResinUseCount, 1);
  assert.equal(allocatedPoints(p), 60);
  assert.equal(p.resinBudget.unallocatedResin, 20);
  assert.equal(p.originalResin20UseCount + p.originalResin40UseCount, 0);
  assert.throws(() => limitDomainResinPolicyByPoints(base, 40), /增加上限或允许使用原粹/);
});

test('须臾和脆弱仅在次数已授权时折算60点；优先级文字不能单独授权', () => {
  for (const type of ['Transient', 'Fragile']) {
    const p = limitDomainResinPolicyByPoints(buildDomainResinPolicy({ domainUseCondensedResin: false,
      domainUseOriginalResin: false, [`domainUse${type}Resin`]: true }), 120);
    assert.equal(p[`${type.toLowerCase()}ResinUseCount`], 2);
    assert.equal(allocatedPoints(p), 120);
  }
  const base = buildDomainResinPolicy({});
  assert.throws(() => limitDomainResinPolicyByPoints({ ...base, priority: ['脆弱树脂'] }, 60), /无法执行/);
  assert.throws(() => limitDomainResinPolicyByPoints({ ...base, priority: ['原石'] }, 60), /未知/);
});

test('预算编译不修改基础策略，重复优先项不重复分配', () => {
  const base = buildDomainResinPolicy({});
  const snapshot = JSON.stringify(base);
  const p = limitDomainResinPolicyByPoints({ ...base, priority: ['浓缩树脂', '浓缩树脂', '原粹树脂'] }, 100);
  assert.equal(allocatedPoints(p), 100);
  assert.equal(JSON.stringify(base), snapshot);
});

test('遍历全部允许树脂组合和常用预算，总配置点数绝不超过上限', () => {
  for (let mask = 0; mask < 16; mask++) {
    const raw = { domainUseCondensedResin: Boolean(mask & 1), domainUseOriginalResin: Boolean(mask & 2),
      domainUseTransientResin: Boolean(mask & 4), domainUseFragileResin: Boolean(mask & 8) };
    const base = buildDomainResinPolicy(raw);
    for (let points = 20; points <= 600; points += 20) {
      if (!mask || points < 60 && !(mask & 2)) {
        assert.throws(() => limitDomainResinPolicyByPoints(base, points));
        continue;
      }
      const p = limitDomainResinPolicyByPoints(base, points);
      assert.ok(allocatedPoints(p) <= points);
      assert.equal(allocatedPoints(p), p.resinBudget.plannedResin);
      assert.equal(p.resinBudget.plannedResin + p.resinBudget.unallocatedResin, points);
      for (const [enabled, field] of [[mask & 1, 'condensedResinUseCount'], [mask & 4, 'transientResinUseCount'], [mask & 8, 'fragileResinUseCount']]) {
        if (!enabled) assert.equal(p[field], 0);
      }
      if (!(mask & 2)) assert.equal(p.originalResin40UseCount + p.originalResin20UseCount, 0);
    }
  }
});

test('新预算写入原生20和40参数，并清零宿主继承的其他次数', () => {
  const priority = [];
  const param = { OriginalResinUseCount: 9999, OriginalResin20UseCount: 8, OriginalResin40UseCount: 9,
    CondensedResinUseCount: 9999, TransientResinUseCount: 99, FragileResinUseCount: 99,
    ResinPriorityList: { Clear() { priority.length = 0; }, Add(value) { priority.push(value); } } };
  applyDomainResinPolicyToParam(param, limitDomainResinPolicyByPoints(buildDomainResinPolicy({}), 100));
  assert.equal(param.SpecifyResinUse, true);
  assert.equal(param.CondensedResinUseCount, 1);
  assert.equal(param.OriginalResin40UseCount, 1);
  assert.equal(param.OriginalResin20UseCount, 0);
  assert.equal(param.OriginalResinUseCount + param.TransientResinUseCount + param.FragileResinUseCount, 0);
  assert.deepEqual(priority, ['浓缩树脂', '原粹树脂']);
});

test('Boss点数转为40点次数，再受缺口限制；不受秘境树脂开关影响', () => {
  const entries = queue({ domainUseOriginalResin: false }).entries;
  const boss = entries[0];
  assert.equal(boss.config.runCount, 2);
  assert.equal(boss.maxResin, 80);
  assert.equal(boss.resinBudget.plannedResin, 80);
  const small = { ...tasks[0], materials: [{ materialId: 'boss', shortage: 3 }] };
  const raw = pointSettings();
  const entry = compileResinExecutionQueue({ plan: { todayQueue: [small] }, settings: raw,
    policy: compileResinPolicyV2(raw), domainResinPolicy: buildDomainResinPolicy(raw) }).entries[0];
  assert.equal(entry.maxClaims, 1);
  assert.equal(entry.resinBudget.plannedResin, 40);
  assert.equal(entry.resinBudget.unallocatedResin, 40);
});

test('即使外部传入未经设置解析的策略，非法Boss预算也不会变成无限次数', () => {
  const raw = pointSettings();
  const policy = compileResinPolicyV2(raw);
  assert.throws(() => compileResinExecutionQueue({ plan: { todayQueue: [tasks[0]] }, settings: raw,
    policy: { ...policy, taskLimits: { ...policy.taskLimits, boss: { maxClaims: null, maxResin: 20 } } },
    domainResinPolicy: buildDomainResinPolicy(raw) }), /40点整数倍/);
});

test('单次培养和圣遗物仍为20原粹，Boss单次仍为40原粹', () => {
  const entries = queue({ domainTestSingleRun: true, artifactTestSingleRun: true, bossTestSingleRun: true }).entries;
  for (const entry of entries.slice(1)) {
    assert.equal(entry.maxClaims, 1);
    assert.equal(entry.maxResin, 20);
    assert.equal(allocatedPoints(entry.config.resinPolicy), 20);
  }
  assert.equal(entries[0].maxResin, 40);
  assert.equal(entries[0].maxClaims, 1);
});

test('点数队列有限任务完成后可继续，无上限、失败或未确认仍停止', async () => {
  const entries = queue().entries;
  for (const terminal of ['completed', 'unconfirmed', 'failed']) {
    const called = [];
    await runBoundedResinQueue(entries, async entry => {
      called.push(entry.category);
      return createRunExecution({ task: entry.task, status: terminal, code: 'test_result' });
    });
    assert.equal(called.length, terminal === 'completed' ? 4 : 1);
  }
  const called = [];
  await runBoundedResinQueue(queue({ resinTaskPriority2: '限时培养秘境｜用完可用树脂' }).entries, async entry => {
    called.push(entry.category);
    return createRunExecution({ task: entry.task, status: 'completed', code: 'test_result' });
  });
  assert.deepEqual(called, ['boss', 'limitedDomain']);
});

test('不支持候选只替补一次，替补仍继承同一项点数上限', async () => {
  const raw = pointSettings();
  const other = { ...tasks[1], domainName: '忘却之峡' };
  const { entries } = compileResinExecutionQueue({ plan: { todayQueue: [tasks[1], other] }, settings: raw,
    policy: compileResinPolicyV2(raw), domainResinPolicy: buildDomainResinPolicy(raw) });
  const called = [];
  await runBoundedResinQueue(entries, async entry => {
    called.push(entry.task.domainName);
    assert.equal(entry.maxResin, 100);
    assert.equal(allocatedPoints(entry.config.resinPolicy), 100);
    return createRunExecution({ task: entry.task, status: called.length === 1 ? 'skipped' : 'completed',
      code: called.length === 1 ? 'native_unsupported' : 'task_completed' });
  });
  assert.deepEqual(called, ['太山府', '忘却之峡']);
});

test('计划与历史标记预分配而非已消耗，旧记录仍可缺省预算', () => {
  const entry = queue().entries[1];
  const record = buildResinQueueRecord(entry);
  assert.equal(record.maxResin, 100);
  assert.equal(record.resinBudget.plannedResin, 100);
  assert.equal(record.usedResin, undefined);
  assert.match(formatResinExecutionLimit(entry), /上限100点.*预分配浓缩×1＋40点原粹×1.*未使用额度不转移/);
  const execution = createRunExecution({ task: entry.task, status: 'unconfirmed', code: 'reward_unconfirmed',
    evidence: { maxResin: entry.maxResin, resinBudget: entry.resinBudget } });
  const history = buildRunRecord({ plan: { displayShortages: [] }, execution });
  assert.equal(history.execution.tasks[0].evidence.resinBudget.plannedResin, 100);
  assert.equal(history.execution.tasks[0].evidence.usedResin, undefined);
  assert.doesNotThrow(() => buildRunRecord({ plan: { displayShortages: [] },
    execution: { status: 'skipped', reason: '旧记录' } }));
});

test('不完整的旧分离预算不再执行，要求选择完整任务与点数', () => {
  assert.throws(() => queue({ resinTaskPriority2: '限时培养秘境', limitedDomainMaxClaims: '2' }), /树脂上限/);
});

test('四个设置槽只展示点数及用完可用树脂，默认推荐模式不改变', () => {
  const schema = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
  const raw = Object.fromEntries(schema.filter(i => i.default !== undefined).map(i => [i.name, i.default]));
  assert.equal(compileResinPolicyV2(raw).mode, 'single');
  const policy = compileResinPolicyV2({ ...raw, resinRuleMode: '按顺序刷多类' });
  assert.equal(policy.taskLimits.boss.maxResin, 40);
  assert.equal(policy.taskLimits.limitedDomain.maxResin, 60);
  assert.equal(policy.taskLimits.domain.maxResin, 60);
  assert.equal(policy.taskLimits.artifactDomain.maxResin, null);
  for (let i = 1; i <= 4; i++) {
    const field = schema.find(item => item.name === `resinTaskPriority${i}`);
    assert.ok(Object.values(field.cascadeOptions).flat().includes(field.default));
    assert.match(field.label, /任务与树脂上限/);
    assert.equal(field.cascadeOptions['旧次数配置（兼容）'], undefined);
    for (const [task, choices] of Object.entries(field.cascadeOptions)) {
      for (const value of choices) {
        const otherNames = names.filter(n => n !== task);
        const settings = { resinRuleMode: '按顺序刷多类', resinTaskPriority1: value,
          ...Object.fromEntries(otherNames.map((n, k) => [`resinTaskPriority${k + 2}`, `${n}｜用完可用树脂`])) };
        assert.doesNotThrow(() => compileResinPolicyV2(settings));
      }
    }
  }
});
