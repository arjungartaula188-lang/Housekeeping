'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var hourly = require('../public/js/hourly');

test('hourly calculates regular, break, and overtime pay with exact 1/6000 arithmetic', function () {
  // 09:00 -> 15:30 = 6h30m gross, 30m break = 6h worked @ 1200/hr = 7200 yen
  var regularShift = hourly.calculateHourlyEntry({
    startTime: '09:00',
    endTime: '15:30',
    breakMinutes: 30,
    overnight: false,
    note: 'Morning shift'
  }, {
    hourlyRate: 1200,
    defaultBreakMinutes: 0,
    overtimeEnabled: true,
    overtimePercent: 125
  });

  assert.equal(regularShift.workedMinutes, 360);
  assert.equal(regularShift.regularMinutes, 360);
  assert.equal(regularShift.overtimeMinutes, 0);
  assert.equal(regularShift.totalPayTimes6000, 7200 * 6000);
  assert.equal(hourly.formatDurationHm(regularShift.workedMinutes), '6h 00m');
  assert.equal(hourly.formatYenFromTimes6000(regularShift.totalPayTimes6000), '¥7,200');

  // 09:00 -> 19:00 = 10h gross, 60m break = 9h worked (8h regular + 1h OT @ 125%)
  // 8 * 1200 + 1 * 1200 * 1.25 = 9600 + 1500 = 11100
  var overtimeShift = hourly.calculateHourlyEntry({
    startTime: '09:00',
    endTime: '19:00',
    breakMinutes: 60,
    overnight: false
  }, {
    hourlyRate: 1200,
    overtimeEnabled: true,
    overtimePercent: 125
  });

  assert.equal(overtimeShift.workedMinutes, 540);
  assert.equal(overtimeShift.regularMinutes, 480);
  assert.equal(overtimeShift.overtimeMinutes, 60);
  assert.equal(overtimeShift.totalPayTimes6000, 11100 * 6000);
  assert.equal(hourly.formatYenFromTimes6000(overtimeShift.totalPayTimes6000), '¥11,100');

  // Overtime disabled treats all 9h at base rate: 9 * 1200 = 10800
  var noOvertimeShift = hourly.calculateHourlyEntry({
    startTime: '09:00',
    endTime: '19:00',
    breakMinutes: 60,
    overnight: false
  }, {
    hourlyRate: 1200,
    overtimeEnabled: false,
    overtimePercent: 125
  });
  assert.equal(noOvertimeShift.overtimeMinutes, 0);
  assert.equal(noOvertimeShift.regularMinutes, 540);
  assert.equal(noOvertimeShift.totalPayTimes6000, 10800 * 6000);
});

test('hourly handles overnight shifts, fractional minute wages, and strict validation', function () {
  // 22:00 -> 06:30 next day = 8h30m gross, 30m break = 8h worked
  var overnightShift = hourly.calculateHourlyEntry({
    startTime: '22:00',
    endTime: '06:30',
    breakMinutes: 30,
    overnight: true
  }, {
    hourlyRate: 1250,
    overtimeEnabled: true,
    overtimePercent: 125
  });

  assert.equal(overnightShift.grossMinutes, 510);
  assert.equal(overnightShift.workedMinutes, 480);
  assert.equal(overnightShift.totalPayTimes6000, 10000 * 6000);

  // 20 minutes @ 1000/hr = 333.33... yen -> formats cleanly without floating corruption
  var shortShift = hourly.calculateHourlyEntry({
    startTime: '10:00',
    endTime: '10:20',
    breakMinutes: 0,
    overnight: false
  }, {
    hourlyRate: 1000,
    overtimeEnabled: true,
    overtimePercent: 125
  });
  assert.equal(shortShift.totalPayTimes6000, 20 * 1000 * 100);
  assert.equal(hourly.formatYenFromTimes6000(shortShift.totalPayTimes6000), '¥333.33');

  assert.equal(hourly.parseHourlyEntry({
    startTime: '17:00',
    endTime: '09:00',
    breakMinutes: 0,
    overnight: false
  }).valid, false);

  assert.equal(hourly.parseHourlyEntry({
    startTime: '09:00',
    endTime: '10:00',
    breakMinutes: 60,
    overnight: false
  }).valid, false);
});

test('hourly monthly summary, daily chart series, and CSV formula protection work accurately', function () {
  var entries = {
    '2026-11-10': {
      date: '2026-11-10',
      startTime: '09:00',
      endTime: '15:00',
      breakMinutes: 0,
      overnight: false,
      note: '=SUM(A1:A2)',
      createdAt: '2026-11-10T06:00:00.000Z',
      updatedAt: '2026-11-10T06:00:00.000Z'
    },
    '2026-11-12': {
      date: '2026-11-12',
      startTime: '09:00',
      endTime: '18:30',
      breakMinutes: 30,
      overnight: false,
      note: 'Busy floor',
      createdAt: '2026-11-12T09:30:00.000Z',
      updatedAt: '2026-11-12T09:30:00.000Z'
    }
  };

  var settings = {
    hourlyRate: 1200,
    defaultBreakMinutes: 0,
    overtimeEnabled: true,
    overtimePercent: 125
  };

  var summary = hourly.calculateHourlyMonthlySummary(entries, '2026-11', settings);
  assert.equal(summary.daysWorked, 2);
  // 6h + 9h (8h reg + 1h OT) = 15h = 900m, pay = 7200 + 11100 = 18300
  assert.equal(summary.totalWorkedMinutes, 900);
  assert.equal(summary.totalOvertimeMinutes, 60);
  assert.equal(summary.totalPayTimes6000, 18300 * 6000);

  var series = hourly.getHourlyMonthlyDailySeries(entries, '2026-11', settings);
  assert.equal(series.length, 30);
  assert.equal(series[9].hasEntry, true);
  assert.equal(series[9].workedHours, 6);
  assert.equal(series[11].hasEntry, true);
  assert.equal(series[11].workedHours, 9);

  var csv = hourly.exportHourlyEntriesToCsv(entries, settings);
  assert.match(csv, /'=SUM\(A1:A2\)/);
  assert.match(csv, /2026-11-12,09:00,18:30,No,30,9,8,1,1200,11100,Busy floor/);
});
