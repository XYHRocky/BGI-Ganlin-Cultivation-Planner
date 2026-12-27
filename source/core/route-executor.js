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

/** 旧版原生接口不返回成败：仅用公开小地图定位接口及订阅路线文本进行保守终点复核。 */
const LEGACY_END_RADIUS = 12;
const movementTypes = new Set(['path','target','teleport']);
function point(value) {
  const x = value?.x ?? value?.X, y = value?.y ?? value?.Y;
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? {x,y} : null;
}
function distance(a,b) { return Math.hypot(a.x-b.x,a.y-b.y); }
async function readMapPosition(readPosition,map) {
  try { return point(await readPosition(map)); }
  catch (error) { if (isCancellationError(error)) throw error; return null; }
}
export async function prepareLegacyRouteEndpoint(readText,readPosition) {
  if(typeof readText !== 'function' || typeof readPosition !== 'function') return null;
  let route;
  try { route=JSON.parse(await readText()); }
  catch(error) { if(isCancellationError(error))throw error; return null; }
  const mapField=route?.info?.map_name ?? route?.info?.mapName;
  // BGI 路线文档：未声明地图默认 Teyvat；显式非法值不猜测。
  if(mapField != null && typeof mapField !== 'string')return null;
  const map=mapField?.trim() || 'Teyvat';
  const points=route?.positions;
  if(typeof map !== 'string' || !map.trim() || !Array.isArray(points) || points.length<2)return null;
  const end=point(points.at(-1)),start=point(points[0]);
  // 最后一个点必须确实要求到达，而非朝向、原地动作等；回环路线不能用终点推断。
  if(!end||!start||!movementTypes.has(points.at(-1).type)||distance(start,end)<=LEGACY_END_RADIUS*3)return null;
  const coords=points.map(point);
  if(coords.some(x=>!x))return null;
  // 连续末段的相邻点可以靠近终点，但之前任何另一次到达都使推断有歧义。
  let cluster=coords.length-1;
  while(cluster>0&&distance(coords[cluster-1],end)<=LEGACY_END_RADIUS*2)cluster--;
  if(cluster<1||coords.slice(0,cluster).some(p=>distance(p,end)<=LEGACY_END_RADIUS*2))return null;
  const before=await readMapPosition(readPosition,map);
  if(!before||distance(before,end)<=LEGACY_END_RADIUS*2)return null;
  return {mapName:map,end,before,radius:LEGACY_END_RADIUS};
}
/** 明确 false 不可被推定覆盖；无结果且两次新鲜定位都靠近终点，才按推定方式记CD。 */
export async function resolveRouteCompletionEvidence(nativeResult,prepared,readPosition,pause,{restoreMainUi,diagnose,allowOpaqueLegacyResult=false}={}) {
  const report = (code, detail={}) => { if(typeof diagnose==='function')diagnose({code,...detail}); };
  const nativeType=nativeResult===null?'null':typeof nativeResult;
  if(nativeResult===true)return {kind:'native'};
  if(nativeResult===false){report('native-false',{nativeType});return null;}
  if(nativeResult!==undefined&&nativeResult!==null){
    // 已实机核对0.68.0的RunFileFromUser是Task(void)，JS返回不透明对象，不是失败或成功布尔值。
    // 只在调用方明确识别该旧版时允许不透明对象走后续两次终点定位，不直接承认成功。
    if(!allowOpaqueLegacyResult || nativeType!=='object'){report('native-unknown-type',{nativeType});return null;}
    for(const key of ['success','Success','completed','Completed','isSuccess','IsSuccess']){
      try{if(nativeResult[key]===false){report('native-object-false',{nativeType,key});return null;}}catch(error){if(isCancellationError(error))throw error;}
    }
    report('legacy-opaque-void',{nativeType});
  }
  if(!prepared||typeof readPosition!=='function'||typeof pause!=='function'){report('endpoint-unavailable',{nativeType});return null;}
  // 旧版原生任务返回 void。检查调度器取消状态，回到主界面，等待小地图默认900ms缓存过期。
  // 保留明确失败和取消；绝不按耗时或拾取量来判断路线已完成。
  await pause(10);
  if(typeof restoreMainUi==='function'){
    try{await restoreMainUi();}catch(error){if(isCancellationError(error))throw error;report('main-ui-unavailable',{message:String(error?.message??error)});return null;}
  }
  await pause(1100);
  let previous=null;
  for(let attempt=1;attempt<=3;attempt++){
    const observed=await readMapPosition(readPosition,prepared.mapName);
    const dist=observed?Math.round(distance(observed,prepared.end)*10)/10:null;
    report('position-sample',{nativeType,map:prepared.mapName,attempt,before:prepared.before,end:prepared.end,observed,distance:dist});
    if(observed&&distance(observed,prepared.end)<=prepared.radius){
      if(previous&&distance(previous,observed)<=prepared.radius){
        await pause(10); // 在写CD前再次传播取消。
        return {kind:'endpoint-inferred',mapName:prepared.mapName,end:prepared.end,observed,distance:dist};
      }
      previous=observed;
    }else previous=null;
    if(attempt<3)await pause(1100);
  }
  report('endpoint-unconfirmed',{nativeType,map:prepared.mapName,end:prepared.end});
  return null;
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
