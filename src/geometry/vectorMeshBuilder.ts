import * as THREE from 'three';

export type Vec3 = readonly [number, number, number];
export type RgbTuple = readonly [number, number, number];

/** Edge-glow bitflags for addTri. */
export const EDGE_NONE = 0;
export const EDGE_01 = 1;
export const EDGE_12 = 2;
export const EDGE_20 = 4;
export const EDGE_ALL_TRI = EDGE_01 | EDGE_12 | EDGE_20;

/** Perimeter edge-glow bitflags for addQuad (interior diagonal is always suppressed). */
export const QUAD_EDGE_01 = 1;
export const QUAD_EDGE_12 = 2;
export const QUAD_EDGE_23 = 4;
export const QUAD_EDGE_30 = 8;
export const QUAD_EDGE_ALL = QUAD_EDGE_01 | QUAD_EDGE_12 | QUAD_EDGE_23 | QUAD_EDGE_30;

/** Sentinel barycentric distance suppressing interior/masked edges in the fragment shader. */
export const EDGE_MASK_OFF = 100.0;

export interface SurfaceStyle {
  baseColor: RgbTuple;
  glowColor: RgbTuple;
  /** World-space micro-circuit inlay density [0..1]. */
  circuitDensity: number;
  /** Emissive intensity multiplier for edges & circuits [0..3]. */
  emissiveStrength: number;
  /** Surface micro-roughness [0.05..0.95]. */
  roughness: number;
  /** Anti-aliased edge line width in pixels [0.5..3.0]. */
  edgeWidth: number;
}

/** Curated base material albedo tuples (linear-friendly values). */
export const PALETTE_BASE = {
  obsidian: [0.04, 0.05, 0.08] as RgbTuple,
  deepVoid: [0.02, 0.03, 0.05] as RgbTuple,
  slate: [0.07, 0.09, 0.14] as RgbTuple,
  titanium: [0.16, 0.2, 0.26] as RgbTuple,
  alabaster: [0.86, 0.88, 0.92] as RgbTuple,
  charcoal: [0.05, 0.06, 0.09] as RgbTuple,
} as const;

/** Curated neon accent glow colors. */
export const PALETTE_GLOW = {
  cyan: [0.12, 0.95, 1.0] as RgbTuple,
  magenta: [1.0, 0.16, 0.62] as RgbTuple,
  violet: [0.62, 0.24, 1.0] as RgbTuple,
  gold: [1.0, 0.74, 0.18] as RgbTuple,
  amber: [1.0, 0.52, 0.1] as RgbTuple,
  hotOrange: [1.0, 0.28, 0.06] as RgbTuple,
  iceWhite: [0.88, 0.96, 1.0] as RgbTuple,
} as const;

export const DEFAULT_SURFACE_STYLE: SurfaceStyle = {
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.cyan,
  circuitDensity: 0.45,
  emissiveStrength: 1.5,
  roughness: 0.22,
  edgeWidth: 1.35,
};

export function createSurfaceStyle(overrides: Partial<SurfaceStyle> = {}): SurfaceStyle {
  return {
    ...DEFAULT_SURFACE_STYLE,
    ...overrides,
  };
}

export type BoxFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

export interface BoxOptions {
  center: Vec3;
  size: Vec3;
  rotation?: Vec3;
  style?: SurfaceStyle;
  faceStyles?: Partial<Record<BoxFace, Partial<SurfaceStyle>>>;
  skipFaces?: readonly BoxFace[];
  edgeMask?: number;
}

export interface TaperedPrismOptions {
  baseCenter: Vec3;
  height: number;
  bottomRadius: number | readonly [number, number];
  topRadius: number | readonly [number, number];
  sides: number;
  twist?: number;
  phaseAngle?: number;
  topOffset?: Vec3;
  capTop?: boolean;
  capBottom?: boolean;
  style?: SurfaceStyle;
  capStyle?: SurfaceStyle;
}

export interface TrussSpanOptions {
  start: Vec3;
  end: Vec3;
  width: number;
  height: number;
  segments: number;
  crossSection?: 'triangle' | 'box';
  strutThickness?: number;
  includeDeck?: boolean;
  style?: SurfaceStyle;
  deckStyle?: SurfaceStyle;
}

export interface SegmentedArchOptions {
  center: Vec3;
  span: number;
  height: number;
  depth: number;
  ringWidth: number;
  segments?: number;
  pointed?: number;
  yaw?: number;
  style?: SurfaceStyle;
  innerStyle?: SurfaceStyle;
}

export interface MengerMonolithOptions {
  center: Vec3;
  size: number | Vec3;
  depth: 0 | 1 | 2;
  yaw?: number;
  style?: SurfaceStyle;
  innerStyle?: SurfaceStyle;
}

export type PolyhedronKind = 'octahedron' | 'icosahedron' | 'geodesic1' | 'diamond';

export interface PolyhedronOptions {
  center: Vec3;
  radius: number;
  kind: PolyhedronKind;
  scale?: Vec3;
  rotation?: Vec3;
  style?: SurfaceStyle;
}

