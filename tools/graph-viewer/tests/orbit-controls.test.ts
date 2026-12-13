import { describe, expect, it } from 'vitest';
import { configureOrbit, ORBIT_SETTINGS } from '../src/graph-3d.js';

describe('3D camera rotation settings', () => {
  it('rotates slower than the OrbitControls default, with short damping and without passing the poles', () => {
    expect(ORBIT_SETTINGS.rotateSpeed).toBeLessThan(1);
    expect(ORBIT_SETTINGS.rotateSpeed).toBeGreaterThan(0.2);
    expect(ORBIT_SETTINGS.enableDamping).toBe(true);
    expect(ORBIT_SETTINGS.dampingFactor).toBeGreaterThanOrEqual(0.15);
    expect(ORBIT_SETTINGS.minPolarAngle).toBeGreaterThan(0);
    expect(ORBIT_SETTINGS.maxPolarAngle).toBeLessThan(Math.PI);
    expect(ORBIT_SETTINGS.minPolarAngle + ORBIT_SETTINGS.maxPolarAngle).toBeCloseTo(Math.PI);
  });

  it('changes only rotation settings and keeps zoom, pan and the pivot as they were', () => {
    const target = { x: 3, y: 4, z: 5 };
    const controls = {
      rotateSpeed: 1,
      zoomSpeed: 1,
      enablePan: true,
      enableZoom: true,
      minDistance: 0.1,
      maxDistance: 50_000,
      target,
    };

    configureOrbit(controls);

    expect(controls).toEqual({
      ...ORBIT_SETTINGS,
      zoomSpeed: 1,
      enablePan: true,
      enableZoom: true,
      minDistance: 0.1,
      maxDistance: 50_000,
      target: { x: 3, y: 4, z: 5 },
    });
    expect(controls.target).toBe(target);
  });
});
