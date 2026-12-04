import type * as THREE from 'three';
import {
  FACTION_DEFINITIONS,
  FACTION_IDENTITIES,
  getCoalitionAlly,
  type FactionId,
} from '../factions/index.ts';
import {
  FACTION_PITCH_CARDS,
  getFactionVehicle,
  type FactionVehicleSpec,
} from '../factions/factionVehicles.ts';
import {
  buildFactionVehicleGeometry,
  buildFactionVehicleParts,
  getFactionVehicleHangarLayout,
  type FactionVehicleHangarLayout,
  type FactionVehiclePartSpec,
} from '../player/factionVehicleVisuals.ts';
import { ALL_PLAYER_FORM_IDS, type GameMode, type PlayerFormId } from '../player/types.ts';
import { BaseModal } from './baseModal.ts';
import { GLOW_DESIGN_SYSTEM_CSS, GLOW_DESIGN_SYSTEM_STYLE_ID } from './designTokens.ts';

export type VehicleHangarMode = 'showcase' | 'compare';
export type VehicleHangarTabId = 'overview' | 'specs' | 'doctrine';

export interface VehicleHangarOpenOptions {
  readonly factionId?: FactionId;
  readonly slotFormId?: PlayerFormId;
  readonly mode?: VehicleHangarMode;
}

export interface VehicleHangarModalCallbacks {
  onClose?: () => void;
  onSelectAllegiance?: (factionId: FactionId) => void;
  onUiInteract?: () => void;
}

export interface VehicleHangarStateSnapshot {
  readonly open: boolean;
  readonly mode: VehicleHangarMode;
  readonly factionId: FactionId;
  readonly slotFormId: PlayerFormId;
  readonly activeAllegiance: FactionId;
  readonly allegianceLocked: boolean;
  readonly autoRotate: boolean;
  readonly wireframe: boolean;
  readonly animateParts: boolean;
  readonly webgl2: boolean;
  readonly cachedVehicleCount: number;
  readonly activeTriCount: number;
  readonly activePartCount: number;
}

const HANGAR_FACTION_ORDER: readonly FactionId[] = Object.freeze([
  'weavers',
  'architects',
  'reclaimers',
  'archivists',
]);

const SLOT_META: readonly {
  readonly id: PlayerFormId;
  readonly num: 1 | 2 | 3 | 4;
  readonly name: string;
}[] = Object.freeze([
  { id: 'cycle', num: 1, name: '[1] Recon Cycle' },
  { id: 'hover_prism', num: 2, name: '[2] Skimmer' },
  { id: 'delta_wing', num: 3, name: '[3] Interceptor' },
  { id: 'siege_monolith', num: 4, name: '[4] Siege Monolith' },
]);

const FLOATS_PER_VERTEX = 19;
const VERTEX_STRIDE_BYTES = FLOATS_PER_VERTEX * 4;
const HANGAR_STYLE_ID = 'glow-vehicle-hangar-modal-styles';

interface PackedMeshData {
  readonly data: Float32Array;
  readonly vCount: number;
  readonly numTris: number;
}

interface PackedPartEntry {
  readonly name: string;
  readonly mesh: PackedMeshData;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly motion: FactionVehiclePartSpec['motion'];
}

interface CachedHangarVehicle {
  readonly key: string;
  readonly factionId: FactionId;
  readonly slotFormId: PlayerFormId;
  readonly spec: FactionVehicleSpec;
  readonly layout: FactionVehicleHangarLayout;
  readonly hull: PackedMeshData;
  readonly parts: readonly PackedPartEntry[];
  readonly totalTris: number;
  readonly center: readonly [number, number, number];
  readonly radius: number;
}

interface GlMeshHandle {
  readonly vao: WebGLVertexArrayObject;
  readonly vbo: WebGLBuffer;
  readonly count: number;
}

interface DrawItem {
  readonly mesh: PackedMeshData;
  readonly model: Float32Array;
}

// Module-level CPU mesh cache so opening the Hangar across runs never rebuilds VectorMeshBuilder buffers.
const CPU_VEHICLE_CACHE = new Map<string, CachedHangarVehicle>();

function vehicleCacheKey(factionId: FactionId, slotFormId: PlayerFormId): string {
  return `${factionId}:${slotFormId}`;
}

function packBufferGeometry(geom: THREE.BufferGeometry): PackedMeshData {
  const posAttr = geom.getAttribute('position');
  const normAttr = geom.getAttribute('normal');
  const edgeAttr = geom.getAttribute('aEdgeDist');
  const baseAttr = geom.getAttribute('aBaseColor');
  const glowAttr = geom.getAttribute('aGlowColor');
  const matAttr = geom.getAttribute('aMatParams');

  const vCount = posAttr ? posAttr.count : 0;
  const data = new Float32Array(vCount * FLOATS_PER_VERTEX);

  for (let i = 0; i < vCount; i++) {
    const o = i * FLOATS_PER_VERTEX;
    data[o] = posAttr.getX(i);
    data[o + 1] = posAttr.getY(i);
    data[o + 2] = posAttr.getZ(i);
    if (normAttr) {
      data[o + 3] = normAttr.getX(i);
      data[o + 4] = normAttr.getY(i);
      data[o + 5] = normAttr.getZ(i);
    } else {
      data[o + 4] = 1;
    }
    if (edgeAttr) {
      data[o + 6] = edgeAttr.getX(i);
      data[o + 7] = edgeAttr.getY(i);
      data[o + 8] = edgeAttr.getZ(i);
    } else {
      data[o + 6] = 1;
      data[o + 7] = 1;
      data[o + 8] = 1;
    }
    if (baseAttr) {
      data[o + 9] = baseAttr.getX(i);
      data[o + 10] = baseAttr.getY(i);
      data[o + 11] = baseAttr.getZ(i);
    }
    if (glowAttr) {
      data[o + 12] = glowAttr.getX(i);
      data[o + 13] = glowAttr.getY(i);
      data[o + 14] = glowAttr.getZ(i);
    }
    if (matAttr) {
      data[o + 15] = matAttr.getX(i);
      data[o + 16] = matAttr.getY(i);
      data[o + 17] = matAttr.getZ(i);
      data[o + 18] = matAttr.getW(i);
    } else {
      data[o + 15] = 0.4;
      data[o + 16] = 1.0;
      data[o + 17] = 0.5;
      data[o + 18] = 1.0;
    }
  }

  return { data, vCount, numTris: Math.floor(vCount / 3) };
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4]!;
    const b1 = b[col * 4 + 1]!;
    const b2 = b[col * 4 + 2]!;
    const b3 = b[col * 4 + 3]!;
    out[col * 4] = a[0]! * b0 + a[4]! * b1 + a[8]! * b2 + a[12]! * b3;
    out[col * 4 + 1] = a[1]! * b0 + a[5]! * b1 + a[9]! * b2 + a[13]! * b3;
    out[col * 4 + 2] = a[2]! * b0 + a[6]! * b1 + a[10]! * b2 + a[14]! * b3;
    out[col * 4 + 3] = a[3]! * b0 + a[7]! * b1 + a[11]! * b2 + a[15]! * b3;
  }
  return out;
}

function mat4TRS(
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
): Float32Array {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return new Float32Array([
    cy * cz,
    cx * sz + sx * sy * cz,
    sx * sz - cx * sy * cz,
    0,
    -cy * sz,
    cx * cz - sx * sy * sz,
    sx * cz + cx * sy * sz,
    0,
    sy,
    -sx * cy,
    cx * cy,
    0,
    tx,
    ty,
    tz,
    1,
  ]);
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad * 0.5);
  const invRange = 1 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * invRange,
    -1,
    0,
    0,
    2 * far * near * invRange,
    0,
  ]);
}

function mat4LookAt(
  eye: readonly [number, number, number],
  target: readonly [number, number, number],
): Float32Array {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;

  let xx = zz;
  const xy = 0;
  let xz = -zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen;
  xz /= xLen;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx,
    yx,
    zx,
    0,
    xy,
    yy,
    zy,
    0,
    xz,
    yz,
    zz,
    0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function hexToRgb01(hex: string): readonly [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function computeVehicleDrawList(
  vehicle: CachedHangarVehicle,
  animT: number,
  animateParts: boolean,
  recoilOffset: number,
  recoilPitch: number,
): DrawItem[] {
  const layout = vehicle.layout;
  const hoverY =
    layout.hoverBaseY +
    (layout.hoverBobAmp > 0 && animateParts ? Math.sin(animT * layout.hoverBobFreq) * layout.hoverBobAmp : 0);
  const hullModel = mat4TRS(0, hoverY, 0, recoilPitch, 0, 0);
  const list: DrawItem[] = [{ mesh: vehicle.hull, model: hullModel }];

  let turretModel: Float32Array | null = null;
  let recoilModel: Float32Array | null = null;
  if (layout.turretPivot) {
    const yaw = animateParts ? Math.sin(animT * 0.7) * 0.42 : 0;
    turretModel = mat4Mul(
      hullModel,
      mat4TRS(layout.turretPivot[0], layout.turretPivot[1], layout.turretPivot[2], 0, yaw, 0),
    );
    recoilModel = mat4Mul(turretModel, mat4TRS(0, 0, recoilOffset, 0, 0, 0));
  }

  for (const part of vehicle.parts) {
    const kind = part.motion.kind;
    if (kind === 'turret' && turretModel) {
      list.push({
        mesh: part.mesh,
        model: mat4Mul(turretModel, mat4TRS(part.position[0], part.position[1], part.position[2], 0, 0, 0)),
      });
    } else if (kind === 'cannonRecoil' && recoilModel) {
      list.push({
        mesh: part.mesh,
        model: mat4Mul(recoilModel, mat4TRS(part.position[0], part.position[1], part.position[2], 0, 0, 0)),
      });
    } else {
      let rx = part.rotation[0];
      if (part.motion.kind === 'flutter' && animateParts) {
        rx += Math.sin(animT * part.motion.freq) * part.motion.amp;
      }
      const pivotModel = mat4Mul(
        hullModel,
        mat4TRS(part.position[0], part.position[1], part.position[2], rx, part.rotation[1], part.rotation[2]),
      );
      let localModel = mat4TRS(0, 0, 0, 0, 0, 0);
      if (animateParts) {
        if (part.motion.kind === 'spin') {
          const angle = animT * part.motion.rate;
          localModel = mat4TRS(
            0,
            0,
            0,
            part.motion.axis === 'x' ? angle : 0,
            part.motion.axis === 'y' ? angle : 0,
            part.motion.axis === 'z' ? angle : 0,
          );
        } else if (part.motion.kind === 'tumble') {
          localModel = mat4TRS(
            0,
            0,
            0,
            animT * part.motion.rateX,
            animT * part.motion.rateY,
            animT * part.motion.rateZ,
          );
        } else if (part.motion.kind === 'orbit') {
          localModel = mat4TRS(0, Math.sin(animT * 2.8) * 0.1, 0, 0, animT * part.motion.rate, 0);
        }
      }
      list.push({ mesh: part.mesh, model: mat4Mul(pivotModel, localModel) });
    }
  }
  return list;
}

function getOrBuildCachedVehicle(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): CachedHangarVehicle {
  const key = vehicleCacheKey(factionId, slotFormId);
  const existing = CPU_VEHICLE_CACHE.get(key);
  if (existing) return existing;

  const spec = getFactionVehicle(factionId, slotFormId);
  const layout = getFactionVehicleHangarLayout(factionId, slotFormId);

  const hullGeom = buildFactionVehicleGeometry(factionId, slotFormId);
  const hull = packBufferGeometry(hullGeom);
  hullGeom.dispose();

  const rawParts = buildFactionVehicleParts(factionId, slotFormId);
  const parts: PackedPartEntry[] = [];
  let totalTris = hull.numTris;
  for (const part of rawParts) {
    const packed = packBufferGeometry(part.geometry);
    part.geometry.dispose();
    totalTris += packed.numTris;
    parts.push({
      name: part.name,
      mesh: packed,
      position: [part.position[0], part.position[1], part.position[2]],
      rotation: part.rotation
        ? [part.rotation[0], part.rotation[1], part.rotation[2]]
        : [0, 0, 0],
      motion: part.motion,
    });
  }

  // Compute exact rest-pose bounding center & radius across hull + all sub-parts
  const draft: CachedHangarVehicle = {
    key,
    factionId,
    slotFormId,
    spec,
    layout,
    hull,
    parts,
    totalTris,
    center: [0, 1, 0],
    radius: 2.2,
  };
  const restDraws = computeVehicleDrawList(draft, 0, false, 0, 0);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const item of restDraws) {
    const m = item.model;
    const d = item.mesh.data;
    for (let i = 0; i < d.length; i += FLOATS_PER_VERTEX) {
      const x = d[i]!;
      const y = d[i + 1]!;
      const z = d[i + 2]!;
      const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wz < minZ) minZ = wz;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
      if (wz > maxZ) maxZ = wz;
    }
  }

  const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
  const cy = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0.9;
  const cz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;
  let maxDistSq = 1.0;
  for (const item of restDraws) {
    const m = item.model;
    const d = item.mesh.data;
    for (let i = 0; i < d.length; i += FLOATS_PER_VERTEX) {
      const x = d[i]!;
      const y = d[i + 1]!;
      const z = d[i + 2]!;
      const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]! - cx;
      const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]! - cy;
      const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]! - cz;
      const distSq = wx * wx + wy * wy + wz * wz;
      if (distSq > maxDistSq) maxDistSq = distSq;
    }
  }

  const entry: CachedHangarVehicle = {
    ...draft,
    center: [cx, cy, cz],
    radius: Math.max(1.4, Math.sqrt(maxDistSq)),
  };
  CPU_VEHICLE_CACHE.set(key, entry);
  return entry;
}

