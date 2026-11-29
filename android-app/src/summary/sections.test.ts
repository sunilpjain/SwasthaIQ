import { sameSections, toggleSection } from './sections';

describe('print sections (DIG-104)', () => {
  it('toggles a section and compares choices in any order', () => {
    expect(toggleSection(['advice'], 'allergy')).toEqual(['advice', 'allergy']);
    expect(toggleSection(['advice', 'allergy'], 'advice')).toEqual(['allergy']);
    expect(sameSections(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameSections(['a'], ['a', 'b'])).toBe(false);
  });
});
