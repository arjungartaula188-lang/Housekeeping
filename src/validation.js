'use strict';

var calculations = require('../public/js/calculations');
var shifts = require('../public/js/shifts');
var hourly = require('../public/js/hourly');

var ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp'
]);

var MAX_IMAGE_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB binary

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function ValidationError(message, details) {
  var err = new Error(message);
  err.name = 'ValidationError';
  err.statusCode = 400;
  if (details) {
    err.details = details;
  }
  return err;
}

function validateCounts(counts) {
  if (!isPlainObject(counts)) {
    throw ValidationError('counts must be a JSON object.');
  }

  var keys = Object.keys(counts);
  for (var k = 0; k < keys.length; k += 1) {
    if (calculations.ROOM_IDS.indexOf(keys[k]) === -1) {
      throw ValidationError('Unknown room type ID: ' + keys[k]);
    }
  }

  var normalized = {};
  for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
    var room = calculations.ROOM_TYPES[i];
    if (!Object.prototype.hasOwnProperty.call(counts, room.id)) {
      throw ValidationError('Missing room count for ' + room.label + ' (' + room.id + ').');
    }
    var parsed = calculations.parseRoomCount(counts[room.id]);
    if (!parsed.valid) {
      throw ValidationError(room.label + ': ' + parsed.error);
    }
    normalized[room.id] = parsed.value;
  }

  return normalized;
}

function validateDate(dateStr) {
  if (typeof dateStr !== 'string' || !shifts.isValidDateStr(dateStr.trim())) {
    throw ValidationError('date must be a valid calendar date in YYYY-MM-DD format.');
  }
  return dateStr.trim();
}

function validateEntryPayload(payload, overrideDate) {
  if (!isPlainObject(payload)) {
    throw ValidationError('Request body must be a JSON object.');
  }
  var dateInput = overrideDate !== undefined ? overrideDate : payload.date;
  var date = validateDate(dateInput);
  var counts = validateCounts(payload.counts);
  return { date: date, counts: counts };
}

function validateImportPayload(body) {
  if (!isPlainObject(body)) {
    throw ValidationError('Import request body must be a JSON object.');
  }
  var mode = body.mode !== undefined ? body.mode : 'overwrite';
  if (mode !== 'overwrite' && mode !== 'skip') {
    throw ValidationError('Import mode must be "overwrite" or "skip".');
  }
  if (!Array.isArray(body.entries) || body.entries.length === 0) {
    throw ValidationError('Import entries must be a non-empty array.');
  }
  if (body.entries.length > 2000) {
    throw ValidationError('Import exceeds maximum limit of 2000 entries.');
  }
  var seenDates = Object.create(null);
  var validated = [];
  for (var i = 0; i < body.entries.length; i += 1) {
    var item = validateEntryPayload(body.entries[i]);
    if (seenDates[item.date]) {
      throw ValidationError('Duplicate date in import payload: ' + item.date);
    }
    seenDates[item.date] = true;
    validated.push(item);
  }
  return {
    mode: mode,
    entries: validated
  };
}

function validateRatesPayload(rates) {
  if (!isPlainObject(rates)) {
    throw ValidationError('rates must be a JSON object.');
  }

  var keys = Object.keys(rates);
  for (var k = 0; k < keys.length; k += 1) {
    if (calculations.ROOM_IDS.indexOf(keys[k]) === -1) {
      throw ValidationError('Unknown room type ID in rates: ' + keys[k]);
    }
  }

  var normalized = {};
  for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
    var room = calculations.ROOM_TYPES[i];
    if (!Object.prototype.hasOwnProperty.call(rates, room.id)) {
      throw ValidationError('Missing rate for ' + room.label + ' (' + room.id + ').');
    }
    var check = calculations.validateRate(rates[room.id]);
    if (!check.valid) {
      throw ValidationError(room.label + ': ' + check.error);
    }
    normalized[room.id] = check.value;
  }

  return normalized;
}

