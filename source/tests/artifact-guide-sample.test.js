import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { collectArtifactRecommendationSample } from '../guide-reader/artifact-sample.js';
import { resolveRunPurpose } from '../core/settings.js';

function harness(overrides = {}) {
  const calls = [];
  let saved = null;
  const frame = { screen: { width: 1920, height: 1080 }, imagePath: 'frame.png', regions: [] };
  const options = { characterName: '芙宁娜', runId: 'test', directory: 'record/artifact-guide-samples/test',
    startedAt: '2026-10-14T00:00:00Z', version: '0.66.0',
    openHome: async () => { calls.push('home'); return frame; },
    findCharacter: () => ({ name: '芙宁娜' }),
    openCharacter: async () => { calls.push('character'); return frame; },
    clickArtifactTab: () => { calls.push('tab'); return { text: '圣遗物' }; },
    capture: () => { calls.push('capture'); return frame; },
    requireCharacterHeader: () => {},
    returnMainUi: async () => { calls.push('return'); },
    save: report => { calls.push('save'); saved = report; },
    saveFailureScreenshot: () => { calls.push('failure-frame'); return 'failure.png'; },
    wait: async () => {}, ...overrides };
  return { options, calls, get saved() { return saved; } };
}

test('用途默认为正常培养，仅开放培养和角色圣遗物；旧采样用途拒绝', () => {
  assert.equal(resolveRunPurpose({}), '正常培养');
  assert.throws(() => resolveRunPurpose({ runPurpose: '圣遗物推荐采样（只读）' }), /未知的运行用途/);
  assert.equal(resolveRunPurpose({ runPurpose: '仅刷角色圣遗物' }), '仅刷角色圣遗物');
  assert.throws(() => resolveRunPurpose({ runPurpose: '未知用途' }), /未知的运行用途/);
});

test('采样两帧、返回和保存，但不把页签点击当作推荐验证成功', async () => {
  const state = harness();
  const report = await collectArtifactRecommendationSample(state.options);
  assert.deepEqual(state.calls, ['home', 'character', 'tab', 'capture', 'capture', 'return', 'save']);
  assert.equal(report.status, 'captured-pending-review');
  assert.equal(report.tabClicked, true);
  assert.equal(report.recommendationVerified, false);
  assert.equal(report.pageActivationVerified, false);
  assert.equal(report.spendingAllowed, false);
  assert.equal(report.cleanup.status, 'succeeded');
  assert.equal(state.saved, report);
});

test('找不到角色不改培养计划、不点击页签，保留失败证据', async () => {
  const state = harness({ findCharacter: () => null });
  const report = await collectArtifactRecommendationSample(state.options);
  assert.equal(report.ok, false);
  assert.match(report.error.message, /当前列表中未找到/);
  assert.deepEqual(state.calls, ['home', 'failure-frame', 'return', 'save']);
});

test('角色详情错误时在页签点击前停止，不把另一角色算作本次目标', async () => {
  const state = harness({ requireCharacterHeader: () => { throw new Error('角色不一致'); } });
  const report = await collectArtifactRecommendationSample(state.options);
  assert.equal(report.ok, false);
  assert.ok(!state.calls.includes('tab'));
  assert.match(report.error.message, /角色不一致/);
});

test('90秒超时不重进或无限点击，仅安全返回并保存失败', async () => {
  let timestamp = Date.parse('2026-10-14T00:00:00Z');
  const state = harness({ now: () => timestamp,
    openHome: async () => { timestamp += 90001; return {}; } });
  const report = await collectArtifactRecommendationSample(state.options);
  assert.equal(report.error.code, 'sample_timeout');
  assert.equal(report.status, 'failed');
  assert.ok(!state.calls.includes('tab'));
  assert.equal(report.cleanup.status, 'succeeded');
});

test('用户取消立即停止后续游戏动作，不拍失败画面、不返回、不发通知', async () => {
  const cancelled = Object.assign(new Error('操作已取消'), { code: 'cancelled' });
  const state = harness({ clickArtifactTab: () => { throw cancelled; } });
  await assert.rejects(collectArtifactRecommendationSample(state.options), error => error === cancelled);
  assert.deepEqual(state.calls, ['home', 'character', 'save']);
  assert.equal(state.saved.cleanup.status, 'skipped-cancelled');
});

test('返回失败或保存失败不冒充成功采样', async () => {
  const state = harness({ returnMainUi: async () => { throw new Error('无法返回'); } });
  const report = await collectArtifactRecommendationSample(state.options);
  assert.equal(report.ok, false);
  assert.equal(report.error.code, 'cleanup_failed');
  assert.equal(report.cleanup.status, 'failed');
  await assert.rejects(collectArtifactRecommendationSample(harness({ save: () => { throw new Error('写入失败'); } }).options), /报告保存失败/);
});

