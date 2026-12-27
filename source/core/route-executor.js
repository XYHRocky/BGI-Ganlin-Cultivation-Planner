import { collectCraftingMaterialIds } from './crafting.js';
import { createExecutionOutcome } from './execution-outcome.js';
import { ExecutionError, isCancellationError } from './error-classifier.js';

/** 将已发现路线转换为执行配置；文件路径由原生 AutoPathing 接口校验。 */
export function buildRouteExecutionPlan(routes, settings, recipes = {}) {
  const groupedByRoute = new Map();
  for (const route of routes?.matched ?? []) {
    if (!isRouteTypeEnabled(route.type, settings)) continue;
    const partyName = route.type === 'localSpecialty'
      ? settings.gatheringTeamName?.trim()
      : settings.monsterTeamName?.trim();
    if (!partyName) {
      const label = route.type === 'localSpecialty' ? '采集队伍' : '怪物材料队伍';
      throw new ExecutionError(`路线“${route.name}”未配置${label}`, {
        code: 'config_invalid', stage: 'preflight', severity: 'warning',
      });
    }
    if (!Array.isArray(route.paths) || route.paths.length === 0) {
      throw new ExecutionError(`路线“${route.name}”没有可执行的 JSON 文件`, {
        code: 'config_invalid', stage: 'preflight', severity: 'warning',
      });
    }
    const pathsByNormalizedName = new Map();
    for (const path of route.paths) {
      const normalizedPath = path.replaceAll('/', '\\').toLowerCase();
      if (!pathsByNormalizedName.has(normalizedPath)) pathsByNormalizedName.set(normalizedPath, path);
    }
    const normalizedPaths = [...pathsByNormalizedName.keys()].sort();
    const key = `${route.type}\u0000${partyName}\u0000${normalizedPaths.join('\u0001')}`;
    if (!groupedByRoute.has(key)) {
      groupedByRoute.set(key, {
        type: route.type,
        partyName,
        paths: [...pathsByNormalizedName.values()],
        materialMap: new Map(),
        cultivationPriority: route.cultivationPriority ?? 0,
      });
    }
    const group = groupedByRoute.get(key);
    group.cultivationPriority = Math.min(group.cultivationPriority, route.cultivationPriority ?? 0);
    group.materialMap.set(route.materialId, {
      materialId: route.materialId,
      name: route.name,
      shortage: route.shortage,
    });
  }

  return [...groupedByRoute.values()].map((group) => {
    const materials = [...group.materialMap.values()];
    const requirements = new Map(materials.map((item) => [item.materialId, 1]));
    return {
      type: group.type,
      cultivationPriority: group.cultivationPriority,
      partyName: group.partyName,
      paths: group.paths,
      materials,
      name: materials.map((item) => item.name).join('、'),
      scanMaterialIds: collectCraftingMaterialIds(requirements, recipes),
    };
  }).sort((left, right) => left.cultivationPriority - right.cultivationPriority);
}

function isRouteTypeEnabled(routeType, settings) {
  const splitSetting = routeType === 'localSpecialty'
    ? settings.gatheringRouteExecutionEnabled
    : settings.monsterRouteExecutionEnabled;
  return splitSetting === undefined
    ? settings.routeExecutionEnabled === true
    : splitSetting === true;
}

/** 已订阅路线必须从 User/AutoPathing 根目录执行，不能按当前 JS 脚本目录解析。 */
export async function runSubscribedRouteFile(pathing, routePath) {
  if (!pathing?.isFile?.(routePath)) {
    throw new Error(`已订阅路线文件不存在：${routePath}`);
  }
  if (typeof pathing.runFileFromUser !== 'function') {
    throw new Error('当前 BetterGI 不支持从 User/AutoPathing 执行订阅路线');
  }
  return await pathing.runFileFromUser(routePath);
}

/** 旧版采集逻辑：原生路线正常返回后，按前后位置变化记录冷却。
 * 与成熟采集脚本一致：无法定位且运行超过 10 秒时，使用耗时兜底。
 * 明确失败或用户取消不写入 CD；不再检查路线几何形状、唯一终点或双坐标。
 */
