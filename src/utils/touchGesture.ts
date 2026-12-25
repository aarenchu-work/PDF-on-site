import type { ActiveTool, Vec2, ViewportState } from '../types/models';

export const TOUCH_TOOL_DISAMBIGUATION_MS = 80;
export const TOUCH_TAP_MAX_MOVE_PX = 16;

export function shouldDeferTouchToolUntilUp(params: {
  activeTool: ActiveTool;
  calibrationPickActive: boolean;
  alignPickActive: boolean;
  hasPendingMeasureStart: boolean;
}): boolean {
  if (params.calibrationPickActive || params.alignPickActive) {
    return false;
  }
  if (params.activeTool === 'count' || params.activeTool === 'text') {
    return true;
  }
  if (params.activeTool === 'measure' && params.hasPendingMeasureStart) {
    return true;
  }
  return false;
}

export function computeTwoFingerPanZoom(
  vp: ViewportState,
  oldP1: Vec2,
  oldP2: Vec2,
  newP1: Vec2,
  newP2: Vec2
): ViewportState {
  const oldCenter = {
    x: (oldP1.x + oldP2.x) * 0.5,
    y: (oldP1.y + oldP2.y) * 0.5,
  };
  const oldDist = Math.hypot(oldP2.x - oldP1.x, oldP2.y - oldP1.y);
  const newCenter = {
    x: (newP1.x + newP2.x) * 0.5,
    y: (newP1.y + newP2.y) * 0.5,
  };
  const newDist = Math.hypot(newP2.x - newP1.x, newP2.y - newP1.y);

  const factor = oldDist > 4 ? newDist / oldDist : 1;
  const nextZoom = Math.min(Math.max(vp.zoom * factor, 0.08), 20);
  const applied = nextZoom / vp.zoom;

  return {
    zoom: nextZoom,
    offset_x: newCenter.x - (oldCenter.x - vp.offset_x) * applied,
    offset_y: newCenter.y - (oldCenter.y - vp.offset_y) * applied,
  };
}
