'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var calc = require('../public/js/calculations');

test('ROOM_TYPES defines exact 9 stable IDs and default rates in exact order', function () {
  var expected = [
    ['king_out', 'King-OUT', 900],
    ['king_linen', 'King-Linen Change', 800],
    ['twin_out', 'Twin-OUT', 1000],
    ['twin_linen', 'Twin-Linen Change', 900],
    ['king_twin_eco', 'King/Twin Eco', 600],
    ['st_out', 'ST-Out', 1400],
    ['st_linen', 'ST-Linen Change', 1300],
    ['st_eco', 'ST-Eco', 800],
    ['exb', 'EXB', 300]
  ];

  assert.equal(calc.ROOM_TYPES.length, 9);
  for (var i = 0; i < expected.length; i += 1) {
    assert.equal(calc.ROOM_TYPES[i].id, expected[i][0]);
    assert.equal(calc.ROOM_TYPES[i].label, expected[i][1]);
    assert.equal(calc.ROOM_TYPES[i].defaultRate, expected[i][2]);
  }
});

test('parseRoomCount accepts non-negative multiples of 0.5 and rejects invalid values', function () {
  var validValues = [0, 0.5, 1, 1.5, 2, 10.5, '0', '0.5', ' 2.5 ', '10'];
  validValues.forEach(function (v) {
    var res = calc.parseRoomCount(v);
    assert.equal(res.valid, true, 'Expected valid for ' + String(v));
  });

  var invalidValues = [-0.5, -1, 0.3, 1.25, '0.2', 'abc', '', '   ', NaN, Infinity, -Infinity, null, undefined, true];
  invalidValues.forEach(function (v) {
    var res = calc.parseRoomCount(v);
    assert.equal(res.valid, false, 'Expected invalid for ' + String(v));
  });
});

test('half-room arithmetic calculates exact totals and preserves half-yen results without rounding', function () {
  var counts = calc.createEmptyCounts();
  counts.king_out = 2;
  counts.twin_out = 1;
  counts.king_twin_eco = 2;
  counts.exb = 1;

  var totals = calc.calculateEntryTotals(counts, calc.DEFAULT_RATES);
  assert.equal(totals.totalRooms, 6);
  assert.equal(totals.totalHalfUnits, 12);
  assert.equal(totals.totalPay, 4300);
  assert.equal(calc.formatYenFromHalfYen(totals.totalPayInHalfYen), '¥4,300');

  // Odd rate * 0.5 must preserve exact .5 yen
  var oddRates = Object.assign({}, calc.DEFAULT_RATES, { king_out: 901 });
  var halfRoomCounts = Object.assign(calc.createEmptyCounts(), { king_out: 0.5 });
  var oddTotals = calc.calculateEntryTotals(halfRoomCounts, oddRates);
  assert.equal(oddTotals.totalPayInHalfYen, 901);
  assert.equal(oddTotals.totalPay, 450.5);
  assert.equal(calc.formatYenFromHalfYen(oddTotals.totalPayInHalfYen), '¥450.5');

  // Two half-yen lines combine exactly
  var twoHalfRates = Object.assign({}, calc.DEFAULT_RATES, { king_out: 901, exb: 301 });
  var twoHalfCounts = Object.assign(calc.createEmptyCounts(), { king_out: 0.5, exb: 0.5 });
  var combined = calc.calculateEntryTotals(twoHalfCounts, twoHalfRates);
  assert.equal(combined.totalPayInHalfYen, 1202);
  assert.equal(combined.totalPay, 601);
  assert.equal(calc.formatYenFromHalfYen(combined.totalPayInHalfYen), '¥601');
});

test('calculateMonthlySummary filters by month, aggregates independently, and equals sum of breakdown', function () {
  var entries = {
    '2026-10-31': {
      date: '2026-10-31',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 5 })
    },
    '2026-11-01': {
      date: '2026-11-01',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 10.5, king_linen: 3 })
    },
    '2026-11-14': {
      date: '2026-11-14',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 10, king_linen: 5, twin_out: 10 })
    }
  };

  var summary = calc.calculateMonthlySummary(entries, '2026-11', calc.DEFAULT_RATES);
  assert.equal(summary.daysWorked, 2);
  assert.equal(summary.totalRooms, 38.5);
  assert.equal(summary.breakdown.length, 9);
  assert.equal(summary.breakdown[0].id, 'king_out');
  assert.equal(summary.breakdown[0].count, 20.5);
  assert.equal(summary.breakdown[0].amount, 18450);

  var sumBreakdownHalfYen = summary.breakdown.reduce(function (acc, item) {
    return acc + item.payInHalfYen;
  }, 0);
  assert.equal(summary.totalPayInHalfYen, sumBreakdownHalfYen);
  assert.equal(summary.totalPay, 18450 + 6400 + 10000);

  // Retroactive rate change recalculates same entries with new rate
  var updatedRates = Object.assign({}, calc.DEFAULT_RATES, { king_out: 1000 });
  var updatedSummary = calc.calculateMonthlySummary(entries, '2026-11', updatedRates);
  assert.equal(updatedSummary.breakdown[0].amount, 20500);
  assert.equal(updatedSummary.totalPay, 20500 + 6400 + 10000);
});