function point(value) {
  const x = value?.x ?? value?.X, y = value?.y ?? value?.Y;
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? {x,y} : null;
}
async function readMapPosition(readPosition,map,method) {
  try { return point(await readPosition(map,method)); }
  catch (error) { if (isCancellationError(error)) throw error; return null; }
}
export async function prepareLegacyRouteMovement(readText,readPosition) {
  if(typeof readText !== 'function') return null;
  let route;
  try { route=JSON.parse(await readText()); }
  catch(error) { if(isCancellationError(error))throw error; return null; }
  const mapField=route?.info?.map_name ?? route?.info?.mapName;
  if(mapField != null && typeof mapField !== 'string')return null;
  const mapName=mapField?.trim() || 'Teyvat';
  const method=route?.info?.map_match_method || '';
  const before=typeof readPosition==='function' ? await readMapPosition(readPosition,mapName,method) : null;
  return {mapName,method,before};
}
export async function resolveRouteCompletionEvidence(nativeResult,prepared,readPosition,pause,{
  restoreMainUi,diagnose,allowOpaqueLegacyResult=false,cooldownEnabled=true,startedAtMs,now=Date.now
}={}) {
  const report=(code,detail={})=>{if(typeof diagnose==='function')diagnose({code,...detail});};
  if(typeof pause==='function')await pause(10); // propagate cancellation
  if(nativeResult===false){report('native-false');return null;}
  if(nativeResult===true)return {kind:'native'};
  if(nativeResult!==undefined&&nativeResult!==null){
    if(typeof nativeResult!=='object'||!allowOpaqueLegacyResult){report('native-unknown-type',{nativeType:typeof nativeResult});return null;}
    for(const key of ['success','Success','completed','Completed','isSuccess','IsSuccess']){
      try{if(nativeResult[key]===false){report('native-object-false',{key});return null;}}catch(error){if(isCancellationError(error))throw error;}
    }
  }
  // CD disabled: retain upstream route behavior; a normally returned call is logged, not CD.
  if(!cooldownEnabled)return {kind:'native-returned'};
  if(!prepared)return null;
  if(typeof restoreMainUi==='function'){
    try{await restoreMainUi();}catch(error){if(isCancellationError(error))throw error;report('main-ui-unavailable');return null;}
  }
  const after=typeof readPosition==='function'?await readMapPosition(readPosition,prepared.mapName,prepared.method):null;
  const before=prepared.before;
  if(typeof pause==='function')await pause(10);
  if(before&&after){
    const distance=Math.hypot(before.x-after.x,before.y-after.y);
    report('legacy-moved',{distance});
    return distance>=5?{kind:'legacy-movement',mapName:prepared.mapName,distance}:null;
  }
  const elapsedMs=Number.isFinite(startedAtMs)?now()-startedAtMs:0;
  report('legacy-position-unavailable',{elapsedMs});
  return elapsedMs>10000?{kind:'legacy-duration-fallback',elapsedMs}:null;
}

/** 将整次运行结束时的背包总差值回填到路线记录。 */
export function applyFinalRouteInventoryGains(records, before, after, { unreliableMaterialIds = [] } = {}) {
  const unreliableIds = new Set(unreliableMaterialIds.map(String));
  return records.map((record) => {
    const unattempted = ['party', 'preflight'].includes(record.stage) || record.status === 'skipped';
    const routeMaterials = (record.materials ?? []).map((item) => {
      const previous = before[item.materialId];
      const current = after[item.materialId];
      const gained = !unattempted && !unreliableIds.has(String(item.materialId))
        && Number.isInteger(previous) && Number.isInteger(current) && current > previous
        ? current - previous
        : 0;
      return { ...item, gained };
    });
    const gained = Object.fromEntries(routeMaterials.map((item) => [item.name, item.gained]));
    if (record.status === 'failed' || unattempted) return { ...record, materials: routeMaterials, gained };
    const confirmedGain = routeMaterials.some((item) => item.gained > 0);
    const quantityUnknown = routeMaterials.some((item) => unreliableIds.has(String(item.materialId)));
    const reason = quantityUnknown ? '前后背包数量无法确认，不将未知数量当作零增长'
      : '全部任务结束后的背包复核未确认到材料增长';
    return {
      ...record,
      ...createExecutionOutcome({
        taskId: record.taskId ?? `route:${record.type}:${record.name}`,
        taskType: 'route',
        targetName: record.name,
        status: confirmedGain ? 'completed' : 'unconfirmed',
        code: confirmedGain ? 'reward_confirmed' : quantityUnknown ? 'quantity_unknown' : 'reward_unconfirmed',
        stage: 'reward',
        severity: confirmedGain ? 'info' : 'warning',
        message: confirmedGain ? '已由全部任务结束后的背包差值确认路线收益' : reason,
        evidence: {
          ...(record.evidence ?? {}),
          inventoryGains: gained,
        },
        startedAt: record.startedAt ?? null,
        endedAt: new Date().toISOString(),
      }),
      reason: confirmedGain ? null : reason,
      materials: routeMaterials,
      gained,
    };
  });
}
