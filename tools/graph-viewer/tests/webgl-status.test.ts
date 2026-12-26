import { describe, expect, it } from 'vitest';
import {
  VIEW_3D_UNAVAILABLE,
  view3DUnavailable,
  webgl2Status,
  webgl2StatusOf,
} from '../src/webgl-status.js';

const GENERIC =
  "3D view needs WebGL 2, which isn't available on this system. The 2D graph works normally.";

describe('WebGL 2 feature status from Chromium (D-120)', () => {
  it('maps every Chromium feature value to a small status, a driver cause only for a blocklist', () => {
    const mapped = Object.fromEntries(
      [
        'enabled',
        'enabled_on',
        'enabled_force',
        'enabled_force_on',
        'enabled_readback',
        'disabled_software',
        'unavailable_software',
        'disabled_off',
        'disabled_off_ok',
        'unavailable_off',
        'unavailable_off_ok',
        'unknown',
        '',
      ].map((value) => [value, webgl2Status({ webgl2: value })]),
    );
    expect(mapped).toEqual({
      enabled: 'enabled',
      enabled_on: 'enabled',
      enabled_force: 'enabled',
      enabled_force_on: 'enabled',
      enabled_readback: 'enabled',
      disabled_software: 'software',
      unavailable_software: 'software',
      disabled_off: 'unavailable',
      disabled_off_ok: 'unavailable',
      unavailable_off: 'disabled',
      unavailable_off_ok: 'disabled',
      unknown: 'unavailable',
      '': 'unavailable',
    });
    expect(webgl2Status(undefined)).toBe('unavailable');
    expect(webgl2Status(null)).toBe('unavailable');
    expect(webgl2Status('enabled')).toBe('unavailable');
    expect(webgl2Status({})).toBe('unavailable');
    expect(webgl2Status({ webgl2: 1 })).toBe('unavailable');
  });

  it('reads the WebGL feature when Chromium reports no separate WebGL 2 entry', () => {
    expect(webgl2Status({ webgl: 'enabled', webgl2: 'unavailable_off' })).toBe('disabled');
    expect(webgl2Status({ webgl: 'unavailable_off' })).toBe('disabled');
    expect(webgl2Status({ webgl: 'disabled_software' })).toBe('software');
    expect(webgl2Status({ webgl: 'disabled_off', gpu_compositing: 'enabled' })).toBe('unavailable');
    expect(webgl2Status({ webgl: 'enabled' })).toBe('enabled');
  });

  it('accepts only the four statuses from the main process', () => {
    for (const status of ['enabled', 'software', 'disabled', 'unavailable'] as const) {
      expect(webgl2StatusOf(status)).toBe(status);
    }
    for (const value of ['enabled_on', 'Intel driver 31.0', null, undefined, 1, {}]) {
      expect(webgl2StatusOf(value)).toBe('unavailable');
    }
  });
});

describe('3D view tooltip (D-120)', () => {
  it('offers 3D only when the WebGL 2 probe works and nothing failed', () => {
    for (const status of [null, 'enabled', 'software', 'disabled', 'unavailable'] as const) {
      expect(view3DUnavailable(true, status, null)).toBeNull();
    }
  });

  it('names a cause only when Chromium reports the feature disabled or software-only', () => {
    expect(view3DUnavailable(false, 'disabled', null)).toBe(
      '3D view needs WebGL 2, which is disabled for this hardware or driver. The 2D graph works normally.',
    );
    expect(view3DUnavailable(false, 'software', null)).toBe(
      "3D view needs WebGL 2, which isn't available with software rendering. The 2D graph works normally.",
    );
    expect(view3DUnavailable(false, 'unavailable', null)).toBe(GENERIC);
    expect(view3DUnavailable(false, 'enabled', null)).toBe(GENERIC);
    expect(view3DUnavailable(false, null, null)).toBe(GENERIC);
  });

  it('explains a failed start or a lost context without blaming the driver', () => {
    for (const status of [null, 'enabled', 'disabled'] as const) {
      expect(view3DUnavailable(true, status, 'start')).toBe(
        "3D view couldn't start on this system. The 2D graph works normally.",
      );
      expect(view3DUnavailable(true, status, 'lost')).toBe(
        '3D view stopped because the graphics context was lost. The 2D graph works normally.',
      );
    }
    for (const text of [VIEW_3D_UNAVAILABLE.start, VIEW_3D_UNAVAILABLE.lost]) {
      expect(text).not.toMatch(/driver|GPU|crash/i);
    }
  });

  it('keeps every tooltip to one short sentence pair', () => {
    for (const text of Object.values(VIEW_3D_UNAVAILABLE)) {
      expect(text.length).toBeLessThanOrEqual(100);
      expect(text.endsWith('The 2D graph works normally.')).toBe(true);
    }
  });
});
