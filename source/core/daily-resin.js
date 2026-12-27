import { estimateDomainResin } from './estimate.js';
import { compileEntry } from './resin-queue.js';
import { getTaskPolicyType } from './resin-policy-v2.js';
import { isBossTaskEnabled } from './boss-executor.js';
import { combineRunExecutions, createRunExecution, createExecutionOutcome } from './execution-outcome.js';
import { canContinueRoutesAfterResin, isCancellationError } from './error-classifier.js';

// 两版 JS 宿主没有公开原粹数值接口。只接受大地图顶栏唯一、完整的 N/200。
export function parseOriginalResin(lines) {
  const values = lines.map(s => String(s).replace(/\s/g, '').replace('／','/'))
    .filter(s => /^\d{1,3}\/200$/.test(s)).map(s => Number(s.split('/')[0]));
  return values.length === 1 && values[0] <= 200 ? values[0] : null;
}

export async function readMapResin({ home, press, wait, capture, Rect, ocr, log }) {
  await home();
  let cancelled = false;
  try {
    press('M');
    await wait(1100);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await wait(550);
      const screen = capture();
      let bar;
      try {
        const width = Number(screen.Width), height = Number(screen.Height);
        const left = Math.floor(width * 0.50);
        bar = screen.DeriveCrop(new Rect(left, 0, width - left, Math.round(height * 0.12)));
        const hits = bar.FindMulti(ocr);
        const lines = [];
        for (let i = 0; i < hits.Count; i++) {
          const region = hits[i];
          try { lines.push(region.Text); } finally { region.Dispose(); }
        }
        const value = parseOriginalResin(lines);
        if (value != null) return value;
      } finally {
        bar?.Dispose();
        screen.Dispose();
      }
    }
  } catch (error) {
    cancelled = isCancellationError(error);
    if (cancelled) throw error;
    log.warn('[长期计划] 地图树脂识别失败，跳过树脂支出');
  } finally {
    if (!cancelled) await home();
  }
  return null;
}

export function fallbackTask(settings, today, materials, artifacts, version) {
  const value = settings.dailyFallback ?? '保留树脂';
  const task = { dailyFallback: true, day: today, status: 'supported', materials: [], shortage: 0 };
  if (value === '保留树脂') return null;
  if (['经验花（允许已有浓缩）','摩拉花（允许已有浓缩）'].includes(value)) {
    return { ...task, executionType: 'leyLine', materialName: value.startsWith('经验') ? '启示之花' : '藏金之花' };
  }
  const [kind, name] = value.split('｜');
  if (kind === '圣遗物') {
    // 官方 0.69 GameTask/AutoTrackPath/Assets/tp.json，肇史之遗、遥天奉翠华引。仅用于备用。
    if (name === '影蚀的遗伤（0.69+）') {
      const match = /^v?0\.(\d+)\./.exec(String(version));
      if (!match || Number(match[1]) < 69) return null;
      return { ...task, executionType: 'artifactDomain', domainName: '影蚀的遗伤' };
    }
    if (artifacts.domains.includes(name)) return { ...task, executionType: 'artifactDomain', domainName: name };
  }
  if (kind === '培养') {
    const match = Object.values(materials).find(m => m.status === 'supported' && m.executionType === 'domain'
      && m.domainName === name && m.openDays?.includes(today)
      && (today !== 0 || String(m.sundaySelectedValue) === String(settings.dailySunday ?? '1')));
    if (match) return { ...task, executionType: 'domain', domainName: name, sundaySelectedValue: match.sundaySelectedValue };
  }
  return null;
}

function selectCandidates(plan, settings, policy) {
  const candidates = plan.todayQueue.filter(t => t.status === 'supported' &&
    (t.executionType === 'domain' || (t.executionType === 'boss' && isBossTaskEnabled(t, settings))));
  if (policy.mode !== 'custom') return candidates;
  return candidates.sort((a,b) => policy.taskOrder.indexOf(getTaskPolicyType(a)) - policy.taskOrder.indexOf(getTaskPolicyType(b)));
}

