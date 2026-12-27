import { readFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 仅复制入口的静态导入闭包和显式运行资源，不遍历开发目录或用户记录。
const root = fileURLToPath(new URL('../', import.meta.url));
const destination = process.argv[2];
if (!destination || !path.isAbsolute(destination)) throw new Error('请提供生产目录的绝对路径');
const files = new Set();
function visit(relative) {
  relative = relative.replaceAll('\\', '/');
  if (relative.startsWith('../') || path.isAbsolute(relative)) throw new Error('运行依赖超出项目目录');
  if (files.has(relative)) return;
  files.add(relative);
  const source = readFileSync(path.join(root, relative), 'utf8');
  for (const match of source.matchAll(/(?:import|export)\s+[\s\S]*?\sfrom\s*['"]([^'"]+)['"]/g)) {
    if (!match[1].startsWith('.')) throw new Error(`不支持的运行依赖：${match[1]}`);
    visit(path.posix.normalize(path.posix.join(path.posix.dirname(relative), match[1])));
  }
}
visit('main.js');
for (const relative of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'package.json', 'manifest.json', 'settings.json', 'record/.gitkeep',
  'data/character-overlay.json', 'data/materials.json', 'data/crafting-recipes.json', 'data/rulebook.json', 'data/bettergi-boss-catalog.json',
  'data/source-candidates.json', 'data/route-overrides.json', 'data/route-cooldown-rules.json', 'data/legacy-monster-families.json',
  'data/artifact-set-domains.json', 'data/bettergi-artifact-domain-catalog.json',
  'guide-reader/data/guide-identities.json']) files.add(relative);
for (const name of readdirSync(path.join(root, 'guide-reader/assets'))) {
  if (!name.endsWith('.png')) throw new Error(`非预期识别资源：${name}`);
  files.add(`guide-reader/assets/${name}`);
}
// 仅在本机候选副本内补齐扫描模块依赖的图片和总序表。
if (files.has('core/legacy-generated.js')) {
  for (const name of readdirSync(path.join(root, 'legacy/assets'), { recursive: true, withFileTypes: true })) {
    if (name.isDirectory()) continue;
    if (!name.isFile() || !/\.(png|txt)$/.test(name.name)) throw new Error('非预期旧扫描资源');
    files.add(path.relative(root, path.join(name.parentPath, name.name)).replaceAll('\\','/'));
  }
}
if (files.has('community-danica/adapter.js')) {
  for (const relative of ['community-danica/assets/Pathing/嵌合海盘兽前往.json',
    'community-danica/assets/RecognitionObject/box.png', 'community-danica/assets/RecognitionObject/mainUi.png']) files.add(relative);
}
for (const relative of [...files].sort()) {
  const source = path.join(root, relative);
  const target = path.join(destination, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
  if (!readFileSync(source).equals(readFileSync(target))) throw new Error(`复制校验失败：${relative}`);
}
console.log(JSON.stringify({ count: files.size, files: [...files].sort() }, null, 2));
