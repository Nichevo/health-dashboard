import { describe, expect, it } from 'vitest';
import { allergyDays, allergyLevel, byMonth, clearedByEvening, summarise } from '../src/calc/allergy';
import { bodyHabits, skipFor, isBodySource } from '../src/calc/findings';
import { measureCat } from '../src/calc/categories';
import { addDays } from '../src/data/dates';
import type { CheckIn } from '../src/data/checkins';
import type { DayRow } from '../src/data/tracking';
import type { SuppTake } from '../src/data/supplements';

const day = (date: string, f: Record<string, number> = {}, supps: Record<string, boolean> = {}): DayRow => ({ date, row: 1, f, ex: {}, supps } as unknown as DayRow);
const ci = (date: string, values: Record<string, number>, symptoms: string[] = []): CheckIn => ({ date, time: '', values, tags: [], note: '', symptoms, row: 2 });
const take = (date: string, name: string): SuppTake => ({ date, time: '', name, amount: null, unit: '', pills: null, slot: 'Any time', vsPlan: '', source: 'App', note: '', row: 2 });

describe('allergy days', () => {
  it('takes the worst part of the day', () => {
    expect(allergyLevel({ values: { allergy_midday: 1, allergy: 2, mood: 4 } })).toBe(2);
    expect(allergyLevel({ values: { mood: 4 } })).toBeNull();
  });

  it('counts allergy days, symptoms, and antihistamine days that still had symptoms', () => {
    const checkins = [
      ci('2026-11-20', { allergy_midday: 0 }),
      ci('2026-11-21', { allergy_midday: 2 }, ['Sneezing', 'Itchy eyes']),
      ci('2026-11-22', { allergy_midday: 1 }, ['Sneezing']),
      ci('2026-11-23', { allergy_midday: 0 }),
    ];
    // Antihistamine on the 21st (Tracking column) and the 23rd (log only).
    const byDate = new Map([['2026-11-21', day('2026-11-21', {}, { Antihistamine: true })]]);
    const days = allergyDays(checkins, byDate, [take('2026-11-23', 'Antihistamine')], '2026-11-20', '2026-11-24');
    expect(days.map((d) => d.level)).toEqual([0, 2, 1, 0, null]);
    const s = summarise(days);
    expect(s).toMatchObject({ answered: 4, allergyDays: 2, antihistamineDays: 2, antiStill: 1, antiClear: 1 });
    expect(s.symptoms).toEqual([{ name: 'Sneezing', days: 2 }, { name: 'Itchy eyes', days: 1 }]);
    const months = byMonth(days, '2026-11-24', 2);
    expect(months).toEqual([{ month: '2026-10', allergy: 0, answered: 0 }, { month: '2026-11', allergy: 2, answered: 4 }]);
  });
});

describe('allergy in the evening', () => {
  it('counts the days it had cleared, only where both were answered', () => {
    const days = [
      ci('2026-12-01', { allergy_mid_morning: 2, allergy_evening: 0 }),
      ci('2026-12-02', { allergy_mid_morning: 1, allergy_evening: 2 }),
      ci('2026-12-03', { allergy_mid_morning: 1 }),
      ci('2026-12-04', { allergy_mid_morning: 0, allergy_evening: 0 }),
      ci('2026-11-01', { allergy_mid_morning: 3, allergy_evening: 0 }),
    ];
    expect(clearedByEvening(days, '2026-12-01', '2026-12-31')).toEqual({ days: 2, cleared: 1 });
  });
});

describe('allergy in Findings', () => {
  it('does not read an antihistamine against allergy', () => {
    expect(skipFor('supp:Antihistamine')).toContain('check_allergy_next');
    expect(skipFor('supp:Magnesium')).not.toContain('check_allergy_next');
    expect(measureCat('check_allergy_next')).toBe('Allergy');
  });

  it('makes an allergy day a starting point once there are clear and allergy days', () => {
    const today = '2026-11-28';
    const m = new Map<string, DayRow>();
    for (let i = 1; i <= 20; i++) {
      const d = addDays(today, -i);
      m.set(d, day(d, { 'check.allergy': i % 3 === 0 ? 2 : 0 }));
    }
    const h = bodyHabits(m, today).find((x) => x.source === 'field:check.allergy');
    expect(h).toMatchObject({ rule: 'at_least', value: '1', name: 'Allergy day' });
    expect(h!.outcomes).toContain('sleep_score_night');
    expect(h!.outcomes).not.toContain('check_allergy_next');
    expect(isBodySource('field:check.allergy')).toBe(true);
    // Only clear days: nothing to compare.
    const clear = new Map([...m.keys()].map((d) => [d, day(d, { 'check.allergy': 0 })]));
    expect(bodyHabits(clear, today).some((x) => x.source === 'field:check.allergy')).toBe(false);
  });
});
