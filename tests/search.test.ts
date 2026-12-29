import { describe, expect, it } from 'vitest';
import type { CourseSummary } from '../src/course/provider.ts';
import { aToZ, isUnnamed, nearest, sayKm, search, slips, whereabouts, words } from '../src/course/search.ts';
import { shippedCourses } from '../src/course/shipped.ts';

const ALL = shippedCourses('https://example.org/').list();
const names = (text: string) => search(ALL, text).matches.map((c) => c.name);
const first = (text: string) => names(text)[0];

describe('words', () => {
  it('drops macrons, case, punctuation and doubled vowels', () => {
    expect(words('Ōwaka  Golf-Club')).toEqual(['owaka', 'golf', 'club']);
    expect(words('JTee’s & Waahi')).toEqual(words("jtee's, wāhi"));
  });
});

describe('search', () => {
  it.each([
    ['Wanaka', 'Wanaka Golf Club'],
    ['wānaka', 'Wanaka Golf Club'],
    ['owaka', 'Ōwaka Golf Club'],
    ['ŌWAKA GOLF CLUB', 'Ōwaka Golf Club'],
    ['golf club wanaka', 'Wanaka Golf Club'],
    ['wanaka golf cl', 'Wanaka Golf Club'],
    ['wanaka gofl club', 'Wanaka Golf Club'],
    ['point jacks', 'Jacks Point Golf Course'],
    ['jackspoint', 'Jacks Point Golf Course'],
    ["Jack's Point", 'Jacks Point Golf Course'],
    ['jtees', 'JTee\'s Golf Course & Function Centre'],
    ['saint clair', 'St Clair Golf Club'],
    ['mt nessing', 'Mount Nessing Golf Club'],
    ['tinwald golf club', 'Tinwald Goft Club'],
    ['charteris bay', 'Chateris Bay Golf Club'],
    ['christchuch', 'Christchurch Golf Club'],
    ['chirstchurch', 'Christchurch Golf Club'],
    ['kristchurch', 'Christchurch Golf Club'],
    ['qeenstown', 'Queenstown Golf Club'],
    ['queenstwon', 'Queenstown Golf Club'],
    ['macleans island', 'McLeans Island Golf Club'],
    ['wahi takaro', 'Waahi Taakaro Golf Club'],
    ['remarkables', 'Millbrook - Remarkables 18 Course'],
    ['the hills', 'The Hills'],
    ['12', '12 Oaks Golf Club'],
    ['te anau', 'Te Anau Golf Club'],
  ])('%s finds %s', (typed, want) => expect(first(typed)).toBe(want));

  it('finds letters in the middle of a name', () => expect(names('water')).toEqual(['Awatere Golf Club', 'Clearwater Golf Club']));
  it('finds every course by its own name, and by its name without macrons in capitals', () => {
    for (const c of ALL.filter((x) => !isUnnamed(x))) {
      expect(search(ALL, c.name).matches[0]?.id, c.name).toBe(c.id);
      expect(search(ALL, c.name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()).matches[0]?.id, c.name).toBe(c.id);
    }
  });
  it('still finds nearly every course with one letter missed, or two swapped', () => {
    // Swapping can turn one course into another, such as Waikaia and Waikaka, so not quite all.
    let right = 0;
    let tries = 0;
    for (const c of ALL.filter((x) => !isUnnamed(x))) {
      const word = [...c.name.split(/[^\p{L}]+/u)].sort((a, b) => b.length - a.length)[0]!;
      if (word.length < 6) continue;
      for (let i = 1; i < word.length - 2; i++) {
        for (const typo of [word.slice(0, i) + word.slice(i + 1), word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2)]) {
          tries++;
          if (search(ALL, c.name.replace(word, typo)).matches.slice(0, 3).some((x) => x.id === c.id)) right++;
        }
      }
    }
    expect(tries).toBeGreaterThan(1000);
    expect(right / tries).toBeGreaterThan(0.99);
  });
  it('narrows as each letter is typed, and never loses the course on the way', () => {
    for (const name of ['Wanaka Golf Club', 'Millbrook - Coronet 18 Course', 'Ringa Ringa Heights Golf Club']) {
      for (let n = 1; n <= name.length; n++) expect(names(name.slice(0, n)), name.slice(0, n)).toContain(name);
    }
  });
  it('lists everything for nothing, or for words every course has', () => {
    for (const text of ['', '  ', '-', 'golf', 'Golf Club', 'the golf course']) expect(search(ALL, text).matches).toHaveLength(ALL.length);
  });
  it('finds nothing for nonsense and for the North Island', () => {
    for (const text of ['zzzz', 'Paraparaumu', 'Titirangi', '?x?q']) expect(search(ALL, text), text).toEqual({ matches: [], region: null, near: null });
  });
  it('says what is close when the town is typed', () => {
    const { matches, near } = search(ALL, 'Queenstown');
    expect(matches.map((c) => c.name)).toEqual(['Queenstown Golf Club']);
    expect(near?.courses.map((c) => c.name)).toEqual(expect.arrayContaining(['Jacks Point Golf Course', 'Arrowtown Golf Club', 'The Hills']));
    expect(search(ALL, 'wanaka').near?.courses.map((c) => c.name)).toContain('Lake Hawea Golf Club');
    // No course is named after it, but a height survey is.
    expect(search(ALL, 'Dunedin').near?.courses.map((c) => c.name)).toEqual(expect.arrayContaining(['Otago Golf Club', 'St Clair Golf Club']));
  });
  it('finds a region, including courses with no survey to name it', () => {
    const { matches, region } = search(ALL, 'otago');
    expect(matches.map((c) => c.name)).toEqual(['Otago Golf Club', 'North Otago Golf Club']);
    expect(region?.name).toBe('Otago');
    const there = region!.courses.map((c) => c.name);
    expect(there).toEqual(expect.arrayContaining(['Cromwell Golf Club', 'Lake Hawea Golf Club', 'Wanaka Golf Club', 'Naseby Golf Club', 'Tapanui Golf Club']));
    expect(there).not.toContain('Otago Golf Club');
    expect(there).not.toContain('Timaru Golf Club');
    expect(search(ALL, 'west coast').region?.courses.map((c) => c.name)).toContain('Hokitika Golf Club');
    expect(search(ALL, 'cantebury').region?.name).toBe('Canterbury');
  });
  it('keeps the given order between equal matches', () => {
    const { matches } = search(ALL, 'wai', [...ALL].reverse());
    const plain = search(ALL, 'wai').matches;
    expect(matches).not.toEqual(plain);
    expect(new Set(matches)).toEqual(new Set(plain));
  });
  it('is quick enough to run on every letter', () => {
    // The best of a few goes. Anything else the computer is busy with can hold up any one of them.
    const goes = Array.from({ length: 5 }, () => {
      const start = performance.now();
      for (const t of ['w', 'wa', 'wan', 'wank', 'wanka', 'qeenstwon', 'millbrok remarkables corse', 'zzzzzzzzzzzz']) search(ALL, t);
      return (performance.now() - start) / 8;
    });
    expect(Math.min(...goes)).toBeLessThan(30);
  });
});

