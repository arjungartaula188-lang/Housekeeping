'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var calc = require('../public/js/calculations');
var storageService = require('../src/services/storage');
var frontendStorage = require('../public/js/storage');

function createTempDataPath() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hk-storage-test-'));
  return { dir: dir, filePath: path.join(dir, 'housekeeping.json') };
}

test('server storage initializes defaults, preserves createdAt on update, and leaves no temp files', async function () {
  var temp = createTempDataPath();
  try {
    var svc = storageService.createStorageService({ filePath: temp.filePath });
    var initial = await svc.getState();
    assert.equal(initial.schemaVersion, 1);
    assert.equal(initial.settings.fixNo, '76');
    assert.equal(initial.settings.ai.model, 'openai/gpt-4o-mini');

    var counts1 = Object.assign(calc.createEmptyCounts(), { king_out: 2, exb: 1 });
    var created = await svc.upsertEntry('2026-11-14', counts1);
    assert.equal(created.date, '2026-11-14');
    assert.equal(Object.keys(created.counts).length, 9);

    await new Promise(function (r) { setTimeout(r, 15); });
    var counts2 = Object.assign(calc.createEmptyCounts(), { king_out: 3.5 });
    var updated = await svc.upsertEntry('2026-11-14', counts2);
    assert.equal(updated.createdAt, created.createdAt);
    assert.notEqual(updated.updatedAt, created.updatedAt);
    assert.equal(updated.counts.king_out, 3.5);

    var files = fs.readdirSync(temp.dir);
    assert.deepEqual(files, ['housekeeping.json']);
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }
});

test('server storage serializes concurrent writes without lost updates', async function () {
  var temp = createTempDataPath();
  try {
    var svc = storageService.createStorageService({ filePath: temp.filePath });
    var promises = [];
    for (var day = 1; day <= 10; day += 1) {
      var dateStr = '2026-11-' + (day < 10 ? '0' + String(day) : String(day));
      var counts = Object.assign(calc.createEmptyCounts(), { king_out: day * 0.5 });
      promises.push(svc.upsertEntry(dateStr, counts));
    }
    await Promise.all(promises);

    var state = await svc.getState();
    assert.equal(Object.keys(state.entries).length, 10);
    assert.equal(state.entries['2026-11-10'].counts.king_out, 5);
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }
});

test('server storage refuses to overwrite corrupted JSON data', async function () {
  var temp = createTempDataPath();
  try {
    var corruptContent = '{ "schemaVersion": 1, broken json !!!';
    fs.writeFileSync(temp.filePath, corruptContent, 'utf8');
    var svc = storageService.createStorageService({ filePath: temp.filePath });

    await assert.rejects(
      function () { return svc.getState(); },
      function (err) {
        assert.equal(err.name, 'CorruptedStorageError');
        return true;
      }
    );

    assert.equal(fs.readFileSync(temp.filePath, 'utf8'), corruptContent);
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }
});

test('frontend runtime detection and Android localStorage adapter handle persistence, shift sync, and quota errors', async function () {
  var webEnv = frontendStorage.detectRuntimeEnvironment({});
  assert.equal(webEnv.mode, 'web');

  var syncedShifts = null;
  var mockBridge = {
    getPlatformInfo: function () { return JSON.stringify({ platform: 'android' }); },
    hasOpenRouterApiKey: function () { return false; },
    syncShiftSettings: function (json) {
      syncedShifts = JSON.parse(json);
      return JSON.stringify({ ok: true });
    }
  };
  var androidEnv = frontendStorage.detectRuntimeEnvironment({ HousekeepingNative: mockBridge });
  assert.equal(androidEnv.mode, 'android');

  var store = {};
  var mockLocalStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); }
  };

  var adapter = frontendStorage.createLocalStorageAdapter({
    localStorage: mockLocalStorage,
    nativeBridge: mockBridge
  });

  var boot = await adapter.bootstrap();
  assert.equal(boot.settings.fixNo, '76');

  var saved = await adapter.saveEntry('2026-11-14', Object.assign(calc.createEmptyCounts(), { twin_out: 1.5 }));
  assert.equal(saved.counts.twin_out, 1.5);

  await adapter.saveShifts({
    weekdays: [1, 3, 5],
    extraDates: ['2026-11-29'],
    notificationTime: '18:00',
    timezone: 'Asia/Tokyo'
  });
  assert.deepEqual(syncedShifts.weekdays, [1, 3, 5]);
  assert.deepEqual(syncedShifts.extraDates, ['2026-11-29']);

  var skipImport = await adapter.importEntries([
    { date: '2026-11-14', counts: Object.assign(calc.createEmptyCounts(), { king_out: 7 }) },
    { date: '2026-11-16', counts: Object.assign(calc.createEmptyCounts(), { exb: 2 }) }
  ], 'skip');
  assert.equal(skipImport.importedCount, 1);
  assert.equal(skipImport.skippedCount, 1);
  assert.equal(skipImport.entries['2026-11-14'].counts.twin_out, 1.5);
  assert.equal(skipImport.entries['2026-11-16'].counts.exb, 2);

  var overwriteImport = await adapter.importEntries([
    { date: '2026-11-14', counts: Object.assign(calc.createEmptyCounts(), { king_out: 7 }) }
  ], 'overwrite');
  assert.equal(overwriteImport.importedCount, 1);
  assert.equal(overwriteImport.entries['2026-11-14'].counts.king_out, 7);

  var restoredMerge = await adapter.restoreBackup({
    schemaVersion: 1,
    settings: {
      rates: calc.cloneDefaultRates(),
      fixNo: '888',
      shifts: {
        weekdays: [0, 6],
        extraDates: [],
        notificationTime: '17:30',
        timezone: 'Asia/Tokyo'
      },
      ai: { model: 'openai/gpt-4o-mini' }
    },
    entries: {
      '2026-11-20': {
        date: '2026-11-20',
        counts: Object.assign(calc.createEmptyCounts(), { st_linen: 2 }),
        createdAt: '2026-11-20T09:00:00.000Z',
        updatedAt: '2026-11-20T09:00:00.000Z'
      }
    }
  }, 'merge');
  assert.equal(restoredMerge.entries['2026-11-14'].counts.king_out, 7);
  assert.equal(restoredMerge.entries['2026-11-20'].counts.st_linen, 2);

  var restoredReplace = await adapter.restoreBackup({
    schemaVersion: 1,
    settings: {
      rates: calc.cloneDefaultRates(),
      fixNo: '888',
      shifts: {
        weekdays: [0, 6],
        extraDates: [],
        notificationTime: '17:30',
        timezone: 'Asia/Tokyo'
      },
      ai: { model: 'openai/gpt-4o-mini' }
    },
    entries: {
      '2026-11-20': {
        date: '2026-11-20',
        counts: Object.assign(calc.createEmptyCounts(), { st_linen: 2 }),
        createdAt: '2026-11-20T09:00:00.000Z',
        updatedAt: '2026-11-20T09:00:00.000Z'
      }
    }
  }, 'replace');
  assert.equal(restoredReplace.settings.fixNo, '888');
  assert.equal(Object.keys(restoredReplace.entries).length, 1);
  assert.deepEqual(syncedShifts.weekdays, [0, 6]);

  // QuotaExceededError must reject cleanly without reporting false success
  var quotaStorage = {
    getItem: mockLocalStorage.getItem,
    setItem: function () {
      var e = new Error('QuotaExceededError');
      e.name = 'QuotaExceededError';
      throw e;
    }
  };
  var failingAdapter = frontendStorage.createLocalStorageAdapter({
    localStorage: quotaStorage,
    nativeBridge: mockBridge
  });
  await assert.rejects(
    function () { return failingAdapter.saveEntry('2026-11-15', calc.createEmptyCounts()); },
    /quota exceeded/i
  );
});

