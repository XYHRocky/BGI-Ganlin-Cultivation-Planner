import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRunRewardEvidence } from '../core/task-evidence.js';
import { buildRunSummary, formatInventoryGainIssues, buildNotificationMessages, formatEmailNotification } from '../core/report.js';
import { buildRunRecord } from '../core/history.js';

const materials = { low: { name: '幻造萤屑' }, mid: { name: '幻造裂晶' }, weekly: { name: '亵渎的新芽' } };
function run(options = {}) {
  const execution = {
    status: 'completed', tasks: [], warnings: [],
    routes: [{ name: '怪物材料', status: 'completed', paths: ['路线.json'], materials: [{ materialId: 'low' }, { materialId: 'mid' }] }],
    taskRecognizedRewards: options.taskRecognizedRewards ?? {},
  };
  applyRunRewardEvidence(execution, {
    materials, trackedMaterialIds: Object.keys(materials),
    inventoryBefore: { low: 0, mid: 20, weekly: 0 },
    inventoryAfter: { low: 111, mid: 47, weekly: 0 },
    inventoryBeforeIssueNames: ['幻造萤屑'], inventoryAfterIssueNames: ['亵渎的新芽'], ...options,
  });
  return execution;
}

test('10月2日路线回放：中阶增长27，低阶结束111但开始未知，邮件不能漏掉提醒', () => {
  const execution = run();
  assert.deepEqual(execution.trackedRewards, { 幻造裂晶: 27 });
  const mail = buildRunSummary({}, materials, { executionEnabled: true, execution });
  assert.match(mail, /已确认部分路线收益/);
  assert.match(mail, /幻造裂晶×27/);
  assert.match(mail, /幻造萤屑：剩余缺口未确认；开始识别失败，本次增长未知/);
  assert.doesNotMatch(mail, /幻造萤屑×111|亵渎的新芽：/);
  assert.equal(execution.inventoryObservedAfter.low, 111);
});

test('结束未知、异常下降与开始未知分别保留，不归咎于OCR或图标模型', () => {
  const execution = run({ inventoryBeforeIssueNames: [],
    inventoryAfterIssueNames: ['幻造萤屑', '幻造裂晶'], inventoryAfterDecreasedNames: ['幻造裂晶'] });
  assert.deepEqual(formatInventoryGainIssues(execution), [
    '幻造萤屑：结束数量未确认，本次增长无法确认',
    '幻造裂晶：结束数量异常下降，本次增长无法确认',
  ]);
  const both = run({ inventoryAfterIssueNames: ['幻造萤屑'] });
  assert.match(formatInventoryGainIssues(both)[0], /开始数量未知、结束数量未确认/);
});

test('任务奖励兜底与其他未知材料并存时，每项提醒独立，不被成功收益遮住', () => {
  const execution = run({ inventoryBeforeIssueNames: ['幻造萤屑', '幻造裂晶'], taskRecognizedRewards: { 幻造萤屑: 10 } });
  const mail = buildRunSummary({}, materials, { executionEnabled: true, execution });
  assert.match(mail, /幻造萤屑×10/);
  assert.match(mail, /幻造萤屑：剩余缺口未确认；开始识别失败，增长已由奖励确认/);
  assert.match(mail, /幻造裂晶：剩余缺口未确认；开始识别失败，本次增长未知/);
});

test('旧历史只有材料名称仍能提示，正常收益不增加提醒，详细原因保存到历史', () => {
  assert.deepEqual(formatInventoryGainIssues({ inventoryUnrecognizedNames: ['材料'] }), ['材料：前后数量不可信，本次增长无法确认']);
  const execution = run();
  const record = buildRunRecord({ executionEnabled: true, plan: {}, inventoryBefore: {}, inventoryAfter: {}, execution });
  assert.deepEqual(record.execution.inventoryGainIssues, execution.inventoryGainIssues);
  const normal = run({ inventoryBeforeIssueNames: [], inventoryAfterIssueNames: [] });
  assert.doesNotMatch(buildRunSummary({}, materials, { executionEnabled: true, execution: normal }), /收益识别提醒/);
});

test('新增提醒参与原有邮件分封，全部材料与原因完整且每封不超过500字符', () => {
  const execution = run();
  execution.inventoryUnrecognizedNames = Array.from({ length: 50 }, (_, index) => `测试材料${index}`);
  const mail = buildRunSummary({}, materials, { executionEnabled: true, execution });
  const pages = buildNotificationMessages(mail);
  assert.ok(pages.length > 1);
  assert.ok(pages.every((page) => page.length <= 500));
  assert.equal(pages.map((page) => page.replace(/^结束摘要 \d+\/\d+<br>/, '')).join(''), formatEmailNotification(mail));
});
