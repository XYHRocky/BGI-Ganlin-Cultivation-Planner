import { writeFileSync, readFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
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
files.add('leyline-reader-assets/mora_icon.png');files.add('ICE-NOTICE.md');files.add('data/route-index.json');
for (const asset of ['index.html','app.js','style.css','fields.json','plan.js','plan.schema.json','example.json','weekly.json','policy.js','catalog.json','ganlin.json','r4.js','ganyu.png','AI-guide.md','modes.schema.json']) files.add('settings/'+asset);
for (const item of ['cli.mjs','mcp.mjs','mode-desktop.mjs','mode-bridge.ps1']) files.add('ai/'+item);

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
for(const file of ['GroupSettings.cs','CultivationForm.cs','Open.ps1','ganlin.ico'])files.add('desktop/'+file);
for (const relative of [...files].sort()) {
  const source = path.join(root, relative);
  const target = path.join(destination, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
  if (!readFileSync(source).equals(readFileSync(target))) throw new Error(`复制校验失败：${relative}`);
}
// 统一从项目已验证的角色/武器表生成网页和本地 AI 的可选项。
const fields=JSON.parse(readFileSync(path.join(destination,'settings.json'),'utf8'));
const contract=path.join(destination,'settings','plan.schema.json');
const schema=JSON.parse(readFileSync(contract,'utf8'));
const choices=key=>{
  const f=fields.find(f=>f.name===key);
  return [...new Set(f.options??Object.values(f.cascadeOptions).flat())].filter(x=>!x.startsWith('不选择'));
};
const heroes=schema.properties.heroes;
heroes.items.properties.name.enum=choices('selectedCharacter');
heroes.maxItems=heroes.items.properties.name.enum.length;
heroes.items.properties.weapon.properties.name.enum=['当前',...choices('selectedWeapon')];
writeFileSync(contract,JSON.stringify(schema,null,2)+'\n');
writeFileSync(path.join(destination,'settings','fields.json'),JSON.stringify(fields,null,2)+'\n');
console.log(JSON.stringify({ count: files.size, files: [...files].sort() }, null, 2));
