import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { judge, type Pixels } from './pixels.ts';

/** The drawing surface: renderer, camera, glow, and as many pixels as the machine can take. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.25, 14000);
  readonly high: boolean;
  private readonly composer: EffectComposer | null = null;
  private readonly pass: RenderPass | null = null;
  /** Pixels per point at best. */
  private readonly top: number;
  private pixels: Pixels = { step: 0, before: null, rest: 0 };
  private time = 0;
  private frames = 0;

  constructor(canvas: HTMLCanvasElement, high: boolean) {
    this.high = high;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !high, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.top = Math.min(devicePixelRatio || 1, high ? 1.5 : 1);
    if (high) {
      this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
      this.pass = new RenderPass(new THREE.Scene(), this.camera);
      this.composer.addPass(this.pass);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 1));
      this.composer.addPass(new OutputPass());
    }
    addEventListener('resize', () => this.fit());
    this.fit();
  }

  private fit(): void {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const ratio = this.top * 0.82 ** this.pixels.step;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(w, h);
  }

  render(scene: THREE.Scene, dt: number): void {
    if (this.composer && this.pass) { this.pass.scene = scene; this.composer.render(dt); }
    else this.renderer.render(scene, this.camera);
    if (dt >= 0.2) return; // the tab was away, or something was loading
    this.time += dt;
    this.frames++;
    if (this.time < 2) return;
    const { step } = this.pixels;
    this.pixels = judge(this.pixels, this.time / this.frames);
    this.time = this.frames = 0;
    if (this.pixels.step !== step) this.fit();
  }
}
