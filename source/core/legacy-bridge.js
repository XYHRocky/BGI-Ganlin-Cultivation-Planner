import { legacyCategory, legacyScan } from './legacy-generated.js';
import { isCancellationError } from './error-classifier.js';

// 同一次盘点内只按名称请求一次。旧扫描内部的名称别名由 MaterialPath 还原。
export async function scanLegacyFirst(items, inventory, nativeOnly, log, phase, scanner = legacyScan) {
  const groups = Object.create(null);
  const reasons = new Map();
  const counts = Object.create(null);
  const accepted = [];
  const completed = [];
  const results = new Map();
  const conflicts = new Set();
  for (const { name } of items) {
    const category = legacyCategory(name);
    if (typeof category !== 'string') reasons.set(name, '无唯一模板');
    else if (nativeOnly) reasons.set(name, '原生模式');
    else (groups[category] ??= []).push(name);
  }
  if (Object.keys(groups).length) {
    let rows;
    try {
      rows = (await scanner(groups, completed))?.flat();
    } catch (error) {
      if (isCancellationError(error)) throw error;
      log.warn('[旧版背包] {phase}扫描异常，保留已完成分类，其余交给原生：{error}', phase, error?.message ?? String(error));
    }
    for (const row of rows?.length ? rows : completed) {
      if (!row?.name) continue;
      if (results.has(row.name)) conflicts.add(row.name);
      results.set(row.name, row);
    }
  }
  for (const item of items) {
    const { name, materialId } = item;
    if (reasons.has(name)) continue;
    const row = results.get(name);
    const value = row?.count;
    const count = (typeof value === 'string' && /^[1-9]\d{0,4}$/.test(value)) ? Number(value) : value;
    if (!row) reasons.set(name, '扫描未返回');
    else if (conflicts.has(name) || row.conflict) reasons.set(name, '匹配冲突');
    else if (row.unmatched) reasons.set(name, '图标未匹配');
    else if (!Number.isSafeInteger(count) || count <= 0 || count > 99999) reasons.set(name, '数量异常');
    else if (count < inventory[materialId]) reasons.set(name, '低于已有库存');
    else {
      accepted.push(item);
      counts[name] = count;
    }
  }
  if (accepted.length) log.info('[旧版背包] {phase}确认：{values}', phase, JSON.stringify(counts));
  if (reasons.size) log.info('[原生背包] {phase}待识别：{reasons}', phase, JSON.stringify(Object.fromEntries(reasons)));
  return { accepted, counts, reasons };
}

// -1 是明确未找到。字典缺项无独立证据，不能用它覆盖已有记录或消解数量冲突。
export function guardNativeCounts(counts, items, reasons, materials) {
  for (const { name, materialId } of items) {
    const reason = reasons.get(name);
    const uncertain = materials[materialId]?.legacySupplemental || ['无唯一模板','匹配冲突','数量异常','低于已有库存'].includes(reason);
    if (counts[name] === undefined || (uncertain && (counts[name] === -1 || counts[name] === 0))) {
      counts[name] = -2;
    }
  }
  return counts;
}
