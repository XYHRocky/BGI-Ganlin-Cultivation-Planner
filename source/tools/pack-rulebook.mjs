/** 相同费用结构只保存一次；材料名称由 materials.json 提供。 */
export function packRulebook(source) {
  const costTemplates = [];
  const indexes = new Map();
  function packCosts(costs) {
    const materials = [];
    const stages = Object.fromEntries(Object.entries(costs).map(([stage, items]) => [stage,
      items.map(({ id, count }) => {
        let slot = materials.indexOf(id);
        if (slot < 0) slot = materials.push(id) - 1;
        return [slot, count];
      }),
    ]));
    const key = JSON.stringify(stages);
    if (!indexes.has(key)) {
      indexes.set(key, costTemplates.length);
      costTemplates.push(stages);
    }
    return { template: indexes.get(key), materials };
  }
  const characters = Object.fromEntries(Object.entries(source.characters).map(([name, item]) => [name, {
    id: item.id, ascensionCosts: packCosts(item.ascensionCosts), talentCosts: packCosts(item.talentCosts),
  }]));
  const weapons = Object.fromEntries(Object.entries(source.weapons).map(([name, item]) => [name, {
    id: item.id, rarity: item.rarity, ascensionCosts: packCosts(item.ascensionCosts),
  }]));
  return { schemaVersion: 2, generatedAt: source.generatedAt, source: source.source,
    costTemplates, characters, weapons };
}
