import { describe, expect, it } from 'vitest';
import { samePart, togglePart, usualParts } from '../src/calc/phrases';

describe('what you often write under an activity', () => {
  it('knows the same thing with a slip in it, and keeps others apart', () => {
    expect([samePart('Sweep path', 'sweep  pathh'), samePart('Rake leaves', 'Rake leavse'), samePart('Trim hedge', 'trim hedge')]).toEqual([true, true, true]);
    expect([samePart('Dust', 'Rust'), samePart('Bathroom 1', 'Bathroom 2'), samePart('Sweep path', 'Sweep porch floor')]).toEqual([false, false, false]);
  });

  it('offers the parts written most, the way they are usually written', () => {
    const notes = ['Dust', 'Dust, Rake leaves', 'rake leavse', 'Rake leaves', 'Dust; Polish', 'Polish', 'Oil the gate'];
    expect(usualParts(notes)).toEqual(['Rake leaves', 'Dust', 'Polish']);
    // With little to go by, everything is offered.
    expect(usualParts(['Dust, Polish'])).toEqual(['Dust', 'Polish']);
    expect(usualParts(['Spent the whole afternoon looking for the key of the shed'])).toEqual([]);
  });

  it('puts one in, and takes it out again', () => {
    expect(togglePart('', 'Dust')).toBe('Dust');
    expect(togglePart('Polish, ', 'Dust')).toBe('Polish, Dust');
    expect(togglePart('Polish, dust, Rake leaves', 'Dust')).toBe('Polish, Rake leaves');
  });
});
