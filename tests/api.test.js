'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var calc = require('../public/js/calculations');
var storageModule = require('../src/services/storage');
var openrouterModule = require('../src/services/openrouter');
var serverModule = require('../server');

async function startTestServer() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-api-test-'));
  var dataFile = path.join(dir, 'housekeeping.json');
  var storage = storageModule.createStorageService({ filePath: dataFile });
  var openrouter = openrouterModule.createOpenRouterService({
    apiKey: 'sk-or-secret-never-expose',
    fetchImpl: async function () {
      return {
        ok: true,
        status: 200,
        json: async function () {
          return {
            choices: [{
              message: {
                content: JSON.stringify({
                  fixNoFound: true,
                  counts: Object.assign(calc.createEmptyCounts(), { king_out: 1, exb: 0.5 }),
                  notes: 'Detected from test sheet'
                })
              }
            }]
          };
        }
      };
    }
  });

  var instance = serverModule.createApp({ storage: storage, openrouter: openrouter });
  var server = await new Promise(function (resolve) {
    var srv = instance.app.listen(0, '127.0.0.1', function () {
      resolve(srv);
    });
  });

  var addr = server.address();
  var baseUrl = 'http://127.0.0.1:' + String(addr.port);

  return {
    baseUrl: baseUrl,
    close: async function () {
      await new Promise(function (resolve) { server.close(resolve); });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('Express API supports full CRUD, validation, retroactive settings, photo analysis, and hides API key', async function () {
  var ctx = await startTestServer();
  try {
    var bootRes = await fetch(ctx.baseUrl + '/api/bootstrap');
    assert.equal(bootRes.status, 200);
    var bootText = await bootRes.text();
    assert.equal(bootText.indexOf('sk-or-secret-never-expose'), -1);
    var boot = JSON.parse(bootText);
    assert.equal(boot.aiConfigured, true);
    assert.equal(boot.settings.fixNo, '76');

    // Create two entries
    var countsNov10 = Object.assign(calc.createEmptyCounts(), { king_out: 2 });
    var countsNov14 = Object.assign(calc.createEmptyCounts(), { king_out: 2, twin_out: 1, king_twin_eco: 2, exb: 1 });

    var put1 = await fetch(ctx.baseUrl + '/api/entries/2026-11-10', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counts: countsNov10 })
    });
    assert.equal(put1.status, 200);
    var put1Data = await put1.json();

    var put2 = await fetch(ctx.baseUrl + '/api/entries/2026-11-14', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counts: countsNov14 })
    });
    assert.equal(put2.status, 200);

    // List entries sorted descending
    var listRes = await fetch(ctx.baseUrl + '/api/entries');
    var listData = await listRes.json();
    assert.equal(listData.entries.length, 2);
    assert.equal(listData.entries[0].date, '2026-11-14');
    assert.equal(listData.entries[1].date, '2026-11-10');

    // Update preserves createdAt
    var updatedCounts = Object.assign(calc.createEmptyCounts(), { king_out: 3.5 });
    var putUpdate = await fetch(ctx.baseUrl + '/api/entries/2026-11-10', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counts: updatedCounts })
    });
    var putUpdateData = await putUpdate.json();
    assert.equal(putUpdateData.entry.createdAt, put1Data.entry.createdAt);
    assert.equal(putUpdateData.entry.counts.king_out, 3.5);

    // Reject invalid inputs cleanly
    var badDate = await fetch(ctx.baseUrl + '/api/entries/2026-02-30', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counts: countsNov10 })
    });
    assert.equal(badDate.status, 400);

    var badCount = await fetch(ctx.baseUrl + '/api/entries/2026-11-15', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counts: Object.assign(calc.createEmptyCounts(), { king_out: 0.3 }) })
    });
    assert.equal(badCount.status, 400);

    // Update FIX No. preserving leading zeros
    var fixRes = await fetch(ctx.baseUrl + '/api/settings/fix-no', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fixNo: ' 007 ' })
    });
    assert.equal(fixRes.status, 200);
    var fixData = await fixRes.json();
    assert.equal(fixData.settings.fixNo, '007');

    // Update rates
    var newRates = Object.assign({}, calc.DEFAULT_RATES, { king_out: 1100 });
    var ratesRes = await fetch(ctx.baseUrl + '/api/settings/rates', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rates: newRates })
    });
    assert.equal(ratesRes.status, 200);

    // Update shifts
    var shiftsRes = await fetch(ctx.baseUrl + '/api/settings/shifts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shifts: {
          weekdays: [1, 3, 5],
          extraDates: ['2026-11-29'],
          notificationTime: '18:30',
          timezone: 'Asia/Tokyo'
        }
      })
    });
    assert.equal(shiftsRes.status, 200);

    // Analyze worksheet photo
    var photoRes = await fetch(ctx.baseUrl + '/api/photo/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: 'AAAA',
        mimeType: 'image/jpeg'
      })
    });
    assert.equal(photoRes.status, 200);
    var photoData = await photoRes.json();
    assert.equal(photoData.fixNo, '007');
    assert.equal(photoData.counts.king_out, 1);
    assert.equal(photoData.counts.exb, 0.5);

    // Bulk import entries (skip vs overwrite)
    var importNov21 = Object.assign(calc.createEmptyCounts(), { twin_out: 4 });
    var importNov14 = Object.assign(calc.createEmptyCounts(), { king_out: 9 });
    var skipImportRes = await fetch(ctx.baseUrl + '/api/entries/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'skip',
        entries: [
          { date: '2026-11-14', counts: importNov14 },
          { date: '2026-11-21', counts: importNov21 }
        ]
      })
    });
    assert.equal(skipImportRes.status, 200);
    var skipData = await skipImportRes.json();
    assert.equal(skipData.importedCount, 1);
    assert.equal(skipData.skippedCount, 1);
    assert.equal(skipData.entries['2026-11-14'].counts.king_out, 2);
    assert.equal(skipData.entries['2026-11-21'].counts.twin_out, 4);

    var overwriteImportRes = await fetch(ctx.baseUrl + '/api/entries/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'overwrite',
        entries: [
          { date: '2026-11-14', counts: importNov14 }
        ]
      })
    });
    assert.equal(overwriteImportRes.status, 200);
    var overwriteData = await overwriteImportRes.json();
    assert.equal(overwriteData.importedCount, 1);
    assert.equal(overwriteData.entries['2026-11-14'].counts.king_out, 9);

    var badImportRes = await fetch(ctx.baseUrl + '/api/entries/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'overwrite',
        entries: [
          { date: '2026-11-22', counts: Object.assign(calc.createEmptyCounts(), { king_out: 0.25 }) }
        ]
      })
    });
    assert.equal(badImportRes.status, 400);

    // Bulk restore backup (merge vs replace)
    var backupDoc = {
      schemaVersion: 1,
      settings: {
        rates: Object.assign({}, calc.DEFAULT_RATES, { king_out: 1200 }),
        fixNo: '099',
        shifts: {
          weekdays: [2, 4],
          extraDates: ['2026-11-30'],
          notificationTime: '19:00',
          timezone: 'Asia/Tokyo'
        },
        ai: { model: 'openai/gpt-4o-mini' }
      },
      entries: {
        '2026-11-25': {
          date: '2026-11-25',
          counts: Object.assign(calc.createEmptyCounts(), { st_out: 2 }),
          createdAt: '2026-11-25T10:00:00.000Z',
          updatedAt: '2026-11-25T10:00:00.000Z'
        }
      }
    };

    var mergeRestoreRes = await fetch(ctx.baseUrl + '/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'merge', data: backupDoc })
    });
    assert.equal(mergeRestoreRes.status, 200);
    var mergeRestoreData = await mergeRestoreRes.json();
    assert.equal(mergeRestoreData.settings.fixNo, '007');
    assert.equal(Boolean(mergeRestoreData.entries['2026-11-25']), true);
    assert.equal(Boolean(mergeRestoreData.entries['2026-11-14']), true);

    var replaceRestoreRes = await fetch(ctx.baseUrl + '/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'replace', data: backupDoc })
    });
    assert.equal(replaceRestoreRes.status, 200);
    var replaceRestoreData = await replaceRestoreRes.json();
    assert.equal(replaceRestoreData.settings.fixNo, '099');
    assert.equal(Object.keys(replaceRestoreData.entries).length, 1);
    assert.equal(replaceRestoreData.entries['2026-11-25'].counts.st_out, 2);

    var badRestoreRes = await fetch(ctx.baseUrl + '/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'replace', data: { bad: true } })
    });
    assert.equal(badRestoreRes.status, 400);

    // Delete entry
    var delRes = await fetch(ctx.baseUrl + '/api/entries/2026-11-25', { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    var getDeleted = await fetch(ctx.baseUrl + '/api/entries/2026-11-25');
    assert.equal(getDeleted.status, 404);
  } finally {
    await ctx.close();
  }
});

