import * as THREE from 'three';
import type { CosmicScaleRegime } from '../types/universe';
import { COSMIC_REGIMES } from '../simulation/astrophysics';
import type { TextureQualityTier } from './proceduralAssets';

export interface RendererPerfStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  visibleBodies: number;
  culledBodies: number;
  activeTextureTier: TextureQualityTier;
  activeHighResBody: string | null;
  pixelRatio: number;
  cameraDistance: number;
  regime: CosmicScaleRegime;
}

const baseOpacityMap = new WeakMap<THREE.Material, number>();
const baseTransparentMap = new WeakMap<THREE.Material, boolean>();
const baseDepthWriteMap = new WeakMap<THREE.Material, boolean>();

function recordBaseMaterial(mat: THREE.Material): number {
  let base = baseOpacityMap.get(mat);
  if (base === undefined) {
    base = typeof (mat as THREE.Material & { opacity?: number }).opacity === 'number'
      ? (mat as THREE.Material & { opacity: number }).opacity
      : 1.0;
    baseOpacityMap.set(mat, base);
    baseTransparentMap.set(mat, mat.transparent);
    baseDepthWriteMap.set(mat, mat.depthWrite);
  }
  return base;
}

/**
 * Smoothly modulates opacity of all materials inside a regime group without
 * losing each material's authored baseline transparency or depthWrite state.
 * Disables depthWrite while faded so outer nested shells never occlude inner focal objects.
 */
export function applyGroupOpacitySmooth(group: THREE.Object3D, weight: number): void {
  const clamped = Math.max(0, Math.min(1, weight));
  group.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (!meshLike.material) return;
    if (obj.userData?.noFade) return;
    const mats = Array.isArray(meshLike.material) ? meshLike.material : [meshLike.material];
    for (const mat of mats) {
      if (mat instanceof THREE.ShaderMaterial) {
        if (mat.uniforms?.uLayerAlpha) {
          mat.uniforms.uLayerAlpha.value = clamped;
          if (!baseTransparentMap.has(mat)) {
            baseTransparentMap.set(mat, mat.transparent);
            baseDepthWriteMap.set(mat, mat.depthWrite);
          }
          const wasTransparent = baseTransparentMap.get(mat) ?? false;
          const origDepthWrite = baseDepthWriteMap.get(mat) ?? mat.depthWrite;
          if (clamped >= 0.99) {
            if (mat.transparent !== wasTransparent) {
              mat.transparent = wasTransparent;
              mat.needsUpdate = true;
            }
            mat.depthWrite = origDepthWrite;
          } else {
            if (!mat.transparent) {
              mat.transparent = true;
              mat.needsUpdate = true;
            }
            mat.depthWrite = false;
          }
        } else {
          // Hide custom shaders that cannot fade (e.g. black hole lensing rings, solar photosphere)
          // when their regime is faded so they never blast over inner focal objects like Earth.
          const wasVis = obj.userData.__origVisible;
          if (wasVis === undefined) obj.userData.__origVisible = obj.visible;
          obj.visible = clamped >= 0.58 ? Boolean(obj.userData.__origVisible) : false;
        }
        continue;
      }
      if ('opacity' in mat && typeof mat.opacity === 'number') {
        const base = recordBaseMaterial(mat);
        const wasTransparent = baseTransparentMap.get(mat) ?? false;
        const wasDepthWrite = baseDepthWriteMap.get(mat) ?? true;
        if (clamped >= 0.99) {
          mat.opacity = base;
          if (mat.transparent !== wasTransparent) {
            mat.transparent = wasTransparent;
            mat.needsUpdate = true;
          }
          mat.depthWrite = wasDepthWrite;
        } else {
          if (!mat.transparent) {
            mat.transparent = true;
            mat.needsUpdate = true;
          }
          mat.opacity = base * clamped;
          mat.depthWrite = false;
        }
      }
    }
  });
}

export interface SeamlessLayerState {
  visible: boolean;
  scale: number;
  opacity: number;
}

export type NestedLayerRole = 'inner' | 'active' | 'outer';

export interface NestedLayerState extends SeamlessLayerState {
  role: NestedLayerRole;
  renderOrder: number;
}

/**
 * Computes smooth continuous physical scale & fade weight for any cosmic regime
 * given the current logarithmic powers-of-ten scale exponent.
 *
 * Outgoing (smaller) layers recede smoothly into the distance (scale shrinks toward 0.12),
 * while incoming (larger) layers emerge from afar (scale approaches 1.0 from 3.8).
 */
