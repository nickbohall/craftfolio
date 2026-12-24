import { getMaterialDetail, getMaterialDisplayName, groupByType, matchesSearch, materialLabel, normalizeScan } from '../../lib/materialUtils';
import { blankForm, buildMaterial, formFields, formFromRecord, stockBeforeUse, usedText, withAmount, withScan, withStatus, withType } from '../../components/materials/form';
import { getVisibleFields } from '../../lib/validation';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

describe('getMaterialDisplayName', () => {
  // Brand + name combinations
  it('returns "Brand Name" when both are set', () => {
    expect(getMaterialDisplayName({ brand: 'Cascade', name: '220 Superwash' }))
      .toBe('Cascade 220 Superwash');
  });

  it('returns brand only when name is null', () => {
    expect(getMaterialDisplayName({ brand: 'Cascade', name: null }))
      .toBe('Cascade');
  });

  it('returns name only when brand is null', () => {
    expect(getMaterialDisplayName({ brand: null, name: '220 Superwash' }))
      .toBe('220 Superwash');
  });

  // Needle/hook fallbacks — the known bug area
  describe('needle/hook materials without brand or name', () => {
    it('returns type + material + size for a fully described needle', () => {
      expect(getMaterialDisplayName({
        material_type: 'needle',
        needle_type: 'Circular',
        needle_material: 'bamboo',
        needle_size_mm: 4.0,
      })).toBe('Bamboo circular needle, 4 mm');
    });

    it('returns type + size when material is not set', () => {
      expect(getMaterialDisplayName({
        material_type: 'needle',
        needle_type: 'DPN',
        needle_size_mm: 3.5,
      })).toBe('Double-pointed needles, 3.5 mm');
    });

    it('returns material + type when size is not set', () => {
      expect(getMaterialDisplayName({
        material_type: 'needle',
        needle_type: 'Straight',
        needle_material: 'metal',
      })).toBe('Metal straight needles');
    });

    it('returns capitalized needle_type when only type is set', () => {
      expect(getMaterialDisplayName({
        material_type: 'needle',
        needle_type: 'Interchangeable',
      })).toBe('Interchangeable needles');
    });

    it('falls back to "Needle" when needle_type is null', () => {
      expect(getMaterialDisplayName({
        material_type: 'needle',
      })).toBe('Needle');
    });

    it('returns "Hook" for a bare hook material', () => {
      expect(getMaterialDisplayName({
        material_type: 'hook',
      })).toBe('Hook');
    });

    it('returns hook with size', () => {
      expect(getMaterialDisplayName({
        material_type: 'hook',
        needle_size_mm: 5.0,
      })).toBe('Hook, 5 mm');
    });
  });

  // Other material types without brand/name
  it('returns capitalized material_type for yarn with no brand/name', () => {
    expect(getMaterialDisplayName({ material_type: 'yarn' })).toBe('Yarn');
  });

  it('returns capitalized material_type for fabric', () => {
    expect(getMaterialDisplayName({ material_type: 'fabric' })).toBe('Fabric');
  });

  it('returns "Material" when nothing is set', () => {
    expect(getMaterialDisplayName({})).toBe('Material');
  });

  it('returns "Material" when all fields are null', () => {
    expect(getMaterialDisplayName({
      brand: null,
      name: null,
      material_type: null,
      needle_type: null,
      needle_material: null,
      needle_size_mm: null,
    })).toBe('Material');
  });

  // Edge cases
  it('prefers brand+name over needle details', () => {
    expect(getMaterialDisplayName({
      brand: 'ChiaoGoo',
      name: 'Red Lace',
      material_type: 'needle',
      needle_type: 'Circular',
      needle_size_mm: 4.0,
    })).toBe('ChiaoGoo Red Lace');
  });

  it('handles empty strings as falsy', () => {
    expect(getMaterialDisplayName({ brand: '', name: '' })).toBe('Material');
  });
});