export interface RingTrussOptions {
  center: Vec3;
  radius: number;
  tubeWidth: number;
  tubeDepth: number;
  segments?: number;
  rotation?: Vec3;
  spokes?: number;
  style?: SurfaceStyle;
  accentStyle?: SurfaceStyle;
}

export interface HollowWheelRingOptions {
  center: Vec3;
  outerRadius: number;
  innerRadius: number;
  width: number;
  segments?: number;
  axis?: 'x' | 'y' | 'z';
  bevel?: number;
  tireStyle?: SurfaceStyle;
  glowStyle?: SurfaceStyle;
}

// --- Pure Vec3 math helpers ---

function add3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(v: Vec3, s: number): [number, number, number] {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize3(v: Vec3): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-10) return [0, 1, 0];
  const inv = 1 / len;
  return [v[0] * inv, v[1] * inv, v[2] * inv];
}

function rotateEulerXYZ(p: Vec3, rot?: Vec3): [number, number, number] {
  if (!rot || (rot[0] === 0 && rot[1] === 0 && rot[2] === 0)) {
    return [p[0], p[1], p[2]];
  }
  let x = p[0];
  let y = p[1];
  let z = p[2];

  if (rot[0] !== 0) {
    const cx = Math.cos(rot[0]);
    const sx = Math.sin(rot[0]);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  if (rot[1] !== 0) {
    const cy = Math.cos(rot[1]);
    const sy = Math.sin(rot[1]);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  if (rot[2] !== 0) {
    const cz = Math.cos(rot[2]);
    const sz = Math.sin(rot[2]);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  return [x, y, z];
}

function transformPoint(local: Vec3, center: Vec3, rot?: Vec3): [number, number, number] {
  const r = rotateEulerXYZ(local, rot);
  return [r[0] + center[0], r[1] + center[1], r[2] + center[2]];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function isMengerSolid(ix: number, iy: number, iz: number, depth: number): boolean {
  let x = ix;
  let y = iy;
  let z = iz;
  for (let level = 0; level < depth; level++) {
    const mx = x % 3;
    const my = y % 3;
    const mz = z % 3;
    const middleAxes = (mx === 1 ? 1 : 0) + (my === 1 ? 1 : 0) + (mz === 1 ? 1 : 0);
    if (middleAxes >= 2) return false;
    x = Math.floor(x / 3);
    y = Math.floor(y / 3);
    z = Math.floor(z / 3);
  }
  return true;
}

const PHI = (1 + Math.sqrt(5)) * 0.5;

const OCTAHEDRON_VERTS: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const OCTAHEDRON_FACES: readonly [number, number, number][] = [
  [0, 2, 4],
  [4, 2, 1],
  [1, 2, 5],
  [5, 2, 0],
  [4, 3, 0],
  [1, 3, 4],
  [5, 3, 1],
  [0, 3, 5],
];

const RAW_ICOSAHEDRON_VERTS: readonly Vec3[] = [
  [-1, PHI, 0],
  [1, PHI, 0],
  [-1, -PHI, 0],
  [1, -PHI, 0],
  [0, -1, PHI],
  [0, 1, PHI],
  [0, -1, -PHI],
  [0, 1, -PHI],
  [PHI, 0, -1],
  [PHI, 0, 1],
  [-PHI, 0, -1],
  [-PHI, 0, 1],
];

const ICOSAHEDRON_VERTS: readonly Vec3[] = RAW_ICOSAHEDRON_VERTS.map((v) => normalize3(v));

const ICOSAHEDRON_FACES: readonly [number, number, number][] = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];

interface BoxFaceSpec {
  name: BoxFace;
  corners: readonly [Vec3, Vec3, Vec3, Vec3];
}

const UNIT_BOX_FACES: readonly BoxFaceSpec[] = [
  {
    name: '+z',
    corners: [
      [-0.5, -0.5, 0.5],
      [0.5, -0.5, 0.5],
      [0.5, 0.5, 0.5],
      [-0.5, 0.5, 0.5],
    ],
  },
  {
    name: '-z',
    corners: [
      [0.5, -0.5, -0.5],
      [-0.5, -0.5, -0.5],
      [-0.5, 0.5, -0.5],
      [0.5, 0.5, -0.5],
    ],
  },
  {
    name: '+x',
    corners: [
      [0.5, -0.5, 0.5],
      [0.5, -0.5, -0.5],
      [0.5, 0.5, -0.5],
      [0.5, 0.5, 0.5],
    ],
  },
  {
    name: '-x',
    corners: [
      [-0.5, -0.5, -0.5],
      [-0.5, -0.5, 0.5],
      [-0.5, 0.5, 0.5],
      [-0.5, 0.5, -0.5],
    ],
  },
  {
    name: '+y',
    corners: [
      [-0.5, 0.5, 0.5],
      [0.5, 0.5, 0.5],
      [0.5, 0.5, -0.5],
      [-0.5, 0.5, -0.5],
    ],
  },
  {
    name: '-y',
    corners: [
      [-0.5, -0.5, -0.5],
      [0.5, -0.5, -0.5],
      [0.5, -0.5, 0.5],
      [-0.5, -0.5, 0.5],
    ],
  },
];

/**
 * Deterministic faceted vector geometry builder emitting crisp flat normals,
 * barycentric edge distances with masked interior quad diagonals, and
 * per-vertex Tron material parameters.
 */
export class VectorMeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private edgeDists: number[] = [];
  private matParams: number[] = [];
  private baseColors: number[] = [];
  private glowColors: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  clear(): void {
    this.positions.length = 0;
    this.normals.length = 0;
    this.edgeDists.length = 0;
    this.matParams.length = 0;
    this.baseColors.length = 0;
    this.glowColors.length = 0;
  }

  private pushVertex(
    p: Vec3,
    n: Vec3,
    edgeDist: Vec3,
    style: SurfaceStyle,
  ): void {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.edgeDists.push(edgeDist[0], edgeDist[1], edgeDist[2]);
    this.matParams.push(
      clamp(style.circuitDensity, 0, 1),
      clamp(style.emissiveStrength, 0, 3),
      clamp(style.roughness, 0.05, 0.95),
      clamp(style.edgeWidth, 0.5, 3.0),
    );
    this.baseColors.push(style.baseColor[0], style.baseColor[1], style.baseColor[2]);
    this.glowColors.push(style.glowColor[0], style.glowColor[1], style.glowColor[2]);
  }

  /**
   * Appends a single faceted triangle with explicit edge-glow bitflags.
   * Degenerate triangles (near-zero area) are safely skipped.
   */
  addTri(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    style: SurfaceStyle = DEFAULT_SURFACE_STYLE,
    edgeMask: number = EDGE_ALL_TRI,
  ): this {
    const e1 = sub3(p1, p0);
    const e2 = sub3(p2, p0);
    const c = cross3(e1, e2);
    const area2 = Math.hypot(c[0], c[1], c[2]);
    if (!Number.isFinite(area2) || area2 < 1e-8) {
      return this;
    }
    const inv = 1 / area2;
    const n: Vec3 = [c[0] * inv, c[1] * inv, c[2] * inv];

    const show01 = (edgeMask & EDGE_01) !== 0;
    const show12 = (edgeMask & EDGE_12) !== 0;
    const show20 = (edgeMask & EDGE_20) !== 0;

    // Component x -> edge p1-p2 (opp p0), y -> edge p2-p0 (opp p1), z -> edge p0-p1 (opp p2).
    this.pushVertex(
      p0,
      n,
      [show12 ? 1 : EDGE_MASK_OFF, show20 ? 0 : EDGE_MASK_OFF, show01 ? 0 : EDGE_MASK_OFF],
      style,
    );
    this.pushVertex(
      p1,
      n,
      [show12 ? 0 : EDGE_MASK_OFF, show20 ? 1 : EDGE_MASK_OFF, show01 ? 0 : EDGE_MASK_OFF],
      style,
    );
    this.pushVertex(
      p2,
      n,
      [show12 ? 0 : EDGE_MASK_OFF, show20 ? 0 : EDGE_MASK_OFF, show01 ? 1 : EDGE_MASK_OFF],
      style,
    );
    return this;
  }

  /**
   * Appends a counter-clockwise quad split into two triangles whose shared
   * interior diagonal is masked out (EDGE_MASK_OFF) so only perimeter edges glow.
   */
  addQuad(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    style: SurfaceStyle = DEFAULT_SURFACE_STYLE,
    edgeMask: number = QUAD_EDGE_ALL,
  ): this {
    const maskA =
      ((edgeMask & QUAD_EDGE_01) !== 0 ? EDGE_01 : 0) |
      ((edgeMask & QUAD_EDGE_12) !== 0 ? EDGE_12 : 0);
    const maskB =
      ((edgeMask & QUAD_EDGE_23) !== 0 ? EDGE_12 : 0) |
      ((edgeMask & QUAD_EDGE_30) !== 0 ? EDGE_20 : 0);

    this.addTri(p0, p1, p2, style, maskA);
    this.addTri(p0, p2, p3, style, maskB);
    return this;
  }

  /** Emits an oriented architectural slab/pillar with optional per-face style & culling. */
  addBox(options: BoxOptions): this {
    const baseStyle = options.style ?? DEFAULT_SURFACE_STYLE;
    const edgeMask = options.edgeMask ?? QUAD_EDGE_ALL;
    const skip = options.skipFaces ? new Set<BoxFace>(options.skipFaces) : null;
    const [sx, sy, sz] = options.size;

    for (const face of UNIT_BOX_FACES) {
      if (skip?.has(face.name)) continue;
      const override = options.faceStyles?.[face.name];
      const faceStyle = override ? { ...baseStyle, ...override } : baseStyle;

      const [c0, c1, c2, c3] = face.corners;
      const w0 = transformPoint([c0[0] * sx, c0[1] * sy, c0[2] * sz], options.center, options.rotation);
      const w1 = transformPoint([c1[0] * sx, c1[1] * sy, c1[2] * sz], options.center, options.rotation);
      const w2 = transformPoint([c2[0] * sx, c2[1] * sy, c2[2] * sz], options.center, options.rotation);
      const w3 = transformPoint([c3[0] * sx, c3[1] * sy, c3[2] * sz], options.center, options.rotation);

      this.addQuad(w0, w1, w2, w3, faceStyle, edgeMask);
    }
    return this;
  }

  /** Emits a tapered polygonal prism, angled skyscraper, obelisk, or faceted spire. */
  addTaperedPrism(options: TaperedPrismOptions): this {
    const sides = Math.max(3, Math.floor(options.sides));
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const capStyle = options.capStyle ?? style;
    const twist = options.twist ?? 0;
    const phase = options.phaseAngle ?? 0;
    const topOff = options.topOffset ?? [0, 0, 0];
    const [bx, by, bz] = options.baseCenter;
    const [brx, brz] = Array.isArray(options.bottomRadius)
      ? options.bottomRadius
      : [options.bottomRadius, options.bottomRadius];
    const [trx, trz] = Array.isArray(options.topRadius)
      ? options.topRadius
      : [options.topRadius, options.topRadius];

    const topCenter: Vec3 = [bx + topOff[0], by + options.height + topOff[1], bz + topOff[2]];
    const isPointed = Math.max(Math.abs(trx), Math.abs(trz)) < 1e-4;

    const botRing: Vec3[] = [];
    const topRing: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const a0 = phase + (i / sides) * Math.PI * 2;
      const a1 = a0 + twist;
      botRing.push([bx + Math.cos(a0) * brx, by, bz - Math.sin(a0) * brz]);
      topRing.push([
        topCenter[0] + Math.cos(a1) * trx,
        topCenter[1],
        topCenter[2] - Math.sin(a1) * trz,
      ]);
    }

    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      if (isPointed) {
        this.addTri(botRing[i]!, botRing[next]!, topCenter, style, EDGE_ALL_TRI);
      } else {
        this.addQuad(
          botRing[i]!,
          botRing[next]!,
          topRing[next]!,
          topRing[i]!,
          style,
          QUAD_EDGE_ALL,
        );
      }
    }

    const capTop = options.capTop ?? true;
    const capBottom = options.capBottom ?? true;

    if (capTop && !isPointed) {
      this.emitPolygonCap(topRing, topCenter, capStyle, false);
    }
    if (capBottom) {
      this.emitPolygonCap(botRing, options.baseCenter, capStyle, true);
    }
    return this;
  }

  private emitPolygonCap(
    ring: readonly Vec3[],
    center: Vec3,
    style: SurfaceStyle,
    flipWinding: boolean,
  ): void {
    const n = ring.length;
    if (n === 4) {
      if (flipWinding) {
        this.addQuad(ring[3]!, ring[2]!, ring[1]!, ring[0]!, style, QUAD_EDGE_ALL);
      } else {
        this.addQuad(ring[0]!, ring[1]!, ring[2]!, ring[3]!, style, QUAD_EDGE_ALL);
      }
      return;
    }
    // Fan triangles with only perimeter edges glowing (interior spokes masked).
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      if (flipWinding) {
        this.addTri(center, ring[next]!, ring[i]!, style, EDGE_12);
      } else {
        this.addTri(center, ring[i]!, ring[next]!, style, EDGE_12);
      }
    }
  }

  /** Emits a crisp rectangular structural beam connecting point A to point B. */
  addBeam(
    a: Vec3,
    b: Vec3,
    width: number,
    height: number,
    style: SurfaceStyle,
    hintUp: Vec3 = [0, 1, 0],
  ): this {
    const dir = sub3(b, a);
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (len < 1e-5) return this;
    const fwd: Vec3 = [dir[0] / len, dir[1] / len, dir[2] / len];
    const upRef: Vec3 = Math.abs(dot3(fwd, hintUp)) > 0.96 ? [1, 0, 0] : hintUp;
    const right = normalize3(cross3(fwd, upRef));
    const up = normalize3(cross3(right, fwd));

    const hw = width * 0.5;
    const hh = height * 0.5;
    const ring = (origin: Vec3): [Vec3, Vec3, Vec3, Vec3] => [
      add3(origin, add3(scale3(right, -hw), scale3(up, -hh))),
      add3(origin, add3(scale3(right, hw), scale3(up, -hh))),
      add3(origin, add3(scale3(right, hw), scale3(up, hh))),
      add3(origin, add3(scale3(right, -hw), scale3(up, hh))),
    ];

    const rA = ring(a);
    const rB = ring(b);
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      this.addQuad(rA[i]!, rB[i]!, rB[next]!, rA[next]!, style, QUAD_EDGE_ALL);
    }
    this.addQuad(rA[3]!, rA[2]!, rA[1]!, rA[0]!, style, QUAD_EDGE_ALL);
    this.addQuad(rB[0]!, rB[1]!, rB[2]!, rB[3]!, style, QUAD_EDGE_ALL);
    return this;
  }

  /** Emits a crisp square-section strut beam connecting point A to point B. */
  private addStrut(
    a: Vec3,
    b: Vec3,
    thickness: number,
    style: SurfaceStyle,
    hintUp: Vec3 = [0, 1, 0],
  ): void {
    this.addBeam(a, b, thickness, thickness, style, hintUp);
  }

  /** Emits a hollow geometric sky-bridge truss span (triangular or box cross-section). */
  addTrussSpan(options: TrussSpanOptions): this {
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const segments = Math.max(1, Math.floor(options.segments));
    const crossSection = options.crossSection ?? 'triangle';
    const thickness = options.strutThickness ?? Math.min(options.width, options.height) * 0.09;

    const spanVec = sub3(options.end, options.start);
    const spanLen = Math.hypot(spanVec[0], spanVec[1], spanVec[2]);
    if (spanLen < 1e-4) return this;

    const fwd: Vec3 = [spanVec[0] / spanLen, spanVec[1] / spanLen, spanVec[2] / spanLen];
    const upRef: Vec3 = Math.abs(fwd[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    const right = normalize3(cross3(fwd, upRef));
    const up = normalize3(cross3(right, fwd));

    const hw = options.width * 0.5;
    const hh = options.height * 0.5;

    const profileOffsets: Vec3[] =
      crossSection === 'triangle'
        ? [
            add3(scale3(right, -hw), scale3(up, -hh)),
            add3(scale3(right, hw), scale3(up, -hh)),
            scale3(up, hh),
          ]
        : [
            add3(scale3(right, -hw), scale3(up, -hh)),
            add3(scale3(right, hw), scale3(up, -hh)),
            add3(scale3(right, hw), scale3(up, hh)),
            add3(scale3(right, -hw), scale3(up, hh)),
          ];

    const station = (index: number): Vec3[] => {
      const t = index / segments;
      const origin = add3(options.start, scale3(spanVec, t));
      return profileOffsets.map((off) => add3(origin, off));
    };

    const stations: Vec3[][] = [];
    for (let s = 0; s <= segments; s++) {
      stations.push(station(s));
    }

    const chordCount = profileOffsets.length;
    for (let s = 0; s <= segments; s++) {
      const pts = stations[s]!;
      // Transverse frame ring
      for (let c = 0; c < chordCount; c++) {
        this.addStrut(pts[c]!, pts[(c + 1) % chordCount]!, thickness, style, up);
      }
      if (s < segments) {
        const nextPts = stations[s + 1]!;
        for (let c = 0; c < chordCount; c++) {
          // Longitudinal chord
          this.addStrut(pts[c]!, nextPts[c]!, thickness * 1.15, style, up);
          // Alternating Warren diagonal brace
          const cNext = (c + 1) % chordCount;
          if ((s + c) % 2 === 0) {
            this.addStrut(pts[c]!, nextPts[cNext]!, thickness * 0.85, style, up);
          } else {
            this.addStrut(pts[cNext]!, nextPts[c]!, thickness * 0.85, style, up);
          }
        }
      }
    }

    if (options.includeDeck) {
      const deckStyle = options.deckStyle ?? style;
      const deckDrop = scale3(up, -hh + thickness * 0.6);
      const a0 = add3(add3(options.start, deckDrop), scale3(right, -hw));
      const a1 = add3(add3(options.start, deckDrop), scale3(right, hw));
      const b1 = add3(add3(options.end, deckDrop), scale3(right, hw));
      const b0 = add3(add3(options.end, deckDrop), scale3(right, -hw));
      this.addQuad(a0, a1, b1, b0, deckStyle, QUAD_EDGE_ALL);
    }

    return this;
  }

  /** Emits a soaring faceted canyon arch (semi-circular or origami pointed peak). */
  addSegmentedArch(options: SegmentedArchOptions): this {
    const segments = Math.max(4, Math.floor(options.segments ?? 10));
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const innerStyle = options.innerStyle ?? style;
    const pointed = clamp(options.pointed ?? 0.25, 0, 1);
    const rot: Vec3 | undefined = options.yaw ? [0, options.yaw, 0] : undefined;

    const halfSpan = options.span * 0.5;
    const halfDepth = options.depth * 0.5;
    const w = options.ringWidth;

    const archPoint = (t: number, radialOffset: number): [number, number] => {
      const theta = t * Math.PI;
      const rx = halfSpan + radialOffset;
      const ry = options.height + radialOffset;
      const peakLift = Math.pow(Math.sin(theta), 1.6) * pointed * ry * 0.28;
      return [Math.cos(theta) * rx, Math.sin(theta) * ry + peakLift];
    };

    const outerFront: Vec3[] = [];
    const outerBack: Vec3[] = [];
    const innerFront: Vec3[] = [];
    const innerBack: Vec3[] = [];

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const [ox, oy] = archPoint(t, w * 0.5);
      const [ix, iy] = archPoint(t, -w * 0.5);
      outerFront.push(transformPoint([ox, oy, halfDepth], options.center, rot));
      outerBack.push(transformPoint([ox, oy, -halfDepth], options.center, rot));
      innerFront.push(transformPoint([ix, iy, halfDepth], options.center, rot));
      innerBack.push(transformPoint([ix, iy, -halfDepth], options.center, rot));
    }

    for (let i = 0; i < segments; i++) {
      // Front face (+Z)
      this.addQuad(
        innerFront[i]!,
        outerFront[i]!,
        outerFront[i + 1]!,
        innerFront[i + 1]!,
        style,
        QUAD_EDGE_ALL,
      );
      // Back face (-Z)
      this.addQuad(
        outerBack[i]!,
        innerBack[i]!,
        innerBack[i + 1]!,
        outerBack[i + 1]!,
        style,
        QUAD_EDGE_ALL,
      );
      // Outer extrados
      this.addQuad(
        outerFront[i]!,
        outerBack[i]!,
        outerBack[i + 1]!,
        outerFront[i + 1]!,
        style,
        QUAD_EDGE_ALL,
      );
      // Inner luminous soffit
      this.addQuad(
        innerBack[i]!,
        innerFront[i]!,
        innerFront[i + 1]!,
        innerBack[i + 1]!,
        innerStyle,
        QUAD_EDGE_ALL,
      );
    }

    // Ground foot caps
    this.addQuad(innerBack[0]!, outerBack[0]!, outerFront[0]!, innerFront[0]!, style, QUAD_EDGE_ALL);
    this.addQuad(
      innerFront[segments]!,
      outerFront[segments]!,
      outerBack[segments]!,
      innerBack[segments]!,
      style,
      QUAD_EDGE_ALL,
    );
    return this;
  }

  /**
   * Emits a recursive hollowed Menger-sponge fractal monolith (depth 0..2)
   * with occluded-face culling and glowing interior cavity seams.
   */
  addMengerMonolith(options: MengerMonolithOptions): this {
    const depth = clamp(Math.floor(options.depth), 0, 2);
    const gridN = Math.pow(3, depth);
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const innerStyle =
      options.innerStyle ??
      createSurfaceStyle({
        ...style,
        emissiveStrength: Math.min(3, style.emissiveStrength * 1.45),
        circuitDensity: Math.min(1, style.circuitDensity + 0.25),
      });
    const rot: Vec3 | undefined = options.yaw ? [0, options.yaw, 0] : undefined;
    const [sx, sy, sz] = Array.isArray(options.size)
      ? options.size
      : [options.size, options.size, options.size];
    const cellX = sx / gridN;
    const cellY = sy / gridN;
    const cellZ = sz / gridN;

    const neighborChecks: ReadonlyArray<{ face: BoxFace; dx: number; dy: number; dz: number }> = [
      { face: '+x', dx: 1, dy: 0, dz: 0 },
      { face: '-x', dx: -1, dy: 0, dz: 0 },
      { face: '+y', dx: 0, dy: 1, dz: 0 },
      { face: '-y', dx: 0, dy: -1, dz: 0 },
      { face: '+z', dx: 0, dy: 0, dz: 1 },
      { face: '-z', dx: 0, dy: 0, dz: -1 },
    ];

    for (let ix = 0; ix < gridN; ix++) {
      for (let iy = 0; iy < gridN; iy++) {
        for (let iz = 0; iz < gridN; iz++) {
          if (!isMengerSolid(ix, iy, iz, depth)) continue;

          const skipFaces: BoxFace[] = [];
          const faceStyles: Partial<Record<BoxFace, Partial<SurfaceStyle>>> = {};

          for (const check of neighborChecks) {
            const nx = ix + check.dx;
            const ny = iy + check.dy;
            const nz = iz + check.dz;
            const outOfBounds =
              nx < 0 || ny < 0 || nz < 0 || nx >= gridN || ny >= gridN || nz >= gridN;

            if (!outOfBounds) {
              if (isMengerSolid(nx, ny, nz, depth)) {
                skipFaces.push(check.face);
              } else {
                faceStyles[check.face] = innerStyle;
              }
            }
          }

          if (skipFaces.length === 6) continue;

          const localCenter: Vec3 = [
            (ix + 0.5 - gridN * 0.5) * cellX,
            (iy + 0.5 - gridN * 0.5) * cellY,
            (iz + 0.5 - gridN * 0.5) * cellZ,
          ];
          const worldCenter = transformPoint(localCenter, options.center, rot);
          this.addBox({
            center: worldCenter,
            size: [cellX, cellY, cellZ],
            rotation: rot,
            style,
            faceStyles,
            skipFaces,
          });
        }
      }
    }
    return this;
  }

  /** Emits a faceted polyhedron or geodesic crystal sky-megastructure. */
  addPolyhedron(options: PolyhedronOptions): this {
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const scale = options.scale ?? [1, 1, 1];
    const [sx, sy, sz] = scale;

    let verts: Vec3[];
    let faces: readonly [number, number, number][];

    if (options.kind === 'octahedron' || options.kind === 'diamond') {
      const yMul = options.kind === 'diamond' ? 1.8 : 1.0;
      verts = OCTAHEDRON_VERTS.map((v) => [v[0], v[1] * yMul, v[2]]);
      faces = OCTAHEDRON_FACES;
    } else if (options.kind === 'icosahedron') {
      verts = ICOSAHEDRON_VERTS.slice();
      faces = ICOSAHEDRON_FACES;
    } else {
      // geodesic1: subdivide each icosahedron face into 4 unit-sphere triangles
      verts = ICOSAHEDRON_VERTS.slice();
      const midCache = new Map<string, number>();
      const getMid = (a: number, b: number): number => {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const existing = midCache.get(key);
        if (existing !== undefined) return existing;
        const va = verts[a]!;
        const vb = verts[b]!;
        const mid = normalize3([(va[0] + vb[0]) * 0.5, (va[1] + vb[1]) * 0.5, (va[2] + vb[2]) * 0.5]);
        const idx = verts.length;
        verts.push(mid);
        midCache.set(key, idx);
        return idx;
      };
      const subFaces: [number, number, number][] = [];
      for (const [i0, i1, i2] of ICOSAHEDRON_FACES) {
        const m01 = getMid(i0, i1);
        const m12 = getMid(i1, i2);
        const m20 = getMid(i2, i0);
        subFaces.push([i0, m01, m20], [i1, m12, m01], [i2, m20, m12], [m01, m12, m20]);
      }
      faces = subFaces;
    }

    const r = options.radius;
    const worldVerts = verts.map((v) =>
      transformPoint([v[0] * r * sx, v[1] * r * sy, v[2] * r * sz], options.center, options.rotation),
    );

    for (const [i0, i1, i2] of faces) {
      const p0 = worldVerts[i0]!;
      const p1 = worldVerts[i1]!;
      const p2 = worldVerts[i2]!;
      const centroid: Vec3 = [
        (p0[0] + p1[0] + p2[0]) / 3 - options.center[0],
        (p0[1] + p1[1] + p2[1]) / 3 - options.center[1],
        (p0[2] + p1[2] + p2[2]) / 3 - options.center[2],
      ];
      const n = cross3(sub3(p1, p0), sub3(p2, p0));
      if (dot3(n, centroid) >= 0) {
        this.addTri(p0, p1, p2, style, EDGE_ALL_TRI);
      } else {
        this.addTri(p0, p2, p1, style, EDGE_ALL_TRI);
      }
    }
    return this;
  }

  /** Emits an interlocking faceted sky ring truss with optional inner spokes. */
  addRingTruss(options: RingTrussOptions): this {
    const segments = Math.max(8, Math.floor(options.segments ?? 24));
    const style = options.style ?? DEFAULT_SURFACE_STYLE;
    const accentStyle = options.accentStyle ?? style;
    const rOut = options.radius + options.tubeWidth * 0.5;
    const rIn = Math.max(0.05, options.radius - options.tubeWidth * 0.5);
    const hz = options.tubeDepth * 0.5;

    const ringPts = (rad: number, z: number): Vec3[] => {
      const pts: Vec3[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push(
          transformPoint([Math.cos(a) * rad, Math.sin(a) * rad, z], options.center, options.rotation),
        );
      }
      return pts;
    };

    const oFront = ringPts(rOut, hz);
    const oBack = ringPts(rOut, -hz);
    const iFront = ringPts(rIn, hz);
    const iBack = ringPts(rIn, -hz);

    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      // Front annulus (+Z)
      this.addQuad(iFront[i]!, oFront[i]!, oFront[next]!, iFront[next]!, style, QUAD_EDGE_ALL);
      // Back annulus (-Z)
      this.addQuad(oBack[i]!, iBack[i]!, iBack[next]!, oBack[next]!, style, QUAD_EDGE_ALL);
      // Outer rim
      this.addQuad(oFront[i]!, oBack[i]!, oBack[next]!, oFront[next]!, style, QUAD_EDGE_ALL);
      // Inner luminous rim
      this.addQuad(iBack[i]!, iFront[i]!, iFront[next]!, iBack[next]!, accentStyle, QUAD_EDGE_ALL);
    }

    const spokes = options.spokes ?? 0;
    if (spokes > 0) {
      const spokeThick = Math.min(options.tubeWidth, options.tubeDepth) * 0.35;
      for (let s = 0; s < spokes; s++) {
        const a = (s / spokes) * Math.PI * 2;
        const pA = transformPoint([Math.cos(a) * rIn, Math.sin(a) * rIn, 0], options.center, options.rotation);
        const pB = transformPoint(
          [Math.cos(a + Math.PI) * rIn, Math.sin(a + Math.PI) * rIn, 0],
          options.center,
          options.rotation,
        );
        this.addStrut(pA, pB, spokeThick, accentStyle);
      }
    }
    return this;
  }

  /**
   * Emits a precision hubless torus-prism wheel ring for the autonomous Vector Cycle,
   * combining a beveled dark obsidian tire housing with a glowing inner neon rim.
   */
  addHollowWheelRing(options: HollowWheelRingOptions): this {
    const segments = Math.max(12, Math.floor(options.segments ?? 28));
    const axis = options.axis ?? 'x';
    const tireStyle = options.tireStyle ?? DEFAULT_SURFACE_STYLE;
    const glowStyle =
      options.glowStyle ??
      createSurfaceStyle({
        baseColor: PALETTE_BASE.deepVoid,
        glowColor: PALETTE_GLOW.cyan,
        emissiveStrength: 2.6,
        circuitDensity: 0.2,
        roughness: 0.1,
        edgeWidth: 1.8,
      });

    const rOut = options.outerRadius;
    const rIn = Math.max(0.05, Math.min(options.innerRadius, rOut - 0.04));
    const hw = options.width * 0.5;
    const bevel = clamp(options.bevel ?? Math.min(hw * 0.35, (rOut - rIn) * 0.25), 0.005, hw * 0.6);
    const rGlow = rIn + (rOut - rIn) * 0.32;

    // 8-point closed cross-section in (radial, axial) space (CCW around tube cross-section).
    const profile: ReadonlyArray<{ r: number; a: number; glow: boolean }> = [
      { r: rOut, a: hw - bevel, glow: false },
      { r: rOut, a: -hw + bevel, glow: false },
      { r: rOut - bevel, a: -hw, glow: false },
      { r: rGlow, a: -hw, glow: true },
      { r: rIn, a: -hw + bevel * 0.5, glow: true },
      { r: rIn, a: hw - bevel * 0.5, glow: true },
      { r: rGlow, a: hw, glow: true },
      { r: rOut - bevel, a: hw, glow: false },
    ];

    const mapPoint = (rad: number, axial: number, angle: number): Vec3 => {
      const u = Math.cos(angle) * rad;
      const v = Math.sin(angle) * rad;
      if (axis === 'x') {
        return [options.center[0] + axial, options.center[1] + u, options.center[2] + v];
      }
      if (axis === 'y') {
        return [options.center[0] + u, options.center[1] + axial, options.center[2] + v];
      }
      return [options.center[0] + u, options.center[1] + v, options.center[2] + axial];
    };

    const rings: Vec3[][] = [];
    for (let s = 0; s < segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      rings.push(profile.map((pt) => mapPoint(pt.r, pt.a, angle)));
    }

    const pLen = profile.length;
    for (let s = 0; s < segments; s++) {
      const sNext = (s + 1) % segments;
      const ringA = rings[s]!;
      const ringB = rings[sNext]!;
      for (let p = 0; p < pLen; p++) {
        const pNext = (p + 1) % pLen;
        const segStyle = profile[p]!.glow && profile[pNext]!.glow ? glowStyle : tireStyle;
        const p0 = ringA[p]!;
        const p1 = ringA[pNext]!;
        const p2 = ringB[pNext]!;
        const p3 = ringB[p]!;

        // Ensure outward radial/axial winding relative to wheel mid-circle.
        const midAngle = ((s + 0.5) / segments) * Math.PI * 2;
        const tubeCenter = mapPoint((rOut + rIn) * 0.5, 0, midAngle);
        const faceCenter: Vec3 = [
          (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25 - tubeCenter[0],
          (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25 - tubeCenter[1],
          (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25 - tubeCenter[2],
        ];
        const n = cross3(sub3(p1, p0), sub3(p2, p0));
        // Only glow the circumferential rings (suppress segment radial ribs on smooth tire tread for cleaner Tron look).
        const mask = segStyle === glowStyle ? QUAD_EDGE_01 | QUAD_EDGE_23 | QUAD_EDGE_12 | QUAD_EDGE_30 : QUAD_EDGE_12 | QUAD_EDGE_30;
        if (dot3(n, faceCenter) >= 0) {
          this.addQuad(p0, p1, p2, p3, segStyle, mask);
        } else {
          this.addQuad(p0, p3, p2, p1, segStyle, mask);
        }
      }
    }

    return this;
  }

  /**
   * Appends a non-indexed tronVectorSurface BufferGeometry into this builder with optional
   * world translation and Y-axis rotation (keeping sectors merged into 1 draw call).
   */
  appendGeometry(
    geometry: THREE.BufferGeometry,
    offset: Vec3 = [0, 0, 0],
    yaw: number = 0,
  ): this {
    const posAttr = geometry.getAttribute('position');
    const normAttr = geometry.getAttribute('normal');
    const edgeAttr = geometry.getAttribute('aEdgeDist');
    const matAttr = geometry.getAttribute('aMatParams');
    const baseAttr = geometry.getAttribute('aBaseColor');
    const glowAttr = geometry.getAttribute('aGlowColor');
    if (!posAttr || !normAttr || !edgeAttr || !matAttr || !baseAttr || !glowAttr) {
      return this;
    }

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const [ox, oy, oz] = offset;
    const count = posAttr.count;
    for (let i = 0; i < count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      this.positions.push(px * c + pz * s + ox, py + oy, -px * s + pz * c + oz);

      const nx = normAttr.getX(i);
      const ny = normAttr.getY(i);
      const nz = normAttr.getZ(i);
      this.normals.push(nx * c + nz * s, ny, -nx * s + nz * c);

      this.edgeDists.push(edgeAttr.getX(i), edgeAttr.getY(i), edgeAttr.getZ(i));
      this.matParams.push(matAttr.getX(i), matAttr.getY(i), matAttr.getZ(i), matAttr.getW(i));
      this.baseColors.push(baseAttr.getX(i), baseAttr.getY(i), baseAttr.getZ(i));
      this.glowColors.push(glowAttr.getX(i), glowAttr.getY(i), glowAttr.getZ(i));
    }
    return this;
  }

  /** Converts all accumulated primitives into a ready-to-render THREE.BufferGeometry. */
  toBufferGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('aEdgeDist', new THREE.Float32BufferAttribute(this.edgeDists, 3));
    geometry.setAttribute('aMatParams', new THREE.Float32BufferAttribute(this.matParams, 4));
    geometry.setAttribute('aBaseColor', new THREE.Float32BufferAttribute(this.baseColors, 3));
    geometry.setAttribute('aGlowColor', new THREE.Float32BufferAttribute(this.glowColors, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}
