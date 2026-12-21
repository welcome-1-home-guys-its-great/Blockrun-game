import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Shader-Only RTX Systems (Instantiated ONLY when Shaders === ON after refresh)

export const GoldenHourShaftShader = {
  name: 'GoldenHourShaftShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.75, 0.72) },
    uSunVisibility: { value: 0.0 },
    uShaftStrength: { value: 0.28 },
    uWarmth: { value: 0.55 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisibility;
    uniform float uShaftStrength;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      if (uSunVisibility > 0.005 && uShaftStrength > 0.005) {
        const int SAMPLES = 14;
        vec2 texCoord = vUv;
        vec2 delta = (vUv - uSunScreenPos) * (0.78 / float(SAMPLES));
        float decay = 1.0;
        float accum = 0.0;

        for (int i = 0; i < SAMPLES; i++) {
          texCoord -= delta;
          vec2 clamped = clamp(texCoord, vec2(0.002), vec2(0.998));
          vec3 s = texture2D(tDiffuse, clamped).rgb;
          float lum = dot(s, vec3(0.299, 0.587, 0.114));
          // Strictly sample bright sky/sun pixels so colorful blocks never streak
          float bright = smoothstep(0.84, 1.12, lum);
          accum += bright * decay * 0.085;
          decay *= 0.91;
        }

        float distToSun = distance(vUv, uSunScreenPos);
        float radialFade = smoothstep(1.35, 0.05, distToSun);
        vec3 shaftTint = mix(vec3(1.0, 0.84, 0.52), vec3(1.0, 0.72, 0.36), uWarmth * 0.5);
        col += shaftTint * accum * radialFade * uShaftStrength * uSunVisibility * 0.9;
      }

      // Gentle golden-hour highlight & cool-shadow harmony (no heavy bloom wash)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowCool = vec3(0.96, 0.98, 1.04);
      vec3 highlightWarm = vec3(1.03, 0.99, 0.93);
      col *= mix(shadowCool, highlightWarm, smoothstep(0.18, 0.82, luma));

      gl_FragColor = vec4(col, base.a);
    }
  `,
};

export type LightAnchorKind = 'lantern' | 'portal' | 'magma' | 'bed';

export interface LightAnchor {
  stageIndex: number;
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  kind: LightAnchorKind;
  phase: number;
  halo?: THREE.Sprite;
  baseHaloScale?: number;
}

function createHaloTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.min(1, Math.hypot(dx, dy));
      const core = Math.pow(1 - r, 3.2);
      const mid = Math.pow(1 - r, 1.9) * 0.35;
      const a = Math.max(0, Math.min(1, core * 0.85 + mid));
      const idx = (y * size + x) * 4;
      d[idx] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const POOL_SIZE = 10;
const MAX_LIGHT_DIST = 34;
const MAX_LIGHT_DIST_SQ = MAX_LIGHT_DIST * MAX_LIGHT_DIST;

export class RtxShaderWorldManager {
  private scene: THREE.Scene;
  private haloGroup = new THREE.Group();
  private haloTex: THREE.CanvasTexture;
  private haloMats: THREE.SpriteMaterial[] = [];
  private lights: THREE.PointLight[] = [];
  private anchors: LightAnchor[] = [];
  private reflectors: { mesh: Reflector; mat: THREE.ShaderMaterial }[] = [];
  private selectedIndices = new Int32Array(POOL_SIZE);
  private selectedDists = new Float32Array(POOL_SIZE);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.haloTex = createHaloTexture();
    this.scene.add(this.haloGroup);

    for (let i = 0; i < POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 14, 1.6);
      pl.castShadow = false;
      this.scene.add(pl);
      this.lights.push(pl);
    }
  }

  public addAnchor(spec: {
    stageIndex: number;
    x: number;
    y: number;
    z: number;
    color: number;
    intensity: number;
    distance: number;
    kind: LightAnchorKind;
    haloScale?: number;
    haloOpacity?: number;
  }): void {
    const phase = (spec.x * 0.37 + spec.z * 0.53) % (Math.PI * 2);
    let halo: THREE.Sprite | undefined;
    const scale = spec.haloScale ?? 0;
    if (scale > 0) {
      const mat = new THREE.SpriteMaterial({
        map: this.haloTex,
        color: spec.color,
        transparent: true,
        opacity: spec.haloOpacity ?? 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      this.haloMats.push(mat);
      halo = new THREE.Sprite(mat);
      halo.position.set(spec.x, spec.y, spec.z);
      halo.scale.set(scale, scale, 1);
      halo.renderOrder = 3;
      this.haloGroup.add(halo);
    }

    this.anchors.push({
      stageIndex: spec.stageIndex,
      x: spec.x,
      y: spec.y,
      z: spec.z,
      color: spec.color,
      intensity: spec.intensity,
      distance: spec.distance,
      kind: spec.kind,
      phase,
      halo,
      baseHaloScale: scale,
    });
  }

  public addWaterReflector(opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    depth: number;
    deepColor: number;
    shallowColor: number;
    opacity: number;
    fresnelBoost: number;
    isSoftwareGl: boolean;
  }): Reflector | null {
    if (opts.isSoftwareGl) return null;
    try {
      const geo = new THREE.PlaneGeometry(opts.width, opts.depth);
      const customShader = {
        name: 'RtxWaterReflectorShader',
        uniforms: {
          color: { value: new THREE.Color(opts.shallowColor) },
          tDiffuse: { value: null as THREE.Texture | null },
          textureMatrix: { value: new THREE.Matrix4() },
          uTime: { value: 0 },
          uWave: { value: 0 },
          uDeepColor: { value: new THREE.Color(opts.deepColor) },
          uShallowColor: { value: new THREE.Color(opts.shallowColor) },
          uOpacity: { value: opts.opacity },
          uFresnelBoost: { value: opts.fresnelBoost },
        },
        vertexShader: /* glsl */ `
          uniform mat4 textureMatrix;
          varying vec4 vUv;
          varying vec3 vWorldPos;
          #include <common>
          #include <logdepthbuf_pars_vertex>
          void main() {
            vUv = textureMatrix * vec4(position, 1.0);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
            #include <logdepthbuf_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          uniform float uTime;
          uniform float uWave;
          uniform vec3 uDeepColor;
          uniform vec3 uShallowColor;
          uniform float uOpacity;
          uniform float uFresnelBoost;
          varying vec4 vUv;
          varying vec3 vWorldPos;
          #include <logdepthbuf_pars_fragment>

          void main() {
            #include <logdepthbuf_fragment>
            float w1 = sin(vWorldPos.x * 1.45 + uTime * 2.2 + uWave);
            float w2 = cos(vWorldPos.z * 1.25 - uTime * 1.85);
            float caustic = smoothstep(0.32, 0.96, 0.5 + 0.25 * (w1 + w2));

            vec4 projUv = vUv;
            float ripple = (w1 - w2) * 0.032;
            projUv.x += ripple * projUv.w;
            projUv.y += ripple * 0.65 * projUv.w;
            vec3 refl = texture2DProj(tDiffuse, projUv).rgb;

            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.4);
            float reflWeight = clamp(0.24 + fresnel * uFresnelBoost, 0.2, 0.88);

            vec3 waterCol = mix(uDeepColor, uShallowColor, 0.35 + caustic * 0.42);
            waterCol += vec3(0.7, 0.92, 1.0) * caustic * 0.11;
            vec3 col = mix(waterCol, refl * 0.94 + vec3(0.04, 0.08, 0.11), reflWeight);

            gl_FragColor = vec4(col, uOpacity);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      };

      const reflector = new Reflector(geo, {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: opts.shallowColor,
        multisample: 0,
        shader: customShader,
      });
      const mat = reflector.material as THREE.ShaderMaterial;
      mat.transparent = opts.opacity < 0.99;
      mat.depthWrite = opts.opacity >= 0.99;
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(opts.x, opts.y, opts.z);
      reflector.renderOrder = 1;
      this.scene.add(reflector);
      this.reflectors.push({ mesh: reflector, mat });
      return reflector;
    } catch {
      return null;
    }
  }

  public addMirrorFloorOverlay(opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    depth: number;
    tintColor: number;
    mirrorStrength: number;
    isSoftwareGl: boolean;
  }): Reflector | null {
    if (opts.isSoftwareGl) return null;
    try {
      const geo = new THREE.PlaneGeometry(opts.width, opts.depth);
      const mirrorShader = {
        name: 'RtxQuartzMirrorShader',
        uniforms: {
          color: { value: new THREE.Color(opts.tintColor) },
          tDiffuse: { value: null as THREE.Texture | null },
          textureMatrix: { value: new THREE.Matrix4() },
          uTime: { value: 0 },
          uWave: { value: 0 },
          uMirrorStrength: { value: opts.mirrorStrength },
        },
        vertexShader: /* glsl */ `
          uniform mat4 textureMatrix;
          varying vec4 vUv;
          varying vec3 vWorldPos;
          #include <common>
          #include <logdepthbuf_pars_vertex>
          void main() {
            vUv = textureMatrix * vec4(position, 1.0);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
            #include <logdepthbuf_vertex>
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 color;
          uniform sampler2D tDiffuse;
          uniform float uMirrorStrength;
          varying vec4 vUv;
          varying vec3 vWorldPos;
          #include <logdepthbuf_pars_fragment>

          void main() {
            #include <logdepthbuf_fragment>
            vec3 refl = texture2DProj(tDiffuse, vUv).rgb;
            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.2);

            // Subtle block tile seam attenuation so voxel grid underneath remains visible
            vec2 tile = fract(vWorldPos.xz);
            float seam = smoothstep(0.0, 0.06, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
            float alpha = clamp((uMirrorStrength + fresnel * 0.34) * (0.55 + 0.45 * seam), 0.14, 0.56);

            gl_FragColor = vec4(mix(color, refl, 0.86), alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      };

      const reflector = new Reflector(geo, {
        clipBias: 0.002,
        textureWidth: 512,
        textureHeight: 512,
        color: opts.tintColor,
        multisample: 0,
        shader: mirrorShader,
      });
      const mat = reflector.material as THREE.ShaderMaterial;
      mat.transparent = true;
      mat.depthWrite = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(opts.x, opts.y, opts.z);
      reflector.renderOrder = 1;
      this.scene.add(reflector);
      this.reflectors.push({ mesh: reflector, mat });
      return reflector;
    } catch {
      return null;
    }
  }

  public pruneStageBefore(minStage: number): void {
    for (let i = this.anchors.length - 1; i >= 0; i--) {
      const a = this.anchors[i];
      if (a.stageIndex < minStage) {
        if (a.halo) {
          this.haloGroup.remove(a.halo);
          a.halo.material.dispose();
        }
        this.anchors.splice(i, 1);
      }
    }
  }

  public clearWorld(): void {
    for (let i = 0; i < this.anchors.length; i++) {
      const a = this.anchors[i];
      if (a.halo) {
        this.haloGroup.remove(a.halo);
      }
    }
    this.anchors = [];
    for (let i = 0; i < this.haloMats.length; i++) {
      this.haloMats[i].dispose();
    }
    this.haloMats = [];
    for (let i = 0; i < this.reflectors.length; i++) {
      const r = this.reflectors[i].mesh;
      this.scene.remove(r);
      r.geometry.dispose();
      r.dispose();
    }
    this.reflectors = [];
    for (let i = 0; i < this.lights.length; i++) {
      this.lights[i].intensity = 0;
    }
  }

  public update(playerPos: THREE.Vector3, elapsed: number, waterWave: number, lightPulse: number): void {
    // Update animated shader water reflectors
    for (let i = 0; i < this.reflectors.length; i++) {
      const u = this.reflectors[i].mat.uniforms;
      if (u.uTime) u.uTime.value = elapsed;
      if (u.uWave) u.uWave.value = waterWave;
    }

    // Select nearest POOL_SIZE light anchors around the player with zero allocations
    this.selectedIndices.fill(-1);
    this.selectedDists.fill(MAX_LIGHT_DIST_SQ);

    for (let i = 0; i < this.anchors.length; i++) {
      const a = this.anchors[i];
      const dx = a.x - playerPos.x;
      const dy = a.y - playerPos.y;
      const dz = a.z - playerPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;

      // Subtle crisp halo pulse on nearby emitters
      if (a.halo && a.baseHaloScale) {
        const pulse =
          a.kind === 'magma' || a.kind === 'lantern'
            ? 0.94 + Math.sin(elapsed * 3.4 + a.phase) * 0.08
            : 0.96 + Math.sin(elapsed * 2.2 + a.phase) * 0.05;
        a.halo.scale.set(a.baseHaloScale * pulse, a.baseHaloScale * pulse, 1);
      }

      if (dSq >= MAX_LIGHT_DIST_SQ) continue;

      // Insert into sorted top-K list if closer than current farthest slot
      if (dSq < this.selectedDists[POOL_SIZE - 1]) {
        let pos = POOL_SIZE - 1;
        while (pos > 0 && dSq < this.selectedDists[pos - 1]) {
          this.selectedDists[pos] = this.selectedDists[pos - 1];
          this.selectedIndices[pos] = this.selectedIndices[pos - 1];
          pos--;
        }
        this.selectedDists[pos] = dSq;
        this.selectedIndices[pos] = i;
      }
    }

    for (let slot = 0; slot < POOL_SIZE; slot++) {
      const pl = this.lights[slot];
      const idx = this.selectedIndices[slot];
      if (idx < 0) {
        pl.intensity = 0;
        continue;
      }
      const a = this.anchors[idx];
      const dist = Math.sqrt(this.selectedDists[slot]);
      const boundaryFade = dist <= 24 ? 1.0 : Math.max(0, 1.0 - (dist - 24) / (MAX_LIGHT_DIST - 24));
      const flicker =
        a.kind === 'magma' || a.kind === 'lantern'
          ? lightPulse * (0.95 + Math.sin(elapsed * 3.8 + a.phase) * 0.07)
          : 0.96 + Math.sin(elapsed * 2.1 + a.phase) * 0.05;

      pl.position.set(a.x, a.y, a.z);
      pl.color.setHex(a.color);
      pl.distance = a.distance;
      pl.intensity = a.intensity * boundaryFade * flicker;
    }
  }

  public dispose(): void {
    this.clearWorld();
    this.scene.remove(this.haloGroup);
    for (let i = 0; i < this.lights.length; i++) {
      this.scene.remove(this.lights[i]);
    }
    this.lights = [];
    this.haloTex.dispose();
  }
}
