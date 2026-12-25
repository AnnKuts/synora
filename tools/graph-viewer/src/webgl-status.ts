export type WebGL2Status = 'enabled' | 'software' | 'disabled' | 'unavailable';

export type View3DFailure = 'start' | 'lost';

const STATUSES: readonly WebGL2Status[] = ['enabled', 'software', 'disabled', 'unavailable'];

function featureValue(features: unknown): unknown {
  if (typeof features !== 'object' || features === null) {
    return undefined;
  }
  const { webgl2, webgl } = features as { webgl2?: unknown; webgl?: unknown };
  return webgl2 ?? webgl;
}

export function webgl2Status(features: unknown): WebGL2Status {
  const feature = featureValue(features);
  if (typeof feature !== 'string') {
    return 'unavailable';
  }
  if (feature === 'enabled' || feature.startsWith('enabled_')) {
    return 'enabled';
  }
  if (feature === 'disabled_software' || feature === 'unavailable_software') {
    return 'software';
  }
  if (feature === 'unavailable_off' || feature === 'unavailable_off_ok') {
    return 'disabled';
  }
  return 'unavailable';
}

export function webgl2StatusOf(value: unknown): WebGL2Status {
  return STATUSES.find((status) => status === value) ?? 'unavailable';
}

const WORKS_IN_2D = 'The 2D graph works normally.';

export const VIEW_3D_UNAVAILABLE = {
  unavailable: `3D view needs WebGL 2, which isn't available on this system. ${WORKS_IN_2D}`,
  disabled: `3D view needs WebGL 2, which is disabled for this hardware or driver. ${WORKS_IN_2D}`,
  software: `3D view needs WebGL 2, which isn't available with software rendering. ${WORKS_IN_2D}`,
  start: `3D view couldn't start on this system. ${WORKS_IN_2D}`,
  lost: `3D view stopped because the graphics context was lost. ${WORKS_IN_2D}`,
} as const;

export function view3DUnavailable(
  webgl2: boolean,
  status: WebGL2Status | null,
  failure: View3DFailure | null,
): string | null {
  if (failure !== null) {
    return VIEW_3D_UNAVAILABLE[failure];
  }
  if (webgl2) {
    return null;
  }
  if (status === 'disabled' || status === 'software') {
    return VIEW_3D_UNAVAILABLE[status];
  }
  return VIEW_3D_UNAVAILABLE.unavailable;
}
