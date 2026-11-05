/**
 * LIFE LEVEL: derived purely from total XP earned through habits, study,
 * workouts and goals. Independent from BODY LEVEL (weight milestones, Phase 4).
 *
 * XP required to reach level n (n >= 1): 100 * (n-1)^2  -> L1=0, L2=100, L3=400, L4=900 ...
 */
export interface LifeLevelInfo {
  level: number;
  totalXp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progress: number; // 0..1
}

export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  return 100 * (level - 1) ** 2;
}

export function getLifeLevel(totalXp: number): LifeLevelInfo {
  const xp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 1;
  while (xpRequiredForLevel(level + 1) <= xp) level++;
  const floor = xpRequiredForLevel(level);
  const ceil = xpRequiredForLevel(level + 1);
  const span = ceil - floor;
  return {
    level,
    totalXp: xp,
    xpIntoLevel: xp - floor,
    xpForNextLevel: span,
    progress: span === 0 ? 0 : (xp - floor) / span,
  };
}
