/** Within this many points of the end counts as "at the bottom" (DIG-56 live transcript). */
export const FOLLOW_SLACK = 24;

/** True when the view shows the end of its content, so new words should keep it scrolled there. */
export function nearBottom(offsetY: number, viewHeight: number, contentHeight: number): boolean {
  return offsetY + viewHeight >= contentHeight - FOLLOW_SLACK;
}
