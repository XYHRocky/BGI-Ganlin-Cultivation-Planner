import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertRuntimeCapabilities } from '../core/capabilities.js';
import { normalizeScriptSettings, resolveRunPurpose } from '../core/settings.js';
import { parseLevelRange } from '../core/level-state.js';

test('发布版拒绝旧版本、未知版本和缺少必要接口的宿主', () => {
  for (const version of ['', '0.64.0', '0.65.9', 'unknown']) {
    assert.throws(() => assertRuntimeCapabilities({ version, required: {} }), /0.66.0/);
  }
  for (const version of ['0.66.0', 'v0.66.0-beta', '0.67.0', '1.0.0']) {
    assert.doesNotThrow(() => assertRuntimeCapabilities({ version, required: { 背包接口: true } }));
  }
  assert.throws(() => assertRuntimeCapabilities({ version: '0.66.0', required: { CountInventoryItemParam: false } }), /缺少必需接口.*CountInventoryItemParam/);
});

test('发布版不开放采样和提升指南批量培养入口', () => {
  assert.throws(() => resolveRunPurpose({ runPurpose: '圣遗物推荐采样（只读）' }), /未知/);
  assert.throws(() => normalizeScriptSettings({ appendTrainingGuide: true }), /公开版暂不支持/);
  const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /readTrainingGuideSnapshot|buildGuideTargetData|buildRouteSubscriptionPlan/);
});

test('武器默认值匹配级联选项，并明确保留突破前后语义', () => {
  const settings = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
  const field = settings.find(item => item.name === 'weaponLevelRange');
  assert.ok(Object.values(field.cascadeOptions).flat().includes(field.default));
  assert.match(field.label, /突破前/);
  assert.equal(parseLevelRange('80>90', '武器').currentAscended, false);
  assert.equal(parseLevelRange('80后>90', '武器').currentAscended, true);
});
