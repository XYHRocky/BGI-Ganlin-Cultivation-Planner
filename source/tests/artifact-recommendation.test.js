import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import db from 'genshin-db';
import { parseArtifactRecommendation, resolveArtifactGuideRecommendation,
  buildRoleArtifactTask, buildRoleArtifactSummary } from '../core/artifact-recommendation.js';
import { normalizeRoleArtifactSettings } from '../core/settings.js';
import { buildNotificationMessages } from '../core/report.js';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const catalog = read('../data/artifact-set-domains.json');
const native = read('../data/bettergi-artifact-domain-catalog.json');
const fixture = () => read('./fixtures/artifact-guide-voyanisa.json');
const first = report => report.snapshots.first.regions.find(row => row.text.startsWith('方案一'));

test('真实OCR回放：第一项千岩四件套映射山脊守望，不采用当前装备或方案二', () => {
  const report = fixture();
  const recommendation = resolveArtifactGuideRecommendation(report, '沃雅妮莎', catalog);
  assert.equal(recommendation.setName, '千岩牢固');
  assert.equal(recommendation.usageRate, '90.0%');
  assert.equal(buildRoleArtifactTask(recommendation, catalog, native).domainName, '山脊守望');
});

test('方案标点、乘号和空格兼容，但不纠正近似套装名', () => {
  const report = fixture();
  first(report).text = '方案一： 千岩牢固 × 4';
  assert.equal(parseArtifactRecommendation(report.snapshots.first, '沃雅妮莎', catalog).setName, '千岩牢固');
  first(report).text = '方案一:千岩牢因x4';
  assert.throws(() => parseArtifactRecommendation(report.snapshots.first, '沃雅妮莎', catalog), /不在目录/);
});

test('第一项是两件组合或数量缺失时拒绝，不借用后面的四件方案', () => {
  for (const text of ['方案一:千岩牢固x2 花海甘露之光x2', '方案一:千岩牢固', '方案一:千岩牢固x2']) {
    const report = fixture(); first(report).text = text;
    assert.throws(() => resolveArtifactGuideRecommendation(report, '沃雅妮莎', catalog), /完整四件套/);
  }
});

test('第一项缺失、重复或顺序错误时拒绝', () => {
  for (const mutate of [
    report => { first(report).text = '方案三:千岩牢固x4'; },
    report => { report.snapshots.first.regions.push({ ...first(report), y: 700 }); },
    report => { first(report).y = 900; },
  ]) {
    const report = fixture(); mutate(report);
    assert.throws(() => resolveArtifactGuideRecommendation(report, '沃雅妮莎', catalog), /第一推荐/);
  }
});

test('无推荐标题、错误角色、非1080p、缺帧或未安全返回均拒绝', () => {
  for (const mutate of [
    report => { report.snapshots.first.regions = report.snapshots.first.regions.filter(row => row.text !== '推荐圣遗物搭配方案'); },
    report => { report.snapshots.first.regions[0].text = '芙宁娜'; },
    report => { report.snapshots.first.screen.width = 2560; },
    report => { report.snapshots.second = null; },
    report => { report.cleanup.status = 'failed'; },
    report => { report.ok = false; },
    report => { report.tabClicked = false; },
  ]) {
    const report = fixture(); mutate(report);
    assert.throws(() => resolveArtifactGuideRecommendation(report, '沃雅妮莎', catalog));
  }
});

test('两帧不同套装不沿用旧帧；第一项获取途径缺失不借用方案二', () => {
  const report = fixture();
  report.snapshots.second.regions.find(row => row.text.startsWith('方案一')).text = '方案一:黄金剧团x4';
  assert.throws(() => resolveArtifactGuideRecommendation(report, '沃雅妮莎', catalog), /不一致/);
  const missing = fixture();
  missing.snapshots.first.regions = missing.snapshots.first.regions.filter(row => row.y !== 711);
  assert.throws(() => resolveArtifactGuideRecommendation(missing, '沃雅妮莎', catalog), /获取途径不完整/);
});

