(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HKShifts = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TOKYO_TIMEZONE = 'Asia/Tokyo';
  var WEEKDAY_LABELS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  var MONTH_NAMES = Object.freeze([
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]);
  var NOTIFICATION_TITLE = 'Housekeeping Points';
  var NOTIFICATION_BODY = 'आज shift छ — points हाल्नुहोस्।';

  function pad2(n) {
    return n < 10 ? '0' + String(n) : String(n);
  }

  function getTokyoNowParts(referenceDate) {
    var date = referenceDate instanceof Date ? referenceDate : new Date();
    var formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: TOKYO_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });

    var parts = formatter.formatToParts(date);
    var map = {};
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i].type !== 'literal') {
        map[parts[i].type] = parts[i].value;
      }
    }

    var year = Number(map.year);
    var month = Number(map.month);
    var day = Number(map.day);
    var hour = Number(map.hour) % 24;
    var minute = Number(map.minute);
    var second = Number(map.second);

    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      second: second,
      dateStr: String(year) + '-' + pad2(month) + '-' + pad2(day),
      monthStr: String(year) + '-' + pad2(month),
      timeStr: pad2(hour) + ':' + pad2(minute)
    };
  }

  function getTodayInTokyo(referenceDate) {
    return getTokyoNowParts(referenceDate).dateStr;
  }

  function getCurrentMonthInTokyo(referenceDate) {
    return getTokyoNowParts(referenceDate).monthStr;
  }

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  }

  function getDaysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function parseDateStr(dateStr) {
    if (typeof dateStr !== 'string') {
      return null;
    }
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) {
      return null;
    }
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1) {
      return null;
    }
    var maxDay = getDaysInMonth(year, month);
    if (day > maxDay) {
      return null;
    }
    return { year: year, month: month, day: day };
  }

  function isValidDateStr(dateStr) {
    return parseDateStr(dateStr) !== null;
  }

  function parseMonthStr(monthStr) {
    if (typeof monthStr !== 'string') {
      return null;
    }
    var match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthStr.trim());
    if (!match) {
      return null;
    }
    return { year: Number(match[1]), month: Number(match[2]) };
  }

  function isValidMonthStr(monthStr) {
    return parseMonthStr(monthStr) !== null;
  }

  function isValidTimeStr(timeStr) {
    if (typeof timeStr !== 'string') {
      return false;
    }
    return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeStr.trim());
  }

  function getWeekday(dateStr) {
    var parsed = parseDateStr(dateStr);
    if (!parsed) {
      throw new Error('Invalid date string: ' + dateStr);
    }
    return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
  }

  function addDays(dateStr, deltaDays) {
    var parsed = parseDateStr(dateStr);
    if (!parsed) {
      throw new Error('Invalid date string: ' + dateStr);
    }
    var utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays));
    return String(utc.getUTCFullYear()) + '-' + pad2(utc.getUTCMonth() + 1) + '-' + pad2(utc.getUTCDate());
  }

  function addMonths(monthStr, deltaMonths) {
    var parsed = parseMonthStr(monthStr);
    if (!parsed) {
      throw new Error('Invalid month string: ' + monthStr);
    }
    var totalMonths = parsed.year * 12 + (parsed.month - 1) + deltaMonths;
    var nextYear = Math.floor(totalMonths / 12);
    var nextMonth = (totalMonths % 12 + 12) % 12 + 1;
    return String(nextYear) + '-' + pad2(nextMonth);
  }

  function formatDisplayDate(dateStr) {
    var parsed = parseDateStr(dateStr);
    if (!parsed) {
      return String(dateStr || '');
    }
    return MONTH_NAMES[parsed.month - 1] + ' ' + String(parsed.day) + ', ' + String(parsed.year);
  }

  function formatDisplayMonth(monthStr) {
    var parsed = parseMonthStr(monthStr);
    if (!parsed) {
      return String(monthStr || '');
    }
    return MONTH_NAMES[parsed.month - 1] + ' ' + String(parsed.year);
  }

  function normalizeShiftsConfig(shifts) {
    var src = shifts && typeof shifts === 'object' ? shifts : {};

    var weekdaySet = {};
    var rawWeekdays = Array.isArray(src.weekdays) ? src.weekdays : [];
    for (var i = 0; i < rawWeekdays.length; i += 1) {
      var wd = Number(rawWeekdays[i]);
      if (Number.isInteger(wd) && wd >= 0 && wd <= 6) {
        weekdaySet[wd] = true;
      }
    }
    var weekdays = Object.keys(weekdaySet)
      .map(Number)
      .sort(function (a, b) { return a - b; });

    var extraSet = {};
    var rawExtras = Array.isArray(src.extraDates) ? src.extraDates : [];
    for (var j = 0; j < rawExtras.length; j += 1) {
      if (typeof rawExtras[j] === 'string') {
        var trimmed = rawExtras[j].trim();
        if (isValidDateStr(trimmed)) {
          extraSet[trimmed] = true;
        }
      }
    }
    var extraDates = Object.keys(extraSet).sort();

    var notificationTime = isValidTimeStr(src.notificationTime)
      ? src.notificationTime.trim()
      : '18:00';

    return {
      weekdays: weekdays,
      extraDates: extraDates,
      notificationTime: notificationTime,
      timezone: TOKYO_TIMEZONE
    };
  }

  function isRegularShiftDate(dateStr, shiftsConfig) {
    if (!isValidDateStr(dateStr)) {
      return false;
    }
    var normalized = normalizeShiftsConfig(shiftsConfig);
    return normalized.weekdays.indexOf(getWeekday(dateStr)) !== -1;
  }

  function isExtraShiftDate(dateStr, shiftsConfig) {
    if (!isValidDateStr(dateStr)) {
      return false;
    }
    var normalized = normalizeShiftsConfig(shiftsConfig);
    return normalized.extraDates.indexOf(dateStr) !== -1;
  }

  function isShiftDate(dateStr, shiftsConfig) {
    if (!isValidDateStr(dateStr)) {
      return false;
    }
    var normalized = normalizeShiftsConfig(shiftsConfig);
    var weekday = getWeekday(dateStr);
    return normalized.weekdays.indexOf(weekday) !== -1 ||
      normalized.extraDates.indexOf(dateStr) !== -1;
  }

  function getCalendarGrid(year, month, shiftsConfig) {
    var normalized = normalizeShiftsConfig(shiftsConfig);
    var firstDayDateStr = String(year) + '-' + pad2(month) + '-01';
    var firstWeekday = getWeekday(firstDayDateStr);
    var daysInMonth = getDaysInMonth(year, month);
    var totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

    var cells = [];
    for (var i = 0; i < totalCells; i += 1) {
      var dayNum = i - firstWeekday + 1;
      if (dayNum < 1 || dayNum > daysInMonth) {
        cells.push({
          inMonth: false,
          dateStr: null,
          day: null,
          weekday: i % 7,
          isRegular: false,
          isExtra: false,
          isShift: false
        });
      } else {
        var dateStr = String(year) + '-' + pad2(month) + '-' + pad2(dayNum);
        var weekday = i % 7;
        var isRegular = normalized.weekdays.indexOf(weekday) !== -1;
        var isExtra = normalized.extraDates.indexOf(dateStr) !== -1;
        cells.push({
          inMonth: true,
          dateStr: dateStr,
          day: dayNum,
          weekday: weekday,
          isRegular: isRegular,
          isExtra: isExtra,
          isShift: isRegular || isExtra
        });
      }
    }
    return cells;
  }

  function toTokyoEpochMs(dateStr, timeStr) {
    var d = parseDateStr(dateStr);
    if (!d || !isValidTimeStr(timeStr)) {
      throw new Error('Invalid Tokyo date/time: ' + dateStr + ' ' + timeStr);
    }
    var timeParts = timeStr.split(':');
    var hour = Number(timeParts[0]);
    var minute = Number(timeParts[1]);
    // JST is fixed UTC+9 with no DST
    return Date.UTC(d.year, d.month - 1, d.day, hour - 9, minute, 0, 0);
  }

  function getNextShiftOccurrence(shiftsConfig, referenceDate) {
    var normalized = normalizeShiftsConfig(shiftsConfig);
    if (normalized.weekdays.length === 0 && normalized.extraDates.length === 0) {
      return null;
    }

    var now = getTokyoNowParts(referenceDate);
    var today = now.dateStr;
    var targetTime = normalized.notificationTime;

    var startOffset = now.timeStr < targetTime ? 0 : 1;
    for (var offset = startOffset; offset <= 400; offset += 1) {
      var candidate = addDays(today, offset);
      if (isShiftDate(candidate, normalized)) {
        return {
          date: candidate,
          time: targetTime,
          timezone: TOKYO_TIMEZONE,
          epochMs: toTokyoEpochMs(candidate, targetTime)
        };
      }
    }

    // Check any far-future extraDates beyond 400 days
    for (var k = 0; k < normalized.extraDates.length; k += 1) {
      var extraDate = normalized.extraDates[k];
      var isFuture = extraDate > today || (extraDate === today && now.timeStr < targetTime);
      if (isFuture) {
        return {
          date: extraDate,
          time: targetTime,
          timezone: TOKYO_TIMEZONE,
          epochMs: toTokyoEpochMs(extraDate, targetTime)
        };
      }
    }

    return null;
  }

  return {
    TOKYO_TIMEZONE: TOKYO_TIMEZONE,
    WEEKDAY_LABELS: WEEKDAY_LABELS,
    MONTH_NAMES: MONTH_NAMES,
    NOTIFICATION_TITLE: NOTIFICATION_TITLE,
    NOTIFICATION_BODY: NOTIFICATION_BODY,
    getTokyoNowParts: getTokyoNowParts,
    getTodayInTokyo: getTodayInTokyo,
    getCurrentMonthInTokyo: getCurrentMonthInTokyo,
    isLeapYear: isLeapYear,
    getDaysInMonth: getDaysInMonth,
    parseDateStr: parseDateStr,
    isValidDateStr: isValidDateStr,
    parseMonthStr: parseMonthStr,
    isValidMonthStr: isValidMonthStr,
    isValidTimeStr: isValidTimeStr,
    getWeekday: getWeekday,
    addDays: addDays,
    addMonths: addMonths,
    formatDisplayDate: formatDisplayDate,
    formatDisplayMonth: formatDisplayMonth,
    normalizeShiftsConfig: normalizeShiftsConfig,
    isRegularShiftDate: isRegularShiftDate,
    isExtraShiftDate: isExtraShiftDate,
    isShiftDate: isShiftDate,
    getCalendarGrid: getCalendarGrid,
    toTokyoEpochMs: toTokyoEpochMs,
    getNextShiftOccurrence: getNextShiftOccurrence
  };
}));
