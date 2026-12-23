import { generateSlug } from '../../lib/slugUtils';

describe('generateSlug', () => {
  it.each([
    ['Hannah', 'hannah'],
    ['Jane   Doe', 'jane-doe'],
    ["Hannah's Crafts!", 'hannahs-crafts'],
    ['Crafter42', 'crafter42'],
    ['Häñnáh', 'hannah'],
    ['Pat 🧶', 'pat'],
    ['안나', 'crafter'],
    ['安娜', 'crafter'],
    ['🧶🧶', 'crafter'],
    ['', 'crafter'],
  ])('%s becomes %s plus a random ending', (name, base) => {
    expect(generateSlug(name)).toMatch(new RegExp(`^${base}-[a-z0-9]{8}$`));
  });

  it('keeps long names short', () => {
    expect(generateSlug('x'.repeat(300))).toMatch(/^x{30}-[a-z0-9]{8}$/);
  });

  it('does not repeat itself', () => {
    expect(new Set(Array.from({ length: 2000 }, () => generateSlug('안나'))).size).toBe(2000);
  });
});
