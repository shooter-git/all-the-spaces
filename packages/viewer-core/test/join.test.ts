import {
  BoxGeometry,
  Group,
  type InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { drawApart, drawnIn, JOINED_LAYER, joinAlike } from '../src/join.ts';
import { RoomObjects } from '../src/objects.ts';
import { freeze } from '../src/streamer.ts';

/** A box as a model has it: one shape in one material. */
const box = () => {
  const geometry = new BoxGeometry(0.5, 0.5, 0.5);
  geometry.clearGroups();
  return geometry;
};

const thing = (key: string, color: string, x: number, material = {}) => {
  const mesh = new Mesh(box(), new MeshStandardMaterial({ color, ...material }));
  mesh.position.set(x, 0, -2);
  mesh.userData.objectKey = key;
  return mesh;
};

const drawn = (room: Group) => drawnIn(room).children as Mesh[];

describe('drawing what looks alike at once', () => {
  it('joins things that differ in colour and shine, keeping each where and how it was', () => {
    const room = new Group();
    room.position.set(3, 0, 0); // what's joined is in the room's own space
    const red = thing('chair', '#ff0000', 0, { roughness: 0.2, metalness: 1 });
    const blue = thing('stool', '#0000ff', 1, { roughness: 0.8 });
    room.add(red, blue);
    const [joined, ...more] = joinAlike(room);
    expect(more).toEqual([]);
    expect(drawn(room)).toEqual([joined]);
    const { position, color, shine } = (joined as Mesh).geometry.attributes;
    expect(position?.count).toBe(48);
    expect([color?.getX(0), color?.getZ(0)]).toEqual([1, 0]);
    expect([color?.getX(24), color?.getZ(24)]).toEqual([0, 1]);
    expect(shine?.getX(0)).toBeCloseTo(0.2, 4);
    expect(shine?.getY(0)).toBe(1);
    expect(shine?.getX(24)).toBeCloseTo(0.8, 4);
    (joined as Mesh).geometry.computeBoundingBox();
    const bounds = (joined as Mesh).geometry.boundingBox;
    expect(bounds?.min.x).toBeCloseTo(-0.25);
    expect(bounds?.max.x).toBeCloseTo(1.25);
  });

  it('leaves alone what looks different: glass, another texture, its own shader, far apart', () => {
    const room = new Group();
    const own = thing('screen', '#fff', 2);
    (own.material as MeshStandardMaterial).onBeforeCompile = () => {};
    const things = [
      thing('wall', '#fff', 0),
      thing('pane', '#fff', 1, { transparent: true, opacity: 0.2 }),
      thing('pane-2', '#fff', 1, { transparent: true, opacity: 0.2 }),
      thing('picture', '#fff', 1, { map: new Texture() }),
      own,
      thing('fence', '#fff', 60),
    ];
    room.add(...things);
    expect(joinAlike(room)).toEqual([]);
    expect(drawn(room)).toEqual(things);
  });

  it('keeps small things together, so they can be left out from afar', () => {
    const room = new Group();
    const cup = (x: number) => {
      const mesh = thing('cup', '#fff', x);
      mesh.scale.setScalar(0.1);
      return mesh;
    };
    room.add(cup(0), cup(0.2), thing('desk', '#fff', 0.5), thing('chair', '#fff', 1));
    expect(joinAlike(room).map((m) => m.userData.small)).toEqual([true, false]);
  });

  it('turns a mirrored shape’s triangles round, so it isn’t inside out', () => {
    const room = new Group();
    const mirrored = thing('left', '#fff', 1);
    mirrored.scale.x = -1;
    room.add(thing('right', '#fff', 0), mirrored);
    const geometry = (joinAlike(room)[0] as Mesh).geometry;
    const { position, normal } = geometry.attributes;
    const at = (i: number) =>
      new Vector3().fromBufferAttribute(position as never, geometry.index?.getX(i) as number);
    for (let i = 0; i < (geometry.index?.count ?? 0); i += 3) {
      const face = at(i + 1)
        .sub(at(i))
        .cross(at(i + 2).sub(at(i)));
      const n = new Vector3().fromBufferAttribute(
        normal as never,
        geometry.index?.getX(i) as number,
      );
      expect(face.dot(n)).toBeGreaterThan(0);
    }
  });

  it('still lets you point at each thing, and draws one by itself when it glows', () => {
    const root = new Group();
    const room = new Group();
    const chair = thing('chair', '#f00', 0);
    const stool = thing('stool', '#00f', 1);
    room.add(chair, stool);
    const joined = joinAlike(room)[0] as Mesh;
    freeze(room);
    root.add(room);
    const camera = new PerspectiveCamera(60, 2, 0.05, 200);
    camera.updateMatrixWorld();
    const objects = new RoomObjects(root, false);
    const rect = { left: 0, top: 0, width: 200, height: 100 } as DOMRect;
    expect(objects.pick(camera, 100, 50, rect)).toBe('chair');

    objects.setHighlighted(['chair']);
    expect(chair.layers.mask).toBe(1);
    expect(stool.layers.mask).toBe(1 << JOINED_LAYER);
    // Gone from the joined shape: every triangle of its part is a point.
    const corners = [...(joined.geometry.index?.array ?? [])];
    expect(new Set(corners.slice(0, 36)).size).toBe(1);
    expect(new Set(corners.slice(36)).size).toBe(24);
    expect(objects.pick(camera, 100, 50, rect)).toBe('chair');
    drawApart(chair); // again: nothing more to do
    // One halo, all its layers drawn at once.
    const halos = chair.children.filter((c) => c.userData.halo) as InstancedMesh[];
    expect(halos.map((h) => h.count)).toEqual([6]);
  });
});
