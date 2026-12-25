import type { SpaceManifest } from '@ats/space-format';
import { DataTexture, PerspectiveCamera, Scene, Texture, type Vector3 } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// No WebGL here: a stand-in renderer records what the viewer asks of it.
const stub = vi.hoisted(() => ({
  renderers: [] as {
    dispose: ReturnType<typeof vi.fn>;
    forceContextLoss: ReturnType<typeof vi.fn>;
  }[],
  hdr: null as ((texture: unknown) => void) | null,
  /** The viewer's frame loop, and how many pictures it has drawn. */
  frame: null as (() => void) | null,
  drawn: 0,
  /** The drawing buffer the "browser" gives for a canvas size (browsers may give less). */
  grant: (w: number, h: number): [number, number] => [w, h],
}));

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>();
  class StubRenderer {
    domElement = {
      style: {} as Record<string, string>,
      width: 300,
      height: 150,
      addEventListener: () => {},
      removeEventListener: () => {},
      remove: vi.fn(),
    };
    gl = { drawingBufferWidth: 300, drawingBufferHeight: 150 };
    private pixelRatio = 1;
    private size = [300, 150] as [number, number];
    shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false };
    capabilities = { getMaxAnisotropy: () => 16 };
    extensions = { has: () => false };
    info = {
      autoReset: true,
      reset: () => {},
      render: { calls: 0, triangles: 0 },
      memory: { geometries: 0, textures: 0 },
    };
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    constructor() {
      stub.renderers.push(this);
    }
    // Like WebGLRenderer: the canvas is the size times the pixel ratio, and resizing the canvas
    // gets it a new drawing buffer.
    setPixelRatio(ratio: number) {
      this.pixelRatio = ratio;
      this.setSize(...this.size);
    }
    getPixelRatio() {
      return this.pixelRatio;
    }
    setSize(w: number, h: number) {
      this.size = [w, h];
      this.domElement.width = Math.floor(w * this.pixelRatio);
      this.domElement.height = Math.floor(h * this.pixelRatio);
      [this.gl.drawingBufferWidth, this.gl.drawingBufferHeight] = stub.grant(
        this.domElement.width,
        this.domElement.height,
      );
    }
    getContext() {
      return this.gl;
    }
    getDrawingBufferSize(out: { set(w: number, h: number): unknown }) {
      return out.set(this.domElement.width, this.domElement.height);
    }
    setAnimationLoop(frame: (() => void) | null) {
      stub.frame = frame;
    }
    setRenderTarget() {}
    render() {
      stub.drawn++;
    }
    compileAsync() {
      return Promise.resolve();
    }
  }
  class StubPMREM {
    fromScene() {
      return { texture: new three.Texture() };
    }
    fromEquirectangular() {
      return { texture: new three.Texture() };
    }
    dispose() {}
  }
  return { ...three, WebGLRenderer: StubRenderer, PMREMGenerator: StubPMREM };
});

vi.mock('three/examples/jsm/loaders/HDRLoader.js', () => ({
  HDRLoader: class {
    setDataType() {
      return this;
    }
    load(_url: string, onLoad: (texture: unknown) => void) {
      stub.hdr = onLoad;
    }
  },
}));

const { SpaceViewer } = await import('../src/viewer.ts');
const { shareNormals } = await import('../src/pipeline.ts');

const manifest = (hdri = false) =>
  ({
    name: 'Empty',
    floors: [{ key: 'ground', name: 'Ground', elevation: 0 }],
    rooms: [],
    spawns: [],
    links: [],
    lighting: {
      sky: '#dfe8ef',
      ground: '#c8c4b1',
      sunDirection: [0.4, 1, 0.3],
      exposure: 1,
      ...(hdri ? { hdri: { path: 'sky.hdr' } } : {}),
    },
  }) as unknown as SpaceManifest;

const container = (clientWidth = 400, clientHeight = 300) =>
  ({ appendChild: () => {}, clientWidth, clientHeight }) as unknown as HTMLElement;

/** Tells the viewer its container changed size, as a browser would. */
let resized = () => {};

