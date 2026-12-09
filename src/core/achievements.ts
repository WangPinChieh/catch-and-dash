/** 最小存檔介面（避免 core 相依 save 模块，server 与前端共用 core）。 */
export interface AchievementHost {
  stats: { matches: number; wins: number; dashUses: number };
  achievements: Record<string, number>;
  unlocks: string[];
}

/**
 * 成就定義：全部為非能力型獎勵（帽子、服装、稱號），無付費或抽獎機制。
 */
export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  /** 解鎖的造型獎勵 */
  reward: { type: 'hat' | 'title'; value: string };
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-play', title: '初次出擊', description: '完成第一局遊戲', reward: { type: 'hat', value: 'red' } },
  { id: 'first-win', title: '初試啼聲', description: '贏得第一場勝利', reward: { type: 'hat', value: 'blue' } },
  { id: 'first-escape', title: '脫逃大師', description: '第一次成功逃生', reward: { type: 'hat', value: 'green' } },
  { id: 'star-collector', title: '星星收藏家', description: '單局收集 5 顆星星', reward: { type: 'hat', value: 'yellow' } },
  { id: 'ten-matches', title: '活躍玩家', description: '累計遊玩 10 局', reward: { type: 'title', value: '好朋友' } },
  { id: 'five-wins', title: '常勝軍', description: '累計獲勝 5 場', reward: { type: 'hat', value: 'purple' } },
  { id: 'survivor-10', title: '生存專家', description: '生存模式收集 10 顆星星', reward: { type: 'hat', value: 'orange' } },
  { id: 'speed-dash', title: '飛毛腿', description: '使用衝刺 20 次', reward: { type: 'title', value: '飛毛腿' } },
];

export function checkAchievements(data: AchievementHost, result: {
  won: boolean;
  escaped: boolean;
  stars: number;
  survivalScore?: number;
  dashUses?: number;
}): string[] {
  const newly: string[] = [];
  const tryUnlock = (id: string, ok: boolean) => {
    if (ok && !data.achievements[id]) {
      data.achievements[id] = Date.now();
      const def = ACHIEVEMENTS.find((a) => a.id === id);
      if (def && !data.unlocks.includes(def.reward.value)) data.unlocks.push(def.reward.value);
      newly.push(id);
    }
  };
  tryUnlock('first-play', data.stats.matches >= 1);
  tryUnlock('first-win', result.won);
  tryUnlock('first-escape', result.escaped);
  tryUnlock('star-collector', result.stars >= 5);
  tryUnlock('ten-matches', data.stats.matches >= 10);
  tryUnlock('five-wins', data.stats.wins >= 5);
  tryUnlock('survivor-10', (result.survivalScore ?? 0) >= 10);
  tryUnlock('speed-dash', data.stats.dashUses >= 20);
  return newly;
}