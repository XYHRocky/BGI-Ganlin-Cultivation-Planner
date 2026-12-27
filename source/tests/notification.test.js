import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNotificationMessages, formatEmailNotification, sendNotificationPages } from '../core/report.js';

function restoreContent(messages, label = '结束摘要') {
  return messages.map((message) => message.replace(new RegExp(`^${label} \\d+/\\d+<br>`), '')).join('');
}

test('短摘要只发一封，不额外编号', () => {
  const text = '确认收益\n• 「荣光」的哲学×2\n仍缺材料\n• 金蕨×89';
  assert.deepEqual(buildNotificationMessages(text), [formatEmailNotification(text)]);
});

test('长摘要分封后内容可完整还原，材料行、特殊字符与编号均完整', () => {
  const rows = Array.from({ length: 60 }, (_, index) => `• 材料${index}<甲&乙>🙂×${index + 1}`);
  const text = `确认收益\n${rows.join('\n')}\n预计完成：约3天`;
  const messages = buildNotificationMessages(text);
  assert.ok(messages.length > 1);
  assert.equal(restoreContent(messages), formatEmailNotification(text));
  messages.forEach((message, index) => {
    assert.ok(message.startsWith(`结束摘要 ${index + 1}/${messages.length}<br>`));
    assert.ok(message.length <= 500);
  });
  for (const row of rows) assert.ok(messages.some((message) => message.includes(formatEmailNotification(row))));
});

test('超长单行和两位数分封仍完整保留 HTML 实体及中文字符', () => {
  const text = `失败原因：${'识别<失败>&🙂'.repeat(100)}`;
  const messages = buildNotificationMessages(text, { limit: 100, label: '失败摘要' });
  assert.ok(messages.length >= 10);
  assert.equal(restoreContent(messages, '失败摘要'), formatEmailNotification(text));
  assert.ok(messages.every((message) => message.length <= 100));
  assert.ok(messages.every((message) => !/[\uD800-\uDBFF]$/.test(message)));
});

test('超过五封的结束邮件按 BetterGI 每分钟上限等待后继续发送', async () => {
  const messages = Array.from({ length: 7 }, (_, index) => `结束摘要 ${index + 1}/7`);
  const events = [];
  await sendNotificationPages(messages, {
    send: async (message) => events.push(message),
    wait: async (milliseconds) => events.push(`等待${milliseconds}`),
  });
  assert.deepEqual(events, [...messages.slice(0, 5), '等待61000', ...messages.slice(5)]);
});
