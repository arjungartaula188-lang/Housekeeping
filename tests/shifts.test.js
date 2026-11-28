'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var shifts = require('../public/js/shifts');

test('Asia/Tokyo date calculation resolves JST calendar day across UTC midnight boundary', function () {
  // 2026-11-14 16:00:00 UTC is 2026-11-15 01:00:00 JST
  var utcBoundary = new Date('2026-11-14T16:00:00Z');
  var parts = shifts.getTokyoNowParts(utcBoundary);
  assert.equal(parts.dateStr, '2026-11-15');
  assert.equal(parts.monthStr, '2026-11');
  assert.equal(parts.timeStr, '01:00');
});

test('date validation handles leap years and month transitions accurately', function () {
  assert.equal(shifts.isValidDateStr('2024-02-29'), true);
  assert.equal(shifts.isValidDateStr('2026-02-29'), false);
  assert.equal(shifts.isValidDateStr('2026-04-31'), false);
  assert.equal(shifts.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(shifts.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(shifts.addMonths('2026-12', 1), '2027-01');
  assert.equal(shifts.addMonths('2026-01', -1), '2025-12');
});

test('shift day eligibility and calendar grid distinguish regular, extra, and combined dates', function () {
  // 2026-11-14 is Saturday (6)
  assert.equal(shifts.getWeekday('2026-11-14'), 6);
  // 2026-11-15 is Sunday (0)
  assert.equal(shifts.getWeekday('2026-11-15'), 0);

  var config = {
    weekdays: [6], // Saturdays
    extraDates: ['2026-11-14', '2026-11-18'], // Nov 14 overlaps regular Saturday; Nov 18 is Wednesday extra
    notificationTime: '18:00',
    timezone: 'Asia/Tokyo'
  };

  assert.equal(shifts.isShiftDate('2026-11-14', config), true);
  assert.equal(shifts.isShiftDate('2026-11-18', config), true);
  assert.equal(shifts.isShiftDate('2026-11-17', config), false);

  var grid = shifts.getCalendarGrid(2026, 11, config);
  var nov14 = grid.find(function (c) { return c.dateStr === '2026-11-14'; });
  assert.equal(nov14.isRegular, true);
  assert.equal(nov14.isExtra, true);
  assert.equal(nov14.isShift, true);

  var nov18 = grid.find(function (c) { return c.dateStr === '2026-11-18'; });
  assert.equal(nov18.isRegular, false);
  assert.equal(nov18.isExtra, true);
  assert.equal(nov18.isShift, true);
});

test('getNextShiftOccurrence respects notificationTime in Asia/Tokyo and notification text matches exact Nepali spec', function () {
  var config = {
    weekdays: [6], // Saturdays
    extraDates: ['2026-11-15'], // Sunday extra
    notificationTime: '18:00',
    timezone: 'Asia/Tokyo'
  };

  // Saturday Nov 14 at 17:30 JST -> triggers today at 18:00 JST
  var beforeAlarm = new Date('2026-11-14T08:30:00Z'); // 17:30 JST
  var next1 = shifts.getNextShiftOccurrence(config, beforeAlarm);
  assert.equal(next1.date, '2026-11-14');
  assert.equal(next1.time, '18:00');

  // Saturday Nov 14 at 18:05 JST -> next shift is Sunday Nov 15 (extra)
  var afterAlarm = new Date('2026-11-14T09:05:00Z'); // 18:05 JST
  var next2 = shifts.getNextShiftOccurrence(config, afterAlarm);
  assert.equal(next2.date, '2026-11-15');
  assert.equal(next2.time, '18:00');

  assert.equal(shifts.NOTIFICATION_TITLE, 'Housekeeping Points');
  assert.equal(shifts.NOTIFICATION_BODY, 'आज shift छ — points हाल्नुहोस्।');
});