const VEH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aEdge;
layout(location=3) in vec3 aBase;
layout(location=4) in vec3 aGlow;
layout(location=5) in vec4 aMat;
uniform mat4 uModel;
uniform mat4 uVP;
out vec3 vWorldPos;
out vec3 vNorm;
out vec3 vEdge;
out vec3 vBase;
out vec3 vGlow;
out vec4 vMat;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  vEdge = aEdge;
  vBase = aBase;
  vGlow = aGlow;
  vMat = aMat;
  gl_Position = uVP * wp;
}`;

const VEH_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNorm;
in vec3 vEdge;
in vec3 vBase;
in vec3 vGlow;
in vec4 vMat;
uniform vec3 uCamPos;
uniform float uWire;
out vec4 fragColor;
void main() {
  vec3 N = normalize(vNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);

  vec3 baseLin = pow(max(vBase, vec3(0.0)), vec3(2.2));
  vec3 glowLin = pow(max(vGlow, vec3(0.0)), vec3(2.2));

  vec3 L1 = normalize(vec3(0.55, 0.85, -0.46));
  vec3 L2 = normalize(vec3(-0.62, 0.28, 0.72));
  float ndl1 = max(dot(N, L1), 0.0);
  float ndl2 = max(dot(N, L2), 0.0);
  float hemi = 0.5 + 0.5 * N.y;

  vec3 H1 = normalize(L1 + V);
  float spec = pow(max(dot(N, H1), 0.0), 36.0) * (0.14 + 0.16 * vMat.x);
  vec3 hullFloor = max(baseLin, glowLin * 0.015 + vec3(0.008, 0.011, 0.018));
  vec3 litBase = hullFloor * (0.28 + 1.05 * ndl1 + 0.34 * ndl2 + 0.22 * hemi)
               + mix(vec3(0.85, 0.92, 1.0), glowLin, 0.55) * spec;

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);
  vec3 rim = glowLin * fresnel * (0.22 + 0.42 * vMat.x);

  float isGlow = smoothstep(1.85, 2.32, vMat.y);
  vec3 fillGlow = glowLin * (isGlow * 0.95);

  vec3 d = max(fwidth(vEdge), vec3(1e-5));
  float widthMul = mix(1.38 * vMat.w, 2.1 * vMat.w, uWire);
  vec3 a3 = smoothstep(vec3(0.0), d * widthMul, vEdge);
  float edge = 1.0 - min(min(a3.x, a3.y), a3.z);

  vec3 edgeCol = glowLin * (1.05 + 0.75 * vMat.y);
  vec3 solidCol = mix(litBase + rim, fillGlow + litBase * 0.32, isGlow * 0.65)
                + edgeCol * edge * (1.15 + 0.45 * isGlow);

  vec3 wireCol = vec3(0.005, 0.009, 0.02) + glowLin * (0.04 + 0.25 * fresnel + 0.35 * isGlow) + edgeCol * edge * 1.95;
  vec3 col = mix(solidCol, wireCol, uWire);

  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}`;

const GRID_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aXZ;
uniform mat4 uVP;
out vec2 vXZ;
void main() {
  vXZ = aXZ;
  gl_Position = uVP * vec4(aXZ.x, 0.0, aXZ.y, 1.0);
}`;

const GRID_FS = `#version 300 es
precision highp float;
in vec2 vXZ;
uniform vec3 uAccent;
out vec4 fragColor;
void main() {
  float r = length(vXZ);
  float fade = exp(-r * r * 0.018);
  if (fade < 0.008) discard;

  vec2 g1 = abs(fract(vXZ - 0.5) - 0.5) / max(fwidth(vXZ), vec2(1e-4));
  float line1 = 1.0 - min(min(g1.x, g1.y), 1.0);
  vec2 g2 = abs(fract(vXZ * 2.0 - 0.5) - 0.5) / max(fwidth(vXZ * 2.0), vec2(1e-4));
  float line2 = 1.0 - min(min(g2.x, g2.y), 1.0);

  float ringD = abs(r - 2.75) / max(fwidth(r), 1e-4);
  float ring = 1.0 - smoothstep(0.0, 2.0, ringD);
  float innerD = abs(r - 1.55) / max(fwidth(r), 1e-4);
  float innerRing = (1.0 - smoothstep(0.0, 1.6, innerD)) * 0.42;

  vec2 cp = vec2(abs(vXZ.x), vXZ.y + 3.15);
  float chev = smoothstep(0.09, 0.02, abs(cp.y - cp.x * 0.85)) * step(cp.x, 0.42);

  float pool = exp(-r * r * 0.17) * 0.2;
  float alpha = clamp((line1 * 0.36 + line2 * 0.1 + ring * 0.85 + innerRing + chev * 0.9) * fade + pool, 0.0, 0.92);
  vec3 col = mix(vec3(0.14, 0.24, 0.42), uAccent, 0.62 + 0.38 * max(ring, chev));
  col *= (0.85 + 0.6 * max(ring, chev));
  fragColor = vec4(col, alpha);
}`;

function compileGlProgram(
  gl: WebGL2RenderingContext,
  vsSrc: string,
  fsSrc: string,
): WebGLProgram | null {
  const compileShader = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };
  const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function estimateDps(spec: FactionVehicleSpec): string {
  return ((spec.weaponDamage * spec.burstCount) / Math.max(0.05, spec.fireIntervalSec)).toFixed(1);
}

function formatPartLabel(name: string): string {
  return name.replace(/([a-z])([A-Z])/g, '$1 $2');
}

function describeMotion(motion: FactionVehiclePartSpec['motion']): string {
  if (motion.kind === 'spin') return `spin ${motion.axis.toUpperCase()}`;
  return motion.kind;
}

const VEHICLE_HANGAR_CSS = /* css */ `
.gvec-vh-panel {
  width: min(1160px, 96vw);
  height: min(676px, 93vh);
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  gap: 8px;
  overflow: hidden;
  box-sizing: border-box;
}

.gvec-vh-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(44, 246, 255, 0.22);
  flex-shrink: 0;
  min-width: 0;
}

.gvec-vh-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.gvec-vh-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #2ee6ff;
  box-shadow: 0 0 10px #2ee6ff;
}

.gvec-vh-title {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: #ffffff;
  white-space: nowrap;
  text-shadow: 0 0 14px rgba(44, 246, 255, 0.45);
}

.gvec-vh-badge {
  padding: 2px 7px;
  background: rgba(44, 246, 255, 0.12);
  border: 1px solid rgba(44, 246, 255, 0.36);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #aaf8ff;
  white-space: nowrap;
}

.gvec-vh-toolbar {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: nowrap;
  flex-shrink: 0;
}

.gvec-vh-mode-group {
  display: inline-flex;
  gap: 3px;
  padding: 2px;
  background: rgba(3, 8, 18, 0.85);
  border: 1px solid rgba(148, 200, 232, 0.24);
  clip-path: var(--gvec-chamfer-sm);
}