function validateFixNo(fixNo) {
  if (typeof fixNo !== 'string') {
    throw ValidationError('FIX No. must be a string.');
  }
  var trimmed = fixNo.trim();
  if (!trimmed) {
    throw ValidationError('FIX No. cannot be empty.');
  }
  if (!/^\d{1,20}$/.test(trimmed)) {
    throw ValidationError('FIX No. must contain digits only (up to 20 digits).');
  }
  return trimmed;
}

function validateShiftsPayload(rawShifts) {
  if (!isPlainObject(rawShifts)) {
    throw ValidationError('shifts must be a JSON object.');
  }

  if (!Array.isArray(rawShifts.weekdays)) {
    throw ValidationError('shifts.weekdays must be an array.');
  }
  var weekdaySet = {};
  for (var i = 0; i < rawShifts.weekdays.length; i += 1) {
    var wd = rawShifts.weekdays[i];
    if (typeof wd !== 'number' || !Number.isInteger(wd) || wd < 0 || wd > 6) {
      throw ValidationError('shifts.weekdays entries must be integers from 0 (Sun) to 6 (Sat).');
    }
    weekdaySet[wd] = true;
  }
  var weekdays = Object.keys(weekdaySet).map(Number).sort(function (a, b) {
    return a - b;
  });

  if (!Array.isArray(rawShifts.extraDates)) {
    throw ValidationError('shifts.extraDates must be an array.');
  }
  var extraSet = {};
  for (var j = 0; j < rawShifts.extraDates.length; j += 1) {
    var d = rawShifts.extraDates[j];
    if (typeof d !== 'string' || !shifts.isValidDateStr(d.trim())) {
      throw ValidationError('shifts.extraDates must contain valid YYYY-MM-DD dates.');
    }
    extraSet[d.trim()] = true;
  }
  var extraDates = Object.keys(extraSet).sort();

  if (typeof rawShifts.notificationTime !== 'string' || !shifts.isValidTimeStr(rawShifts.notificationTime)) {
    throw ValidationError('shifts.notificationTime must be in HH:MM 24-hour format.');
  }

  var timezone = rawShifts.timezone !== undefined ? rawShifts.timezone : shifts.TOKYO_TIMEZONE;
  if (timezone !== shifts.TOKYO_TIMEZONE) {
    throw ValidationError('shifts.timezone must be Asia/Tokyo.');
  }

  return {
    weekdays: weekdays,
    extraDates: extraDates,
    notificationTime: rawShifts.notificationTime.trim(),
    timezone: shifts.TOKYO_TIMEZONE
  };
}

function validateAiModel(model) {
  if (typeof model !== 'string') {
    throw ValidationError('AI model must be a string.');
  }
  var trimmed = model.trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    throw ValidationError('AI model identifier must be between 2 and 120 characters.');
  }
  if (!/^[a-zA-Z0-9._:/-]+$/.test(trimmed)) {
    throw ValidationError('AI model identifier contains invalid characters.');
  }
  return trimmed;
}

function validateAiPayload(ai) {
  if (!isPlainObject(ai)) {
    throw ValidationError('ai settings must be a JSON object.');
  }
  if (Object.prototype.hasOwnProperty.call(ai, 'apiKey') || Object.prototype.hasOwnProperty.call(ai, 'openrouterApiKey')) {
    throw ValidationError('OpenRouter API key cannot be stored in shared JSON settings.');
  }
  return {
    model: validateAiModel(ai.model)
  };
}