beforeEach(() => {
  stub.renderers.length = 0;
  stub.hdr = null;
  stub.frame = null;
  stub.drawn = 0;
  stub.grant = (w, h) => [w, h];
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false }),
      setTimeout,
      clearTimeout,
    }),
  );
  // Just enough of a canvas for a name tag.
  const context = {
    measureText: () => ({ width: 10 }),
    beginPath() {},
    roundRect() {},
    fill() {},
    fillText() {},
  };
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      pointerLockElement: null,
      createElement: () => ({ getContext: () => context }),
    }),
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        resized = changed;
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('closing the viewer', () => {
  it('gives its WebGL context back straight away', () => {
    const viewer = new SpaceViewer(container(), {
      manifest: manifest(),
      baseUrl: 'http://x/',
      touch: true,
    });
    const renderer = stub.renderers[0];
    viewer.dispose();
    expect(renderer?.dispose).toHaveBeenCalled();
    expect(renderer?.forceContextLoss).toHaveBeenCalledOnce();
  });

  it('frees the studio lighting it was lit from', () => {
    const freed = vi.spyOn(RoomEnvironment.prototype, 'dispose');
    const viewer = new SpaceViewer(container(), {
      manifest: manifest(),
      baseUrl: 'http://x/',
      touch: true,
    });
    expect(freed).toHaveBeenCalledOnce();
    viewer.dispose();
  });

  it('frees a sky that arrives after it closed, instead of showing it', () => {
    const viewer = new SpaceViewer(container(), {
      manifest: manifest(true),
      baseUrl: 'http://x/',
      touch: true,
    });
    viewer.dispose();
    const sky = new DataTexture(new Float32Array(4 * 4 * 4), 4, 1);
    const freed = vi.spyOn(sky, 'dispose');
    stub.hdr?.(sky);
    expect(freed).toHaveBeenCalledOnce();
    expect(viewer.scene.background).not.toBe(sky);
    expect(viewer.scene.environment).not.toBeInstanceOf(Texture);
  });
});

describe('drawing at the size the browser gives', () => {
  // What the viewer draws into, from the canvas through every effect pass.
  const sizes = (viewer: InstanceType<typeof SpaceViewer>) => {
    const { pipeline } = viewer as unknown as {
      pipeline: {
        target: { width: number; height: number };
        gtao: { width: number; height: number };
      } | null;
    };
    const canvas = viewer.renderer.domElement;
    const gl = viewer.renderer.getContext();
    return {
      canvas: [canvas.width, canvas.height],
      drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      effects: [pipeline?.target.width, pipeline?.target.height],
      ambientOcclusion: [pipeline?.gtao.width, pipeline?.gtao.height],
    };
  };
  const open = () =>
    new SpaceViewer(container(2560, 1440), {
      manifest: manifest(),
      baseUrl: 'http://x/',
      quality: 'high',
    });

  it('draws everything at the full size when the browser gives it', () => {
    const viewer = open();
    expect(sizes(viewer)).toEqual({
      canvas: [2560, 1440],
      drawingBuffer: [2560, 1440],
      effects: [2560, 1440],
      ambientOcclusion: [1280, 720],
    });
    viewer.dispose();
  });

  it('draws at the smaller size when the browser gives the canvas fewer pixels', () => {
    // Chrome halves the drawing buffer when graphics memory runs short. Drawing at the size asked
    // for would fill the screen with only the lower-left quarter of the picture (zoomed in 2x).
    stub.grant = (w, h) => [Math.min(w, 1280), Math.min(h, 720)];
    const viewer = open();
    expect(viewer.renderer.getPixelRatio()).toBe(0.5);
    expect(sizes(viewer)).toEqual({
      canvas: [1280, 720],
      drawingBuffer: [1280, 720],
      effects: [1280, 720],
      ambientOcclusion: [640, 360],
    });
    expect(viewer.camera.aspect).toBeCloseTo(2560 / 1440);
    viewer.dispose();
  });

  it('notices when a resolution change mid-walk comes up short, and asks no higher again', () => {
    const viewer = open();
    const projection = viewer.camera.projectionMatrix.clone();
    const setScale = (scale: number) =>
      (viewer as unknown as { setResolutionScale(s: number): void }).setResolutionScale(scale);
    // Frames got slow (a heavy room): dynamic resolution draws fewer pixels, but graphics memory
    // is short and the new drawing buffer comes out smaller still.
    stub.grant = (w, h) => [Math.min(w, 1088), Math.min(h, 612)];
    setScale(0.85);
    expect(sizes(viewer)).toEqual({
      canvas: [1088, 612],
      drawingBuffer: [1088, 612],
      effects: [1088, 612],
      ambientOcclusion: [544, 306],
    });
    // What's on screen is unchanged: only sharpness changes.
    expect(viewer.camera.projectionMatrix.equals(projection)).toBe(true);
    // Smooth again: going back up stops at what the browser could give.
    stub.grant = (w, h) => [w, h];
    setScale(1);
    expect(sizes(viewer).canvas).toEqual([1088, 612]);
    expect(viewer.camera.projectionMatrix.equals(projection)).toBe(true);
    viewer.dispose();
  });
});

