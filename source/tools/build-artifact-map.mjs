import fs from 'node:fs/promises';
import path from 'node:path';
import db from 'genshin-db';

// 仅使用锁定数据库中的最高难度掉落预览，不按秘境名称猜测套装。
db.setOptions({ queryLanguages: ['ChineseSimplified'], resultLanguage: 'ChineseSimplified' });
const root = path.resolve(import.meta.dirname, '..');
const catalog = JSON.parse(await fs.readFile(path.join(root, 'data/bettergi-artifact-domain-catalog.json'), 'utf8'));
const domains = db.domains('names', { matchCategories: true, verboseCategories: true });
const sets = db.artifacts('names', { matchCategories: true, verboseCategories: true })
  .filter(item => item.rarityList.includes(5));
const databaseVersion = JSON.parse(await fs.readFile(path.join(root, 'node_modules/genshin-db/package.json'), 'utf8')).version;
const map = { schemaVersion: 1, source: `genshin-db ${databaseVersion} domains.rewardPreview（最高难度五星掉落）`, sets: {} };
for (const set of sets.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
  const matching = domains.filter(domain => domain.domainType === 'UI_ABYSSUS_RELIC'
    && domain.rewardPreview.some(reward => reward.name === set.name && reward.rarity === 5));
  const entrances = [...new Set(matching.map(domain => domain.entranceName))];
  if (entrances.length > 1) throw new Error(`套装“${set.name}”存在多个秘境，需明确选择：${entrances.join('、')}`);
  const entrance = entrances[0] ?? null;
  const highest = matching.filter(domain => domain.entranceName === entrance)
    .sort((a, b) => b.recommendedLevel - a.recommendedLevel)[0];
  map.sets[set.name] = { id: set.id, domainName: entrance,
    supported: Boolean(entrance && catalog.domains.includes(entrance)),
    evidence: highest ? { domainId: highest.id, name: highest.name, recommendedLevel: highest.recommendedLevel } : null };
}
await fs.writeFile(path.join(root, 'data/artifact-set-domains.json'), JSON.stringify(map, null, 2) + '\n');
const settingsPath = path.join(root, 'settings.json');
const settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
const item = settings.find(setting => setting.name === 'roleArtifactSet');
if (!item) throw new Error('缺少手动圣遗物套装设置');
item.options = ['未选择套装', ...Object.entries(map.sets).filter(([, set]) => set.supported).map(([name]) => name)];
await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2) + '\n');
console.log(`已生成 ${sets.length} 个五星套装映射，${item.options.length - 1} 个可执行套装`);