it('counts slips to the start of a word', () => {
  expect(slips('wan', 'wanaka')).toBe(0);
  expect(slips('wnaaka', 'wanaka')).toBe(1);
  expect(slips('xyz', '')).toBe(3);
});

describe('where courses are', () => {
  const at = (id: string): CourseSummary => ALL.find((c) => c.id === id)!;
  it('sorts by distance', () => {
    const near = nearest(ALL, [169.14, -44.69]);
    expect(near.slice(0, 2).map((x) => x.course.id)).toEqual(['wanaka-golf-club', 'lake-hawea-golf-club']);
    expect(near[0]!.m).toBeLessThan(2000);
  });
  it('tells every unnamed course apart', () => {
    const none = ALL.filter(isUnnamed);
    const where = none.map((c) => whereabouts(c, ALL));
    expect(new Set(where).size).toBe(none.length);
    for (const w of where) expect(w).toMatch(/^(Under 1|[\d.]+)\u00a0km (north|south|east|west)(-(east|west))? of .+/);
    // North of its neighbour means a bigger latitude.
    expect(whereabouts({ ...at('wanaka-golf-club'), id: 'unnamed-x', centre: [169.1408, -44.66] }, ALL)).toMatch(/^4\.\d\u00a0km north of Wanaka Golf Club$/);
  });
  it('puts names in order, with no-names last', () => {
    const list = aToZ(ALL).map((c) => c.name);
    expect(list[0]).toBe('12 Oaks Golf Club');
    expect(list.slice(-5)).toEqual(Array(5).fill('Unnamed course'));
    expect(list.indexOf('Ōwaka Golf Club')).toBe(list.indexOf('Otematata Golf Club') + 1);
  });
  it('says distances in kilometres', () => {
    expect([400, 1000, 1240, 9960, 153_400].map(sayKm)).toEqual(['Under 1\u00a0km', '1\u00a0km', '1.2\u00a0km', '10\u00a0km', '153\u00a0km']);
  });
});