/** A place with these rooms (no files: nothing here loads them). */
const withRooms = (rooms: { isOutdoor?: boolean; lightmap?: boolean }[]) =>
  ({
    ...manifest(),
    rooms: rooms.map((r, i) => ({
      key: `room-${i}`,
      floorKey: 'ground',
      name: `Room ${i}`,
      isOutdoor: r.isOutdoor ?? false,
      bounds: { min: [i * 10, 0, 0], max: [i * 10 + 5, 3, 5] },
      neighbors: [],
      doorways: [],
      lods: {
        lod0: { path: 'a.gltf', bytes: 1 },
        lod1: { path: 'b.gltf', bytes: 1 },
        lod2: { path: 'c.gltf', bytes: 1 },
      },
      collision: { path: 'd.gltf', bytes: 1 },
      ...(r.lightmap ? { lightmap: { path: 'l.webp', bytes: 1, intensity: 1 } } : {}),
    })),
  }) as unknown as SpaceManifest;

describe('the sun’s shadows', () => {
  const shadows = (m: SpaceManifest, quality: 'low' | 'mid' | 'high' = 'mid') => {
    const viewer = new SpaceViewer(container(), { manifest: m, baseUrl: 'http://x/', quality });
    const on = viewer.renderer.shadowMap.enabled;
    expect(viewer.stats().sunShadows).toBe(on);
    viewer.dispose();
    return on;
  };

  it('are drawn as you walk where some light isn’t baked', () => {
    expect(shadows(withRooms([{ lightmap: true }, {}]))).toBe(true);
    expect(shadows(withRooms([{ lightmap: true }, { isOutdoor: true, lightmap: true }]))).toBe(
      true,
    );
  });

  it('aren’t where every room is indoors with its light baked (shadows and all)', () => {
    expect(shadows(withRooms([{ lightmap: true }, { lightmap: true }]))).toBe(false);
  });

  it('aren’t on the low tier at all', () => {
    expect(shadows(withRooms([{ isOutdoor: true }]), 'low')).toBe(false);
  });
});

describe('a frame’s cost', () => {
  it('doesn’t work out where every still thing is, every frame', () => {
    const viewer = new SpaceViewer(container(), { manifest: manifest(), baseUrl: 'http://x/' });
    expect(viewer.scene.matrixAutoUpdate).toBe(false);
    viewer.dispose();
  });

  it('draws textures seen at a glance sharply, within what the device can do', () => {
    const level = (quality: 'low' | 'mid' | 'high') => {
      const viewer = new SpaceViewer(container(), {
        manifest: manifest(),
        baseUrl: 'http://x/',
        quality,
      });
      const a = (viewer as unknown as { anisotropy: number }).anisotropy;
      viewer.dispose();
      return a;
    };
    expect(level('high')).toBe(8);
    expect(level('low')).toBe(4);
  });

  it('gives up ambient occlusion before any pixels when frames are slow', () => {
    const viewer = new SpaceViewer(container(), {
      manifest: manifest(),
      baseUrl: 'http://x/',
      quality: 'high',
    });
    const governor = (
      viewer as unknown as { resolution: { frame(ms: number, now: number): boolean } }
    ).resolution;
    expect(viewer.stats().ambientOcclusion).toBe('on');
    let t = 0;
    const slow = (seconds: number) => {
      for (const end = t + seconds * 1000; t < end; ) {
        t += 40;
        governor.frame(40, t);
      }
    };
    slow(1.1);
    expect(viewer.stats()).toMatchObject({ ambientOcclusion: 'off', resolutionScale: 1 });
    // Then pixels (judged a second later: these frames don't get faster, so they come back).
    slow(1);
    expect(viewer.stats().resolutionScale).toBeLessThan(1);
    viewer.dispose();
  });

  /** A place that has all arrived, or not yet, whatever its files. */
  const opening = (rooms = withRooms([{ isOutdoor: true }])) => {
    const m = { ...rooms, spawns: [{ key: 'in', roomKey: 'room-0', position: [2, 0, 2], yaw: 0 }] };
    const viewer = new SpaceViewer(container(), {
      manifest: m as unknown as SpaceManifest,
      baseUrl: 'http://x/',
    });
    let here = false;
    Object.defineProperty(viewer.streamer, 'complete', { get: () => here });
    let now = performance.now();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const run = (frames: number, ms: number) => {
      for (let i = 0; i < frames; i++) {
        now += ms;
        stub.frame?.();
      }
    };
    return { viewer, run, arrive: () => (here = true) };
  };

  it('is spent on loading while the place opens: nothing is drawn behind the loading screen', () => {
    const { viewer, run, arrive } = opening();
    const ready = vi.fn();
    viewer.onReady = ready;
    run(50, 100);
    expect([stub.drawn, ready.mock.calls.length]).toEqual([0, 0]);
    // The first picture is there before anyone is shown in.
    arrive();
    viewer.onReady = () => ready(stub.drawn);
    run(1, 100);
    expect(ready).toHaveBeenCalledWith(1);
    viewer.dispose();
  });

  it('doesn’t count while the place opens, so nobody arrives in a blur', () => {
    const { viewer, run, arrive } = opening();
    run(60, 100);
    arrive();
    run(15, 100); // still settling in
    expect(viewer.stats()).toMatchObject({ resolutionScale: 1, frameMs: 0 });
    run(26, 100); // slow from here on: that counts
    expect(viewer.stats().resolutionScale).toBeLessThan(1);
    expect(viewer.stats().frameMs).toBeCloseTo(100);
    viewer.dispose();
  });

  it('includes the sun’s shadows only when something in them changed', () => {
    const { viewer, run, arrive } = opening();
    const { shadowMap } = viewer.renderer;
    const redrawn = () => {
      const was = shadowMap.needsUpdate;
      shadowMap.needsUpdate = false; // as three.js does once it has drawn them
      return was;
    };
    arrive();
    run(1, 16);
    expect(redrawn()).toBe(true);
    run(5, 16);
    expect(redrawn()).toBe(false);
    // Walking on far enough moves them along; the light keeps its direction.
    const direction = viewer.scene.children
      .filter((o) => (o as { isDirectionalLight?: boolean }).isDirectionalLight)
      .map((o) => {
        const sun = o as unknown as { position: Vector3; target: { position: Vector3 } };
        return () => sun.position.clone().sub(sun.target.position).normalize();
      })[0] as () => Vector3;
    const before = direction();
    viewer.player.teleport([4, 0, 4], 0);
    run(1, 16);
    expect(redrawn()).toBe(true);
    expect(direction().distanceTo(before)).toBeLessThan(1e-6);
    viewer.dispose();
  });

  it('includes a new size, taken as the frame starts so the view never flashes blank', () => {
    const box = { appendChild: () => {}, clientWidth: 400, clientHeight: 300 };
    const viewer = new SpaceViewer(box as unknown as HTMLElement, {
      manifest: manifest(),
      baseUrl: 'http://x/',
    });
    box.clientWidth = 800;
    resized();
    expect(viewer.renderer.domElement.width).toBe(400);
    stub.frame?.();
    expect(viewer.renderer.domElement.width).toBe(800);
    viewer.dispose();
  });

  it('has no ambient occlusion to give up below the high tier', () => {
    const viewer = new SpaceViewer(container(), { manifest: manifest(), baseUrl: 'http://x/' });
    expect(viewer.stats().ambientOcclusion).toBe('none');
    viewer.dispose();
  });
});

