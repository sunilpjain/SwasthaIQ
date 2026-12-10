import { moveOption } from './edit-list';

describe('editing a tap-to-add list (DIG-107)', () => {
  it('moves an option up or down, and not past the ends', () => {
    expect(moveOption(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveOption(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveOption(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveOption(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});