test('获取途径交叉校验，不支持或无秘境套装不得执行', () => {
  const recommendation = resolveArtifactGuideRecommendation(fixture(), '沃雅妮莎', catalog);
  assert.throws(() => buildRoleArtifactTask({ ...recommendation, acquisitionText: '成功挑战「祝圣秘境：遗世边垒」获得' }, catalog, native), /不一致/);
  assert.throws(() => buildRoleArtifactTask(recommendation, catalog, { domains: [] }), /没有当前/);
  assert.throws(() => buildRoleArtifactTask({ setName: '角斗士的终幕礼' }, catalog, native), /没有当前/);
  assert.equal(buildRoleArtifactTask({ setName: '黄金剧团' }, catalog, native).domainName, '罪祸的终末');
});

test('全部套装映射有锁定数据库的五星、最高难度掉落证据，手动下拉只列支持项', () => {
  db.setOptions({ queryLanguages: ['ChineseSimplified'], resultLanguage: 'ChineseSimplified' });
  const domains = db.domains('names', { matchCategories: true, verboseCategories: true });
  for (const [name, entry] of Object.entries(catalog.sets)) {
    assert.ok(db.artifacts(name).rarityList.includes(5));
    if (!entry.domainName) { assert.equal(entry.supported, false); continue; }
    const highest = domains.filter(domain => domain.entranceName === entry.domainName)
      .sort((a, b) => b.recommendedLevel - a.recommendedLevel)[0];
    assert.equal(entry.evidence.domainId, highest.id);
    assert.ok(highest.rewardPreview.some(reward => reward.name === name && reward.rarity === 5));
    assert.equal(entry.supported, native.domains.includes(entry.domainName));
  }
  const settings = read('../settings.json');
  assert.deepEqual(settings.find(item => item.name === 'roleArtifactSet').options.slice(1),
    Object.entries(catalog.sets).filter(([, entry]) => entry.supported).map(([name]) => name));
});

test('独立设置忽略培养字段，校验角色、来源和次数，树脂沿用原配置', () => {
  const normalized = normalizeRoleArtifactSettings({ selectedCharacter: '沃雅妮莎', artifactRunMode: '关闭圣遗物填充',
    targetInputMode: '旧未知模式', bossRunMode: '无效值', resinStrategy: '仅原粹' });
  assert.equal(normalized.artifactDomainEnabled, true);
  assert.equal(normalized.artifactTestSingleRun, false);
  assert.equal(normalized.domainUseCondensedResin, false);
  for (const raw of [{}, { selectedCharacter: '不选择角色' },
    { selectedCharacter: '沃雅妮莎', roleArtifactSource: '手动指定套装' },
    { selectedCharacter: '沃雅妮莎', roleArtifactRunMode: '无限重试' },
    { selectedCharacter: '沃雅妮莎', roleArtifactSource: '旧缓存' }]) {
    assert.throws(() => normalizeRoleArtifactSettings(raw));
  }
});

test('独立邮件不宣称毕业或领奖次数，奖励为空与失败清楚区分，长邮件不丢奖励', () => {
  const record = { recommendation: { characterName: '沃雅妮莎', setName: '千岩牢固', source: '提升指南第一项推荐' },
    task: { domainName: '山脊守望' }, reportPath: 'record/artifact-runs/test.json',
    execution: { status: 'unconfirmed', taskRecognizedRewards: {} } };
  assert.match(buildRoleArtifactSummary(record), /领奖未确认/);
  record.execution = { status: 'failed', reason: '战斗超时', taskRecognizedRewards: { 摩拉: 4000 } };
  assert.match(buildRoleArtifactSummary(record), /未完成；战斗超时/);
  record.execution = { status: 'completed', taskRecognizedRewards: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`圣遗物${i}`, i + 1])) };
  const text = buildRoleArtifactSummary(record);
  assert.doesNotMatch(text, /毕业|合格|预计|领奖\d+次|消耗\d+/);
  const pages = buildNotificationMessages(text);
  assert.ok(pages.length > 1);
  assert.ok(pages.every(page => page.length <= 500));
  for (let i = 0; i < 50; i++) assert.ok(pages.some(page => page.includes(`圣遗物${i}×${i + 1}`)));
});
