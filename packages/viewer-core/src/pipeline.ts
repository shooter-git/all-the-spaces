import {
  DepthTexture,
  HalfFloatType,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** How dark ambient occlusion may make a corner (0 to 1). */
const OCCLUSION = 0.85;

/**
 * How the high tier draws: the scene once, with smooth edges and more range than a screen shows;
 * then soft contact shadows (ambient occlusion) worked out from its depth; then both together
 * onto the canvas, brought into the screen's range. three.js's own passes would draw every object
 * a second time for the shadows' sake, and keep two large multisampled pictures instead of one.
 */
export class ScenePipeline {
  /** What the scene is drawn into (shaders are built for where they draw: see `compile`). */
  readonly target: WebGLRenderTarget;
  /** Contact shadows: turned off when frames are slow. */
  occlusion = true;
  private readonly gtao: GTAOPass;
  private readonly screen: FullScreenQuad;
  private readonly finish: ShaderMaterial;
  private readonly size = new Vector2();

  constructor(
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
  ) {
    const depthTexture = new DepthTexture(1, 1);
    this.target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture });
    this.gtao = new GTAOPass(scene, camera, 1, 1, { depthTexture });
    this.gtao.output = GTAOPass.OUTPUT.Off; // `finish` puts it on the picture
    this.gtao.updateGtaoMaterial({
      radius: 0.35,
      distanceExponent: 1.5,
      thickness: 1,
      scale: 1,
      samples: 16,
    });
    this.gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: 16,
    });
    shareNormals(this.gtao);
    this.finish = new ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        tOcclusion: { value: this.gtao.gtaoMap },
        occlusion: { value: OCCLUSION },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        #include <common>
        #include <dithering_pars_fragment>
        uniform sampler2D tScene;
        uniform sampler2D tOcclusion;
        uniform float occlusion;
        varying vec2 vUv;
        void main() {
          vec3 light = texture2D(tScene, vUv).rgb;
          light *= mix(1.0, texture2D(tOcclusion, vUv).r, occlusion);
          gl_FragColor = vec4(light, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <dithering_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
      // A trace of noise, finer than the eye sees, so soft light on a plain wall has no bands.
      dithering: true,
    });
    this.screen = new FullScreenQuad(this.finish);
  }

  /** Fits the canvas: call when its size or pixel ratio changes. */
  resize(renderer: WebGLRenderer) {
    const { x, y } = renderer.getDrawingBufferSize(this.size);
    this.target.setSize(Math.max(1, x), Math.max(1, y));
    // Half as wide and high: soft shading doesn't need every pixel, and it costs a quarter.
    this.gtao.setSize(Math.max(1, Math.round(x / 2)), Math.max(1, Math.round(y / 2)));
  }

  render(renderer: WebGLRenderer) {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    if (this.occlusion) this.gtao.render(renderer, this.target, this.target, 0, false);
    renderer.setRenderTarget(null);
    (this.finish.uniforms.occlusion as { value: number }).value = this.occlusion ? OCCLUSION : 0;
    this.screen.render(renderer);
  }

  dispose() {
    this.gtao.gtaoMaterial.dispose();
    this.gtao.blendMaterial.dispose();
    this.gtao.dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.finish.dispose();
    this.screen.dispose();
  }
}

/**
 * Which way each surface faces is worked out from depth. The pass that smooths the shading looks
 * at that for 16 neighbours of every pixel, so it's worked out once, by the pass before it, which
 * passes it on next to the shading (in the colour, the shading itself in the alpha).
 */
export function shareNormals(gtao: GTAOPass) {
  gtao.gtaoMaterial.defines.FRAGMENT_OUTPUT = 'vec4(viewNormal * 0.5 + 0.5, ao)';
  gtao.gtaoMaterial.needsUpdate = true;
  const smooth = gtao.pdMaterial;
  smooth.fragmentShader = smooth.fragmentShader.replaceAll('exel.rgb', 'exel.aaa');
  smooth.defines.NORMAL_VECTOR_TYPE = 1; // from a picture, not from depth
  (smooth.uniforms.tNormal as { value: unknown }).value = gtao.gtaoRenderTarget.texture;
  smooth.needsUpdate = true;
}