test('storage maintains v1 backward compatibility and supports Android localStorage hourly CRUD & settings', async function () {
  var temp = createTempDataPath();
  try {
    // Write a legacy v1 file lacking settings.hourly and hourlyEntries
    var legacyDoc = {
      schemaVersion: 1,
      settings: {
        rates: calc.cloneDefaultRates(),
        fixNo: '76',
        shifts: {
          weekdays: [],
          extraDates: [],
          notificationTime: '18:00',
          timezone: 'Asia/Tokyo'
        },
        ai: { model: 'openai/gpt-4o-mini' }
      },
      entries: {}
    };
    fs.writeFileSync(temp.filePath, JSON.stringify(legacyDoc), 'utf8');
    var svc = storageService.createStorageService({ filePath: temp.filePath });
    var loaded = await svc.getState();
    assert.equal(loaded.settings.hourly.hourlyRate, 1200);
    assert.deepEqual(loaded.hourlyEntries, {});

    var savedHourly = await svc.upsertHourlyEntry('2026-11-22', {
      startTime: '09:00',
      endTime: '17:00',
      breakMinutes: 60,
      overnight: false,
      note: 'Server test'
    });
    assert.equal(savedHourly.note, 'Server test');
  } finally {
    fs.rmSync(temp.dir, { recursive: true, force: true });
  }

  var store = {};
  var mockLocalStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); }
  };
  var adapter = frontendStorage.createLocalStorageAdapter({ localStorage: mockLocalStorage });
  await adapter.bootstrap();

  var saved = await adapter.saveHourlyEntry('2026-11-24', {
    startTime: '08:30',
    endTime: '17:30',
    breakMinutes: 45,
    overnight: false,
    note: 'Android offline shift'
  });
  assert.equal(saved.breakMinutes, 45);

  var updatedSettings = await adapter.saveHourlySettings({
    hourlyRate: 1400,
    defaultBreakMinutes: 30,
    overtimeEnabled: false,
    overtimePercent: 125
  });
  assert.equal(updatedSettings.hourly.hourlyRate, 1400);
  assert.equal(updatedSettings.hourly.overtimeEnabled, false);

  var imported = await adapter.importHourlyEntries([
    { date: '2026-11-24', startTime: '09:00', endTime: '12:00', breakMinutes: 0, overnight: false, note: 'Skipped' },
    { date: '2026-11-25', startTime: '22:00', endTime: '05:00', breakMinutes: 30, overnight: true, note: 'Overnight' }
  ], 'skip');
  assert.equal(imported.importedCount, 1);
  assert.equal(imported.skippedCount, 1);
  assert.equal(imported.hourlyEntries['2026-11-24'].startTime, '08:30');
  assert.equal(imported.hourlyEntries['2026-11-25'].overnight, true);

  await adapter.deleteHourlyEntry('2026-11-25');
  var finalBoot = await adapter.bootstrap();
  assert.equal(Object.keys(finalBoot.hourlyEntries).length, 1);
});

