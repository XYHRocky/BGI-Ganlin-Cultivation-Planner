import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBossExecutionConfig } from '../core/boss-executor.js';
import { compileResinExecutionQueue } from '../core/resin-queue.js';
import { compileResinPolicyV2 } from '../core/resin-policy-v2.js';
import { buildDomainResinPolicy } from '../core/resin.js';

const settings = { bossExecutionEnabled: true, bossTeamName: 'Boss队' };
const task = { executionType: 'boss', bossName: '超重型陆巡舰·机动战垒', status: 'supported',
  materials: [{ materialId: '113080', materialName: '循环式军用月矩核心', shortage: 3 }] };

test('Boss按世界9保底限次：10-16只缺3个核心时最多领奖一次', () => {
  for (const [shortage, expected] of [[1, 1], [3, 1], [4, 2], [19, 7], [20, 7]]) {
    const config = buildBossExecutionConfig({ ...task, materials: [{ ...task.materials[0], shortage }] }, settings);
    assert.equal(config.runCount, expected);
    assert.equal(config.specifyRunCount, true);
  }
});

test('Boss缺口上限、用户更小上限和单次开关取最小值，不影响队伍策略', () => {
  assert.equal(buildBossExecutionConfig(task, settings, 5).runCount, 1);
  const more = { ...task, materials: [{ ...task.materials[0], shortage: 20 }] };
  assert.equal(buildBossExecutionConfig(more, settings, 2).runCount, 2);
  const single = buildBossExecutionConfig(more, { ...settings, bossTestSingleRun: true,
    bossOverrides: { [task.bossName]: { partyName: '专属队', strategyName: '专属策略' } } }, 2);
  assert.equal(single.runCount, 1);
  assert.equal(single.partyName, '专属队');
  assert.equal(single.strategyName, '专属策略');
});

test('同Boss多目标取最大领奖次数，不把同时掉落的材料次数相加', () => {
  const config = buildBossExecutionConfig({ ...task, materials: [
    { materialId: 'a', shortage: 3 }, { materialId: 'b', shortage: 7 },
  ] }, settings);
  assert.equal(config.runCount, 3);
});

test('Boss缺口未知或异常时在编译阶段拒绝，不回退为用尽树脂', () => {
  for (const shortage of [undefined, NaN, Infinity, -1, 0, 1.5]) {
    assert.throws(() => buildBossExecutionConfig({ ...task,
      materials: [{ ...task.materials[0], shortage }] }, settings), /材料缺口无效/);
  }
});

test('Boss队列与原生参数的次数一致，缺口限制不改变其他树脂类别授权', () => {
  const result = compileResinExecutionQueue({ plan: { todayQueue: [task] }, settings,
    policy: compileResinPolicyV2(settings), domainResinPolicy: buildDomainResinPolicy(settings) });
  assert.equal(result.entries[0].maxClaims, 1);
  assert.equal(result.entries[0].config.runCount, 1);
});
