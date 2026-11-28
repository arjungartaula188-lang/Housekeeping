(function () {
  'use strict';

  var calc = window.HKCalculations;
  var hourlyApi = window.HKHourly;
  var shifts = window.HKShifts;
  var spreadsheetApi = window.HKSpreadsheet;
  var storageApi = window.HKStorage;
  var cloudBackupApi = window.HKCloudBackup;
  var photoApi = window.HKPhoto;

  var ENV_PREF_KEY = 'hk_payment_env_pref_v1';

  var env = storageApi.detectRuntimeEnvironment(window);
  var adapter = storageApi.createStorageAdapter({ window: window });

  var state = {
    mode: env.mode,
    nativeBridge: env.nativeBridge,
    aiConfigured: false,
    paymentEnv: 'point',
    activeTab: 'daily',
    settings: storageApi.createDefaultData().settings,
    entries: {},
    hourlyEntries: {},
    daily: {
      selectedDate: shifts.getTodayInTokyo(),
      activeRoomCategory: 'all',
      halfUnits: {},
      rawInputs: {},
      rowErrors: {},
      isSaving: false,
      photo: {
        dataUrl: null,
        imageBase64: null,
        mimeType: null,
        analyzing: false,
        result: null
      }
    },
    hourlyDaily: {
      selectedDate: shifts.getTodayInTokyo(),
      startTime: '09:00',
      endTime: '15:00',
      breakMinutes: '0',
      overnight: false,
      note: '',
      isSaving: false
    },
    settingsCategory: 'all',
    monthly: {
      selectedMonth: shifts.getCurrentMonthInTokyo()
    },
    hourlyMonthly: {
      selectedMonth: shifts.getCurrentMonthInTokyo()
    },
    settingsDraft: {
      shifts: {
        weekdays: [],
        extraDates: [],
        notificationTime: '18:00',
        timezone: 'Asia/Tokyo'
      },
      calendarMonth: shifts.getCurrentMonthInTokyo()
    },
    importDraft: null,
    hourlyImportDraft: null,
    cloud: {
      supported: false,
      user: null,
      hasToken: false,
      isBusy: false,
      statusMessage: '',
      error: '',
      remoteFile: null,
      remoteBackup: null,
      checkedOnce: false
    },
    modalResolve: null
  };

  var dom = {};

  function cacheDom() {
    dom.headerAccountBtn = document.getElementById('header-account-btn');
    dom.headerAccountLabel = document.getElementById('header-account-label');
    dom.headerClock = document.getElementById('header-jst-clock');
    dom.feedbackBanner = document.getElementById('feedback-banner');
    dom.feedbackMessage = document.getElementById('feedback-message');
    dom.feedbackClose = document.getElementById('feedback-close');
    dom.fatalBanner = document.getElementById('storage-fatal-banner');
    dom.fatalText = document.getElementById('storage-fatal-text');

    dom.envSwitchBtns = document.querySelectorAll('.env-switch-btn');
    dom.desktopNavBtns = document.querySelectorAll('.desktop-nav-btn');
    dom.mobileNavBtns = document.querySelectorAll('.mobile-nav-btn');
    dom.envScopedElements = document.querySelectorAll('[data-env-scope]');
    dom.tabButtons = document.querySelectorAll('[data-tab]');
    dom.screens = {
      daily: document.getElementById('screen-daily'),
      history: document.getElementById('screen-history'),
      monthly: document.getElementById('screen-monthly'),
      settings: document.getElementById('screen-settings'),
      hourlyDaily: document.getElementById('screen-hourly-daily'),
      hourlyHistory: document.getElementById('screen-hourly-history'),
      hourlyMonthly: document.getElementById('screen-hourly-monthly')
    };

    // Daily Entry (Point System)
    dom.dailyStatusLine = document.getElementById('daily-status-line');
    dom.entryDateInput = document.getElementById('entry-date-input');
    dom.prevDayBtn = document.getElementById('prev-day-btn');
    dom.nextDayBtn = document.getElementById('next-day-btn');
    dom.todayBtn = document.getElementById('today-btn');

    dom.photoFixHint = document.getElementById('photo-fix-hint');
    dom.attachPhotoBtn = document.getElementById('attach-photo-btn');
    dom.worksheetFileInput = document.getElementById('worksheet-file-input');
    dom.photoWorkspace = document.getElementById('photo-workspace');
    dom.photoPreviewImg = document.getElementById('photo-preview-img');
    dom.photoStatusText = document.getElementById('photo-status-text');
    dom.analyzePhotoBtn = document.getElementById('analyze-photo-btn');
    dom.clearPhotoBtn = document.getElementById('clear-photo-btn');
    dom.photoResultBox = document.getElementById('photo-result-box');
    dom.photoResultTitle = document.getElementById('photo-result-title');
    dom.photoResultMeta = document.getElementById('photo-result-meta');
    dom.photoResultNotes = document.getElementById('photo-result-notes');
    dom.photoResultList = document.getElementById('photo-result-list');
    dom.applyPhotoBtn = document.getElementById('apply-photo-btn');
    dom.dismissPhotoResultBtn = document.getElementById('dismiss-photo-result-btn');

    dom.roomCategoryFilter = document.getElementById('room-category-filter');
    dom.roomCategoryBtns = document.querySelectorAll('[data-room-category]');
    dom.roomRowsContainer = document.getElementById('room-rows-container');
    dom.dailyTotalRooms = document.getElementById('daily-total-rooms');
    dom.dailyTotalEarnings = document.getElementById('daily-total-earnings');
    dom.dailyValidationSummary = document.getElementById('daily-validation-summary');
    dom.saveEntryBtn = document.getElementById('save-entry-btn');
    dom.stickyTotalBar = document.getElementById('sticky-total-bar');
    dom.stickyTotalText = document.getElementById('sticky-total-text');
    dom.stickySaveBtn = document.getElementById('sticky-save-btn');

    // Daily Entry (Hourly System)
    dom.hourlyStatusLine = document.getElementById('hourly-status-line');
    dom.hourlyRateHint = document.getElementById('hourly-rate-hint');
    dom.hourlyEntryDateInput = document.getElementById('hourly-entry-date-input');
    dom.hourlyPrevDayBtn = document.getElementById('hourly-prev-day-btn');
    dom.hourlyNextDayBtn = document.getElementById('hourly-next-day-btn');
    dom.hourlyTodayBtn = document.getElementById('hourly-today-btn');
    dom.hourlyStartInput = document.getElementById('hourly-start-input');
    dom.hourlyEndInput = document.getElementById('hourly-end-input');
    dom.hourlyOvernightInput = document.getElementById('hourly-overnight-input');
    dom.hourlyBreakInput = document.getElementById('hourly-break-input');
    dom.hourlyBreakPresets = document.querySelectorAll('[data-break-preset]');
    dom.hourlyNoteInput = document.getElementById('hourly-note-input');
    dom.hourlyFormError = document.getElementById('hourly-form-error');
    dom.hourlyDeleteEntryBtn = document.getElementById('hourly-delete-entry-btn');
    dom.hourlyTotalDuration = document.getElementById('hourly-total-duration');
    dom.hourlyRegularSummary = document.getElementById('hourly-regular-summary');
    dom.hourlyOvertimeRow = document.getElementById('hourly-overtime-row');
    dom.hourlyOvertimeSummary = document.getElementById('hourly-overtime-summary');
    dom.hourlyTotalEarnings = document.getElementById('hourly-total-earnings');
    dom.hourlySaveEntryBtn = document.getElementById('hourly-save-entry-btn');

    // History (Point System)
    dom.historySummaryLine = document.getElementById('history-summary-line');
    dom.exportSampleXlsxBtn = document.getElementById('export-sample-xlsx-btn');
    dom.importDataBtn = document.getElementById('import-data-btn');
    dom.importFileInput = document.getElementById('import-file-input');
    dom.exportCsvBtn = document.getElementById('export-csv-btn');
    dom.historyImportPanel = document.getElementById('history-import-panel');
    dom.importFileTitle = document.getElementById('import-file-title');
    dom.importSummaryText = document.getElementById('import-summary-text');
    dom.importModeRow = document.getElementById('import-mode-row');
    dom.importModeOverwrite = document.getElementById('import-mode-overwrite');
    dom.importModeSkip = document.getElementById('import-mode-skip');
    dom.importErrorsList = document.getElementById('import-errors-list');
    dom.importPreviewWrap = document.getElementById('import-preview-wrap');
    dom.importPreviewBody = document.getElementById('import-preview-body');
    dom.confirmImportBtn = document.getElementById('confirm-import-btn');
    dom.cancelImportBtn = document.getElementById('cancel-import-btn');
    dom.historyEmpty = document.getElementById('history-empty');
    dom.historyGoDailyBtn = document.getElementById('history-go-daily-btn');
    dom.historyList = document.getElementById('history-list');

    // History (Hourly System)
    dom.hourlyHistorySummaryLine = document.getElementById('hourly-history-summary-line');
    dom.hourlyExportSampleXlsxBtn = document.getElementById('hourly-export-sample-xlsx-btn');
    dom.hourlyImportDataBtn = document.getElementById('hourly-import-data-btn');
    dom.hourlyImportFileInput = document.getElementById('hourly-import-file-input');
    dom.hourlyExportCsvBtn = document.getElementById('hourly-export-csv-btn');
    dom.hourlyImportPanel = document.getElementById('hourly-import-panel');
    dom.hourlyImportFileTitle = document.getElementById('hourly-import-file-title');
    dom.hourlyImportSummaryText = document.getElementById('hourly-import-summary-text');
    dom.hourlyImportModeRow = document.getElementById('hourly-import-mode-row');
    dom.hourlyImportModeOverwrite = document.getElementById('hourly-import-mode-overwrite');
    dom.hourlyImportModeSkip = document.getElementById('hourly-import-mode-skip');
    dom.hourlyImportErrorsList = document.getElementById('hourly-import-errors-list');
    dom.hourlyImportPreviewWrap = document.getElementById('hourly-import-preview-wrap');
    dom.hourlyImportPreviewBody = document.getElementById('hourly-import-preview-body');
    dom.hourlyConfirmImportBtn = document.getElementById('hourly-confirm-import-btn');
    dom.hourlyCancelImportBtn = document.getElementById('hourly-cancel-import-btn');
    dom.hourlyHistoryEmpty = document.getElementById('hourly-history-empty');
    dom.hourlyHistoryGoDailyBtn = document.getElementById('hourly-history-go-daily-btn');
    dom.hourlyHistoryList = document.getElementById('hourly-history-list');

    // Monthly (Point System)
    dom.monthlyPicker = document.getElementById('monthly-picker');
    dom.monthlyYearSelect = document.getElementById('monthly-year-select');
    dom.monthlyMonthSelect = document.getElementById('monthly-month-select');
    dom.prevMonthBtn = document.getElementById('prev-month-btn');
    dom.nextMonthBtn = document.getElementById('next-month-btn');
    dom.currentMonthBtn = document.getElementById('current-month-btn');
    dom.monthlyDisplayLabel = document.getElementById('monthly-display-label');
    dom.monthlyDaysWorked = document.getElementById('monthly-days-worked');
    dom.monthlyTotalRooms = document.getElementById('monthly-total-rooms');
    dom.monthlyTotalEarnings = document.getElementById('monthly-total-earnings');
    dom.monthlyChartSubtitle = document.getElementById('monthly-chart-subtitle');
    dom.monthlyChartReadout = document.getElementById('monthly-chart-readout');
    dom.monthlyChartContainer = document.getElementById('monthly-chart-container');
    dom.monthlyBreakdownBody = document.getElementById('monthly-breakdown-body');
    dom.monthlyFootRooms = document.getElementById('monthly-foot-rooms');
    dom.monthlyFootEarnings = document.getElementById('monthly-foot-earnings');

    // Monthly (Hourly System)
    dom.hourlyMonthlyPicker = document.getElementById('hourly-monthly-picker');
    dom.hourlyMonthlyYearSelect = document.getElementById('hourly-monthly-year-select');
    dom.hourlyMonthlyMonthSelect = document.getElementById('hourly-monthly-month-select');
    dom.hourlyPrevMonthBtn = document.getElementById('hourly-prev-month-btn');
    dom.hourlyNextMonthBtn = document.getElementById('hourly-next-month-btn');
    dom.hourlyCurrentMonthBtn = document.getElementById('hourly-current-month-btn');
    dom.hourlyMonthlyDisplayLabel = document.getElementById('hourly-monthly-display-label');
    dom.hourlyMonthlyDaysWorked = document.getElementById('hourly-monthly-days-worked');
    dom.hourlyMonthlyTotalHours = document.getElementById('hourly-monthly-total-hours');
    dom.hourlyMonthlyTotalEarnings = document.getElementById('hourly-monthly-total-earnings');
    dom.hourlyChartSubtitle = document.getElementById('hourly-chart-subtitle');
    dom.hourlyChartReadout = document.getElementById('hourly-chart-readout');
    dom.hourlyChartContainer = document.getElementById('hourly-chart-container');
    dom.hourlyMonthlyBreakdownBody = document.getElementById('hourly-monthly-breakdown-body');
    dom.hourlyMonthlyFootHours = document.getElementById('hourly-monthly-foot-hours');
    dom.hourlyMonthlyFootOvertime = document.getElementById('hourly-monthly-foot-overtime');
    dom.hourlyMonthlyFootEarnings = document.getElementById('hourly-monthly-foot-earnings');

    // Settings
    dom.settingsCategoryNav = document.getElementById('settings-category-nav');
    dom.settingsCategoryBtns = document.querySelectorAll('[data-settings-category]');
    dom.settingsSections = document.querySelectorAll('.settings-section[data-settings-cat]');

    dom.hourlySettingsForm = document.getElementById('hourly-settings-form');
    dom.hourlyRateInput = document.getElementById('hourly-rate-input');
    dom.hourlyDefaultBreakInput = document.getElementById('hourly-default-break-input');
    dom.hourlyOvertimeEnabledInput = document.getElementById('hourly-overtime-enabled-input');
    dom.hourlyOvertimePercentInput = document.getElementById('hourly-overtime-percent-input');
    dom.hourlySettingsError = document.getElementById('hourly-settings-error');
    dom.saveHourlySettingsBtn = document.getElementById('save-hourly-settings-btn');

    dom.ratesForm = document.getElementById('rates-form');
    dom.ratesFields = document.getElementById('rates-fields');
    dom.ratesError = document.getElementById('rates-error');
    dom.saveRatesBtn = document.getElementById('save-rates-btn');

    dom.fixNoForm = document.getElementById('fixno-form');
    dom.fixNoInput = document.getElementById('fixno-input');
    dom.fixNoError = document.getElementById('fixno-error');
    dom.saveFixNoBtn = document.getElementById('save-fixno-btn');

    dom.weekdayToggles = document.getElementById('weekday-toggles');
    dom.shiftTimeInput = document.getElementById('shift-time-input');
    dom.extraDatesList = document.getElementById('extra-dates-list');
    dom.notifStatusText = document.getElementById('notification-status-text');
    dom.notifPermActions = document.getElementById('notification-permission-actions');
    dom.reqNotifPermBtn = document.getElementById('req-notif-perm-btn');
    dom.openAlarmSettingsBtn = document.getElementById('open-alarm-settings-btn');
    dom.shiftsError = document.getElementById('shifts-error');
    dom.saveShiftsBtn = document.getElementById('save-shifts-btn');
    dom.calPrevBtn = document.getElementById('cal-prev-btn');
    dom.calNextBtn = document.getElementById('cal-next-btn');
    dom.calMonthLabel = document.getElementById('cal-month-label');
    dom.shiftCalendarGrid = document.getElementById('shift-calendar-grid');

    dom.aiModelForm = document.getElementById('ai-model-form');
    dom.aiModelInput = document.getElementById('ai-model-input');
    dom.aiModelError = document.getElementById('ai-model-error');
    dom.saveAiBtn = document.getElementById('save-ai-btn');
    dom.aiKeyStatusText = document.getElementById('ai-key-status-text');
    dom.aiWebModeNote = document.getElementById('ai-web-mode-note');
    dom.aiAndroidKeyControls = document.getElementById('ai-android-key-controls');
    dom.androidApiKeyInput = document.getElementById('android-api-key-input');
    dom.androidApiKeyError = document.getElementById('android-api-key-error');
    dom.saveAndroidKeyBtn = document.getElementById('save-android-key-btn');
    dom.clearAndroidKeyBtn = document.getElementById('clear-android-key-btn');

    // Cloud Backup & Google Auth
    dom.cloudBackupSection = document.getElementById('cloud-backup-section');
    dom.googleUnavailableNote = document.getElementById('google-unavailable-note');
    dom.googleSignedOutBox = document.getElementById('google-signed-out-box');
    dom.googleSigninBtn = document.getElementById('google-signin-btn');
    dom.googleSignedInBox = document.getElementById('google-signed-in-box');
    dom.googleUserAvatar = document.getElementById('google-user-avatar');
    dom.googleUserName = document.getElementById('google-user-name');
    dom.googleUserEmail = document.getElementById('google-user-email');
    dom.googleDriveBadge = document.getElementById('google-drive-badge');
    dom.googleSignoutBtn = document.getElementById('google-signout-btn');
    dom.googleReconnectRow = document.getElementById('google-reconnect-row');
    dom.googleReconnectBtn = document.getElementById('google-reconnect-btn');
    dom.googleDriveControls = document.getElementById('google-drive-controls');
    dom.driveBackupBtn = document.getElementById('drive-backup-btn');
    dom.driveCheckBtn = document.getElementById('drive-check-btn');
    dom.driveBackupMeta = document.getElementById('drive-backup-meta');
    dom.driveBackupTitle = document.getElementById('drive-backup-title');
    dom.driveBackupDetails = document.getElementById('drive-backup-details');
    dom.driveRestoreActions = document.getElementById('drive-restore-actions');
    dom.driveRestoreMergeBtn = document.getElementById('drive-restore-merge-btn');
    dom.driveRestoreReplaceBtn = document.getElementById('drive-restore-replace-btn');
    dom.cloudBackupError = document.getElementById('cloud-backup-error');

    // Modal
    dom.modalBackdrop = document.getElementById('app-modal-backdrop');
    dom.modalTitle = document.getElementById('modal-title');
    dom.modalBody = document.getElementById('modal-body');
    dom.modalCancelBtn = document.getElementById('modal-cancel-btn');
    dom.modalConfirmBtn = document.getElementById('modal-confirm-btn');
  }

  function showFeedback(message, type) {
    dom.feedbackBanner.className = 'feedback-banner is-' + (type || 'success');
    dom.feedbackMessage.textContent = message;
    dom.feedbackBanner.hidden = false;
  }

  function hideFeedback() {
    dom.feedbackBanner.hidden = true;
    dom.feedbackMessage.textContent = '';
  }

  function showConfirmModal(options) {
    return new Promise(function (resolve) {
      state.modalResolve = resolve;
      dom.modalTitle.textContent = options.title || 'Confirm';
      dom.modalBody.textContent = options.message || '';
      dom.modalCancelBtn.textContent = options.cancelLabel || 'Cancel';
      dom.modalConfirmBtn.textContent = options.confirmLabel || 'Confirm';
      dom.modalConfirmBtn.className = 'btn ' + (options.confirmClass || 'btn-danger');
      dom.modalBackdrop.hidden = false;
      dom.modalConfirmBtn.focus();
    });
  }

  function closeModal(result) {
    dom.modalBackdrop.hidden = true;
    var resolver = state.modalResolve;
    state.modalResolve = null;
    if (resolver) {
      resolver(Boolean(result));
    }
  }

  function updateHeaderClock() {
    var now = shifts.getTokyoNowParts();
    dom.headerClock.textContent = shifts.formatDisplayDate(now.dateStr) + ' · ' + now.timeStr + ' JST';
  }

  function getSavedCountsForDate(dateStr) {
    var existing = state.entries[dateStr];
    if (existing && existing.counts) {
      return existing.counts;
    }
    return calc.createEmptyCounts();
  }

  function hasUnsavedDailyChanges() {
    var savedCounts = getSavedCountsForDate(state.daily.selectedDate);
    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      var id = calc.ROOM_TYPES[i].id;
      if (state.daily.rowErrors[id]) {
        return true;
      }
      var currentHalfUnits = state.daily.halfUnits[id] || 0;
      var savedHalfUnits = calc.toHalfRoomUnits(
        Object.prototype.hasOwnProperty.call(savedCounts, id) ? savedCounts[id] : 0
      );
      if (currentHalfUnits !== savedHalfUnits) {
        return true;
      }
    }
    return false;
  }

  function loadDateIntoDailyForm(dateStr) {
    state.daily.selectedDate = dateStr;
    dom.entryDateInput.value = dateStr;

    var sourceCounts = getSavedCountsForDate(dateStr);
    state.daily.halfUnits = {};
    state.daily.rawInputs = {};
    state.daily.rowErrors = {};

    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      var id = calc.ROOM_TYPES[i].id;
      var val = Object.prototype.hasOwnProperty.call(sourceCounts, id) ? sourceCounts[id] : 0;
      var units = calc.toHalfRoomUnits(val);
      state.daily.halfUnits[id] = units;
      state.daily.rawInputs[id] = calc.formatRoomCount(units / 2);
      state.daily.rowErrors[id] = null;
    }

    clearWorksheetPhoto();
    renderDailyScreen();
  }

  function buildCurrentCountsFromDailyForm() {
    var counts = {};
    var errors = [];
    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      var room = calc.ROOM_TYPES[i];
      var parsed = calc.parseRoomCount(state.daily.rawInputs[room.id]);
      if (!parsed.valid) {
        state.daily.rowErrors[room.id] = parsed.error;
        errors.push(room.label + ': ' + parsed.error);
      } else {
        state.daily.rowErrors[room.id] = null;
        state.daily.halfUnits[room.id] = parsed.halfUnits;
        counts[room.id] = parsed.value;
      }
    }
    return { counts: counts, errors: errors };
  }

  function updateDailyLiveTotals() {
    var counts = {};
    var hasErrors = false;
    var firstError = '';

    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      var room = calc.ROOM_TYPES[i];
      var id = room.id;
      if (state.daily.rowErrors[id]) {
        hasErrors = true;
        if (!firstError) {
          firstError = room.label + ': ' + state.daily.rowErrors[id];
        }
      }
      counts[id] = (state.daily.halfUnits[id] || 0) / 2;
    }

    var totals = calc.calculateEntryTotals(counts, state.settings.rates);
    var formattedRooms = calc.formatRoomCount(totals.totalRooms);
    var formattedPay = calc.formatYenFromHalfYen(totals.totalPayInHalfYen);

    var prevEarnings = dom.dailyTotalEarnings.textContent;
    dom.dailyTotalRooms.textContent = formattedRooms;
    dom.dailyTotalEarnings.textContent = formattedPay;
    dom.stickyTotalText.textContent = 'Total rooms: ' + formattedRooms + ' · ' + formattedPay;

    if (prevEarnings && prevEarnings !== formattedPay) {
      dom.dailyTotalEarnings.classList.remove('is-pulsing');
      void dom.dailyTotalEarnings.offsetWidth;
      dom.dailyTotalEarnings.classList.add('is-pulsing');
    }

    // Update each row subtotal & minus button disabled state
    var linesById = {};
    for (var j = 0; j < totals.lines.length; j += 1) {
      var line = totals.lines[j];
      linesById[line.id] = line;
      var rowEl = dom.roomRowsContainer.querySelector('[data-room-id="' + line.id + '"]');
      if (rowEl) {
        var rateLineEl = rowEl.querySelector('.room-rate');
        var rateText = calc.formatYen(line.rate) + ' / room';
        if (line.halfUnits > 0) {
          rateText += ' · ' + calc.formatYenFromHalfYen(line.payInHalfYen);
        }
        rateLineEl.textContent = rateText;

        var minusBtn = rowEl.querySelector('.stepper-minus');
        if (minusBtn) {
          minusBtn.disabled = (state.daily.halfUnits[line.id] || 0) <= 0;
        }
      }
    }

    // Update each room category group subtotal
    if (Array.isArray(calc.ROOM_CATEGORIES)) {
      for (var c = 0; c < calc.ROOM_CATEGORIES.length; c += 1) {
        var cat = calc.ROOM_CATEGORIES[c];
        var catHalfUnits = 0;
        var catHalfYen = 0;
        for (var rIdx = 0; rIdx < cat.roomIds.length; rIdx += 1) {
          var catLine = linesById[cat.roomIds[rIdx]];
          if (catLine) {
            catHalfUnits += catLine.halfUnits;
            catHalfYen += catLine.payInHalfYen;
          }
        }
        var summaryEl = dom.roomRowsContainer.querySelector('[data-group-summary="' + cat.id + '"]');
        if (summaryEl) {
          var catRooms = catHalfUnits / 2;
          var roomsUnit = catRooms === 1 ? ' room' : ' rooms';
          summaryEl.textContent = calc.formatRoomCount(catRooms) + roomsUnit + ' · ' + calc.formatYenFromHalfYen(catHalfYen);
        }
      }
    }

    if (hasErrors) {
      dom.dailyValidationSummary.textContent = firstError;
      dom.dailyValidationSummary.hidden = false;
    } else {
      dom.dailyValidationSummary.textContent = '';
      dom.dailyValidationSummary.hidden = true;
    }

    dom.saveEntryBtn.disabled = state.daily.isSaving || hasErrors;
    if (state.paymentEnv === 'point') {
      dom.stickySaveBtn.disabled = state.daily.isSaving || hasErrors;
    }

    updateDailyStatusLine();
  }

  function updateDailyStatusLine() {
    var selectedDate = state.daily.selectedDate;
    var existing = state.entries[selectedDate];
    var parts = [shifts.formatDisplayDate(selectedDate)];

    if (hasUnsavedDailyChanges()) {
      parts.push('Unsaved changes');
    } else if (existing) {
      parts.push('Saved entry');
    } else {
      parts.push('New entry (not saved yet)');
    }

    if (selectedDate === shifts.getTodayInTokyo()) {
      parts.push('Today in Japan');
    }

    dom.dailyStatusLine.textContent = parts.join(' · ');
  }

  function renderRoomCategoryFilter() {
    var activeCat = state.daily.activeRoomCategory || 'all';
    if (dom.roomCategoryBtns) {
      for (var b = 0; b < dom.roomCategoryBtns.length; b += 1) {
        var btn = dom.roomCategoryBtns[b];
        var isActive = btn.getAttribute('data-room-category') === activeCat;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }
    var groups = dom.roomRowsContainer.querySelectorAll('.room-category-group');
    for (var g = 0; g < groups.length; g += 1) {
      var groupCat = groups[g].getAttribute('data-room-category');
      groups[g].hidden = activeCat !== 'all' && groupCat !== activeCat;
    }
  }

  function createRoomRowElement(room) {
    var row = document.createElement('div');
    row.className = 'room-row';
    row.setAttribute('data-room-id', room.id);

    var main = document.createElement('div');
    main.className = 'room-row-main';

    var info = document.createElement('div');
    info.className = 'room-info';

    var nameSpan = document.createElement('span');
    nameSpan.className = 'room-name';
    nameSpan.textContent = room.label;

    var rateSpan = document.createElement('span');
    rateSpan.className = 'room-rate tabular-num';
    rateSpan.textContent = calc.formatYen(state.settings.rates[room.id]) + ' / room';

    info.appendChild(nameSpan);
    info.appendChild(rateSpan);

    var stepper = document.createElement('div');
    stepper.className = 'room-stepper';

    var minusBtn = document.createElement('button');
    minusBtn.type = 'button';
    minusBtn.className = 'stepper-btn stepper-minus';
    minusBtn.textContent = '−';
    minusBtn.setAttribute('aria-label', 'Decrease ' + room.label + ' by 0.5');

    var input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'stepper-input';
    input.value = state.daily.rawInputs[room.id] || '0';
    input.setAttribute('aria-label', room.label + ' count');

    var plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.className = 'stepper-btn stepper-plus';
    plusBtn.textContent = '+';
    plusBtn.setAttribute('aria-label', 'Increase ' + room.label + ' by 1');

    var errEl = document.createElement('p');
    errEl.className = 'inline-error';
    errEl.hidden = !state.daily.rowErrors[room.id];
    if (state.daily.rowErrors[room.id]) {
      errEl.textContent = state.daily.rowErrors[room.id];
      input.classList.add('is-invalid');
    }

    minusBtn.addEventListener('click', function () {
      var current = state.daily.halfUnits[room.id] || 0;
      var next = Math.max(0, current - 1);
      state.daily.halfUnits[room.id] = next;
      state.daily.rawInputs[room.id] = calc.formatRoomCount(next / 2);
      state.daily.rowErrors[room.id] = null;
      input.value = state.daily.rawInputs[room.id];
      input.classList.remove('is-invalid');
      errEl.hidden = true;
      updateDailyLiveTotals();
    });

    plusBtn.addEventListener('click', function () {
      var current = state.daily.halfUnits[room.id] || 0;
      var next = Math.min(999 * 2, current + 2);
      state.daily.halfUnits[room.id] = next;
      state.daily.rawInputs[room.id] = calc.formatRoomCount(next / 2);
      state.daily.rowErrors[room.id] = null;
      input.value = state.daily.rawInputs[room.id];
      input.classList.remove('is-invalid');
      errEl.hidden = true;
      updateDailyLiveTotals();
    });

    input.addEventListener('input', function () {
      state.daily.rawInputs[room.id] = input.value;
      var parsed = calc.parseRoomCount(input.value);
      if (parsed.valid) {
        state.daily.halfUnits[room.id] = parsed.halfUnits;
        state.daily.rowErrors[room.id] = null;
        input.classList.remove('is-invalid');
        errEl.hidden = true;
      } else {
        state.daily.rowErrors[room.id] = parsed.error;
        input.classList.add('is-invalid');
        errEl.textContent = parsed.error;
        errEl.hidden = false;
      }
      updateDailyLiveTotals();
    });

    input.addEventListener('blur', function () {
      var parsed = calc.parseRoomCount(input.value);
      if (parsed.valid) {
        var formatted = calc.formatRoomCount(parsed.value);
        state.daily.rawInputs[room.id] = formatted;
        input.value = formatted;
      }
    });

    stepper.appendChild(minusBtn);
    stepper.appendChild(input);
    stepper.appendChild(plusBtn);

    main.appendChild(info);
    main.appendChild(stepper);

    row.appendChild(main);
    row.appendChild(errEl);
    return row;
  }

  function renderRoomRows() {
    dom.roomRowsContainer.innerHTML = '';

    var roomsById = {};
    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      roomsById[calc.ROOM_TYPES[i].id] = calc.ROOM_TYPES[i];
    }

    var categories = Array.isArray(calc.ROOM_CATEGORIES)
      ? calc.ROOM_CATEGORIES
      : [{ id: 'all', label: 'Rooms', roomIds: calc.ROOM_IDS }];

    for (var c = 0; c < categories.length; c += 1) {
      var cat = categories[c];
      var group = document.createElement('div');
      group.className = 'room-category-group';
      group.setAttribute('data-room-category', cat.id);

      var groupHeader = document.createElement('div');
      groupHeader.className = 'room-group-header';

      var groupTitle = document.createElement('span');
      groupTitle.className = 'room-group-title';
      groupTitle.textContent = cat.label;

      var groupSummary = document.createElement('span');
      groupSummary.className = 'room-group-summary tabular-num';
      groupSummary.setAttribute('data-group-summary', cat.id);
      groupSummary.textContent = '0 rooms · ¥0';

      groupHeader.appendChild(groupTitle);
      groupHeader.appendChild(groupSummary);
      group.appendChild(groupHeader);

      for (var r = 0; r < cat.roomIds.length; r += 1) {
        var room = roomsById[cat.roomIds[r]];
        if (room) {
          group.appendChild(createRoomRowElement(room));
        }
      }

      dom.roomRowsContainer.appendChild(group);
    }

    renderRoomCategoryFilter();
  }

  function renderDailyScreen() {
    dom.photoFixHint.textContent = 'Attach a photo of your worksheet to read room counts for FIX No. ' + state.settings.fixNo + '.';
    renderRoomRows();
    updateDailyLiveTotals();
    renderPhotoWorkspace();
  }

  function clearWorksheetPhoto() {
    state.daily.photo = {
      dataUrl: null,
      imageBase64: null,
      mimeType: null,
      analyzing: false,
      result: null
    };
    if (dom.worksheetFileInput) {
      dom.worksheetFileInput.value = '';
    }
    renderPhotoWorkspace();
  }

  function renderPhotoWorkspace() {
    var photo = state.daily.photo;
    if (!photo.dataUrl) {
      dom.photoWorkspace.hidden = true;
      dom.photoResultBox.hidden = true;
      return;
    }

    dom.photoWorkspace.hidden = false;
    dom.photoWorkspace.classList.toggle('is-analyzing', Boolean(photo.analyzing));
    dom.photoPreviewImg.src = photo.dataUrl;
    dom.analyzePhotoBtn.disabled = photo.analyzing;
    dom.clearPhotoBtn.disabled = photo.analyzing;
    dom.analyzePhotoBtn.textContent = photo.analyzing ? 'Reading Worksheet...' : 'Read Worksheet (FIX No. ' + state.settings.fixNo + ')';

    if (photo.analyzing) {
      dom.photoStatusText.textContent = 'Analyzing worksheet for FIX No. ' + state.settings.fixNo + ' using ' + state.settings.ai.model + '...';
    } else if (photo.result) {
      dom.photoStatusText.textContent = 'Analysis complete. Review detected counts before applying.';
    } else {
      dom.photoStatusText.textContent = 'Photo attached. Press Read Worksheet to extract counts (does not save automatically).';
    }

    if (!photo.result) {
      dom.photoResultBox.hidden = true;
      return;
    }

    dom.photoResultBox.hidden = false;
    dom.photoResultTitle.textContent = photo.result.fixNoFound
      ? 'Detected Counts for FIX No. ' + (photo.result.fixNo || state.settings.fixNo)
      : 'Detected Worksheet Counts';
    dom.photoResultMeta.textContent = photo.result.model || state.settings.ai.model;
    dom.photoResultNotes.textContent = photo.result.notes || (
      photo.result.fixNoFound
        ? 'Verify each room count below, then apply to the form.'
        : 'FIX No. ' + state.settings.fixNo + ' was not explicitly confirmed on the sheet. Please verify the numbers before applying.'
    );

    dom.photoResultList.innerHTML = '';
    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      var room = calc.ROOM_TYPES[i];
      var countVal = photo.result.counts[room.id] || 0;
      var item = document.createElement('div');
      item.className = 'photo-result-item';
      var labelSpan = document.createElement('span');
      labelSpan.textContent = room.label;
      var valSpan = document.createElement('strong');
      valSpan.className = 'tabular-num';
      valSpan.textContent = calc.formatRoomCount(countVal);
      item.appendChild(labelSpan);
      item.appendChild(valSpan);
      dom.photoResultList.appendChild(item);
    }
  }

  async function handleSaveDailyEntry() {
    if (state.daily.isSaving) {
      return;
    }

    var dateStr = dom.entryDateInput.value;
    if (!shifts.isValidDateStr(dateStr)) {
      showFeedback('Select a valid calendar date in YYYY-MM-DD format.', 'error');
      return;
    }
    state.daily.selectedDate = dateStr;

    var built = buildCurrentCountsFromDailyForm();
    if (built.errors.length > 0) {
      renderRoomRows();
      updateDailyLiveTotals();
      showFeedback(built.errors[0], 'error');
      return;
    }

    state.daily.isSaving = true;
    updateDailyLiveTotals();
    dom.saveEntryBtn.textContent = 'Saving...';

    try {
      var savedEntry = await adapter.saveEntry(dateStr, built.counts);
      state.entries[savedEntry.date] = savedEntry;
      for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
        var id = calc.ROOM_TYPES[i].id;
        var units = calc.toHalfRoomUnits(savedEntry.counts[id]);
        state.daily.halfUnits[id] = units;
        state.daily.rawInputs[id] = calc.formatRoomCount(units / 2);
        state.daily.rowErrors[id] = null;
      }
      var totals = calc.calculateEntryTotals(savedEntry.counts, state.settings.rates);
      showFeedback(
        'Saved ' + shifts.formatDisplayDate(savedEntry.date) + ' · ' +
        calc.formatRoomCount(totals.totalRooms) + ' rooms · ' +
        calc.formatYenFromHalfYen(totals.totalPayInHalfYen) + '.',
        'success'
      );
      renderHistoryScreen();
      renderMonthlyScreen();
    } catch (err) {
      showFeedback(err && err.message ? err.message : 'Failed to save entry.', 'error');
    } finally {
      state.daily.isSaving = false;
      dom.saveEntryBtn.textContent = 'Save Entry';
      renderRoomRows();
      updateDailyLiveTotals();
    }
  }

  async function requestDateChange(nextDate) {
    if (!shifts.isValidDateStr(nextDate)) {
      showFeedback('Please enter a valid date.', 'error');
      dom.entryDateInput.value = state.daily.selectedDate;
      return;
    }
    if (nextDate === state.daily.selectedDate) {
      return;
    }
    if (hasUnsavedDailyChanges()) {
      var discard = await showConfirmModal({
        title: 'Discard Unsaved Changes?',
        message: 'You have unsaved room counts for ' + shifts.formatDisplayDate(state.daily.selectedDate) + '. Switch dates and discard your edits?',
        cancelLabel: 'Keep Editing',
        confirmLabel: 'Discard Changes',
        confirmClass: 'btn-danger'
      });
      if (!discard) {
        dom.entryDateInput.value = state.daily.selectedDate;
        return;
      }
    }
    loadDateIntoDailyForm(nextDate);
  }

  function getActiveScreenKey(tab, paymentEnv) {
    if (tab === 'settings') {
      return 'settings';
    }
    if (paymentEnv === 'hourly') {
      if (tab === 'history') return 'hourlyHistory';
      if (tab === 'monthly') return 'hourlyMonthly';
      return 'hourlyDaily';
    }
    if (tab === 'history') return 'history';
    if (tab === 'monthly') return 'monthly';
    return 'daily';
  }

  function syncActiveScreensAndEnv() {
    var isHourly = state.paymentEnv === 'hourly';
    document.documentElement.setAttribute('data-payment-env', state.paymentEnv);

    if (dom.envSwitchBtns) {
      for (var eIdx = 0; eIdx < dom.envSwitchBtns.length; eIdx += 1) {
        var envBtn = dom.envSwitchBtns[eIdx];
        var isEnvActive = envBtn.getAttribute('data-payment-env') === state.paymentEnv;
        envBtn.classList.toggle('is-active', isEnvActive);
        envBtn.setAttribute('aria-pressed', isEnvActive ? 'true' : 'false');
      }
    }

    if (dom.desktopNavBtns) {
      for (var dIdx = 0; dIdx < dom.desktopNavBtns.length; dIdx += 1) {
        var navBtn = dom.desktopNavBtns[dIdx];
        var navTab = navBtn.getAttribute('data-tab');
        if (navTab === 'daily') {
          navBtn.textContent = isHourly ? 'Hourly Register' : 'Room Register';
        } else if (navTab === 'history') {
          navBtn.textContent = isHourly ? 'Hourly History' : 'Work History';
        } else if (navTab === 'monthly') {
          navBtn.textContent = isHourly ? 'Hourly Payslip' : 'Monthly Payslip';
        }
      }
    }

    var activeScreenKey = getActiveScreenKey(state.activeTab, state.paymentEnv);
    for (var key in dom.screens) {
      if (Object.prototype.hasOwnProperty.call(dom.screens, key) && dom.screens[key]) {
        dom.screens[key].hidden = key !== activeScreenKey;
      }
    }

    for (var i = 0; i < dom.tabButtons.length; i += 1) {
      var btn = dom.tabButtons[i];
      var isActive = btn.getAttribute('data-tab') === state.activeTab;
      btn.classList.toggle('is-active', isActive);
    }

    dom.stickyTotalBar.hidden = state.activeTab !== 'daily';
    dom.stickySaveBtn.textContent = isHourly ? 'Save Shift' : 'Save';
    if (isHourly) {
      updateHourlyLiveTotals();
    } else {
      updateDailyLiveTotals();
    }

    renderSettingsCategoryFilter();
  }

  async function switchPaymentEnv(nextEnv) {
    var normalized = nextEnv === 'hourly' ? 'hourly' : 'point';
    if (normalized === state.paymentEnv) {
      return;
    }

    if (state.activeTab === 'daily') {
      if (state.paymentEnv === 'point' && hasUnsavedDailyChanges()) {
        var discardPoint = await showConfirmModal({
          title: 'Unsaved Room Register Entry',
          message: 'You have unsaved changes for ' + shifts.formatDisplayDate(state.daily.selectedDate) + '. Switch to Hourly System and discard edits?',
          cancelLabel: 'Stay on Room Register',
          confirmLabel: 'Discard & Switch',
          confirmClass: 'btn-danger'
        });
        if (!discardPoint) {
          return;
        }
        loadDateIntoDailyForm(state.daily.selectedDate);
      } else if (state.paymentEnv === 'hourly' && hasUnsavedHourlyChanges()) {
        var discardHourly = await showConfirmModal({
          title: 'Unsaved Hourly Shift',
          message: 'You have unsaved hourly shift changes for ' + shifts.formatDisplayDate(state.hourlyDaily.selectedDate) + '. Switch to Point System and discard edits?',
          cancelLabel: 'Stay on Hourly Register',
          confirmLabel: 'Discard & Switch',
          confirmClass: 'btn-danger'
        });
        if (!discardHourly) {
          return;
        }
        loadDateIntoHourlyForm(state.hourlyDaily.selectedDate);
      }
    }

    state.paymentEnv = normalized;
    try {
      localStorage.setItem(ENV_PREF_KEY, normalized);
    } catch (_) {
      // Ignore private-browsing storage restrictions
    }

    syncActiveScreensAndEnv();

    if (state.activeTab === 'history') {
      if (normalized === 'hourly') {
        renderHourlyHistoryScreen();
      } else {
        renderHistoryScreen();
      }
    } else if (state.activeTab === 'monthly') {
      if (normalized === 'hourly') {
        renderHourlyMonthlyScreen();
      } else {
        renderMonthlyScreen();
      }
    } else if (state.activeTab === 'settings') {
      renderSettingsScreen();
    }
  }

  async function switchTab(nextTab) {
    if (['daily', 'history', 'monthly', 'settings'].indexOf(nextTab) === -1 || nextTab === state.activeTab) {
      return;
    }

    if (state.activeTab === 'daily') {
      if (state.paymentEnv === 'point' && hasUnsavedDailyChanges()) {
        var discardPoint = await showConfirmModal({
          title: 'Unsaved Room Register Entry',
          message: 'You have unsaved changes for ' + shifts.formatDisplayDate(state.daily.selectedDate) + '. Leave without saving?',
          cancelLabel: 'Stay on Room Register',
          confirmLabel: 'Discard & Leave',
          confirmClass: 'btn-danger'
        });
        if (!discardPoint) {
          return;
        }
        loadDateIntoDailyForm(state.daily.selectedDate);
      } else if (state.paymentEnv === 'hourly' && hasUnsavedHourlyChanges()) {
        var discardHourly = await showConfirmModal({
          title: 'Unsaved Hourly Shift',
          message: 'You have unsaved hourly shift changes for ' + shifts.formatDisplayDate(state.hourlyDaily.selectedDate) + '. Leave without saving?',
          cancelLabel: 'Stay on Hourly Register',
          confirmLabel: 'Discard & Leave',
          confirmClass: 'btn-danger'
        });
        if (!discardHourly) {
          return;
        }
        loadDateIntoHourlyForm(state.hourlyDaily.selectedDate);
      }
    }

    state.activeTab = nextTab;
    syncActiveScreensAndEnv();

    if (nextTab === 'history') {
      if (state.paymentEnv === 'hourly') {
        renderHourlyHistoryScreen();
      } else {
        renderHistoryScreen();
      }
    } else if (nextTab === 'monthly') {
      if (state.paymentEnv === 'hourly') {
        renderHourlyMonthlyScreen();
      } else {
        renderMonthlyScreen();
      }
    } else if (nextTab === 'settings') {
      renderSettingsScreen();
    }
  }

  // History Screen
  function renderHistoryScreen() {
    var dates = Object.keys(state.entries).sort(function (a, b) {
      return b.localeCompare(a);
    });

    if (dates.length === 0) {
      dom.historySummaryLine.textContent = 'No saved work history yet.';
      dom.exportCsvBtn.disabled = true;
      dom.historyEmpty.hidden = false;
      dom.historyList.hidden = true;
      dom.historyList.innerHTML = '';
      return;
    }

    dom.exportCsvBtn.disabled = false;
    dom.historyEmpty.hidden = true;
    dom.historyList.hidden = false;
    dom.historyList.innerHTML = '';

    var grandHalfYen = 0;
    for (var i = 0; i < dates.length; i += 1) {
      (function (dateStr) {
        var entry = state.entries[dateStr];
        var totals = calc.calculateEntryTotals(entry.counts, state.settings.rates);
        grandHalfYen += totals.totalPayInHalfYen;

        var row = document.createElement('div');
        row.className = 'history-row';

        var meta = document.createElement('div');
        meta.className = 'history-meta';

        var dateTitle = document.createElement('strong');
        dateTitle.className = 'history-date';
        dateTitle.textContent = shifts.formatDisplayDate(dateStr);

        var roomsLabel = calc.formatRoomCount(totals.totalRooms) + (totals.totalRooms === 1 ? ' room' : ' rooms');
        var sub = document.createElement('span');
        sub.className = 'history-sub tabular-num';
        sub.textContent = dateStr + ' · ' + roomsLabel;

        meta.appendChild(dateTitle);
        meta.appendChild(sub);

        var right = document.createElement('div');
        right.className = 'history-right';

        var amount = document.createElement('span');
        amount.className = 'history-amount tabular-num';
        amount.textContent = calc.formatYenFromHalfYen(totals.totalPayInHalfYen);

        var actions = document.createElement('div');
        actions.className = 'history-actions';

        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-secondary btn-compact';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', function () {
          loadDateIntoDailyForm(dateStr);
          switchTab('daily');
        });

        var deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-ghost btn-compact';
        deleteBtn.textContent = 'Delete';
        deleteBtn.setAttribute('aria-label', 'Delete entry for ' + dateStr);
        deleteBtn.addEventListener('click', async function () {
          var confirmed = await showConfirmModal({
            title: 'Delete Entry',
            message: 'Delete the saved housekeeping entry for ' + shifts.formatDisplayDate(dateStr) + ' (' + dateStr + ')? This action cannot be undone.',
            cancelLabel: 'Cancel',
            confirmLabel: 'Delete Entry',
            confirmClass: 'btn-danger'
          });
          if (!confirmed) {
            return;
          }
          try {
            await adapter.deleteEntry(dateStr);
            delete state.entries[dateStr];
            if (state.daily.selectedDate === dateStr) {
              loadDateIntoDailyForm(dateStr);
            }
            renderHistoryScreen();
            renderMonthlyScreen();
            showFeedback('Deleted entry for ' + shifts.formatDisplayDate(dateStr) + '.', 'success');
          } catch (err) {
            showFeedback(err && err.message ? err.message : 'Failed to delete entry.', 'error');
          }
        });

        actions.appendChild(editBtn);
        actions.appendChild(deleteBtn);
        right.appendChild(amount);
        right.appendChild(actions);

        row.appendChild(meta);
        row.appendChild(right);
        dom.historyList.appendChild(row);
      })(dates[i]);
    }

    dom.historySummaryLine.textContent =
      String(dates.length) + (dates.length === 1 ? ' saved day' : ' saved days') +
      ' · Total across all entries: ' + calc.formatYenFromHalfYen(grandHalfYen);
  }

  // Monthly Summary Screen
  function populateMonthlyFallbackSelects() {
    var currentYear = shifts.getTokyoNowParts().year;
    var minYear = currentYear - 5;
    var maxYear = currentYear + 2;

    var entryDates = Object.keys(state.entries);
    for (var i = 0; i < entryDates.length; i += 1) {
      var y = Number(entryDates[i].slice(0, 4));
      if (y < minYear) minYear = y;
      if (y > maxYear) maxYear = y;
    }

    var parsedSelected = shifts.parseMonthStr(state.monthly.selectedMonth);
    if (parsedSelected) {
      if (parsedSelected.year < minYear) minYear = parsedSelected.year;
      if (parsedSelected.year > maxYear) maxYear = parsedSelected.year;
    }

    dom.monthlyYearSelect.innerHTML = '';
    for (var year = maxYear; year >= minYear; year -= 1) {
      var opt = document.createElement('option');
      opt.value = String(year);
      opt.textContent = String(year);
      dom.monthlyYearSelect.appendChild(opt);
    }

    dom.monthlyMonthSelect.innerHTML = '';
    for (var m = 1; m <= 12; m += 1) {
      var mOpt = document.createElement('option');
      mOpt.value = m < 10 ? '0' + String(m) : String(m);
      mOpt.textContent = shifts.MONTH_NAMES[m - 1];
      dom.monthlyMonthSelect.appendChild(mOpt);
    }
  }

  function renderMonthlyScreen() {
    populateMonthlyFallbackSelects();

    var monthStr = state.monthly.selectedMonth;
    if (!shifts.isValidMonthStr(monthStr)) {
      monthStr = shifts.getCurrentMonthInTokyo();
      state.monthly.selectedMonth = monthStr;
    }

    dom.monthlyPicker.value = monthStr;
    dom.monthlyYearSelect.value = monthStr.slice(0, 4);
    dom.monthlyMonthSelect.value = monthStr.slice(5, 7);

    var summary = calc.calculateMonthlySummary(state.entries, monthStr, state.settings.rates);

    dom.monthlyDisplayLabel.textContent = shifts.formatDisplayMonth(monthStr);
    dom.monthlyDaysWorked.textContent = String(summary.daysWorked);
    dom.monthlyTotalRooms.textContent = calc.formatRoomCount(summary.totalRooms);
    dom.monthlyTotalEarnings.textContent = calc.formatYenFromHalfYen(summary.totalPayInHalfYen);

    dom.monthlyBreakdownBody.innerHTML = '';
    for (var i = 0; i < summary.breakdown.length; i += 1) {
      var rowData = summary.breakdown[i];
      var tr = document.createElement('tr');

      var nameTd = document.createElement('td');
      nameTd.textContent = rowData.label;

      var countTd = document.createElement('td');
      countTd.className = 'num-col tabular-num';
      countTd.textContent = calc.formatRoomCount(rowData.count);

      var rateTd = document.createElement('td');
      rateTd.className = 'num-col tabular-num muted-meta';
      rateTd.textContent = calc.formatYen(rowData.rate);

      var earnTd = document.createElement('td');
      earnTd.className = 'num-col tabular-num';
      earnTd.textContent = calc.formatYenFromHalfYen(rowData.payInHalfYen);

      tr.appendChild(nameTd);
      tr.appendChild(countTd);
      tr.appendChild(rateTd);
      tr.appendChild(earnTd);
      dom.monthlyBreakdownBody.appendChild(tr);
    }

    dom.monthlyFootRooms.textContent = calc.formatRoomCount(summary.totalRooms);
    dom.monthlyFootEarnings.textContent = calc.formatYenFromHalfYen(summary.totalPayInHalfYen);

    renderMonthlyChart(monthStr, summary);
  }

  function renderMonthlyChart(monthStr, summary) {
    var container = dom.monthlyChartContainer;
    container.innerHTML = '';

    var series = calc.getMonthlyDailySeries(state.entries, monthStr, state.settings.rates);
    var workedDays = series.filter(function (d) { return d.hasEntry && d.totalRooms > 0; });
    var peakRooms = workedDays.reduce(function (m, d) { return Math.max(m, d.totalRooms); }, 0);

    if (summary.daysWorked > 0) {
      var avgRooms = Math.round((summary.totalRooms / summary.daysWorked) * 10) / 10;
      dom.monthlyChartSubtitle.textContent =
        'Peak: ' + calc.formatRoomCount(peakRooms) + ' rooms · Avg per worked day: ' + String(avgRooms) + ' rooms';
      dom.monthlyChartReadout.textContent = 'Tap or hover a bar for daily details';
    } else {
      dom.monthlyChartSubtitle.textContent = 'Daily room volume across ' + shifts.formatDisplayMonth(monthStr) + '.';
      dom.monthlyChartReadout.textContent = 'No entries recorded for this month';
    }

    if (typeof window.d3 !== 'object' || window.d3 === null) {
      var fallback = document.createElement('p');
      fallback.className = 'chart-empty-note';
      fallback.textContent = 'Chart library unavailable.';
      container.appendChild(fallback);
      return;
    }

    var d3 = window.d3;
    var width = 720;
    var height = 220;
    var margin = { top: 14, right: 14, bottom: 28, left: 36 };
    var innerWidth = width - margin.left - margin.right;
    var innerHeight = height - margin.top - margin.bottom;

    var maxRooms = d3.max(series, function (d) { return d.totalRooms; }) || 0;
    var yMax = Math.max(4, Math.ceil(maxRooms * 1.15));

    var xScale = d3.scaleBand()
      .domain(series.map(function (d) { return d.day; }))
      .range([0, innerWidth])
      .padding(0.24);

    var yScale = d3.scaleLinear()
      .domain([0, yMax])
      .nice(5)
      .range([innerHeight, 0]);

    var svg = d3.select(container)
      .append('svg')
      .attr('class', 'chart-svg')
      .attr('viewBox', '0 0 ' + String(width) + ' ' + String(height))
      .attr('role', 'img')
      .attr('aria-label', 'Bar chart of rooms cleaned by date for ' + shifts.formatDisplayMonth(monthStr));

    var defs = svg.append('defs');
    var barGrad = defs.append('linearGradient')
      .attr('id', 'hk-node-bar-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    barGrad.append('stop').attr('offset', '0%').attr('stop-color', '#8CE06C');
    barGrad.append('stop').attr('offset', '100%').attr('stop-color', '#3E7D34');

    var hoverGrad = defs.append('linearGradient')
      .attr('id', 'hk-node-bar-hover')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    hoverGrad.append('stop').attr('offset', '0%').attr('stop-color', '#B2F598');
    hoverGrad.append('stop').attr('offset', '100%').attr('stop-color', '#5BB247');

    var g = svg.append('g')
      .attr('transform', 'translate(' + String(margin.left) + ',' + String(margin.top) + ')');

    g.append('g')
      .attr('class', 'chart-grid')
      .call(
        d3.axisLeft(yScale)
          .ticks(5)
          .tickSize(-innerWidth)
          .tickFormat('')
      );

    g.append('g')
      .attr('class', 'chart-axis')
      .call(
        d3.axisLeft(yScale)
          .ticks(5)
          .tickFormat(function (v) { return Number.isInteger(v) ? String(v) : ''; })
      );

    g.append('g')
      .attr('class', 'chart-axis')
      .attr('transform', 'translate(0,' + String(innerHeight) + ')')
      .call(
        d3.axisBottom(xScale)
          .tickSizeOuter(0)
      );

    function showDayReadout(d) {
      var label = shifts.formatDisplayDate(d.dateStr);
      if (!d.hasEntry) {
        dom.monthlyChartReadout.textContent = label + ' · No entry';
      } else {
        var rLabel = calc.formatRoomCount(d.totalRooms) + (d.totalRooms === 1 ? ' room' : ' rooms');
        dom.monthlyChartReadout.textContent =
          label + ' · ' + rLabel + ' · ' + calc.formatYenFromHalfYen(d.totalPayInHalfYen);
      }
    }

    var prefersReducedMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    var bars = g.selectAll('.chart-bar-item')
      .data(series)
      .enter()
      .append('rect')
      .attr('class', function (d) {
        return d.hasEntry && d.totalRooms > 0 ? 'chart-bar' : 'chart-bar-empty';
      })
      .attr('x', function (d) { return xScale(d.day); })
      .attr('width', xScale.bandwidth())
      .attr('rx', 3)
      .attr('y', function (d) {
        if (!prefersReducedMotion && d.hasEntry && d.totalRooms > 0) {
          return innerHeight;
        }
        if (d.hasEntry && d.totalRooms > 0) {
          return yScale(d.totalRooms);
        }
        return innerHeight - 3;
      })
      .attr('height', function (d) {
        if (!prefersReducedMotion && d.hasEntry && d.totalRooms > 0) {
          return 0;
        }
        if (d.hasEntry && d.totalRooms > 0) {
          return Math.max(2, innerHeight - yScale(d.totalRooms));
        }
        return 3;
      })
      .attr('tabindex', function (d) { return d.hasEntry ? '0' : null; })
      .attr('aria-label', function (d) {
        return d.dateStr + ': ' + calc.formatRoomCount(d.totalRooms) + ' rooms';
      });

    if (!prefersReducedMotion && typeof bars.transition === 'function') {
      bars.filter(function (d) { return d.hasEntry && d.totalRooms > 0; })
        .transition()
        .duration(320)
        .delay(function (d) { return Math.min(d.day * 7, 180); })
        .ease(d3.easeCubicOut)
        .attr('y', function (d) { return yScale(d.totalRooms); })
        .attr('height', function (d) { return Math.max(2, innerHeight - yScale(d.totalRooms)); });
    }

    bars
      .on('mouseenter', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      })
      .on('focus', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      })
      .on('click', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      });

    if (summary.daysWorked === 0) {
      var note = document.createElement('p');
      note.className = 'chart-empty-note';
      note.textContent = 'Save daily entries in ' + shifts.formatDisplayMonth(monthStr) + ' to see your daily room consistency bars.';
      container.appendChild(note);
    }
  }

  // Hourly System Helpers & Screens
  function getHourlySettings() {
    if (hourlyApi) {
      return hourlyApi.normalizeHourlySettings(state.settings && state.settings.hourly);
    }
    return {
      hourlyRate: 1200,
      defaultBreakMinutes: 0,
      overtimeEnabled: true,
      overtimePercent: 125
    };
  }

  function getSavedHourlyEntryForDate(dateStr) {
    var existing = state.hourlyEntries[dateStr];
    return existing || null;
  }

  function hasUnsavedHourlyChanges() {
    var saved = getSavedHourlyEntryForDate(state.hourlyDaily.selectedDate);
    var defaults = getHourlySettings();
    var targetStart = saved ? saved.startTime : '09:00';
    var targetEnd = saved ? saved.endTime : '15:00';
    var targetBreak = saved ? saved.breakMinutes : defaults.defaultBreakMinutes;
    var targetOvernight = saved ? Boolean(saved.overnight) : false;
    var targetNote = saved && saved.note ? saved.note : '';

    var curBreakTrimmed = String(state.hourlyDaily.breakMinutes || '').trim();
    var curBreakNum = /^\d+$/.test(curBreakTrimmed) ? Number(curBreakTrimmed) : -1;

    return (
      state.hourlyDaily.startTime !== targetStart ||
      state.hourlyDaily.endTime !== targetEnd ||
      curBreakNum !== targetBreak ||
      Boolean(state.hourlyDaily.overnight) !== targetOvernight ||
      String(state.hourlyDaily.note || '').trim() !== targetNote
    );
  }

  function loadDateIntoHourlyForm(dateStr) {
    state.hourlyDaily.selectedDate = dateStr;
    dom.hourlyEntryDateInput.value = dateStr;

    var saved = getSavedHourlyEntryForDate(dateStr);
    var defaults = getHourlySettings();

    state.hourlyDaily.startTime = saved ? saved.startTime : '09:00';
    state.hourlyDaily.endTime = saved ? saved.endTime : '15:00';
    state.hourlyDaily.breakMinutes = String(saved ? saved.breakMinutes : defaults.defaultBreakMinutes);
    state.hourlyDaily.overnight = saved ? Boolean(saved.overnight) : false;
    state.hourlyDaily.note = saved && saved.note ? saved.note : '';

    dom.hourlyStartInput.value = state.hourlyDaily.startTime;
    dom.hourlyEndInput.value = state.hourlyDaily.endTime;
    dom.hourlyBreakInput.value = state.hourlyDaily.breakMinutes;
    dom.hourlyOvernightInput.checked = state.hourlyDaily.overnight;
    dom.hourlyNoteInput.value = state.hourlyDaily.note;

    renderHourlyDailyScreen();
  }

  function updateHourlyStatusLine() {
    var selectedDate = state.hourlyDaily.selectedDate;
    var existing = state.hourlyEntries[selectedDate];
    var parts = [shifts.formatDisplayDate(selectedDate)];

    if (hasUnsavedHourlyChanges()) {
      parts.push('Unsaved changes');
    } else if (existing) {
      parts.push('Saved shift');
    } else {
      parts.push('New shift (not saved yet)');
    }

    if (selectedDate === shifts.getTodayInTokyo()) {
      parts.push('Today in Japan');
    }

    dom.hourlyStatusLine.textContent = parts.join(' · ');
  }

  function updateHourlyLiveTotals() {
    if (!hourlyApi || !dom.hourlyTotalDuration) {
      return;
    }

    var hourlyCfg = getHourlySettings();
    var rawEntry = {
      startTime: state.hourlyDaily.startTime,
      endTime: state.hourlyDaily.endTime,
      breakMinutes: state.hourlyDaily.breakMinutes,
      overnight: Boolean(state.hourlyDaily.overnight),
      note: state.hourlyDaily.note
    };

    var breakTrimmed = String(state.hourlyDaily.breakMinutes || '').trim();
    if (dom.hourlyBreakPresets) {
      for (var bp = 0; bp < dom.hourlyBreakPresets.length; bp += 1) {
        var presetBtn = dom.hourlyBreakPresets[bp];
        var isMatch = presetBtn.getAttribute('data-break-preset') === breakTrimmed;
        presetBtn.classList.toggle('is-active', isMatch);
        presetBtn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      }
    }

    var parsed = hourlyApi.parseHourlyEntry(rawEntry);
    if (!parsed.valid) {
      dom.hourlyFormError.textContent = parsed.error;
      dom.hourlyFormError.hidden = false;
      dom.hourlyTotalDuration.textContent = '0h 00m';
      dom.hourlyRegularSummary.textContent = '0h 00m · ¥0';
      dom.hourlyOvertimeRow.hidden = !hourlyCfg.overtimeEnabled;
      dom.hourlyOvertimeSummary.textContent = '0h 00m · ¥0';
      dom.hourlyTotalEarnings.textContent = '¥0';
      dom.hourlySaveEntryBtn.disabled = true;
      if (state.paymentEnv === 'hourly') {
        dom.stickyTotalText.textContent = 'Hourly shift · Fix input error';
        dom.stickySaveBtn.disabled = true;
      }
      updateHourlyStatusLine();
      return;
    }

    dom.hourlyFormError.textContent = '';
    dom.hourlyFormError.hidden = true;

    var calcRes = hourlyApi.calculateHourlyEntry(parsed.entry, hourlyCfg);
    var workedText = hourlyApi.formatDurationHm(calcRes.workedMinutes);
    var totalPayText = hourlyApi.formatYenFromTimes6000(calcRes.totalPayTimes6000);
    var prevEarnings = dom.hourlyTotalEarnings.textContent;

    dom.hourlyTotalDuration.textContent = workedText;
    dom.hourlyRegularSummary.textContent =
      hourlyApi.formatDurationHm(calcRes.regularMinutes) + ' · ' + hourlyApi.formatYenFromTimes6000(calcRes.regularPayTimes6000);
    dom.hourlyOvertimeRow.hidden = !calcRes.overtimeEnabled;
    dom.hourlyOvertimeSummary.textContent =
      hourlyApi.formatDurationHm(calcRes.overtimeMinutes) + ' · ' + hourlyApi.formatYenFromTimes6000(calcRes.overtimePayTimes6000);
    dom.hourlyTotalEarnings.textContent = totalPayText;

    if (prevEarnings && prevEarnings !== totalPayText) {
      dom.hourlyTotalEarnings.classList.remove('is-pulsing');
      void dom.hourlyTotalEarnings.offsetWidth;
      dom.hourlyTotalEarnings.classList.add('is-pulsing');
    }

    dom.hourlySaveEntryBtn.disabled = Boolean(state.hourlyDaily.isSaving);
    if (state.paymentEnv === 'hourly') {
      dom.stickyTotalText.textContent = 'Worked: ' + workedText + ' · ' + totalPayText;
      dom.stickySaveBtn.disabled = Boolean(state.hourlyDaily.isSaving);
    }

    updateHourlyStatusLine();
  }

  function renderHourlyDailyScreen() {
    if (!hourlyApi || !dom.hourlyRateHint) {
      return;
    }
    var cfg = getHourlySettings();
    var ratePart = 'Base rate: ¥' + String(cfg.hourlyRate).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '/hr';
    var otPart = cfg.overtimeEnabled
      ? ('Overtime (>8h): ' + String(cfg.overtimePercent) + '%')
      : 'Overtime: Disabled';
    dom.hourlyRateHint.textContent = ratePart + ' · ' + otPart + '.';
    dom.hourlyDeleteEntryBtn.hidden = !state.hourlyEntries[state.hourlyDaily.selectedDate];
    updateHourlyLiveTotals();
  }

  async function handleSaveHourlyEntry() {
    if (state.hourlyDaily.isSaving || !hourlyApi) {
      return;
    }
    var dateStr = dom.hourlyEntryDateInput.value;
    if (!shifts.isValidDateStr(dateStr)) {
      showFeedback('Select a valid calendar date in YYYY-MM-DD format.', 'error');
      return;
    }
    state.hourlyDaily.selectedDate = dateStr;

    var parsed = hourlyApi.parseHourlyEntry({
      startTime: state.hourlyDaily.startTime,
      endTime: state.hourlyDaily.endTime,
      breakMinutes: state.hourlyDaily.breakMinutes,
      overnight: Boolean(state.hourlyDaily.overnight),
      note: state.hourlyDaily.note
    });
    if (!parsed.valid) {
      dom.hourlyFormError.textContent = parsed.error;
      dom.hourlyFormError.hidden = false;
      showFeedback(parsed.error, 'error');
      return;
    }

    state.hourlyDaily.isSaving = true;
    dom.hourlySaveEntryBtn.textContent = 'Saving...';
    updateHourlyLiveTotals();

    try {
      var saved = await adapter.saveHourlyEntry(dateStr, parsed.entry);
      state.hourlyEntries[saved.date] = saved;
      var calcRes = hourlyApi.calculateHourlyEntry(saved, getHourlySettings());
      showFeedback(
        'Saved hourly shift ' + shifts.formatDisplayDate(saved.date) + ' · ' +
        hourlyApi.formatDurationHm(calcRes.workedMinutes) + ' · ' +
        hourlyApi.formatYenFromTimes6000(calcRes.totalPayTimes6000) + '.',
        'success'
      );
      renderHourlyDailyScreen();
      renderHourlyHistoryScreen();
      renderHourlyMonthlyScreen();
    } catch (err) {
      showFeedback(err && err.message ? err.message : 'Failed to save hourly shift.', 'error');
    } finally {
      state.hourlyDaily.isSaving = false;
      dom.hourlySaveEntryBtn.textContent = 'Save Shift';
      renderHourlyDailyScreen();
    }
  }

  async function handleDeleteHourlyEntry(targetDate) {
    var dateStr = targetDate || state.hourlyDaily.selectedDate;
    if (!state.hourlyEntries[dateStr]) {
      return;
    }
    var confirmed = await showConfirmModal({
      title: 'Delete Hourly Shift',
      message: 'Delete the saved hourly shift for ' + shifts.formatDisplayDate(dateStr) + ' (' + dateStr + ')? This action cannot be undone.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete Shift',
      confirmClass: 'btn-danger'
    });
    if (!confirmed) {
      return;
    }

    try {
      await adapter.deleteHourlyEntry(dateStr);
      delete state.hourlyEntries[dateStr];
      if (state.hourlyDaily.selectedDate === dateStr) {
        loadDateIntoHourlyForm(dateStr);
      }
      renderHourlyHistoryScreen();
      renderHourlyMonthlyScreen();
      showFeedback('Deleted hourly shift for ' + shifts.formatDisplayDate(dateStr) + '.', 'success');
    } catch (err) {
      showFeedback(err && err.message ? err.message : 'Failed to delete hourly shift.', 'error');
    }
  }

  async function requestHourlyDateChange(nextDate) {
    if (!shifts.isValidDateStr(nextDate)) {
      showFeedback('Please enter a valid date.', 'error');
      dom.hourlyEntryDateInput.value = state.hourlyDaily.selectedDate;
      return;
    }
    if (nextDate === state.hourlyDaily.selectedDate) {
      return;
    }
    if (hasUnsavedHourlyChanges()) {
      var discard = await showConfirmModal({
        title: 'Discard Unsaved Hourly Changes?',
        message: 'You have unsaved shift edits for ' + shifts.formatDisplayDate(state.hourlyDaily.selectedDate) + '. Switch dates and discard edits?',
        cancelLabel: 'Keep Editing',
        confirmLabel: 'Discard Changes',
        confirmClass: 'btn-danger'
      });
      if (!discard) {
        dom.hourlyEntryDateInput.value = state.hourlyDaily.selectedDate;
        return;
      }
    }
    loadDateIntoHourlyForm(nextDate);
  }

  function formatShiftRangeLabel(entry) {
    return entry.startTime + ' – ' + entry.endTime + (entry.overnight ? ' (+1d)' : '');
  }

  function renderHourlyHistoryScreen() {
    if (!hourlyApi || !dom.hourlyHistoryList) {
      return;
    }
    var dates = Object.keys(state.hourlyEntries).sort(function (a, b) {
      return b.localeCompare(a);
    });

    if (dates.length === 0) {
      dom.hourlyHistorySummaryLine.textContent = 'No saved hourly shifts yet.';
      dom.hourlyExportCsvBtn.disabled = true;
      dom.hourlyHistoryEmpty.hidden = false;
      dom.hourlyHistoryList.hidden = true;
      dom.hourlyHistoryList.innerHTML = '';
      return;
    }

    dom.hourlyExportCsvBtn.disabled = false;
    dom.hourlyHistoryEmpty.hidden = true;
    dom.hourlyHistoryList.hidden = false;
    dom.hourlyHistoryList.innerHTML = '';

    var cfg = getHourlySettings();
    var totalMinutes = 0;
    var grandPayTimes6000 = 0;

    for (var i = 0; i < dates.length; i += 1) {
      (function (dateStr) {
        var entry = state.hourlyEntries[dateStr];
        var calcRes = hourlyApi.calculateHourlyEntry(entry, cfg);
        totalMinutes += calcRes.workedMinutes;
        grandPayTimes6000 += calcRes.totalPayTimes6000;

        var row = document.createElement('div');
        row.className = 'history-row';

        var meta = document.createElement('div');
        meta.className = 'history-meta';

        var dateTitle = document.createElement('strong');
        dateTitle.className = 'history-date';
        dateTitle.textContent = shifts.formatDisplayDate(dateStr);

        var subParts = [
          dateStr,
          formatShiftRangeLabel(entry),
          'Worked ' + hourlyApi.formatDurationHm(calcRes.workedMinutes),
          'Break ' + String(entry.breakMinutes) + 'm'
        ];
        if (calcRes.overtimeMinutes > 0) {
          subParts.push('OT ' + hourlyApi.formatDurationHm(calcRes.overtimeMinutes));
        }

        var sub = document.createElement('span');
        sub.className = 'history-sub tabular-num';
        sub.textContent = subParts.join(' · ');

        meta.appendChild(dateTitle);
        meta.appendChild(sub);

        if (entry.note) {
          var noteEl = document.createElement('span');
          noteEl.className = 'hourly-history-note';
          noteEl.textContent = entry.note;
          meta.appendChild(noteEl);
        }

        var right = document.createElement('div');
        right.className = 'history-right';

        var amount = document.createElement('span');
        amount.className = 'history-amount tabular-num';
        amount.textContent = hourlyApi.formatYenFromTimes6000(calcRes.totalPayTimes6000);

        var actions = document.createElement('div');
        actions.className = 'history-actions';

        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-secondary btn-compact';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', function () {
          loadDateIntoHourlyForm(dateStr);
          switchTab('daily');
        });

        var deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-ghost btn-compact';
        deleteBtn.textContent = 'Delete';
        deleteBtn.setAttribute('aria-label', 'Delete hourly shift for ' + dateStr);
        deleteBtn.addEventListener('click', function () {
          handleDeleteHourlyEntry(dateStr);
        });

        actions.appendChild(editBtn);
        actions.appendChild(deleteBtn);
        right.appendChild(amount);
        right.appendChild(actions);

        row.appendChild(meta);
        row.appendChild(right);
        dom.hourlyHistoryList.appendChild(row);
      })(dates[i]);
    }

    dom.hourlyHistorySummaryLine.textContent =
      String(dates.length) + (dates.length === 1 ? ' saved shift' : ' saved shifts') +
      ' · Worked: ' + hourlyApi.formatDurationHm(totalMinutes) +
      ' · Total: ' + hourlyApi.formatYenFromTimes6000(grandPayTimes6000);
  }

  function populateHourlyMonthlyFallbackSelects() {
    var currentYear = shifts.getTokyoNowParts().year;
    var minYear = currentYear - 5;
    var maxYear = currentYear + 2;

    var entryDates = Object.keys(state.hourlyEntries);
    for (var i = 0; i < entryDates.length; i += 1) {
      var y = Number(entryDates[i].slice(0, 4));
      if (y < minYear) minYear = y;
      if (y > maxYear) maxYear = y;
    }

    var parsedSelected = shifts.parseMonthStr(state.hourlyMonthly.selectedMonth);
    if (parsedSelected) {
      if (parsedSelected.year < minYear) minYear = parsedSelected.year;
      if (parsedSelected.year > maxYear) maxYear = parsedSelected.year;
    }

    dom.hourlyMonthlyYearSelect.innerHTML = '';
    for (var year = maxYear; year >= minYear; year -= 1) {
      var opt = document.createElement('option');
      opt.value = String(year);
      opt.textContent = String(year);
      dom.hourlyMonthlyYearSelect.appendChild(opt);
    }

    dom.hourlyMonthlyMonthSelect.innerHTML = '';
    for (var m = 1; m <= 12; m += 1) {
      var mOpt = document.createElement('option');
      mOpt.value = m < 10 ? '0' + String(m) : String(m);
      mOpt.textContent = shifts.MONTH_NAMES[m - 1];
      dom.hourlyMonthlyMonthSelect.appendChild(mOpt);
    }
  }

  function renderHourlyMonthlyScreen() {
    if (!hourlyApi || !dom.hourlyMonthlyPicker) {
      return;
    }
    populateHourlyMonthlyFallbackSelects();

    var monthStr = state.hourlyMonthly.selectedMonth;
    if (!shifts.isValidMonthStr(monthStr)) {
      monthStr = shifts.getCurrentMonthInTokyo();
      state.hourlyMonthly.selectedMonth = monthStr;
    }

    dom.hourlyMonthlyPicker.value = monthStr;
    dom.hourlyMonthlyYearSelect.value = monthStr.slice(0, 4);
    dom.hourlyMonthlyMonthSelect.value = monthStr.slice(5, 7);

    var cfg = getHourlySettings();
    var summary = hourlyApi.calculateHourlyMonthlySummary(state.hourlyEntries, monthStr, cfg);

    dom.hourlyMonthlyDisplayLabel.textContent = shifts.formatDisplayMonth(monthStr);
    dom.hourlyMonthlyDaysWorked.textContent = String(summary.daysWorked);
    dom.hourlyMonthlyTotalHours.textContent = hourlyApi.formatDurationHm(summary.totalWorkedMinutes);
    dom.hourlyMonthlyTotalEarnings.textContent = hourlyApi.formatYenFromTimes6000(summary.totalPayTimes6000);

    dom.hourlyMonthlyBreakdownBody.innerHTML = '';
    if (summary.dayRows.length === 0) {
      var emptyTr = document.createElement('tr');
      var emptyTd = document.createElement('td');
      emptyTd.colSpan = 6;
      emptyTd.className = 'muted-meta';
      emptyTd.textContent = 'No hourly shifts recorded for ' + shifts.formatDisplayMonth(monthStr) + '.';
      emptyTr.appendChild(emptyTd);
      dom.hourlyMonthlyBreakdownBody.appendChild(emptyTr);
    } else {
      for (var i = 0; i < summary.dayRows.length; i += 1) {
        var rowData = summary.dayRows[i];
        var tr = document.createElement('tr');

        var dateTd = document.createElement('td');
        dateTd.className = 'tabular-num';
        dateTd.textContent = rowData.date + ' (' + shifts.formatDisplayDate(rowData.date) + ')';

        var shiftTd = document.createElement('td');
        shiftTd.className = 'tabular-num';
        shiftTd.textContent = formatShiftRangeLabel(rowData);

        var breakTd = document.createElement('td');
        breakTd.className = 'num-col tabular-num muted-meta';
        breakTd.textContent = String(rowData.breakMinutes) + 'm';

        var workedTd = document.createElement('td');
        workedTd.className = 'num-col tabular-num';
        workedTd.textContent = hourlyApi.formatDurationHm(rowData.workedMinutes);

        var otTd = document.createElement('td');
        otTd.className = 'num-col tabular-num muted-meta';
        otTd.textContent = rowData.overtimeMinutes > 0
          ? hourlyApi.formatDurationHm(rowData.overtimeMinutes)
          : '—';

        var earnTd = document.createElement('td');
        earnTd.className = 'num-col tabular-num';
        earnTd.textContent = hourlyApi.formatYenFromTimes6000(rowData.totalPayTimes6000);

        tr.appendChild(dateTd);
        tr.appendChild(shiftTd);
        tr.appendChild(breakTd);
        tr.appendChild(workedTd);
        tr.appendChild(otTd);
        tr.appendChild(earnTd);
        dom.hourlyMonthlyBreakdownBody.appendChild(tr);
      }
    }

    dom.hourlyMonthlyFootHours.textContent = hourlyApi.formatDurationHm(summary.totalWorkedMinutes);
    dom.hourlyMonthlyFootOvertime.textContent = hourlyApi.formatDurationHm(summary.totalOvertimeMinutes);
    dom.hourlyMonthlyFootEarnings.textContent = hourlyApi.formatYenFromTimes6000(summary.totalPayTimes6000);

    renderHourlyChart(monthStr, summary);
  }

  function renderHourlyChart(monthStr, summary) {
    var container = dom.hourlyChartContainer;
    container.innerHTML = '';

    var cfg = getHourlySettings();
    var series = hourlyApi.getHourlyMonthlyDailySeries(state.hourlyEntries, monthStr, cfg);
    var workedDays = series.filter(function (d) { return d.hasEntry && d.workedMinutes > 0; });
    var peakMinutes = workedDays.reduce(function (m, d) { return Math.max(m, d.workedMinutes); }, 0);

    if (summary.daysWorked > 0) {
      var avgMinutes = Math.round(summary.totalWorkedMinutes / summary.daysWorked);
      dom.hourlyChartSubtitle.textContent =
        'Peak: ' + hourlyApi.formatDurationHm(peakMinutes) + ' · Avg per worked day: ' + hourlyApi.formatDurationHm(avgMinutes);
      dom.hourlyChartReadout.textContent = 'Tap or hover a bar for shift details';
    } else {
      dom.hourlyChartSubtitle.textContent = 'Daily work hours across ' + shifts.formatDisplayMonth(monthStr) + '.';
      dom.hourlyChartReadout.textContent = 'No hourly shifts recorded for this month';
    }

    if (typeof window.d3 !== 'object' || window.d3 === null) {
      var fallback = document.createElement('p');
      fallback.className = 'chart-empty-note';
      fallback.textContent = 'Chart library unavailable.';
      container.appendChild(fallback);
      return;
    }

    var d3 = window.d3;
    var width = 720;
    var height = 220;
    var margin = { top: 14, right: 14, bottom: 28, left: 36 };
    var innerWidth = width - margin.left - margin.right;
    var innerHeight = height - margin.top - margin.bottom;

    var maxHours = d3.max(series, function (d) { return d.workedHours; }) || 0;
    var yMax = Math.max(4, Math.ceil(maxHours * 1.15));

    var xScale = d3.scaleBand()
      .domain(series.map(function (d) { return d.day; }))
      .range([0, innerWidth])
      .padding(0.24);

    var yScale = d3.scaleLinear()
      .domain([0, yMax])
      .nice(5)
      .range([innerHeight, 0]);

    var svg = d3.select(container)
      .append('svg')
      .attr('class', 'chart-svg')
      .attr('viewBox', '0 0 ' + String(width) + ' ' + String(height))
      .attr('role', 'img')
      .attr('aria-label', 'Bar chart of worked hours by date for ' + shifts.formatDisplayMonth(monthStr));

    var defs = svg.append('defs');
    var barGrad = defs.append('linearGradient')
      .attr('id', 'hk-hourly-bar-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    barGrad.append('stop').attr('offset', '0%').attr('stop-color', '#7DD3FC');
    barGrad.append('stop').attr('offset', '100%').attr('stop-color', '#0284C7');

    var hoverGrad = defs.append('linearGradient')
      .attr('id', 'hk-hourly-bar-hover')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    hoverGrad.append('stop').attr('offset', '0%').attr('stop-color', '#BAE6FD');
    hoverGrad.append('stop').attr('offset', '100%').attr('stop-color', '#38BDF8');

    var g = svg.append('g')
      .attr('transform', 'translate(' + String(margin.left) + ',' + String(margin.top) + ')');

    g.append('g')
      .attr('class', 'chart-grid')
      .call(
        d3.axisLeft(yScale)
          .ticks(5)
          .tickSize(-innerWidth)
          .tickFormat('')
      );

    g.append('g')
      .attr('class', 'chart-axis')
      .call(
        d3.axisLeft(yScale)
          .ticks(5)
          .tickFormat(function (v) { return Number.isInteger(v) ? String(v) + 'h' : ''; })
      );

    g.append('g')
      .attr('class', 'chart-axis')
      .attr('transform', 'translate(0,' + String(innerHeight) + ')')
      .call(
        d3.axisBottom(xScale)
          .tickSizeOuter(0)
      );

    function showDayReadout(d) {
      var label = shifts.formatDisplayDate(d.dateStr);
      if (!d.hasEntry) {
        dom.hourlyChartReadout.textContent = label + ' · No shift';
      } else {
        dom.hourlyChartReadout.textContent =
          label + ' · ' + hourlyApi.formatDurationHm(d.workedMinutes) + ' · ' +
          hourlyApi.formatYenFromTimes6000(d.totalPayTimes6000);
      }
    }

    var prefersReducedMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    var bars = g.selectAll('.chart-bar-item')
      .data(series)
      .enter()
      .append('rect')
      .attr('class', function (d) {
        return d.hasEntry && d.workedMinutes > 0 ? 'chart-bar' : 'chart-bar-empty';
      })
      .attr('x', function (d) { return xScale(d.day); })
      .attr('width', xScale.bandwidth())
      .attr('rx', 3)
      .attr('y', function (d) {
        if (!prefersReducedMotion && d.hasEntry && d.workedMinutes > 0) {
          return innerHeight;
        }
        if (d.hasEntry && d.workedMinutes > 0) {
          return yScale(d.workedHours);
        }
        return innerHeight - 3;
      })
      .attr('height', function (d) {
        if (!prefersReducedMotion && d.hasEntry && d.workedMinutes > 0) {
          return 0;
        }
        if (d.hasEntry && d.workedMinutes > 0) {
          return Math.max(2, innerHeight - yScale(d.workedHours));
        }
        return 3;
      })
      .attr('tabindex', function (d) { return d.hasEntry ? '0' : null; })
      .attr('aria-label', function (d) {
        return d.dateStr + ': ' + hourlyApi.formatDurationHm(d.workedMinutes);
      });

    if (!prefersReducedMotion && typeof bars.transition === 'function') {
      bars.filter(function (d) { return d.hasEntry && d.workedMinutes > 0; })
        .transition()
        .duration(320)
        .delay(function (d) { return Math.min(d.day * 7, 180); })
        .ease(d3.easeCubicOut)
        .attr('y', function (d) { return yScale(d.workedHours); })
        .attr('height', function (d) { return Math.max(2, innerHeight - yScale(d.workedHours)); });
    }

    bars
      .on('mouseenter', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      })
      .on('focus', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      })
      .on('click', function (_event, d) {
        bars.classed('is-selected', false);
        d3.select(this).classed('is-selected', true);
        showDayReadout(d);
      });

    if (summary.daysWorked === 0) {
      var note = document.createElement('p');
      note.className = 'chart-empty-note';
      note.textContent = 'Save shifts in ' + shifts.formatDisplayMonth(monthStr) + ' to see your daily worked hours chart.';
      container.appendChild(note);
    }
  }

  // Settings Screen
  function renderRatesForm() {
    dom.ratesFields.innerHTML = '';
    dom.ratesError.hidden = true;

    var roomsById = {};
    for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
      roomsById[calc.ROOM_TYPES[i].id] = calc.ROOM_TYPES[i];
    }

    var categories = Array.isArray(calc.ROOM_CATEGORIES)
      ? calc.ROOM_CATEGORIES
      : [{ id: 'all', label: 'Room Rates', roomIds: calc.ROOM_IDS }];

    for (var c = 0; c < categories.length; c += 1) {
      var cat = categories[c];
      var group = document.createElement('div');
      group.className = 'rates-group';

      var groupHead = document.createElement('div');
      groupHead.className = 'rates-group-header';
      groupHead.textContent = cat.label;
      group.appendChild(groupHead);

      for (var r = 0; r < cat.roomIds.length; r += 1) {
        var room = roomsById[cat.roomIds[r]];
        if (!room) continue;

        var row = document.createElement('div');
        row.className = 'rate-field-row';

        var label = document.createElement('label');
        label.setAttribute('for', 'rate-input-' + room.id);
        label.textContent = room.label;

        var wrap = document.createElement('div');
        wrap.className = 'rate-input-wrap';

        var prefix = document.createElement('span');
        prefix.className = 'rate-prefix';
        prefix.textContent = '¥';

        var input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.id = 'rate-input-' + room.id;
        input.className = 'input tabular-num';
        input.setAttribute('data-rate-id', room.id);
        input.value = String(state.settings.rates[room.id]);

        wrap.appendChild(prefix);
        wrap.appendChild(input);
        row.appendChild(label);
        row.appendChild(wrap);
        group.appendChild(row);
      }

      dom.ratesFields.appendChild(group);
    }
  }

  function renderWeekdayToggles() {
    dom.weekdayToggles.innerHTML = '';
    for (var wd = 0; wd < 7; wd += 1) {
      (function (weekdayIdx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'weekday-btn';
        btn.textContent = shifts.WEEKDAY_LABELS[weekdayIdx];
        var isSelected = state.settingsDraft.shifts.weekdays.indexOf(weekdayIdx) !== -1;
        btn.classList.toggle('is-selected', isSelected);
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        btn.addEventListener('click', function () {
          var list = state.settingsDraft.shifts.weekdays.slice();
          var pos = list.indexOf(weekdayIdx);
          if (pos === -1) {
            list.push(weekdayIdx);
          } else {
            list.splice(pos, 1);
          }
          list.sort(function (a, b) { return a - b; });
          state.settingsDraft.shifts.weekdays = list;
          renderWeekdayToggles();
          renderShiftCalendar();
        });
        dom.weekdayToggles.appendChild(btn);
      })(wd);
    }
  }

  function renderExtraDatesList() {
    dom.extraDatesList.innerHTML = '';
    var dates = state.settingsDraft.shifts.extraDates;
    if (!dates.length) {
      var empty = document.createElement('span');
      empty.className = 'muted-meta';
      empty.textContent = 'Tap dates on the calendar to add one-off shift days.';
      dom.extraDatesList.appendChild(empty);
      return;
    }

    for (var i = 0; i < dates.length; i += 1) {
      (function (dateStr) {
        var item = document.createElement('span');
        item.className = 'extra-date-item';
        var label = document.createElement('span');
        label.textContent = dateStr;
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'extra-date-remove';
        removeBtn.textContent = '×';
        removeBtn.setAttribute('aria-label', 'Remove extra shift date ' + dateStr);
        removeBtn.addEventListener('click', function () {
          state.settingsDraft.shifts.extraDates = state.settingsDraft.shifts.extraDates.filter(function (d) {
            return d !== dateStr;
          });
          renderExtraDatesList();
          renderShiftCalendar();
        });
        item.appendChild(label);
        item.appendChild(removeBtn);
        dom.extraDatesList.appendChild(item);
      })(dates[i]);
    }
  }

  function renderShiftCalendar() {
    var parsed = shifts.parseMonthStr(state.settingsDraft.calendarMonth) ||
      shifts.parseMonthStr(shifts.getCurrentMonthInTokyo());

    dom.calMonthLabel.textContent = shifts.formatDisplayMonth(
      String(parsed.year) + '-' + (parsed.month < 10 ? '0' + String(parsed.month) : String(parsed.month))
    );

    var grid = shifts.getCalendarGrid(parsed.year, parsed.month, state.settingsDraft.shifts);
    var todayJst = shifts.getTodayInTokyo();
    dom.shiftCalendarGrid.innerHTML = '';

    for (var i = 0; i < grid.length; i += 1) {
      (function (cell) {
        if (!cell.inMonth) {
          var blank = document.createElement('div');
          blank.className = 'cal-cell-empty';
          dom.shiftCalendarGrid.appendChild(blank);
          return;
        }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cal-day-btn';
        if (cell.isRegular) btn.classList.add('is-regular');
        if (cell.isExtra) btn.classList.add('is-extra');
        if (cell.dateStr === todayJst) btn.classList.add('is-today');
        btn.textContent = String(cell.day);
        btn.setAttribute('aria-label', cell.dateStr + (cell.isExtra ? ' (extra shift)' : cell.isRegular ? ' (weekly shift)' : ''));
        btn.setAttribute('aria-pressed', cell.isExtra ? 'true' : 'false');

        btn.addEventListener('click', function () {
          var extras = state.settingsDraft.shifts.extraDates.slice();
          var idx = extras.indexOf(cell.dateStr);
          if (idx === -1) {
            extras.push(cell.dateStr);
            extras.sort();
          } else {
            extras.splice(idx, 1);
          }
          state.settingsDraft.shifts.extraDates = extras;
          renderExtraDatesList();
          renderShiftCalendar();
        });

        dom.shiftCalendarGrid.appendChild(btn);
      })(grid[i]);
    }
  }

  function renderNotificationStatus() {
    var nextShift = shifts.getNextShiftOccurrence(state.settings.shifts);
    var nextText = nextShift
      ? ('Next shift reminder: ' + shifts.formatDisplayDate(nextShift.date) + ' at ' + nextShift.time + ' JST.')
      : 'No shift reminders scheduled yet (select weekly days or extra dates).';

    if (state.mode === 'android') {
      var nativeStatus = adapter.getNotificationStatus ? adapter.getNotificationStatus() : null;
      dom.notifPermActions.hidden = false;
      if (nativeStatus) {
        var permLine = nativeStatus.permissionGranted
          ? 'Notifications permitted'
          : 'Notification permission required';
        var alarmLine = nativeStatus.exactAlarmAllowed
          ? 'Exact alarms allowed'
          : 'Exact alarm permission disabled (standard alarm fallback active)';
        dom.notifStatusText.textContent = permLine + ' · ' + alarmLine + '. ' + nextText;
        dom.reqNotifPermBtn.hidden = Boolean(nativeStatus.permissionGranted);
        dom.openAlarmSettingsBtn.hidden = Boolean(nativeStatus.exactAlarmAllowed);
        if (nativeStatus.permissionGranted && nativeStatus.exactAlarmAllowed) {
          dom.notifPermActions.hidden = true;
        }
      } else {
        dom.notifStatusText.textContent = 'Android native alarm scheduler active. ' + nextText;
      }
    } else {
      dom.notifPermActions.hidden = true;
      dom.notifStatusText.textContent =
        'Shift reminders trigger natively on Android via AlarmManager even when the app is closed. ' + nextText;
    }
  }

  function renderAiSettings() {
    dom.aiModelInput.value = state.settings.ai.model || 'openai/gpt-4o-mini';
    dom.aiModelError.hidden = true;

    if (state.aiConfigured) {
      dom.aiKeyStatusText.textContent = 'API key configured';
      dom.aiKeyStatusText.className = 'ai-status-text is-configured';
    } else {
      dom.aiKeyStatusText.textContent = 'API key not configured';
      dom.aiKeyStatusText.className = 'ai-status-text is-missing';
    }

    if (state.mode === 'android') {
      dom.aiWebModeNote.hidden = true;
      dom.aiAndroidKeyControls.hidden = false;
    } else {
      dom.aiWebModeNote.hidden = false;
      dom.aiAndroidKeyControls.hidden = true;
    }
  }

  function formatBackupTimestamp(isoStr) {
    if (!isoStr) return 'Unknown time';
    var d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    try {
      return d.toLocaleString('en-US', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }) + ' JST';
    } catch (_) {
      return d.toISOString();
    }
  }

  function renderCloudBackupSection() {
    var cloud = state.cloud;
    var user = cloud.user;

    if (dom.headerAccountBtn && dom.headerAccountLabel) {
      dom.headerAccountBtn.classList.toggle('is-signed-in', Boolean(user));
      if (user) {
        dom.headerAccountLabel.textContent = user.displayName || user.email || 'Google Connected';
      } else {
        dom.headerAccountLabel.textContent = 'Google Sign-In';
      }
    }

    if (!cloud.supported) {
      dom.googleUnavailableNote.hidden = false;
      dom.googleSignedOutBox.hidden = true;
      dom.googleSignedInBox.hidden = true;
      dom.cloudBackupError.hidden = true;
      return;
    }

    dom.googleUnavailableNote.hidden = true;

    if (cloud.error) {
      dom.cloudBackupError.textContent = cloud.error;
      dom.cloudBackupError.hidden = false;
    } else {
      dom.cloudBackupError.textContent = '';
      dom.cloudBackupError.hidden = true;
    }

    if (!user) {
      dom.googleSignedOutBox.hidden = false;
      dom.googleSignedInBox.hidden = true;
      dom.googleSigninBtn.disabled = cloud.isBusy;
      return;
    }

    dom.googleSignedOutBox.hidden = true;
    dom.googleSignedInBox.hidden = false;

    var displayName = user.displayName || 'Google User';
    var email = user.email || '';
    dom.googleUserName.textContent = displayName;
    dom.googleUserEmail.textContent = email;

    dom.googleUserAvatar.innerHTML = '';
    if (typeof user.photoURL === 'string' && /^https:\/\//i.test(user.photoURL)) {
      var avatarImg = document.createElement('img');
      avatarImg.src = user.photoURL;
      avatarImg.alt = displayName;
      avatarImg.referrerPolicy = 'no-referrer';
      dom.googleUserAvatar.appendChild(avatarImg);
    } else {
      dom.googleUserAvatar.textContent = displayName.charAt(0).toUpperCase() || 'G';
    }

    dom.googleDriveBadge.textContent = cloud.hasToken ? 'Drive Connected' : 'Reconnect Needed';
    dom.googleDriveBadge.className = 'drive-status-badge ' + (cloud.hasToken ? 'is-ready' : 'is-pending');

    dom.googleReconnectRow.hidden = cloud.hasToken;
    dom.googleDriveControls.hidden = !cloud.hasToken;

    dom.googleSignoutBtn.disabled = cloud.isBusy;
    dom.googleReconnectBtn.disabled = cloud.isBusy;
    dom.driveBackupBtn.disabled = cloud.isBusy;
    dom.driveCheckBtn.disabled = cloud.isBusy;
    dom.driveRestoreMergeBtn.disabled = cloud.isBusy;
    dom.driveRestoreReplaceBtn.disabled = cloud.isBusy;

    if (!cloud.hasToken) {
      dom.driveBackupMeta.hidden = true;
      return;
    }

    if (cloud.remoteBackup) {
      dom.driveBackupMeta.hidden = false;
      dom.driveBackupTitle.textContent = 'Google Drive Backup Ready';
      var savedTime = formatBackupTimestamp(
        (cloud.remoteFile && cloud.remoteFile.modifiedTime) || cloud.remoteBackup.exportedAt
      );
      var count = cloud.remoteBackup.entryCount;
      var hourlyCount = typeof cloud.remoteBackup.hourlyEntryCount === 'number'
        ? cloud.remoteBackup.hourlyEntryCount
        : Object.keys((cloud.remoteBackup.data && cloud.remoteBackup.data.hourlyEntries) || {}).length;
      var fixNo = cloud.remoteBackup.data && cloud.remoteBackup.data.settings
        ? cloud.remoteBackup.data.settings.fixNo
        : '—';
      dom.driveBackupDetails.textContent =
        'File: housekeeping-points-backup.json · Last saved: ' + savedTime +
        ' · ' + String(count) + (count === 1 ? ' point entry' : ' point entries') +
        ' · ' + String(hourlyCount) + (hourlyCount === 1 ? ' hourly shift' : ' hourly shifts') +
        ' · FIX No. ' + fixNo + '.';
      dom.driveRestoreActions.hidden = false;
    } else if (cloud.statusMessage) {
      dom.driveBackupMeta.hidden = false;
      dom.driveBackupTitle.textContent = 'Google Drive Status';
      dom.driveBackupDetails.textContent = cloud.statusMessage;
      dom.driveRestoreActions.hidden = true;
    } else {
      dom.driveBackupMeta.hidden = true;
    }
  }

  function isElementInCurrentEnvScope(el) {
    if (!el) return true;
    var scope = el.getAttribute('data-env-scope');
    return !scope || scope === 'shared' || scope === state.paymentEnv;
  }

  function renderSettingsCategoryFilter() {
    if (dom.settingsCategoryBtns) {
      for (var c = 0; c < dom.settingsCategoryBtns.length; c += 1) {
        var catBtn = dom.settingsCategoryBtns[c];
        var inScope = isElementInCurrentEnvScope(catBtn);
        catBtn.hidden = !inScope;
        if (!inScope && catBtn.getAttribute('data-settings-category') === state.settingsCategory) {
          state.settingsCategory = 'all';
        }
      }
    }

    var activeCat = state.settingsCategory || 'all';
    if (dom.settingsCategoryBtns) {
      for (var i = 0; i < dom.settingsCategoryBtns.length; i += 1) {
        var btn = dom.settingsCategoryBtns[i];
        var isActive = !btn.hidden && btn.getAttribute('data-settings-category') === activeCat;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    }
    if (dom.settingsSections) {
      for (var s = 0; s < dom.settingsSections.length; s += 1) {
        var section = dom.settingsSections[s];
        var sectionInScope = isElementInCurrentEnvScope(section);
        var sectionCat = section.getAttribute('data-settings-cat');
        section.hidden = !sectionInScope || (activeCat !== 'all' && sectionCat !== activeCat);
      }
    }
  }

  function renderHourlySettingsForm() {
    if (!dom.hourlySettingsForm) {
      return;
    }
    var cfg = getHourlySettings();
    dom.hourlyRateInput.value = String(cfg.hourlyRate);
    dom.hourlyDefaultBreakInput.value = String(cfg.defaultBreakMinutes);
    dom.hourlyOvertimeEnabledInput.checked = Boolean(cfg.overtimeEnabled);
    dom.hourlyOvertimePercentInput.value = String(cfg.overtimePercent);
    dom.hourlyOvertimePercentInput.disabled = !cfg.overtimeEnabled;
    dom.hourlyRateInput.classList.remove('is-invalid');
    dom.hourlyDefaultBreakInput.classList.remove('is-invalid');
    dom.hourlyOvertimePercentInput.classList.remove('is-invalid');
    dom.hourlySettingsError.hidden = true;
  }

  function renderSettingsScreen() {
    renderSettingsCategoryFilter();
    renderCloudBackupSection();
    renderHourlySettingsForm();
    renderRatesForm();
    dom.fixNoInput.value = state.settings.fixNo;
    dom.fixNoError.hidden = true;

    state.settingsDraft.shifts = shifts.normalizeShiftsConfig(state.settings.shifts);
    dom.shiftTimeInput.value = state.settingsDraft.shifts.notificationTime;
    dom.shiftsError.hidden = true;

    renderWeekdayToggles();
    renderExtraDatesList();
    renderShiftCalendar();
    renderNotificationStatus();
    renderAiSettings();
  }

  // Event Wiring
  function bindEvents() {
    dom.feedbackClose.addEventListener('click', hideFeedback);

    dom.modalCancelBtn.addEventListener('click', function () { closeModal(false); });
    dom.modalConfirmBtn.addEventListener('click', function () { closeModal(true); });
    dom.modalBackdrop.addEventListener('click', function (e) {
      if (e.target === dom.modalBackdrop) {
        closeModal(false);
      }
    });

    if (dom.envSwitchBtns) {
      for (var eb = 0; eb < dom.envSwitchBtns.length; eb += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            switchPaymentEnv(btn.getAttribute('data-payment-env'));
          });
        })(dom.envSwitchBtns[eb]);
      }
    }

    for (var i = 0; i < dom.tabButtons.length; i += 1) {
      (function (btn) {
        btn.addEventListener('click', function () {
          switchTab(btn.getAttribute('data-tab'));
        });
      })(dom.tabButtons[i]);
    }

    if (dom.roomCategoryBtns) {
      for (var rc = 0; rc < dom.roomCategoryBtns.length; rc += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            state.daily.activeRoomCategory = btn.getAttribute('data-room-category') || 'all';
            renderRoomCategoryFilter();
          });
        })(dom.roomCategoryBtns[rc]);
      }
    }

    if (dom.settingsCategoryBtns) {
      for (var sc = 0; sc < dom.settingsCategoryBtns.length; sc += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            state.settingsCategory = btn.getAttribute('data-settings-category') || 'all';
            renderSettingsCategoryFilter();
          });
        })(dom.settingsCategoryBtns[sc]);
      }
    }

    document.querySelector('.brand-lockup').addEventListener('click', function (e) {
      e.preventDefault();
      switchTab('daily');
    });

    if (dom.headerAccountBtn) {
      dom.headerAccountBtn.addEventListener('click', async function () {
        state.settingsCategory = 'all';
        await switchTab('settings');
        renderSettingsCategoryFilter();
        if (dom.cloudBackupSection && typeof dom.cloudBackupSection.scrollIntoView === 'function') {
          dom.cloudBackupSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    // Daily Entry date controls (Point System)
    dom.entryDateInput.addEventListener('change', function () {
      requestDateChange(dom.entryDateInput.value);
    });
    dom.prevDayBtn.addEventListener('click', function () {
      requestDateChange(shifts.addDays(state.daily.selectedDate, -1));
    });
    dom.nextDayBtn.addEventListener('click', function () {
      requestDateChange(shifts.addDays(state.daily.selectedDate, 1));
    });
    dom.todayBtn.addEventListener('click', function () {
      requestDateChange(shifts.getTodayInTokyo());
    });

    dom.saveEntryBtn.addEventListener('click', handleSaveDailyEntry);
    dom.stickySaveBtn.addEventListener('click', function () {
      if (state.paymentEnv === 'hourly') {
        handleSaveHourlyEntry();
      } else {
        handleSaveDailyEntry();
      }
    });

    // Hourly Register controls
    dom.hourlyEntryDateInput.addEventListener('change', function () {
      requestHourlyDateChange(dom.hourlyEntryDateInput.value);
    });
    dom.hourlyPrevDayBtn.addEventListener('click', function () {
      requestHourlyDateChange(shifts.addDays(state.hourlyDaily.selectedDate, -1));
    });
    dom.hourlyNextDayBtn.addEventListener('click', function () {
      requestHourlyDateChange(shifts.addDays(state.hourlyDaily.selectedDate, 1));
    });
    dom.hourlyTodayBtn.addEventListener('click', function () {
      requestHourlyDateChange(shifts.getTodayInTokyo());
    });
    dom.hourlyStartInput.addEventListener('input', function () {
      state.hourlyDaily.startTime = dom.hourlyStartInput.value;
      updateHourlyLiveTotals();
    });
    dom.hourlyEndInput.addEventListener('input', function () {
      state.hourlyDaily.endTime = dom.hourlyEndInput.value;
      updateHourlyLiveTotals();
    });
    dom.hourlyOvernightInput.addEventListener('change', function () {
      state.hourlyDaily.overnight = Boolean(dom.hourlyOvernightInput.checked);
      updateHourlyLiveTotals();
    });
    dom.hourlyBreakInput.addEventListener('input', function () {
      state.hourlyDaily.breakMinutes = dom.hourlyBreakInput.value;
      updateHourlyLiveTotals();
    });
    if (dom.hourlyBreakPresets) {
      for (var hbp = 0; hbp < dom.hourlyBreakPresets.length; hbp += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var val = btn.getAttribute('data-break-preset') || '0';
            state.hourlyDaily.breakMinutes = val;
            dom.hourlyBreakInput.value = val;
            updateHourlyLiveTotals();
          });
        })(dom.hourlyBreakPresets[hbp]);
      }
    }
    dom.hourlyNoteInput.addEventListener('input', function () {
      state.hourlyDaily.note = dom.hourlyNoteInput.value;
      updateHourlyLiveTotals();
    });
    dom.hourlySaveEntryBtn.addEventListener('click', handleSaveHourlyEntry);
    dom.hourlyDeleteEntryBtn.addEventListener('click', function () {
      handleDeleteHourlyEntry(state.hourlyDaily.selectedDate);
    });

    // Photo controls
    dom.attachPhotoBtn.addEventListener('click', async function () {
      if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.pickWorksheetPhoto === 'function') {
        try {
          var picked = await photoApi.pickNativeAndroidPhoto(state.nativeBridge);
          if (picked && !picked.cancelled) {
            state.daily.photo = {
              dataUrl: picked.dataUrl,
              imageBase64: picked.imageBase64,
              mimeType: picked.mimeType,
              analyzing: false,
              result: null
            };
            renderPhotoWorkspace();
          }
          return;
        } catch (err) {
          showFeedback(err && err.message ? err.message : 'Failed to pick photo.', 'error');
          return;
        }
      }
      dom.worksheetFileInput.click();
    });

    dom.worksheetFileInput.addEventListener('change', async function () {
      var file = dom.worksheetFileInput.files && dom.worksheetFileInput.files[0];
      if (!file) return;
      try {
        var prepared = await photoApi.readFileAsPreparedImage(file);
        state.daily.photo = {
          dataUrl: prepared.dataUrl,
          imageBase64: prepared.imageBase64,
          mimeType: prepared.mimeType,
          analyzing: false,
          result: null
        };
        renderPhotoWorkspace();
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Could not load image.', 'error');
      }
    });

    dom.clearPhotoBtn.addEventListener('click', clearWorksheetPhoto);

    dom.analyzePhotoBtn.addEventListener('click', async function () {
      if (!state.daily.photo.imageBase64 || state.daily.photo.analyzing) {
        return;
      }
      state.daily.photo.analyzing = true;
      state.daily.photo.result = null;
      renderPhotoWorkspace();

      try {
        var result = await photoApi.analyzeWorksheetPhoto({
          imageBase64: state.daily.photo.imageBase64,
          mimeType: state.daily.photo.mimeType,
          fixNo: state.settings.fixNo,
          model: state.settings.ai.model
        }, {
          mode: state.mode,
          nativeBridge: state.nativeBridge
        });
        state.daily.photo.result = result;
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Worksheet photo analysis failed.', 'error');
      } finally {
        state.daily.photo.analyzing = false;
        renderPhotoWorkspace();
      }
    });

    dom.applyPhotoBtn.addEventListener('click', function () {
      var res = state.daily.photo.result;
      if (!res || !res.counts) return;

      for (var i = 0; i < calc.ROOM_TYPES.length; i += 1) {
        var id = calc.ROOM_TYPES[i].id;
        var units = calc.toHalfRoomUnits(res.counts[id] || 0);
        state.daily.halfUnits[id] = units;
        state.daily.rawInputs[id] = calc.formatRoomCount(units / 2);
        state.daily.rowErrors[id] = null;
      }

      renderRoomRows();
      updateDailyLiveTotals();
      showFeedback('Applied detected room counts to the form. Review and press Save Entry to persist.', 'warning');
    });

    dom.dismissPhotoResultBtn.addEventListener('click', function () {
      state.daily.photo.result = null;
      renderPhotoWorkspace();
    });

    // History actions
    dom.historyGoDailyBtn.addEventListener('click', function () {
      switchTab('daily');
    });

    var pendingCsvExportResolvers = {};
    var csvExportCounter = 0;

    window.__hkOnNativeCsvExported = function (requestId, jsonStr) {
      var resolver = pendingCsvExportResolvers[requestId];
      if (!resolver) return;
      delete pendingCsvExportResolvers[requestId];
      try {
        resolver.resolve(typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr);
      } catch (_) {
        resolver.reject(new Error('Could not read CSV export status from Android.'));
      }
    };

    var pendingBinaryExportResolvers = {};
    var binaryExportCounter = 0;

    window.__hkOnNativeBinaryExported = function (requestId, jsonStr) {
      var resolver = pendingBinaryExportResolvers[requestId];
      if (!resolver) return;
      delete pendingBinaryExportResolvers[requestId];
      try {
        resolver.resolve(typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr);
      } catch (_) {
        resolver.reject(new Error('Could not read Excel export status from Android.'));
      }
    };

    var pendingImportPickResolvers = {};
    var importPickCounter = 0;

    window.__hkOnNativeImportFilePicked = function (requestId, jsonStr) {
      var resolver = pendingImportPickResolvers[requestId];
      if (!resolver) return;
      delete pendingImportPickResolvers[requestId];
      try {
        resolver.resolve(typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr);
      } catch (_) {
        resolver.reject(new Error('Could not read selected file from Android.'));
      }
    };

    function blobToBase64(blob) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () {
          var res = typeof reader.result === 'string' ? reader.result : '';
          var commaIdx = res.indexOf(',');
          resolve(commaIdx !== -1 ? res.slice(commaIdx + 1) : res);
        };
        reader.onerror = function () {
          reject(new Error('Failed to encode Excel file.'));
        };
        reader.readAsDataURL(blob);
      });
    }

    function base64ToArrayBuffer(base64Str) {
      var binary = atob(base64Str);
      var len = binary.length;
      var bytes = new Uint8Array(len);
      for (var b = 0; b < len; b += 1) {
        bytes[b] = binary.charCodeAt(b);
      }
      return bytes.buffer;
    }

    function clearImportDraft() {
      state.importDraft = null;
      if (dom.importFileInput) {
        dom.importFileInput.value = '';
      }
      renderImportPanel();
    }

    function renderImportPanel() {
      var draft = state.importDraft;
      if (!draft) {
        dom.historyImportPanel.hidden = true;
        dom.importErrorsList.innerHTML = '';
        dom.importPreviewBody.innerHTML = '';
        return;
      }

      dom.historyImportPanel.hidden = false;
      dom.importFileTitle.textContent = 'Import Preview: ' + draft.fileName;

      var validEntries = draft.validEntries || [];
      var errors = draft.errors || [];
      var existingConflicts = 0;
      for (var i = 0; i < validEntries.length; i += 1) {
        if (state.entries[validEntries[i].date]) {
          existingConflicts += 1;
        }
      }

      var hasErrors = errors.length > 0;
      var readyToImportCount = draft.mode === 'skip'
        ? (validEntries.length - existingConflicts)
        : validEntries.length;

      if (hasErrors) {
        dom.importSummaryText.textContent =
          'Found ' + String(errors.length) + (errors.length === 1 ? ' issue' : ' issues') +
          ' in this file. Fix the highlighted rows and upload again.';
      } else {
        var conflictNote = existingConflicts > 0
          ? (' · ' + String(existingConflicts) + ' existing ' + (existingConflicts === 1 ? 'date' : 'dates') + ' matched')
          : ' · All dates are new';
        dom.importSummaryText.textContent =
          String(validEntries.length) + (validEntries.length === 1 ? ' valid entry' : ' valid entries') +
          ' parsed' + conflictNote + '.';
      }

      dom.importModeRow.hidden = hasErrors || existingConflicts === 0;
      dom.importModeOverwrite.classList.toggle('is-selected', draft.mode === 'overwrite');
      dom.importModeOverwrite.setAttribute('aria-pressed', draft.mode === 'overwrite' ? 'true' : 'false');
      dom.importModeSkip.classList.toggle('is-selected', draft.mode === 'skip');
      dom.importModeSkip.setAttribute('aria-pressed', draft.mode === 'skip' ? 'true' : 'false');

      dom.importErrorsList.innerHTML = '';
      if (hasErrors) {
        dom.importErrorsList.hidden = false;
        var limit = Math.min(errors.length, 25);
        for (var eIdx = 0; eIdx < limit; eIdx += 1) {
          var li = document.createElement('li');
          li.textContent = errors[eIdx];
          dom.importErrorsList.appendChild(li);
        }
        if (errors.length > limit) {
          var moreLi = document.createElement('li');
          moreLi.textContent = '...and ' + String(errors.length - limit) + ' more issues.';
          dom.importErrorsList.appendChild(moreLi);
        }
      } else {
        dom.importErrorsList.hidden = true;
      }

      dom.importPreviewBody.innerHTML = '';
      if (!hasErrors && validEntries.length > 0) {
        dom.importPreviewWrap.hidden = false;
        var previewSorted = validEntries.slice().sort(function (a, b) {
          return b.date.localeCompare(a.date);
        });
        var maxPreview = Math.min(previewSorted.length, 50);
        for (var p = 0; p < maxPreview; p += 1) {
          var item = previewSorted[p];
          var totals = calc.calculateEntryTotals(item.counts, state.settings.rates);
          var exists = Boolean(state.entries[item.date]);

          var tr = document.createElement('tr');
          var dateTd = document.createElement('td');
          dateTd.className = 'tabular-num';
          dateTd.textContent = item.date + ' (' + shifts.formatDisplayDate(item.date) + ')';

          var roomsTd = document.createElement('td');
          roomsTd.className = 'num-col tabular-num';
          roomsTd.textContent = calc.formatRoomCount(totals.totalRooms);

          var payTd = document.createElement('td');
          payTd.className = 'num-col tabular-num';
          payTd.textContent = calc.formatYenFromHalfYen(totals.totalPayInHalfYen);

          var statusTd = document.createElement('td');
          if (!exists) {
            statusTd.className = 'import-status-new';
            statusTd.textContent = 'New entry';
          } else if (draft.mode === 'skip') {
            statusTd.className = 'import-status-skip';
            statusTd.textContent = 'Will skip';
          } else {
            statusTd.className = 'import-status-update';
            statusTd.textContent = 'Will overwrite';
          }

          tr.appendChild(dateTd);
          tr.appendChild(roomsTd);
          tr.appendChild(payTd);
          tr.appendChild(statusTd);
          dom.importPreviewBody.appendChild(tr);
        }
        if (previewSorted.length > maxPreview) {
          var moreTr = document.createElement('tr');
          var moreTd = document.createElement('td');
          moreTd.colSpan = 4;
          moreTd.className = 'muted-meta';
          moreTd.textContent = '+ ' + String(previewSorted.length - maxPreview) + ' additional entries will also be imported.';
          moreTr.appendChild(moreTd);
          dom.importPreviewBody.appendChild(moreTr);
        }
      } else {
        dom.importPreviewWrap.hidden = true;
      }

      dom.confirmImportBtn.disabled = draft.isImporting || hasErrors || readyToImportCount <= 0;
      dom.confirmImportBtn.textContent = draft.isImporting
        ? 'Importing...'
        : ('Import ' + String(readyToImportCount) + (readyToImportCount === 1 ? ' Entry' : ' Entries'));
    }

    async function handleParsedImportSource(fileName, byteSize, bufferOrText, isCsv) {
      if (byteSize > spreadsheetApi.MAX_IMPORT_FILE_BYTES) {
        showFeedback('Selected file is too large (maximum 5 MB).', 'error');
        return;
      }

      var rows;
      if (isCsv) {
        var csvText = typeof bufferOrText === 'string'
          ? bufferOrText
          : new TextDecoder('utf-8').decode(new Uint8Array(bufferOrText));
        rows = spreadsheetApi.parseCsvText(csvText);
      } else {
        if (typeof window.readXlsxFile !== 'function') {
          throw new Error('Excel reader library failed to load.');
        }
        var sheetsList = await window.readXlsxFile(bufferOrText);
        if (Array.isArray(sheetsList) && sheetsList.length > 0 && sheetsList[0] && Array.isArray(sheetsList[0].data)) {
          rows = sheetsList[0].data;
        } else if (Array.isArray(sheetsList)) {
          rows = sheetsList;
        } else {
          rows = [];
        }
      }

      var parsed = spreadsheetApi.parseSpreadsheetRows(rows);
      state.importDraft = {
        fileName: fileName,
        validEntries: parsed.validEntries,
        errors: parsed.errors,
        mode: 'overwrite',
        isImporting: false
      };
      renderImportPanel();
    }

    dom.exportSampleXlsxBtn.addEventListener('click', async function () {
      if (typeof window.writeXlsxFile !== 'function' || !spreadsheetApi) {
        showFeedback('Excel generator library is unavailable.', 'error');
        return;
      }

      dom.exportSampleXlsxBtn.disabled = true;
      var filename = 'housekeeping-sample-template.xlsx';
      try {
        var sheetsData = spreadsheetApi.buildSampleWorkbookSheets(shifts.getTodayInTokyo());
        var blob = await window.writeXlsxFile(sheetsData).toBlob();

        if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.exportBinaryFile === 'function') {
          binaryExportCounter += 1;
          var reqId = 'xlsx_' + String(Date.now()) + '_' + String(binaryExportCounter);
          var base64 = await blobToBase64(blob);
          var mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          var nativeRes = await new Promise(function (resolve, reject) {
            pendingBinaryExportResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.exportBinaryFile(reqId, filename, mime, base64);
          });
          if (nativeRes && nativeRes.cancelled) {
            return;
          }
          if (!nativeRes || !nativeRes.ok) {
            throw new Error((nativeRes && nativeRes.error) || 'Failed to save sample Excel file.');
          }
          showFeedback('Sample Excel template saved. Fill your room counts and upload it via Import Excel / CSV.', 'success');
          return;
        }

        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
        showFeedback('Downloaded ' + filename + '. Fill your daily room counts and import it back here.', 'success');
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Failed to create sample Excel file.', 'error');
      } finally {
        dom.exportSampleXlsxBtn.disabled = false;
      }
    });

    dom.importDataBtn.addEventListener('click', async function () {
      if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.pickImportFile === 'function') {
        try {
          importPickCounter += 1;
          var reqId = 'imp_' + String(Date.now()) + '_' + String(importPickCounter);
          var picked = await new Promise(function (resolve, reject) {
            pendingImportPickResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.pickImportFile(reqId);
          });
          if (!picked || picked.cancelled) {
            return;
          }
          if (!picked.ok || !picked.base64) {
            throw new Error((picked && picked.error) || 'Could not read selected file.');
          }
          var pickedName = picked.fileName || 'import.xlsx';
          var lowerName = pickedName.toLowerCase();
          var isCsv = lowerName.endsWith('.csv') || (picked.mimeType && picked.mimeType.indexOf('csv') !== -1);
          var buffer = base64ToArrayBuffer(picked.base64);
          await handleParsedImportSource(pickedName, buffer.byteLength, buffer, isCsv);
        } catch (err) {
          showFeedback(err && err.message ? err.message : 'Failed to read spreadsheet file.', 'error');
        }
        return;
      }
      dom.importFileInput.click();
    });

    dom.importFileInput.addEventListener('change', async function () {
      var file = dom.importFileInput.files && dom.importFileInput.files[0];
      if (!file) return;

      var lowerName = (file.name || '').toLowerCase();
      var isCsv = lowerName.endsWith('.csv') || (file.type && file.type.indexOf('csv') !== -1);
      var isXlsx = lowerName.endsWith('.xlsx') || (file.type && file.type.indexOf('spreadsheetml') !== -1);

      if (!isCsv && !isXlsx) {
        dom.importFileInput.value = '';
        showFeedback('Please choose an .xlsx Excel file or .csv file.', 'error');
        return;
      }

      try {
        if (isCsv) {
          var text = await file.text();
          await handleParsedImportSource(file.name, file.size, text, true);
        } else {
          await handleParsedImportSource(file.name, file.size, file, false);
        }
      } catch (err) {
        dom.importFileInput.value = '';
        showFeedback(
          err && err.message
            ? ('Could not read "' + file.name + '": ' + err.message)
            : 'Could not parse spreadsheet file.',
          'error'
        );
      }
    });

    dom.importModeOverwrite.addEventListener('click', function () {
      if (!state.importDraft) return;
      state.importDraft.mode = 'overwrite';
      renderImportPanel();
    });

    dom.importModeSkip.addEventListener('click', function () {
      if (!state.importDraft) return;
      state.importDraft.mode = 'skip';
      renderImportPanel();
    });

    dom.cancelImportBtn.addEventListener('click', clearImportDraft);

    dom.confirmImportBtn.addEventListener('click', async function () {
      var draft = state.importDraft;
      if (!draft || draft.isImporting || (draft.errors && draft.errors.length > 0) || !draft.validEntries.length) {
        return;
      }
      draft.isImporting = true;
      renderImportPanel();

      try {
        var res = await adapter.importEntries(draft.validEntries, draft.mode);
        if (res && res.entries) {
          state.entries = res.entries;
        }
        var importedCount = res && typeof res.importedCount === 'number' ? res.importedCount : draft.validEntries.length;
        var skippedCount = res && typeof res.skippedCount === 'number' ? res.skippedCount : 0;

        clearImportDraft();
        loadDateIntoDailyForm(state.daily.selectedDate);
        renderHistoryScreen();
        renderMonthlyScreen();

        var msg = 'Imported ' + String(importedCount) + (importedCount === 1 ? ' entry' : ' entries') + '.';
        if (skippedCount > 0) {
          msg += ' Skipped ' + String(skippedCount) + ' existing ' + (skippedCount === 1 ? 'date' : 'dates') + '.';
        }
        showFeedback(msg, 'success');
      } catch (err) {
        draft.isImporting = false;
        renderImportPanel();
        showFeedback(err && err.message ? err.message : 'Failed to import entries.', 'error');
      }
    });

    dom.exportCsvBtn.addEventListener('click', async function () {
      var entryKeys = Object.keys(state.entries);
      if (entryKeys.length === 0) {
        showFeedback('No daily entries available to export.', 'warning');
        return;
      }

      var csvContent = calc.exportEntriesToCsv(state.entries, state.settings.rates);
      var filename = 'housekeeping-points-' + shifts.getTodayInTokyo() + '.csv';

      if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.exportCsvFile === 'function') {
        dom.exportCsvBtn.disabled = true;
        try {
          csvExportCounter += 1;
          var reqId = 'csv_' + String(Date.now()) + '_' + String(csvExportCounter);
          var nativeRes = await new Promise(function (resolve, reject) {
            pendingCsvExportResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.exportCsvFile(reqId, filename, '\uFEFF' + csvContent);
          });
          if (nativeRes && nativeRes.cancelled) {
            return;
          }
          if (!nativeRes || !nativeRes.ok) {
            throw new Error((nativeRes && nativeRes.error) || 'Failed to save CSV file.');
          }
          showFeedback(
            'Exported ' + String(entryKeys.length) + (entryKeys.length === 1 ? ' entry' : ' entries') + ' to CSV.',
            'success'
          );
        } catch (err) {
          showFeedback(err && err.message ? err.message : 'Failed to export CSV.', 'error');
        } finally {
          dom.exportCsvBtn.disabled = Object.keys(state.entries).length === 0;
        }
        return;
      }

      try {
        var blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
        showFeedback(
          'Exported ' + String(entryKeys.length) + (entryKeys.length === 1 ? ' entry' : ' entries') + ' to ' + filename + '.',
          'success'
        );
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Failed to export CSV file.', 'error');
      }
    });

    // Hourly History actions (Excel sample, Import Excel/CSV, Export CSV)
    dom.hourlyHistoryGoDailyBtn.addEventListener('click', function () {
      switchTab('daily');
    });

    function clearHourlyImportDraft() {
      state.hourlyImportDraft = null;
      if (dom.hourlyImportFileInput) {
        dom.hourlyImportFileInput.value = '';
      }
      renderHourlyImportPanel();
    }

    function renderHourlyImportPanel() {
      var draft = state.hourlyImportDraft;
      if (!draft) {
        dom.hourlyImportPanel.hidden = true;
        dom.hourlyImportErrorsList.innerHTML = '';
        dom.hourlyImportPreviewBody.innerHTML = '';
        return;
      }

      dom.hourlyImportPanel.hidden = false;
      dom.hourlyImportFileTitle.textContent = 'Hourly Import Preview: ' + draft.fileName;

      var validEntries = draft.validEntries || [];
      var errors = draft.errors || [];
      var existingConflicts = 0;
      for (var i = 0; i < validEntries.length; i += 1) {
        if (state.hourlyEntries[validEntries[i].date]) {
          existingConflicts += 1;
        }
      }

      var hasErrors = errors.length > 0;
      var readyToImportCount = draft.mode === 'skip'
        ? (validEntries.length - existingConflicts)
        : validEntries.length;

      if (hasErrors) {
        dom.hourlyImportSummaryText.textContent =
          'Found ' + String(errors.length) + (errors.length === 1 ? ' issue' : ' issues') +
          ' in this file. Fix the highlighted rows and upload again.';
      } else {
        var conflictNote = existingConflicts > 0
          ? (' · ' + String(existingConflicts) + ' existing ' + (existingConflicts === 1 ? 'date' : 'dates') + ' matched')
          : ' · All dates are new';
        dom.hourlyImportSummaryText.textContent =
          String(validEntries.length) + (validEntries.length === 1 ? ' valid shift' : ' valid shifts') +
          ' parsed' + conflictNote + '.';
      }

      dom.hourlyImportModeRow.hidden = hasErrors || existingConflicts === 0;
      dom.hourlyImportModeOverwrite.classList.toggle('is-selected', draft.mode === 'overwrite');
      dom.hourlyImportModeOverwrite.setAttribute('aria-pressed', draft.mode === 'overwrite' ? 'true' : 'false');
      dom.hourlyImportModeSkip.classList.toggle('is-selected', draft.mode === 'skip');
      dom.hourlyImportModeSkip.setAttribute('aria-pressed', draft.mode === 'skip' ? 'true' : 'false');

      dom.hourlyImportErrorsList.innerHTML = '';
      if (hasErrors) {
        dom.hourlyImportErrorsList.hidden = false;
        var limit = Math.min(errors.length, 25);
        for (var eIdx = 0; eIdx < limit; eIdx += 1) {
          var li = document.createElement('li');
          li.textContent = errors[eIdx];
          dom.hourlyImportErrorsList.appendChild(li);
        }
        if (errors.length > limit) {
          var moreLi = document.createElement('li');
          moreLi.textContent = '...and ' + String(errors.length - limit) + ' more issues.';
          dom.hourlyImportErrorsList.appendChild(moreLi);
        }
      } else {
        dom.hourlyImportErrorsList.hidden = true;
      }

      dom.hourlyImportPreviewBody.innerHTML = '';
      if (!hasErrors && validEntries.length > 0 && hourlyApi) {
        dom.hourlyImportPreviewWrap.hidden = false;
        var cfg = getHourlySettings();
        var previewSorted = validEntries.slice().sort(function (a, b) {
          return b.date.localeCompare(a.date);
        });
        var maxPreview = Math.min(previewSorted.length, 50);
        for (var p = 0; p < maxPreview; p += 1) {
          var item = previewSorted[p];
          var calcRes = hourlyApi.calculateHourlyEntry(item, cfg);
          var exists = Boolean(state.hourlyEntries[item.date]);

          var tr = document.createElement('tr');
          var dateTd = document.createElement('td');
          dateTd.className = 'tabular-num';
          dateTd.textContent = item.date + ' (' + shifts.formatDisplayDate(item.date) + ')';

          var shiftTd = document.createElement('td');
          shiftTd.className = 'tabular-num';
          shiftTd.textContent = formatShiftRangeLabel(item);

          var workedTd = document.createElement('td');
          workedTd.className = 'num-col tabular-num';
          workedTd.textContent = hourlyApi.formatDurationHm(calcRes.workedMinutes);

          var payTd = document.createElement('td');
          payTd.className = 'num-col tabular-num';
          payTd.textContent = hourlyApi.formatYenFromTimes6000(calcRes.totalPayTimes6000);

          var statusTd = document.createElement('td');
          if (!exists) {
            statusTd.className = 'import-status-new';
            statusTd.textContent = 'New shift';
          } else if (draft.mode === 'skip') {
            statusTd.className = 'import-status-skip';
            statusTd.textContent = 'Will skip';
          } else {
            statusTd.className = 'import-status-update';
            statusTd.textContent = 'Will overwrite';
          }

          tr.appendChild(dateTd);
          tr.appendChild(shiftTd);
          tr.appendChild(workedTd);
          tr.appendChild(payTd);
          tr.appendChild(statusTd);
          dom.hourlyImportPreviewBody.appendChild(tr);
        }
        if (previewSorted.length > maxPreview) {
          var moreTr = document.createElement('tr');
          var moreTd = document.createElement('td');
          moreTd.colSpan = 5;
          moreTd.className = 'muted-meta';
          moreTd.textContent = '+ ' + String(previewSorted.length - maxPreview) + ' additional shifts will also be imported.';
          moreTr.appendChild(moreTd);
          dom.hourlyImportPreviewBody.appendChild(moreTr);
        }
      } else {
        dom.hourlyImportPreviewWrap.hidden = true;
      }

      dom.hourlyConfirmImportBtn.disabled = draft.isImporting || hasErrors || readyToImportCount <= 0;
      dom.hourlyConfirmImportBtn.textContent = draft.isImporting
        ? 'Importing...'
        : ('Import ' + String(readyToImportCount) + (readyToImportCount === 1 ? ' Shift' : ' Shifts'));
    }

    async function handleParsedHourlyImportSource(fileName, byteSize, bufferOrText, isCsv) {
      if (byteSize > spreadsheetApi.MAX_IMPORT_FILE_BYTES) {
        showFeedback('Selected file is too large (maximum 5 MB).', 'error');
        return;
      }

      var rows;
      if (isCsv) {
        var csvText = typeof bufferOrText === 'string'
          ? bufferOrText
          : new TextDecoder('utf-8').decode(new Uint8Array(bufferOrText));
        rows = spreadsheetApi.parseCsvText(csvText);
      } else {
        if (typeof window.readXlsxFile !== 'function') {
          throw new Error('Excel reader library failed to load.');
        }
        var sheetsList = await window.readXlsxFile(bufferOrText);
        if (Array.isArray(sheetsList) && sheetsList.length > 0 && sheetsList[0] && Array.isArray(sheetsList[0].data)) {
          rows = sheetsList[0].data;
        } else if (Array.isArray(sheetsList)) {
          rows = sheetsList;
        } else {
          rows = [];
        }
      }

      var parsed = spreadsheetApi.parseHourlySpreadsheetRows(rows);
      state.hourlyImportDraft = {
        fileName: fileName,
        validEntries: parsed.validEntries,
        errors: parsed.errors,
        mode: 'overwrite',
        isImporting: false
      };
      renderHourlyImportPanel();
    }

    dom.hourlyExportSampleXlsxBtn.addEventListener('click', async function () {
      if (typeof window.writeXlsxFile !== 'function' || !spreadsheetApi) {
        showFeedback('Excel generator library is unavailable.', 'error');
        return;
      }

      dom.hourlyExportSampleXlsxBtn.disabled = true;
      var filename = 'housekeeping-hourly-sample-template.xlsx';
      try {
        var sheetsData = spreadsheetApi.buildHourlySampleWorkbookSheets(shifts.getTodayInTokyo());
        var blob = await window.writeXlsxFile(sheetsData).toBlob();

        if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.exportBinaryFile === 'function') {
          binaryExportCounter += 1;
          var reqId = 'hxlsx_' + String(Date.now()) + '_' + String(binaryExportCounter);
          var base64 = await blobToBase64(blob);
          var mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          var nativeRes = await new Promise(function (resolve, reject) {
            pendingBinaryExportResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.exportBinaryFile(reqId, filename, mime, base64);
          });
          if (nativeRes && nativeRes.cancelled) {
            return;
          }
          if (!nativeRes || !nativeRes.ok) {
            throw new Error((nativeRes && nativeRes.error) || 'Failed to save sample Hourly Excel file.');
          }
          showFeedback('Sample Hourly Excel template saved. Fill your shifts and import via Import Excel / CSV.', 'success');
          return;
        }

        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
        showFeedback('Downloaded ' + filename + '. Fill your hourly shifts and import it back here.', 'success');
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Failed to create sample Hourly Excel file.', 'error');
      } finally {
        dom.hourlyExportSampleXlsxBtn.disabled = false;
      }
    });

    dom.hourlyImportDataBtn.addEventListener('click', async function () {
      if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.pickImportFile === 'function') {
        try {
          importPickCounter += 1;
          var reqId = 'himp_' + String(Date.now()) + '_' + String(importPickCounter);
          var picked = await new Promise(function (resolve, reject) {
            pendingImportPickResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.pickImportFile(reqId);
          });
          if (!picked || picked.cancelled) {
            return;
          }
          if (!picked.ok || !picked.base64) {
            throw new Error((picked && picked.error) || 'Could not read selected file.');
          }
          var pickedName = picked.fileName || 'hourly-import.xlsx';
          var lowerName = pickedName.toLowerCase();
          var isCsv = lowerName.endsWith('.csv') || (picked.mimeType && picked.mimeType.indexOf('csv') !== -1);
          var buffer = base64ToArrayBuffer(picked.base64);
          await handleParsedHourlyImportSource(pickedName, buffer.byteLength, buffer, isCsv);
        } catch (err) {
          showFeedback(err && err.message ? err.message : 'Failed to read spreadsheet file.', 'error');
        }
        return;
      }
      dom.hourlyImportFileInput.click();
    });

    dom.hourlyImportFileInput.addEventListener('change', async function () {
      var file = dom.hourlyImportFileInput.files && dom.hourlyImportFileInput.files[0];
      if (!file) return;

      var lowerName = (file.name || '').toLowerCase();
      var isCsv = lowerName.endsWith('.csv') || (file.type && file.type.indexOf('csv') !== -1);
      var isXlsx = lowerName.endsWith('.xlsx') || (file.type && file.type.indexOf('spreadsheetml') !== -1);

      if (!isCsv && !isXlsx) {
        dom.hourlyImportFileInput.value = '';
        showFeedback('Please choose an .xlsx Excel file or .csv file.', 'error');
        return;
      }

      try {
        if (isCsv) {
          var text = await file.text();
          await handleParsedHourlyImportSource(file.name, file.size, text, true);
        } else {
          await handleParsedHourlyImportSource(file.name, file.size, file, false);
        }
      } catch (err) {
        dom.hourlyImportFileInput.value = '';
        showFeedback(
          err && err.message
            ? ('Could not read "' + file.name + '": ' + err.message)
            : 'Could not parse spreadsheet file.',
          'error'
        );
      }
    });

    dom.hourlyImportModeOverwrite.addEventListener('click', function () {
      if (!state.hourlyImportDraft) return;
      state.hourlyImportDraft.mode = 'overwrite';
      renderHourlyImportPanel();
    });

    dom.hourlyImportModeSkip.addEventListener('click', function () {
      if (!state.hourlyImportDraft) return;
      state.hourlyImportDraft.mode = 'skip';
      renderHourlyImportPanel();
    });

    dom.hourlyCancelImportBtn.addEventListener('click', clearHourlyImportDraft);

    dom.hourlyConfirmImportBtn.addEventListener('click', async function () {
      var draft = state.hourlyImportDraft;
      if (!draft || draft.isImporting || (draft.errors && draft.errors.length > 0) || !draft.validEntries.length) {
        return;
      }
      draft.isImporting = true;
      renderHourlyImportPanel();

      try {
        var res = await adapter.importHourlyEntries(draft.validEntries, draft.mode);
        if (res && res.hourlyEntries) {
          state.hourlyEntries = res.hourlyEntries;
        }
        var importedCount = res && typeof res.importedCount === 'number' ? res.importedCount : draft.validEntries.length;
        var skippedCount = res && typeof res.skippedCount === 'number' ? res.skippedCount : 0;

        clearHourlyImportDraft();
        loadDateIntoHourlyForm(state.hourlyDaily.selectedDate);
        renderHourlyHistoryScreen();
        renderHourlyMonthlyScreen();

        var msg = 'Imported ' + String(importedCount) + (importedCount === 1 ? ' hourly shift' : ' hourly shifts') + '.';
        if (skippedCount > 0) {
          msg += ' Skipped ' + String(skippedCount) + ' existing ' + (skippedCount === 1 ? 'date' : 'dates') + '.';
        }
        showFeedback(msg, 'success');
      } catch (err) {
        draft.isImporting = false;
        renderHourlyImportPanel();
        showFeedback(err && err.message ? err.message : 'Failed to import hourly shifts.', 'error');
      }
    });

    dom.hourlyExportCsvBtn.addEventListener('click', async function () {
      if (!hourlyApi) return;
      var entryKeys = Object.keys(state.hourlyEntries);
      if (entryKeys.length === 0) {
        showFeedback('No hourly shifts available to export.', 'warning');
        return;
      }

      var csvContent = hourlyApi.exportHourlyEntriesToCsv(state.hourlyEntries, getHourlySettings());
      var filename = 'housekeeping-hourly-' + shifts.getTodayInTokyo() + '.csv';

      if (state.mode === 'android' && state.nativeBridge && typeof state.nativeBridge.exportCsvFile === 'function') {
        dom.hourlyExportCsvBtn.disabled = true;
        try {
          csvExportCounter += 1;
          var reqId = 'hcsv_' + String(Date.now()) + '_' + String(csvExportCounter);
          var nativeRes = await new Promise(function (resolve, reject) {
            pendingCsvExportResolvers[reqId] = { resolve: resolve, reject: reject };
            state.nativeBridge.exportCsvFile(reqId, filename, '\uFEFF' + csvContent);
          });
          if (nativeRes && nativeRes.cancelled) {
            return;
          }
          if (!nativeRes || !nativeRes.ok) {
            throw new Error((nativeRes && nativeRes.error) || 'Failed to save CSV file.');
          }
          showFeedback(
            'Exported ' + String(entryKeys.length) + (entryKeys.length === 1 ? ' shift' : ' shifts') + ' to CSV.',
            'success'
          );
        } catch (err) {
          showFeedback(err && err.message ? err.message : 'Failed to export CSV.', 'error');
        } finally {
          dom.hourlyExportCsvBtn.disabled = Object.keys(state.hourlyEntries).length === 0;
        }
        return;
      }

      try {
        var blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
        showFeedback(
          'Exported ' + String(entryKeys.length) + (entryKeys.length === 1 ? ' shift' : ' shifts') + ' to ' + filename + '.',
          'success'
        );
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Failed to export CSV file.', 'error');
      }
    });

    // Monthly controls (Point System)
    dom.monthlyPicker.addEventListener('change', function () {
      if (shifts.isValidMonthStr(dom.monthlyPicker.value)) {
        state.monthly.selectedMonth = dom.monthlyPicker.value;
        renderMonthlyScreen();
      }
    });
    function onFallbackMonthChange() {
      var candidate = dom.monthlyYearSelect.value + '-' + dom.monthlyMonthSelect.value;
      if (shifts.isValidMonthStr(candidate)) {
        state.monthly.selectedMonth = candidate;
        renderMonthlyScreen();
      }
    }
    dom.monthlyYearSelect.addEventListener('change', onFallbackMonthChange);
    dom.monthlyMonthSelect.addEventListener('change', onFallbackMonthChange);
    dom.prevMonthBtn.addEventListener('click', function () {
      state.monthly.selectedMonth = shifts.addMonths(state.monthly.selectedMonth, -1);
      renderMonthlyScreen();
    });
    dom.nextMonthBtn.addEventListener('click', function () {
      state.monthly.selectedMonth = shifts.addMonths(state.monthly.selectedMonth, 1);
      renderMonthlyScreen();
    });
    dom.currentMonthBtn.addEventListener('click', function () {
      state.monthly.selectedMonth = shifts.getCurrentMonthInTokyo();
      renderMonthlyScreen();
    });

    // Monthly controls (Hourly System)
    dom.hourlyMonthlyPicker.addEventListener('change', function () {
      if (shifts.isValidMonthStr(dom.hourlyMonthlyPicker.value)) {
        state.hourlyMonthly.selectedMonth = dom.hourlyMonthlyPicker.value;
        renderHourlyMonthlyScreen();
      }
    });
    function onFallbackHourlyMonthChange() {
      var candidate = dom.hourlyMonthlyYearSelect.value + '-' + dom.hourlyMonthlyMonthSelect.value;
      if (shifts.isValidMonthStr(candidate)) {
        state.hourlyMonthly.selectedMonth = candidate;
        renderHourlyMonthlyScreen();
      }
    }
    dom.hourlyMonthlyYearSelect.addEventListener('change', onFallbackHourlyMonthChange);
    dom.hourlyMonthlyMonthSelect.addEventListener('change', onFallbackHourlyMonthChange);
    dom.hourlyPrevMonthBtn.addEventListener('click', function () {
      state.hourlyMonthly.selectedMonth = shifts.addMonths(state.hourlyMonthly.selectedMonth, -1);
      renderHourlyMonthlyScreen();
    });
    dom.hourlyNextMonthBtn.addEventListener('click', function () {
      state.hourlyMonthly.selectedMonth = shifts.addMonths(state.hourlyMonthly.selectedMonth, 1);
      renderHourlyMonthlyScreen();
    });
    dom.hourlyCurrentMonthBtn.addEventListener('click', function () {
      state.hourlyMonthly.selectedMonth = shifts.getCurrentMonthInTokyo();
      renderHourlyMonthlyScreen();
    });

    // Settings: Save Hourly Wage & Overtime Rules
    if (dom.hourlyOvertimeEnabledInput) {
      dom.hourlyOvertimeEnabledInput.addEventListener('change', function () {
        dom.hourlyOvertimePercentInput.disabled = !dom.hourlyOvertimeEnabledInput.checked;
      });
    }

    if (dom.hourlySettingsForm) {
      dom.hourlySettingsForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!hourlyApi) return;
        dom.hourlySettingsError.hidden = true;
        dom.hourlyRateInput.classList.remove('is-invalid');
        dom.hourlyDefaultBreakInput.classList.remove('is-invalid');
        dom.hourlyOvertimePercentInput.classList.remove('is-invalid');

        var candidate = {
          hourlyRate: dom.hourlyRateInput.value,
          defaultBreakMinutes: dom.hourlyDefaultBreakInput.value,
          overtimeEnabled: Boolean(dom.hourlyOvertimeEnabledInput.checked),
          overtimePercent: dom.hourlyOvertimePercentInput.value
        };

        var normalizedHourly;
        try {
          normalizedHourly = hourlyApi.normalizeHourlySettings(candidate);
        } catch (err) {
          var msg = err && err.message ? err.message : 'Invalid hourly wage settings.';
          if (/rate|hourly/i.test(msg)) dom.hourlyRateInput.classList.add('is-invalid');
          if (/break/i.test(msg)) dom.hourlyDefaultBreakInput.classList.add('is-invalid');
          if (/overtime/i.test(msg)) dom.hourlyOvertimePercentInput.classList.add('is-invalid');
          dom.hourlySettingsError.textContent = msg;
          dom.hourlySettingsError.hidden = false;
          return;
        }

        dom.saveHourlySettingsBtn.disabled = true;
        try {
          var updatedSettings = await adapter.saveHourlySettings(normalizedHourly);
          state.settings = updatedSettings;
          if (!state.hourlyEntries[state.hourlyDaily.selectedDate] && !hasUnsavedHourlyChanges()) {
            loadDateIntoHourlyForm(state.hourlyDaily.selectedDate);
          } else {
            renderHourlyDailyScreen();
          }
          renderHourlyHistoryScreen();
          renderHourlyMonthlyScreen();
          showFeedback('Hourly wage settings saved. All shifts and monthly payslips updated retroactively.', 'success');
        } catch (err) {
          dom.hourlySettingsError.textContent = err && err.message ? err.message : 'Failed to save hourly settings.';
          dom.hourlySettingsError.hidden = false;
        } finally {
          dom.saveHourlySettingsBtn.disabled = false;
        }
      });
    }

    // Settings: Save Rates
    dom.ratesForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      dom.ratesError.hidden = true;

      var nextRates = {};
      var inputs = dom.ratesFields.querySelectorAll('input[data-rate-id]');
      for (var i = 0; i < inputs.length; i += 1) {
        var id = inputs[i].getAttribute('data-rate-id');
        var check = calc.validateRate(inputs[i].value);
        if (!check.valid) {
          inputs[i].classList.add('is-invalid');
          dom.ratesError.textContent = check.error;
          dom.ratesError.hidden = false;
          return;
        }
        inputs[i].classList.remove('is-invalid');
        nextRates[id] = check.value;
      }

      dom.saveRatesBtn.disabled = true;
      try {
        var updatedSettings = await adapter.saveRates(nextRates);
        state.settings = updatedSettings;
        renderDailyScreen();
        renderHistoryScreen();
        renderMonthlyScreen();
        showFeedback('Rates saved. All daily, historical, and monthly totals updated retroactively.', 'success');
      } catch (err) {
        dom.ratesError.textContent = err && err.message ? err.message : 'Failed to save rates.';
        dom.ratesError.hidden = false;
      } finally {
        dom.saveRatesBtn.disabled = false;
      }
    });

    // Settings: Save FIX No.
    dom.fixNoForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      dom.fixNoError.hidden = true;
      var trimmed = dom.fixNoInput.value.trim();
      if (!/^\d{1,20}$/.test(trimmed)) {
        dom.fixNoInput.classList.add('is-invalid');
        dom.fixNoError.textContent = 'FIX No. must be a non-empty numeric identifier (e.g., 76 or 076).';
        dom.fixNoError.hidden = false;
        return;
      }
      dom.fixNoInput.classList.remove('is-invalid');
      dom.saveFixNoBtn.disabled = true;

      try {
        var updatedSettings = await adapter.saveFixNo(trimmed);
        state.settings = updatedSettings;
        dom.fixNoInput.value = updatedSettings.fixNo;
        renderDailyScreen();
        showFeedback('FIX No. updated to ' + updatedSettings.fixNo + '.', 'success');
      } catch (err) {
        dom.fixNoError.textContent = err && err.message ? err.message : 'Failed to save FIX No.';
        dom.fixNoError.hidden = false;
      } finally {
        dom.saveFixNoBtn.disabled = false;
      }
    });

    // Settings: Calendar & Shifts
    dom.calPrevBtn.addEventListener('click', function () {
      state.settingsDraft.calendarMonth = shifts.addMonths(state.settingsDraft.calendarMonth, -1);
      renderShiftCalendar();
    });
    dom.calNextBtn.addEventListener('click', function () {
      state.settingsDraft.calendarMonth = shifts.addMonths(state.settingsDraft.calendarMonth, 1);
      renderShiftCalendar();
    });
    dom.shiftTimeInput.addEventListener('change', function () {
      if (shifts.isValidTimeStr(dom.shiftTimeInput.value)) {
        state.settingsDraft.shifts.notificationTime = dom.shiftTimeInput.value;
      }
    });

    dom.saveShiftsBtn.addEventListener('click', async function () {
      dom.shiftsError.hidden = true;
      var timeVal = dom.shiftTimeInput.value;
      if (!shifts.isValidTimeStr(timeVal)) {
        dom.shiftsError.textContent = 'Enter a valid notification time (HH:MM).';
        dom.shiftsError.hidden = false;
        return;
      }
      state.settingsDraft.shifts.notificationTime = timeVal;
      dom.saveShiftsBtn.disabled = true;

      try {
        var res = await adapter.saveShifts(state.settingsDraft.shifts);
        state.settings = res.settings;
        renderNotificationStatus();
        if (res.nativeSyncWarning) {
          showFeedback('Shift settings saved, but alarm scheduling reported: ' + res.nativeSyncWarning, 'warning');
        } else {
          showFeedback('Shift schedule saved.', 'success');
        }
      } catch (err) {
        dom.shiftsError.textContent = err && err.message ? err.message : 'Failed to save shift settings.';
        dom.shiftsError.hidden = false;
      } finally {
        dom.saveShiftsBtn.disabled = false;
      }
    });

    dom.reqNotifPermBtn.addEventListener('click', function () {
      if (adapter.requestNotificationPermission) {
        adapter.requestNotificationPermission();
      }
    });
    dom.openAlarmSettingsBtn.addEventListener('click', function () {
      if (adapter.openExactAlarmSettings) {
        adapter.openExactAlarmSettings();
      }
    });

    // Settings: AI Model & Android API Key
    dom.aiModelForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      dom.aiModelError.hidden = true;
      var modelVal = dom.aiModelInput.value.trim();
      if (modelVal.length < 2 || modelVal.length > 120 || !/^[a-zA-Z0-9._:/-]+$/.test(modelVal)) {
        dom.aiModelInput.classList.add('is-invalid');
        dom.aiModelError.textContent = 'Enter a valid OpenRouter model ID (e.g., openai/gpt-4o-mini).';
        dom.aiModelError.hidden = false;
        return;
      }
      dom.aiModelInput.classList.remove('is-invalid');
      dom.saveAiBtn.disabled = true;

      try {
        var res = await adapter.saveAiSettings({ model: modelVal });
        state.settings = res.settings;
        if (typeof res.aiConfigured === 'boolean') {
          state.aiConfigured = res.aiConfigured;
        }
        renderAiSettings();
        showFeedback('AI model settings saved.', 'success');
      } catch (err) {
        dom.aiModelError.textContent = err && err.message ? err.message : 'Failed to save AI settings.';
        dom.aiModelError.hidden = false;
      } finally {
        dom.saveAiBtn.disabled = false;
      }
    });

    dom.saveAndroidKeyBtn.addEventListener('click', async function () {
      dom.androidApiKeyError.hidden = true;
      var keyVal = dom.androidApiKeyInput.value.trim();
      if (!keyVal) {
        dom.androidApiKeyError.textContent = 'Enter an OpenRouter API key.';
        dom.androidApiKeyError.hidden = false;
        return;
      }
      try {
        var res = await adapter.setOpenRouterApiKey(keyVal);
        state.aiConfigured = Boolean(res.aiConfigured);
        dom.androidApiKeyInput.value = '';
        renderAiSettings();
        showFeedback('OpenRouter API key saved securely on device.', 'success');
      } catch (err) {
        dom.androidApiKeyError.textContent = err && err.message ? err.message : 'Could not save API key.';
        dom.androidApiKeyError.hidden = false;
      }
    });

    dom.clearAndroidKeyBtn.addEventListener('click', async function () {
      if (!adapter.clearOpenRouterApiKey) return;
      try {
        var res = await adapter.clearOpenRouterApiKey();
        state.aiConfigured = Boolean(res.aiConfigured);
        dom.androidApiKeyInput.value = '';
        renderAiSettings();
        showFeedback('OpenRouter API key cleared.', 'success');
      } catch (err) {
        showFeedback(err && err.message ? err.message : 'Failed to clear API key.', 'error');
      }
    });

    // Settings: Google Sign-In & Drive Cloud Backup
    async function handleGoogleAuthClick() {
      if (!cloudBackupApi || state.cloud.isBusy) return;
      state.cloud.error = '';
      state.cloud.statusMessage = '';
      state.cloud.isBusy = true;
      renderCloudBackupSection();

      try {
        var authRes = await cloudBackupApi.signInWithGoogle();
        state.cloud.user = authRes.user;
        state.cloud.hasToken = Boolean(authRes.accessToken);
        showFeedback('Signed in with Google (' + (authRes.user && authRes.user.email ? authRes.user.email : 'connected') + ').', 'success');
      } catch (err) {
        state.cloud.error = err && err.message ? err.message : 'Google sign-in failed.';
        if (cloudBackupApi.getCurrentUser()) {
          state.cloud.hasToken = Boolean(cloudBackupApi.getAccessToken());
        }
      } finally {
        state.cloud.isBusy = false;
        renderCloudBackupSection();
      }
    }

    if (dom.googleSigninBtn) {
      dom.googleSigninBtn.addEventListener('click', handleGoogleAuthClick);
    }
    if (dom.googleReconnectBtn) {
      dom.googleReconnectBtn.addEventListener('click', handleGoogleAuthClick);
    }

    if (dom.googleSignoutBtn) {
      dom.googleSignoutBtn.addEventListener('click', async function () {
        if (!cloudBackupApi || state.cloud.isBusy) return;
        state.cloud.error = '';
        state.cloud.isBusy = true;
        renderCloudBackupSection();
        try {
          await cloudBackupApi.signOut();
          state.cloud.user = null;
          state.cloud.hasToken = false;
          state.cloud.remoteFile = null;
          state.cloud.remoteBackup = null;
          state.cloud.statusMessage = '';
          showFeedback('Signed out of Google.', 'success');
        } catch (err) {
          state.cloud.error = err && err.message ? err.message : 'Failed to sign out.';
        } finally {
          state.cloud.isBusy = false;
          renderCloudBackupSection();
        }
      });
    }

    if (dom.driveBackupBtn) {
      dom.driveBackupBtn.addEventListener('click', async function () {
        if (!cloudBackupApi || state.cloud.isBusy) return;
        var token = cloudBackupApi.getAccessToken();
        if (!token) {
          state.cloud.hasToken = false;
          state.cloud.error = 'Please reconnect Google Drive first.';
          renderCloudBackupSection();
          return;
        }

        state.cloud.error = '';
        state.cloud.isBusy = true;
        renderCloudBackupSection();

        try {
          var existingFile = await cloudBackupApi.findBackupFile(token);
          var userEmail = state.cloud.user && state.cloud.user.email ? state.cloud.user.email : '';
          var payload = cloudBackupApi.buildBackupPayload({
            settings: state.settings,
            entries: state.entries,
            hourlyEntries: state.hourlyEntries
          }, userEmail);

          if (existingFile) {
            state.cloud.isBusy = false;
            renderCloudBackupSection();
            var overwriteConfirmed = await showConfirmModal({
              title: 'Overwrite Google Drive Backup?',
              message:
                'Update existing backup "' + existingFile.name + '" (last saved ' +
                formatBackupTimestamp(existingFile.modifiedTime) + ') in your Google Drive with ' +
                String(payload.entryCount) + (payload.entryCount === 1 ? ' point entry' : ' point entries') + ', ' +
                String(payload.hourlyEntryCount) + (payload.hourlyEntryCount === 1 ? ' hourly shift' : ' hourly shifts') +
                ', and your current settings?',
              cancelLabel: 'Cancel',
              confirmLabel: 'Overwrite Backup',
              confirmClass: 'btn-primary'
            });
            if (!overwriteConfirmed) {
              return;
            }
            state.cloud.isBusy = true;
            renderCloudBackupSection();
          }

          var savedMeta = await cloudBackupApi.saveBackupToDrive(
            token,
            payload,
            existingFile ? existingFile.id : null
          );

          state.cloud.remoteFile = savedMeta;
          state.cloud.remoteBackup = payload;
          state.cloud.statusMessage = '';
          showFeedback(
            'Backed up ' + String(payload.entryCount) +
            (payload.entryCount === 1 ? ' point entry' : ' point entries') + ', ' +
            String(payload.hourlyEntryCount) +
            (payload.hourlyEntryCount === 1 ? ' hourly shift' : ' hourly shifts') +
            ', and settings to Google Drive.',
            'success'
          );
        } catch (err) {
          state.cloud.hasToken = Boolean(cloudBackupApi.getAccessToken());
          state.cloud.error = err && err.message ? err.message : 'Google Drive backup failed.';
        } finally {
          state.cloud.isBusy = false;
          renderCloudBackupSection();
        }
      });
    }

    if (dom.driveCheckBtn) {
      dom.driveCheckBtn.addEventListener('click', async function () {
        if (!cloudBackupApi || state.cloud.isBusy) return;
        var token = cloudBackupApi.getAccessToken();
        if (!token) {
          state.cloud.hasToken = false;
          state.cloud.error = 'Please reconnect Google Drive first.';
          renderCloudBackupSection();
          return;
        }

        state.cloud.error = '';
        state.cloud.isBusy = true;
        renderCloudBackupSection();

        try {
          var file = await cloudBackupApi.findBackupFile(token);
          if (!file) {
            state.cloud.remoteFile = null;
            state.cloud.remoteBackup = null;
            state.cloud.statusMessage = 'No backup file found in your Google Drive yet. Click "Back Up to Google Drive" to save your first backup.';
            showFeedback('No existing backup found on Google Drive.', 'warning');
          } else {
            var downloaded = await cloudBackupApi.downloadBackupFromDrive(token, file.id);
            state.cloud.remoteFile = file;
            state.cloud.remoteBackup = downloaded;
            state.cloud.statusMessage = '';
            showFeedback(
              'Found backup with ' + String(downloaded.entryCount) +
              (downloaded.entryCount === 1 ? ' point entry' : ' point entries') + ' and ' +
              String(downloaded.hourlyEntryCount || 0) +
              ((downloaded.hourlyEntryCount || 0) === 1 ? ' hourly shift' : ' hourly shifts') + '.',
              'success'
            );
          }
        } catch (err) {
          state.cloud.hasToken = Boolean(cloudBackupApi.getAccessToken());
          state.cloud.error = err && err.message ? err.message : 'Failed to check Google Drive backup.';
        } finally {
          state.cloud.isBusy = false;
          renderCloudBackupSection();
        }
      });
    }

    async function handleRestoreBackup(mode) {
      if (!state.cloud.remoteBackup || state.cloud.isBusy) return;
      var backup = state.cloud.remoteBackup;
      var count = backup.entryCount;
      var hourlyCount = typeof backup.hourlyEntryCount === 'number'
        ? backup.hourlyEntryCount
        : Object.keys((backup.data && backup.data.hourlyEntries) || {}).length;
      var savedTime = formatBackupTimestamp(
        (state.cloud.remoteFile && state.cloud.remoteFile.modifiedTime) || backup.exportedAt
      );

      var confirmed = await showConfirmModal(
        mode === 'replace'
          ? {
              title: 'Replace All Local Data?',
              message:
                'Restore backup from ' + savedTime + ' (' + String(count) +
                (count === 1 ? ' point entry' : ' point entries') + ', ' +
                String(hourlyCount) + (hourlyCount === 1 ? ' hourly shift' : ' hourly shifts') +
                ') and overwrite all local entries and settings?',
              cancelLabel: 'Cancel',
              confirmLabel: 'Replace All Data',
              confirmClass: 'btn-danger'
            }
          : {
              title: 'Merge Backup Entries?',
              message:
                'Import ' + String(count) + (count === 1 ? ' point entry' : ' point entries') + ' and ' +
                String(hourlyCount) + (hourlyCount === 1 ? ' hourly shift' : ' hourly shifts') +
                ' from your Google Drive backup (' + savedTime +
                '). Matching dates will be updated while other local dates and settings remain intact.',
              cancelLabel: 'Cancel',
              confirmLabel: 'Merge Entries',
              confirmClass: 'btn-primary'
            }
      );

      if (!confirmed) {
        return;
      }

      state.cloud.error = '';
      state.cloud.isBusy = true;
      renderCloudBackupSection();

      try {
        var restored = await adapter.restoreBackup(backup.data, mode);
        state.settings = restored.settings;
        state.entries = restored.entries || {};
        state.hourlyEntries = restored.hourlyEntries || {};
        loadDateIntoDailyForm(state.daily.selectedDate);
        loadDateIntoHourlyForm(state.hourlyDaily.selectedDate);
        renderHistoryScreen();
        renderHourlyHistoryScreen();
        renderMonthlyScreen();
        renderHourlyMonthlyScreen();
        renderSettingsScreen();

        if (restored.nativeSyncWarning) {
          showFeedback('Backup restored, but alarm scheduling reported: ' + restored.nativeSyncWarning, 'warning');
        } else {
          showFeedback(
            mode === 'replace'
              ? ('Restored full backup (' + String(count) + ' point entries, ' + String(hourlyCount) + ' hourly shifts, and settings).')
              : ('Merged ' + String(count) + ' point entries and ' + String(hourlyCount) + ' hourly shifts into your history.'),
            'success'
          );
        }
      } catch (err) {
        state.cloud.error = err && err.message ? err.message : 'Failed to restore backup.';
      } finally {
        state.cloud.isBusy = false;
        renderCloudBackupSection();
      }
    }

    if (dom.driveRestoreMergeBtn) {
      dom.driveRestoreMergeBtn.addEventListener('click', function () {
        handleRestoreBackup('merge');
      });
    }
    if (dom.driveRestoreReplaceBtn) {
      dom.driveRestoreReplaceBtn.addEventListener('click', function () {
        handleRestoreBackup('replace');
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.activeTab === 'settings') {
        renderNotificationStatus();
      }
    });

    window.__hkOnAndroidResume = function () {
      if (state.activeTab === 'settings') {
        renderNotificationStatus();
      }
    };

    window.__hkOpenDailyEntry = function () {
      switchTab('daily');
    };
  }

  async function init() {
    cacheDom();
    bindEvents();
    updateHeaderClock();
    setInterval(updateHeaderClock, 30000);

    if (cloudBackupApi) {
      var authSetup = cloudBackupApi.initAuth(window.firebase, window.HKFirebaseConfig, {
        onAuthReady: function (user) {
          state.cloud.user = user;
          state.cloud.hasToken = Boolean(cloudBackupApi.getAccessToken());
          state.cloud.error = '';
          renderCloudBackupSection();
        },
        onTokenNeeded: function (user) {
          state.cloud.user = user;
          state.cloud.hasToken = false;
          renderCloudBackupSection();
        },
        onSignedOut: function () {
          state.cloud.user = null;
          state.cloud.hasToken = false;
          state.cloud.remoteFile = null;
          state.cloud.remoteBackup = null;
          state.cloud.statusMessage = '';
          renderCloudBackupSection();
        }
      });
      state.cloud.supported = Boolean(authSetup && authSetup.supported);
      renderCloudBackupSection();
    }

    try {
      var savedEnvPref = null;
      try {
        savedEnvPref = localStorage.getItem(ENV_PREF_KEY);
      } catch (_) {
        savedEnvPref = null;
      }
      var initParams = new URLSearchParams(window.location.search);
      var requestedEnv = initParams.get('env');
      if (requestedEnv === 'hourly' || requestedEnv === 'point') {
        state.paymentEnv = requestedEnv;
      } else if (savedEnvPref === 'hourly' || savedEnvPref === 'point') {
        state.paymentEnv = savedEnvPref;
      }

      var data = await adapter.bootstrap();
      state.settings = data.settings || storageApi.createDefaultData().settings;
      if (!state.settings.hourly && hourlyApi) {
        state.settings.hourly = hourlyApi.cloneDefaultHourlySettings();
      }
      state.entries = data.entries || {};
      state.hourlyEntries = data.hourlyEntries || {};
      state.aiConfigured = Boolean(data.aiConfigured);

      var todayJst = shifts.getTodayInTokyo();
      loadDateIntoDailyForm(todayJst);
      loadDateIntoHourlyForm(todayJst);
      renderHistoryScreen();
      renderHourlyHistoryScreen();
      renderMonthlyScreen();
      renderHourlyMonthlyScreen();
      renderSettingsScreen();
      syncActiveScreensAndEnv();

      var requestedTab = initParams.get('tab');
      if (requestedTab && ['daily', 'history', 'monthly', 'settings'].indexOf(requestedTab) !== -1) {
        switchTab(requestedTab);
      }
    } catch (err) {
      dom.fatalBanner.hidden = false;
      dom.fatalText.textContent = err && err.message
        ? err.message
        : 'Unable to initialize Housekeeping Points storage.';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
