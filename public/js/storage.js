(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./calculations'),
      require('./shifts'),
      require('./hourly')
    );
  } else {
    root.HKStorage = factory(root.HKCalculations, root.HKShifts, root.HKHourly);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (calculations, shifts, hourly) {
  'use strict';

  var LOCAL_STORAGE_KEY = 'housekeeping_points_data_v1';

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

  function cloneData(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function detectRuntimeEnvironment(win) {
    var target = win || (typeof window !== 'undefined' ? window : null);
    if (!target || typeof target.HousekeepingNative !== 'object' || target.HousekeepingNative === null) {
      return { mode: 'web', nativeBridge: null, platformInfo: null };
    }

    var bridge = target.HousekeepingNative;
    if (typeof bridge.getPlatformInfo !== 'function') {
      return { mode: 'web', nativeBridge: null, platformInfo: null };
    }

    try {
      var infoRaw = bridge.getPlatformInfo();
      var info = typeof infoRaw === 'string' ? JSON.parse(infoRaw) : infoRaw;
      if (info && info.platform === 'android') {
        return { mode: 'android', nativeBridge: bridge, platformInfo: info };
      }
    } catch (_) {
      // Fall back to web mode if bridge capability check fails
    }

    return { mode: 'web', nativeBridge: null, platformInfo: null };
  }

  function validatePersistedDocument(doc) {
    if (!isPlainObject(doc) || doc.schemaVersion !== 1 || !isPlainObject(doc.settings) || !isPlainObject(doc.entries)) {
      throw new Error('Stored housekeeping data is corrupted or has an unsupported format.');
    }

    var rates = calculations.normalizeRates(doc.settings.rates);
    var fixNo = typeof doc.settings.fixNo === 'string' ? doc.settings.fixNo.trim() : '';
    if (!/^\d{1,20}$/.test(fixNo)) {
      throw new Error('Stored FIX No. is invalid.');
    }

    var normalizedShifts = shifts.normalizeShiftsConfig(doc.settings.shifts);
    var model = doc.settings.ai && typeof doc.settings.ai.model === 'string'
      ? doc.settings.ai.model.trim()
      : 'openai/gpt-4o-mini';
    if (!model) {
      model = 'openai/gpt-4o-mini';
    }
    var hourlySettings = doc.settings.hourly !== undefined
      ? hourly.normalizeHourlySettings(doc.settings.hourly)
      : hourly.cloneDefaultHourlySettings();

    var validatedEntries = {};
    var dateKeys = Object.keys(doc.entries);
    for (var i = 0; i < dateKeys.length; i += 1) {
      var dateKey = dateKeys[i];
      if (!shifts.isValidDateStr(dateKey)) {
        throw new Error('Stored entry has invalid date key: ' + dateKey);
      }
      var entry = doc.entries[dateKey];
      if (!isPlainObject(entry) || entry.date !== dateKey || !isPlainObject(entry.counts)) {
        throw new Error('Stored entry for ' + dateKey + ' is malformed.');
      }
      var counts = {};
      for (var r = 0; r < calculations.ROOM_TYPES.length; r += 1) {
        var id = calculations.ROOM_TYPES[r].id;
        var parsed = calculations.parseRoomCount(
          Object.prototype.hasOwnProperty.call(entry.counts, id) ? entry.counts[id] : 0
        );
        if (!parsed.valid) {
          throw new Error('Stored count for ' + dateKey + ' (' + id + ') is invalid.');
        }
        counts[id] = parsed.value;
      }
      validatedEntries[dateKey] = {
        date: dateKey,
        counts: counts,
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString()
      };
    }

    var validatedHourlyEntries = {};
    if (doc.hourlyEntries !== undefined) {
      if (!isPlainObject(doc.hourlyEntries)) {
        throw new Error('Stored hourly entries object is malformed.');
      }
      var hourlyKeys = Object.keys(doc.hourlyEntries);
      for (var h = 0; h < hourlyKeys.length; h += 1) {
        var hDate = hourlyKeys[h];
        if (!shifts.isValidDateStr(hDate)) {
          throw new Error('Stored hourly entry has invalid date key: ' + hDate);
        }
        var hEntry = doc.hourlyEntries[hDate];
        if (!isPlainObject(hEntry) || hEntry.date !== hDate) {
          throw new Error('Stored hourly entry for ' + hDate + ' is malformed.');
        }
        var parsedHourly = hourly.parseHourlyEntry(hEntry);
        if (!parsedHourly.valid) {
          throw new Error('Stored hourly entry for ' + hDate + ': ' + parsedHourly.error);
        }
        validatedHourlyEntries[hDate] = {
          date: hDate,
          startTime: parsedHourly.entry.startTime,
          endTime: parsedHourly.entry.endTime,
          breakMinutes: parsedHourly.entry.breakMinutes,
          overnight: parsedHourly.entry.overnight,
          note: parsedHourly.entry.note,
          createdAt: typeof hEntry.createdAt === 'string' ? hEntry.createdAt : new Date().toISOString(),
          updatedAt: typeof hEntry.updatedAt === 'string' ? hEntry.updatedAt : new Date().toISOString()
        };
      }
    }

    return {
      schemaVersion: 1,
      settings: {
        rates: rates,
        fixNo: fixNo,
        shifts: normalizedShifts,
        ai: { model: model },
        hourly: hourlySettings
      },
      entries: validatedEntries,
      hourlyEntries: validatedHourlyEntries
    };
  }

  function createLocalStorageAdapter(options) {
    var opts = options || {};
    var ls = opts.localStorage || (typeof window !== 'undefined' ? window.localStorage : null);
    var nativeBridge = opts.nativeBridge || null;
    var storageKey = opts.storageKey || LOCAL_STORAGE_KEY;

    function readDocument() {
      if (!ls) {
        throw new Error('Local storage is unavailable in this environment.');
      }
      var raw;
      try {
        raw = ls.getItem(storageKey);
      } catch (err) {
        throw new Error('Could not read local storage: ' + (err && err.message ? err.message : 'access denied'));
      }

      if (raw === null) {
        var initial = createDefaultData();
        writeDocument(initial);
        return initial;
      }

      if (!raw.trim()) {
        throw new Error('Stored housekeeping data is empty and will not be overwritten automatically.');
      }

      var parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        throw new Error('Stored housekeeping data contains corrupted JSON and will not be overwritten automatically.');
      }

      return validatePersistedDocument(parsed);
    }

    function writeDocument(doc) {
      if (!ls) {
        throw new Error('Local storage is unavailable in this environment.');
      }
      var validated = validatePersistedDocument(doc);
      var serialized = JSON.stringify(validated);
      try {
        ls.setItem(storageKey, serialized);
      } catch (err) {
        var isQuota = err && (
          err.name === 'QuotaExceededError' ||
          err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
          err.code === 22 ||
          err.code === 1014
        );
        if (isQuota) {
          throw new Error('Device storage is full (quota exceeded). Entry was not saved.');
        }
        throw new Error('Failed to save data to local storage: ' + (err && err.message ? err.message : 'unknown error'));
      }
      return cloneData(validated);
    }

    function syncShiftsToNative(shiftsConfig) {
      if (nativeBridge && typeof nativeBridge.syncShiftSettings === 'function') {
        try {
          var resRaw = nativeBridge.syncShiftSettings(JSON.stringify(shiftsConfig));
          if (typeof resRaw === 'string' && resRaw) {
            var res = JSON.parse(resRaw);
            if (res && res.ok === false && res.error) {
              return { ok: false, error: res.error };
            }
          }
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : 'Failed to schedule native shift alarm.' };
        }
      }
      return { ok: true };
    }

    function hasOpenRouterApiKey() {
      if (nativeBridge && typeof nativeBridge.hasOpenRouterApiKey === 'function') {
        try {
          return Boolean(nativeBridge.hasOpenRouterApiKey());
        } catch (_) {
          return false;
        }
      }
      return false;
    }

    return {
      mode: 'android',
      bootstrap: async function () {
        var doc = readDocument();
        syncShiftsToNative(doc.settings.shifts);
        return {
          schemaVersion: doc.schemaVersion,
          settings: doc.settings,
          entries: doc.entries,
          hourlyEntries: doc.hourlyEntries || {},
          aiConfigured: hasOpenRouterApiKey()
        };
      },
      saveEntry: async function (date, counts) {
        if (!shifts.isValidDateStr(date)) {
          throw new Error('Invalid date format. Expected YYYY-MM-DD.');
        }
        var doc = readDocument();
        var cleanCounts = {};
        for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
          var room = calculations.ROOM_TYPES[i];
          var parsed = calculations.parseRoomCount(
            counts && Object.prototype.hasOwnProperty.call(counts, room.id) ? counts[room.id] : 0
          );
          if (!parsed.valid) {
            throw new Error(room.label + ': ' + parsed.error);
          }
          cleanCounts[room.id] = parsed.value;
        }
        var existing = doc.entries[date];
        var nowIso = new Date().toISOString();
        var entry = {
          date: date,
          counts: cleanCounts,
          createdAt: existing ? existing.createdAt : nowIso,
          updatedAt: nowIso
        };
        doc.entries[date] = entry;
        writeDocument(doc);
        return cloneData(entry);
      },
      deleteEntry: async function (date) {
        if (!shifts.isValidDateStr(date)) {
          throw new Error('Invalid date format.');
        }
        var doc = readDocument();
        var existing = doc.entries[date];
        if (!existing) {
          throw new Error('Entry not found for ' + date + '.');
        }
        delete doc.entries[date];
        writeDocument(doc);
        return cloneData(existing);
      },
      importEntries: async function (entriesList, mode) {
        var safeMode = mode === 'skip' ? 'skip' : 'overwrite';
        if (!Array.isArray(entriesList) || entriesList.length === 0) {
          throw new Error('No entries provided to import.');
        }
        if (entriesList.length > 2000) {
          throw new Error('Import exceeds maximum limit of 2000 entries.');
        }
        var doc = readDocument();
        var importedCount = 0;
        var skippedCount = 0;
        var nowIso = new Date().toISOString();

        for (var i = 0; i < entriesList.length; i += 1) {
          var rawItem = entriesList[i];
          if (!rawItem || !shifts.isValidDateStr(rawItem.date)) {
            throw new Error('Invalid date in import row: ' + String(rawItem && rawItem.date));
          }
          if (doc.entries[rawItem.date] && safeMode === 'skip') {
            skippedCount += 1;
            continue;
          }
          var cleanCounts = {};
          for (var r = 0; r < calculations.ROOM_TYPES.length; r += 1) {
            var room = calculations.ROOM_TYPES[r];
            var parsed = calculations.parseRoomCount(
              rawItem.counts && Object.prototype.hasOwnProperty.call(rawItem.counts, room.id)
                ? rawItem.counts[room.id]
                : 0
            );
            if (!parsed.valid) {
              throw new Error(room.label + ': ' + parsed.error);
            }
            cleanCounts[room.id] = parsed.value;
          }
          var existing = doc.entries[rawItem.date];
          doc.entries[rawItem.date] = {
            date: rawItem.date,
            counts: cleanCounts,
            createdAt: existing ? existing.createdAt : nowIso,
            updatedAt: nowIso
          };
          importedCount += 1;
        }

        var saved = writeDocument(doc);
        return {
          importedCount: importedCount,
          skippedCount: skippedCount,
          entries: saved.entries
        };
      },
      restoreBackup: async function (snapshotData, mode) {
        var safeMode = mode === 'merge' ? 'merge' : 'replace';
        var validSnapshot = validatePersistedDocument(snapshotData);
        var doc = readDocument();

        if (safeMode === 'replace') {
          doc = validSnapshot;
        } else {
          var keys = Object.keys(validSnapshot.entries);
          for (var i = 0; i < keys.length; i += 1) {
            doc.entries[keys[i]] = validSnapshot.entries[keys[i]];
          }
          if (!doc.hourlyEntries) {
            doc.hourlyEntries = {};
          }
          var hourlyKeys = Object.keys(validSnapshot.hourlyEntries || {});
          for (var h = 0; h < hourlyKeys.length; h += 1) {
            doc.hourlyEntries[hourlyKeys[h]] = validSnapshot.hourlyEntries[hourlyKeys[h]];
          }
        }

        var saved = writeDocument(doc);
        var nativeRes = syncShiftsToNative(saved.settings.shifts);
        return {
          schemaVersion: saved.schemaVersion,
          settings: saved.settings,
          entries: saved.entries,
          hourlyEntries: saved.hourlyEntries || {},
          nativeSyncWarning: nativeRes.ok ? null : nativeRes.error
        };
      },
      saveHourlyEntry: async function (date, entryData) {
        if (!shifts.isValidDateStr(date)) {
          throw new Error('Invalid date format. Expected YYYY-MM-DD.');
        }
        var parsed = hourly.parseHourlyEntry(entryData);
        if (!parsed.valid) {
          throw new Error(parsed.error);
        }
        var doc = readDocument();
        if (!doc.hourlyEntries) {
          doc.hourlyEntries = {};
        }
        var existing = doc.hourlyEntries[date];
        var nowIso = new Date().toISOString();
        var savedEntry = {
          date: date,
          startTime: parsed.entry.startTime,
          endTime: parsed.entry.endTime,
          breakMinutes: parsed.entry.breakMinutes,
          overnight: parsed.entry.overnight,
          note: parsed.entry.note,
          createdAt: existing ? existing.createdAt : nowIso,
          updatedAt: nowIso
        };
        doc.hourlyEntries[date] = savedEntry;
        writeDocument(doc);
        return cloneData(savedEntry);
      },
      deleteHourlyEntry: async function (date) {
        if (!shifts.isValidDateStr(date)) {
          throw new Error('Invalid date format.');
        }
        var doc = readDocument();
        var map = doc.hourlyEntries || {};
        var existing = map[date];
        if (!existing) {
          throw new Error('Hourly entry not found for ' + date + '.');
        }
        delete map[date];
        doc.hourlyEntries = map;
        writeDocument(doc);
        return cloneData(existing);
      },
      importHourlyEntries: async function (entriesList, mode) {
        var safeMode = mode === 'skip' ? 'skip' : 'overwrite';
        if (!Array.isArray(entriesList) || entriesList.length === 0) {
          throw new Error('No hourly entries provided to import.');
        }
        if (entriesList.length > 2000) {
          throw new Error('Import exceeds maximum limit of 2000 entries.');
        }
        var doc = readDocument();
        if (!doc.hourlyEntries) {
          doc.hourlyEntries = {};
        }
        var importedCount = 0;
        var skippedCount = 0;
        var nowIso = new Date().toISOString();

        for (var i = 0; i < entriesList.length; i += 1) {
          var rawItem = entriesList[i];
          if (!rawItem || !shifts.isValidDateStr(rawItem.date)) {
            throw new Error('Invalid date in import row: ' + String(rawItem && rawItem.date));
          }
          if (doc.hourlyEntries[rawItem.date] && safeMode === 'skip') {
            skippedCount += 1;
            continue;
          }
          var parsed = hourly.parseHourlyEntry(rawItem.entry || rawItem);
          if (!parsed.valid) {
            throw new Error(rawItem.date + ': ' + parsed.error);
          }
          var existing = doc.hourlyEntries[rawItem.date];
          doc.hourlyEntries[rawItem.date] = {
            date: rawItem.date,
            startTime: parsed.entry.startTime,
            endTime: parsed.entry.endTime,
            breakMinutes: parsed.entry.breakMinutes,
            overnight: parsed.entry.overnight,
            note: parsed.entry.note,
            createdAt: existing ? existing.createdAt : nowIso,
            updatedAt: nowIso
          };
          importedCount += 1;
        }

        var saved = writeDocument(doc);
        return {
          importedCount: importedCount,
          skippedCount: skippedCount,
          hourlyEntries: saved.hourlyEntries || {}
        };
      },
      saveHourlySettings: async function (hourlyConfig) {
        var doc = readDocument();
        doc.settings.hourly = hourly.normalizeHourlySettings(hourlyConfig);
        var saved = writeDocument(doc);
        return saved.settings;
      },
      saveRates: async function (rates) {
        var doc = readDocument();
        doc.settings.rates = calculations.normalizeRates(rates);
        var saved = writeDocument(doc);
        return saved.settings;
      },
      saveFixNo: async function (fixNo) {
        var trimmed = typeof fixNo === 'string' ? fixNo.trim() : '';
        if (!/^\d{1,20}$/.test(trimmed)) {
          throw new Error('FIX No. must be a non-empty numeric identifier.');
        }
        var doc = readDocument();
        doc.settings.fixNo = trimmed;
        var saved = writeDocument(doc);
        return saved.settings;
      },
      saveShifts: async function (shiftsConfig) {
        var doc = readDocument();
        var normalized = shifts.normalizeShiftsConfig(shiftsConfig);
        doc.settings.shifts = normalized;
        var saved = writeDocument(doc);
        var nativeRes = syncShiftsToNative(normalized);
        return {
          settings: saved.settings,
          nativeSyncWarning: nativeRes.ok ? null : nativeRes.error
        };
      },
      saveAiSettings: async function (aiConfig) {
        var model = aiConfig && typeof aiConfig.model === 'string' ? aiConfig.model.trim() : '';
        if (model.length < 2 || model.length > 120 || !/^[a-zA-Z0-9._:/-]+$/.test(model)) {
          throw new Error('Enter a valid OpenRouter model identifier (e.g., openai/gpt-4o-mini).');
        }
        var doc = readDocument();
        doc.settings.ai = { model: model };
        var saved = writeDocument(doc);
        return {
          settings: saved.settings,
          aiConfigured: hasOpenRouterApiKey()
        };
      },
      setOpenRouterApiKey: async function (apiKey) {
        if (!nativeBridge || typeof nativeBridge.setOpenRouterApiKey !== 'function') {
          throw new Error('Native API key storage is unavailable.');
        }
        var trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
        if (!trimmed) {
          throw new Error('API key cannot be empty.');
        }
        var ok = nativeBridge.setOpenRouterApiKey(trimmed);
        if (!ok) {
          throw new Error('Failed to save API key securely.');
        }
        return { aiConfigured: hasOpenRouterApiKey() };
      },
      clearOpenRouterApiKey: async function () {
        if (nativeBridge && typeof nativeBridge.clearOpenRouterApiKey === 'function') {
          nativeBridge.clearOpenRouterApiKey();
        }
        return { aiConfigured: hasOpenRouterApiKey() };
      },
      getNotificationStatus: function () {
        if (nativeBridge && typeof nativeBridge.getNotificationStatus === 'function') {
          try {
            return JSON.parse(nativeBridge.getNotificationStatus());
          } catch (_) {
            return null;
          }
        }
        return null;
      },
      requestNotificationPermission: function () {
        if (nativeBridge && typeof nativeBridge.requestNotificationPermission === 'function') {
          nativeBridge.requestNotificationPermission();
        }
      },
      openExactAlarmSettings: function () {
        if (nativeBridge && typeof nativeBridge.openExactAlarmSettings === 'function') {
          nativeBridge.openExactAlarmSettings();
        }
      }
    };
  }

  function createWebAdapter(options) {
    var opts = options || {};
    var fetchFn = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);

    async function requestJson(url, reqOpts) {
      if (!fetchFn) {
        throw new Error('Fetch API is not available.');
      }
      var res = await fetchFn(url, Object.assign({
        headers: { 'Content-Type': 'application/json' }
      }, reqOpts || {}));

      var payload = null;
      try {
        payload = await res.json();
      } catch (_) {
        payload = null;
      }

      if (!res.ok) {
        var msg = payload && payload.error ? payload.error : ('Request failed (' + String(res.status) + ').');
        throw new Error(msg);
      }
      return payload;
    }

    return {
      mode: 'web',
      bootstrap: async function () {
        return requestJson('/api/bootstrap', { method: 'GET' });
      },
      saveEntry: async function (date, counts) {
        var data = await requestJson('/api/entries/' + encodeURIComponent(date), {
          method: 'PUT',
          body: JSON.stringify({ counts: counts })
        });
        return data.entry;
      },
      deleteEntry: async function (date) {
        var data = await requestJson('/api/entries/' + encodeURIComponent(date), {
          method: 'DELETE'
        });
        return data.deleted;
      },
      importEntries: async function (entriesList, mode) {
        return requestJson('/api/entries/import', {
          method: 'POST',
          body: JSON.stringify({
            entries: entriesList,
            mode: mode === 'skip' ? 'skip' : 'overwrite'
          })
        });
      },
      restoreBackup: async function (snapshotData, mode) {
        var safeMode = mode === 'merge' ? 'merge' : 'replace';
        var res = await requestJson('/api/backup/restore', {
          method: 'POST',
          body: JSON.stringify({
            mode: safeMode,
            data: snapshotData
          })
        });
        return Object.assign({}, res, { nativeSyncWarning: null });
      },
      saveHourlyEntry: async function (date, entryData) {
        var data = await requestJson('/api/hourly-entries/' + encodeURIComponent(date), {
          method: 'PUT',
          body: JSON.stringify(entryData)
        });
        return data.entry;
      },
      deleteHourlyEntry: async function (date) {
        var data = await requestJson('/api/hourly-entries/' + encodeURIComponent(date), {
          method: 'DELETE'
        });
        return data.deleted;
      },
      importHourlyEntries: async function (entriesList, mode) {
        return requestJson('/api/hourly-entries/import', {
          method: 'POST',
          body: JSON.stringify({
            entries: entriesList,
            mode: mode === 'skip' ? 'skip' : 'overwrite'
          })
        });
      },
      saveHourlySettings: async function (hourlyConfig) {
        var data = await requestJson('/api/settings/hourly', {
          method: 'PUT',
          body: JSON.stringify({ hourly: hourlyConfig })
        });
        return data.settings;
      },
      saveRates: async function (rates) {
        var data = await requestJson('/api/settings/rates', {
          method: 'PUT',
          body: JSON.stringify({ rates: rates })
        });
        return data.settings;
      },
      saveFixNo: async function (fixNo) {
        var data = await requestJson('/api/settings/fix-no', {
          method: 'PUT',
          body: JSON.stringify({ fixNo: fixNo })
        });
        return data.settings;
      },
      saveShifts: async function (shiftsConfig) {
        var data = await requestJson('/api/settings/shifts', {
          method: 'PUT',
          body: JSON.stringify({ shifts: shiftsConfig })
        });
        return { settings: data.settings, nativeSyncWarning: null };
      },
      saveAiSettings: async function (aiConfig) {
        return requestJson('/api/settings/ai', {
          method: 'PUT',
          body: JSON.stringify({ ai: aiConfig })
        });
      },
      getNotificationStatus: function () {
        return null;
      }
    };
  }

  function createStorageAdapter(options) {
    var env = detectRuntimeEnvironment(options && options.window);
    if (env.mode === 'android') {
      return createLocalStorageAdapter(Object.assign({}, options, {
        nativeBridge: env.nativeBridge
      }));
    }
    return createWebAdapter(options);
  }

  return {
    LOCAL_STORAGE_KEY: LOCAL_STORAGE_KEY,
    createDefaultData: createDefaultData,
    detectRuntimeEnvironment: detectRuntimeEnvironment,
    validatePersistedDocument: validatePersistedDocument,
    createLocalStorageAdapter: createLocalStorageAdapter,
    createWebAdapter: createWebAdapter,
    createStorageAdapter: createStorageAdapter
  };
}));