describe('which way you face', () => {
  it('turns a place’s spawn facing from degrees', () => {
    const m = {
      ...manifest(),
      spawns: [{ key: 'door', roomKey: 'nowhere', position: [0, 0, 0], yaw: 180 }],
    } as unknown as SpaceManifest;
    const viewer = new SpaceViewer(container(), { manifest: m, baseUrl: 'http://x/' });
    expect(viewer.pose().yaw).toBeCloseTo(Math.PI);
    viewer.dispose();
  });

  it('turns a lift stop’s facing from degrees', () => {
    const viewer = new SpaceViewer(container(), { manifest: manifest(), baseUrl: 'http://x/' });
    const link = {
      key: 'lift',
      kind: 'elevator',
      name: 'Lift',
      stops: [
        { floorKey: 'ground', roomKey: 'a', position: [0, 0, 0], yaw: 0 },
        { floorKey: 'ground', roomKey: 'b', position: [0, 3, 0], yaw: 90 },
      ],
    } as const;
    viewer.rideLift(link as never, 1);
    expect(viewer.pose().yaw).toBeCloseTo(Math.PI / 2);
    viewer.dispose();
  });
});

describe('contact shadows', () => {
  it('pass on which way surfaces face, for three.js’s smoothing pass to read', () => {
    const gtao = new GTAOPass(new Scene(), new PerspectiveCamera(), 1, 1);
    const before = gtao.pdMaterial.fragmentShader;
    shareNormals(gtao);
    const after = gtao.pdMaterial.fragmentShader;
    // Three.js updates may rename what this relies on; then this needs another look.
    expect(before.match(/exel\.rgb/g)).toHaveLength(3);
    expect(after.match(/exel\.aaa/g)).toHaveLength(3);
    expect(gtao.gtaoMaterial.fragmentShader).toContain('#ifndef FRAGMENT_OUTPUT');
    expect(gtao.pdMaterial.uniforms.tNormal?.value).toBe(gtao.gtaoRenderTarget.texture);
    gtao.dispose();
  });
});