.gvec-vh-ctl {
  appearance: none;
  -webkit-appearance: none;
  padding: 4px 8px;
  background: rgba(8, 16, 30, 0.82);
  border: 1px solid rgba(148, 200, 232, 0.26);
  clip-path: var(--gvec-chamfer-sm);
  color: var(--gvec-text-dim);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.gvec-vh-ctl:hover,
.gvec-vh-ctl:focus-visible {
  border-color: rgba(44, 246, 255, 0.65);
  color: #ffffff;
}

.gvec-vh-ctl.active {
  background: rgba(44, 246, 255, 0.2);
  border-color: var(--vh-accent, #2cf6ff);
  color: #ffffff;
  box-shadow: 0 0 10px rgba(44, 246, 255, 0.24);
}

.gvec-vh-compare-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(5, 13, 26, 0.84);
  border: 1px solid rgba(44, 246, 255, 0.24);
  clip-path: var(--gvec-chamfer-sm);
  flex-shrink: 0;
}

.gvec-vh-compare-bar.hidden,
.gvec-vh-hidden {
  display: none !important;
}

.gvec-vh-compare-label {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-vh-compare-slots {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
}

.gvec-vh-workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 10px;
  overflow: hidden;
}

.gvec-vh-workspace.compare-mode {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gvec-vh-left {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
}

.gvec-vh-workspace.compare-mode .gvec-vh-left {
  flex: 1;
}

.gvec-vh-viewport {
  position: relative;
  flex: 1;
  min-height: 240px;
  background: #050811;
  border: 1px solid color-mix(in srgb, var(--vh-accent, #2cf6ff) 48%, rgba(148, 200, 232, 0.26));
  clip-path: var(--gvec-chamfer-md);
  overflow: hidden;
  user-select: none;
  box-shadow: inset 0 0 28px rgba(44, 246, 255, 0.08);
}

.gvec-vh-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: grab;
}

.gvec-vh-canvas:active {
  cursor: grabbing;
}

.gvec-vh-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 9px;
}

.gvec-vh-hud-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.gvec-vh-hud-row.bottom {
  align-items: flex-end;
}

.gvec-vh-chip {
  background: rgba(5, 10, 22, 0.82);
  border: 1px solid rgba(148, 200, 232, 0.28);
  clip-path: var(--gvec-chamfer-sm);
  padding: 4px 8px;
  color: #e6f6ff;
  backdrop-filter: blur(6px);
  min-width: 0;
}

.gvec-vh-chip-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

.gvec-vh-chip-sub {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  letter-spacing: 0.09em;
  color: rgba(186, 222, 245, 0.8);
  text-transform: uppercase;
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-vh-hud-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}

.gvec-vh-hud-btn {
  pointer-events: auto;
  appearance: none;
  -webkit-appearance: none;
  padding: 4px 8px;
  background: rgba(7, 15, 30, 0.88);
  border: 1px solid rgba(44, 246, 255, 0.45);
  clip-path: var(--gvec-chamfer-sm);
  color: #e8fcff;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
  outline: none;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gvec-vh-hud-btn:hover {
  background: rgba(44, 246, 255, 0.22);
  border-color: #ffffff;
  color: #ffffff;
}

.gvec-vh-hud-btn.recoil {
  border-color: rgba(255, 190, 46, 0.72);
  color: #ffe28a;
  background: rgba(42, 24, 6, 0.85);
}

.gvec-vh-hud-btn.recoil:hover {
  background: rgba(255, 190, 46, 0.26);
  border-color: #ffbe2e;
  color: #ffffff;
}

.gvec-vh-quick-slots {
  pointer-events: auto;
  display: inline-flex;
  gap: 4px;
}

.gvec-vh-compare-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
}

.gvec-vh-quad {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 7px 8px;
  border-color: rgba(148, 200, 232, 0.24);
  box-sizing: border-box;
}

.gvec-vh-quad.br {
  border-right: 1px solid rgba(148, 200, 232, 0.24);
}

.gvec-vh-quad.bb {
  border-bottom: 1px solid rgba(148, 200, 232, 0.24);
}

.gvec-vh-roster {
  flex-shrink: 0;
  background: rgba(5, 12, 24, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gvec-vh-roster-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
}

.gvec-vh-matrix {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.gvec-vh-fac-box {
  padding: 5px 6px;
  background: rgba(4, 10, 20, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.18);
  clip-path: var(--gvec-chamfer-sm);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.gvec-vh-fac-box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.gvec-vh-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
}

.gvec-vh-slot-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 3px 5px;
  background: rgba(8, 16, 30, 0.78);
  border: 1px solid rgba(148, 200, 232, 0.18);
  clip-path: var(--gvec-chamfer-sm);
  color: rgba(214, 236, 250, 0.85);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.4px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  outline: none;
  transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease;
}

.gvec-vh-slot-btn:hover {
  border-color: rgba(255, 255, 255, 0.55);
  color: #ffffff;
}

.gvec-vh-side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding-right: 3px;
}

.gvec-vh-card {
  background: rgba(5, 12, 24, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.2);
  clip-path: var(--gvec-chamfer-sm);
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex-shrink: 0;
}

.gvec-vh-spec-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.gvec-vh-vtitle {
  margin: 0;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #ffffff;
  line-height: 1.15;
}

.gvec-vh-slot-pill {
  display: inline-block;
  margin-top: 3px;
  padding: 1px 6px;
  border: 1px solid var(--vh-accent, #2cf6ff);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.2px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #dffaff;
  text-transform: uppercase;
}

.gvec-vh-allegiance-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 5px 9px;
  border: 1px solid var(--vh-accent, #2cf6ff);
  background: color-mix(in srgb, var(--vh-accent, #2cf6ff) 18%, rgba(5, 14, 28, 0.92));
  clip-path: var(--gvec-chamfer-sm);
  color: #ffffff;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.6px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
  outline: none;
  flex-shrink: 0;
  box-shadow: 0 0 12px color-mix(in srgb, var(--vh-accent, #2cf6ff) 28%, transparent);
  transition: background 0.14s ease, box-shadow 0.14s ease, transform 0.1s ease;
}

.gvec-vh-allegiance-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--vh-accent, #2cf6ff) 32%, rgba(8, 22, 42, 0.96));
  box-shadow: 0 0 16px color-mix(in srgb, var(--vh-accent, #2cf6ff) 48%, transparent);
  transform: translateY(-1px);
}

.gvec-vh-allegiance-btn.is-active {
  background: rgba(24, 72, 52, 0.78);
  border-color: #24ff9e;
  color: #9effd3;
  box-shadow: 0 0 10px rgba(36, 255, 158, 0.25);
  cursor: default;
}

.gvec-vh-allegiance-btn.is-locked {
  background: rgba(44, 30, 12, 0.78);
  border-color: rgba(245, 208, 97, 0.65);
  color: #f5d061;
  box-shadow: none;
  cursor: default;
}

.gvec-vh-tagline {
  margin: 0;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10.5px;
  line-height: 1.35;
  color: rgba(206, 232, 248, 0.88);
}

.gvec-vh-weapon-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  background: rgba(3, 8, 18, 0.88);
  border: 1px solid rgba(148, 200, 232, 0.18);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.2px;
}

.gvec-vh-ability-bar {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px 8px;
  background: rgba(5, 13, 26, 0.88);
  border: 1px solid rgba(44, 246, 255, 0.28);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
}

.gvec-vh-ability-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 9px;
}

.gvec-vh-ability-key {
  display: inline-block;
  padding: 1px 4px;
  border: 1px solid currentColor;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.08em;
  margin-right: 4px;
}

.gvec-vh-ability-desc {
  margin: 0;
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 9.6px;
  line-height: 1.3;
  color: rgba(196, 224, 244, 0.86);
}

.gvec-vh-bars {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 12px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.8px;
}

.gvec-vh-bar-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 3px;
  color: var(--gvec-text-dim);
}

.gvec-vh-bar-pips {
  display: flex;
  gap: 3px;
}

.gvec-vh-bar-pip {
  height: 5px;
  flex: 1;
  background: rgba(148, 200, 232, 0.18);
}

.gvec-vh-telemetry {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.gvec-vh-tile {
  padding: 4px 6px;
  background: rgba(3, 8, 18, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.16);
  clip-path: var(--gvec-chamfer-sm);
  min-width: 0;
}

.gvec-vh-tile-k {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 7.8px;
  letter-spacing: 0.06em;
  color: var(--gvec-text-dim);
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-vh-tile-v {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.2px;
  font-weight: 700;
  color: #f0fdff;
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gvec-vh-parts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.gvec-vh-part-chip {
  padding: 2px 6px;
  background: rgba(3, 8, 18, 0.86);
  border: 1px solid rgba(148, 200, 232, 0.22);
  clip-path: var(--gvec-chamfer-sm);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 8.2px;
  color: #dffaff;
}

.gvec-vh-part-chip span {
  color: var(--gvec-text-dim);
}

.gvec-vh-faction-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.gvec-vh-faction-body {
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 10px;
  line-height: 1.35;
  color: rgba(212, 236, 250, 0.9);
  margin: 0;
}

.gvec-vh-procon {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding-top: 5px;
  border-top: 1px solid rgba(148, 200, 232, 0.14);
  font-family: var(--font-sans, system-ui, sans-serif);
  font-size: 9.5px;
  line-height: 1.3;
}

.gvec-vh-procon ul {
  margin: 3px 0 0;
  padding-left: 14px;
  color: var(--gvec-text-dim);
}

.gvec-vh-table-wrap {
  flex-shrink: 0;
  background: rgba(5, 12, 24, 0.88);
  border: 1px solid rgba(148, 200, 232, 0.22);
  clip-path: var(--gvec-chamfer-sm);
  padding: 7px 10px;
  overflow-x: auto;
}

.gvec-vh-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.2px;
  text-align: left;
}

.gvec-vh-table th {
  padding: 3px 6px;
  border-bottom: 1px solid rgba(148, 200, 232, 0.22);
  color: var(--gvec-text-dim);
  font-size: 8.2px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

.gvec-vh-table td {
  padding: 5px 6px;
  border-bottom: 1px solid rgba(148, 200, 232, 0.1);
  color: #e6f6ff;
  white-space: nowrap;
}

.gvec-vh-table tbody tr {
  cursor: pointer;
  transition: background 0.12s ease;
}

.gvec-vh-table tbody tr:hover {
  background: rgba(44, 246, 255, 0.12);
}

.gvec-vh-table .num {
  text-align: right;
}

@media (max-width: 1080px) {
  .gvec-vh-panel {
    padding: 10px 12px;
    gap: 6px;
  }
  .gvec-vh-title {
    font-size: 13px;
    letter-spacing: 0.14em;
  }
  .gvec-vh-badge {
    display: none;
  }
  .gvec-vh-ctl {
    padding: 4px 6px;
    font-size: 8.4px;
  }
  .gvec-vh-workspace {
    grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr);
    gap: 8px;
  }
}

@media (max-width: 860px) {
  .gvec-vh-panel {
    height: min(94vh, 94dvh);
    padding: 10px 12px;
  }
  .gvec-vh-header {
    flex-wrap: wrap;
    gap: 6px;
  }
  .gvec-vh-toolbar {
    flex-wrap: wrap;
    width: 100%;
    justify-content: flex-start;
  }
  .gvec-vh-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(250px, 46%) minmax(0, 1fr);
    overflow-y: auto;
  }
  .gvec-vh-viewport {
    min-height: 200px;
  }
  .gvec-vh-compare-bar {
    flex-wrap: wrap;
  }
  .gvec-vh-compare-slots {
    flex-wrap: wrap;
  }
}

body.glow-touch-active .gvec-vh-ctl,
body.glow-touch-active .gvec-vh-hud-btn {
  min-height: 36px;
  padding: 6px 10px;
}

body.glow-touch-active .gvec-vh-slot-btn {
  min-height: 34px;
  padding: 6px 6px;
}

body.glow-touch-active .gvec-vh-ability-key {
  display: none;
}
`;

/**
 * Interactive 3D Vehicle Hangar Modal (Glow v0.034).
 * Renders all 16 real faction vehicle meshes directly from `buildFactionVehicleGeometry`
 * and `buildFactionVehicleParts` on its own isolated WebGL2 canvas (with 2D Canvas fallback),
 * leaving Glow's main Three.js `ShaderRegistry` completely untouched (4 canonical shaders, 0 compiles).
 */
export class VehicleHangarModal extends BaseModal {
  private readonly callbacks: VehicleHangarModalCallbacks;

  private mode: VehicleHangarMode = 'showcase';
  private activeTab: VehicleHangarTabId = 'overview';
  private factionId: FactionId = 'weavers';
  private slotFormId: PlayerFormId = 'cycle';
  private activeAllegiance: FactionId = 'weavers';
  private inActiveRun = false;
  private gameMode: GameMode = 'normal';

  private autoRotate = true;
  private wireframe = false;
  private animateParts = true;

  private yaw = 0.62;
  private pitch = 0.34;
  private zoom = 1.0;
  private animT = 0;
  private recoilOffset = 0;
  private recoilPitch = 0;

  private dragging = false;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private disposed = false;

  // Dedicated isolated WebGL2 context (lazy-initialized on first open, freed on dispose)
  private glInitialized = false;
  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private vehProg: WebGLProgram | null = null;
  private gridProg: WebGLProgram | null = null;
  private gridVao: WebGLVertexArrayObject | null = null;
  private gridVbo: WebGLBuffer | null = null;
  private readonly glMeshes = new Map<PackedMeshData, GlMeshHandle>();
  private uVehModel: WebGLUniformLocation | null = null;
  private uVehVP: WebGLUniformLocation | null = null;
  private uVehCamPos: WebGLUniformLocation | null = null;
  private uVehWire: WebGLUniformLocation | null = null;
  private uGridVP: WebGLUniformLocation | null = null;
  private uGridAccent: WebGLUniformLocation | null = null;

  // DOM references
  private panelEl: HTMLDivElement | null = null;
  private hdrDotEl: HTMLDivElement | null = null;
  private btnShowcaseEl: HTMLButtonElement | null = null;
  private btnCompareEl: HTMLButtonElement | null = null;
  private btnAutoRotEl: HTMLButtonElement | null = null;
  private btnWireEl: HTMLButtonElement | null = null;
  private btnAnimEl: HTMLButtonElement | null = null;
  private compareSlotBarEl: HTMLDivElement | null = null;
  private compareSlotBtnsEl: HTMLDivElement | null = null;
  private workspaceEl: HTMLDivElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private singleHudEl: HTMLDivElement | null = null;
  private compareHudEl: HTMLDivElement | null = null;
  private hudGlyphEl: HTMLSpanElement | null = null;
  private hudNameEl: HTMLSpanElement | null = null;
  private hudSubEl: HTMLDivElement | null = null;
  private btnRecoilEl: HTMLButtonElement | null = null;
  private hudQuickSlotsEl: HTMLDivElement | null = null;
  private rosterSectionEl: HTMLDivElement | null = null;
  private matrixEl: HTMLDivElement | null = null;
  private sideColEl: HTMLDivElement | null = null;
  private vTitleEl: HTMLHeadingElement | null = null;
  private vSlotBadgeEl: HTMLSpanElement | null = null;
  private btnAllegianceEl: HTMLButtonElement | null = null;
  private vTaglineEl: HTMLParagraphElement | null = null;
  private vWeaponEl: HTMLSpanElement | null = null;
  private vWeaponKindEl: HTMLSpanElement | null = null;
  private vAbilityBarEl: HTMLDivElement | null = null;
  private vAbilityNameEl: HTMLElement | null = null;
  private vAbilityMetaEl: HTMLSpanElement | null = null;
  private vAbilityDescEl: HTMLParagraphElement | null = null;
  private vRatingBarsEl: HTMLDivElement | null = null;
  private vTelemetryEl: HTMLDivElement | null = null;
  private vPartsListEl: HTMLDivElement | null = null;
  private vMeshSpecEl: HTMLDivElement | null = null;
  private fGlyphEl: HTMLSpanElement | null = null;
  private fNameEl: HTMLSpanElement | null = null;
  private fCoalitionEl: HTMLSpanElement | null = null;
  private fDoctrineEl: HTMLDivElement | null = null;
  private fQuadEl: HTMLSpanElement | null = null;
  private fSummaryEl: HTMLParagraphElement | null = null;
  private fArchEl: HTMLSpanElement | null = null;
  private fCombatEl: HTMLSpanElement | null = null;
  private fStrengthsEl: HTMLUListElement | null = null;
  private fWeaknessesEl: HTMLUListElement | null = null;
  private compareTableWrapEl: HTMLDivElement | null = null;
  private compareTableTitleEl: HTMLDivElement | null = null;
  private compareTableBodyEl: HTMLTableSectionElement | null = null;

  private readonly onWindowResizeBound = (): void => {
    if (this.isOpen) {
      this.renderFrame();
    }
  };

  constructor(container: HTMLElement | null, callbacks: VehicleHangarModalCallbacks = {}) {
    super();
    this.callbacks = callbacks;

    if (
      this.mountModal(container, {
        ref: 'vehicleHangarModal',
        ariaLabel: '3D Vehicle Hangar',
        markup: this.buildMarkup(),
        styles: [
          [GLOW_DESIGN_SYSTEM_STYLE_ID, GLOW_DESIGN_SYSTEM_CSS],
          [HANGAR_STYLE_ID, VEHICLE_HANGAR_CSS],
        ],
        bindCloseButtons: true,
        onClose: callbacks.onClose,
        onUiInteract: callbacks.onUiInteract,
      })
    ) {
      this.bindElements();
    }
  }

  private buildMarkup(): string {
    return /* html */ `
      <div class="gvec-panel gvec-vh-panel" data-ref="hangarPanel">
        <div class="gvec-vh-header">
          <div class="gvec-vh-brand">
            <div class="gvec-vh-dot" data-ref="hdrDot"></div>
            <span class="gvec-vh-title">3D VEHICLE HANGAR</span>
          </div>
          <div class="gvec-vh-toolbar">
            <div class="gvec-vh-mode-group">
              <button type="button" class="gvec-vh-ctl active" data-action="mode-showcase" data-ref="btnShowcase">Showcase</button>
              <button type="button" class="gvec-vh-ctl" data-action="mode-compare" data-ref="btnCompare">Compare 4 Factions</button>
            </div>
            <button type="button" class="gvec-vh-ctl active" data-action="toggle-autorot" data-ref="btnAutoRot">Auto-Rot: ON</button>
            <button type="button" class="gvec-vh-ctl" data-action="toggle-wire" data-ref="btnWire">Holo Wire: OFF</button>
            <button type="button" class="gvec-vh-ctl active" data-action="toggle-anim" data-ref="btnAnim">Parts: ON</button>
            <button type="button" class="gvec-vh-ctl" data-action="reset-cam">Reset Cam</button>
            <button type="button" class="gvec-icon-btn" data-action="close">ESC &#10005;</button>
          </div>
        </div>

        <div class="gvec-vh-compare-bar hidden" data-ref="compareSlotBar">
          <span class="gvec-vh-compare-label">Synchronized 2&times;2 Comparison &middot; Drag any quadrant to orbit all 4 together</span>
          <div class="gvec-vh-compare-slots" data-ref="compareSlotBtns"></div>
        </div>

        <div class="gvec-vh-workspace" data-ref="workspace">
          <div class="gvec-vh-left">
            <div class="gvec-vh-viewport" data-ref="viewportFrame">
              <canvas class="gvec-vh-canvas" data-ref="hangarCanvas"></canvas>
              <div class="gvec-vh-hud" data-ref="singleHud">
                <div class="gvec-vh-hud-row">
                  <div class="gvec-vh-chip">
                    <div class="gvec-vh-chip-title">
                      <span data-ref="hudGlyph">&#9671;</span>
                      <span data-ref="hudName">Silkblade Runner</span>
                    </div>
                    <div class="gvec-vh-chip-sub" data-ref="hudSub">THE WEAVERS &middot; VELOCITY SKIFF</div>
                  </div>
                  <div class="gvec-vh-hud-stack">
                    <button type="button" class="gvec-vh-hud-btn recoil gvec-vh-hidden" data-action="test-recoil" data-ref="btnRecoil">Test Siege Recoil</button>
                  </div>
                </div>
                <div class="gvec-vh-hud-row bottom">
                  <div class="gvec-vh-chip" style="font-family:var(--font-mono);font-size:8.4px;opacity:0.86;">Drag orbit &middot; Scroll/pinch zoom &middot; Dbl-click reset</div>
                  <div class="gvec-vh-quick-slots" data-ref="hudQuickSlots"></div>
                </div>
              </div>
              <div class="gvec-vh-compare-hud gvec-vh-hidden" data-ref="compareHud"></div>
            </div>

            <div class="gvec-vh-roster" data-ref="rosterSection">
              <div class="gvec-vh-roster-head">
                <span>Select Any of 16 Faction Vehicles</span>
                <span>
                  <span style="color:#2ee6ff;">&#9679;</span> Harmonic Pact &nbsp;&nbsp;
                  <span style="color:#ff5a2a;">&#9679;</span> Iron Concord
                </span>
              </div>
              <div class="gvec-vh-matrix" data-ref="vehicleMatrix"></div>
            </div>
          </div>

          <div class="gvec-vh-side gvec-scroll" data-ref="sideCol">
            <div class="gvec-vh-card" style="gap:9px;">
              <div class="gvec-vh-spec-head">
                <div style="min-width:0;">
                  <h2 class="gvec-vh-vtitle" data-ref="vTitle">Silkblade Runner</h2>
                  <span class="gvec-vh-slot-pill" data-ref="vSlotBadge">SLOT 1 &middot; VELOCITY SKIFF</span>
                </div>
                <button type="button" class="gvec-vh-allegiance-btn" data-action="declare-allegiance" data-ref="btnAllegiance">&#9733; ACTIVE ALLEGIANCE</button>
              </div>

              <div class="gvec-tabs" role="tablist" aria-label="Vehicle Inspector Sections">
                <button type="button" class="gvec-tab-btn active" role="tab" aria-selected="true" data-hangar-tab="overview">Overview</button>
                <button type="button" class="gvec-tab-btn" role="tab" aria-selected="false" data-hangar-tab="specs">Tech Specs</button>
                <button type="button" class="gvec-tab-btn" role="tab" aria-selected="false" data-hangar-tab="doctrine">Doctrine</button>
              </div>

              <!-- TAB 1: OVERVIEW -->
              <div class="gvec-tab-panel" data-hangar-panel="overview" style="display:flex;flex-direction:column;gap:9px;">
                <p class="gvec-vh-tagline" data-ref="vTagline"></p>
                <div class="gvec-vh-weapon-bar">
                  <div><span style="color:var(--gvec-text-dim);">PRIMARY WEAPON: </span><strong data-ref="vWeapon">&mdash;</strong></div>
                  <span class="gvec-vh-badge" data-ref="vWeaponKind">BOLT</span>
                </div>
                <div class="gvec-vh-ability-bar" data-ref="vAbilityBar" style="padding:8px 10px;gap:5px;">
                  <div class="gvec-vh-ability-head">
                    <div><span class="gvec-vh-ability-key">[Q]</span><strong data-ref="vAbilityName" style="color:#eefcff;">&mdash;</strong></div>
                    <span class="gvec-vh-badge" data-ref="vAbilityMeta">CD</span>
                  </div>
                  <p class="gvec-vh-ability-desc" data-ref="vAbilityDesc" style="font-size:10.2px;line-height:1.38;"></p>
                </div>
                <div class="gvec-vh-bars" data-ref="vRatingBars" style="gap:9px 14px;padding-top:2px;"></div>
              </div>

              <!-- TAB 2: TECH SPECS -->
              <div class="gvec-tab-panel hidden" data-hangar-panel="specs" style="display:flex;flex-direction:column;gap:10px;">
                <div class="gvec-vh-telemetry" data-ref="vTelemetry"></div>
                <div style="padding-top:6px;border-top:1px solid rgba(148,200,232,0.14);">
                  <div style="font-family:var(--font-mono);font-size:8.2px;letter-spacing:0.12em;color:var(--gvec-text-dim);text-transform:uppercase;margin-bottom:5px;">Animated Sub-Parts</div>
                  <div class="gvec-vh-parts" data-ref="vPartsList"></div>
                </div>
                <div style="padding:6px 8px;background:rgba(3,8,18,0.82);border:1px solid rgba(148,200,232,0.16);clip-path:var(--gvec-chamfer-sm);font-family:var(--font-mono);font-size:8.6px;color:var(--gvec-text-dim);" data-ref="vMeshSpec"></div>
              </div>

              <!-- TAB 3: DOCTRINE -->
              <div class="gvec-tab-panel hidden" data-hangar-panel="doctrine" style="display:flex;flex-direction:column;gap:9px;">
                <div class="gvec-vh-faction-head">
                  <div style="display:flex;align-items:center;gap:7px;min-width:0;">
                    <span style="font-size:16px;font-weight:700;" data-ref="fGlyph">&#9671;</span>
                    <div style="min-width:0;">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span style="font-family:var(--font-mono);font-size:11px;font-weight:700;letter-spacing:0.1em;color:#fff;" data-ref="fName">THE WEAVERS</span>
                        <span class="gvec-vh-badge" data-ref="fCoalition">HARMONIC PACT</span>
                      </div>
                      <div style="font-family:var(--font-mono);font-size:8.4px;color:var(--gvec-text-dim);letter-spacing:0.08em;" data-ref="fDoctrine">VELOCITY &amp; LIGHTCRAFT</div>
                    </div>
                  </div>
                  <span class="gvec-vh-badge" data-ref="fQuad">NW</span>
                </div>
                <p class="gvec-vh-faction-body" data-ref="fSummary" style="font-size:10.6px;line-height:1.42;"></p>
                <div style="display:flex;flex-direction:column;gap:5px;padding-top:6px;border-top:1px solid rgba(148,200,232,0.14);font-size:10px;line-height:1.38;">
                  <div><strong style="color:#eefcff;">Architecture:</strong> <span style="color:var(--gvec-text-dim);" data-ref="fArch"></span></div>
                  <div><strong style="color:#eefcff;">Combat Doctrine:</strong> <span style="color:var(--gvec-text-dim);" data-ref="fCombat"></span></div>
                </div>
                <div class="gvec-vh-procon" style="font-size:10px;line-height:1.38;padding-top:7px;">
                  <div><strong style="color:#24ff9e;">STRENGTHS</strong><ul data-ref="fStrengths"></ul></div>
                  <div><strong style="color:#ffbe2e;">TRADE-OFFS</strong><ul data-ref="fWeaknesses"></ul></div>
                </div>
              </div>
            </div>
          </div>

          <div class="gvec-vh-table-wrap gvec-vh-hidden" data-ref="compareTableWrap">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
              <div style="font-family:var(--font-mono);font-size:10px;font-weight:700;letter-spacing:0.1em;color:#fff;text-transform:uppercase;" data-ref="compareTableTitle">Slot Comparison Telemetry</div>
              <div style="font-family:var(--font-mono);font-size:8.4px;color:var(--gvec-text-dim);">Equalized 3D scale &middot; Click any row to inspect</div>
            </div>
            <table class="gvec-vh-table">
              <thead>
                <tr>
                  <th>Faction &amp; Vehicle</th>
                  <th>Armament</th>
                  <th class="num">Cruise / Boost</th>
                  <th class="num">Hull + Shield</th>
                  <th class="num">Armor Mit.</th>
                  <th class="num">Est. DPS</th>
                  <th class="num">Range / Vel</th>
                  <th class="num">Evasion</th>
                  <th>Trait</th>
                </tr>
              </thead>
              <tbody data-ref="compareTableBody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  private bindElements(): void {
    const root = this.backdrop;
    if (!root) return;
    const q = <T extends Element>(ref: string): T | null =>
      root.querySelector<T>(`[data-ref="${ref}"]`);

    this.panelEl = q<HTMLDivElement>('hangarPanel');
    this.hdrDotEl = q<HTMLDivElement>('hdrDot');
    this.btnShowcaseEl = q<HTMLButtonElement>('btnShowcase');
    this.btnCompareEl = q<HTMLButtonElement>('btnCompare');
    this.btnAutoRotEl = q<HTMLButtonElement>('btnAutoRot');
    this.btnWireEl = q<HTMLButtonElement>('btnWire');
    this.btnAnimEl = q<HTMLButtonElement>('btnAnim');
    this.compareSlotBarEl = q<HTMLDivElement>('compareSlotBar');
    this.compareSlotBtnsEl = q<HTMLDivElement>('compareSlotBtns');
    this.workspaceEl = q<HTMLDivElement>('workspace');
    this.canvasEl = q<HTMLCanvasElement>('hangarCanvas');
    this.singleHudEl = q<HTMLDivElement>('singleHud');
    this.compareHudEl = q<HTMLDivElement>('compareHud');
    this.hudGlyphEl = q<HTMLSpanElement>('hudGlyph');
    this.hudNameEl = q<HTMLSpanElement>('hudName');
    this.hudSubEl = q<HTMLDivElement>('hudSub');
    this.btnRecoilEl = q<HTMLButtonElement>('btnRecoil');
    this.hudQuickSlotsEl = q<HTMLDivElement>('hudQuickSlots');
    this.rosterSectionEl = q<HTMLDivElement>('rosterSection');
    this.matrixEl = q<HTMLDivElement>('vehicleMatrix');
    this.sideColEl = q<HTMLDivElement>('sideCol');
    this.vTitleEl = q<HTMLHeadingElement>('vTitle');
    this.vSlotBadgeEl = q<HTMLSpanElement>('vSlotBadge');
    this.btnAllegianceEl = q<HTMLButtonElement>('btnAllegiance');
    this.vTaglineEl = q<HTMLParagraphElement>('vTagline');
    this.vWeaponEl = q<HTMLSpanElement>('vWeapon');
    this.vWeaponKindEl = q<HTMLSpanElement>('vWeaponKind');
    this.vAbilityBarEl = q<HTMLDivElement>('vAbilityBar');
    this.vAbilityNameEl = q<HTMLElement>('vAbilityName');
    this.vAbilityMetaEl = q<HTMLSpanElement>('vAbilityMeta');
    this.vAbilityDescEl = q<HTMLParagraphElement>('vAbilityDesc');
    this.vRatingBarsEl = q<HTMLDivElement>('vRatingBars');
    this.vTelemetryEl = q<HTMLDivElement>('vTelemetry');
    this.vPartsListEl = q<HTMLDivElement>('vPartsList');
    this.vMeshSpecEl = q<HTMLDivElement>('vMeshSpec');
    this.fGlyphEl = q<HTMLSpanElement>('fGlyph');
    this.fNameEl = q<HTMLSpanElement>('fName');
    this.fCoalitionEl = q<HTMLSpanElement>('fCoalition');
    this.fDoctrineEl = q<HTMLDivElement>('fDoctrine');
    this.fQuadEl = q<HTMLSpanElement>('fQuad');
    this.fSummaryEl = q<HTMLParagraphElement>('fSummary');
    this.fArchEl = q<HTMLSpanElement>('fArch');
    this.fCombatEl = q<HTMLSpanElement>('fCombat');
    this.fStrengthsEl = q<HTMLUListElement>('fStrengths');
    this.fWeaknessesEl = q<HTMLUListElement>('fWeaknesses');
    this.compareTableWrapEl = q<HTMLDivElement>('compareTableWrap');
    this.compareTableTitleEl = q<HTMLDivElement>('compareTableTitle');
    this.compareTableBodyEl = q<HTMLTableSectionElement>('compareTableBody');

    this.bindAction('mode-showcase', () => this.setMode('showcase'), this.callbacks.onUiInteract);
    this.bindAction('mode-compare', () => this.setMode('compare'), this.callbacks.onUiInteract);
    this.bindAction(
      'toggle-autorot',
      () => {
        this.autoRotate = !this.autoRotate;
        this.renderUI();
      },
      this.callbacks.onUiInteract,
    );
    this.bindAction(
      'toggle-wire',
      () => {
        this.wireframe = !this.wireframe;
        this.renderUI();
        this.renderFrame();
      },
      this.callbacks.onUiInteract,
    );
    this.bindAction(
      'toggle-anim',
      () => {
        this.animateParts = !this.animateParts;
        this.renderUI();
        this.renderFrame();
      },
      this.callbacks.onUiInteract,
    );
    this.bindAction('reset-cam', () => this.resetCamera(), this.callbacks.onUiInteract);
    this.bindAction('test-recoil', () => this.triggerRecoilTest(), this.callbacks.onUiInteract);
    this.bindAction('declare-allegiance', () => this.declareSelectedAllegiance(), this.callbacks.onUiInteract);

    // Delegated clicks for inspector tabs, 4×4 matrix, quick slots, compare slots, and inspect buttons/rows
    root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const tabEl = target.closest<HTMLButtonElement>('[data-hangar-tab]');
      if (tabEl) {
        const tab = tabEl.dataset['hangarTab'] as VehicleHangarTabId | undefined;
        if (tab === 'overview' || tab === 'specs' || tab === 'doctrine') {
          this.callbacks.onUiInteract?.();
          this.setActiveTab(tab);
        }
        return;
      }
      const el = target.closest<HTMLElement>('[data-fi],[data-qslot],[data-cslot],[data-inspect]');
      if (!el) return;
      const fi = el.dataset['fi'] as FactionId | undefined;
      const si = el.dataset['si'] as PlayerFormId | undefined;
      const qslot = el.dataset['qslot'] as PlayerFormId | undefined;
      const cslot = el.dataset['cslot'] as PlayerFormId | undefined;
      const inspect = el.dataset['inspect'] as FactionId | undefined;
      if (fi && si) {
        this.callbacks.onUiInteract?.();
        this.selectVehicle(fi, si);
      } else if (qslot) {
        this.callbacks.onUiInteract?.();
        this.selectVehicle(this.factionId, qslot);
      } else if (cslot) {
        this.callbacks.onUiInteract?.();
        this.slotFormId = cslot;
        this.renderUI();
        this.renderFrame();
      } else if (inspect) {
        this.callbacks.onUiInteract?.();
        this.factionId = inspect;
        this.mode = 'showcase';
        this.renderUI();
        this.renderFrame();
      }
    });

    this.bindCanvasPointerEvents();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this.onWindowResizeBound);
    }
  }

  private bindCanvasPointerEvents(): void {
    const canvas = this.canvasEl;
    if (!canvas || typeof canvas.addEventListener !== 'function') return;

    const preventGesture = (e: Event): void => {
      e.preventDefault();
    };
    canvas.addEventListener('gesturestart', preventGesture, { passive: false });
    canvas.addEventListener('gesturechange', preventGesture, { passive: false });
    canvas.addEventListener('gestureend', preventGesture, { passive: false });

    canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        e.preventDefault();
      }
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events in tests
        }
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragging = true;
        this.lastPinchDist = 0;
      } else if (this.pointers.size === 2) {
        const pts = Array.from(this.pointers.values());
        this.lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      }
    });

    canvas.addEventListener('pointermove', (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      if (e.pointerType !== 'mouse') {
        e.preventDefault();
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1 && this.dragging) {
        this.yaw -= dx * 0.0085;
        this.pitch = Math.max(-0.04, Math.min(1.32, this.pitch + dy * 0.0075));
        this.renderFrame();
      } else if (this.pointers.size >= 2) {
        const pts = Array.from(this.pointers.values());
        const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
        if (this.lastPinchDist > 4 && dist > 4) {
          this.zoom = Math.max(0.55, Math.min(2.2, this.zoom * (this.lastPinchDist / dist)));
          this.renderFrame();
        }
        this.lastPinchDist = dist;
      }
    });

    const releasePointer = (e: PointerEvent): void => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0) {
        this.dragging = false;
        this.lastPinchDist = 0;
      } else if (this.pointers.size === 1) {
        // Drop cleanly from 2-finger pinch to 1-finger orbit without any yaw/pitch/zoom jump
        this.lastPinchDist = 0;
        this.dragging = true;
      } else {
        const pts = Array.from(this.pointers.values());
        this.lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      }
    };
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);

    canvas.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        this.zoom = Math.max(0.55, Math.min(2.2, this.zoom * (e.deltaY > 0 ? 1.09 : 0.91)));
        this.renderFrame();
      },
      { passive: false },
    );

    canvas.addEventListener('dblclick', () => {
      this.resetCamera();
    });
  }

  getCameraOrbit(): { yaw: number; pitch: number; zoom: number; activePointers: number } {
    return {
      yaw: this.yaw,
      pitch: this.pitch,
      zoom: this.zoom,
      activePointers: this.pointers.size,
    };
  }

  private ensureAllVehiclesCached(): void {
    if (CPU_VEHICLE_CACHE.size >= 16) return;
    for (const fid of HANGAR_FACTION_ORDER) {
      for (const formId of ALL_PLAYER_FORM_IDS) {
        getOrBuildCachedVehicle(fid, formId);
      }
    }
  }

  private ensureRendererInitialized(): void {
    if (this.glInitialized || !this.canvasEl || typeof this.canvasEl.getContext !== 'function') {
      return;
    }
    this.glInitialized = true;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = this.canvasEl.getContext('webgl2', {
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      try {
        this.ctx2d = this.canvasEl.getContext('2d');
      } catch {
        this.ctx2d = null;
      }
      return;
    }

    const vehProg = compileGlProgram(gl, VEH_VS, VEH_FS);
    const gridProg = compileGlProgram(gl, GRID_VS, GRID_FS);
    if (!vehProg || !gridProg) {
      if (vehProg) gl.deleteProgram(vehProg);
      if (gridProg) gl.deleteProgram(gridProg);
      return;
    }

    this.gl = gl;
    this.vehProg = vehProg;
    this.gridProg = gridProg;
    this.uVehModel = gl.getUniformLocation(vehProg, 'uModel');
    this.uVehVP = gl.getUniformLocation(vehProg, 'uVP');
    this.uVehCamPos = gl.getUniformLocation(vehProg, 'uCamPos');
    this.uVehWire = gl.getUniformLocation(vehProg, 'uWire');
    this.uGridVP = gl.getUniformLocation(gridProg, 'uVP');
    this.uGridAccent = gl.getUniformLocation(gridProg, 'uAccent');

    const gridVao = gl.createVertexArray();
    const gridVbo = gl.createBuffer();
    if (gridVao && gridVbo) {
      gl.bindVertexArray(gridVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gridVbo);
      const s = 18;
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-s, -s, s, -s, s, s, -s, -s, s, s, -s, s]),
        gl.STATIC_DRAW,
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.gridVao = gridVao;
      this.gridVbo = gridVbo;
    }
  }

  private getOrCreateGlMesh(mesh: PackedMeshData): GlMeshHandle | null {
    const gl = this.gl;
    if (!gl) return null;
    const cached = this.glMeshes.get(mesh);
    if (cached) return cached;

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) return null;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    const attribs: readonly (readonly [number, number, number])[] = [
      [0, 3, 0],
      [1, 3, 12],
      [2, 3, 24],
      [3, 3, 36],
      [4, 3, 48],
      [5, 4, 60],
    ];
    for (const [loc, size, offset] of attribs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, VERTEX_STRIDE_BYTES, offset);
    }
    gl.bindVertexArray(null);

    const handle: GlMeshHandle = { vao, vbo, count: mesh.vCount };
    this.glMeshes.set(mesh, handle);
    return handle;
  }

  private isAllegianceLocked(): boolean {
    return this.inActiveRun && this.gameMode !== 'sandbox';
  }

  setActiveAllegiance(factionId: FactionId): void {
    this.activeAllegiance = factionId;
    if (this.isOpen) {
      this.renderUI();
    }
  }

  setInActiveRun(inRun: boolean, mode?: GameMode): void {
    this.inActiveRun = inRun;
    if (mode) this.gameMode = mode;
    if (this.isOpen) {
      this.renderUI();
    }
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    if (this.isOpen) {
      this.renderUI();
    }
  }

  resetCamera(): void {
    this.yaw = 0.62;
    this.pitch = 0.34;
    this.zoom = 1.0;
    this.renderFrame();
  }

  triggerRecoilTest(): void {
    this.recoilOffset = 0.68;
    this.recoilPitch = 0.045;
    this.renderFrame();
  }

  declareSelectedAllegiance(): boolean {
    if (this.isAllegianceLocked()) return false;
    if (this.factionId === this.activeAllegiance) return false;
    this.activeAllegiance = this.factionId;
    this.callbacks.onSelectAllegiance?.(this.factionId);
    this.renderUI();
    return true;
  }

  selectVehicle(factionId: FactionId, slotFormId: PlayerFormId): void {
    this.factionId = factionId;
    this.slotFormId = slotFormId;
    this.recoilOffset = 0;
    this.recoilPitch = 0;
    this.ensureAllVehiclesCached();
    this.renderUI();
    if (this.isOpen) {
      this.renderFrame();
    }
  }

  getActiveTab(): VehicleHangarTabId {
    return this.activeTab;
  }

  setActiveTab(tab: VehicleHangarTabId): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.syncTabs();
    if (this.sideColEl) {
      this.sideColEl.scrollTop = 0;
    }
  }

  private syncTabs(): void {
    const root = this.backdrop;
    if (!root) return;
    root.querySelectorAll<HTMLButtonElement>('[data-hangar-tab]').forEach((btn) => {
      const isActive = btn.dataset['hangarTab'] === this.activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    root.querySelectorAll<HTMLElement>('[data-hangar-panel]').forEach((panel) => {
      const isActive = panel.dataset['hangarPanel'] === this.activeTab;
      panel.classList.toggle('hidden', !isActive);
    });
  }

  setMode(mode: VehicleHangarMode): void {
    this.mode = mode;
    this.renderUI();
    if (this.isOpen) {
      this.renderFrame();
    }
  }

  override open(opts?: VehicleHangarOpenOptions): void {
    if (this.disposed) return;
    if (opts?.factionId) this.factionId = opts.factionId;
    else this.factionId = this.activeAllegiance;
    if (opts?.slotFormId) this.slotFormId = opts.slotFormId;
    if (opts?.mode) this.mode = opts.mode;
    this.activeTab = 'overview';

    this.ensureAllVehiclesCached();
    super.open();
    this.ensureRendererInitialized();
    this.syncTabs();
    this.renderUI();
    this.renderFrame();
    this.startLoop();
  }

  override toggle(opts?: VehicleHangarOpenOptions): boolean {
    if (this.isOpen) {
      this.close();
    } else {
      this.open(opts);
    }
    return this.isOpen;
  }

  protected override onBeforeClose(): void {
    this.stopLoop();
    this.dragging = false;
    this.pointers.clear();
    this.lastPinchDist = 0;
  }

  private startLoop(): void {
    if (this.rafId !== null || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }
    this.lastFrameMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    const tick = (nowMs: number): void => {
      if (!this.isOpen || this.disposed) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) * 0.001));
      this.lastFrameMs = nowMs;

      if (this.autoRotate && !this.dragging) {
        this.yaw += dt * 0.42;
      }
      if (this.animateParts) {
        this.animT += dt;
      }
      if (this.recoilOffset > 1e-4) {
        this.recoilOffset *= Math.exp(-6.2 * dt);
      } else {
        this.recoilOffset = 0;
      }
      if (this.recoilPitch > 1e-4) {
        this.recoilPitch *= Math.exp(-7.5 * dt);
      } else {
        this.recoilPitch = 0;
      }

      this.renderFrame();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  private renderSceneGL(
    vx: number,
    vy: number,
    vw: number,
    vh: number,
    vehicle: CachedHangarVehicle,
    overrideRadius: number,
  ): void {
    const gl = this.gl;
    if (!gl || !this.vehProg || !this.gridProg) return;

    gl.viewport(vx, vy, vw, vh);
    gl.scissor(vx, vy, vw, vh);
    gl.clearColor(0.02, 0.03, 0.065, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = Math.max(vw / Math.max(vh, 1), 0.3);
    const radius = overrideRadius > 0 ? overrideRadius : vehicle.radius;
    const dist = Math.max(4.5, radius * 2.48) * this.zoom * (aspect < 1.15 ? 1.18 : 1.0);
    const c = vehicle.center;
    const cp = Math.cos(this.pitch);
    const eye: readonly [number, number, number] = [
      c[0] + dist * Math.sin(this.yaw) * cp,
      Math.max(0.25, c[1] + dist * Math.sin(this.pitch)),
      c[2] - dist * Math.cos(this.yaw) * cp,
    ];
    const vp = mat4Mul(mat4Perspective(0.76, aspect, 0.1, 120), mat4LookAt(eye, c));

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    if (this.gridVao) {
      gl.useProgram(this.gridProg);
      gl.uniformMatrix4fv(this.uGridVP, false, vp);
      const rgb = hexToRgb01(vehicle.spec.accentHex);
      gl.uniform3f(this.uGridAccent, rgb[0], rgb[1], rgb[2]);
      gl.bindVertexArray(this.gridVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);

    gl.useProgram(this.vehProg);
    gl.uniformMatrix4fv(this.uVehVP, false, vp);
    gl.uniform3f(this.uVehCamPos, eye[0], eye[1], eye[2]);
    gl.uniform1f(this.uVehWire, this.wireframe ? 1.0 : 0.0);

    const draws = computeVehicleDrawList(
      vehicle,
      this.animT,
      this.animateParts,
      this.recoilOffset,
      this.recoilPitch,
    );
    for (const item of draws) {
      const handle = this.getOrCreateGlMesh(item.mesh);
      if (!handle) continue;
      gl.uniformMatrix4fv(this.uVehModel, false, item.model);
      gl.bindVertexArray(handle.vao);
      gl.drawArrays(gl.TRIANGLES, 0, handle.count);
    }
    gl.bindVertexArray(null);
  }

  private renderScene2D(
    vx: number,
    vy: number,
    vw: number,
    vh: number,
    vehicle: CachedHangarVehicle,
    overrideRadius: number,
  ): void {
    const ctx = this.ctx2d;
    if (!ctx) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(vx, vy, vw, vh);
    ctx.clip();
    ctx.fillStyle = '#060913';
    ctx.fillRect(vx, vy, vw, vh);

    const aspect = Math.max(vw / Math.max(vh, 1), 0.3);
    const radius = overrideRadius > 0 ? overrideRadius : vehicle.radius;
    const dist = Math.max(4.5, radius * 2.5) * this.zoom;
    const c = vehicle.center;
    const cp = Math.cos(this.pitch);
    const eye: readonly [number, number, number] = [
      c[0] + dist * Math.sin(this.yaw) * cp,
      Math.max(0.25, c[1] + dist * Math.sin(this.pitch)),
      c[2] - dist * Math.cos(this.yaw) * cp,
    ];
    const vp = mat4Mul(mat4Perspective(0.76, aspect, 0.1, 120), mat4LookAt(eye, c));

    ctx.strokeStyle = vehicle.spec.accentHex;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.84;

    const draws = computeVehicleDrawList(
      vehicle,
      this.animT,
      this.animateParts,
      this.recoilOffset,
      this.recoilPitch,
    );
    for (const item of draws) {
      const mvp = mat4Mul(vp, item.model);
      const data = item.mesh.data;
      ctx.beginPath();
      for (let tri = 0; tri < data.length; tri += FLOATS_PER_VERTEX * 3) {
        const pts: [number, number][] = [];
        for (let k = 0; k < 3; k++) {
          const o = tri + k * FLOATS_PER_VERTEX;
          const x = data[o]!;
          const y = data[o + 1]!;
          const z = data[o + 2]!;
          const w = mvp[3]! * x + mvp[7]! * y + mvp[11]! * z + mvp[15]!;
          if (w <= 0.05) {
            pts.length = 0;
            break;
          }
          const sx = vx + (((mvp[0]! * x + mvp[4]! * y + mvp[8]! * z + mvp[12]!) / w) * 0.5 + 0.5) * vw;
          const sy = vy + (0.5 - ((mvp[1]! * x + mvp[5]! * y + mvp[9]! * z + mvp[13]!) / w) * 0.5) * vh;
          pts.push([sx, sy]);
        }
        if (pts.length === 3) {
          ctx.moveTo(pts[0]![0], pts[0]![1]);
          ctx.lineTo(pts[1]![0], pts[1]![1]);
          ctx.lineTo(pts[2]![0], pts[2]![1]);
          ctx.closePath();
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  renderFrame(): void {
    const canvas = this.canvasEl;
    if (!canvas || (!this.gl && !this.ctx2d)) return;

    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const cssW = canvas.clientWidth || 640;
    const cssH = canvas.clientHeight || 360;
    const w = Math.max(1, Math.floor(cssW * dpr));
    const h = Math.max(1, Math.floor(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    if (this.gl) {
      this.gl.enable(this.gl.SCISSOR_TEST);
      if (this.mode === 'showcase') {
        const veh = getOrBuildCachedVehicle(this.factionId, this.slotFormId);
        this.renderSceneGL(0, 0, w, h, veh, 0);
      } else {
        const vehicles = HANGAR_FACTION_ORDER.map((fid) => getOrBuildCachedVehicle(fid, this.slotFormId));
        const maxR = Math.max(...vehicles.map((v) => v.radius));
        const hw = Math.floor(w / 2);
        const hh = Math.floor(h / 2);
        // GL origin is bottom-left: TL = Weavers, TR = Architects, BL = Reclaimers, BR = Archivists
        const quads: readonly (readonly [number, number, number, number])[] = [
          [0, hh, hw, h - hh],
          [hw, hh, w - hw, h - hh],
          [0, 0, hw, hh],
          [hw, 0, w - hw, hh],
        ];
        for (let i = 0; i < 4; i++) {
          const q = quads[i]!;
          this.renderSceneGL(q[0], q[1], q[2], q[3], vehicles[i]!, maxR);
        }
      }
      this.gl.disable(this.gl.SCISSOR_TEST);
    } else if (this.ctx2d) {
      if (this.mode === 'showcase') {
        const veh = getOrBuildCachedVehicle(this.factionId, this.slotFormId);
        this.renderScene2D(0, 0, w, h, veh, 0);
      } else {
        const vehicles = HANGAR_FACTION_ORDER.map((fid) => getOrBuildCachedVehicle(fid, this.slotFormId));
        const maxR = Math.max(...vehicles.map((v) => v.radius));
        const hw = Math.floor(w / 2);
        const hh = Math.floor(h / 2);
        const quads: readonly (readonly [number, number, number, number])[] = [
          [0, 0, hw, hh],
          [hw, 0, w - hw, hh],
          [0, hh, hw, h - hh],
          [hw, hh, w - hw, h - hh],
        ];
        for (let i = 0; i < 4; i++) {
          const q = quads[i]!;
          this.renderScene2D(q[0], q[1], q[2], q[3], vehicles[i]!, maxR);
        }
      }
    }
  }

  private renderUI(): void {
    if (!this.backdrop) return;
    this.ensureAllVehiclesCached();

    const veh = getOrBuildCachedVehicle(this.factionId, this.slotFormId);
    const spec = veh.spec;
    const pitch = FACTION_PITCH_CARDS[this.factionId];
    const ident = FACTION_IDENTITIES[this.factionId];
    const def = FACTION_DEFINITIONS[this.factionId];
    const allyIdent = FACTION_IDENTITIES[getCoalitionAlly(this.factionId)];
    const isCompare = this.mode === 'compare';

    this.panelEl?.style.setProperty('--vh-accent', ident.primaryHex);
    if (this.hdrDotEl) {
      this.hdrDotEl.style.background = ident.primaryHex;
      this.hdrDotEl.style.boxShadow = `0 0 10px ${ident.primaryHex}`;
    }

    this.btnShowcaseEl?.classList.toggle('active', !isCompare);
    this.btnCompareEl?.classList.toggle('active', isCompare);
    if (this.btnAutoRotEl) {
      this.btnAutoRotEl.textContent = `Auto-Rot: ${this.autoRotate ? 'ON' : 'OFF'}`;
      this.btnAutoRotEl.classList.toggle('active', this.autoRotate);
    }
    if (this.btnWireEl) {
      this.btnWireEl.textContent = `Holo Wire: ${this.wireframe ? 'ON' : 'OFF'}`;
      this.btnWireEl.classList.toggle('active', this.wireframe);
    }
    if (this.btnAnimEl) {
      this.btnAnimEl.textContent = `Parts: ${this.animateParts ? 'ON' : 'OFF'}`;
      this.btnAnimEl.classList.toggle('active', this.animateParts);
    }

    this.compareSlotBarEl?.classList.toggle('hidden', !isCompare);
    this.workspaceEl?.classList.toggle('compare-mode', isCompare);
    this.singleHudEl?.classList.toggle('gvec-vh-hidden', isCompare);
    this.compareHudEl?.classList.toggle('gvec-vh-hidden', !isCompare);
    this.rosterSectionEl?.classList.toggle('gvec-vh-hidden', isCompare);
    this.sideColEl?.classList.toggle('gvec-vh-hidden', isCompare);
    this.compareTableWrapEl?.classList.toggle('gvec-vh-hidden', !isCompare);

    if (isCompare) {
      this.renderCompareModeUI();
    } else {
      this.renderShowcaseModeUI(veh, spec, pitch, ident, def.displayName, allyIdent.shortCode);
    }
  }

  private renderCompareModeUI(): void {
    const slotInfo = SLOT_META.find((s) => s.id === this.slotFormId) ?? SLOT_META[0]!;
    if (this.compareSlotBtnsEl) {
      this.compareSlotBtnsEl.innerHTML = SLOT_META.map(
        (s) =>
          `<button type="button" class="gvec-vh-ctl${s.id === this.slotFormId ? ' active' : ''}" data-cslot="${s.id}">${s.name}</button>`,
      ).join('');
    }
    if (this.compareTableTitleEl) {
      this.compareTableTitleEl.textContent = `${slotInfo.name} — 4-Faction Balanced Comparison`;
    }
    if (this.compareHudEl) {
      this.compareHudEl.innerHTML = HANGAR_FACTION_ORDER.map((fid, idx) => {
        const v = getOrBuildCachedVehicle(fid, this.slotFormId);
        const fIdent = FACTION_IDENTITIES[fid];
        const fDef = FACTION_DEFINITIONS[fid];
        const borderCls = `${idx % 2 === 0 ? ' br' : ''}${idx < 2 ? ' bb' : ''}`;
        const activeStar = fid === this.activeAllegiance ? ' &middot; &#9733; ACTIVE' : '';
        return `
          <div class="gvec-vh-quad${borderCls}">
            <div class="gvec-vh-hud-row">
              <div class="gvec-vh-chip">
                <div class="gvec-vh-chip-title">
                  <span style="color:${fIdent.primaryHex};">${fIdent.glyph}</span>
                  <span>${v.spec.displayName}</span>
                </div>
                <div class="gvec-vh-chip-sub">${fDef.displayName.toUpperCase()} &middot; ${v.spec.roleTag}${activeStar}</div>
              </div>
              <button type="button" class="gvec-vh-hud-btn" data-inspect="${fid}">Inspect</button>
            </div>
          </div>`;
      }).join('');
    }
    if (this.compareTableBodyEl) {
      this.compareTableBodyEl.innerHTML = HANGAR_FACTION_ORDER.map((fid) => {
        const v = getOrBuildCachedVehicle(fid, this.slotFormId);
        const s = v.spec;
        const fIdent = FACTION_IDENTITIES[fid];
        const armorMit = Math.max(0, Math.round((1 - s.damageMultiplier) * 100));
        const trait =
          s.splashRadius > 0
            ? `${s.splashRadius}m splash`
            : s.beamRampMax > 1.05
              ? `${s.beamRampMax}\u00d7 ramp`
              : `${s.wakeDurationMultiplier}\u00d7 wake`;
        const shieldTxt = s.maxShield > 0 ? ` + ${s.maxShield} SH` : '';
        return `
          <tr data-inspect="${fid}">
            <td><span style="color:${fIdent.primaryHex};margin-right:5px;">${fIdent.glyph}</span><strong>${s.displayName}</strong> <span style="color:var(--gvec-text-dim);">(${fIdent.shortCode})</span></td>
            <td>${s.weaponLabel}</td>
            <td class="num">${s.cruiseSpeed} / ${s.boostSpeed}</td>
            <td class="num">${s.maxHull}${shieldTxt}</td>
            <td class="num">${armorMit}%</td>
            <td class="num"><strong>${estimateDps(s)}</strong></td>
            <td class="num">${s.weaponRange}m &middot; ${s.projectileSpeed}</td>
            <td class="num">${Math.round(s.evasionRating * 100)}%</td>
            <td style="color:var(--gvec-text-dim);">${trait}</td>
          </tr>`;
      }).join('');
    }
  }

  private renderShowcaseModeUI(
    veh: CachedHangarVehicle,
    spec: FactionVehicleSpec,
    pitch: (typeof FACTION_PITCH_CARDS)[FactionId],
    ident: (typeof FACTION_IDENTITIES)[FactionId],
    factionDisplayName: string,
    allyShortCode: string,
  ): void {
    if (this.hudGlyphEl) {
      this.hudGlyphEl.textContent = ident.glyph;
      this.hudGlyphEl.style.color = ident.primaryHex;
    }
    if (this.hudNameEl) {
      this.hudNameEl.textContent = spec.displayName;
    }
    if (this.hudSubEl) {
      this.hudSubEl.textContent = `${factionDisplayName.toUpperCase()} · ${spec.roleTag}`;
    }
    this.btnRecoilEl?.classList.toggle('gvec-vh-hidden', !veh.layout.turretPivot);

    if (this.hudQuickSlotsEl) {
      this.hudQuickSlotsEl.innerHTML = SLOT_META.map((s) => {
        const active = s.id === this.slotFormId;
        const style = active
          ? `border-color:${ident.primaryHex};color:${ident.primaryHex};background:rgba(10,22,42,0.96);`
          : '';
        return `<button type="button" class="gvec-vh-hud-btn" data-qslot="${s.id}" style="${style}">[${s.num}]</button>`;
      }).join('');
    }

    if (this.matrixEl) {
      this.matrixEl.innerHTML = HANGAR_FACTION_ORDER.map((fid) => {
        const fIdent = FACTION_IDENTITIES[fid];
        const fDef = FACTION_DEFINITIONS[fid];
        const isFacSel = fid === this.factionId;
        const isActiveAll = fid === this.activeAllegiance;
        const slotsHtml = SLOT_META.map((s) => {
          const sv = getFactionVehicle(fid, s.id);
          const isSel = isFacSel && s.id === this.slotFormId;
          const btnStyle = isSel
            ? `border-color:${fIdent.primaryHex};background:${fIdent.primaryHex}28;color:#ffffff;font-weight:700;`
            : '';
          return `<button type="button" class="gvec-vh-slot-btn" data-fi="${fid}" data-si="${s.id}" style="${btnStyle}"><span style="opacity:0.65;margin-right:4px;">${s.num}</span>${sv.shortLabel}</button>`;
        }).join('');
        return `
          <div class="gvec-vh-fac-box" style="border-color:${isFacSel ? fIdent.primaryHex : 'rgba(148,200,232,0.18)'};">
            <div class="gvec-vh-fac-box-head">
              <span style="color:#fff;"><span style="color:${fIdent.primaryHex};margin-right:4px;">${fIdent.glyph}</span>${fDef.displayName.replace(/^The\s+/i, '').toUpperCase()}${isActiveAll ? ' <span style="color:#24ff9e;">&#9733;</span>' : ''}</span>
              <span style="color:var(--gvec-text-dim);font-size:8px;">${fIdent.quadrant}</span>
            </div>
            <div class="gvec-vh-slot-grid">${slotsHtml}</div>
          </div>`;
      }).join('');
    }

    if (this.vTitleEl) this.vTitleEl.textContent = spec.displayName;
    if (this.vSlotBadgeEl) {
      this.vSlotBadgeEl.textContent = `SLOT ${spec.slot} · ${spec.roleTag}`;
      this.vSlotBadgeEl.style.borderColor = ident.primaryHex;
    }

    if (this.btnAllegianceEl) {
      const isCurrent = this.factionId === this.activeAllegiance;
      const locked = this.isAllegianceLocked();
      this.btnAllegianceEl.classList.toggle('is-active', isCurrent);
      this.btnAllegianceEl.classList.toggle('is-locked', !isCurrent && locked);
      this.btnAllegianceEl.disabled = isCurrent || locked;
      if (isCurrent) {
        this.btnAllegianceEl.textContent = '\u2605 ACTIVE ALLEGIANCE';
      } else if (locked) {
        this.btnAllegianceEl.textContent = 'ALLEGIANCE LOCKED IN RUN';
      } else {
        this.btnAllegianceEl.textContent = '\u2605 DECLARE ALLEGIANCE';
      }
    }

    if (this.vTaglineEl) this.vTaglineEl.textContent = spec.tagline;
    if (this.vWeaponEl) this.vWeaponEl.textContent = spec.weaponLabel;
    if (this.vWeaponKindEl) this.vWeaponKindEl.textContent = spec.weaponKind.toUpperCase();
    const ab = spec.secondaryAbility;
    if (this.vAbilityBarEl) {
      this.vAbilityBarEl.style.borderColor = `${ident.primaryHex}66`;
    }
    if (this.vAbilityNameEl) {
      this.vAbilityNameEl.textContent = ab.name;
    }
    if (this.vAbilityMetaEl) {
      this.vAbilityMetaEl.textContent = `${ab.cooldownSec.toFixed(1).replace(/\.0$/, '')}s CD \u00b7 ${ab.energyCost} E`;
      this.vAbilityMetaEl.style.color = ident.primaryHex;
    }
    if (this.vAbilityDescEl) {
      this.vAbilityDescEl.textContent = ab.description;
    }

    if (this.vRatingBarsEl) {
      const bars: readonly (readonly [string, number])[] = [
        ['Speed', spec.statBars.speed],
        ['Firepower', spec.statBars.firepower],
        ['Defense', spec.statBars.defense],
        ['Utility', spec.statBars.utility],
      ];
      this.vRatingBarsEl.innerHTML = bars
        .map(([label, val]) => {
          const pips = [1, 2, 3, 4, 5]
            .map(
              (n) =>
                `<span class="gvec-vh-bar-pip" style="${n <= val ? `background:${ident.primaryHex};box-shadow:0 0 6px ${ident.primaryHex}66;` : ''}"></span>`,
            )
            .join('');
          return `<div><div class="gvec-vh-bar-head"><span>${label}</span><strong style="color:#fff;">${val}/5</strong></div><div class="gvec-vh-bar-pips">${pips}</div></div>`;
        })
        .join('');
    }

    if (this.vTelemetryEl) {
      const armorMit = Math.max(0, Math.round((1 - spec.damageMultiplier) * 100));
      const shieldText =
        spec.maxShield > 0 ? `${spec.maxShield} (+${spec.shieldRegenPerSec}/s)` : 'None (Pure Armor)';
      const traitText =
        spec.splashRadius > 0
          ? `Splash ${spec.splashRadius}m`
          : spec.beamRampMax > 1.05
            ? `Ramp ${spec.beamRampMax}\u00d7`
            : spec.burstCount > 1
              ? `${spec.burstCount}\u00d7 Burst`
              : `Lock ${spec.lockRangeMultiplier}\u00d7`;
      const tiles: readonly (readonly [string, string])[] = [
        ['Cruise / Boost', `${spec.cruiseSpeed} / ${spec.boostSpeed} m/s`],
        ['Hull Integrity', `${spec.maxHull} HP`],
        ['Shield Array', shieldText],
        ['Sustained DPS', `${estimateDps(spec)} (${spec.weaponDamage}\u00d7${spec.burstCount})`],
        ['Range / Proj.', `${spec.weaponRange}m \u00b7 ${spec.projectileSpeed}`],
        ['Mitig. / Evas.', `${armorMit}% \u00b7 ${Math.round(spec.evasionRating * 100)}% ev`],
        ['Weapon Trait', traitText],
        ['Turn / Wake', `${spec.turnRateMultiplier}\u00d7 \u00b7 ${spec.wakeDurationMultiplier}\u00d7`],
        ['Cycle Time', `${spec.fireIntervalSec}s / shot`],
      ];
      this.vTelemetryEl.innerHTML = tiles
        .map(
          ([k, v]) =>
            `<div class="gvec-vh-tile"><div class="gvec-vh-tile-k">${k}</div><div class="gvec-vh-tile-v">${v}</div></div>`,
        )
        .join('');
    }

    if (this.vPartsListEl) {
      this.vPartsListEl.innerHTML = veh.parts
        .map(
          (p) =>
            `<span class="gvec-vh-part-chip">${formatPartLabel(p.name)} <span>&middot; ${describeMotion(p.motion)}</span></span>`,
        )
        .join('');
    }
    if (this.vMeshSpecEl) {
      this.vMeshSpecEl.textContent = `Geometry: ${veh.totalTris} triangles · ${veh.parts.length} animated sub-part${veh.parts.length === 1 ? '' : 's'}`;
    }

    if (this.fGlyphEl) {
      this.fGlyphEl.textContent = ident.glyph;
      this.fGlyphEl.style.color = ident.primaryHex;
    }
    if (this.fNameEl) this.fNameEl.textContent = factionDisplayName.toUpperCase();
    if (this.fCoalitionEl) this.fCoalitionEl.textContent = ident.coalitionName.toUpperCase();
    if (this.fDoctrineEl) this.fDoctrineEl.textContent = pitch.doctrineTitle;
    if (this.fQuadEl) this.fQuadEl.textContent = `${ident.quadrant} · ALLY: ${allyShortCode}`;
    if (this.fSummaryEl) this.fSummaryEl.textContent = pitch.pitchSummary;
    if (this.fArchEl) this.fArchEl.textContent = pitch.architectureBlurb;
    if (this.fCombatEl) this.fCombatEl.textContent = pitch.combatStyleBlurb;
    if (this.fStrengthsEl) {
      this.fStrengthsEl.innerHTML = pitch.strengths.map((s) => `<li>${s}</li>`).join('');
    }
    if (this.fWeaknessesEl) {
      this.fWeaknessesEl.innerHTML = pitch.weaknesses.map((w) => `<li>${w}</li>`).join('');
    }
  }

  getState(): VehicleHangarStateSnapshot {
    const veh = getOrBuildCachedVehicle(this.factionId, this.slotFormId);
    return {
      open: this.isOpen,
      mode: this.mode,
      factionId: this.factionId,
      slotFormId: this.slotFormId,
      activeAllegiance: this.activeAllegiance,
      allegianceLocked: this.isAllegianceLocked(),
      autoRotate: this.autoRotate,
      wireframe: this.wireframe,
      animateParts: this.animateParts,
      webgl2: this.gl !== null,
      cachedVehicleCount: CPU_VEHICLE_CACHE.size,
      activeTriCount: veh.totalTris,
      activePartCount: veh.parts.length,
    };
  }

  override dispose(): void {
    this.disposed = true;
    this.stopLoop();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this.onWindowResizeBound);
    }

    if (this.gl) {
      for (const handle of this.glMeshes.values()) {
        this.gl.deleteVertexArray(handle.vao);
        this.gl.deleteBuffer(handle.vbo);
      }
      this.glMeshes.clear();
      if (this.gridVao) this.gl.deleteVertexArray(this.gridVao);
      if (this.gridVbo) this.gl.deleteBuffer(this.gridVbo);
      if (this.vehProg) this.gl.deleteProgram(this.vehProg);
      if (this.gridProg) this.gl.deleteProgram(this.gridProg);
      this.gridVao = null;
      this.gridVbo = null;
      this.vehProg = null;
      this.gridProg = null;
      this.gl = null;
    }
    this.ctx2d = null;
    super.dispose();
  }
}
