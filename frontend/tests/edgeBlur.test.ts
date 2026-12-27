import { describe, expect, test } from 'vitest';
import { hasEdgeBlur } from '@/lib/edgeBlur';

describe('iOS 26 edge blur', () => {
  const [ios26, older] = [(p: string) => p === 'anchor-name', () => false];
  test('only an app opened from the home screen on iOS 26 or newer', () => {
    expect(hasEdgeBlur({ standalone: true }, ios26)).toBe(true);
    expect(hasEdgeBlur({ standalone: false }, ios26)).toBe(false); // Safari
    expect(hasEdgeBlur({ standalone: true }, older)).toBe(false); // iOS 18
    expect(hasEdgeBlur({}, ios26)).toBe(false); // Android, Desktop
  });
});
