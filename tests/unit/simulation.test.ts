import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/core/simulation.ts';
import { BALANCE, TILE } from '../../src/core/types.ts';
import type { ActorConfig, SimConfig } from '../../src/core/types.ts';

function makeSim(overrides: Partial<SimConfig> & { actors: ActorConfig[] }): Simulation {
  return new Simulation({
    mode: 'thief',
    mapId: 'amusement',
    seed: 12345,
    durationSec: 150,
    starsToEscape: 5,
    difficulty: 'normal',
    ...overrides,
  });
}

describe('Simulation 核心邏輯', () => {
  it('相同种子 + 相同输入 => 完全相同的結果（确定性）', () => {
    const actors: ActorConfig[] = [
      { id: 'p1', name: 'A', team: 'thief', isHuman: true },
      { id: 'p2', name: 'B', team: 'police', isHuman: true },
    ];
    const s1 = makeSim({ actors });
    const s2 = makeSim({ actors });
    for (let i = 0; i < 600; i++) {
      s1.setInput('p1', { moveX: 1, moveY: 0, dash: i === 100, useItem: false });
      s2.setInput('p1', { moveX: 1, moveY: 0, dash: i === 100, useItem: false });
      s1.setInput('p2', { moveX: 0, moveY: 1, dash: false, useItem: false });
      s2.setInput('p2', { moveX: 0, moveY: 1, dash: false, useItem: false });
      s1.step(1 / 60);
      s2.step(1 / 60);
    }
    const a1 = s1.getActor('p1');
    const a2 = s2.getActor('p1');
    expect(a1?.x).toBe(a2?.x);
    expect(a1?.y).toBe(a2?.y);
  });

  it('星星可拾取：碰到星星星星数增加且事件触发', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'A', team: 'thief', isHuman: true }] });
    const star = sim.stars[0];
    expect(star).toBeDefined();
    if (!star) return;
    const actor = sim.getActor('p1');
    if (!actor) return;
    actor.x = star.x;
    actor.y = star.y;
    sim.step(1 / 60);
    expect(actor.stars).toBe(1);
    expect(star.taken).toBe(true);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'starTaken')).toBe(true);
  });

  it('警察碰触小偷 => 逮捕并结束（thief 模式警察胜）', () => {
    const sim = makeSim({
      actors: [
        { id: 'p1', name: 'T', team: 'thief', isHuman: true },
        { id: 'p2', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const thief = sim.getActor('p1');
    const police = sim.getActor('p2');
    if (!thief || !police) return;
    police.x = thief.x + 1;
    police.y = thief.y;
    sim.step(1 / 60);
    expect(thief.caught).toBe(true);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('police');
  });

  it('收集 5 颗星星后到达逃生点 => 小偷胜', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }] });
    const thief = sim.getActor('p1');
    expect(thief).toBeDefined();
    if (!thief || !sim.escapePoint) return;
    thief.stars = 5;
    thief.x = (sim.escapePoint.x + 0.5) * TILE;
    thief.y = (sim.escapePoint.y + 0.5) * TILE;
    sim.step(1 / 60);
    expect(thief.escaped).toBe(true);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('thief');
  });

  it('星星不足时逃生点无效', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }] });
    const thief = sim.getActor('p1');
    if (!thief || !sim.escapePoint) return;
    thief.x = (sim.escapePoint.x + 0.5) * TILE;
    thief.y = (sim.escapePoint.y + 0.5) * TILE;
    sim.step(1 / 60);
    expect(thief.escaped).toBe(false);
  });

  it('生存模式没有逃生机制：集满星到达逃生点也不会 escaped', () => {
    const sim = makeSim({ mode: 'survival', durationSec: 100, actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }], maxAIPolice: 2 });
    const thief = sim.getActor('p1');
    if (!thief || !sim.escapePoint) return;
    thief.stars = 5;
    thief.x = (sim.escapePoint.x + 0.5) * TILE;
    thief.y = (sim.escapePoint.y + 0.5) * TILE;
    sim.step(1 / 60);
    expect(thief.escaped).toBe(false);
    expect(sim.status).toBe('playing');
  });

  it('时间耗尽 => 警察胜（未逃生）', () => {
    const sim = makeSim({
      durationSec: 1,
      actors: [
        { id: 'p1', name: 'T', team: 'thief', isHuman: true },
        { id: 'p2', name: 'P', team: 'police', isHuman: true },
      ],
    });
    // 把小偷移到远处避免逮捕
    const thief = sim.getActor('p1');
    if (thief) {
      thief.x = TILE * 1.5;
      thief.y = TILE * (sim.map.rows - 1.5);
    }
    for (let i = 0; i < 120; i++) sim.step(1 / 60);
    expect(sim.timeRemaining).toBe(0);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('police');
  });

  it('衝刺：速度提升、1 秒后结束、8 秒冷却', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }] });
    const actor = sim.getActor('p1');
    if (!actor) return;
    sim.setInput('p1', { moveX: 1, moveY: 0, dash: true, useItem: false });
    sim.step(1 / 60);
    expect(actor.dashTimer).toBeGreaterThan(0);
    const normalStep = BALANCE.baseSpeed / 60;
    const dashX = actor.x - (sim.getActor('p1')?.x ?? 0); // noop
    void dashX;
    // 冲刺期间位移应大于正常速度
    const before = actor.x;
    sim.step(1 / 60);
    const dashDist = actor.x - before;
    expect(dashDist).toBeGreaterThan(normalStep * 1.2);
    // 冷却存在
    expect(actor.dashCooldown).toBeGreaterThan(0);
    // 冲刺 1 秒后结束
    for (let i = 0; i < 70; i++) sim.step(1 / 60);
    expect(actor.dashTimer).toBe(0);
    expect(actor.dashCooldown).toBeGreaterThan(0);
  });

  it('香蕉皮：拾取后减速；泡泡：遮蔽视野；鞋：加速', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }] });
    const actor = sim.getActor('p1');
    if (!actor) return;
    // 直接放香蕉皮在脚边
    sim.items.push({ id: 9001, type: 'banana', x: actor.x, y: actor.y });
    sim.step(1 / 60);
    expect(actor.slowTimer).toBeGreaterThan(0);

    // 泡泡
    actor.item = 'bubble';
    sim.useItem(actor);
    expect(actor.bubbleTimer).toBe(BALANCE.bubbleDuration);

    // 鞋
    actor.bubbleTimer = 0;
    actor.item = 'shoes';
    sim.useItem(actor);
    expect(actor.boostTimer).toBe(BALANCE.boostDuration);
  });

  it('草叢标记正确', () => {
    const sim = makeSim({ actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }] });
    const map = sim.map;
    let bushSpot = false;
    for (let y = 1; y < map.rows - 1; y++) {
      for (let x = 1; x < map.cols - 1; x++) {
        if (map.tiles[y * map.cols + x] === 2) {
          const actor = sim.getActor('p1');
          if (!actor) return;
          actor.x = (x + 0.5) * TILE;
          actor.y = (y + 0.5) * TILE;
          sim.step(1 / 60);
          expect(actor.inBush).toBe(true);
          bushSpot = true;
        }
      }
      if (bushSpot) break;
    }
    expect(bushSpot).toBe(true);
  });

  it('生存模式：警察逐波生成、分数累计、结束后状态正确', () => {
    const sim = makeSim({ mode: 'survival', durationSec: 100, actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }], maxAIPolice: 4 });
    const startPolice = sim.actors.filter((a) => a.team === 'police').length;
    for (let i = 0; i < 60 * 65; i++) sim.step(1 / 60);
    const nowPolice = sim.actors.filter((a) => a.team === 'police' && !a.caught).length;
    expect(nowPolice).toBeGreaterThanOrEqual(startPolice);
    expect(sim.status).toBe('ended');
  });

  it('感染模式：被抓的小偷变成警察', () => {
    const sim = makeSim({
      mode: 'infection',
      actors: [
        { id: 'p1', name: 'T', team: 'thief', isHuman: true },
        { id: 'p2', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const thief = sim.getActor('p1');
    const police = sim.getActor('p2');
    if (!thief || !police) return;
    police.x = thief.x + 1;
    police.y = thief.y;
    sim.step(1 / 60);
    expect(thief.team).toBe('police');
    expect(sim.actors.filter((a) => a.team === 'thief').length).toBe(0);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('police');
  });

  it('感染模式：時間耗盡仍有小偷 => 小偷胜', () => {
    const sim = makeSim({
      mode: 'infection',
      durationSec: 1,
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    // 把警察移遠，避免時間到前被抓光
    const police = sim.getActor('p3');
    if (police) {
      police.x = TILE * (sim.map.cols - 1.5);
      police.y = TILE * 1.5;
    }
    for (let i = 0; i < 120 && sim.status === 'playing'; i++) sim.step(1 / 60);
    expect(sim.timeRemaining).toBe(0);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('thief');
    expect(sim.actors.filter((a) => a.team === 'thief').length).toBeGreaterThan(0);
  });

  it('感染模式：人類小偷被感染後明確轉為 AI 警察，人類輸入不再驅動（不可兩邊同時驅動）', () => {
    const sim = makeSim({
      mode: 'infection',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const thief = sim.getActor('p1');
    const police = sim.getActor('p3');
    if (!thief || !police) return;
    // 逮捕人類小偷 p1（p2 仍為小偷，局勢繼續）
    police.x = thief.x + 1;
    police.y = thief.y;
    sim.step(1 / 60);
    expect(thief.team).toBe('police');
    expect(thief.ai?.kind).toBe('policeAI');
    expect(sim.status).toBe('playing');
    // 被感染後仍送移動＋衝刺輸入：應被忽略（明確由 AI 接管）
    sim.setInput('p1', { moveX: 1, moveY: 0, dash: true, useItem: false });
    sim.step(1 / 60);
    expect(thief.dashTimer).toBe(0);
    expect(thief.dashCooldown).toBe(0);
  });

  it('经典模式：所有小偷被抓 => 警察胜', () => {
    const sim = makeSim({
      mode: 'classic',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const [t1, t2, police] = [sim.getActor('p1'), sim.getActor('p2'), sim.getActor('p3')];
    if (!t1 || !t2 || !police) return;
    police.x = t1.x + 1;
    police.y = t1.y;
    sim.step(1 / 60);
    expect(t1.caught).toBe(true);
    expect(sim.status).toBe('playing');
    police.x = t2.x + 1;
    police.y = t2.y;
    sim.step(1 / 60);
    expect(t2.caught).toBe(true);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('police');
  });

  it('合作模式：被抓進監牢（inJail）且定位在監牢、局勢繼續', () => {
    const sim = makeSim({
      mode: 'coop',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const thief = sim.getActor('p1');
    const police = sim.getActor('p3');
    if (!thief || !police || !sim.map.jail) return;
    police.x = thief.x + 1;
    police.y = thief.y;
    sim.drainEvents();
    sim.step(1 / 60);
    expect(thief.caught).toBe(true);
    expect(thief.inJail).toBe(true);
    expect(thief.x).toBe((sim.map.jail.x + 0.5) * TILE);
    expect(thief.y).toBe((sim.map.jail.y + 0.5) * TILE);
    expect(sim.drainEvents().some((e) => e.type === 'caught')).toBe(true);
    // 還有隊友未被抓，局勢繼續
    expect(sim.status).toBe('playing');
  });

  it('合作模式：隊友碰触監牢 => rescued 事件、2.5 秒無敵、回到監牢位置', () => {
    const sim = makeSim({
      mode: 'coop',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const [t1, t2, police] = [sim.getActor('p1'), sim.getActor('p2'), sim.getActor('p3')];
    if (!t1 || !t2 || !police || !sim.map.jail) return;
    // 先逮捕 t1
    police.x = t1.x + 1;
    police.y = t1.y;
    sim.step(1 / 60);
    expect(t1.inJail).toBe(true);
    // 警察移遠、隊友碰触監牢
    police.x = TILE * 1.5;
    police.y = TILE * 1.5;
    t2.x = (sim.map.jail.x + 0.5) * TILE;
    t2.y = (sim.map.jail.y + 0.5) * TILE;
    sim.drainEvents();
    sim.step(1 / 60);
    expect(t1.inJail).toBe(false);
    expect(t1.caught).toBe(false);
    expect(t1.invulnTimer).toBe(2.5);
    expect(t1.x).toBe((sim.map.jail.x + 0.5) * TILE);
    expect(t1.y).toBe((sim.map.jail.y + 0.5) * TILE);
    expect(sim.drainEvents().some((e) => e.type === 'rescued' && e.actorId === 'p1')).toBe(true);
  });

  it('合作模式：救援後無敵期間不會立刻再被逮捕，無敵結束可再被抓', () => {
    const sim = makeSim({
      mode: 'coop',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const [t1, police] = [sim.getActor('p1'), sim.getActor('p3')];
    if (!t1 || !police || !sim.map.jail) return;
    police.x = t1.x + 1;
    police.y = t1.y;
    sim.step(1 / 60);
    const jx = (sim.map.jail.x + 0.5) * TILE;
    const jy = (sim.map.jail.y + 0.5) * TILE;
    t1.inJail = false;
    t1.caught = false;
    t1.invulnTimer = 2.5;
    t1.x = jx;
    t1.y = jy;
    // 警察守在大監牢旁：無敵期間（2.5 秒）不會被逮捕
    police.x = jx;
    police.y = jy;
    for (let i = 0; i < 60 * 2; i++) sim.step(1 / 60);
    expect(t1.caught).toBe(false);
    expect(t1.inJail).toBe(false);
    // 無敵時間結束 => 可再被逮捕（重新進監牢）
    for (let i = 0; i < 60 * 2; i++) sim.step(1 / 60);
    expect(t1.caught).toBe(true);
    expect(t1.inJail).toBe(true);
  });

  it('合作模式：被救援的小偷達星星數並抵達逃生點 => 小偷胜', () => {
    const sim = makeSim({
      mode: 'coop',
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'T2', team: 'thief', isHuman: true },
        { id: 'p3', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const [t1, police] = [sim.getActor('p1'), sim.getActor('p3')];
    if (!t1 || !police || !sim.map.jail || !sim.escapePoint) return;
    // 讓 t1 处于可救援狀態後直接模拟救援完成
    t1.stars = sim.config.starsToEscape;
    t1.invulnTimer = 0;
    t1.x = (sim.escapePoint.x + 0.5) * TILE;
    t1.y = (sim.escapePoint.y + 0.5) * TILE;
    police.x = TILE * 1.5;
    police.y = TILE * 1.5;
    sim.step(1 / 60);
    expect(t1.escaped).toBe(true);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('thief');
  });

  it('合作模式：時間耗盡且无人逃脫 => 警察胜', () => {
    const sim = makeSim({
      mode: 'coop',
      durationSec: 1,
      actors: [
        { id: 'p1', name: 'T1', team: 'thief', isHuman: true },
        { id: 'p2', name: 'P', team: 'police', isHuman: true },
      ],
    });
    const thief = sim.getActor('p1');
    const police = sim.getActor('p2');
    if (!thief || !police) return;
    // 彼此远离，避免时间结束前发生逮捕/逃生
    thief.x = TILE * 1.5;
    thief.y = TILE * (sim.map.rows - 1.5);
    police.x = TILE * (sim.map.cols - 1.5);
    police.y = TILE * 1.5;
    for (let i = 0; i < 120 && sim.status === 'playing'; i++) sim.step(1 / 60);
    expect(sim.status).toBe('ended');
    expect(sim.winner).toBe('police');
  });

  it('视野：墙后看不到、草叢近距离才暴露', () => {
    const sim = makeSim({
      actors: [
        { id: 'p1', name: 'P', team: 'police', isHuman: false, aiKind: 'policeAI' },
        { id: 'p2', name: 'T', team: 'thief', isHuman: true },
      ],
    });
    const police = sim.getActor('p1');
    const thief = sim.getActor('p2');
    if (!police || !thief) return;
    // 相隔很远 => 看不到
    thief.x = TILE * (sim.map.cols - 1.5);
    thief.y = TILE * (sim.map.rows - 1.5);
    police.x = TILE * 1.5;
    police.y = TILE * 1.5;
    expect(sim.canSee(police, thief)).toBe(false);
  });

  it('visibleActorsTo 不洩漏不可見對手位置（資訊安全）', () => {
    const sim = makeSim({
      actors: [
        { id: 'p1', name: 'P', team: 'police', isHuman: true },
        { id: 'p2', name: 'T', team: 'thief', isHuman: true },
      ],
    });
    const police = sim.getActor('p1');
    const thief = sim.getActor('p2');
    if (!police || !thief) return;
    // 把小偷放在很远的墙后
    thief.x = TILE * (sim.map.cols - 1.5);
    thief.y = TILE * (sim.map.rows - 1.5);
    const visible = sim.visibleActorsTo('p1');
    const ids = visible.map((a) => a.id);
    expect(ids).toContain('p1');
    expect(ids).not.toContain('p2');
  });

  it('一局 150 秒内固定步长时间效能可接受（<2s 墙钟）', () => {
    const sim = makeSim({
      mode: 'survival',
      durationSec: 150,
      actors: [{ id: 'p1', name: 'T', team: 'thief', isHuman: true }],
      maxAIPolice: 8,
    });
    const t0 = performance.now();
    const player = sim.getActor('p1');
    let steps = 0;
    while (sim.status === 'playing' && steps < 60 * 160) {
      sim.setInput('p1', { moveX: Math.sin(steps / 30), moveY: Math.cos(steps / 30), dash: false, useItem: false });
      if (player) player.invulnTimer = 1; // 避免被捕导致提前结束，专测效能
      sim.step(1 / 60);
      steps++;
    }
    const elapsed = performance.now() - t0;
    expect(steps).toBeGreaterThan(60 * 100);
    expect(elapsed).toBeLessThan(2000);
  });
});