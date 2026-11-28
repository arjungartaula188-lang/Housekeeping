'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var writeXlsxModule = require('write-excel-file/node');
var readXlsxModule = require('read-excel-file/node');
var calc = require('../public/js/calculations');
var spreadsheet = require('../public/js/spreadsheet');

var writeXlsxFile = writeXlsxModule.default || writeXlsxModule;
var readXlsxSheets = readXlsxModule.default || readXlsxModule;

test('buildSampleWorkbookSheets generates valid multi-sheet Excel file that round-trips cleanly through read-excel-file', async function () {
  var sheets = spreadsheet.buildSampleWorkbookSheets('2026-11-28');
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].sheet, 'Entries');

  var buffer = await writeXlsxFile(sheets).toBuffer();
  assert.ok(Buffer.isBuffer(buffer));
  assert.ok(buffer.length > 500);

  var parsedSheets = await readXlsxSheets(buffer);
  assert.equal(parsedSheets.length, 2);
  assert.equal(parsedSheets[0].sheet, 'Entries');

  var parsed = spreadsheet.parseSpreadsheetRows(parsedSheets[0].data);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.validEntries.length, 2);
  assert.equal(parsed.validEntries[0].date, '2026-11-27');
  assert.equal(parsed.validEntries[0].counts.king_out, 4);
  assert.equal(parsed.validEntries[0].counts.twin_out, 3.5);
  assert.equal(parsed.validEntries[1].date, '2026-11-28');
  assert.equal(parsed.validEntries[1].counts.twin_linen, 2.5);
});

test('parseSpreadsheetRows handles Date cells, blank counts as zero, and rejects invalid dates or counts', function () {
  var rows = [
    ['Date', 'King-OUT', 'Twin-OUT', 'EXB'],
    [new Date(Date.UTC(2026, 10, 5)), 3, '', 1.5],
    ['2026/11/6', '2.5', null, 0]
  ];

  var res = spreadsheet.parseSpreadsheetRows(rows);
  assert.deepEqual(res.errors, []);
  assert.equal(res.validEntries.length, 2);
  assert.equal(res.validEntries[0].date, '2026-11-05');
  assert.equal(res.validEntries[0].counts.king_out, 3);
  assert.equal(res.validEntries[0].counts.twin_out, 0);
  assert.equal(res.validEntries[0].counts.exb, 1.5);
  assert.equal(res.validEntries[0].counts.st_out, 0);
  assert.equal(res.validEntries[1].date, '2026-11-06');
  assert.equal(res.validEntries[1].counts.king_out, 2.5);

  var badRows = [
    ['Date', 'King-OUT', 'EXB'],
    ['2026-02-30', 2, 1],
    ['2026-11-10', 1.3, 0],
    ['2026-11-11', 2, 0],
    ['2026-11-11', 3, 0]
  ];

  var badRes = spreadsheet.parseSpreadsheetRows(badRows);
  assert.equal(badRes.errors.length, 3);
  assert.match(badRes.errors[0], /Row 2/);
  assert.match(badRes.errors[1], /Row 3/);
  assert.match(badRes.errors[2], /Duplicate date 2026-11-11/);
});

test('exported CSV round-trips cleanly back through parseCsvText and parseSpreadsheetRows', function () {
  var entriesMap = {
    '2026-11-20': {
      date: '2026-11-20',
      counts: Object.assign(calc.createEmptyCounts(), { king_out: 3, twin_linen: 1.5, exb: 2 }),
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z'
    },
    '2026-11-19': {
      date: '2026-11-19',
      counts: Object.assign(calc.createEmptyCounts(), { st_out: 2, st_eco: 0.5 }),
      createdAt: '2026-11-19T10:00:00.000Z',
      updatedAt: '2026-11-19T10:00:00.000Z'
    }
  };

  var csv = '\uFEFF' + calc.exportEntriesToCsv(entriesMap, calc.DEFAULT_RATES);
  var rows = spreadsheet.parseCsvText(csv);
  var parsed = spreadsheet.parseSpreadsheetRows(rows);

  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.validEntries.length, 2);
  assert.equal(parsed.validEntries[0].date, '2026-11-20');
  assert.equal(parsed.validEntries[0].counts.twin_linen, 1.5);
  assert.equal(parsed.validEntries[1].date, '2026-11-19');
  assert.equal(parsed.validEntries[1].counts.st_eco, 0.5);
});

test('buildHourlySampleWorkbookSheets and hourly CSV round-trip cleanly through spreadsheet parser', async function () {
  var hourly = require('../public/js/hourly');
  var sheets = spreadsheet.buildHourlySampleWorkbookSheets('2026-11-28');
  assert.equal(sheets.length, 2);
  assert.equal(sheets[0].sheet, 'Hourly Entries');

  var buffer = await writeXlsxFile(sheets).toBuffer();
  var parsedSheets = await readXlsxSheets(buffer);
  var parsed = spreadsheet.parseHourlySpreadsheetRows(parsedSheets[0].data);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.validEntries.length, 2);
  assert.equal(parsed.validEntries[0].date, '2026-11-27');
  assert.equal(parsed.validEntries[0].startTime, '09:00');
  assert.equal(parsed.validEntries[0].endTime, '15:30');
  assert.equal(parsed.validEntries[0].breakMinutes, 30);

  var hourlyMap = {
    '2026-11-28': {
      date: '2026-11-28',
      startTime: '22:00',
      endTime: '06:30',
      breakMinutes: 45,
      overnight: true,
      note: 'Night floor clean',
      createdAt: '2026-11-28T06:30:00.000Z',
      updatedAt: '2026-11-28T06:30:00.000Z'
    }
  };

  var csv = '\uFEFF' + hourly.exportHourlyEntriesToCsv(hourlyMap, hourly.DEFAULT_HOURLY_SETTINGS);
  var csvRows = spreadsheet.parseCsvText(csv);
  var parsedCsv = spreadsheet.parseHourlySpreadsheetRows(csvRows);
  assert.deepEqual(parsedCsv.errors, []);
  assert.equal(parsedCsv.validEntries.length, 1);
  assert.equal(parsedCsv.validEntries[0].overnight, true);
  assert.equal(parsedCsv.validEntries[0].breakMinutes, 45);
  assert.equal(parsedCsv.validEntries[0].note, 'Night floor clean');

  var badRows = [
    ['Date', 'Start Time', 'End Time', 'Break (min)'],
    ['2026-11-10', '17:00', '09:00', 0]
  ];
  var badRes = spreadsheet.parseHourlySpreadsheetRows(badRows);
  assert.equal(badRes.errors.length, 1);
});

