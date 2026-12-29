import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestFirst } from '../reviews.js';

test('reviews are shown newest first, undated ones last', () => {
  const reviews = [
    { name: 'b', publishTime: '2025-03-01T10:00:00Z' },
    { name: 'none' },
    { name: 'd', publishTime: '2026-12-20T08:00:00.123456789Z' },
    { name: 'a', publishTime: '2024-01-15T09:00:00Z' },
    { name: 'c', publishTime: '2026-06-30T12:00:00Z' },
    { name: 'bad', publishTime: 'not a date' },
  ];
  assert.deepEqual(newestFirst(reviews).map(review => review.name), ['d', 'c', 'b', 'a', 'none', 'bad']);
  assert.equal(reviews[0].name, 'b', 'the original list is not changed');
});
