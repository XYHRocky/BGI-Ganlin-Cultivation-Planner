import { normalizeCharacterProfile } from './character-profile.js';

function readStages(raw, prefix, start, end, catalog, expected) {
  const costs = {};
  for (let n = start; n <= end; n++) {
    const key = prefix + n;
    const rows = raw?.[key];
    if (!Array.isArray(rows) || !rows.length) throw Error('缺少阶段 ' + key);
    const seen = new Set();
    costs[key] = rows.map(([id, count]) => {
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(count) || count <= 0 ||
          seen.has(id) || !expected[id] || catalog[id]?.name !== expected[id]) {
        throw Error('材料 ID、名称或数量不一致 ' + key + ' / ' + id);
      }
      seen.add(id);
      return { id, count };
    });
  }
  return costs;
}

// 只合并当前运行的内存数据。已有上游材料、角色、执行能力和来源均优先。
export function applyCharacterOverlay(data, rulebook, materials, sources, bossCatalog, version, communityDanicaReady = false) {
  if (data?.schemaVersion !== 1 || !data.characters || !data.materialNames) throw Error('角色补充数据版本无效');
  const knownNames = new Set(Object.values(materials).map(item => item.name));
  for (const [id, entry] of Object.entries(data.materials)) {
    const name = data.materialNames[id];
    if (!name || materials[id] || knownNames.has(name)) continue;
    const item = { name, status: 'manual', executionType: 'none', localAddition: true, reason: entry.sources.join('、') };
    const candidate = { materialId: id, name, type: entry.type, sources: entry.sources };
    if (entry.type === 'localSpecialty') candidate.routeNames = [name];
    if (entry.type === 'excluded') item.status = 'excluded';
    if (entry.type === 'worldBoss') {
      candidate.bossNames = [entry.bossName];
      // 0.68.0 原生浪涛锚定者；0.69.0 官方 AutoBossRoutes 已确认两者。
      if ((id === '113093' && entry.bossName === '浪涛锚定者' && /^v?0\.(?:68|69)\.0(?:\.0)?$/.test(version)) || (id === '113097' && entry.bossName === '嵌合海盘兽' && /^v?0\.69\.0(?:\.0)?$/.test(version))) {
        if (!bossCatalog.bosses.includes(entry.bossName)) bossCatalog.bosses.push(entry.bossName);
        Object.assign(item, { status:'supported', executionType:'boss', bossName:entry.bossName,
          openDays:[0,1,2,3,4,5,6], limited:false, priority:150, reason:'已核对 BetterGI 对应原生首领支持表' });
      } else if (communityDanicaReady && id === '113097' && entry.bossName === '嵌合海盘兽') {
        if (!bossCatalog.bosses.includes(entry.bossName)) bossCatalog.bosses.push(entry.bossName);
        Object.assign(item, { status:'supported', executionType:'boss', bossName:entry.bossName,
          openDays:[0,1,2,3,4,5,6], limited:false, priority:150, reason:'社区 AutoBoss 0.8.5 备用首领，尚需实机验证' });
      } else item.reason += '。当前版本未核实自动首领支持，请手动获取';
    }
    if (entry.type === 'weeklyBoss') item.reason += '。未核实原生征讨领域支持，请手动获取';
    materials[id] = item;
    knownNames.add(name);
    if (!sources[id]) sources[id] = candidate;
  }

  const usedIds = new Set(Object.values(rulebook.characters).map(c => Number(c.id)));
  const blocked = {};
  for (const [name, entry] of Object.entries(data.characters)) {
    if (Object.hasOwn(rulebook.characters, name)) continue;
    try {
      if (!Number.isSafeInteger(entry.id) || entry.id < 1 || usedIds.has(entry.id)) throw Error('角色 ID 不唯一');
      const character = {id:entry.id, localAddition:true,
        ascensionCosts:readStages(entry.ascensionCosts,'ascend',1,6,materials,data.materialNames)};
      if (entry.group === '旅行者') character.traveler = true;
      else character.talentCosts = readStages(entry.talentCosts,'lvl',2,10,materials,data.materialNames);
      rulebook.characters[name] = character;
      usedIds.add(entry.id);
    } catch (error) { blocked[name] = error.message; }
  }
  return blocked;
}

export function selectTravelerTalents(data, character, elementType, materials) {
  if (!character?.traveler) return;
  const alias = {Anemo:'风',Geo:'岩',Electro:'雷',Dendro:'草',Hydro:'水',Pyro:'火',Cryo:'冰'};
  const element = alias[elementType] ?? String(elementType ?? '').replace(/元素$/, '');
  const read = key => readStages(data.travelerTalents[key]?.costs,'lvl',2,10,materials,data.materialNames);
  if (!Object.hasOwn(data.travelerTalents,element)) throw Error('无法确认旅行者当前元素，已停止计算，请检查档案');
  character.talentCosts = read(element);
  // 岩主普通攻击使用风主材料，元素战技和爆发使用璃月材料。
  character.normalCosts = element === '岩' ? read('风') : character.talentCosts;
}

// 仅接受明确输入的当前进度。不从头像识别异常推定等级或拥有状态。
export function readSupplementalProgress(text, request, character) {
  const raw = String(text ?? '').trim();
  if (!raw || !request.characterName) return null;
  const match = raw.match(/^([^=＝]+)[=＝](\d{1,2})\/(20|40|50|60|70|80|90)[,，](10|[1-9])[,，](10|[1-9])[,，](10|[1-9])$/);
  if (!match || match[1] !== request.characterName || !character?.localAddition || character.traveler)
    throw Error('补录进度须匹配当前补充角色，如 安娜丝塔夏=70/80,6,8,8。其他角色请清空补录栏');
  if (request.cultivationMode === '培养角色和当前佩戴武器') throw Error('补录进度时请选仅培养角色或培养角色和指定武器');
  const [level,limit,attack,skill,burst] = match.slice(2).map(Number);
  const previous = {20:1,40:20,50:40,60:50,70:60,80:70,90:80};
  const maxTalent = {20:1,40:1,50:2,60:4,70:6,80:8,90:10};
  if (level < previous[limit] || level > limit || Math.max(attack,skill,burst)>maxTalent[limit]) throw Error('补录的等级、突破上限或基础天赋互相矛盾');
  const profile = normalizeCharacterProfile({CharacterName:request.characterName,Level:level,LevelLimit:limit,
    AttackLevel:attack,SkillLevel:skill,BurstLevel:burst,AttackHasBonus:false,SkillHasBonus:false,BurstHasBonus:false},request.characterName);
  profile.source = '手动补录当前进度';
  return profile;
}

export function addCharacterOptions(options, data, upstream) {
  const existing = new Set(Object.values(options).flat());
  const used = new Set(Object.values(upstream).map(x=>Number(x.id)));
  for (const [name, entry] of Object.entries(data.characters)) {
    if (existing.has(name) || used.has(entry.id)) continue;
    (options[entry.group] ??= []).push(name);
    existing.add(name);
    used.add(entry.id);
  }
  return options;
}

export function extendGuideIdentities(identities, data) {
  for (const [name, entry] of Object.entries(data.characters)) {
    if (Object.hasOwn(identities.characters,name) || !Array.isArray(entry.skills) ||
        entry.skills.length !== 3 || new Set(entry.skills).size !== 3 || entry.skills.some(s=>!s)) continue;
    identities.characters[name] = { talentIdentity:'exact',
      combatSkills:entry.skills.map((canonicalName,i)=>({slot:'combat'+(i+1),canonicalName})) };
  }
  return identities;
}
