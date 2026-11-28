(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HKCalculations = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ROOM_TYPES = Object.freeze([
    Object.freeze({ id: 'king_out', label: 'King-OUT', defaultRate: 900 }),
    Object.freeze({ id: 'king_linen', label: 'King-Linen Change', defaultRate: 800 }),
    Object.freeze({ id: 'twin_out', label: 'Twin-OUT', defaultRate: 1000 }),
    Object.freeze({ id: 'twin_linen', label: 'Twin-Linen Change', defaultRate: 900 }),
    Object.freeze({ id: 'king_twin_eco', label: 'King/Twin Eco', defaultRate: 600 }),
    Object.freeze({ id: 'st_out', label: 'ST-Out', defaultRate: 1400 }),
    Object.freeze({ id: 'st_linen', label: 'ST-Linen Change', defaultRate: 1300 }),
    Object.freeze({ id: 'st_eco', label: 'ST-Eco', defaultRate: 800 }),
    Object.freeze({ id: 'exb', label: 'EXB', defaultRate: 300 })
  ]);

  var ROOM_IDS = Object.freeze(ROOM_TYPES.map(function (room) {
    return room.id;
  }));

  var DEFAULT_RATES = Object.freeze(
    ROOM_TYPES.reduce(function (acc, room) {
      acc[room.id] = room.defaultRate;
      return acc;
    }, {})
  );

  var ROOM_CATEGORIES = Object.freeze([
    Object.freeze({
      id: 'king',
      label: 'King Rooms',
      shortLabel: 'King',
      roomIds: Object.freeze(['king_out', 'king_linen'])
    }),
    Object.freeze({
      id: 'twin',
      label: 'Twin Rooms',
      shortLabel: 'Twin',
      roomIds: Object.freeze(['twin_out', 'twin_linen'])
    }),
    Object.freeze({
      id: 'suite',
      label: 'Suite (ST) Rooms',
      shortLabel: 'Suite (ST)',
      roomIds: Object.freeze(['st_out', 'st_linen', 'st_eco'])
    }),
    Object.freeze({
      id: 'eco_extra',
      label: 'Eco & Extra Bed',
      shortLabel: 'Eco & Extra',
      roomIds: Object.freeze(['king_twin_eco', 'exb'])
    })
  ]);

  var EPSILON = 1e-9;

  function createEmptyCounts() {
    var counts = {};
    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      counts[ROOM_TYPES[i].id] = 0;
    }
    return counts;
  }

  function cloneDefaultRates() {
    var rates = {};
    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      rates[ROOM_TYPES[i].id] = ROOM_TYPES[i].defaultRate;
    }
    return rates;
  }

  function parseRoomCount(rawValue) {
    if (rawValue === null || rawValue === undefined || typeof rawValue === 'boolean') {
      return { valid: false, error: 'Room count must be a valid number.' };
    }

    var num;
    if (typeof rawValue === 'number') {
      num = rawValue;
    } else if (typeof rawValue === 'string') {
      var trimmed = rawValue.trim();
      if (!trimmed) {
        return { valid: false, error: 'Room count cannot be empty.' };
      }
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
        return { valid: false, error: 'Enter a valid numeric room count (e.g., 0, 0.5, 1, 1.5).' };
      }
      num = Number(trimmed);
    } else {
      return { valid: false, error: 'Room count must be a number.' };
    }

    if (!Number.isFinite(num)) {
      return { valid: false, error: 'Room count must be a finite number.' };
    }
    if (num < 0) {
      return { valid: false, error: 'Room count cannot be negative.' };
    }
    if (num > 999) {
      return { valid: false, error: 'Room count must not exceed 999.' };
    }

    var doubled = num * 2;
    var roundedHalfUnits = Math.round(doubled);
    if (Math.abs(doubled - roundedHalfUnits) > EPSILON) {
      return { valid: false, error: 'Room count must be a multiple of 0.5 (e.g., 0, 0.5, 1, 1.5).' };
    }

    return {
      valid: true,
      halfUnits: roundedHalfUnits,
      value: roundedHalfUnits / 2
    };
  }

  function toHalfRoomUnits(count) {
    var parsed = parseRoomCount(count);
    if (!parsed.valid) {
      throw new Error(parsed.error);
    }
    return parsed.halfUnits;
  }

  function fromHalfRoomUnits(halfUnits) {
    if (!Number.isSafeInteger(halfUnits) || halfUnits < 0) {
      throw new Error('halfUnits must be a non-negative safe integer.');
    }
    return halfUnits / 2;
  }

  function validateRate(rawRate) {
    if (rawRate === null || rawRate === undefined || typeof rawRate === 'boolean') {
      return { valid: false, error: 'Rate must be a whole number in yen.' };
    }

    var num;
    if (typeof rawRate === 'number') {
      num = rawRate;
    } else if (typeof rawRate === 'string') {
      var trimmed = rawRate.trim();
      if (!trimmed || !/^-?\d+$/.test(trimmed)) {
        return { valid: false, error: 'Rate must be a non-negative whole number in yen.' };
      }
      num = Number(trimmed);
    } else {
      return { valid: false, error: 'Rate must be a whole number in yen.' };
    }

    if (!Number.isSafeInteger(num) || num < 0) {
      return { valid: false, error: 'Rate must be a non-negative safe integer.' };
    }
    if (num > 10000000) {
      return { valid: false, error: 'Rate exceeds maximum allowed value.' };
    }
    return { valid: true, value: num };
  }

  function normalizeRates(rates) {
    var result = {};
    var source = rates && typeof rates === 'object' ? rates : {};
    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      var room = ROOM_TYPES[i];
      if (Object.prototype.hasOwnProperty.call(source, room.id)) {
        var check = validateRate(source[room.id]);
        if (!check.valid) {
          throw new Error(room.label + ': ' + check.error);
        }
        result[room.id] = check.value;
      } else {
        result[room.id] = room.defaultRate;
      }
    }
    return result;
  }

  function calculateRoomLine(roomType, count, rate) {
    var halfUnits = toHalfRoomUnits(count);
    var rateCheck = validateRate(rate);
    if (!rateCheck.valid) {
      throw new Error(roomType.label + ': ' + rateCheck.error);
    }
    var safeRate = rateCheck.value;
    var payInHalfYen = halfUnits * safeRate;
    return {
      id: roomType.id,
      label: roomType.label,
      rate: safeRate,
      halfUnits: halfUnits,
      count: halfUnits / 2,
      payInHalfYen: payInHalfYen,
      amount: payInHalfYen / 2
    };
  }

  function calculateEntryTotals(counts, rates) {
    var safeCounts = counts && typeof counts === 'object' ? counts : {};
    var safeRates = normalizeRates(rates);
    var lines = [];
    var totalHalfUnits = 0;
    var totalPayInHalfYen = 0;

    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      var room = ROOM_TYPES[i];
      var rawCount = Object.prototype.hasOwnProperty.call(safeCounts, room.id)
        ? safeCounts[room.id]
        : 0;
      var line = calculateRoomLine(room, rawCount, safeRates[room.id]);
      lines.push(line);
      totalHalfUnits += line.halfUnits;
      totalPayInHalfYen += line.payInHalfYen;
    }

    return {
      lines: lines,
      totalHalfUnits: totalHalfUnits,
      totalRooms: totalHalfUnits / 2,
      totalPayInHalfYen: totalPayInHalfYen,
      totalPay: totalPayInHalfYen / 2
    };
  }

  function calculateMonthlySummary(entriesMap, yearMonth, rates) {
    var safeRates = normalizeRates(rates);
    var safeEntries = entriesMap && typeof entriesMap === 'object' ? entriesMap : {};
    var prefix = String(yearMonth || '') + '-';

    var halfUnitsByRoom = {};
    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      halfUnitsByRoom[ROOM_TYPES[i].id] = 0;
    }

    var matchingDates = Object.keys(safeEntries)
      .filter(function (dateKey) {
        return dateKey.indexOf(prefix) === 0 && safeEntries[dateKey] && safeEntries[dateKey].counts;
      })
      .sort();

    for (var d = 0; d < matchingDates.length; d += 1) {
      var entry = safeEntries[matchingDates[d]];
      for (var r = 0; r < ROOM_TYPES.length; r += 1) {
        var id = ROOM_TYPES[r].id;
        var val = Object.prototype.hasOwnProperty.call(entry.counts, id) ? entry.counts[id] : 0;
        halfUnitsByRoom[id] += toHalfRoomUnits(val);
      }
    }

    var breakdown = [];
    var totalHalfUnits = 0;
    var totalPayInHalfYen = 0;

    for (var j = 0; j < ROOM_TYPES.length; j += 1) {
      var room = ROOM_TYPES[j];
      var roomHalfUnits = halfUnitsByRoom[room.id];
      var rate = safeRates[room.id];
      var payInHalfYen = roomHalfUnits * rate;
      breakdown.push({
        id: room.id,
        label: room.label,
        rate: rate,
        halfUnits: roomHalfUnits,
        count: roomHalfUnits / 2,
        payInHalfYen: payInHalfYen,
        amount: payInHalfYen / 2
      });
      totalHalfUnits += roomHalfUnits;
      totalPayInHalfYen += payInHalfYen;
    }

    return {
      yearMonth: yearMonth,
      daysWorked: matchingDates.length,
      entryDates: matchingDates,
      breakdown: breakdown,
      totalHalfUnits: totalHalfUnits,
      totalRooms: totalHalfUnits / 2,
      totalPayInHalfYen: totalPayInHalfYen,
      totalPay: totalPayInHalfYen / 2
    };
  }

  function formatNumberWithCommas(intVal) {
    return String(intVal).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function formatYenFromHalfYen(payInHalfYen) {
    if (!Number.isSafeInteger(payInHalfYen) || payInHalfYen < 0) {
      return '¥0';
    }
    var wholeYen = Math.floor(payInHalfYen / 2);
    var hasHalf = payInHalfYen % 2 !== 0;
    return '¥' + formatNumberWithCommas(wholeYen) + (hasHalf ? '.5' : '');
  }

  function formatYen(amount) {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      return '¥0';
    }
    var halfYen = Math.round(amount * 2);
    return formatYenFromHalfYen(halfYen);
  }

  function formatRoomCount(count) {
    if (typeof count !== 'number' || !Number.isFinite(count)) {
      return '0';
    }
    var halfUnits = Math.round(count * 2);
    if (halfUnits % 2 === 0) {
      return String(halfUnits / 2);
    }
    return String(Math.floor(halfUnits / 2)) + '.5';
  }

  function formatPlainAmountFromHalfYen(payInHalfYen) {
    if (!Number.isSafeInteger(payInHalfYen) || payInHalfYen < 0) {
      return '0';
    }
    var wholeYen = Math.floor(payInHalfYen / 2);
    var hasHalf = payInHalfYen % 2 !== 0;
    return String(wholeYen) + (hasHalf ? '.5' : '');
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

  function exportEntriesToCsv(entriesMap, rates) {
    var safeEntries = entriesMap && typeof entriesMap === 'object' ? entriesMap : {};
    var safeRates = normalizeRates(rates);

    var headers = ['Date'];
    for (var i = 0; i < ROOM_TYPES.length; i += 1) {
      headers.push(ROOM_TYPES[i].label);
    }
    headers.push('Total Rooms', 'Total Earnings (JPY)', 'Created At', 'Updated At');

    var rows = [headers.map(escapeCsvCell).join(',')];

    var dates = Object.keys(safeEntries)
      .filter(function (d) { return safeEntries[d] && safeEntries[d].counts; })
      .sort(function (a, b) { return b.localeCompare(a); });

    for (var d = 0; d < dates.length; d += 1) {
      var dateStr = dates[d];
      var entry = safeEntries[dateStr];
      var totals = calculateEntryTotals(entry.counts, safeRates);
      var cells = [dateStr];

      for (var r = 0; r < totals.lines.length; r += 1) {
        cells.push(formatRoomCount(totals.lines[r].count));
      }

      cells.push(
        formatRoomCount(totals.totalRooms),
        formatPlainAmountFromHalfYen(totals.totalPayInHalfYen),
        entry.createdAt || '',
        entry.updatedAt || ''
      );

      rows.push(cells.map(escapeCsvCell).join(','));
    }

    return rows.join('\r\n');
  }

  function getMonthlyDailySeries(entriesMap, yearMonth, rates) {
    var safeEntries = entriesMap && typeof entriesMap === 'object' ? entriesMap : {};
    var safeRates = normalizeRates(rates);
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
      if (entry && entry.counts) {
        var totals = calculateEntryTotals(entry.counts, safeRates);
        series.push({
          day: day,
          dateStr: dateStr,
          hasEntry: true,
          totalRooms: totals.totalRooms,
          totalPayInHalfYen: totals.totalPayInHalfYen
        });
      } else {
        series.push({
          day: day,
          dateStr: dateStr,
          hasEntry: false,
          totalRooms: 0,
          totalPayInHalfYen: 0
        });
      }
    }
    return series;
  }

  return {
    ROOM_TYPES: ROOM_TYPES,
    ROOM_IDS: ROOM_IDS,
    ROOM_CATEGORIES: ROOM_CATEGORIES,
    DEFAULT_RATES: DEFAULT_RATES,
    createEmptyCounts: createEmptyCounts,
    cloneDefaultRates: cloneDefaultRates,
    parseRoomCount: parseRoomCount,
    toHalfRoomUnits: toHalfRoomUnits,
    fromHalfRoomUnits: fromHalfRoomUnits,
    validateRate: validateRate,
    normalizeRates: normalizeRates,
    calculateRoomLine: calculateRoomLine,
    calculateEntryTotals: calculateEntryTotals,
    calculateMonthlySummary: calculateMonthlySummary,
    getMonthlyDailySeries: getMonthlyDailySeries,
    formatYenFromHalfYen: formatYenFromHalfYen,
    formatYen: formatYen,
    formatRoomCount: formatRoomCount,
    escapeCsvCell: escapeCsvCell,
    exportEntriesToCsv: exportEntriesToCsv
  };
}));
