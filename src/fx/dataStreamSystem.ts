import * as THREE from 'three';
import { createUnitBeamGeometry, orientUnitBeamMesh } from '../actors/actorGeometry.ts';
import { SeededRandom, mixHash32 } from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';

export type DataStreamKind =
  | 'gate_dispatch'
  | 'harvester_handoff'
  | 'builder_blueprint'
  | 'enforcer_alert';

export interface DataStreamStats {
  readonly activeStreams: number;
  readonly totalStreamsEmitted: number;
  readonly ambientPackets: number;
}

export interface DataStreamSystemOptions {
  scene: THREE.Scene;
  /** Registers pre-allocated canonical `tronRibbonEffect` materials before `pipeline.prewarm()`. */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  seed?: number;
}

export interface OrthogonalStreamWaypoints {
  readonly kind: DataStreamKind;
  readonly p0: readonly [number, number, number];
  readonly p1: readonly [number, number, number];
  readonly p2: readonly [number, number, number];
  readonly p3: readonly [number, number, number];
}

export const MAX_ACTIVE_STREAMS = 18;
export const PACKETS_PER_STREAM = 4;
export const AMBIENT_TRAIN_COUNT = 20;
const DASHES_PER_AMBIENT_TRAIN = 3;
const AMBIENT_GRID_STEP = 40;
const AMBIENT_WRAP_SPAN = 440;

interface StreamSlot {
  active: boolean;
  kind: DataStreamKind;
  age: number;
  duration: number;
  busMat: THREE.ShaderMaterial;
  packetMat: THREE.ShaderMaterial;
  busMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh];
  packetMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  p3: THREE.Vector3;
  segLen0: number;
  segLen1: number;
  segLen2: number;
  totalLen: number;
  packetLen: number;
  busWidth: number;
  packetWidth: number;
}

interface AmbientSkyTrain {
  /** 0 = travels along X at snapped Z lane; 1 = travels along Z at snapped X lane. */
  readonly axis: 0 | 1;
  readonly dir: 1 | -1;
  readonly laneOffset: number;
  readonly altitude: number;
  readonly speed: number;
  readonly dashLength: number;
  readonly dashGap: number;
  readonly dashWidth: number;
  progress: number;
}

const STREAM_DURATION_BY_KIND: Readonly<Record<DataStreamKind, number>> = {
  gate_dispatch: 1.05,
  harvester_handoff: 1.2,
  builder_blueprint: 1.32,
  enforcer_alert: 0.72,
};

