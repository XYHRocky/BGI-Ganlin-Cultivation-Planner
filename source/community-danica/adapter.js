import { runAutoFight } from './src/auto-fight.js';
import { navigateToBoss } from './src/boss-pathing.js';
import { autoNavigateToReward, takeReward } from './src/reward.js';

export const DANICA_BOSS = '嵌合海盘兽';
export function isDanicaCommunityBoss(name, version) {
  return name === DANICA_BOSS && /^v?0\.68\.0(?:\.0)?$/.test(String(version));
}

// Keep the upstream navigation, fight and reward functions; our planner owns the claim limit.
// A reward-page confirmation does not report item counts. The existing final inventory scan does.
export async function runDanicaCommunityBoss(config, dependencies = {}) {
  const go = dependencies.navigateToBoss ?? navigateToBoss;
  const fight = dependencies.runAutoFight ?? runAutoFight;
  const findReward = dependencies.autoNavigateToReward ?? autoNavigateToReward;
  const claim = dependencies.takeReward ?? takeReward;
  const pause = dependencies.pause ?? (() => sleep(1000));
  if (config.bossName !== DANICA_BOSS || !Number.isSafeInteger(config.runCount) || config.runCount < 1)
    throw new Error('达妮卡备用首领配置无效');
  let claimed = 0;
  let insufficientResin = false;
  for (let round = 0; round < config.runCount; round++) {
    await go(DANICA_BOSS);
    await fight({ strategyName: config.strategyName, timeout: 240 });
    await findReward();
    // Never repeat a claim if the author reports insufficient resin or an uncertain result.
    const result = await claim(false);
    if (result === true) { insufficientResin = true; break; }
    if (result !== false) throw new Error('社区首领奖励状态不明确');
    claimed++;
    if (round + 1 < config.runCount) await pause();
  }
  return { claimed, insufficientResin };
}
