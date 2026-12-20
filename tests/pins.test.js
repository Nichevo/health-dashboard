// Made-up sample data only. Never put real values here.
import { describe, expect, it } from 'vitest';
import { addDays, isoToSerial } from '../src/data/dates';
import { chartPins, pinsText } from '../src/calc/pins';
describe('chart pins', () => {
    it('pins notes, tags and supplement starts', () => {
        const start = '2030-01-01';
        // Took "Mag" from day 40 on, after 40 days without; another supplement every day so days count as logged.
        const days = Array.from({ length: 100 }, (_, i) => ({ date: addDays(start, i), f: {}, ex: {}, supps: { Other: true, Mag: i >= 40 } }));
        const checkins = [{ date: '2030-01-05', note: 'Long flight', tags: ['Travel'], values: {}, time: '', row: 2 }];
        const pins = chartPins({ days, checkins });
        expect(pins.filter((p) => p.kind === 'note')[0].text).toBe('Long flight');
        expect(pins.filter((p) => p.kind === 'tag')[0].text).toBe('Travel');
        const supp = pins.filter((p) => p.kind === 'supp');
        expect(supp).toHaveLength(1);
        expect(supp[0]).toMatchObject({ date: addDays(start, 40), text: 'Started Mag' });
        expect(pinsText(pins, isoToSerial('2030-01-05'))).toBe('Long flight · Travel');
    });
});
