import { FOLLOW_SLACK, nearBottom } from './follow-scroll';

describe('live transcript follows the newest words (DIG-56)', () => {
  it('follows when the box shows the end, or nearly', () => {
    expect(nearBottom(300, 200, 500)).toBe(true);
    expect(nearBottom(300 - FOLLOW_SLACK, 200, 500)).toBe(true);
    expect(nearBottom(0, 200, 150)).toBe(true); // shorter than the box
  });

  it('stops following when the doctor has scrolled up to reread', () => {
    expect(nearBottom(100, 200, 500)).toBe(false);
  });
});
