import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { assertRuntimeCapabilities } from '../core/capabilities.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const text = relative => readFileSync(path.join(root, relative), 'utf8');
const json = relative => JSON.parse(text(relative));

function filesBelow(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', '.git', 'record'].includes(entry.name)) return [];
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(absolute) : [absolute];
  });
}

test('清单、源码包、README和能力检查使用一致的版本与入口', () => {
  const manifest = json('manifest.json');
  assert.equal(manifest.version, json('package.json').version);
  assert.equal(manifest.name, '角色一键养成增强版（社区测试）');
  assert.ok(existsSync(path.join(root, manifest.main)));
  assert.ok(existsSync(path.join(root, manifest.settings_ui)));
  assert.match(text('README.md'), new RegExp(manifest.bgi_version.replaceAll('.', '\\.')));
  assert.doesNotThrow(() => assertRuntimeCapabilities({ version: manifest.bgi_version, required: {} }));
  assert.ok(existsSync(path.join(root, 'LICENSE')));
  assert.match(text('THIRD_PARTY_NOTICES.md'), /genshin-db/);
});

test('配置名称唯一，所有下拉默认值均存在且危险功能默认关闭', () => {
  const schema = json('settings.json');
  const names = schema.map(field => field.name);
  assert.equal(new Set(names).size, names.length);
  for (const field of schema) {
    const options = field.type === 'select' ? field.options
      : field.type === 'cascade-select' ? Object.values(field.cascadeOptions).flat() : null;
    if (options) assert.ok(options.includes(field.default), `${field.name}默认值不在选项内`);
  }
  const defaults = Object.fromEntries(schema.map(field => [field.name, field.default]));
  assert.equal(defaults.executionConfirmed, false);
  assert.equal(defaults.bossRunMode, '关闭 Boss');
  assert.equal(defaults.artifactRunMode, '关闭圣遗物填充');
  assert.equal(defaults.roleArtifactFillEnabled, false);
  assert.equal(defaults.gatheringRouteExecutionEnabled, false);
  assert.equal(defaults.monsterRouteExecutionEnabled, false);
});

test('现行文档和历史档案的相对链接均能定位到本仓库文件', () => {
  for (const absolute of filesBelow(root).filter(file => file.endsWith('.md'))) {
    const source = readFileSync(absolute, 'utf8').replace(/```[\s\S]*?```/g, '');
    for (const match of source.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].replace(/^<|>$/g, '').split('#')[0];
      if (!target || /^[a-z][\w+.-]*:/i.test(target) || target.startsWith('//')) continue;
      const resolved = path.resolve(path.dirname(absolute), decodeURIComponent(target));
      assert.ok(existsSync(resolved), `${path.relative(root, absolute)}链接失效：${target}`);
    }
  }
});

test('生产包覆盖入口依赖和识别资源，排除开发文件与用户记录并保持逐字节一致', t => {
  const destination = mkdtempSync(path.join(tmpdir(), 'cultivation-production-check-'));
  t.after(() => rmSync(destination, { recursive: true, force: true }));
  const built = spawnSync(process.execPath, [path.join(root, 'tools/build-production.mjs'), destination],
    { encoding: 'utf8', timeout: 30000 });
  assert.equal(built.status, 0, built.stderr);
  const { files } = JSON.parse(built.stdout);
  const included = new Set(files);
  for (const relative of files) {
    assert.doesNotMatch(relative, /^(?:tests|tools|docs)\//);
    assert.ok(!relative.startsWith('record/') || relative === 'record/.gitkeep');
    assert.doesNotMatch(relative, /(?:\.log$|^(?:pnpm-lock\.yaml)$)/);
    assert.ok(readFileSync(path.join(root, relative)).equals(readFileSync(path.join(destination, relative))), relative);
    if (!relative.endsWith('.js')) continue;
    const source = text(relative);
    for (const match of source.matchAll(/(?:import|export)\s+[\s\S]*?\sfrom\s*['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('.'), `运行入口含外部依赖：${relative}`);
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(relative), match[1]));
      assert.ok(included.has(dependency), `发布包缺少依赖：${dependency}`);
    }
    for (const match of source.matchAll(/(?:readTextSync|ReadTextSync)\(['"]((?:data|guide-reader\/data)\/[^'"]+)['"]\)/g)) {
      assert.ok(included.has(match[1]), `发布包缺少数据：${match[1]}`);
    }
  }
  for (const match of text('guide-reader/index.js').matchAll(/findTemplate\("([^"]+\.png)"/g)) {
    assert.ok(included.has(`guide-reader/assets/${match[1]}`), `发布包缺少定位模板：${match[1]}`);
  }
  for (const developmentFile of ['core/target-input.js', 'core/guide-targets.js', 'core/route-subscriptions.js',
    'data/user-targets.json', 'data/demo-targets.json']) assert.ok(!included.has(developmentFile), developmentFile);
  assert.ok(included.has('THIRD_PARTY_NOTICES.md')); assert.ok(included.has('LICENSE'));
});

test('截图与运行记录默认忽略，空记录目录仍可发布', () => {
  assert.match(text('.gitignore'), /^record\/\*\*$/m);
  assert.match(text('.gitignore'), /^!record\/\.gitkeep$/m);
});
