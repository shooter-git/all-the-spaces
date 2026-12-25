import {
  BufferAttribute,
  BufferGeometry,
  type InstancedMesh,
  InterleavedBufferAttribute,
  MathUtils,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  Object3D,
  type SkinnedMesh,
  Sphere,
} from 'three';
import { SMALL_THING_M } from './rooms.ts';

/**
 * Shapes drawn as part of a joined one are on this layer: not drawn (cameras look at layer 0),
 * but still where they were for pointing at.
 */
export const JOINED_LAYER = 1;
/** Things further apart than this (metres) aren't joined, so what's behind you isn't drawn. */
const CELL_M = 8;
/** Shapes with more triangles than this stay as they are: joining would only copy them. */
const DENSE_TRIANGLES = 10_000;
/** What a joined shape can carry over from the ones it's made of. */
const CARRIED = new Set(['position', 'normal', 'color', 'uv', 'uv1', 'uv2', 'uv3']);
/** What may differ between materials that are drawn together: it's written on the shape instead. */
const WRITTEN = new Set(['color', 'roughness', 'metalness', 'vertexColors']);
/** Materials whose colour, roughness and metalness work as they do in `written`. */
const KNOWN = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial']);
/** What says nothing about how a material looks. */
const IGNORED = new Set(['uuid', 'name', 'version', 'userData', '_listeners']);

type Plain = MeshStandardMaterial | MeshBasicMaterial;

/** Where a shape is in the joined one it's drawn with. */
interface Part {
  joined: Mesh;
  start: number;
  count: number;
}
const parts = new WeakMap<Mesh, Part>();

/**
 * Draws what looks alike in a room all at once. Every shape drawn is a separate order to the
 * graphics card, and on many computers giving the orders takes longer than carrying them out: a
 * furnished place has thousands of plain pieces (a chair's legs, a shelf's boards) that differ only
 * in colour and shine. Those are written on the shape itself, and the pieces become one.
 *
 * The pieces stay in the room, unseen, so things can still be pointed at. Call it once a room's
 * materials are settled and before it's drawn; the room must not move in relation to its parent.
 */