function isFiniteVec3(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/**
 * Visible Actor-to-Actor Orthogonal 90° Data Streams & High-Altitude Sky-Bus Data Trains.
 * Strictly reuses canonical `tronRibbonEffect` materials pre-allocated at boot (0 new shaders,
 * 0 runtime compiles, zero per-frame heap allocations).
 */
export class DataStreamSystem {
  readonly group = new THREE.Group();

  private readonly unitBeamGeom: THREE.BufferGeometry;
  private readonly streamSlots: StreamSlot[] = [];
  private readonly ambientPacketMat: THREE.ShaderMaterial;
  private readonly ambientMesh: THREE.InstancedMesh;
  private readonly ambientTrains: AmbientSkyTrain[] = [];

  private totalStreamsEmitted = 0;

  private readonly scratchStart = new THREE.Vector3();
  private readonly scratchEnd = new THREE.Vector3();
  private readonly scratchDummy = new THREE.Object3D();

  constructor(options: DataStreamSystemOptions) {
    this.group.name = 'GlowDataStreams';
    options.scene.add(this.group);

    this.unitBeamGeom = createUnitBeamGeometry(1.0);

    // 1. Pre-allocate 18 pooled orthogonal 90° bus stream slots (3 guide segments + 4 light-packet dashes each)
    for (let i = 0; i < MAX_ACTIVE_STREAMS; i++) {
      const busMat = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: 0x2cf6ff,
        coreColor: 0xeefcff,
        intensity: 1.75,
        opacity: 0.44,
        pulseSpeed: 2.4,
        tailFade: 0.08,
        additive: true,
      });
      const packetMat = createRibbonEffectMaterial({
        mode: 'bolt',
        color: 0x2cf6ff,
        coreColor: 0xffffff,
        intensity: 3.9,
        opacity: 0.96,
        pulseSpeed: 5.2,
        tailFade: 0.22,
        additive: true,
      });
      options.onMaterialCreated?.(busMat);
      options.onMaterialCreated?.(packetMat);

      const makeMesh = (mat: THREE.ShaderMaterial, tag: string): THREE.Mesh => {
        const m = new THREE.Mesh(this.unitBeamGeom, mat);
        m.name = tag;
        m.visible = false;
        m.frustumCulled = false;
        this.group.add(m);
        return m;
      };

      const busMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh] = [
        makeMesh(busMat, `DataBusSeg_${i}_0`),
        makeMesh(busMat, `DataBusSeg_${i}_1`),
        makeMesh(busMat, `DataBusSeg_${i}_2`),
      ];
      const packetMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh] = [
        makeMesh(packetMat, `DataPacket_${i}_0`),
        makeMesh(packetMat, `DataPacket_${i}_1`),
        makeMesh(packetMat, `DataPacket_${i}_2`),
        makeMesh(packetMat, `DataPacket_${i}_3`),
      ];

      this.streamSlots.push({
        active: false,
        kind: 'builder_blueprint',
        age: 0,
        duration: 1.0,
        busMat,
        packetMat,
        busMeshes,
        packetMeshes,
        p0: new THREE.Vector3(),
        p1: new THREE.Vector3(),
        p2: new THREE.Vector3(),
        p3: new THREE.Vector3(),
        segLen0: 0,
        segLen1: 0,
        segLen2: 0,
        totalLen: 0,
        packetLen: 4.0,
        busWidth: 0.22,
        packetWidth: 0.56,
      });
    }

    // 2. Pre-allocate 20 ambient high-altitude sky-bus data trains (60 instanced dashes -> 1 draw call!)
    this.ambientPacketMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0x2cf6ff,
      coreColor: 0xeefcff,
      intensity: 2.2,
      opacity: 0.72,
      pulseSpeed: 2.6,
      tailFade: 0.25,
      additive: true,
    });
    options.onMaterialCreated?.(this.ambientPacketMat);

    const totalAmbientInstances = AMBIENT_TRAIN_COUNT * DASHES_PER_AMBIENT_TRAIN;
    this.ambientMesh = new THREE.InstancedMesh(
      this.unitBeamGeom,
      this.ambientPacketMat,
      totalAmbientInstances,
    );
    this.ambientMesh.name = 'AmbientSkyBusDataTrains';
    this.ambientMesh.frustumCulled = false;
    this.ambientMesh.count = totalAmbientInstances;

    const rng = new SeededRandom(mixHash32((options.seed ?? 42019) ^ 0x44415441));
    for (let i = 0; i < AMBIENT_TRAIN_COUNT; i++) {
      const axis: 0 | 1 = i % 2 === 0 ? 0 : 1;
      const dir: 1 | -1 = rng.next() > 0.5 ? 1 : -1;
      const laneIdx = Math.floor(rng.range(-5, 6));
      this.ambientTrains.push({
        axis,
        dir,
        laneOffset: laneIdx * AMBIENT_GRID_STEP,
        altitude: rng.range(52, 118),
        speed: rng.range(26, 54),
        dashLength: rng.range(7.5, 14.5),
        dashGap: rng.range(5.0, 9.5),
        dashWidth: rng.range(0.42, 0.72),
        progress: rng.range(0, AMBIENT_WRAP_SPAN),
      });
    }
    this.group.add(this.ambientMesh);

    // Populate initial valid non-NaN instance matrices so pipeline.prewarm() compiles cleanly at boot
    this.updateAmbientTrains(0, new THREE.Vector3(0, 6, 36));
  }

  private samplePathPoint(slot: StreamSlot, dist: number, out: THREE.Vector3): void {
    const d = Math.max(0, Math.min(slot.totalLen, dist));
    if (d <= slot.segLen0 && slot.segLen0 > 1e-4) {
      out.lerpVectors(slot.p0, slot.p1, d / slot.segLen0);
      return;
    }
    const d1 = d - slot.segLen0;
    if (d1 <= slot.segLen1 && slot.segLen1 > 1e-4) {
      out.lerpVectors(slot.p1, slot.p2, d1 / slot.segLen1);
      return;
    }
    const d2 = d1 - slot.segLen1;
    if (slot.segLen2 > 1e-4) {
      out.lerpVectors(slot.p2, slot.p3, Math.max(0, Math.min(1, d2 / slot.segLen2)));
      return;
    }
    out.copy(slot.p3);
  }

  /**
   * Emits a crisp right-angle 3-segment Tron bus stream (`from -> corner1 -> corner2 -> to`)
   * with a thin translucent guide bus and 4 bright traveling light-packet dashes.
   */
  emitStream(
    from: THREE.Vector3,
    to: THREE.Vector3,
    colorHex: number,
    kind: DataStreamKind,
    durationOverride?: number,
  ): boolean {
    if (!isFiniteVec3(from) || !isFiniteVec3(to)) return false;

    const seg0 = Math.abs(to.x - from.x);
    const seg1 = Math.abs(to.y - from.y);
    const seg2 = Math.abs(to.z - from.z);
    const totalLen = seg0 + seg1 + seg2;
    if (!Number.isFinite(totalLen) || totalLen < 0.25) return false;

    // Pick first inactive slot, or recycle the oldest active slot
    let slot = this.streamSlots.find((s) => !s.active);
    if (!slot) {
      slot = this.streamSlots[0]!;
      for (let i = 1; i < this.streamSlots.length; i++) {
        if (this.streamSlots[i]!.age > slot.age) {
          slot = this.streamSlots[i]!;
        }
      }
    }

    slot.active = true;
    slot.kind = kind;
    slot.age = 0;
    slot.duration = Math.max(
      0.45,
      Math.min(2.4, durationOverride ?? STREAM_DURATION_BY_KIND[kind]),
    );
    slot.p0.copy(from);
    slot.p1.set(to.x, from.y, from.z);
    slot.p2.set(to.x, to.y, from.z);
    slot.p3.copy(to);
    slot.segLen0 = seg0;
    slot.segLen1 = seg1;
    slot.segLen2 = seg2;
    slot.totalLen = totalLen;
    slot.packetLen = Math.max(2.2, Math.min(8.5, totalLen * 0.14));
    slot.busWidth = kind === 'enforcer_alert' ? 0.28 : 0.22;
    slot.packetWidth = kind === 'enforcer_alert' ? 0.68 : 0.58;

    const busColor = slot.busMat.uniforms['uColor'];
    if (busColor && busColor.value instanceof THREE.Color) {
      busColor.value.setHex(colorHex);
    }
    const packetColor = slot.packetMat.uniforms['uColor'];
    if (packetColor && packetColor.value instanceof THREE.Color) {
      packetColor.value.setHex(colorHex);
    }

    orientUnitBeamMesh(slot.busMeshes[0], slot.p0, slot.p1, slot.busWidth, 0.08);
    orientUnitBeamMesh(slot.busMeshes[1], slot.p1, slot.p2, slot.busWidth, 0.08);
    orientUnitBeamMesh(slot.busMeshes[2], slot.p2, slot.p3, slot.busWidth, 0.08);
    this.updateStreamPackets(slot, 0);

    this.totalStreamsEmitted++;
    return true;
  }

  private updateStreamPackets(slot: StreamSlot, progress: number): void {
    const fade = Math.pow(Math.sin(Math.max(0.01, Math.min(0.99, progress)) * Math.PI), 0.45);
    const uBusOpacity = slot.busMat.uniforms['uOpacity'];
    if (uBusOpacity && typeof uBusOpacity.value === 'number') {
      uBusOpacity.value = 0.44 * fade;
    }

    // 4 staggered light-packet dashes gliding sequentially from from -> to along orthogonal corners
    const travelSpan = slot.totalLen + slot.packetLen;
    for (let k = 0; k < PACKETS_PER_STREAM; k++) {
      const mesh = slot.packetMeshes[k]!;
      const localT = progress * 1.45 - k * 0.16;
      if (localT <= 0 || localT >= 1) {
        mesh.visible = false;
        continue;
      }

      const headDist = Math.min(slot.totalLen, localT * travelSpan);
      const tailDist = Math.max(0, headDist - slot.packetLen);
      if (headDist - tailDist < 0.12) {
        mesh.visible = false;
        continue;
      }

      // Snap packet segment cleanly inside a single orthogonal leg so dashes never cut diagonally across 90° corners!
      const c1 = slot.segLen0;
      const c2 = slot.segLen0 + slot.segLen1;
      let segTail = tailDist;
      let segHead = headDist;
      if (segTail < c1 && segHead > c1) {
        if (c1 - segTail >= segHead - c1) segHead = c1;
        else segTail = c1;
      } else if (segTail < c2 && segHead > c2) {
        if (c2 - segTail >= segHead - c2) segHead = c2;
        else segTail = c2;
      }

      this.samplePathPoint(slot, segTail, this.scratchStart);
      this.samplePathPoint(slot, segHead, this.scratchEnd);
      orientUnitBeamMesh(mesh, this.scratchStart, this.scratchEnd, slot.packetWidth, 0.08);
    }
  }

  private updateAmbientTrains(
    dt: number,
    playerPos: THREE.Vector3,
    biomeAccentColor?: THREE.ColorRepresentation,
  ): void {
    if (biomeAccentColor !== undefined) {
      const uCol = this.ambientPacketMat.uniforms['uColor'];
      if (uCol && uCol.value instanceof THREE.Color) {
        uCol.value.set(biomeAccentColor);
      }
    }

    const snapX = Math.round(playerPos.x / AMBIENT_GRID_STEP) * AMBIENT_GRID_STEP;
    const snapZ = Math.round(playerPos.z / AMBIENT_GRID_STEP) * AMBIENT_GRID_STEP;
    const halfSpan = AMBIENT_WRAP_SPAN * 0.5;
    let instanceIdx = 0;

    for (let i = 0; i < this.ambientTrains.length; i++) {
      const tr = this.ambientTrains[i]!;
      tr.progress = (tr.progress + tr.speed * dt) % AMBIENT_WRAP_SPAN;
      const signedOffset = (tr.progress - halfSpan) * tr.dir;

      for (let d = 0; d < DASHES_PER_AMBIENT_TRAIN; d++) {
        const dashShift = signedOffset - d * (tr.dashLength + tr.dashGap) * tr.dir;
        if (tr.axis === 0) {
          const x = snapX + dashShift;
          const z = snapZ + tr.laneOffset;
          this.scratchDummy.position.set(x, tr.altitude, z);
          this.scratchDummy.rotation.set(0, tr.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
        } else {
          const x = snapX + tr.laneOffset;
          const z = snapZ + dashShift;
          this.scratchDummy.position.set(x, tr.altitude, z);
          this.scratchDummy.rotation.set(0, tr.dir > 0 ? 0 : Math.PI, 0);
        }
        this.scratchDummy.scale.set(tr.dashWidth, tr.dashWidth, tr.dashLength);
        this.scratchDummy.updateMatrix();
        this.ambientMesh.setMatrixAt(instanceIdx++, this.scratchDummy.matrix);
      }
    }
    this.ambientMesh.instanceMatrix.needsUpdate = true;
  }

  /** Advances all active 90° bus streams and ambient high-altitude sky-bus data trains. */
  update(
    dt: number,
    _elapsedSec: number,
    playerPos: THREE.Vector3,
    biomeAccentColor?: THREE.ColorRepresentation,
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));

    for (let i = 0; i < this.streamSlots.length; i++) {
      const slot = this.streamSlots[i]!;
      if (!slot.active) continue;
      slot.age += safeDt;
      if (slot.age >= slot.duration) {
        slot.active = false;
        for (const m of slot.busMeshes) m.visible = false;
        for (const m of slot.packetMeshes) m.visible = false;
        continue;
      }
      this.updateStreamPackets(slot, slot.age / slot.duration);
    }

    this.updateAmbientTrains(safeDt, playerPos, biomeAccentColor);
  }

  /** Inspects currently active 90° orthogonal stream waypoints (for testing & telemetry). */
  getActiveStreamWaypoints(): OrthogonalStreamWaypoints[] {
    const out: OrthogonalStreamWaypoints[] = [];
    for (const slot of this.streamSlots) {
      if (!slot.active) continue;
      out.push({
        kind: slot.kind,
        p0: [slot.p0.x, slot.p0.y, slot.p0.z],
        p1: [slot.p1.x, slot.p1.y, slot.p1.z],
        p2: [slot.p2.x, slot.p2.y, slot.p2.z],
        p3: [slot.p3.x, slot.p3.y, slot.p3.z],
      });
    }
    return out;
  }

  getStats(): DataStreamStats {
    let activeStreams = 0;
    for (const slot of this.streamSlots) {
      if (slot.active) activeStreams++;
    }
    return {
      activeStreams,
      totalStreamsEmitted: this.totalStreamsEmitted,
      ambientPackets: this.ambientTrains.length,
    };
  }

  /** Returns the ambient InstancedMesh for bounding/NaN auditing in unit tests. */
  getAmbientInstancedMesh(): THREE.InstancedMesh {
    return this.ambientMesh;
  }

  reset(resetCounters = false): void {
    for (const slot of this.streamSlots) {
      slot.active = false;
      slot.age = 0;
      for (const m of slot.busMeshes) m.visible = false;
      for (const m of slot.packetMeshes) m.visible = false;
    }
    if (resetCounters) {
      this.totalStreamsEmitted = 0;
    }
  }

  dispose(): void {
    this.reset(true);
    this.group.removeFromParent();
    this.unitBeamGeom.dispose();
    for (const slot of this.streamSlots) {
      slot.busMat.dispose();
      slot.packetMat.dispose();
    }
    this.ambientPacketMat.dispose();
  }
}