function validatePhotoAnalyzePayload(body) {
  if (!isPlainObject(body)) {
    throw ValidationError('Request body must be a JSON object.');
  }
  if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
    throw ValidationError('Worksheet image data is required.');
  }

  var rawBase64 = body.imageBase64.trim();
  var mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  var dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(rawBase64);
  if (dataUrlMatch) {
    if (!mimeType) {
      mimeType = dataUrlMatch[1].toLowerCase();
    }
    rawBase64 = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    rawBase64 = rawBase64.replace(/\s+/g, '');
  }

  if (ALLOWED_IMAGE_MIME_TYPES.indexOf(mimeType) === -1) {
    throw ValidationError('Unsupported image format. Please use JPEG, PNG, or WebP.');
  }
  if (!rawBase64 || rawBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    throw ValidationError('Image payload is empty or exceeds maximum allowed size.');
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(rawBase64)) {
    throw ValidationError('Invalid base64 image payload.');
  }

  var result = {
    imageBase64: rawBase64,
    mimeType: mimeType
  };
  if (body.fixNo !== undefined) {
    result.fixNo = validateFixNo(body.fixNo);
  }
  if (body.model !== undefined) {
    result.model = validateAiModel(body.model);
  }
  return result;
}

function validateHourlySettingsPayload(rawHourly) {
  if (!isPlainObject(rawHourly)) {
    throw ValidationError('hourly settings must be a JSON object.');
  }
  try {
    return hourly.normalizeHourlySettings(rawHourly);
  } catch (err) {
    throw ValidationError(err && err.message ? err.message : 'Invalid hourly settings.');
  }
}

function validateHourlyEntryPayload(payload, overrideDate) {
  if (!isPlainObject(payload)) {
    throw ValidationError('Request body must be a JSON object.');
  }
  var dateInput = overrideDate !== undefined ? overrideDate : payload.date;
  var date = validateDate(dateInput);
  var source = isPlainObject(payload.entry) ? payload.entry : payload;
  var parsed = hourly.parseHourlyEntry(source);
  if (!parsed.valid) {
    throw ValidationError(parsed.error);
  }
  return {
    date: date,
    entry: parsed.entry
  };
}

function validateHourlyImportPayload(body) {
  if (!isPlainObject(body)) {
    throw ValidationError('Import request body must be a JSON object.');
  }
  var mode = body.mode !== undefined ? body.mode : 'overwrite';
  if (mode !== 'overwrite' && mode !== 'skip') {
    throw ValidationError('Import mode must be "overwrite" or "skip".');
  }
  if (!Array.isArray(body.entries) || body.entries.length === 0) {
    throw ValidationError('Import entries must be a non-empty array.');
  }
  if (body.entries.length > 2000) {
    throw ValidationError('Import exceeds maximum limit of 2000 entries.');
  }
  var seenDates = Object.create(null);
  var validated = [];
  for (var i = 0; i < body.entries.length; i += 1) {
    var item = validateHourlyEntryPayload(body.entries[i]);
    if (seenDates[item.date]) {
      throw ValidationError('Duplicate date in import payload: ' + item.date);
    }
    seenDates[item.date] = true;
    validated.push(item);
  }
  return {
    mode: mode,
    entries: validated
  };
}

