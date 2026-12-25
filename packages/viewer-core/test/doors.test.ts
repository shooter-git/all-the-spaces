import type { SpaceManifest } from '@ats/space-format';
import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SwingingDoors } from '../src/doors.ts';

const place = {
  rooms: [
    {
      key: 'hall',
      doorways: [
        {
          kind: 'door',
          to: 'study',
          position: [0, 0, 0],
          normal: [0, 0, 1],
          width: 0.9,
          height: 2,
        },
      ],
    },
  ],
} as unknown as SpaceManifest;

describe('swinging doors', () => {
  it('say when one moved (the sun’s shadows are drawn again only then)', () => {
    let now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const doors = new SwingingDoors(place);
    const run = (seconds: number, people: Vector3[]) => {
      let moved = false;
      for (let t = 0; t < seconds; t += 0.016) {
        now += 16;
        moved = doors.update(0.016, people);
      }
      return moved;
    };
    const someone = new Vector3(0, 0, 1);
    const angle = () => doors.root.children[0]?.rotation.y ?? 0;
    const shut = angle();
    expect(run(0.1, [])).toBe(false);
    expect(run(0.1, [someone])).toBe(true);
    // Comes to rest wide open, and shut again once they've gone.
    expect(run(4, [someone])).toBe(false);
    expect(Math.abs(angle() - shut)).toBeCloseTo((95 * Math.PI) / 180, 2);
    expect(run(1.4, [])).toBe(true);
    expect(run(5, [])).toBe(false);
    expect(angle()).toBeCloseTo(shut);
    vi.restoreAllMocks();
  });
});