export function computeSeamlessLayerState(
  exp: number,
  regimeId: CosmicScaleRegime,
  fadeWidth = 0.85,
): SeamlessLayerState {
  const meta = COSMIC_REGIMES.find((r) => r.id === regimeId);
  if (!meta) return { visible: false, scale: 1, opacity: 0 };

  // Inside regime core band: crisp 1.0 opacity and subtle continuous depth glide
  if (exp >= meta.minExp && exp <= meta.maxExp) {
    const t = (exp - meta.minExp) / Math.max(0.01, meta.maxExp - meta.minExp);
    const scale = 1.15 - t * 0.30; // smoothly pulls away from 1.15x -> 0.85x
    return { visible: true, scale, opacity: 1.0 };
  }

  // Approaching from smaller scale (incoming outer layer emerging from distance)
  if (exp < meta.minExp) {
    const delta = meta.minExp - exp;
    if (delta >= fadeWidth) return { visible: false, scale: 1, opacity: 0 };
    const u = 1 - delta / fadeWidth; // 0 -> 1
    const smooth = u * u * (3 - 2 * u);
    const scale = 1.15 + (1 - smooth) * 1.5;
    return { visible: smooth > 0.01, scale, opacity: smooth };
  }

  // Zooming past into larger scale (outgoing inner layer receding smoothly away)
  const delta = exp - meta.maxExp;
  if (delta >= fadeWidth) return { visible: false, scale: 1, opacity: 0 };
  const u = 1 - delta / fadeWidth; // 1 -> 0
  const smooth = u * u * (3 - 2 * u);
  const scale = 0.25 + smooth * 0.65;
  return { visible: smooth > 0.01, scale, opacity: smooth };
}

/**
 * Calibrated deep-sky baseline opacities so standing inside Earth, LEO, or Sol shows the
 * authentic surrounding universe (distant Gaia stars, tilted Milky Way band, Local Group
 * galaxies, and adjacent boundary shells) WITHOUT blinding additive whiteout or giant
 * unscaled showcase dioramas colliding behind inner worlds.
 */
function getOuterSkyBaseline(regimeId: CosmicScaleRegime, outDelta: number): number {
  const nearBoost = Math.exp(-outDelta * 0.52);
  switch (regimeId) {
    // True deep-sky cosmic architecture softly visible in dark outer space
    case 'interstellar':
      return Math.min(0.32, 0.14 + nearBoost * 0.18);
    case 'galactic':
      return Math.min(0.24, 0.10 + nearBoost * 0.14);
    case 'local-group-galaxies':
      return Math.min(0.26, 0.12 + nearBoost * 0.14);
    case 'observable-horizon':
      return outDelta < 4.5 ? 0.14 * (1 - outDelta / 4.5) : 0;
    case 'cosmic-web':
      return outDelta < 4.2 ? 0.18 * (1 - outDelta / 4.2) : 0;
    case 'galaxy-clusters':
      return outDelta < 3.6 ? 0.22 * (1 - outDelta / 3.6) : 0;

    // Physical shells surrounding Solar System smoothly reveal as you pull back
    case 'oort-cloud':
      return outDelta < 2.2 ? 0.16 * (1 - outDelta / 2.2) : 0;
    case 'kuiper-heliopause':
      return outDelta < 1.35 ? 0.18 * (1 - outDelta / 1.35) : 0;
    // Never render premature ghosted inner/lower shells on top of active Earth/Karman/Cislunar layers;
    // they reveal strictly within their tight transition blendWidth.
    case 'solar-system':
    case 'inner-sol':
    case 'cislunar':
    case 'earth-orbit':
    case 'karman-atmosphere':
    case 'surface-probe':
      return 0;

    // Distant showcase layers stay subtly peripheral only as you immediately approach their boundary
    // so they never collide dead-center over Earth, Sol, or neighboring nebulae.
    case 'other-star-systems':
      return outDelta < 1.6 ? 0.10 * Math.pow(1 - outDelta / 1.6, 2.0) : 0;
    case 'stellar-nurseries':
      return outDelta < 1.4 ? 0.08 * Math.pow(1 - outDelta / 1.4, 2.0) : 0;
    case 'compact-objects':
      return outDelta < 1.2 ? 0.06 * Math.pow(1 - outDelta / 1.2, 2.2) : 0;
    case 'unexplained-anomalies':
      return outDelta < 1.0 ? 0.05 * Math.pow(1 - outDelta / 1.0, 2.2) : 0;

    default:
      return 0;
  }
}

/**
 * Computes C¹-smooth continuous exponential scale for any regime relative to its anchorExp.
 * Both value (1.0) and first derivative (-0.50) match identically at d = 0, eliminating
 * sudden speed changes or diorama pops across regime boundaries while bounding outer shells
 * strictly inside the skyDome radius (exp(3.05) ≈ 21.1 < 25).
 */
export function computeContinuousLayerScale(exp: number, anchorExp: number): number {
  const d = exp - anchorExp;
  if (d >= 0) {
    return Math.max(0.015, Math.exp(-d * 0.50));
  }
  const out = -d;
  return Math.exp(3.05 * Math.tanh((out * 0.50) / 3.05));
}

