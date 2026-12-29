import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amsterdamNow, bookingHorizon } from '../horizon.js';

test('the horizon is the same date two calendar months later', () => {
  assert.equal(bookingHorizon('2026-12-26'), '2027-02-26');
  assert.equal(bookingHorizon('2026-12-10'), '2027-02-10');
  assert.equal(bookingHorizon('2027-01-31'), '2027-03-31');
  assert.equal(bookingHorizon('2027-03-15'), '2027-05-15');
});

test('a shorter target month is cut off at its last day', () => {
  assert.equal(bookingHorizon('2026-12-31'), '2027-02-28', 'year boundary, February in a common year');
  assert.equal(bookingHorizon('2027-12-31'), '2028-02-29', 'leap year');
  assert.equal(bookingHorizon('2027-12-30'), '2028-02-29');
  assert.equal(bookingHorizon('2027-12-29'), '2028-02-29');
  assert.equal(bookingHorizon('2026-07-31'), '2026-09-30');
  assert.equal(bookingHorizon('2026-08-31'), '2026-10-31');
  assert.equal(bookingHorizon('2026-10-31'), '2026-12-31');
  assert.equal(bookingHorizon('2026-11-30'), '2027-01-30', 'crosses the year');
});

test('today is the date in the Netherlands, not in UTC', () => {
  // 23:30 UTC on 31 December is already 1 January in Amsterdam (winter time, UTC+1).
  assert.deepEqual(amsterdamNow(new Date('2026-12-31T23:30:00Z')), { day: '2027-01-01', time: '00:30' });
  assert.equal(bookingHorizon(amsterdamNow(new Date('2026-12-31T23:30:00Z')).day), '2027-03-01');
  assert.equal(bookingHorizon(amsterdamNow(new Date('2026-12-31T22:30:00Z')).day), '2027-02-28', 'one hour earlier it is still 31 December');
  // Summer time (UTC+2): 22:30 UTC on 30 June is 00:30 on 1 July.
  assert.deepEqual(amsterdamNow(new Date('2026-06-30T22:30:00Z')), { day: '2026-07-01', time: '00:30' });
  // Around the change to summer time on 29 March 2026 the date stays right.
  assert.equal(amsterdamNow(new Date('2026-03-29T01:30:00Z')).day, '2026-03-29');
  assert.equal(amsterdamNow(new Date('2026-03-28T23:30:00Z')).time, '00:30');
});
