(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./calculations'),
      require('./shifts'),
      require('./hourly')
    );
  } else {
    root.HKSpreadsheet = factory(root.HKCalculations, root.HKShifts, root.HKHourly);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (calculations, shifts, hourly) {
  'use strict';

  var MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
  var MAX_IMPORT_ROWS = 2000;

  function normalizeHeaderKey(rawHeader) {
    if (rawHeader === null || rawHeader === undefined) {
      return '';
    }
    return String(rawHeader)
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
  }

  function buildHeaderLookup() {
    var lookup = Object.create(null);
    lookup.date = 'date';
    lookup.workdate = 'date';
    lookup.entrydate = 'date';

    for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
      var room = calculations.ROOM_TYPES[i];
      lookup[normalizeHeaderKey(room.id)] = room.id;
      lookup[normalizeHeaderKey(room.label)] = room.id;
    }

    // Common variations users might type manually
    lookup['kingout'] = 'king_out';
    lookup['kinglinen'] = 'king_linen';
    lookup['kinglinenchange'] = 'king_linen';
    lookup['twinout'] = 'twin_out';
    lookup['twinlinen'] = 'twin_linen';
    lookup['twinlinenchange'] = 'twin_linen';
    lookup['king/twineco'] = 'king_twin_eco';
    lookup['kingtwineco'] = 'king_twin_eco';
    lookup['stout'] = 'st_out';
    lookup['stlinen'] = 'st_linen';
    lookup['stlinenchange'] = 'st_linen';
    lookup['steco'] = 'st_eco';
    lookup['exb'] = 'exb';

    return lookup;
  }

  function formatDateCellToYmd(cellValue) {
    if (cellValue === null || cellValue === undefined) {
      return null;
    }

    if (cellValue instanceof Date) {
      if (Number.isNaN(cellValue.getTime())) {
        return null;
      }
      // read-excel-file parses Excel date cells as UTC midnight Date objects
      var y = cellValue.getUTCFullYear();
      var m = cellValue.getUTCMonth() + 1;
      var d = cellValue.getUTCDate();
      var candidate =
        String(y).padStart(4, '0') + '-' +
        String(m).padStart(2, '0') + '-' +
        String(d).padStart(2, '0');
      return shifts.isValidDateStr(candidate) ? candidate : null;
    }

    if (typeof cellValue === 'number' && Number.isFinite(cellValue)) {
      // Handle Excel serial date numbers (1900 epoch with Excel leap year offset)
      if (cellValue > 20000 && cellValue < 100000) {
        var utcMs = Math.round((cellValue - 25569) * 86400 * 1000);
        var dt = new Date(utcMs);
        if (!Number.isNaN(dt.getTime())) {
          var serialYmd =
            String(dt.getUTCFullYear()).padStart(4, '0') + '-' +
            String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
            String(dt.getUTCDate()).padStart(2, '0');
          if (shifts.isValidDateStr(serialYmd)) {
            return serialYmd;
          }
        }
      }
      return null;
    }

    if (typeof cellValue === 'string') {
      var trimmed = cellValue.replace(/^\uFEFF/, '').replace(/^'/, '').trim();
      if (!trimmed) {
        return null;
      }
      // Normalize YYYY/MM/DD or YYYY-M-D to YYYY-MM-DD
      var slashOrDash = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
      if (slashOrDash) {
        var padded =
          slashOrDash[1] + '-' +
          slashOrDash[2].padStart(2, '0') + '-' +
          slashOrDash[3].padStart(2, '0');
        return shifts.isValidDateStr(padded) ? padded : null;
      }
      return shifts.isValidDateStr(trimmed) ? trimmed : null;
    }

    return null;
  }

  function isRowCompletelyEmpty(row) {
    if (!Array.isArray(row) || row.length === 0) {
      return true;
    }
    for (var i = 0; i < row.length; i += 1) {
      var cell = row[i];
      if (cell !== null && cell !== undefined && String(cell).trim() !== '') {
        return false;
      }
    }
    return true;
  }

  function parseCsvText(csvText) {
    if (typeof csvText !== 'string') {
      throw new Error('CSV input must be text.');
    }
    var text = csvText.replace(/^\uFEFF/, '');
    var rows = [];
    var currentRow = [];
    var currentCell = '';
    var inQuotes = false;

    for (var i = 0; i < text.length; i += 1) {
      var ch = text.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < text.length && text.charAt(i + 1) === '"') {
            currentCell += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell);
        currentCell = '';
      } else if (ch === '\r') {
        if (i + 1 < text.length && text.charAt(i + 1) === '\n') {
          i += 1;
        }
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else if (ch === '\n') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }

    if (inQuotes) {
      throw new Error('CSV file has an unclosed quotation mark.');
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell);
      rows.push(currentRow);
    }

    return rows;
  }

  function parseSpreadsheetRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return {
        validEntries: [],
        errors: ['The uploaded file is empty. Download the sample Excel template first.'],
        totalRows: 0
      };
    }

    // Find first non-empty row as header
    var headerRowIdx = -1;
    for (var r = 0; r < rows.length; r += 1) {
      if (!isRowCompletelyEmpty(rows[r])) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      return {
        validEntries: [],
        errors: ['The uploaded sheet contains no data.'],
        totalRows: 0
      };
    }

    var headerRow = rows[headerRowIdx];
    var lookup = buildHeaderLookup();
    var colMap = Object.create(null);
    var dateColIdx = -1;

    for (var c = 0; c < headerRow.length; c += 1) {
      var normalized = normalizeHeaderKey(headerRow[c]);
      if (!normalized) continue;
      var mapped = lookup[normalized];
      if (mapped === 'date' && dateColIdx === -1) {
        dateColIdx = c;
      } else if (mapped && mapped !== 'date' && colMap[mapped] === undefined) {
        colMap[mapped] = c;
      }
    }

    var errors = [];
    if (dateColIdx === -1) {
      errors.push('Missing required "Date" column in the header row.');
    }

    var matchedRoomCount = Object.keys(colMap).length;
    if (matchedRoomCount === 0) {
      errors.push('No recognized room type columns found (e.g., King-OUT, Twin-OUT, EXB). Use the sample Excel template.');
    }

    if (errors.length > 0) {
      return {
        validEntries: [],
        errors: errors,
        totalRows: 0
      };
    }

    var dataRows = rows.slice(headerRowIdx + 1);
    if (dataRows.length > MAX_IMPORT_ROWS) {
      return {
        validEntries: [],
        errors: ['File contains too many rows (' + String(dataRows.length) + '). Maximum allowed per import is ' + String(MAX_IMPORT_ROWS) + ' rows.'],
        totalRows: dataRows.length
      };
    }

    var validEntries = [];
    var seenDates = Object.create(null);
    var nonEmptyCount = 0;

    for (var idx = 0; idx < dataRows.length; idx += 1) {
      var row = dataRows[idx];
      var excelRowNumber = headerRowIdx + 2 + idx;
      if (isRowCompletelyEmpty(row)) {
        continue;
      }
      nonEmptyCount += 1;

      var rawDate = row[dateColIdx];
      var dateStr = formatDateCellToYmd(rawDate);
      if (!dateStr) {
        errors.push('Row ' + String(excelRowNumber) + ': Invalid or missing Date (expected YYYY-MM-DD, e.g., 2026-11-15).');
        continue;
      }

      if (seenDates[dateStr]) {
        errors.push('Row ' + String(excelRowNumber) + ': Duplicate date ' + dateStr + ' found in file.');
        continue;
      }
      seenDates[dateStr] = true;

      var counts = calculations.createEmptyCounts();
      var rowValid = true;

      for (var rt = 0; rt < calculations.ROOM_TYPES.length; rt += 1) {
        var room = calculations.ROOM_TYPES[rt];
        var colIdx = colMap[room.id];
        if (colIdx === undefined) {
          counts[room.id] = 0;
          continue;
        }
        var rawCell = row[colIdx];
        if (rawCell === null || rawCell === undefined || String(rawCell).trim() === '') {
          counts[room.id] = 0;
          continue;
        }

        var cellForParse = typeof rawCell === 'string'
          ? rawCell.replace(/^'/, '').trim()
          : rawCell;

        var parsed = calculations.parseRoomCount(cellForParse);
        if (!parsed.valid) {
          errors.push('Row ' + String(excelRowNumber) + ' (' + room.label + '): ' + parsed.error);
          rowValid = false;
        } else {
          counts[room.id] = parsed.value;
        }
      }

      if (rowValid) {
        validEntries.push({
          date: dateStr,
          counts: counts
        });
      }
    }

    if (nonEmptyCount === 0) {
      errors.push('No data rows found below the header row. Add at least one entry row before importing.');
    }

    return {
      validEntries: validEntries,
      errors: errors,
      totalRows: nonEmptyCount
    };
  }

  function buildSampleWorkbookSheets(referenceDateStr) {
    var baseDate = shifts.isValidDateStr(referenceDateStr)
      ? referenceDateStr
      : shifts.getTodayInTokyo();
    var prevDate = shifts.addDays(baseDate, -1);

    var headerRow = [{
      value: 'Date',
      fontWeight: 'bold',
      backgroundColor: '#172031',
      textColor: '#8CE06C',
      align: 'center'
    }];

    var columns = [{ width: 15 }];
    for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
      var label = calculations.ROOM_TYPES[i].label;
      headerRow.push({
        value: label,
        fontWeight: 'bold',
        backgroundColor: '#172031',
        textColor: '#F0F6FC',
        align: 'center'
      });
      columns.push({ width: Math.max(12, label.length + 3) });
    }

    var sampleRow1 = [
      { value: prevDate, type: String, format: '@' },
      { value: 4, type: Number },
      { value: 2, type: Number },
      { value: 3.5, type: Number },
      { value: 1, type: Number },
      { value: 2, type: Number },
      { value: 0, type: Number },
      { value: 0, type: Number },
      { value: 0, type: Number },
      { value: 1, type: Number }
    ];

    var sampleRow2 = [
      { value: baseDate, type: String, format: '@' },
      { value: 5, type: Number },
      { value: 1, type: Number },
      { value: 4, type: Number },
      { value: 2.5, type: Number },
      { value: 3, type: Number },
      { value: 1, type: Number },
      { value: 0, type: Number },
      { value: 1, type: Number },
      { value: 0, type: Number }
    ];

    var instructionsSheet = [
      [
        { value: 'Field / Rule', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#8CE06C' },
        { value: 'Instructions for Housekeeping Points Excel Import', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC' }
      ],
      ['Date column', 'Required. Use YYYY-MM-DD (e.g., 2026-11-28) or standard Excel Date cells. Each row must have a unique date.'],
      ['Room count columns', 'Non-negative multiples of 0.5 only (0, 0.5, 1, 1.5, ... up to 999). Leave empty cells blank to treat as 0.'],
      ['Example rows', 'Replace or edit the two sample rows on the "Entries" sheet before uploading back into Housekeeping Points.'],
      ['Rates & Totals', 'Do not enter yen totals manually; earnings are calculated automatically from your Settings rates.']
    ];

    return [
      {
        sheet: 'Entries',
        data: [headerRow, sampleRow1, sampleRow2],
        columns: columns,
        stickyRowsCount: 1
      },
      {
        sheet: 'Instructions',
        data: instructionsSheet,
        columns: [{ width: 24 }, { width: 88 }]
      }
    ];
  }

  function parseTimeCellToHm(cellValue) {
    if (cellValue === null || cellValue === undefined) {
      return null;
    }

    if (cellValue instanceof Date) {
      if (Number.isNaN(cellValue.getTime())) {
        return null;
      }
      var h = cellValue.getUTCHours();
      var m = cellValue.getUTCMinutes();
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    if (typeof cellValue === 'number' && Number.isFinite(cellValue)) {
      if (cellValue >= 0 && cellValue < 1) {
        var totalMins = Math.round(cellValue * 1440);
        if (totalMins >= 1440) totalMins = 1439;
        var nh = Math.floor(totalMins / 60);
        var nm = totalMins % 60;
        return String(nh).padStart(2, '0') + ':' + String(nm).padStart(2, '0');
      }
      return null;
    }

    if (typeof cellValue === 'string') {
      var trimmed = cellValue.replace(/^\uFEFF/, '').replace(/^'/, '').trim();
      if (!trimmed) return null;
      var match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
      if (!match) return null;
      var hr = Number(match[1]);
      var mn = Number(match[2]);
      if (hr < 0 || hr > 23 || mn < 0 || mn > 59) return null;
      return String(hr).padStart(2, '0') + ':' + String(mn).padStart(2, '0');
    }

    return null;
  }

  function parseOvernightFlag(cellValue) {
    if (cellValue === true) return true;
    if (cellValue === false || cellValue === null || cellValue === undefined) return false;
    var s = String(cellValue).trim().toLowerCase();
    return s === 'yes' || s === 'true' || s === '1' || s === 'y';
  }

  function parseHourlySpreadsheetRows(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return {
        validEntries: [],
        errors: ['The uploaded file is empty. Download the sample Hourly Excel template first.'],
        totalRows: 0
      };
    }

    var headerRowIdx = -1;
    for (var r = 0; r < rows.length; r += 1) {
      if (!isRowCompletelyEmpty(rows[r])) {
        headerRowIdx = r;
        break;
      }
    }
    if (headerRowIdx === -1) {
      return {
        validEntries: [],
        errors: ['The uploaded sheet contains no data.'],
        totalRows: 0
      };
    }

    var headerRow = rows[headerRowIdx];
    var colMap = Object.create(null);
    for (var c = 0; c < headerRow.length; c += 1) {
      var key = normalizeHeaderKey(headerRow[c]);
      if (!key) continue;
      if ((key === 'date' || key === 'workdate' || key === 'entrydate') && colMap.date === undefined) {
        colMap.date = c;
      } else if ((key === 'starttime' || key === 'start') && colMap.startTime === undefined) {
        colMap.startTime = c;
      } else if ((key === 'endtime' || key === 'end') && colMap.endTime === undefined) {
        colMap.endTime = c;
      } else if ((key === 'break(min)' || key === 'breakmin' || key === 'breakminutes' || key === 'break') && colMap.breakMinutes === undefined) {
        colMap.breakMinutes = c;
      } else if ((key === 'overnight' || key === 'nextday') && colMap.overnight === undefined) {
        colMap.overnight = c;
      } else if ((key === 'note' || key === 'notes' || key === 'memo') && colMap.note === undefined) {
        colMap.note = c;
      }
    }

    var errors = [];
    if (colMap.date === undefined) errors.push('Missing required "Date" column.');
    if (colMap.startTime === undefined) errors.push('Missing required "Start Time" column.');
    if (colMap.endTime === undefined) errors.push('Missing required "End Time" column.');
    if (errors.length > 0) {
      return { validEntries: [], errors: errors, totalRows: 0 };
    }

    var dataRows = rows.slice(headerRowIdx + 1);
    if (dataRows.length > MAX_IMPORT_ROWS) {
      return {
        validEntries: [],
        errors: ['File contains too many rows (' + String(dataRows.length) + '). Maximum allowed is ' + String(MAX_IMPORT_ROWS) + '.'],
        totalRows: dataRows.length
      };
    }

    var validEntries = [];
    var seenDates = Object.create(null);
    var nonEmptyCount = 0;

    for (var idx = 0; idx < dataRows.length; idx += 1) {
      var row = dataRows[idx];
      var excelRowNumber = headerRowIdx + 2 + idx;
      if (isRowCompletelyEmpty(row)) {
        continue;
      }
      nonEmptyCount += 1;

      var dateStr = formatDateCellToYmd(row[colMap.date]);
      if (!dateStr) {
        errors.push('Row ' + String(excelRowNumber) + ': Invalid or missing Date (expected YYYY-MM-DD).');
        continue;
      }
      if (seenDates[dateStr]) {
        errors.push('Row ' + String(excelRowNumber) + ': Duplicate date ' + dateStr + ' found in file.');
        continue;
      }
      seenDates[dateStr] = true;

      var startTime = parseTimeCellToHm(row[colMap.startTime]);
      var endTime = parseTimeCellToHm(row[colMap.endTime]);
      var breakCell = colMap.breakMinutes !== undefined ? row[colMap.breakMinutes] : 0;
      var breakMinutes = (breakCell === null || breakCell === undefined || String(breakCell).trim() === '') ? 0 : breakCell;
      var overnight = colMap.overnight !== undefined ? parseOvernightFlag(row[colMap.overnight]) : false;
      var noteCell = colMap.note !== undefined ? row[colMap.note] : '';
      var note = noteCell === null || noteCell === undefined ? '' : String(noteCell).replace(/^'/, '').trim();

      var parsed = hourly.parseHourlyEntry({
        startTime: startTime || '',
        endTime: endTime || '',
        breakMinutes: breakMinutes,
        overnight: overnight,
        note: note
      });

      if (!parsed.valid) {
        errors.push('Row ' + String(excelRowNumber) + ': ' + parsed.error);
      } else {
        validEntries.push({
          date: dateStr,
          startTime: parsed.entry.startTime,
          endTime: parsed.entry.endTime,
          breakMinutes: parsed.entry.breakMinutes,
          overnight: parsed.entry.overnight,
          note: parsed.entry.note
        });
      }
    }

    if (nonEmptyCount === 0) {
      errors.push('No data rows found below the header row.');
    }

    return {
      validEntries: validEntries,
      errors: errors,
      totalRows: nonEmptyCount
    };
  }

  function buildHourlySampleWorkbookSheets(referenceDateStr) {
    var baseDate = shifts.isValidDateStr(referenceDateStr)
      ? referenceDateStr
      : shifts.getTodayInTokyo();
    var prevDate = shifts.addDays(baseDate, -1);

    var headerRow = [
      { value: 'Date', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#7DD3FC', align: 'center' },
      { value: 'Start Time', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC', align: 'center' },
      { value: 'End Time', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC', align: 'center' },
      { value: 'Break (min)', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC', align: 'center' },
      { value: 'Overnight', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC', align: 'center' },
      { value: 'Note', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC', align: 'center' }
    ];

    var columns = [
      { width: 15 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 12 },
      { width: 28 }
    ];

    var sampleRow1 = [
      { value: prevDate, type: String, format: '@' },
      { value: '09:00', type: String, format: '@' },
      { value: '15:30', type: String, format: '@' },
      { value: 30, type: Number },
      { value: 'No', type: String },
      { value: 'Standard morning shift', type: String }
    ];

    var sampleRow2 = [
      { value: baseDate, type: String, format: '@' },
      { value: '09:00', type: String, format: '@' },
      { value: '18:30', type: String, format: '@' },
      { value: 60, type: Number },
      { value: 'No', type: String },
      { value: '8.5h shift with overtime', type: String }
    ];

    var instructionsSheet = [
      [
        { value: 'Field / Rule', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#7DD3FC' },
        { value: 'Instructions for Hourly System Excel Import', fontWeight: 'bold', backgroundColor: '#172031', textColor: '#F0F6FC' }
      ],
      ['Date column', 'Required. YYYY-MM-DD (e.g., 2026-11-28) or standard Excel Date cell.'],
      ['Start / End Time', 'Required. 24-hour HH:MM format (e.g., 09:00, 17:30).'],
      ['Break (min)', 'Whole number of break minutes (0 to 720). Blank is treated as 0.'],
      ['Overnight', 'Optional. Use "Yes" if the shift ends after midnight on the following day.'],
      ['Pay Calculation', 'Do not enter yen amounts manually; pay and overtime are calculated from your Hourly Settings.']
    ];

    return [
      {
        sheet: 'Hourly Entries',
        data: [headerRow, sampleRow1, sampleRow2],
        columns: columns,
        stickyRowsCount: 1
      },
      {
        sheet: 'Instructions',
        data: instructionsSheet,
        columns: [{ width: 24 }, { width: 88 }]
      }
    ];
  }

  return {
    MAX_IMPORT_FILE_BYTES: MAX_IMPORT_FILE_BYTES,
    MAX_IMPORT_ROWS: MAX_IMPORT_ROWS,
    formatDateCellToYmd: formatDateCellToYmd,
    parseTimeCellToHm: parseTimeCellToHm,
    parseCsvText: parseCsvText,
    parseSpreadsheetRows: parseSpreadsheetRows,
    buildSampleWorkbookSheets: buildSampleWorkbookSheets,
    parseHourlySpreadsheetRows: parseHourlySpreadsheetRows,
    buildHourlySampleWorkbookSheets: buildHourlySampleWorkbookSheets
  };
}));
