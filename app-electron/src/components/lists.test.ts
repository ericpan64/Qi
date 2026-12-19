import { describe, expect, it } from 'vitest';
import type { ListItem, QiList } from '@/shared/schema';
import { listToMarkdown, withItems } from './lists-view';

const item = (id: string, done: boolean, text = id): ListItem => ({ id, text, done });
const list = (items: ListItem[], extra: Partial<QiList> = {}): QiList => ({
  id: 'l', goal: 'Ship it', createdAt: new Date(2026, 0, 2).getTime(), items, ...extra,
});

describe('withItems', () => {
  it('stamps completion when the change makes every item done', () => {
    expect(withItems(list([item('a', false)]), [item('a', true)], 99).completedAt).toBe(99);
  });

  it('keeps the original date when items are added to a completed list', () => {
    const done = list([item('a', true)], { completedAt: 5 });
    expect(withItems(done, [item('a', true), item('b', false)], 99).completedAt).toBe(5);
  });

  it('clears completion when a done item is unchecked or no items remain', () => {
    const done = list([item('a', true)], { completedAt: 5 });
    expect(withItems(done, [item('a', false)])).not.toHaveProperty('completedAt');
    expect(withItems(done, [])).not.toHaveProperty('completedAt');
  });
});

describe('listToMarkdown', () => {
  it('writes the goal, dates, and checklist, skipping blank items', () => {
    const md = listToMarkdown(
      list([item('a', true, 'Write tests'), item('b', false, '  '), item('c', false, 'Release')], {
        goal: 'Ship it\nBy Friday',
        targetDate: '2026-01-09',
      }),
    );
    expect(md).toBe('# Ship it\n\nBy Friday\n\nCreated 2026-01-02. Target 2026-01-09.\n\n- [x] Write tests\n- [ ] Release\n');
  });

  it('names an empty goal', () => {
    expect(listToMarkdown(list([], { goal: '' }))).toMatch(/^# Untitled goal\n/);
  });
});