describe('materialLabel', () => {
  const dmc = { material_type: 'thread/floss', brand: 'DMC', color_code: '336', color_name: 'Navy' };
  it.each([
    [dmc, 'DMC 336, Navy'],
    [{ ...dmc, name: 'Perlé 5' }, 'DMC 336, Navy, Perlé 5'],
    [{ ...dmc, brand: null }, 'Floss 336, Navy'],
    [{ ...dmc, color_code: null }, 'DMC, Navy'],
    [{ material_type: 'yarn', brand: 'Malabrigo', name: 'Rios', color_name: 'Teal Feather' }, 'Malabrigo Rios, Teal Feather'],
    [{ material_type: 'yarn', brand: 'Malabrigo', name: 'Malabrigo Rios', color_name: 'Teal', color_code: '412' }, 'Malabrigo Rios, Teal, 412'],
    [{ material_type: 'needle', brand: 'ChiaoGoo', needle_type: 'circular', needle_size_mm: 4, needle_size_us: 'US 6' }, 'ChiaoGoo, circular needle, 4 mm, US 6'],
    [{ material_type: 'other', notes: 'Glass beads\nfrom the market' }, 'Something else, Glass beads'],
  ])('%j', (m, label) => expect(materialLabel(m)).toBe(label));
});

describe('lists and search', () => {
  const floss = { material_type: 'thread/floss', brand: 'DMC', color_name: 'Christmas Red', color_code: '321' };
  it('finds a colour code, and needs every word', () => {
    expect(matchesSearch(floss, '321')).toBe(true);
    expect(matchesSearch(floss, ' red dmc ')).toBe(true);
    expect(matchesSearch(floss, 'dmc 498')).toBe(false);
  });
  it('shows colour and code, and never a needle size on yarn', () => {
    expect(getMaterialDetail(floss)).toBe('Christmas Red');
    expect(getMaterialDetail({ material_type: 'yarn', yarn_weight: 'DK (3)', needle_size_mm: 5, needle_size_us: 'US 8' })).toBe('DK (3)');
  });
  it('groups hooks with needles and untyped rows with other', () => {
    const rows = ['other', 'hook', 'yarn', 'needle', null].map((material_type) => ({ material_type }));
    expect(groupByType(rows).map((s) => [s.type, s.data.length])).toEqual([['yarn', 1], ['needle', 2], ['other', 2]]);
  });
});

describe('normalizeScan', () => {
  it('turns odd shapes into text or null', () => {
    expect(normalizeScan({ brand: { a: 1 }, color_name: true, color_code: 321, fiber_content: ['80% wool', '20% nylon'], material_type: 'Hook', yarn_weight: 'dk', needle_size_mm: '4,5 mm', needle_size_us: 7 }))
      .toEqual({ brand: null, name: null, color_name: null, color_code: '321', fiber_content: '80% wool, 20% nylon', material_type: 'needle', yarn_weight: 'DK (3)', needle_size_mm: 4.5, needle_size_us: '7' });
  });
  it.each([null, 'text', 5, {}])('survives %p', (raw) => {
    expect(Object.values(normalizeScan(raw)).every((v) => v === null)).toBe(true);
  });
  it('does not guess from a range of sizes', () => expect(normalizeScan({ needle_size_mm: '3.5-4.0' }).needle_size_mm).toBeNull());
});

