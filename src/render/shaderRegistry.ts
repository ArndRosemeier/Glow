import * as THREE from 'three';

export const CANONICAL_SHADER_IDS = [
  'tronVectorSurface',
  'tronCircuitAbyss',
  'tronRibbonEffect',
  'tronSkyDome',
] as const;

export type CanonicalShaderId = (typeof CANONICAL_SHADER_IDS)[number];

export interface ShaderProgramDefinition {
  readonly id: string;
  readonly vertexShader: string;
  readonly fragmentShader: string;
  readonly description: string;
}

/**
 * Strips GLSL comments and normalizes whitespace so functionally identical
 * shaders cannot bypass duplicate detection via formatting differences.
 */
export function normalizeGlslSource(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Central shader registry enforcing ZERO duplicate shader IDs and ZERO duplicate
 * normalized GLSL vertex+fragment programs.
 */
export class ShaderRegistry {
  private readonly programs = new Map<string, ShaderProgramDefinition>();
  private readonly sourceFingerprints = new Map<string, string>();

  register(def: ShaderProgramDefinition): void {
    const id = def.id.trim();
    if (!id) {
      throw new Error('Shader ID must be a non-empty string.');
    }
    if (this.programs.has(id)) {
      throw new Error(`Duplicate shader ID rejected: "${id}" is already registered.`);
    }

    const normVert = normalizeGlslSource(def.vertexShader);
    const normFrag = normalizeGlslSource(def.fragmentShader);
    if (!normVert || !normFrag) {
      throw new Error(`Shader "${id}" must provide non-empty vertex and fragment GLSL source.`);
    }

    const fingerprint = `${normVert}\0${normFrag}`;
    const existingId = this.sourceFingerprints.get(fingerprint);
    if (existingId !== undefined) {
      throw new Error(
        `Duplicate GLSL shader source rejected: "${id}" matches existing shader "${existingId}".`,
      );
    }

    const frozen: ShaderProgramDefinition = Object.freeze({
      id,
      vertexShader: def.vertexShader,
      fragmentShader: def.fragmentShader,
      description: def.description,
    });
    this.programs.set(id, frozen);
    this.sourceFingerprints.set(fingerprint, id);
  }

  get(id: string): ShaderProgramDefinition {
    const entry = this.programs.get(id);
    if (!entry) {
      throw new Error(`Shader "${id}" is not registered in ShaderRegistry.`);
    }
    return entry;
  }

  has(id: string): boolean {
    return this.programs.has(id);
  }

  listIds(): string[] {
    return Array.from(this.programs.keys());
  }

  get count(): number {
    return this.programs.size;
  }
}

// ============================================================================
// Canonical Shader 1: tronVectorSurface
// Flagship unified PBR-inspired faceted + anti-aliased edge-glow + triplanar
// micro-circuitry + abyss bounce + atmospheric fog + Milestone-2 fracture hook.
// ============================================================================

const TRON_VECTOR_SURFACE_VERT = /* glsl */ `
in vec3 aEdgeDist;
in vec4 aMatParams;
in vec3 aBaseColor;
in vec3 aGlowColor;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vEdgeDist;
out vec4 vMatParams;
out vec3 vBaseColor;
out vec3 vGlowColor;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vec3 wn = mat3(modelMatrix) * normal;
  float wnLen = length(wn);
  vWorldNormal = wnLen > 1e-5 ? (wn / wnLen) : vec3(0.0, 1.0, 0.0);
  vEdgeDist = aEdgeDist;
  vMatParams = aMatParams;
  vBaseColor = aBaseColor;
  vGlowColor = aGlowColor;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const TRON_VECTOR_SURFACE_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform float uKeyIntensity;
uniform vec3 uSkyColor;
uniform float uHemiIntensity;
uniform vec3 uAbyssColor;
uniform float uAbyssY;
uniform float uAbyssGlowIntensity;
uniform vec3 uFogColor;
uniform vec3 uHorizonColor;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uFractureHeat;
uniform vec3 uFractureColor;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vEdgeDist;
in vec4 vMatParams;
in vec3 vBaseColor;
in vec3 vGlowColor;

out vec4 fragColor;

vec3 safeNormalize(vec3 v, vec3 fallback) {
  float len = length(v);
  return len > 1e-5 ? (v / len) : fallback;
}

float safeAtan2(float y, float x) {
  return (abs(x) + abs(y) > 1e-5) ? atan(y, x) : 0.0;
}

float pow5(float x) {
  float x2 = x * x;
  return x2 * x2 * x;
}

float pow8(float x) {
  float x2 = x * x;
  float x4 = x2 * x2;
  return x4 * x4;
}

vec3 pow8v3(vec3 v) {
  vec3 v2 = v * v;
  vec3 v4 = v2 * v2;
  return v4 * v4;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Clean triplanar beveled architectural panel grid + razor-thin Tron PCB bus/L-bend/via routing.
// Returns vec3(grooveDepth, emissiveTrace, bevelGlint).
vec3 evalCircuitPlane(vec2 p, float time, float density) {
  // 1. Macro beveled architectural panel grid (~4.2m plate modules)
  vec2 gp = p * 0.24;
  vec2 gf = abs(fract(gp) - 0.5);
  float gFw = clamp(length(fwidth(gp)), 0.0005, 10.0);
  float gAa = 1.0 - smoothstep(0.08, 0.28, gFw);
  float dPanel = min(0.5 - gf.x, 0.5 - gf.y);
  float panelGroove = (1.0 - smoothstep(0.008, 0.008 + gFw * 1.15, dPanel)) * gAa;
  float bevelGlint =
    smoothstep(0.008, 0.022 + gFw, dPanel) *
    (1.0 - smoothstep(0.022 + gFw, 0.048 + gFw * 1.8, dPanel)) *
    gAa;

  // 2. Razor-thin orthogonal Tron PCB bus traces, 90-degree L-bends, and sharp via nodes
  float pcbScale = mix(0.48, 0.92, density);
  vec2 sp = p * pcbScale;
  vec2 cell = floor(sp);
  vec2 f = fract(sp) - 0.5;
  float fw = clamp(length(fwidth(sp)), 0.0008, 10.0);
  // Strict Nyquist fade eliminates distant/grazing aliasing speckles on vertical towers
  float aaFade = 1.0 - smoothstep(0.055, 0.18, fw);

  float h = hash21(cell);
  float h2 = hash21(cell + vec2(37.1, 91.7));
  float h3 = hash21(cell + vec2(113.4, 19.3));

  float cellActive = step(mix(0.74, 0.38, density), h);

  // Cardinal 90-degree rotation per cell (pure orthogonal routing, zero diagonal X crosses)
  vec2 rf = f;
  if (h2 < 0.25) {
    rf = f;
  } else if (h2 < 0.5) {
    rf = vec2(-f.y, f.x);
  } else if (h2 < 0.75) {
    rf = -f;
  } else {
    rf = vec2(f.y, -f.x);
  }

  float lane = (floor(h3 * 3.0) - 1.0) * 0.24;
  float dTrace = 1.0;
  float viaMask = 0.0;

  if (h3 < 0.42) {
    // Clean straight single or dual-parallel bus channel
    float dMain = abs(rf.y - lane);
    float dDual = abs(rf.y - (lane + 0.11));
    dTrace = h2 > 0.65 ? min(dMain, dDual) : dMain;
  } else if (h3 < 0.78) {
    // Crisp 90-degree L-bend segment with zero crossing overhang
    float dLegH = length(vec2(rf.x - clamp(rf.x, -0.5, lane), rf.y - lane));
    float dLegV = length(vec2(rf.x - lane, rf.y - clamp(rf.y, -0.5, lane)));
    dTrace = min(dLegH, dLegV);
  } else {
    // Terminated bus trace ending in a sharp square microchip via pad
    dTrace = length(vec2(rf.x - clamp(rf.x, -0.5, 0.08), rf.y - lane));
    float dVia = max(abs(rf.x - 0.08), abs(rf.y - lane));
    viaMask = (1.0 - smoothstep(0.028, 0.028 + fw * 1.15, dVia)) * cellActive * aaFade;
  }

  float lineHalf = 0.01;
  float traceMask = (1.0 - smoothstep(lineHalf, lineHalf + fw * 1.15, dTrace)) * cellActive * aaFade;

  // Smooth continuous world-space data pulse gliding along traces
  float flowDir = h2 > 0.5 ? 1.0 : -1.0;
  float pulseWave = fract(dot(p, vec2(0.16, 0.12)) * flowDir - time * 0.28 + h * 0.35);
  float pulse = smoothstep(0.82, 0.96, pulseWave) * smoothstep(1.0, 0.96, pulseWave);

  float groove = clamp(panelGroove * 0.85 + traceMask * 0.72, 0.0, 1.0);
  float lit = (traceMask * (0.24 + pulse * 1.15) + viaMask * (0.72 + 0.28 * sin(time * 2.2 + h * 15.0))) * density;
  return vec3(groove, lit, bevelGlint);
}

// Crisp procedural Tron studio + neon horizon reflection lookup for wet-black obsidian & satin plates.
vec3 sampleTronEnv(vec3 R, float roughness, vec3 accentGlow) {
  float ry = clamp(R.y, -1.0, 1.0);
  float az = safeAtan2(R.z, R.x);
  float bandSharpness = mix(36.0, 5.0, roughness);

  // Deep obsidian dome with subtle sky/abyss tint
  vec3 col = mix(uAbyssColor * 0.22, uSkyColor * 0.28, smoothstep(-0.35, 0.65, ry));

  // Razor-sharp neon horizon reflection strip
  float horizonStrip = exp(-abs(ry) * bandSharpness);
  col += mix(uHorizonColor, accentGlow, 0.45) * horizonStrip * mix(1.18, 0.3, roughness);

  // Crisp overhead studio specular ribs for faceted planar catch-lights
  float studioRib = pow8(max(0.0, cos(az * 2.0 + 0.6))) * smoothstep(0.16, 0.78, ry);
  col += (uKeyColor * 0.75 + vec3(0.25)) * studioRib * mix(0.82, 0.16, roughness);

  return col;
}

void main() {
  vec3 N = safeNormalize(vWorldNormal, vec3(0.0, 1.0, 0.0));
  if (!gl_FrontFacing) {
    N = -N;
  }

  vec3 viewVec = cameraPosition - vWorldPos;
  float camDist = length(viewVec);
  vec3 V = camDist > 1e-4 ? (viewVec / camDist) : vec3(0.0, 0.0, 1.0);
  vec3 L = safeNormalize(uKeyDir, vec3(0.45, 0.78, 0.42));
  vec3 H = safeNormalize(L + V, N);

  float circuitDensity = clamp(vMatParams.x, 0.0, 1.5);
  float emissiveStrength = max(vMatParams.y, 0.0);
  float roughness = clamp(vMatParams.z, 0.05, 0.95);
  float edgeWidth = clamp(vMatParams.w, 0.1, 4.0);

  // World-space triplanar beveled panels + PCB micro-circuitry with distance fade
  float circuitFade = 1.0 - smoothstep(32.0, 140.0, camDist);
  vec3 triW = pow8v3(abs(N));
  triW /= max(triW.x + triW.y + triW.z, 1e-5);

  vec3 circuitData = vec3(0.0);
  if (circuitDensity > 0.01 && circuitFade > 0.005) {
    vec3 cX = evalCircuitPlane(vWorldPos.zy, uTime, circuitDensity);
    vec3 cY = evalCircuitPlane(vWorldPos.xz, uTime, circuitDensity);
    vec3 cZ = evalCircuitPlane(vWorldPos.xy, uTime, circuitDensity);
    circuitData = (cX * triW.x + cY * triW.y + cZ * triW.z) * circuitFade;
  }

  // Recessed groove darkening + subtle roughness increase inside grooves
  vec3 albedo = max(vBaseColor, vec3(0.0)) * (1.0 - circuitData.x * 0.48);
  float effRough = clamp(roughness + circuitData.x * 0.14, 0.05, 0.95);
  float lum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  float darkSurface = 1.0 - smoothstep(0.06, 0.35, lum);

  // Faceted PBR GGX direct key light + restrained hemisphere fill for dramatic planar contrast
  float NdotL = clamp(dot(N, L), 0.0, 1.0);
  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float NdotH = clamp(dot(N, H), 0.0, 1.0);
  float VdotH = clamp(dot(V, H), 0.0, 1.0);

  float a = effRough * effRough;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / max(3.14159265 * denom * denom, 1e-4);
  float k = (effRough + 1.0) * (effRough + 1.0) * 0.125;
  float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));

  // Physical dielectric Fresnel F0 (~0.045-0.065 on dark obsidian so normal-facing facets stay deep black)
  vec3 F0 = mix(vec3(0.045), mix(vec3(0.065), albedo * 0.42 + vec3(0.07), 1.0 - darkSurface), 1.0 - effRough);
  vec3 F = F0 + (1.0 - F0) * pow5(clamp(1.0 - VdotH, 0.0, 1.0));
  vec3 specDirect = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);

  // Subtle counter-key rim specular catch-light to separate shadow-side origami planes
  vec3 L2 = safeNormalize(vec3(-L.x, 0.32, -L.z), vec3(0.0, 1.0, 0.0));
  vec3 H2 = safeNormalize(L2 + V, N);
  float NdotL2 = clamp(dot(N, L2), 0.0, 1.0);
  float NdotH2 = clamp(dot(N, H2), 0.0, 1.0);
  float denom2 = NdotH2 * NdotH2 * (a2 - 1.0) + 1.0;
  float D2 = a2 / max(3.14159265 * denom2 * denom2, 1e-4);
  vec3 specRim = (D2 * F0) * 0.18 * NdotL2 * mix(1.2, 0.25, effRough);

  float hemiBlend = N.y * 0.5 + 0.5;
  vec3 hemiFill = mix(uAbyssColor * 0.22, uSkyColor * 0.55, hemiBlend) * uHemiIntensity * mix(0.5, 0.22, darkSurface);
  vec3 diffuse = (vec3(1.0) - F) * albedo * (uKeyColor * uKeyIntensity * NdotL + hemiFill);

  // Strong grazing Fresnel reflection (wet black glass on smooth obsidian highways & armor)
  vec3 R = reflect(-V, N);
  vec3 envSpec = sampleTronEnv(R, effRough, vGlowColor);
  float fresnelGrazing = pow(clamp(1.0 - NdotV, 1e-5, 1.0), 4.5);
  vec3 Fenv = F0 + (max(vec3(1.0 - effRough), F0) - F0) * fresnelGrazing;
  float bevelBoost = 1.0 + circuitData.z * 0.55;
  vec3 reflection = envSpec * Fenv * mix(1.18, 0.26, effRough) * bevelBoost;

  // Localized luminous chasm under-glow bounce (strictly near deep rare rift walls, zero sea glow on grounded terrain)
  float abyssHeight = max(vWorldPos.y - uAbyssY, 0.0);
  float abyssAtten = exp(-abyssHeight * 0.115) * smoothstep(26.0, 2.0, abyssHeight);
  float downWeight = smoothstep(0.28, -0.88, N.y) * 0.85 + 0.15;
  vec3 abyssBounce =
    uAbyssColor * uAbyssGlowIntensity * abyssAtten * downWeight * (0.14 + albedo * 0.65);

  // Razor-thin anti-aliased vector edge trim (~0.85-1.35px) with distance-aware figure-ground separation:
  // crisp 1.0 inside 95m, softening to ~0.38 beyond 280m while preserving glowing rim silhouettes & landmarks
  vec3 edgeFw = clamp(fwidth(vEdgeDist), vec3(1e-5), vec3(1e3));
  float pxWidth = clamp(edgeWidth * 0.72, 0.65, 1.38);
  vec3 edgePx = max(vEdgeDist, vec3(0.0)) / (edgeFw * pxWidth);
  float minEdgePx = min(edgePx.x, min(edgePx.y, edgePx.z));
  float edgeCore = 1.0 - smoothstep(0.2, 1.12, minEdgePx);
  float edgeHalo = (1.0 - smoothstep(0.35, 1.95, minEdgePx)) * 0.14;
  float wireDistT = smoothstep(95.0, 280.0, camDist);
  float heroBoost = smoothstep(1.35, 2.2, emissiveStrength);
  float rimSil = pow(clamp(1.0 - NdotV, 1e-5, 1.0), 3.2);
  float baseWireAtten = mix(1.0, 0.38, wireDistT);
  float bgWireSuppress = mix(1.0, mix(0.58, 1.0, heroBoost), smoothstep(95.0, 310.0, camDist));
  float landmarkRimPreserve = rimSil * (0.24 + heroBoost * 0.42) * wireDistT;
  float edgeDistAtten = clamp(baseWireAtten * bgWireSuppress + landmarkRimPreserve, 0.22, 1.0);
  float haloDistAtten = mix(1.0, 0.28, wireDistT);
  float edgeFactor =
    (edgeCore * (0.94 + heroBoost * 0.48) + edgeHalo * (0.45 + heroBoost * 0.85) * haloDistAtten) *
    edgeDistAtten;

  vec3 safeGlow = max(vGlowColor, vec3(0.0));
  vec3 hotEdgeTint = mix(safeGlow, vec3(1.0), clamp((emissiveStrength - 1.75) * 0.28, 0.0, 0.32) * edgeCore);
  vec3 edgeEmission = hotEdgeTint * edgeFactor * emissiveStrength;

  // Crisp foreground grazing rim silhouette lift (< 95m) so craft, roads & active targets pop against distant forms
  float fgFocus = 1.0 - smoothstep(38.0, 98.0, camDist);
  vec3 fgRimGlow = safeGlow * rimSil * (0.16 + heroBoost * 0.34) * fgFocus * clamp(emissiveStrength, 0.35, 1.75);

  // Subtle solid luminous core strictly for ultra-HDR hero accents (hollow wheel rings, thrusters, molten cores)
  vec3 coreGlow = safeGlow * smoothstep(1.95, 2.5, emissiveStrength) * 0.38;

  // Recessed PCB micro-circuit emission (crisp hairline traces & via nodes)
  vec3 circuitEmission = safeGlow * circuitData.y * clamp(emissiveStrength * 0.62, 0.22, 1.35);

  // Milestone-2 fracture thermal surge hook
  float fractureGlow = max(uFractureHeat, 0.0) * (edgeFactor * 1.6 + circuitData.x * 0.9 + 0.15);
  vec3 fractureEmission = uFractureColor * fractureGlow * 1.8;

  vec3 color =
    diffuse +
    specDirect * uKeyColor * uKeyIntensity * NdotL * mix(1.42, 0.85, effRough) * bevelBoost +
    specRim * mix(uHorizonColor, safeGlow, 0.35) +
    reflection +
    abyssBounce +
    edgeEmission +
    fgRimGlow +
    coreGlow +
    circuitEmission +
    fractureEmission;

  // Crisp midground + smooth distant horizon atmospheric fog
  float heightFogScale = exp(-max(vWorldPos.y - uAbyssY * 0.25, 0.0) * uFogHeightFalloff);
  float fogInput = max(camDist * uFogDensity * mix(0.42, 1.08, heightFogScale), 1e-6);
  float fogFactor = clamp(1.0 - exp(-pow(fogInput, 1.52)), 0.0, 1.0);
  fogFactor = max(fogFactor, smoothstep(1150.0, 1740.0, camDist));
  float horizonMix = smoothstep(-0.18, 0.22, -V.y);
  vec3 fogTarget = mix(uHorizonColor, uFogColor, horizonMix * 0.65);

  color = mix(color, fogTarget, fogFactor);
  // Guarantee finite, HalfFloat-safe HDR output so UnrealBloomPass can never smear a NaN into black squares
  if (any(isnan(color)) || any(isinf(color))) {
    color = fogTarget;
  }
  color = clamp(color, vec3(0.0), vec3(12.0));
  fragColor = vec4(color, 1.0);
}
`;

// ============================================================================
// Canonical Shader 2: tronCircuitAbyss
// Animated luminous sub-grid circuit river & deep chasm plane below canyons.
// ============================================================================

const TRON_CIRCUIT_ABYSS_VERT = /* glsl */ `
uniform vec3 uImpactCenter;
uniform vec4 uImpactWave;

out vec3 vWorldPos;
out vec2 vUv;
out float vImpactGlow;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  float impactGlow = 0.0;

  float t = uImpactWave.x;
  if (t >= 0.0 && t < 2.2) {
    vec2 deltaXZ = worldPos.xz - uImpactCenter.xz;
    float d = length(deltaXZ);
    float safeRadius = max(uImpactWave.w, 1.0);
    float normD = d / safeRadius;
    float env = exp(-normD * normD * 1.8);
    float dispY = 0.0;

    if (t < 0.22) {
      // Phase 1 (0.00s -> 0.22s): smooth elastic compression dip downward
      float phase = clamp(t / 0.22, 0.0, 1.0);
      float dip = sin(phase * 1.5707963);
      dispY = -uImpactWave.y * dip * env;
      impactGlow = dip * env * 2.2;
    } else if (t < 0.75) {
      // Phase 2 (0.22s -> 0.75s): violent elastic snap-back surge-peak + concentric ripple
      float phase = clamp((t - 0.22) / 0.53, 0.0, 1.0);
      float surge = sin(phase * 3.14159265);
      float fade = 1.0 - phase * 0.45;
      float ripple = sin(d * 0.45 - t * 18.0) * 1.4 * env * fade;
      dispY = uImpactWave.z * surge * env + ripple;
      float ringCrest = max(0.0, cos(d * 0.45 - t * 18.0)) * env * fade;
      impactGlow = (surge * 3.6 + ringCrest * 2.2) * env;
    } else {
      // Phase 3 (0.75s -> 2.1s): damped harmonic ring-down oscillation settling to 0
      float ringT = max(t - 0.75, 0.0);
      float decay = exp(-ringT * 2.8) * smoothstep(2.15, 1.65, t);
      float osc = sin(ringT * 14.0 - d * 0.32) * 2.1 * decay * env;
      dispY = osc;
      impactGlow = abs(osc) * 0.55 * decay;
    }

    if (!isnan(dispY) && !isinf(dispY)) {
      worldPos.y += clamp(dispY, -12.0, 18.0);
    }
  }

  vWorldPos = worldPos.xyz;
  vUv = uv;
  vImpactGlow = clamp(impactGlow, 0.0, 6.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const TRON_CIRCUIT_ABYSS_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFlowSpeed;
uniform float uPulseIntensity;
uniform vec3 uBaseColor;
uniform vec3 uPrimaryColor;
uniform vec3 uSecondaryColor;
uniform vec3 uFogColor;
uniform vec3 uHorizonColor;
uniform float uFogDensity;
uniform vec3 uImpactCenter;
uniform vec4 uImpactWave;

in vec3 vWorldPos;
in vec2 vUv;
in float vImpactGlow;

out vec4 fragColor;

float abyssHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.57);
  return fract(p.x * p.y);
}

// Multi-layered branching geometric circuit river layer
vec2 circuitRiverLayer(vec2 coord, float scale, float speed, float seedShift) {
  vec2 p = coord * scale;
  p.y -= uTime * speed;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float h = abyssHash(cell + seedShift);

  // Branching Manhattan + 45-degree river channels
  float shift = (fract(h * 9.31) - 0.5) * 0.44;
  float trunk = abs(f.x - shift * 0.5);
  float branch = abs(f.y - shift);
  float diag = abs((f.x - f.y * (h > 0.5 ? 1.0 : -1.0)) * 0.7071);

  float d = min(trunk, mix(branch, diag, step(0.45, h)));
  float fw = clamp(length(fwidth(p)), 0.003, 10.0);
  float line = 1.0 - smoothstep(0.022, 0.022 + fw * 1.75, d);

  // Travelling energy surge packets flowing down the chasm
  float packet = fract(p.y * 0.16 - uTime * (0.45 + fract(h * 3.7) * 0.45) + h * 7.0);
  float surge = smoothstep(0.76, 0.95, packet) * smoothstep(1.0, 0.95, packet);

  // Bright junction intersections
  float node = 1.0 - smoothstep(0.055, 0.055 + fw * 1.5, length(f - vec2(shift * 0.5, shift)));
  float energy = line * (0.42 + surge * 1.85) + node * step(0.55, h) * 0.9;
  return vec2(line, energy);
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float camDist = length(viewVec);

  vec2 xz = vWorldPos.xz;
  // Subtle geometric grid foundation
  vec2 gridUv = xz * 0.08;
  vec2 g = abs(fract(gridUv - 0.5) - 0.5) / clamp(fwidth(gridUv), vec2(1e-4), vec2(1e3));
  float subGrid = 1.0 - min(min(g.x, g.y), 1.0);

  // Two parallax circuit artery layers
  vec2 trunkLayer = circuitRiverLayer(xz, 0.032, uFlowSpeed * 0.65, 1.3);
  vec2 tributaryLayer = circuitRiverLayer(xz + vec2(17.4, -9.2), 0.085, uFlowSpeed * 1.15, 7.9);

  // Central river channel emphasis along highway corridor
  float corridorMask = exp(-abs(xz.x) * 0.0085) * 0.65 + 0.35;

  vec3 col = uBaseColor;
  col += uPrimaryColor * subGrid * 0.14;
  col += uPrimaryColor * trunkLayer.y * uPulseIntensity * corridorMask;
  col += uSecondaryColor * tributaryLayer.y * (uPulseIntensity * 0.72);

  // Blazing cyan-white HDR impact epicenter + expanding concentric shock ripples
  if (vImpactGlow > 0.005 || (uImpactWave.x >= 0.0 && uImpactWave.x < 2.2)) {
    float tWave = max(uImpactWave.x, 0.0);
    float d = length(xz - uImpactCenter.xz);
    float safeR = max(uImpactWave.w, 1.0);
    float normD = d / safeR;
    float radialEnv = exp(-normD * normD * 1.5);
    float ringFront = tWave * 34.0;
    float ringDelta = (d - ringFront) * 0.32;
    float ringBand = exp(-ringDelta * ringDelta) * smoothstep(2.1, 0.25, tWave);
    float rippleRidge = (0.5 + 0.5 * sin(d * 0.55 - tWave * 18.0)) * radialEnv * smoothstep(2.15, 0.35, tWave);
    vec3 surgeTint = mix(vec3(0.24, 0.96, 1.0), vec3(1.0, 0.99, 1.0), clamp(vImpactGlow * 0.35, 0.0, 0.85));
    col += surgeTint * (vImpactGlow * 1.65 + ringBand * 3.8 + rippleRidge * 1.35);
  }

  // Radial & distance fog fade seamlessly into chasm horizon
  float fogInput = max(camDist * uFogDensity * 0.85, 1e-6);
  float fogFactor = clamp(1.0 - exp(-pow(fogInput, 1.35)), 0.0, 1.0);
  vec3 fogTarget = mix(uFogColor, uHorizonColor, 0.45);
  col = mix(col, fogTarget, fogFactor);

  if (any(isnan(col)) || any(isinf(col))) {
    col = fogTarget;
  }
  col = clamp(col, vec3(0.0), vec3(12.0));
  fragColor = vec4(col, 1.0);
}
`;

// ============================================================================
// Canonical Shader 3: tronRibbonEffect
// Additive/translucent neon shader for Vector Cycle light-ribbon wake,
// Energy Bolts, muzzle flashes, impact bursts, and atmospheric data-motes.
// ============================================================================

const TRON_RIBBON_EFFECT_VERT = /* glsl */ `
out vec2 vUv;
out vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 localPos = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
  #endif
  vec4 worldPos = modelMatrix * localPos;
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const TRON_RIBBON_EFFECT_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPulseSpeed;
uniform float uIntensity;
uniform float uOpacity;
uniform float uTailFade;
uniform float uMode;
uniform vec3 uColor;
uniform vec3 uCoreColor;

in vec2 vUv;
in vec3 vWorldPos;

out vec4 fragColor;

void main() {
  float alpha = 1.0;
  float coreMask = 0.0;
  float streak = 1.0;

  if (uMode < 0.5) {
    // Mode 0: Translucent glass light-ribbon wake (vUv.x = 0 tail -> 1 head, vUv.y = cross-section 0..1)
    float edgeDist = abs(vUv.y - 0.5) * 2.0;
    float glassBody = (1.0 - smoothstep(0.68, 1.0, edgeDist)) * 0.44;
    float rimHighlight = smoothstep(0.84, 0.95, edgeDist) * (1.0 - smoothstep(0.95, 1.0, edgeDist));
    coreMask = rimHighlight * 0.82;
    float headFade = pow(clamp(vUv.x, 1e-5, 1.0), max(uTailFade, 0.05));
    float scan = 0.85 + 0.15 * sin(vUv.x * 32.0 - uTime * uPulseSpeed * 6.0);
    streak = scan * 0.74 + rimHighlight * 1.45;
    alpha = (glassBody + rimHighlight * 0.92) * headFade;
  } else if (uMode < 1.5) {
    // Mode 1: Energy bolt / laser beam
    float radial = abs(vUv.y - 0.5) * 2.0;
    float axial = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
    coreMask = (1.0 - smoothstep(0.0, 0.42, radial)) * smoothstep(0.05, 0.35, axial);
    float halo = (1.0 - smoothstep(0.0, 1.0, radial)) * pow(max(axial, 1e-5), 0.65);
    streak = 0.85 + 0.25 * sin(vUv.x * 18.0 - uTime * uPulseSpeed * 12.0);
    alpha = halo;
  } else {
    // Mode 2: Muzzle flash / impact burst / drifting atmospheric data-mote
    vec2 centered = vUv * 2.0 - 1.0;
    float r = length(centered);
    float diamond = max(abs(centered.x), abs(centered.y));
    float shape = mix(r, diamond, 0.35);
    coreMask = 1.0 - smoothstep(0.0, 0.38, shape);
    float shimmer = 0.85 + 0.15 * sin(uTime * uPulseSpeed * 5.0 + vWorldPos.x * 0.7 + vWorldPos.z * 0.7);
    streak = shimmer;
    alpha = 1.0 - smoothstep(0.08, 1.0, shape);
  }

  vec3 neon = mix(uColor, uCoreColor, coreMask * 0.78) * (uIntensity * streak);
  float finalAlpha = clamp(alpha * uOpacity, 0.0, 1.0);
  if (finalAlpha < 0.002 || any(isnan(neon)) || any(isinf(neon))) {
    discard;
  }
  neon = clamp(neon, vec3(0.0), vec3(12.0));
  fragColor = vec4(neon, finalAlpha);
}
`;

// ============================================================================
// Canonical Shader 4: tronSkyDome
// Deep atmospheric sky dome with biome-reactive zenith/horizon gradient,
// crisp starfield, directional sun core, and vertical luminous aurora shafts.
// ============================================================================

const TRON_SKY_DOME_VERT = /* glsl */ `
out vec3 vDir;

void main() {
  float len = length(position);
  vDir = len > 1e-5 ? (position / len) : vec3(0.0, 1.0, 0.0);
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const TRON_SKY_DOME_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uAuroraColor;
uniform float uAuroraIntensity;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;

in vec3 vDir;

out vec4 fragColor;

float skyHash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

void main() {
  float dLen = length(vDir);
  vec3 d = dLen > 1e-5 ? (vDir / dLen) : vec3(0.0, 1.0, 0.0);
  float elev = clamp(d.y, -1.0, 1.0);
  float az = (abs(d.x) + abs(d.z) > 1e-5) ? atan(d.z, d.x) : 0.0;

  // Biome-reactive 3-stop atmospheric sky gradient
  float upT = clamp(elev, 0.0, 1.0);
  vec3 sky = mix(uHorizonColor, uMidColor, pow(max(upT, 1e-5), 0.42));
  sky = mix(sky, uZenithColor, smoothstep(0.22, 0.88, upT));

  // Below horizon melts smoothly into deep chasm darkness
  float belowT = smoothstep(0.02, -0.25, elev);
  sky = mix(sky, uZenithColor * 0.35, belowT);

  // Crisp luminous horizon seam
  float horizonBand = exp(-abs(elev) * 26.0);
  sky += uHorizonColor * horizonBand * 0.55;

  // Directional sun/core halo aligned with key light
  float kLen = length(uKeyDir);
  vec3 sunDir = kLen > 1e-5 ? (uKeyDir / kLen) : vec3(0.45, 0.78, 0.42);
  float sunAlign = clamp(dot(d, sunDir), 0.0, 1.0);
  float sunSafe = max(sunAlign, 1e-5);
  sky += uKeyColor * (pow(sunSafe, 22.0) * 0.32 + pow(sunSafe, 180.0) * 0.75);

  // Vertical luminous aurora / data shafts rising above the horizon
  float shaftA = sin(az * 7.0 + uTime * 0.08) * 0.5 + 0.5;
  float shaftB = sin(az * 17.0 - uTime * 0.14 + 1.4) * 0.5 + 0.5;
  float shaftC = sin(az * 31.0 + uTime * 0.05 + 3.1) * 0.5 + 0.5;
  float curtainBase = clamp(shaftA * 0.5 + shaftB * 0.35 + shaftC * 0.15, 1e-5, 1.0);
  float curtain = pow(curtainBase, 2.4);
  float verticalMask = smoothstep(-0.02, 0.09, elev) * exp(-max(elev, 0.0) * 3.8);
  sky += uAuroraColor * curtain * verticalMask * uAuroraIntensity;

  // Crisp multi-scale procedural starfield in upper sky
  float starMask = smoothstep(0.08, 0.42, elev);
  if (starMask > 0.01) {
    vec2 starUv = vec2(az * 42.0, asin(clamp(elev, -0.99999, 0.99999)) * 42.0);
    vec2 cell = floor(starUv);
    vec2 local = fract(starUv) - 0.5;
    float h = skyHash(cell);
    if (h > 0.965) {
      vec2 jitter = (vec2(skyHash(cell + 11.3), skyHash(cell + 29.7)) - 0.5) * 0.55;
      float starDist = length(local - jitter);
      float twinkle = 0.72 + 0.28 * sin(uTime * (1.8 + fract(h * 17.0) * 3.0) + h * 40.0);
      float star = (1.0 - smoothstep(0.02, 0.11, starDist)) * twinkle * starMask;
      vec3 starTint = mix(vec3(0.75, 0.88, 1.0), uAuroraColor + vec3(0.5), fract(h * 53.0));
      sky += starTint * star * 1.35;
    }
  }

  if (any(isnan(sky)) || any(isinf(sky))) {
    sky = uHorizonColor;
  }
  sky = clamp(sky, vec3(0.0), vec3(12.0));
  fragColor = vec4(sky, 1.0);
}
`;

export const CANONICAL_SHADERS: readonly ShaderProgramDefinition[] = [
  {
    id: 'tronVectorSurface',
    vertexShader: TRON_VECTOR_SURFACE_VERT,
    fragmentShader: TRON_VECTOR_SURFACE_FRAG,
    description:
      'Unified faceted PBR + anti-aliased edge-glow + triplanar micro-circuitry + abyss bounce + atmospheric fog + fracture heat hook.',
  },
  {
    id: 'tronCircuitAbyss',
    vertexShader: TRON_CIRCUIT_ABYSS_VERT,
    fragmentShader: TRON_CIRCUIT_ABYSS_FRAG,
    description:
      'Animated luminous sub-grid circuit river and chasm plane with branching energy veins and fog fade.',
  },
  {
    id: 'tronRibbonEffect',
    vertexShader: TRON_RIBBON_EFFECT_VERT,
    fragmentShader: TRON_RIBBON_EFFECT_FRAG,
    description:
      'Additive/translucent neon shader for light-ribbon wakes, energy bolts, muzzle flashes, impacts, and data-motes.',
  },
  {
    id: 'tronSkyDome',
    vertexShader: TRON_SKY_DOME_VERT,
    fragmentShader: TRON_SKY_DOME_FRAG,
    description:
      'Biome-reactive atmospheric sky dome with zenith/horizon gradient, starfield, directional glow, and aurora shafts.',
  },
];

/** Creates a ShaderRegistry pre-populated with the exact 4 canonical Glow shaders. */
export function createCanonicalShaderRegistry(): ShaderRegistry {
  const registry = new ShaderRegistry();
  for (const def of CANONICAL_SHADERS) {
    registry.register(def);
  }
  return registry;
}

/** Singleton default shader registry holding the 4 canonical Glow shaders. */
export const defaultShaderRegistry = createCanonicalShaderRegistry();

// --- Typed material factories pulling strictly from the registry ---

export interface VectorSurfaceMaterialOptions {
  side?: THREE.Side;
  fractureHeat?: number;
  registry?: ShaderRegistry;
}

function buildRegisteredMaterial(
  registry: ShaderRegistry,
  id: CanonicalShaderId,
  uniforms: Record<string, THREE.IUniform>,
  params: Omit<THREE.ShaderMaterialParameters, 'vertexShader' | 'fragmentShader' | 'uniforms' | 'glslVersion' | 'name'> = {},
): THREE.ShaderMaterial {
  const program = registry.get(id);
  return new THREE.ShaderMaterial({
    ...params,
    name: program.id,
    glslVersion: THREE.GLSL3,
    vertexShader: program.vertexShader,
    fragmentShader: program.fragmentShader,
    uniforms,
  });
}

export function createVectorSurfaceMaterial(
  options: VectorSurfaceMaterialOptions = {},
): THREE.ShaderMaterial {
  return buildRegisteredMaterial(
    options.registry ?? defaultShaderRegistry,
    'tronVectorSurface',
    {
      uTime: { value: 0 },
      uKeyDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uKeyColor: { value: new THREE.Color(0xcceeff) },
      uKeyIntensity: { value: 1.48 },
      uSkyColor: { value: new THREE.Color(0x163458) },
      uHemiIntensity: { value: 0.36 },
      uAbyssColor: { value: new THREE.Color(0xff2e97) },
      uAbyssY: { value: -58.0 },
      uAbyssGlowIntensity: { value: 0.88 },
      uFogColor: { value: new THREE.Color(0x050914) },
      uHorizonColor: { value: new THREE.Color(0x112a46) },
      uFogDensity: { value: 0.0029 },
      uFogHeightFalloff: { value: 0.015 },
      uFractureHeat: { value: options.fractureHeat ?? 0.0 },
      uFractureColor: { value: new THREE.Color(0xff6b14) },
    },
    { side: options.side ?? THREE.FrontSide },
  );
}

export function createCircuitAbyssMaterial(
  registry: ShaderRegistry = defaultShaderRegistry,
): THREE.ShaderMaterial {
  return buildRegisteredMaterial(registry, 'tronCircuitAbyss', {
    uTime: { value: 0 },
    uFlowSpeed: { value: 6.5 },
    uPulseIntensity: { value: 1.65 },
    uBaseColor: { value: new THREE.Color(0x02040a) },
    uPrimaryColor: { value: new THREE.Color(0x1ceeff) },
    uSecondaryColor: { value: new THREE.Color(0xff2e97) },
    uFogColor: { value: new THREE.Color(0x050914) },
    uHorizonColor: { value: new THREE.Color(0x112a46) },
    uFogDensity: { value: 0.0046 },
    uImpactCenter: { value: new THREE.Vector3(0, -9999, 0) },
    uImpactWave: { value: new THREE.Vector4(-1.0, 5.5, 11.0, 28.0) },
  });
}

export type RibbonEffectMode = 'ribbon' | 'bolt' | 'mote';

export interface RibbonEffectMaterialOptions {
  mode?: RibbonEffectMode;
  color?: THREE.ColorRepresentation;
  coreColor?: THREE.ColorRepresentation;
  intensity?: number;
  opacity?: number;
  pulseSpeed?: number;
  tailFade?: number;
  additive?: boolean;
  registry?: ShaderRegistry;
}

const RIBBON_MODE_VALUE: Record<RibbonEffectMode, number> = {
  ribbon: 0,
  bolt: 1,
  mote: 2,
};

export function createRibbonEffectMaterial(
  options: RibbonEffectMaterialOptions = {},
): THREE.ShaderMaterial {
  const additive = options.additive ?? true;
  return buildRegisteredMaterial(
    options.registry ?? defaultShaderRegistry,
    'tronRibbonEffect',
    {
      uTime: { value: 0 },
      uPulseSpeed: { value: options.pulseSpeed ?? 1.5 },
      uIntensity: { value: options.intensity ?? 2.2 },
      uOpacity: { value: options.opacity ?? 0.95 },
      uTailFade: { value: options.tailFade ?? 1.15 },
      uMode: { value: RIBBON_MODE_VALUE[options.mode ?? 'ribbon'] },
      uColor: { value: new THREE.Color(options.color ?? 0x2cf6ff) },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? 0xffffff) },
    },
    {
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    },
  );
}

export function createSkyDomeMaterial(
  registry: ShaderRegistry = defaultShaderRegistry,
): THREE.ShaderMaterial {
  return buildRegisteredMaterial(
    registry,
    'tronSkyDome',
    {
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color(0x02040c) },
      uMidColor: { value: new THREE.Color(0x081328) },
      uHorizonColor: { value: new THREE.Color(0x143354) },
      uAuroraColor: { value: new THREE.Color(0x2cf6ff) },
      uAuroraIntensity: { value: 0.48 },
      uKeyDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uKeyColor: { value: new THREE.Color(0xcceeff) },
    },
    { side: THREE.BackSide, depthWrite: false },
  );
}
