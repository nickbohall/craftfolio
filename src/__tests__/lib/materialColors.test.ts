import { Colors } from '../../constants/colors';
import { colorFromName, getMaterialBadgeColors, MATERIAL_TYPE_COLORS } from '../../lib/materialColors';

describe('getMaterialBadgeColors', () => {
  it('returns correct colors for yarn', () => {
    const colors = getMaterialBadgeColors('yarn');
    expect(colors).toEqual({ bg: '#E3F0FF', text: '#2A62B0' });
  });

  it('returns correct colors for thread/floss', () => {
    const colors = getMaterialBadgeColors('thread/floss');
    expect(colors).toEqual({ bg: '#FCEEF1', text: '#A83F60' });
  });

  it('returns correct colors for needle', () => {
    const colors = getMaterialBadgeColors('needle');
    expect(colors).toEqual({ bg: '#FEF3E2', text: '#94502F' });
  });

  it('returns correct colors for fabric', () => {
    const colors = getMaterialBadgeColors('fabric');
    expect(colors).toEqual({ bg: '#E8F5E9', text: '#35703F' });
  });

  it('returns correct colors for other', () => {
    const colors = getMaterialBadgeColors('other');
    expect(colors).toEqual({ bg: '#F3EDF7', text: '#66558A' });
  });

  it('returns fallback colors for unknown material type', () => {
    const colors = getMaterialBadgeColors('sparkles');
    expect(colors).toEqual({ bg: Colors.surfaceElevated, text: Colors.textSecondary });
  });

  it('returns fallback colors for null', () => {
    const colors = getMaterialBadgeColors(null);
    expect(colors).toEqual({ bg: Colors.surfaceElevated, text: Colors.textSecondary });
  });
});

describe('MATERIAL_TYPE_COLORS', () => {
  it('has entries for all expected material types', () => {
    const expectedTypes = ['yarn', 'thread/floss', 'needle', 'fabric', 'other'];
    for (const type of expectedTypes) {
      expect(MATERIAL_TYPE_COLORS[type]).toBeDefined();
      expect(MATERIAL_TYPE_COLORS[type].bg).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(MATERIAL_TYPE_COLORS[type].text).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});

describe('colorFromName', () => {
  it('finds the colour a name says', () => {
    expect(colorFromName('Navy')).toBe(colorFromName('navy blue'));
    expect(colorFromName('Christmas Red')).toBe(colorFromName('RED'));
    expect(colorFromName('Off-White')).toBe(colorFromName('Cream'));
    expect(colorFromName('Olive Green')).not.toBe(colorFromName('Green'));
    expect(colorFromName('Dark Red')).toMatch(/^#[0-9A-F]{6}$/);
    expect(colorFromName('Dark Red')).not.toBe(colorFromName('Red'));
  });
  it.each([null, '', '321', 'Dragonfly', 'Blackberry', 'constructor', 'Red/White', 'black and gold', 'Rainbow red'])('does not guess for %p', (name) => {
    expect(colorFromName(name)).toBeNull();
  });
});