describe('material form', () => {
  const record = {
    ...Object.fromEntries(['name', 'collection', 'color_code', 'dye_lot', 'fiber_content', 'yardage_per_skein', 'needle_type', 'needle_size_mm', 'needle_size_us', 'needle_material', 'cable_length_inches'].map((k) => [k, null])),
    id: '1', user_id: 'u', created_at: '', is_favorited: false, material_type: 'yarn', brand: 'Malabrigo', color_name: 'Teal', yarn_weight: 'DK (3)',
    weight_per_skein_grams: 100, notes: 'hidden note', quantity_in_stash: 7.5, stash_unit: 'skeins', stash_status: 'in_stash',
  } as any;
  const saved = formFromRecord(record);

  it('shows every field the type calls for', () => {
    for (const type of ['yarn', 'thread/floss', 'needle', 'hook', 'fabric', 'resin', 'other'] as const) {
      const { main, more } = formFields({ ...blankForm(true), material_type: type, needle_type: 'circular' });
      expect([...main, ...more]).toEqual(expect.arrayContaining(getVisibleFields(type)));
    }
  });
  it('leaves the stash and hidden fields out of an ordinary edit', () => {
    const { values } = buildMaterial({ ...saved, color_name: 'Blue' }, saved);
    expect(values.color_name).toBe('Blue');
    for (const key of ['quantity_in_stash', 'stash_unit', 'stash_status', 'notes']) expect(values).not.toHaveProperty(key);
  });
  it('clears hidden fields and resets the unit when the type changes', () => {
    const { values } = buildMaterial(withType(saved, 'fabric', saved), saved);
    expect(values).toMatchObject({ yarn_weight: null, weight_per_skein_grams: null, stash_unit: 'yards', color_name: 'Teal' });
    expect(withType(withType(saved, 'fabric', saved), 'yarn', saved)).toEqual(saved);
  });
  it.each([['2,5', 2.5], ['1,100', 1100]])('reads %s', (amount, n) => {
    expect(buildMaterial({ ...blankForm(true), material_type: 'yarn', brand: 'Rios', amount }, null)).toMatchObject({ errors: {}, values: { quantity_in_stash: n, stash_unit: 'skeins' } });
  });
  it.each(['', '0', 'abc', '-5', '9'.repeat(30)])('refuses %p for a new stash item', (amount) => {
    expect(buildMaterial({ ...blankForm(true), material_type: 'yarn', brand: 'Rios', amount }, null).errors.amount).toBeTruthy();
  });
  it('needs no amount for needles', () => {
    expect(buildMaterial({ ...blankForm(true), material_type: 'needle', needle_size_mm: '4' }, null)).toMatchObject({ errors: {}, values: { quantity_in_stash: 1, stash_unit: null } });
  });
  it('refuses a blank material', () => {
    const blank = (changes: object) => buildMaterial({ ...blankForm(false), material_type: 'yarn', ...changes }, null).errors.blank;
    expect(blank({})).toBe('Add a brand or color so you can recognize it.');
    expect(blank({ brand: '  ', yarn_weight: 'DK (3)' })).toBeTruthy();
    expect(blank({ needle_size_us: 'US 7' })).toBeTruthy(); // not on a yarn form
    expect(blank({ color_code: '336' })).toBeUndefined();
    expect(blank({ material_type: 'other', notes: 'beads' })).toBeUndefined();
    expect(blank({ material_type: 'needle', needle_material: 'wood' })).toBe('Add a size, kind or brand so you can recognize it.');
    expect(blank({ material_type: 'needle', needle_type: 'straight' })).toBeUndefined();
  });
  it('saves what is left plus what was used, so the project can take it out again', () => {
    const { errors, values } = buildMaterial({ ...blankForm(true), material_type: 'yarn', brand: 'Rios', amount: '0', weight_per_skein_grams: '100' }, null, true);
    expect(errors).toEqual({});
    expect(stockBeforeUse(values, 2, 'skeins')).toEqual({ quantity_in_stash: 2, stash_status: 'in_stash' });
    expect(stockBeforeUse(values, 100.5, 'grams')).toEqual({ quantity_in_stash: 1.01, stash_status: 'in_stash' }); // as Postgres rounds 1.005
    expect(stockBeforeUse(values, 50, 'yards')).toEqual({ quantity_in_stash: 0, stash_status: 'used_up' }); // no yardage: the stash won't change
    expect(stockBeforeUse(values, null, 'skeins')).toEqual({});
    expect(stockBeforeUse({ ...values, quantity_in_stash: null }, 2, 'skeins')).toEqual({});
    expect(buildMaterial({ ...blankForm(true), material_type: 'yarn', brand: 'Rios' }, null, true).errors.amount).toBe('Enter how much is left, or 0.');
  });
  it('says the unit of an amount used when no stash does', () => {
    expect(usedText(2, 'skeins', { material_type: 'yarn', stash_unit: 'skeins' })).toBe('2');
    expect(usedText(1, 'skeins', { material_type: 'thread/floss', stash_unit: null })).toBe('1 skein');
    expect(usedText(150, 'grams', { material_type: 'yarn', stash_unit: null })).toBe('150 grams');
    expect(usedText(null, 'skeins', { material_type: 'yarn', stash_unit: null })).toBeNull();
  });
  it('keeps 0 and used up together', () => {
    expect(withAmount(saved, '0').status).toBe('used_up');
    expect(withAmount(withAmount(saved, '0'), '3').status).toBe('in_stash');
    expect(withStatus(saved, 'used_up').amount).toBe('0');
    expect(buildMaterial(withStatus(withStatus(saved, 'used_up'), 'in_stash'), saved).errors.amount).toBeTruthy();
  });
  it('uses a scanned needle size only for needles', () => {
    const scan = normalizeScan({ material_type: 'yarn', needle_size_mm: 5, needle_size_us: 'US 8' });
    expect(withScan(blankForm(true), scan)).toMatchObject({ material_type: 'yarn', needle_size_mm: '', needle_size_us: '' });
    expect(withScan(blankForm(true), { ...scan, material_type: 'needle' })).toMatchObject({ needle_size_mm: '5', needle_size_us: 'US 8' });
  });
});