const readerSource = readFileSync(new URL('../guide-reader/index.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');

/** 运行真实指南模块，仅截图、OCR、点击和本地文件使用内存模拟。 */
async function runReader({ missingCharacter = false, ambiguousTab = false, width = 1920, imageFails = false,
  cancellation = false, homeInitiallyOpen = true } = {}) {
  const files = new Map();
  const imagePaths = [];
  const calls = [];
  let screen = homeInitiallyOpen ? 'home' : 'main';
  const region = (text, x, y, width = 130, height = 26) => ({ Text: text, X: x, Y: y, Width: width, Height: height,
    Dispose() {}, Click() { calls.push(`click:${text}`); if (text === '圣遗物') screen = 'artifact'; else screen = 'home'; } });
  const rows = () => screen === 'home' ? [
    region('提升指南', 10, 30), region('培养计划角色列表（1/5）', 650, 130, 300),
    region(missingCharacter ? '克洛琳德' : '芙宁娜', 800, 310), region('培养中', 1500, 310),
    region('Lv.90', 700, 395), region('提升', 1700, 355),
  ] : screen === 'main' ? [region('UID', 1650, 1040)] : [
    region('芙宁娜', 800, 120), region('角色等级', 740, 260), region('武器', 1040, 260), region('圣遗物', 1340, 260),
    region(screen === 'artifact' ? '推荐圣遗物' : '等级90', 700, 360),
    region(screen === 'artifact' ? '黄金剧团' : '角色等级方面暂无可提升事项', 800, 460),
  ];
  const collection = values => Object.assign(values, { Count: values.length });
  class Rect { constructor(X, Y, Width, Height) { Object.assign(this, { X, Y, Width, Height }); } }
  const sandbox = {
    collectArtifactRecommendationSample,
    OpenCvSharp: { OpenCvSharp: { Rect } },
    RecognitionObject: { OcrThis: 'OCR' },
    BvPage: class {
      Click() { calls.push('open-character'); screen = 'detail'; }
      GetByText(text) { return { FindAll: () => {
        if (text === '提升指南') return collection([region(text, 80, 350)]);
        return collection(ambiguousTab ? [region(text, 1340, 260), region(text, 1440, 260)] : [region(text, 1340, 260)]);
      } }; }
    },
    captureGameRegion: () => { calls.push(`capture:${screen}`); return { Width: width, Height: 1080, SrcMat: screen,
      FindMulti: () => collection(rows()), Dispose() {},
    }; },
    file: { ReadTextSync: () => JSON.stringify({ characters: { 芙宁娜: {} } }),
      CreateDirectory: path => { calls.push(`mkdir:${path}`); },
      WriteTextSync: (path, text) => { files.set(path, JSON.parse(text)); return true; },
      WriteImageSync: (path) => { imagePaths.push(path); return !imageFails; },
    },
    getVersion: () => '0.66.0',
    log: { Info() {}, Warn() {}, Error() {} },
    sleep: async () => { if (cancellation) throw Object.assign(new Error('操作已取消'), { code: 'cancelled' }); },
    keyPress: key => { calls.push(`key:${key}`); },
    genshin: { ReturnMainUi: async () => { calls.push('return'); screen = 'main'; } },
  };
  let report = null;
  let thrown = null;
  try { report = await vm.runInNewContext(`(async () => { ${readerSource}\nreturn readTrainingGuideArtifactSample('芙宁娜'); })()`, sandbox); }
  catch (error) { thrown = error; }
  return { report, files, imagePaths, calls, thrown };
}

test('真实指南桥接：复用首页与角色入口，只点击圣遗物，全部证据在隔离目录', async () => {
  const result = await runReader();
  assert.equal(result.thrown, null);
  assert.equal(result.report.ok, true);
  assert.equal(result.report.cleanup.status, 'succeeded');
  assert.ok(result.report.snapshots.first.regions.some(row => row.text === '黄金剧团'));
  assert.deepEqual(result.calls.filter(item => item.startsWith('click:')), ['click:圣遗物']);
  assert.ok(result.imagePaths.length >= 4);
  assert.ok(result.imagePaths.every(path => /^record\/artifact-guide-samples\/[^/]+\//.test(path)));
  assert.ok(result.files.has(result.report.reportPath));
  assert.ok(!result.files.has('collection.json') && !result.files.has('preview.json'));
});

test('真实指南桥接：主界面复用原指南入口，不要求另建任务或完整采集三页', async () => {
  const result = await runReader({ homeInitiallyOpen: false });
  assert.equal(result.thrown, null);
  assert.equal(result.report.ok, true);
  assert.ok(result.calls.includes('click:提升指南'));
  assert.ok(result.calls.includes('key:VK_ESCAPE'));
  assert.equal(result.calls.filter(item => item === 'open-character').length, 1);
});

test('真实指南桥接：缺角色、重复页签、错误分辨率和截图失败均有界停止', async () => {
  for (const options of [{ missingCharacter: true }, { ambiguousTab: true }, { width: 2560 }, { imageFails: true }]) {
    const result = await runReader(options);
    assert.equal(result.thrown, null);
    assert.equal(result.report.ok, false);
    assert.equal(result.report.spendingAllowed, false);
    assert.ok(result.calls.filter(item => item === 'open-character').length <= 1);
    assert.ok(result.files.has(result.report.reportPath));
    assert.equal(result.report.cleanup.status, 'succeeded');
  }
});

test('真实指南桥接：点击角色后取消不再点击圣遗物或返回，保存取消状态', async () => {
  const result = await runReader({ cancellation: true });
  assert.equal(result.thrown?.code, 'cancelled');
  assert.ok(!result.calls.includes('click:圣遗物'));
  assert.ok(!result.calls.includes('return'));
  assert.equal([...result.files.values()].at(-1).status, 'cancelled');
});
