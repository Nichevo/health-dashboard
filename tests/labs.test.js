import { describe, expect, it } from 'vitest';
import { labToRow, parseLabs } from '../src/data/labs';
describe('Labs tab', () => {
    it('reads results by header, keeps text like <5, sorts by date', () => {
        const rows = [['Date', 'Test', 'Value', 'Unit', 'Low', 'High'], ['2026-09-04', 'CRP', '<5', 'mg/L', '', '5'], ['2026-03-01', 'HbA1c', 41, 'mmol/mol', '', 41], [], ['', 'nothing']];
        const r = parseLabs(rows);
        expect(r.map((x) => x.test)).toEqual(['HbA1c', 'CRP']);
        expect(r[1].value).toBeNull();
        expect(r[1].text).toBe('<5');
        expect(r[0].high).toBe(41);
        expect(r[1].row).toBe(2);
        expect(labToRow({ date: '2026-09-04', test: 'CRP', text: '<5', unit: 'mg/L', low: null, high: 5, lab: '', note: '' })).toEqual(['2026-09-04', 'CRP', '<5', 'mg/L', '', '5', '', '']);
    });
});
