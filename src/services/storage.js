'use strict';

var fs = require('node:fs');
var path = require('node:path');
var calculations = require('../../public/js/calculations');
var hourly = require('../../public/js/hourly');
var validation = require('../validation');

function CorruptedStorageError(message, cause) {
  var err = new Error(message);
  err.name = 'CorruptedStorageError';
  err.statusCode = 500;
  err.cause = cause;
  return err;
}

function createDefaultData() {
  return {
    schemaVersion: 1,
    settings: {
      rates: calculations.cloneDefaultRates(),
      fixNo: '76',
      shifts: {
        weekdays: [],
        extraDates: [],
        notificationTime: '18:00',
        timezone: 'Asia/Tokyo'
      },
      ai: {
        model: 'openai/gpt-4o-mini'
      },
      hourly: hourly.cloneDefaultHourlySettings()
    },
    entries: {},
    hourlyEntries: {}
  };
}

function cloneData(data) {
  return JSON.parse(JSON.stringify(data));
}

function createStorageService(options) {
  var opts = options || {};
  var filePath = path.resolve(
    opts.filePath ||
    process.env.HOUSEKEEPING_DATA_FILE ||
    path.join(__dirname, '../../data/housekeeping.json')
  );

  var tempCounter = 0;
  var writeQueue = Promise.resolve();

  async function writeAtomic(data) {
    var validated = validation.validateStorageDocument(data);
    var dir = path.dirname(filePath);
    await fs.promises.mkdir(dir, { recursive: true });

    tempCounter += 1;
    var tmpPath = path.join(
      dir,
      '.' + path.basename(filePath) + '.' + String(process.pid) + '.' + String(tempCounter) + '.tmp'
    );
    var serialized = JSON.stringify(validated, null, 2) + '\n';

    var handle = null;
    try {
      handle = await fs.promises.open(tmpPath, 'w', 0o600);
      await handle.writeFile(serialized, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.promises.rename(tmpPath, filePath);
    } catch (err) {
      if (handle) {
        try {
          await handle.close();
        } catch (_) {
          // Ignore close cleanup failure
        }
      }
      try {
        await fs.promises.unlink(tmpPath);
      } catch (_) {
        // Ignore temp unlink failure
      }
      throw err;
    }

    return cloneData(validated);
  }

  async function readOrInitialize() {
    var raw;
    try {
      raw = await fs.promises.readFile(filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        var initial = createDefaultData();
        return writeAtomic(initial);
      }
      throw err;
    }

    if (!raw.trim()) {
      throw CorruptedStorageError('Storage file is empty and will not be overwritten automatically.');
    }

    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (parseErr) {
      throw CorruptedStorageError(
        'Storage file contains invalid JSON and will not be overwritten automatically.',
        parseErr
      );
    }

    try {
      return validation.validateStorageDocument(parsed);
    } catch (schemaErr) {
      throw CorruptedStorageError(
        'Storage file failed schema validation: ' + schemaErr.message,
        schemaErr
      );
    }
  }

  function enqueueMutation(mutatorFn) {
    var task = writeQueue.then(async function () {
      var current = await readOrInitialize();
      var outcome = await mutatorFn(current);
      var saved = await writeAtomic(outcome.nextData);
      return outcome.result !== undefined ? outcome.result : saved;
    });

    // Keep queue alive even if a single mutation rejects
    writeQueue = task.then(
      function () { return undefined; },
      function () { return undefined; }
    );

    return task;
  }

  async function getState() {
    await writeQueue;
    var data = await readOrInitialize();
    return cloneData(data);
  }

  async function listEntries() {
    var state = await getState();
    return Object.keys(state.entries)
      .sort(function (a, b) { return b.localeCompare(a); })
      .map(function (dateKey) { return state.entries[dateKey]; });
  }

  async function getEntry(date) {
    var validDate = validation.validateDate(date);
    var state = await getState();
    return state.entries[validDate] || null;
  }

  async function upsertEntry(date, counts) {
    var valid = validation.validateEntryPayload({ date: date, counts: counts });
    return enqueueMutation(function (current) {
      var existing = current.entries[valid.date];
      var nowIso = new Date().toISOString();
      var savedEntry = {
        date: valid.date,
        counts: valid.counts,
        createdAt: existing ? existing.createdAt : nowIso,
        updatedAt: nowIso
      };
      current.entries[valid.date] = savedEntry;
      return {
        nextData: current,
        result: cloneData(savedEntry)
      };
    });
  }

  async function importEntries(entriesList, mode) {
    var valid = validation.validateImportPayload({ entries: entriesList, mode: mode });
    return enqueueMutation(function (current) {
      var importedCount = 0;
      var skippedCount = 0;
      var nowIso = new Date().toISOString();

      for (var i = 0; i < valid.entries.length; i += 1) {
        var item = valid.entries[i];
        var existing = current.entries[item.date];
        if (existing && valid.mode === 'skip') {
          skippedCount += 1;
          continue;
        }
        current.entries[item.date] = {
          date: item.date,
          counts: item.counts,
          createdAt: existing ? existing.createdAt : nowIso,
          updatedAt: nowIso
        };
        importedCount += 1;
      }

      return {
        nextData: current,
        result: {
          importedCount: importedCount,
          skippedCount: skippedCount,
          entries: cloneData(current.entries)
        }
      };
    });
  }

  async function restoreBackup(snapshotData, mode) {
    var safeMode = mode === 'merge' ? 'merge' : 'replace';
    var validSnapshot;
    try {
      validSnapshot = validation.validateStorageDocument(snapshotData);
    } catch (err) {
      throw validation.ValidationError('Backup data is invalid: ' + (err && err.message ? err.message : 'invalid schema'));
    }

    return enqueueMutation(function (current) {
      if (safeMode === 'replace') {
        return {
          nextData: validSnapshot,
          result: cloneData(validSnapshot)
        };
      }

      var mergedEntries = cloneData(current.entries);
      var keys = Object.keys(validSnapshot.entries);
      for (var i = 0; i < keys.length; i += 1) {
        mergedEntries[keys[i]] = validSnapshot.entries[keys[i]];
      }
      current.entries = mergedEntries;

      var mergedHourly = cloneData(current.hourlyEntries || {});
      var hourlyKeys = Object.keys(validSnapshot.hourlyEntries || {});
      for (var h = 0; h < hourlyKeys.length; h += 1) {
        mergedHourly[hourlyKeys[h]] = validSnapshot.hourlyEntries[hourlyKeys[h]];
      }
      current.hourlyEntries = mergedHourly;

      return {
        nextData: current,
        result: cloneData(current)
      };
    });
  }

  async function deleteEntry(date) {
    var validDate = validation.validateDate(date);
    return enqueueMutation(function (current) {
      var existing = current.entries[validDate];
      if (!existing) {
        return {
          nextData: current,
          result: null
        };
      }
      delete current.entries[validDate];
      return {
        nextData: current,
        result: cloneData(existing)
      };
    });
  }

  async function getSettings() {
    var state = await getState();
    return cloneData(state.settings);
  }

  async function updateRates(rates) {
    var validRates = validation.validateRatesPayload(rates);
    return enqueueMutation(function (current) {
      current.settings.rates = validRates;
      return {
        nextData: current,
        result: cloneData(current.settings)
      };
    });
  }

  async function updateFixNo(fixNo) {
    var validFixNo = validation.validateFixNo(fixNo);
    return enqueueMutation(function (current) {
      current.settings.fixNo = validFixNo;
      return {
        nextData: current,
        result: cloneData(current.settings)
      };
    });
  }

  async function updateShifts(shiftsConfig) {
    var validShifts = validation.validateShiftsPayload(shiftsConfig);
    return enqueueMutation(function (current) {
      current.settings.shifts = validShifts;
      return {
        nextData: current,
        result: cloneData(current.settings)
      };
    });
  }

  async function updateAiSettings(aiConfig) {
    var validAi = validation.validateAiPayload(aiConfig);
    return enqueueMutation(function (current) {
      current.settings.ai = validAi;
      return {
        nextData: current,
        result: cloneData(current.settings)
      };
    });
  }

  async function listHourlyEntries() {
    var state = await getState();
    var map = state.hourlyEntries || {};
    return Object.keys(map)
      .sort(function (a, b) { return b.localeCompare(a); })
      .map(function (dateKey) { return map[dateKey]; });
  }

  async function getHourlyEntry(date) {
    var validDate = validation.validateDate(date);
    var state = await getState();
    var map = state.hourlyEntries || {};
    return map[validDate] || null;
  }

  async function upsertHourlyEntry(date, entryData) {
    var valid = validation.validateHourlyEntryPayload({ date: date, entry: entryData });
    return enqueueMutation(function (current) {
      if (!current.hourlyEntries) {
        current.hourlyEntries = {};
      }
      var existing = current.hourlyEntries[valid.date];
      var nowIso = new Date().toISOString();
      var savedEntry = {
        date: valid.date,
        startTime: valid.entry.startTime,
        endTime: valid.entry.endTime,
        breakMinutes: valid.entry.breakMinutes,
        overnight: valid.entry.overnight,
        note: valid.entry.note,
        createdAt: existing ? existing.createdAt : nowIso,
        updatedAt: nowIso
      };
      current.hourlyEntries[valid.date] = savedEntry;
      return {
        nextData: current,
        result: cloneData(savedEntry)
      };
    });
  }

  async function importHourlyEntries(entriesList, mode) {
    var valid = validation.validateHourlyImportPayload({ entries: entriesList, mode: mode });
    return enqueueMutation(function (current) {
      if (!current.hourlyEntries) {
        current.hourlyEntries = {};
      }
      var importedCount = 0;
      var skippedCount = 0;
      var nowIso = new Date().toISOString();

      for (var i = 0; i < valid.entries.length; i += 1) {
        var item = valid.entries[i];
        var existing = current.hourlyEntries[item.date];
        if (existing && valid.mode === 'skip') {
          skippedCount += 1;
          continue;
        }
        current.hourlyEntries[item.date] = {
          date: item.date,
          startTime: item.entry.startTime,
          endTime: item.entry.endTime,
          breakMinutes: item.entry.breakMinutes,
          overnight: item.entry.overnight,
          note: item.entry.note,
          createdAt: existing ? existing.createdAt : nowIso,
          updatedAt: nowIso
        };
        importedCount += 1;
      }

      return {
        nextData: current,
        result: {
          importedCount: importedCount,
          skippedCount: skippedCount,
          hourlyEntries: cloneData(current.hourlyEntries)
        }
      };
    });
  }

  async function deleteHourlyEntry(date) {
    var validDate = validation.validateDate(date);
    return enqueueMutation(function (current) {
      var map = current.hourlyEntries || {};
      var existing = map[validDate];
      if (!existing) {
        return {
          nextData: current,
          result: null
        };
      }
      delete map[validDate];
      current.hourlyEntries = map;
      return {
        nextData: current,
        result: cloneData(existing)
      };
    });
  }

  async function updateHourlySettings(hourlyConfig) {
    var validHourly = validation.validateHourlySettingsPayload(hourlyConfig);
    return enqueueMutation(function (current) {
      current.settings.hourly = validHourly;
      return {
        nextData: current,
        result: cloneData(current.settings)
      };
    });
  }

  return {
    filePath: filePath,
    getState: getState,
    listEntries: listEntries,
    getEntry: getEntry,
    upsertEntry: upsertEntry,
    importEntries: importEntries,
    restoreBackup: restoreBackup,
    deleteEntry: deleteEntry,
    listHourlyEntries: listHourlyEntries,
    getHourlyEntry: getHourlyEntry,
    upsertHourlyEntry: upsertHourlyEntry,
    importHourlyEntries: importHourlyEntries,
    deleteHourlyEntry: deleteHourlyEntry,
    getSettings: getSettings,
    updateRates: updateRates,
    updateFixNo: updateFixNo,
    updateShifts: updateShifts,
    updateAiSettings: updateAiSettings,
    updateHourlySettings: updateHourlySettings
  };
}

module.exports = {
  CorruptedStorageError: CorruptedStorageError,
  createDefaultData: createDefaultData,
  createStorageService: createStorageService
};