test('Express API supports Hourly System CRUD, bulk import, wage settings, and backup persistence', async function () {
  var ctx = await startTestServer();
  try {
    var bootRes = await fetch(ctx.baseUrl + '/api/bootstrap');
    assert.equal(bootRes.status, 200);
    var boot = await bootRes.json();
    assert.equal(boot.settings.hourly.hourlyRate, 1200);
    assert.deepEqual(boot.hourlyEntries, {});

    // Create hourly shift via PUT
    var putHourly = await fetch(ctx.baseUrl + '/api/hourly-entries/2026-11-14', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startTime: '09:00',
        endTime: '18:30',
        breakMinutes: 30,
        overnight: false,
        note: 'Deep clean floor 3'
      })
    });
    assert.equal(putHourly.status, 200);
    var putHourlyData = await putHourly.json();
    assert.equal(putHourlyData.entry.date, '2026-11-14');
    assert.equal(putHourlyData.entry.breakMinutes, 30);

    // Invalid hourly entry rejected
    var badHourly = await fetch(ctx.baseUrl + '/api/hourly-entries/2026-11-15', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startTime: '18:00',
        endTime: '09:00',
        breakMinutes: 0,
        overnight: false
      })
    });
    assert.equal(badHourly.status, 400);

    // Update hourly settings
    var putSettings = await fetch(ctx.baseUrl + '/api/settings/hourly', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hourly: {
          hourlyRate: 1350,
          defaultBreakMinutes: 45,
          overtimeEnabled: true,
          overtimePercent: 130
        }
      })
    });
    assert.equal(putSettings.status, 200);
    var settingsData = await putSettings.json();
    assert.equal(settingsData.settings.hourly.hourlyRate, 1350);
    assert.equal(settingsData.settings.hourly.overtimePercent, 130);

    // Bulk import skip vs overwrite
    var skipImport = await fetch(ctx.baseUrl + '/api/hourly-entries/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'skip',
        entries: [
          { date: '2026-11-14', startTime: '10:00', endTime: '14:00', breakMinutes: 0, overnight: false, note: 'Ignored' },
          { date: '2026-11-18', startTime: '22:00', endTime: '06:00', breakMinutes: 30, overnight: true, note: 'Night shift' }
        ]
      })
    });
    assert.equal(skipImport.status, 200);
    var skipJson = await skipImport.json();
    assert.equal(skipJson.importedCount, 1);
    assert.equal(skipJson.skippedCount, 1);
    assert.equal(skipJson.hourlyEntries['2026-11-14'].startTime, '09:00');
    assert.equal(skipJson.hourlyEntries['2026-11-18'].overnight, true);

    // Delete hourly entry
    var delRes = await fetch(ctx.baseUrl + '/api/hourly-entries/2026-11-18', { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    var listRes = await fetch(ctx.baseUrl + '/api/hourly-entries');
    var listJson = await listRes.json();
    assert.equal(listJson.entries.length, 1);
  } finally {
    await ctx.close();
  }
});

