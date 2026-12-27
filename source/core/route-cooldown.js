import { isCancellationError } from './error-classifier.js';
const HOUR = 3600000;
const DAY = 24 * HOUR;
const SLOTS = ['record/route-cooldowns-a.json', 'record/route-cooldowns-b.json'];
const DEFAULT_ACCOUNT = '默认账号';

export function normalizeRoutePath(path) {
  const result = String(path).trim().replaceAll('/', '\\').replace(/\\+/g, '\\').toLowerCase();
  if (!result || result.split('\\').includes('..') || /^[a-z]:|^\\/.test(result)) throw new Error('无效路线相对路径');
  return result;
}

export function refreshAt(completedAt, rule, offsetMs = 0) {
  if (!Number.isFinite(completedAt) || !Number.isFinite(offsetMs)) throw new Error('无效路线时间或服务器时区');
  if (rule?.kind === 'hours' && Number.isFinite(rule.hours) && rule.hours >= 0) return completedAt + rule.hours * HOUR;
  if (rule?.kind === 'reset' && Number.isInteger(rule.hour) && rule.hour >= 0 && rule.hour <= 23 && Number.isInteger(rule.days) && rule.days >= 1) {
    const local = new Date(completedAt + offsetMs);
    local.setUTCHours(rule.hour, 0, 0, 0);
    let next = local.getTime() - offsetMs;
    if (next <= completedAt) next += DAY;
    return next + (rule.days - 1) * DAY;
  }
  throw new Error('无效材料刷新规则');
}

export function resolveRouteRules(route, path, rules) {
  const section = route.type === 'localSpecialty' ? rules.localSpecialty : rules.monster;
  const result = [];
  for (const item of route.materials ?? []) {
    if (Object.hasOwn(section ?? {}, item.name)) result.push({ name: item.name, ...section[item.name] });
  }
  if (route.type === 'monster') {
    for (const segment of normalizeRoutePath(path).split('\\')) {
      const base = segment.split('@')[0];
      if (Object.hasOwn(rules.monsterNames ?? {}, base)) result.push({ name: base, ...rules.monsterNames[base] });
    }
  }
  if (!result.length) return [{ name: '未收录材料（保守默认）', kind: 'hours', hours: route.type === 'localSpecialty' ? 48 : 24 }];
  return result;
}

function decodeLedger(text) {
  const state = JSON.parse(text);
  if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.entries)) throw new Error('路线CD记录格式无效');
  const seen = new Set();
  for (const item of state.entries) {
    if (typeof item.account !== 'string' || typeof item.path !== 'string' || !Number.isFinite(Date.parse(item.completedAt))) throw new Error('路线CD记录条目无效');
    const key = `${item.account}\u0000${normalizeRoutePath(item.path)}`;
    if (seen.has(key)) throw new Error('路线CD记录重复');
    seen.add(key);
  }
  return state;
}

/** 两槽交替写入并读回核验，异常时保留上一个完整槽；不把损坏记录当作空记录。 */
export function createRouteCooldownTracker({ exists, read, write, ruleData, serverOffsetMs, account, enabled = true, warn = () => {} }) {
  if (!enabled) return { decision: () => ({ ready: true, nextRefreshAt: null, rules: [] }), complete: async () => null };
  if (ruleData?.schemaVersion !== 1 || !ruleData.rules?.localSpecialty || !ruleData.rules?.monster || !ruleData.rules?.monsterNames) throw new Error('材料CD规则库格式无效');
  const offset = Number(serverOffsetMs);
  if (!Number.isFinite(offset)) throw new Error('无法确认服务器时区');
  const accountId = String(account ?? DEFAULT_ACCOUNT).trim() || DEFAULT_ACCOUNT;
  const valid = [];
  let existing = 0;
  for (const path of SLOTS) {
    if (!exists(path)) continue;
    existing++;
    try { valid.push(decodeLedger(read(path))); }
    catch (e) { if (isCancellationError(e)) throw e; warn(`CD记录槽损坏：${path}；${e.message}`); }
  }
  if (existing && !valid.length) throw new Error('所有路线CD记录均损坏；保留文件，不启动重复采集');
  if (existing > valid.length) warn('已从另一可用CD记录槽恢复，最近一次写入可能丢失');
  let state = valid.sort((a, b) => b.revision - a.revision)[0] ?? { schemaVersion: 1, revision: 0, entries: [] };
  const lookup = (path) => state.entries.find(e => e.account === accountId && normalizeRoutePath(e.path) === normalizeRoutePath(path));
  const expiry = (route, path, ms) => {
    const rules = resolveRouteRules(route, path, ruleData.rules);
    return { rules, time: Math.max(...rules.map(rule => refreshAt(ms, rule, offset))) };
  };
  return {
    decision(route, path, now = Date.now()) {
      const entry = lookup(path);
      if (!entry) return { ready: true, nextRefreshAt: null, rules: resolveRouteRules(route, path, ruleData.rules) };
      const result = expiry(route, path, Date.parse(entry.completedAt));
      return { ready: now >= result.time, nextRefreshAt: new Date(result.time).toISOString(), rules: result.rules };
    },
    async complete(route, path, now = Date.now(), completionEvidence = null) {
      const key = normalizeRoutePath(path);
      const result = expiry(route, path, now);
      const entry = { account: accountId, path, completedAt: new Date(now).toISOString(), nextRefreshAt: new Date(result.time).toISOString(), rules: result.rules, ...(completionEvidence ? { completionEvidence } : {}) };
      const next = { schemaVersion: 1, revision: state.revision + 1, entries: [...state.entries.filter(e => !(e.account === accountId && normalizeRoutePath(e.path) === key)), entry] };
      const slot = SLOTS[next.revision % 2];
      const text = JSON.stringify(next, null, 2);
      await write(slot, text);
      if (read(slot) !== text) throw new Error('路线CD写入后校验失败');
      state = next;
      return entry;
    },
  };
}