export function joinAlike(room: Object3D): Mesh[] {
  room.updateMatrixWorld(true);
  const alike = new Map<string, Mesh[]>();
  const visit = (o: Object3D) => {
    if (!o.visible) return;
    if (o instanceof Mesh) {
      const look = lookOf(o);
      if (look) {
        const same = alike.get(look);
        if (same) same.push(o);
        else alike.set(look, [o]);
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(room);

  const made: Mesh[] = [];
  for (const meshes of alike.values()) if (meshes.length > 1) made.push(join(room, meshes));
  if (made.length) room.add(...made);
  return made;
}

/**
 * Everything drawn in a room, to go through as one thing (say, to build shaders for): not the
 * shapes that are drawn as part of another. They all stay where they are.
 */
export function drawnIn(room: Object3D): Object3D {
  const drawn = new Object3D();
  room.traverse((o) => {
    if (o instanceof Mesh && o.layers.isEnabled(0)) drawn.children.push(o);
  });
  return drawn;
}

/** Whether something is only there to be drawn: it isn't a thing in the room. */
export const isDrawingOnly = (o: Object3D) => Boolean(o.userData.halo || o.userData.joined);

/** Draws a shape by itself again (say, because it's about to look different from the others). */
export function drawApart(mesh: Mesh) {
  const part = parts.get(mesh);
  if (!part) return;
  parts.delete(mesh);
  mesh.layers.set(0);
  // Its triangles in the joined shape become points: nothing is drawn there any more.
  const index = part.joined.geometry.index as BufferAttribute;
  index.array.fill(index.getX(part.start), part.start, part.start + part.count);
  index.addUpdateRange(part.start, part.count);
  index.needsUpdate = true;
}

/** Each kind of material as it comes, before anything is set. */
const usuals = new Map<string, Map<string, unknown>>();
function usualOf(material: Plain): Map<string, unknown> {
  let usual = usuals.get(material.type);
  if (!usual) {
    const fresh = new (material.constructor as new () => Plain)();
    usual = new Map(Object.entries(fresh).map(([name, value]) => [name, describe(value)]));
    usuals.set(material.type, usual);
  }
  return usual;
}

/** A setting, as something that can be compared: itself, or what it says when it's an object. */
function describe(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const { uuid, toArray } = value as { uuid?: string; toArray?: () => number[] };
  if (uuid) return uuid; // a texture
  return toArray ? toArray.call(value).join() : JSON.stringify(value);
}

const sphere = new Sphere();

/** The same for shapes that can be drawn together; null for one that's drawn by itself. */
function lookOf(mesh: Mesh): string | null {
  const { geometry, material } = mesh;
  if (isDrawingOnly(mesh) || mesh.layers.mask !== 1 || mesh.renderOrder !== 0) return null;
  if ((mesh as Partial<InstancedMesh>).isInstancedMesh) return null;
  if ((mesh as Partial<SkinnedMesh>).isSkinnedMesh) return null;
  if (Array.isArray(material) || geometry.groups.length) return null;
  const index = geometry.index;
  if (!index || index.count > DENSE_TRIANGLES * 3) return null;
  if (geometry.drawRange.start !== 0 || geometry.drawRange.count !== Number.POSITIVE_INFINITY)
    return null;
  if (Object.keys(geometry.morphAttributes).length) return null;
  const attributes = Object.keys(geometry.attributes);
  if (!geometry.attributes.position || attributes.some((a) => !CARRIED.has(a))) return null;
  // Glass is drawn from the back to the front, so each pane has to stay a thing of its own.
  if (material.transparent) return null;
  if (!KNOWN.has(material.type)) return null;

  // Only what isn't as it comes is worth saying: there are dozens of settings, and most are.
  const usual = usualOf(material as Plain);
  const look: string[] = [];
  for (const name in material) {
    if (!Object.hasOwn(material, name) || WRITTEN.has(name) || IGNORED.has(name)) continue;
    const value = material[name as keyof typeof material] as unknown;
    if (typeof value === 'function') return null; // its own shader
    if (value === usual.get(name)) continue;
    const said = describe(value);
    if (said !== usual.get(name)) look.push(`${name}:${said}`);
  }
  const { r, g, b } = (material as Plain).color;
  if (Math.max(r, g, b) > 1) return null;

  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  sphere.copy(geometry.boundingSphere as Sphere).applyMatrix4(mesh.matrixWorld);
  const { x, y, z } = sphere.center;
  return [
    ...[x, y, z].map((v) => Math.floor(v / CELL_M)),
    // Small things are left out from afar (see `RoomStreamer.look`), so they stay together.
    sphere.radius < SMALL_THING_M,
    mesh.castShadow,
    mesh.receiveShadow,
    ...attributes.filter((a) => a !== 'color').sort(),
    material.type,
    ...look,
  ].join('|');
}

type Stored = BufferAttribute | InterleavedBufferAttribute;

/** An attribute's numbers as they're stored, and how to read them (much quicker than `getX`). */
function numbers(a: Stored) {
  const interleaved = a instanceof InterleavedBufferAttribute;
  const array = interleaved ? a.data.array : a.array;
  return {
    array,
    count: a.count,
    stride: interleaved ? a.data.stride : a.itemSize,
    offset: interleaved ? a.offset : 0,
    scale: a.normalized ? MathUtils.denormalize(1, array as Int16Array) : 1,
  };
}

/** Makes one shape, in the room's own space, of shapes that look alike. */
function join(room: Object3D, meshes: Mesh[]): Mesh {
  const first = meshes[0] as Mesh;
  let vertices = 0;
  let corners = 0;
  for (const { geometry } of meshes) {
    vertices += geometry.attributes.position?.count ?? 0;
    corners += geometry.index?.count ?? 0;
  }
  const carried = Object.keys(first.geometry.attributes).filter((a) => a.startsWith('uv'));
  const lit = Boolean(first.geometry.attributes.normal);
  const positions = new Float32Array(vertices * 3);
  const normals = new Int16Array(lit ? vertices * 4 : 0);
  const colors = new Uint16Array(vertices * 4);
  const shiny = 'roughness' in (first.material as Plain);
  const shine = new Uint16Array(shiny ? vertices * 2 : 0);
  const uvs = carried.map(() => new Float32Array(vertices * 2));
  const index = vertices > 65_535 ? new Uint32Array(corners) : new Uint16Array(corners);

  const fromRoom = room.matrixWorld.clone().invert();
  const place = new Matrix4();
  const turn = new Matrix3();
  let at = 0;
  let start = 0;
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const material = mesh.material as Plain;
    const corner = geometry.index as BufferAttribute;
    const position = numbers(geometry.attributes.position as Stored);
    place.multiplyMatrices(fromRoom, mesh.matrixWorld);
    const m = place.elements;
    for (let i = 0; i < position.count; i++) {
      const from = position.offset + i * position.stride;
      const x = (position.array[from] as number) * position.scale;
      const y = (position.array[from + 1] as number) * position.scale;
      const z = (position.array[from + 2] as number) * position.scale;
      const to = (at + i) * 3;
      positions[to] = m[0] * x + m[4] * y + m[8] * z + m[12];
      positions[to + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      positions[to + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    if (lit) {
      const normal = numbers(geometry.attributes.normal as Stored);
      const n = turn.getNormalMatrix(place).elements;
      for (let i = 0; i < position.count; i++) {
        const from = normal.offset + i * normal.stride;
        const x = normal.array[from] as number;
        const y = normal.array[from + 1] as number;
        const z = normal.array[from + 2] as number;
        const nx = n[0] * x + n[3] * y + n[6] * z;
        const ny = n[1] * x + n[4] * y + n[7] * z;
        const nz = n[2] * x + n[5] * y + n[8] * z;
        const scale = 32_767 / (Math.hypot(nx, ny, nz) || 1);
        const to = (at + i) * 4;
        normals[to] = Math.round(nx * scale);
        normals[to + 1] = Math.round(ny * scale);
        normals[to + 2] = Math.round(nz * scale);
      }
    }
    const { r, g, b } = material.color;
    const [red, green, blue] = [r, g, b].map((c) => Math.round(c * 65_535)) as [
      number,
      number,
      number,
    ];
    for (let to = at * 4; to < (at + position.count) * 4; to += 4) {
      colors[to] = red;
      colors[to + 1] = green;
      colors[to + 2] = blue;
      colors[to + 3] = 65_535;
    }
    if (material.vertexColors && geometry.attributes.color) {
      const paint = numbers(geometry.attributes.color as Stored);
      for (let i = 0; i < position.count; i++) {
        for (let k = 0; k < 3; k++) {
          const from = paint.offset + i * paint.stride + k;
          const to = (at + i) * 4 + k;
          colors[to] = Math.round(
            (colors[to] as number) * (paint.array[from] as number) * paint.scale,
          );
        }
      }
    }
    if ('roughness' in material) {
      const roughness = Math.round(material.roughness * 65_535);
      const metalness = Math.round(material.metalness * 65_535);
      for (let to = at * 2; to < (at + position.count) * 2; to += 2) {
        shine[to] = roughness;
        shine[to + 1] = metalness;
      }
    }
    carried.forEach((name, u) => {
      const uv = numbers(geometry.attributes[name] as Stored);
      const out = uvs[u] as Float32Array;
      for (let i = 0; i < position.count; i++) {
        const from = uv.offset + i * uv.stride;
        out[(at + i) * 2] = (uv.array[from] as number) * uv.scale;
        out[(at + i) * 2 + 1] = (uv.array[from + 1] as number) * uv.scale;
      }
    });
    // A mirrored shape's triangles go round the other way.
    const [second, third] = place.determinant() < 0 ? [2, 1] : [1, 2];
    for (let i = 0; i < corner.count; i += 3) {
      index[start + i] = at + (corner.array[i] as number);
      index[start + i + 1] = at + (corner.array[i + second] as number);
      index[start + i + 2] = at + (corner.array[i + third] as number);
    }
    at += position.count;
    start += corner.count;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (lit) geometry.setAttribute('normal', new BufferAttribute(normals, 4, true));
  geometry.setAttribute('color', new BufferAttribute(colors, 4, true));
  if (shiny) geometry.setAttribute('shine', new BufferAttribute(shine, 2, true));
  carried.forEach((name, u) => {
    geometry.setAttribute(name, new BufferAttribute(uvs[u] as Float32Array, 2));
  });
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeBoundingSphere();

  const joined = new Mesh(geometry, written(first.material as Plain));
  joined.name = 'joined';
  joined.userData.joined = true;
  joined.userData.small = sphereOf(first) < SMALL_THING_M;
  joined.castShadow = first.castShadow;
  joined.receiveShadow = first.receiveShadow;
  joined.raycast = () => {}; // the shapes it's made of are pointed at, not this

  let from = 0;
  for (const mesh of meshes) {
    const count = mesh.geometry.index?.count ?? 0;
    parts.set(mesh, { joined, start: from, count });
    from += count;
    mesh.layers.set(JOINED_LAYER);
  }
  return joined;
}

function sphereOf(mesh: Mesh): number {
  return (mesh.geometry.boundingSphere?.radius ?? 0) * mesh.matrixWorld.getMaxScaleOnAxis();
}

/** A material that takes its colour, roughness and metalness from the shape it's on. */
function written(like: Plain): Plain {
  const material = like.clone();
  material.color.set(1, 1, 1);
  material.vertexColors = true;
  if (!('roughness' in material)) return material;
  material.roughness = 1;
  material.metalness = 1;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 shine;\nvarying vec2 vShine;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = shine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vShine;')
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor *= vShine.x;',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor *= vShine.y;',
      );
  };
  material.customProgramCacheKey = () => 'shine';
  return material;
}
