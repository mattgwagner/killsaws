// Saw arms and crushers do their damage per engagement (#10): a held saw bottoms out
// in the spot it is cutting, and a held crusher stops doing work once the beak has
// sunk in. Bounds are stated here, not derived from a run.
import { describe, expect, it } from 'vitest';
import { Match } from '../src/sim/match';
import { rosterById } from '../src/sim/roster';
import { armHead, frameOf } from '../src/sim/blueprint';
import { IN } from '../src/sim/parts';

/** Attacker at the origin facing +x, the target parked nose-on in front of its weapon, nobody driving. */
async function setup(attacker: string, target = 'duck') {
  const m = await Match.create([rosterById(attacker)!, rosterById(target)!], { hazards: false, humans: [true, true] });
  while (m.phase !== 'fight') m.step();
  const [a, t] = m.bots;
  a.body.setTranslation({ x: 0, y: a.pos.y, z: 0 }, true);
  a.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  t.body.setTranslation({ x: a.half.x + t.half.x + 0.08, y: t.pos.y, z: 0 }, true);
  t.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  run(m, 0.5);
  return m;
}
function run(m: Match, seconds: number, weapon = false) {
  for (let i = 0; i < Math.round(seconds * 240); i++) {
    m.setInput(0, { throttle: 0, turn: 0, weapon });
    m.setInput(1, { throttle: 0, turn: 0, weapon: false });
    m.step();
  }
}
const dealt = (m: Match) => m.bots[0].damageDealt;

describe('saw arm (#10)', () => {
  for (const id of ['skorpios', 'sawblaze']) {
    it(`${id}: a 10 s hold on a still target bottoms out in one spot instead of cutting 10 s of wattage`, async () => {
      const m = await setup(id);
      const w = m.bots[0].design.weapon;
      if (w.type !== 'hammer') throw new Error('not a saw arm');
      run(m, 1, true);
      const first = dealt(m);
      expect(first, 'the saw reached the target').toBeGreaterThan(w.energy * 0.9);
      run(m, 9, true);
      // the drop, then at most a few kJ of plunge; the old flat 9 kW was 90 kJ over the same hold
      expect(dealt(m)).toBeLessThan(w.energy + 6000);
      // and the last 5 s of the hold add nearly nothing: the blade is at full depth with no fresh plate
      const before = dealt(m);
      run(m, 5, true);
      expect(dealt(m) - before).toBeLessThan(500);
      m.dispose();
    }, 60_000);
  }

  it('lifting and re-dropping into the same cut lands the drop again but cuts nothing new', async () => {
    const m = await setup('skorpios');
    const w = m.bots[0].design.weapon;
    if (w.type !== 'hammer') throw new Error('not a saw arm');
    run(m, 6, true);
    const held = dealt(m);
    run(m, 1, false);
    run(m, 2, true);
    const again = dealt(m) - held;
    expect(again).toBeGreaterThan(w.energy * 0.5);
    expect(again).toBeLessThan(w.energy * 1.1 + 1000);
    m.dispose();
  }, 60_000);
});

describe('saw arm stops on the target (#20)', () => {
  // the blade used to swing to its strike angle whatever was under it, through the other robot's deck
  for (const id of ['skorpios', 'sawblaze']) {
    it(`${id}: a held saw rests on the target's top, no deeper than a full cut (3 cm)`, async () => {
      const m = await setup(id);
      const [a, t] = m.bots;
      const bp = a.design.chassis.blueprint!, arm = bp.arm!;
      run(m, 4, true);
      const deg = arm.rest + (arm.strike - arm.rest) * a.actuator!.pos;
      const head = armHead(bp, deg), r = (arm.head.size[0] * IN) / 2;
      const f = frameOf(t.design.chassis.blueprint!);
      // every point along the blade's lower rim that is over the target's deck, against the deck under it
      let closest = Infinity;
      for (let i = -20; i <= 20; i++) {
        const dx = (i / 20) * r * 0.98;
        const rim = a.toWorld({ x: head.x + dx, y: head.y - Math.sqrt(r * r - dx * dx), z: 0 });
        const under = t.toLocal(rim);
        if (under.x < f.minX || under.x > f.maxX) continue;
        const gap = rim.y - t.toWorld({ x: under.x, y: f.top(under.x), z: under.z }).y;
        expect(gap, `the blade sank through the deck at ${dx.toFixed(3)} m along the rim`).toBeGreaterThan(-0.03 - 0.005);
        closest = Math.min(closest, gap);
      }
      expect(closest, 'the blade came down onto the deck').toBeLessThan(0.01);
      m.dispose();
    }, 60_000);

    it(`${id}: with nothing under it the arm still comes all the way down`, async () => {
      const m = await setup(id);
      const t = m.bots[1];
      t.body.setTranslation({ x: 3, y: t.pos.y, z: 2 }, true);
      run(m, 1, true);
      expect(m.bots[0].actuator!.pos).toBeCloseTo(1, 3);
      expect(m.bots[0].damageDealt).toBe(0);
      m.dispose();
    }, 60_000);
  }
});

describe('saw arm cuts only when held, and sinks into its own cut (#20 review)', () => {
  it('sawblaze: a target up on the scoop under the parked blade takes no saw damage with the weapon off', async () => {
    const m = await setup('sawblaze');
    const t = m.bots[1];
    const y = t.pos.y + 0.15, x = t.pos.x - 0.05;
    for (let i = 0; i < 480; i++) {
      t.body.setTranslation({ x, y, z: 0 }, true);
      t.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      m.setInput(0, { throttle: 0, turn: 0, weapon: false });
      m.setInput(1, { throttle: 0, turn: 0, weapon: false });
      m.step();
    }
    expect(m.bots[0].damageDealt).toBe(0);
    m.dispose();
  }, 60_000);

  it('skorpios: holding the saw down, the arm comes lower as the blade cuts in', async () => {
    const m = await setup('skorpios');
    run(m, 1, true);
    const first = m.bots[0].actuator!.pos;
    run(m, 7, true);
    expect(m.bots[0].actuator!.pos).toBeGreaterThan(first + 0.005);
    m.dispose();
  }, 60_000);
});

describe('crusher (#10)', () => {
  it('Quantum: a 10 s grip does one bite of work (force × the beak sinking a few cm), not 10 s of wattage', async () => {
    const m = await setup('quantum');
    const w = m.bots[0].design.weapon;
    if (w.type !== 'crusher') throw new Error('not a crusher');
    run(m, 10, true);
    const bite = dealt(m);
    expect(bite, 'the beak closed on the target').toBeGreaterThan(w.force * 0.01);
    // 155 kN through at most 3 cm; the old 9.3 kW for 10 s was 93 kJ
    expect(bite).toBeLessThan(w.force * 0.03);
    // opening the jaw and biting again does another bite's work
    run(m, 1, false);
    run(m, 2, true);
    expect(dealt(m) - bite).toBeGreaterThan(w.force * 0.01);
    expect(dealt(m) - bite).toBeLessThan(w.force * 0.03);
    m.dispose();
  }, 60_000);
});