function validateStorageDocument(doc) {
  if (!isPlainObject(doc)) {
    throw new Error('Storage root must be a JSON object.');
  }
  if (doc.schemaVersion !== 1) {
    throw new Error('Unsupported schemaVersion: ' + String(doc.schemaVersion));
  }
  if (!isPlainObject(doc.settings)) {
    throw new Error('Storage missing settings object.');
  }

  var rates = validateRatesPayload(doc.settings.rates);
  var fixNo = validateFixNo(doc.settings.fixNo);
  var validatedShifts = validateShiftsPayload(doc.settings.shifts);
  var ai = validateAiPayload(doc.settings.ai);
  var hourlySettings = doc.settings.hourly !== undefined
    ? validateHourlySettingsPayload(doc.settings.hourly)
    : hourly.cloneDefaultHourlySettings();

  if (!isPlainObject(doc.entries)) {
    throw new Error('Storage missing entries object.');
  }

  var validatedEntries = {};
  var entryKeys = Object.keys(doc.entries);
  for (var i = 0; i < entryKeys.length; i += 1) {
    var key = entryKeys[i];
    var validDate = validateDate(key);
    var entry = doc.entries[key];
    if (!isPlainObject(entry)) {
      throw new Error('Entry for ' + key + ' must be an object.');
    }
    if (entry.date !== validDate) {
      throw new Error('Entry date mismatch for key ' + key);
    }
    var counts = validateCounts(entry.counts);
    if (typeof entry.createdAt !== 'string' || Number.isNaN(Date.parse(entry.createdAt))) {
      throw new Error('Entry ' + key + ' has invalid createdAt timestamp.');
    }
    if (typeof entry.updatedAt !== 'string' || Number.isNaN(Date.parse(entry.updatedAt))) {
      throw new Error('Entry ' + key + ' has invalid updatedAt timestamp.');
    }
    validatedEntries[validDate] = {
      date: validDate,
      counts: counts,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt
    };
  }

  var validatedHourlyEntries = {};
  if (doc.hourlyEntries !== undefined) {
    if (!isPlainObject(doc.hourlyEntries)) {
      throw new Error('Storage hourlyEntries must be an object.');
    }
    var hourlyKeys = Object.keys(doc.hourlyEntries);
    for (var h = 0; h < hourlyKeys.length; h += 1) {
      var hKey = hourlyKeys[h];
      var validHDate = validateDate(hKey);
      var hEntry = doc.hourlyEntries[hKey];
      if (!isPlainObject(hEntry)) {
        throw new Error('Hourly entry for ' + hKey + ' must be an object.');
      }
      if (hEntry.date !== validHDate) {
        throw new Error('Hourly entry date mismatch for key ' + hKey);
      }
      var parsedHourly = hourly.parseHourlyEntry(hEntry);
      if (!parsedHourly.valid) {
        throw new Error('Hourly entry ' + hKey + ': ' + parsedHourly.error);
      }
      if (typeof hEntry.createdAt !== 'string' || Number.isNaN(Date.parse(hEntry.createdAt))) {
        throw new Error('Hourly entry ' + hKey + ' has invalid createdAt timestamp.');
      }
      if (typeof hEntry.updatedAt !== 'string' || Number.isNaN(Date.parse(hEntry.updatedAt))) {
        throw new Error('Hourly entry ' + hKey + ' has invalid updatedAt timestamp.');
      }
      validatedHourlyEntries[validHDate] = {
        date: validHDate,
        startTime: parsedHourly.entry.startTime,
        endTime: parsedHourly.entry.endTime,
        breakMinutes: parsedHourly.entry.breakMinutes,
        overnight: parsedHourly.entry.overnight,
        note: parsedHourly.entry.note,
        createdAt: hEntry.createdAt,
        updatedAt: hEntry.updatedAt
      };
    }
  }

  return {
    schemaVersion: 1,
    settings: {
      rates: rates,
      fixNo: fixNo,
      shifts: validatedShifts,
      ai: ai,
      hourly: hourlySettings
    },
    entries: validatedEntries,
    hourlyEntries: validatedHourlyEntries
  };
}

module.exports = {
  ALLOWED_IMAGE_MIME_TYPES: ALLOWED_IMAGE_MIME_TYPES,
  ValidationError: ValidationError,
  isPlainObject: isPlainObject,
  validateCounts: validateCounts,
  validateDate: validateDate,
  validateEntryPayload: validateEntryPayload,
  validateImportPayload: validateImportPayload,
  validateRatesPayload: validateRatesPayload,
  validateFixNo: validateFixNo,
  validateShiftsPayload: validateShiftsPayload,
  validateAiModel: validateAiModel,
  validateAiPayload: validateAiPayload,
  validatePhotoAnalyzePayload: validatePhotoAnalyzePayload,
  validateHourlySettingsPayload: validateHourlySettingsPayload,
  validateHourlyEntryPayload: validateHourlyEntryPayload,
  validateHourlyImportPayload: validateHourlyImportPayload,
  validateStorageDocument: validateStorageDocument
};
