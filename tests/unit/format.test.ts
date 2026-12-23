import { expect, it } from 'vitest';
import { duration } from '../../src/ui/format';

it('rounds to whole seconds before splitting into minutes', () => {
  expect(duration(359.7)).toBe('6:00');
  expect(duration(3599.6)).toBe('1:00:00');
  expect(duration(389.2)).toBe('6:29');
  expect(duration(3725)).toBe('1:02:05');
});
