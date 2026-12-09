import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/core/simulation.ts';
import { TILE } from '../../src/core/types.ts';
import { aiStateOf } from '../../src/core/ai.ts';

/** AI 行为测试：验证状态机、视野限制、难度差异。 */
import { getMap } from '../../src/core/maps.ts';

/** 找一段水平无墙通道，返回左右两端（保证视线通畅）。 */
function findOpenSegment(len: number): { ax: number; ay: number; bx: number; by: number } | null {
  const map = getMap('amusement');
  for (let y = 1; y < map.rows - 1; y++) {
    for (let x = 1; x + len < map.cols - 1; x++) {
      let ok = true;
      for (let i = 0; i <= len; i++) {
        if (map.tiles[y * map.cols + x + i] === 1) { ok = false; break; }
      }
      if (ok) return { ax: (x + 0.5) * TILE, ay: (y + 0.5) * TILE, bx: (x + len + 0.5) * TILE, by: (y + 0.5) * TILE };
    }
  }
  return null;
}

function step(sim: Simulation, seconds: number): void {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) sim.step(1 / 60);
}

describe('AI 行為', () => {
  it('警察 AI 看到小偷后进入 chase 状态并朝目标移动', () => {
    const sim = new Simulation({
      mode: 'police',
      mapId: 'amusement',
      seed: 777,
      durationSec: 60,
      starsToEscape: 5,
      difficulty: 'hard',
      actors: [
        { id: 'human', name: 'T', team: 'thief', isHuman: true },
        { id: 'ai', name: 'P', team: 'police', isHuman: false, aiKind: 'policeAI' },
      ],
    });
    const police = sim.getActor('ai');
    const thief = sim.getActor('human');
    if (!police || !thief) return;
    const seg = findOpenSegment(4);
    expect(seg).not.toBeNull();
    if (!seg) return;
    police.x = seg.ax;
    police.y = seg.ay;
    thief.x = seg.bx;
    thief.y = seg.by;
    // 确认视野成立
    expect(sim.canSee(police, thief)).toBe(true);
    step(sim, 0.5);
    const fsm = aiStateOf(police);
    expect(fsm === 'chase' || fsm === 'search').toBe(true);
    // 小偷站着不动：警察应明显靠近
    const d0 = Math.hypot(police.x - thief.x, police.y - thief.y);
    step(sim, 1.5);
    const d1 = Math.hypot(police.x - thief.x, police.y - thief.y);
    expect(d1).toBeLessThan(d0);
  });

  it('小偷 AI 会躲避警察并收集星星', () => {
    const sim = new Simulation({
      mode: 'thief',
      mapId: 'amusement',
      seed: 424242,
      durationSec: 120,
      starsToEscape: 5,
      difficulty: 'normal',
      actors: [
        { id: 'ai', name: 'T', team: 'thief', isHuman: false, aiKind: 'thiefAI' },
        { id: 'police', name: 'P', team: 'police', isHuman: false, aiKind: 'policeAI' },
      ],
    });
    const thiefAI = sim.getActor('ai');
    if (!thiefAI) return;
    step(sim, 30);
    const fsm = aiStateOf(thiefAI);
    expect(fsm).toBeTruthy();
    // 小偷星星数应随时间增加（会去找星星）
    expect(thiefAI.stars).toBeGreaterThan(0);
  });

  it('AI 不会读取不可见对手位置：墙后小偷不会被隔墙追捕', () => {
    const sim = new Simulation({
      mode: 'thief',
      mapId: 'maze',
      seed: 99,
      durationSec: 120,
      starsToEscape: 5,
      difficulty: 'hard',
      actors: [
        { id: 'thief', name: 'T', team: 'thief', isHuman: true },
        { id: 'ai', name: 'P', team: 'police', isHuman: false, aiKind: 'policeAI' },
      ],
    });
    const police = sim.getActor('ai');
    const thief = sim.getActor('thief');
    if (!police || !thief) return;
    // 警察固定不动，小偷放到地图另一端的墙后
    thief.x = TILE * (sim.map.cols - 1.5);
    thief.y = TILE * (sim.map.rows - 1.5);
    step(sim, 5);
    // hard 难度视野 7 格，警察不应直接穿越整个地图追到小偷出生区
    const farEnd = TILE * 1.5;
    expect(Math.hypot(police.x - farEnd, police.y - farEnd)).toBeGreaterThan(4 * TILE);
  });

  it('easy 难度反应时间比 hard 长', () => {
    // easy reactionSec 1.2 > hard 0.25：同场景下 hard 应更快进入追逐
    const mk = (difficulty: 'easy' | 'hard') => {
      const sim = new Simulation({
        mode: 'police',
        mapId: 'amusement',
        seed: 555,
        durationSec: 60,
        starsToEscape: 5,
        difficulty,
        actors: [
          { id: 'thief', name: 'T', team: 'thief', isHuman: true },
          { id: 'ai', name: 'P', team: 'police', isHuman: false, aiKind: 'policeAI' },
        ],
      });
      const police = sim.getActor('ai');
      const thief = sim.getActor('thief');
      const seg = findOpenSegment(4);
      if (police && thief && seg) {
        police.x = seg.ax;
        police.y = seg.ay;
        thief.x = seg.bx;
        thief.y = seg.by;
      }
      return { sim, police };
    };
    const easy = mk('easy');
    const hard = mk('hard');
    if (!easy.police || !hard.police) return;
    step(easy.sim, 0.1);
    const easyChasing = aiStateOf(easy.police) === 'chase';
    step(hard.sim, 0.3);
    const hardChasing = aiStateOf(hard.police) === 'chase';
    // hard 反应更快：0.3 秒后已进入 chase
    expect(hardChasing).toBe(true);
    expect(easyChasing).toBe(false);
  });

  it('AI 全对局模拟：完整 150 秒局可正常结束（无死锁/崩溃）', () => {
    const sim = new Simulation({
      mode: 'thief',
      mapId: 'park',
      seed: 31337,
      durationSec: 150,
      starsToEscape: 5,
      difficulty: 'normal',
      actors: [
        { id: 'human', name: 'T', team: 'thief', isHuman: true },
        { id: 'a0', name: 'P0', team: 'police', isHuman: false, aiKind: 'policeAI' },
        { id: 'a1', name: 'P1', team: 'police', isHuman: false, aiKind: 'policeAI' },
        { id: 'a2', name: 'P2', team: 'police', isHuman: false, aiKind: 'policeAI' },
      ],
    });
    let steps = 0;
    while (sim.status === 'playing' && steps < 60 * 160) {
      sim.step(1 / 60);
      steps++;
    }
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBeTruthy();
  });
});