/**
 * Computes concentric nested universe placement for every cosmic regime simultaneously.
 * Outer layers stay strictly monotonic in scale (so they never collapse into or override
 * inner focal bodies) and smoothly glide inward/outward frame by frame with continuous scale.
 */
export function computeNestedUniverseLayerState(
  exp: number,
  regimeId: CosmicScaleRegime,
): NestedLayerState {
  const idx = COSMIC_REGIMES.findIndex((r) => r.id === regimeId);
  if (idx < 0) {
    return { visible: false, scale: 1, opacity: 0, role: 'outer', renderOrder: -20 };
  }
  const meta = COSMIC_REGIMES[idx];
  const scale = computeContinuousLayerScale(exp, meta.anchorExp);

  // Active focal band: crisp opacity 1.0, seamless C¹ scale glide
  if (exp >= meta.minExp && exp <= meta.maxExp) {
    return {
      visible: true,
      scale,
      opacity: 1.0,
      role: 'active',
      renderOrder: 0,
    };
  }

  // Outer surrounding concentric shell approaching smoothly as you zoom out
  if (exp < meta.minExp) {
    const outDelta = meta.minExp - exp;
    const skyFloor = getOuterSkyBaseline(regimeId, outDelta);
    // Use a tighter entry blend for center-origin and lower nested layers so Earth/Sun/Probes/Cutaway
    // crossfade cleanly without ghosting or swallowing adjacent worlds.
    const isTightOuterEntry =
      regimeId === 'karman-atmosphere' ||
      regimeId === 'earth-orbit' ||
      regimeId === 'cislunar' ||
      regimeId === 'inner-sol' ||
      regimeId === 'solar-system' ||
      regimeId === 'kuiper-heliopause' ||
      regimeId === 'other-star-systems' ||
      regimeId === 'stellar-nurseries' ||
      regimeId === 'compact-objects' ||
      regimeId === 'unexplained-anomalies';
    const blendWidth = regimeId === 'karman-atmosphere' ? 0.28 : isTightOuterEntry ? 0.40 : 0.95;
    let opacity = skyFloor;
    if (outDelta < blendWidth) {
      const u = 1 - outDelta / blendWidth; // 0 at blendWidth -> 1 at boundary
      const smooth = u * u * (3 - 2 * u);
      opacity = skyFloor + (1.0 - skyFloor) * smooth;
    }
    return {
      visible: opacity > 0.012,
      scale,
      opacity,
      role: 'outer',
      renderOrder: -(idx + 1),
    };
  }

  // Inner nested layer receding smoothly toward the origin as we zoom out
  const inDelta = exp - meta.maxExp;
  const fadeDist =
    regimeId === 'surface-probe'
      ? 0.26
      : regimeId === 'karman-atmosphere'
        ? 0.34
        : regimeId === 'earth-orbit'
          ? 0.42
          : regimeId === 'cislunar' || regimeId === 'kuiper-heliopause'
            ? 0.55
            : regimeId === 'inner-sol' || regimeId === 'solar-system'
              ? 0.65
              : regimeId === 'oort-cloud'
                ? 0.60
                : regimeId === 'compact-objects' ||
                    regimeId === 'stellar-nurseries' ||
                    regimeId === 'unexplained-anomalies' ||
                    regimeId === 'other-star-systems'
                  ? 0.50
                  : 1.45;
  if (inDelta >= fadeDist) {
    return {
      visible: false,
      scale: Math.max(0.015, scale),
      opacity: 0,
      role: 'inner',
      renderOrder: 2,
    };
  }
  const u = 1 - inDelta / fadeDist;
  const smooth = u * u * (3 - 2 * u);
  return {
    visible: smooth > 0.012,
    scale,
    opacity: smooth,
    role: 'inner',
    renderOrder: 2,
  };
}

/**
 * Reusable camera-frustum & distance-LOD helper to render high detail ONLY
 * for objects visible in camera view and near the viewer.
 */
export class CameraFrustumLod {
  private frustum = new THREE.Frustum();
  private projScreenMatrix = new THREE.Matrix4();
  private sphere = new THREE.Sphere();

  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
  }

  isSphereVisible(worldPos: THREE.Vector3, radius: number): boolean {
    this.sphere.center.copy(worldPos);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  recommendedTier(
    distanceToCamera: number,
    bodyRadius: number,
    userCap: TextureQualityTier,
  ): TextureQualityTier {
    const ratio = distanceToCamera / Math.max(0.2, bodyRadius);
    if (userCap === '4k' && ratio < 11.5) return '4k';
    if ((userCap === '4k' || userCap === '2k') && ratio < 24.0) return '2k';
    return '1k';
  }
}
