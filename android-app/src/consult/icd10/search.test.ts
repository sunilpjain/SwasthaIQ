import { eyeFromTitle, findCode, normalise, recentCodes, rememberPick, searchCodes } from './search';

const titles = (sections: ReturnType<typeof searchCodes>) => sections.map((s) => s.title);
const codes = (sections: ReturnType<typeof searchCodes>, title: string) =>
  sections.find((s) => s.title === title)?.codes.map((c) => c.code) ?? [];
const gastro = { specialty: 'gastro' as const, favourites: [], recent: [] };

describe('ICD-10 search (bundled, offline)', () => {
  it('has the clinic’s common codes', () => {
    expect(findCode('K21.9')?.title).toBe('Gastro-esophageal reflux disease without esophagitis');
    expect(findCode('k80.20')?.group).toBe('g');
    expect(findCode('H25.13')?.group).toBe('e');
    expect(findCode('E11.3299')?.group).toBe('e'); // diabetic retinopathy belongs with the eye codes
    expect(findCode('I10')?.group).toBe('n');
    expect(findCode('Z99.9')).toBeUndefined(); // outside the bundled groups: use Misc
  });

  it('DIG-127: each new specialty finds its own codes first', () => {
    const first = (q: string, specialty: Parameters<typeof searchCodes>[1]['specialty']) =>
      searchCodes(q, { specialty, favourites: [], recent: [] });
    expect(titles(first('hypertension', 'general_medicine'))[0]).toBe('Medicine');
    expect(codes(first('hypertension', 'general_medicine'), 'Medicine')).toContain('I10');
    expect(findCode('M17.11')?.group).toBe('m'); // knee osteoarthritis
    expect(findCode('S52.501A')?.group).toBe('m'); // radius fracture, first visit
    expect(findCode('S52.501D')).toBeUndefined(); // later visits left out
    expect(findCode('M54.50')?.group).toBe('p'); // low back pain is a pain code
    expect(findCode('G43.909')?.group).toBe('p'); // migraine
    expect(findCode('N80.00')?.group).toBe('w'); // endometriosis
    expect(findCode('O21.0')?.group).toBe('w'); // hyperemesis
    expect(findCode('E28.2')?.group).toBe('w'); // PCOS
    expect(findCode('H66.90')?.group).toBe('c'); // otitis media
    expect(findCode('A09')?.group).toBe('c');
    expect(findCode('S05.01XD')?.group).toBe('e'); // eye injuries keep every encounter
    expect(titles(first('osteoarthritis knee', 'orthopaedics'))[0]).toBe('Orthopaedics');
    expect(titles(first('migraine', 'pain'))[0]).toBe('Pain');
    expect(titles(first('polycystic ovarian', 'gynaecology'))[0]).toBe('Obstetrics & gynaecology');
    expect(titles(first('otitis media', 'paediatrics'))[0]).toBe('Paediatrics');
  });

  it('DIG-129: urology and skin codes come first for those doctors', () => {
    expect(findCode('N20.0')?.group).toBe('u'); // kidney stone
    expect(findCode('N40.1')?.group).toBe('u'); // BPH with LUTS, no longer a co-morbidity
    expect(findCode('N18.3')).toBeUndefined(); // not billable; CKD stays with co-morbidities
    expect(findCode('N18.4')?.group).toBe('n');
    expect(findCode('L40.0')?.group).toBe('d'); // psoriasis vulgaris
    expect(findCode('B35.4')?.group).toBe('d'); // tinea corporis
    expect(findCode('B86')?.group).toBe('d'); // scabies
    const uro = searchCodes('calculus kidney', { specialty: 'urology', favourites: [], recent: [] });
    expect(titles(uro)[0]).toBe('Urology');
    expect(codes(uro, 'Urology')).toContain('N20.0');
    const skin = searchCodes('psoriasis', { specialty: 'dermatology', favourites: [], recent: [] });
    expect(titles(skin)[0]).toBe('Skin');
    expect(codes(skin, 'Skin')).toContain('L40.0');
  });

  it('finds by code prefix, with or without the dot', () => {
    expect(codes(searchCodes('K21.9', gastro), 'Gastro')[0]).toBe('K21.9');
    expect(codes(searchCodes('k219', gastro), 'Gastro')[0]).toBe('K21.9');
    expect(codes(searchCodes('K21', gastro), 'Gastro')).toEqual(
      expect.arrayContaining(['K21.00', 'K21.01', 'K21.9']),
    );
  });

  it('finds by words in the title, and accepts British spelling', () => {
    expect(codes(searchCodes('gastro reflux', gastro), 'Gastro')).toContain('K21.9');
    expect(codes(searchCodes('oesophagitis', gastro), 'Gastro').length).toBeGreaterThan(0);
    expect(codes(searchCodes('calculus gallbladder', gastro), 'Gastro')).toContain('K80.20');
    expect(normalise('Oesophageal varices, haemorrhage')).toBe('esophageal varices hemorrhage');
  });

  it('puts the doctor’s specialty first and the rest under Other ICD-10', () => {
    const eye = searchCodes('type 2 diabetes', { specialty: 'eye', favourites: [], recent: [] });
    expect(titles(eye)).toEqual(['Eye', 'Other ICD-10']);
    expect(codes(eye, 'Other ICD-10')).toContain('E11.9');
    const hypertension = searchCodes('essential hypertension', gastro);
    expect(codes(hypertension, 'Other ICD-10')).toContain('I10');
  });

  it('shows favourites and recent picks first, each code once', () => {
    rememberPick('K80.20');
    rememberPick('K21.9');
    rememberPick('K80.20');
    expect(recentCodes().slice(0, 2)).toEqual(['K80.20', 'K21.9']);
    const s = searchCodes('', {
      specialty: 'gastro',
      favourites: [
        { icd10Code: 'K21.9', label: 'GERD', uses: 4 },
        { icd10Code: 'K21.0', label: 'GERD with esophagitis', uses: 2 },
      ],
      recent: recentCodes(),
    });
    expect(titles(s)).toEqual(['Your favourites', 'Recent']);
    expect(codes(s, 'Your favourites')).toEqual(['K21.9', 'K21.0']); // K21.0 kept from the seed with its label
    expect(codes(s, 'Recent')).toEqual(['K80.20']);
    // Searching filters favourites too, and never repeats a code lower down.
    const g = searchCodes('reflux', {
      ...gastro,
      favourites: [{ icd10Code: 'K21.9', label: 'GERD', uses: 4 }],
    });
    expect(codes(g, 'Your favourites')).toEqual(['K21.9']);
    expect(codes(g, 'Gastro')).not.toContain('K21.9');
  });

  it('reads the eye from ICD-10-CM titles', () => {
    expect(eyeFromTitle('Age-related nuclear cataract, bilateral')).toBe('OU');
    expect(eyeFromTitle('Primary open-angle glaucoma, right eye, mild stage')).toBe('OD');
    expect(eyeFromTitle('Chalazion left upper eyelid')).toBe('OS');
    expect(eyeFromTitle('Gastro-esophageal reflux disease without esophagitis')).toBeNull();
  });
});
