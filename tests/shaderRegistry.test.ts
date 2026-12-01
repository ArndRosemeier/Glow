import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CANONICAL_SHADER_IDS,
  ShaderRegistry,
  createCanonicalShaderRegistry,
  createCircuitAbyssMaterial,
  createRibbonEffectMaterial,
  createSkyDomeMaterial,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
  normalizeGlslSource,
} from '../src/render/shaderRegistry.ts';

function hasBalancedDelimiters(src: string, open: string, close: string): boolean {
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

describe('ShaderRegistry', () => {
  it('registers the exact 4 canonical Glow shaders', () => {
    expect(defaultShaderRegistry.count).toBe(4);
    expect(defaultShaderRegistry.listIds()).toEqual([...CANONICAL_SHADER_IDS]);
    for (const id of CANONICAL_SHADER_IDS) {
      expect(defaultShaderRegistry.has(id)).toBe(true);
      const program = defaultShaderRegistry.get(id);
      expect(program.id).toBe(id);
      expect(program.description.length).toBeGreaterThan(10);
    }
  });

  it('rejects duplicate shader IDs', () => {
    const registry = createCanonicalShaderRegistry();
    expect(() =>
      registry.register({
        id: 'tronVectorSurface',
        vertexShader: 'void main() { gl_Position = vec4(0.0); }',
        fragmentShader: 'out vec4 fragColor; void main() { fragColor = vec4(1.0); }',
        description: 'Duplicate ID test',
      }),
    ).toThrow(/Duplicate shader ID/);
  });

  it('rejects duplicate normalized GLSL source even with comment/whitespace changes', () => {
    const registry = new ShaderRegistry();
    registry.register({
      id: 'firstShader',
      vertexShader: 'void main() { gl_Position = vec4(position, 1.0); }',
      fragmentShader: 'out vec4 fragColor; void main() { fragColor = vec4(0.0, 1.0, 1.0, 1.0); }',
      description: 'Original',
    });

    expect(() =>
      registry.register({
        id: 'sneakyClone',
        vertexShader: `
          // Comment trying to disguise duplicate shader
          void   main() {
            gl_Position = vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          /* Block comment */
          out vec4 fragColor;
          void main() {
            fragColor = vec4(0.0, 1.0, 1.0, 1.0);
          }
        `,
        description: 'Sneaky clone',
      }),
    ).toThrow(/Duplicate GLSL shader source/);

    expect(registry.count).toBe(1);
    expect(normalizeGlslSource('/* a */ float  x = 1.0; // b')).toBe('float x = 1.0;');
  });

  it('validates GLSL structure and key Tron shader features across all 4 canonical programs', () => {
    for (const id of CANONICAL_SHADER_IDS) {
      const { vertexShader, fragmentShader } = defaultShaderRegistry.get(id);
      expect(vertexShader).toContain('void main()');
      expect(vertexShader).toContain('gl_Position');
      expect(fragmentShader).toContain('void main()');
      expect(fragmentShader).toContain('out vec4 fragColor;');
      expect(fragmentShader).toContain('fragColor =');

      expect(hasBalancedDelimiters(vertexShader, '{', '}')).toBe(true);
      expect(hasBalancedDelimiters(vertexShader, '(', ')')).toBe(true);
      expect(hasBalancedDelimiters(fragmentShader, '{', '}')).toBe(true);
      expect(hasBalancedDelimiters(fragmentShader, '(', ')')).toBe(true);
    }

    const surface = defaultShaderRegistry.get('tronVectorSurface');
    expect(surface.vertexShader).toContain('in vec3 aEdgeDist;');
    expect(surface.vertexShader).toContain('in vec4 aMatParams;');
    expect(surface.vertexShader).toContain('in vec3 aBaseColor;');
    expect(surface.vertexShader).toContain('in vec3 aGlowColor;');
    expect(surface.fragmentShader).toContain('fwidth(vEdgeDist)');
    expect(surface.fragmentShader).toContain('uAbyssColor');
    expect(surface.fragmentShader).toContain('uAbyssY');
    expect(surface.fragmentShader).toContain('uFractureHeat');
  });

  it('constructs valid WebGL2 GLSL3 ShaderMaterials from all 4 factories', () => {
    const surface = createVectorSurfaceMaterial();
    const abyss = createCircuitAbyssMaterial();
    const ribbon = createRibbonEffectMaterial({ mode: 'bolt', color: 0xff2e97 });
    const sky = createSkyDomeMaterial();

    for (const mat of [surface, abyss, ribbon, sky]) {
      expect(mat).toBeInstanceOf(THREE.ShaderMaterial);
      expect(mat.glslVersion).toBe(THREE.GLSL3);
      expect(mat.uniforms['uTime']).toBeDefined();
    }

    expect(surface.uniforms['uFractureHeat']?.value).toBe(0);
    expect(ribbon.uniforms['uMode']?.value).toBe(1);
    expect(sky.side).toBe(THREE.BackSide);
    expect(sky.depthWrite).toBe(false);

    surface.dispose();
    abyss.dispose();
    ribbon.dispose();
    sky.dispose();
  });

  it('guards all 4 canonical fragment shaders against NaN/Inf/HalfFloat bloom black-square hazards', () => {
    for (const id of CANONICAL_SHADER_IDS) {
      const { fragmentShader } = defaultShaderRegistry.get(id);
      expect(fragmentShader, `${id} missing isnan guard`).toContain('isnan(');
      expect(fragmentShader, `${id} missing isinf guard`).toContain('isinf(');
      expect(fragmentShader, `${id} missing HDR output clamp`).toContain('vec3(12.0)');
      // Never allow bare pow(1.0 - x, ...) or pow(abs(...)) without positive lower bound
      expect(fragmentShader, `${id} contains unsafe pow(1.0 -`).not.toMatch(/pow\(\s*1\.0\s*-/);
      expect(fragmentShader, `${id} contains unsafe pow(abs(`).not.toMatch(/pow\(\s*abs\(/);
    }

    const ribbon = defaultShaderRegistry.get('tronRibbonEffect');
    expect(ribbon.vertexShader).toContain('USE_INSTANCING');
    expect(ribbon.vertexShader).toContain('instanceMatrix');
  });

  it('includes distance-aware wireframe attenuation (95m..280m) and foreground rim silhouette lift in tronVectorSurface', () => {
    const surface = defaultShaderRegistry.get('tronVectorSurface');
    expect(surface.fragmentShader).toContain('smoothstep(95.0, 280.0, camDist)');
    expect(surface.fragmentShader).toContain('mix(1.0, 0.38, wireDistT)');
    expect(surface.fragmentShader).toContain('landmarkRimPreserve');
    expect(surface.fragmentShader).toContain('fgRimGlow');
    expect(defaultShaderRegistry.count).toBe(4);
  });
});