function compileDailyEntry(task, points, settings, domainPolicy) {
  if (task.executionType === 'leyLine') {
    return { task, queueId: 'leyLine:' + task.materialName, category: 'leyLine', config: {},
      maxClaims: points / 20, maxResin: points, resinBudget: { maxResin: points, plannedResin: points,
        unallocatedResin: 0, allocations: [{ type: 'original20', label: '原粹等价', count: points / 20, pointsPerUse: 20 }] } };
  }
  const category = getTaskPolicyType(task);
  const policy = { taskLimits: { [category]: { maxResin: points } } };
  const options = task.dailyFallback ? { ...settings, artifactDomainEnabled: true,
    artifactTeamName: settings.artifactTeamName?.trim() || settings.domainTeamName,
    artifactCombatStrategyName: settings.artifactCombatStrategyName?.trim() || settings.domainCombatStrategyName } : settings;
  return { ...compileEntry(task, policy, options, domainPolicy), daily: true };
}

// 用本次读取的余额编译每一项，后续任务重新读数。授权上限、预分配、观测值分别记录。
export async function runDailyResin({ plan, settings, recipes, domainPolicy, fallback, read, execute, entries, log }) {
  const policy = settings.resinPolicyV2;
  const tasks = selectCandidates(plan, settings, policy);
  if (fallback) tasks.push(fallback);
  const results = [];
  const used = new Set();
  let remaining = await read();
  const before = remaining;
  if (before != null) log.info('[长期计划] 当前原粹 {amount}，先处理今日可执行培养缺口', before);
  for (const task of tasks) {
    if (remaining == null || remaining < 20) break;
    const category = getTaskPolicyType(task);
    const unit = category === 'boss' ? 40 : 20;
    if (remaining < unit) continue;
    if (!task.dailyFallback && used.has(category)) continue;
    const limit = !task.dailyFallback || category === 'artifactDomain'
      ? policy.taskLimits[category]?.maxResin : null;
    const need = !task.dailyFallback && task.executionType === 'domain'
      ? estimateDomainResin(task, recipes) : remaining;
    const points = Math.floor(Math.min(remaining, limit ?? remaining, need) / unit) * unit;
    if (points < unit) continue;
    const entry = compileDailyEntry(task, points, settings, domainPolicy);
    entries.push(entry);
    log.info('[长期计划] {kind} {name}，预分配至多 {cap} 原粹，实际消耗待核对',
      task.dailyFallback ? '备用' : '培养', task.domainName ?? task.bossName ?? task.materialName, entry.maxResin);
    const result = await execute(entry);
    results.push(result);
    if (result.tasks[0]) Object.assign(result.tasks[0].evidence, {
      originalBefore: remaining, originalAfter: null, dailyFallback: !!task.dailyFallback,
    });
    if (result.code === 'native_unsupported') continue;
    if (result.status === 'failed' || !canContinueRoutesAfterResin(result)) break;
    if (policy.mode === 'custom' || entry.config.testSingleRun) used.add(category);
    const previous = remaining;
    remaining = await read();
    if (result.tasks[0]) result.tasks[0].evidence.originalAfter = remaining;
    log.info('[长期计划] 原粹观测 {before} → {after}（可能含自然恢复）', previous, remaining ?? '未确认');
    if (remaining == null || task.dailyFallback) break;
    if (result.code === 'no_resin' && remaining >= unit) break;
    if (result.status === 'unconfirmed' && remaining >= previous && result.code !== 'no_resin') break;
  }
  const combined = results.length ? combineRunExecutions(results) : createRunExecution({
    status: 'skipped', code: before == null ? 'resin_unreadable' : before < 20 ? 'no_resin' : 'no_candidate',
    message: before == null ? '原粹读数未确认，未支出' : before < 20 ? '原粹不足一次，未补充' : '没有可执行需求，保留原粹',
  });
  if (remaining == null) combined.warnings.push(createExecutionOutcome({ status: 'unconfirmed',
    code: 'resin_unreadable', stage: 'inventory', message: '无法确认原粹余额，停止后续树脂任务' }));
  if (!results.length) log.info('[长期计划] {reason}', combined.message);
  return combined;
}
