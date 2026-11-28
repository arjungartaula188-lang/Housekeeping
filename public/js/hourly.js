(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HKHourly = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_HOURLY_SETTINGS = Object.freeze({
    hourlyRate: 1200,
    defaultBreakMinutes: 0,
    overtimeEnabled: true,
    overtimePercent: 125
  });

  var DAILY_REGULAR_LIMIT_MINUTES = 480; // 8 hours

  function cloneDefaultHourlySettings() {
    return {
      hourlyRate: DEFAULT_HOURLY_SETTINGS.hourlyRate,
      defaultBreakMinutes: DEFAULT_HOURLY_SETTINGS.defaultBreakMinutes,
      overtimeEnabled: DEFAULT_HOURLY_SETTINGS.overtimeEnabled,
      overtimePercent: DEFAULT_HOURLY_SETTINGS.overtimePercent
    };
  }

  function isPlainObject(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function parseTimeToMinutes(timeStr) {
    if (typeof timeStr !== 'string') {
      return null;
    }
    var trimmed = timeStr.trim();
    var match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
    if (!match) {
      return null;
    }
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function isValidTimeStr(timeStr) {
    return parseTimeToMinutes(timeStr) !== null;
  }

  function validateWholeNumber(raw, label, min, max) {
    if (raw === null || raw === undefined || typeof raw === 'boolean') {
      return { valid: false, error: label + ' must be a whole number.' };
    }
    var num;
    if (typeof raw === 'number') {
      num = raw;
    } else if (typeof raw === 'string') {
      var trimmed = raw.trim();
      if (!trimmed || !/^-?\d+$/.test(trimmed)) {
        return { valid: false, error: label + ' must be a whole number.' };
      }
      num = Number(trimmed);
    } else {
      return { valid: false, error: label + ' must be a whole number.' };
    }

    if (!Number.isSafeInteger(num)) {
      return { valid: false, error: label + ' must be a valid integer.' };
    }
    if (num < min || num > max) {
      return { valid: false, error: label + ' must be between ' + String(min) + ' and ' + String(max) + '.' };
    }
    return { valid: true, value: num };
  }

  function normalizeHourlySettings(raw) {
    if (!isPlainObject(raw)) {
      return cloneDefaultHourlySettings();
    }

    var rateCheck = raw.hourlyRate !== undefined
      ? validateWholeNumber(raw.hourlyRate, 'Hourly rate', 0, 1000000)
      : { valid: true, value: DEFAULT_HOURLY_SETTINGS.hourlyRate };
    if (!rateCheck.valid) {
      throw new Error(rateCheck.error);
    }

    var breakCheck = raw.defaultBreakMinutes !== undefined
      ? validateWholeNumber(raw.defaultBreakMinutes, 'Default break minutes', 0, 720)
      : { valid: true, value: DEFAULT_HOURLY_SETTINGS.defaultBreakMinutes };
    if (!breakCheck.valid) {
      throw new Error(breakCheck.error);
    }

    var overtimeEnabled = raw.overtimeEnabled !== undefined
      ? Boolean(raw.overtimeEnabled)
      : DEFAULT_HOURLY_SETTINGS.overtimeEnabled;

    var otPercentCheck = raw.overtimePercent !== undefined
      ? validateWholeNumber(raw.overtimePercent, 'Overtime rate percentage', 100, 300)
      : { valid: true, value: DEFAULT_HOURLY_SETTINGS.overtimePercent };
    if (!otPercentCheck.valid) {
      throw new Error(otPercentCheck.error);
    }

    return {
      hourlyRate: rateCheck.value,
      defaultBreakMinutes: breakCheck.value,
      overtimeEnabled: overtimeEnabled,
      overtimePercent: otPercentCheck.value
    };
  }

  function parseHourlyEntry(raw) {
    if (!isPlainObject(raw)) {
      return { valid: false, error: 'Hourly entry must be an object.' };
    }

    var startMin = parseTimeToMinutes(raw.startTime);
    if (startMin === null) {
      return { valid: false, error: 'Start time must be in HH:MM 24-hour format.' };
    }

    var endMin = parseTimeToMinutes(raw.endTime);
    if (endMin === null) {
      return { valid: false, error: 'End time must be in HH:MM 24-hour format.' };
    }

    var overnight = Boolean(raw.overnight);
    if (!overnight && endMin <= startMin) {
      return { valid: false, error: 'End time must be after start time (or enable "Ends next day").' };
    }

    var grossMinutes = overnight ? (endMin + 1440 - startMin) : (endMin - startMin);
    if (grossMinutes <= 0 || grossMinutes > 1440) {
      return { valid: false, error: 'Shift duration must be between 1 minute and 24 hours.' };
    }

    var rawBreak = raw.breakMinutes !== undefined && raw.breakMinutes !== '' ? raw.breakMinutes : 0;
    var breakCheck = validateWholeNumber(rawBreak, 'Break minutes', 0, 720);
    if (!breakCheck.valid) {
      return { valid: false, error: breakCheck.error };
    }
    var breakMinutes = breakCheck.value;
    if (breakMinutes >= grossMinutes) {
      return { valid: false, error: 'Break minutes must be less than total shift duration.' };
    }

    var note = typeof raw.note === 'string' ? raw.note.trim() : '';
    if (note.length > 200) {
      return { valid: false, error: 'Note must be 200 characters or fewer.' };
    }

    return {
      valid: true,
      entry: {
        startTime: raw.startTime.trim(),
        endTime: raw.endTime.trim(),
        breakMinutes: breakMinutes,
        overnight: overnight,
        note: note
      }
    };
  }

  function calculateHourlyEntry(rawEntry, hourlySettings) {
    var settings = normalizeHourlySettings(hourlySettings);
    var parsed = parseHourlyEntry(rawEntry);
    if (!parsed.valid) {
      throw new Error(parsed.error);
    }

    var entry = parsed.entry;
    var startMin = parseTimeToMinutes(entry.startTime);
    var endMin = parseTimeToMinutes(entry.endTime);
    var grossMinutes = entry.overnight ? (endMin + 1440 - startMin) : (endMin - startMin);
    var workedMinutes = grossMinutes - entry.breakMinutes;

    var regularMinutes = settings.overtimeEnabled
      ? Math.min(workedMinutes, DAILY_REGULAR_LIMIT_MINUTES)
      : workedMinutes;
    var overtimeMinutes = settings.overtimeEnabled
      ? Math.max(0, workedMinutes - DAILY_REGULAR_LIMIT_MINUTES)
      : 0;

    // Exact integer arithmetic in 1/6000 yen units (60 min/hr * 100 percent)
    var regularPayTimes6000 = regularMinutes * settings.hourlyRate * 100;
    var overtimePayTimes6000 = overtimeMinutes * settings.hourlyRate * settings.overtimePercent;
    var totalPayTimes6000 = regularPayTimes6000 + overtimePayTimes6000;

    return {
      startTime: entry.startTime,
      endTime: entry.endTime,
      breakMinutes: entry.breakMinutes,
      overnight: entry.overnight,
      note: entry.note,
      grossMinutes: grossMinutes,
      workedMinutes: workedMinutes,
      regularMinutes: regularMinutes,
      overtimeMinutes: overtimeMinutes,
      workedHours: workedMinutes / 60,
      hourlyRate: settings.hourlyRate,
      overtimeEnabled: settings.overtimeEnabled,
      overtimePercent: settings.overtimePercent,
      regularPayTimes6000: regularPayTimes6000,
      overtimePayTimes6000: overtimePayTimes6000,
      totalPayTimes6000: totalPayTimes6000,
      totalPay: totalPayTimes6000 / 6000
    };
  }

  function calculateHourlyMonthlySummary(hourlyEntriesMap, yearMonth, hourlySettings) {
    var settings = normalizeHourlySettings(hourlySettings);
    var safeEntries = isPlainObject(hourlyEntriesMap) ? hourlyEntriesMap : {};
    var prefix = String(yearMonth || '') + '-';

    var matchingDates = Object.keys(safeEntries)
      .filter(function (dateKey) {
        return dateKey.indexOf(prefix) === 0 && isPlainObject(safeEntries[dateKey]);
      })
      .sort();

    var dayRows = [];
    var totalWorkedMinutes = 0;
    var totalRegularMinutes = 0;
    var totalOvertimeMinutes = 0;
    var totalRegularPayTimes6000 = 0;
    var totalOvertimePayTimes6000 = 0;
    var totalPayTimes6000 = 0;

    for (var i = 0; i < matchingDates.length; i += 1) {
      var dateKey = matchingDates[i];
      var calcRow = calculateHourlyEntry(safeEntries[dateKey], settings);
      dayRows.push(Object.assign({ date: dateKey }, calcRow));
      totalWorkedMinutes += calcRow.workedMinutes;
      totalRegularMinutes += calcRow.regularMinutes;
      totalOvertimeMinutes += calcRow.overtimeMinutes;
      totalRegularPayTimes6000 += calcRow.regularPayTimes6000;
      totalOvertimePayTimes6000 += calcRow.overtimePayTimes6000;
      totalPayTimes6000 += calcRow.totalPayTimes6000;
    }

    return {
      yearMonth: yearMonth,
      daysWorked: dayRows.length,
      entryDates: matchingDates,
      dayRows: dayRows,
      totalWorkedMinutes: totalWorkedMinutes,
      totalRegularMinutes: totalRegularMinutes,
      totalOvertimeMinutes: totalOvertimeMinutes,
      totalWorkedHours: totalWorkedMinutes / 60,
      totalRegularPayTimes6000: totalRegularPayTimes6000,
      totalOvertimePayTimes6000: totalOvertimePayTimes6000,
      totalPayTimes6000: totalPayTimes6000,
      totalPay: totalPayTimes6000 / 6000
    };
  }

  function getHourlyMonthlyDailySeries(hourlyEntriesMap, yearMonth, hourlySettings) {
    var settings = normalizeHourlySettings(hourlySettings);
    var safeEntries = isPlainObject(hourlyEntriesMap) ? hourlyEntriesMap : {};
    var match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(yearMonth || ''));
    if (!match) {
      return [];
    }

    var year = Number(match[1]);
    var month = Number(match[2]);
    var daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    var prefix = String(year) + '-' + (month < 10 ? '0' + String(month) : String(month)) + '-';

    var series = [];
    for (var day = 1; day <= daysInMonth; day += 1) {
      var dayStr = day < 10 ? '0' + String(day) : String(day);
      var dateStr = prefix + dayStr;
      var entry = safeEntries[dateStr];
      if (isPlainObject(entry)) {
        var calcRow = calculateHourlyEntry(entry, settings);
        series.push({
          day: day,
          dateStr: dateStr,
          hasEntry: true,
          workedMinutes: calcRow.workedMinutes,
          workedHours: Math.round((calcRow.workedMinutes / 60) * 100) / 100,
          totalPayTimes6000: calcRow.totalPayTimes6000
        });
      } else {
        series.push({
          day: day,
          dateStr: dateStr,
          hasEntry: false,
          workedMinutes: 0,
          workedHours: 0,
          totalPayTimes6000: 0
        });
      }
    }
    return series;
  }

  function formatNumberWithCommas(intVal) {
    return String(intVal).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function formatPlainAmountFromTimes6000(times6000) {
    if (!Number.isSafeInteger(times6000) || times6000 <= 0) {
      return '0';
    }
    var remainder = times6000 % 6000;
    var whole = Math.floor(times6000 / 6000);
    if (remainder === 0) {
      return String(whole);
    }
    // Format fractional yen cleanly up to 2 decimals without floating drift when exact
    var cents = Math.round((times6000 * 100) / 6000);
    var w = Math.floor(cents / 100);
    var frac = cents % 100;
    if (frac === 0) {
      return String(w);
    }
    var fracStr = frac < 10 ? '0' + String(frac) : String(frac);
    fracStr = fracStr.replace(/0+$/, '');
    return String(w) + '.' + fracStr;
  }

  function formatYenFromTimes6000(times6000) {
    if (!Number.isSafeInteger(times6000) || times6000 <= 0) {
      return '¥0';
    }
    var plain = formatPlainAmountFromTimes6000(times6000);
    var parts = plain.split('.');
    var formattedWhole = formatNumberWithCommas(parts[0]);
    return parts.length > 1 ? ('¥' + formattedWhole + '.' + parts[1]) : ('¥' + formattedWhole);
  }

  function formatDurationHm(totalMinutes) {
    if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
      return '0h 00m';
    }
    var rounded = Math.round(totalMinutes);
    var hrs = Math.floor(rounded / 60);
    var mins = rounded % 60;
    return String(hrs) + 'h ' + (mins < 10 ? '0' + String(mins) : String(mins)) + 'm';
  }

  function formatDecimalHours(totalMinutes) {
    if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
      return '0';
    }
    var hundredths = Math.round((totalMinutes * 100) / 60);
    if (hundredths % 100 === 0) {
      return String(hundredths / 100);
    }
    var whole = Math.floor(hundredths / 100);
    var frac = hundredths % 100;
    var fracStr = (frac < 10 ? '0' + String(frac) : String(frac)).replace(/0+$/, '');
    return String(whole) + '.' + fracStr;
  }

  function escapeCsvCell(value) {
    var str = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportHourlyEntriesToCsv(hourlyEntriesMap, hourlySettings) {
    var settings = normalizeHourlySettings(hourlySettings);
    var safeEntries = isPlainObject(hourlyEntriesMap) ? hourlyEntriesMap : {};

    var headers = [
      'Date',
      'Start Time',
      'End Time',
      'Overnight',
      'Break (min)',
      'Worked Hours',
      'Regular Hours',
      'Overtime Hours',
      'Hourly Rate (JPY)',
      'Total Earnings (JPY)',
      'Note',
      'Created At',
      'Updated At'
    ];

    var rows = [headers.map(escapeCsvCell).join(',')];

    var dates = Object.keys(safeEntries)
      .filter(function (d) { return isPlainObject(safeEntries[d]); })
      .sort(function (a, b) { return b.localeCompare(a); });

    for (var i = 0; i < dates.length; i += 1) {
      var dateStr = dates[i];
      var entry = safeEntries[dateStr];
      var calcRow = calculateHourlyEntry(entry, settings);
      var cells = [
        dateStr,
        calcRow.startTime,
        calcRow.endTime,
        calcRow.overnight ? 'Yes' : 'No',
        String(calcRow.breakMinutes),
        formatDecimalHours(calcRow.workedMinutes),
        formatDecimalHours(calcRow.regularMinutes),
        formatDecimalHours(calcRow.overtimeMinutes),
        String(calcRow.hourlyRate),
        formatPlainAmountFromTimes6000(calcRow.totalPayTimes6000),
        calcRow.note || '',
        entry.createdAt || '',
        entry.updatedAt || ''
      ];
      rows.push(cells.map(escapeCsvCell).join(','));
    }

    return rows.join('\r\n');
  }

  return {
    DEFAULT_HOURLY_SETTINGS: DEFAULT_HOURLY_SETTINGS,
    DAILY_REGULAR_LIMIT_MINUTES: DAILY_REGULAR_LIMIT_MINUTES,
    cloneDefaultHourlySettings: cloneDefaultHourlySettings,
    parseTimeToMinutes: parseTimeToMinutes,
    isValidTimeStr: isValidTimeStr,
    normalizeHourlySettings: normalizeHourlySettings,
    parseHourlyEntry: parseHourlyEntry,
    calculateHourlyEntry: calculateHourlyEntry,
    calculateHourlyMonthlySummary: calculateHourlyMonthlySummary,
    getHourlyMonthlyDailySeries: getHourlyMonthlyDailySeries,
    formatYenFromTimes6000: formatYenFromTimes6000,
    formatPlainAmountFromTimes6000: formatPlainAmountFromTimes6000,
    formatDurationHm: formatDurationHm,
    formatDecimalHours: formatDecimalHours,
    exportHourlyEntriesToCsv: exportHourlyEntriesToCsv
  };
}));
