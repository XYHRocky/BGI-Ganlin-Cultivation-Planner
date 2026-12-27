import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import db from 'genshin-db';
import { packRulebook } from '../tools/pack-rulebook.mjs';
import { readRulebook } from '../core/rulebook.js';
import { expandTargets } from '../core/requirements.js';

db.setOptions({ queryLanguages: ['ChineseSimplified', 'English'], resultLanguage: 'ChineseSimplified' });
const packed = JSON.parse(readFileSync(new URL('../data/rulebook.json', import.meta.url)));
const rules = readRulebook(packed);
const stripNames = (groups) => Object.fromEntries(Object.entries(groups)
  .map(([stage, items]) => [stage, items.map(({ id, count }) => ({ id, count }))]));

test('全部角色与武器的共享模板逐项还原锁定数据库费用，没有丢材料或改数量', () => {
  for (const [name, rule] of Object.entries(rules.characters)) {
    assert.deepEqual(rule.ascensionCosts, stripNames(db.characters(name).costs), name);
    assert.deepEqual(rule.talentCosts, stripNames(db.talents(name).costs), name);
  }
  for (const [name, rule] of Object.entries(rules.weapons)) {
    assert.deepEqual(rule.ascensionCosts, stripNames(db.weapons(name).costs), name);
    assert.equal(rule.rarity, db.weapons(name).rarity, name);
  }
});

test('所有角色与武器的临界突破及三项天赋计算与原始数据相同', () => {
  for (const [kind, entries] of [['character', rules.characters], ['weapon', rules.weapons]]) {
    for (const [name, rule] of Object.entries(entries)) {
      const source = kind === 'character' ? { ...rule, ascensionCosts: db.characters(name).costs,
        talentCosts: db.talents(name).costs } : { ...rule, ascensionCosts: db.weapons(name).costs };
      const rawRules = { characters: kind === 'character' ? { [name]: source } : {},
        weapons: kind === 'weapon' ? { [name]: source } : {} };
      const maxLevel = kind === 'weapon' && rule.rarity <= 2 ? 70 : 90;
      for (const current of [1, 20, 40, 50, 60, 70, 80].filter(level => level < maxLevel)) {
        for (const currentAscended of [false, true]) {
          const target = { kind, name, level: { current, currentAscended, target: maxLevel },
            ...(kind === 'character' ? { talents: { normal: { current: 1, target: 10 },
              skill: { current: 6, target: 9 }, burst: { current: 8, target: 10 } } } : {}) };
          let expected;
          try { expected = expandTargets([target], rawRules); }
          catch (error) {
            assert.throws(() => expandTargets([target], rules), { message: error.message });
            continue;
          }
          assert.deepEqual(expandTargets([target], rules), expected, `${name}:${current}`);
        }
      }
    }
  }
});

test('同结构材料成本只保存一个模板，重建数据确定且显著小于重复表', () => {
  const expanded = { ...packed, characters: rules.characters, weapons: rules.weapons };
  const rebuilt = packRulebook(expanded);
  assert.deepEqual(rebuilt, packed);
  assert.ok(packed.costTemplates.length < 40);
  assert.ok(Buffer.byteLength(JSON.stringify(packed, null, 2)) < 300000);
  assert.equal(/"count"|"name"/.test(JSON.stringify(packed)), false);
});

test('格式错误或材料引用损坏时拒绝计算，不回退旧版格式或按零成本运行', () => {
  assert.throws(() => readRulebook({ schemaVersion: 1 }), /完整更新/);
  for (const change of [
    data => { data.characters['申鹤'].ascensionCosts.template = -1; },
    data => { data.characters['申鹤'].ascensionCosts.materials = []; },
    data => { data.costTemplates[data.characters['申鹤'].ascensionCosts.template].ascend1[0][1] = -1; },
  ]) {
    const bad = structuredClone(packed);
    change(bad);
    assert.throws(() => readRulebook(bad), /规则库/);
  }
});