test('exportEntriesToCsv exports all daily entries descending with exact columns, half-yen precision, and safe escaping', function () {
  var entries = {
    '2026-11-10': {
      date: '2026-11-10',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 0.5 }),
      createdAt: '2026-11-10T10:00:00.000Z',
      updatedAt: '2026-11-10T10:00:00.000Z'
    },
    '2026-11-14': {
      date: '2026-11-14',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 2, twin_out: 1, king_twin_eco: 2, exb: 1 }),
      createdAt: '2026-11-14T11:00:00.000Z',
      updatedAt: '2026-11-14T12:00:00.000Z'
    }
  };

  var oddRates = Object.assign({}, calc.DEFAULT_RATES, { king_out: 901 });
  var csv = calc.exportEntriesToCsv(entries, oddRates);
  var lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(
    lines[0],
    'Date,King-OUT,King-Linen Change,Twin-OUT,Twin-Linen Change,King/Twin Eco,ST-Out,ST-Linen Change,ST-Eco,EXB,Total Rooms,Total Earnings (JPY),Created At,Updated At'
  );
  // Newest date first (2026-11-14)
  assert.equal(
    lines[1],
    '2026-11-14,2,0,1,0,2,0,0,0,1,6,4302,2026-11-14T11:00:00.000Z,2026-11-14T12:00:00.000Z'
  );
  // Half-yen preserved accurately (0.5 * 901 = 450.5)
  assert.equal(
    lines[2],
    '2026-11-10,0.5,0,0,0,0,0,0,0,0,0.5,450.5,2026-11-10T10:00:00.000Z,2026-11-10T10:00:00.000Z'
  );

  // Formula injection and quote escaping
  assert.equal(calc.escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(calc.escapeCsvCell('hello, "world"'), '"hello, ""world"""');
});

test('getMonthlyDailySeries produces full calendar days including leap February and half-room counts', function () {
  var entries = {
    '2024-02-14': {
      date: '2024-02-14',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 2.5, exb: 1 })
    },
    '2024-02-29': {
      date: '2024-02-29',
      counts: Object.assign(calc.createEmptyCounts(), { twin_out: 4 })
    }
  };

  var febLeapSeries = calc.getMonthlyDailySeries(entries, '2024-02', calc.DEFAULT_RATES);
  assert.equal(febLeapSeries.length, 29);
  assert.equal(febLeapSeries[0].dateStr, '2024-02-01');
  assert.equal(febLeapSeries[0].hasEntry, false);
  assert.equal(febLeapSeries[0].totalRooms, 0);

  assert.equal(febLeapSeries[13].dateStr, '2024-02-14');
  assert.equal(febLeapSeries[13].hasEntry, true);
  assert.equal(febLeapSeries[13].totalRooms, 3.5);

  assert.equal(febLeapSeries[28].dateStr, '2024-02-29');
  assert.equal(febLeapSeries[28].hasEntry, true);
  assert.equal(febLeapSeries[28].totalRooms, 4);

  var febNonLeapSeries = calc.getMonthlyDailySeries(entries, '2026-02', calc.DEFAULT_RATES);
  assert.equal(febNonLeapSeries.length, 28);
});

test('ROOM_CATEGORIES covers all 9 ROOM_IDS exactly once without duplicates', function () {
  assert.equal(Array.isArray(calc.ROOM_CATEGORIES), true);
  assert.equal(calc.ROOM_CATEGORIES.length, 4);

  var seen = [];
  calc.ROOM_CATEGORIES.forEach(function (cat) {
    assert.ok(cat.id && cat.label && cat.shortLabel);
    assert.ok(Array.isArray(cat.roomIds) && cat.roomIds.length > 0);
    cat.roomIds.forEach(function (id) {
      assert.equal(seen.includes(id), false, 'Duplicate room ID in categories: ' + id);
      assert.equal(calc.ROOM_IDS.includes(id), true, 'Unknown room ID in categories: ' + id);
      seen.push(id);
    });
  });

  assert.equal(seen.length, calc.ROOM_IDS.length);
});


