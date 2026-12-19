import { describe, expect, it } from 'vitest';
import { stepSwitcher } from './view-switcher';

describe('stepSwitcher', () => {
  it('opens on the last sidebar view when a site is showing', () => {
    expect(stepSwitcher(null, 1, -1, 2, 4)).toBe(2);
  });

  it('opens one step from the current view', () => {
    expect(stepSwitcher(null, 1, 0, 0, 4)).toBe(1);
    expect(stepSwitcher(null, -1, 0, 0, 4)).toBe(3);
  });

  it('wraps while open', () => {
    expect(stepSwitcher(3, 1, 0, 0, 4)).toBe(0);
    expect(stepSwitcher(0, -1, 0, 0, 4)).toBe(3);
  });
});
