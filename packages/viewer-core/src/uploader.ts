import {
  MeshBasicMaterial,
  type Object3D,
  OrthographicCamera,
  Scene,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/** Half the width of what the uploader's camera sees (metres): any place at all, whole. */
const EVERYWHERE = 100_000;

/**
 * Sends shapes to the graphics card before they're first seen. three.js sends a shape when it
 * first draws it, so walking into a room would send the whole room in one frame. This draws it
 * once ahead of time, all of it, as plain shapes into a picture one pixel big.
 */
export class Uploader {
  private readonly scene = new Scene();
  private readonly plain = new MeshBasicMaterial();
  private readonly camera = new OrthographicCamera(
    -EVERYWHERE,
    EVERYWHERE,
    EVERYWHERE,
    -EVERYWHERE,
    -EVERYWHERE,
    EVERYWHERE,
  );
  private readonly target = new WebGLRenderTarget(1, 1, { depthBuffer: false });

  constructor() {
    this.scene.overrideMaterial = this.plain;
  }

  /** `object` isn't in a scene yet. */
  upload(renderer: WebGLRenderer, object: Object3D) {
    this.scene.add(object);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    this.scene.remove(object);
  }

  dispose() {
    this.plain.dispose();
    this.target.dispose();
  }
}
