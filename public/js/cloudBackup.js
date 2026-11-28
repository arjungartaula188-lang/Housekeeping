(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./calculations'),
      require('./shifts'),
      require('./storage')
    );
  } else {
    root.HKCloudBackup = factory(root.HKCalculations, root.HKShifts, root.HKStorage);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (calculations, shifts, storage) {
  'use strict';

  var SCOPES = ['https://www.googleapis.com/auth/drive.file'];
  var BACKUP_FORMAT = 'housekeeping-points-backup-v1';
  var BACKUP_FILENAME = 'housekeeping-points-backup.json';

  var authInstance = null;
  var googleProvider = null;
  var isSigningIn = false;
  // Access tokens stay strictly in JS memory (never persisted to localStorage/sessionStorage)
  var cachedAccessToken = null;
  var currentUser = null;

  function getAuthErrorMessage(err, fallback) {
    var code = err && err.code ? String(err.code) : '';
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in was cancelled before finishing.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by the browser. Please allow popups for this site and try again.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'Another Google sign-in window is already open.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Internet connection is required to sign in with Google.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/unauthorized-domain') {
      return 'Google sign-in is unavailable in this environment. Open the app in a standard HTTPS browser.';
    }
    if (err && err.message) {
      return err.message;
    }
    return fallback || 'Google authentication failed.';
  }

  function initAuth(firebaseSdk, firebaseConfig, callbacks) {
    var cb = callbacks || {};
    if (!firebaseSdk || typeof firebaseSdk.initializeApp !== 'function' || !firebaseConfig || !firebaseConfig.apiKey) {
      return {
        supported: false,
        unsubscribe: function () {}
      };
    }

    var app;
    if (Array.isArray(firebaseSdk.apps) && firebaseSdk.apps.length > 0) {
      app = firebaseSdk.app();
    } else {
      app = firebaseSdk.initializeApp(firebaseConfig);
    }

    authInstance = firebaseSdk.auth(app);
    googleProvider = new firebaseSdk.auth.GoogleAuthProvider();
    for (var i = 0; i < SCOPES.length; i += 1) {
      googleProvider.addScope(SCOPES[i]);
    }
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    var unsubscribe = authInstance.onAuthStateChanged(function (user) {
      currentUser = user || null;
      if (!user) {
        cachedAccessToken = null;
        if (typeof cb.onSignedOut === 'function') {
          cb.onSignedOut();
        }
        return;
      }

      if (cachedAccessToken) {
        if (typeof cb.onAuthReady === 'function') {
          cb.onAuthReady(user, cachedAccessToken);
        }
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (typeof cb.onTokenNeeded === 'function') {
          cb.onTokenNeeded(user);
        }
      }
    });

    return {
      supported: true,
      unsubscribe: unsubscribe
    };
  }

  async function signInWithGoogle() {
    if (!authInstance || !googleProvider) {
      throw new Error('Google Sign-In is not configured in this build.');
    }

    isSigningIn = true;
    try {
      var result = await authInstance.signInWithPopup(googleProvider);
      var credential = result && result.credential ? result.credential : null;
      var accessToken = credential && credential.accessToken ? credential.accessToken : null;
      if (!accessToken) {
        throw new Error('Could not obtain Google Drive permission token. Please try again.');
      }
      cachedAccessToken = accessToken;
      currentUser = result.user || null;
      return {
        user: currentUser,
        accessToken: cachedAccessToken
      };
    } catch (err) {
      throw new Error(getAuthErrorMessage(err, 'Could not sign in with Google.'));
    } finally {
      isSigningIn = false;
    }
  }

  async function signOut() {
    cachedAccessToken = null;
    currentUser = null;
    if (authInstance && typeof authInstance.signOut === 'function') {
      await authInstance.signOut();
    }
  }

  function getAccessToken() {
    return cachedAccessToken;
  }

  function getCurrentUser() {
    return currentUser;
  }

  function clearCachedAccessToken() {
    cachedAccessToken = null;
  }

  function buildBackupPayload(stateData, userEmail) {
    var cleanData = storage.validatePersistedDocument({
      schemaVersion: 1,
      settings: stateData && stateData.settings ? stateData.settings : storage.createDefaultData().settings,
      entries: stateData && stateData.entries ? stateData.entries : {},
      hourlyEntries: stateData && stateData.hourlyEntries ? stateData.hourlyEntries : {}
    });

    return {
      backupFormat: BACKUP_FORMAT,
      exportedAt: new Date().toISOString(),
      accountEmail: typeof userEmail === 'string' ? userEmail : '',
      entryCount: Object.keys(cleanData.entries).length,
      hourlyEntryCount: Object.keys(cleanData.hourlyEntries || {}).length,
      data: cleanData
    };
  }

  function parseBackupPayload(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Backup file is not a valid JSON object.');
    }

    var candidate = raw.data && raw.backupFormat === BACKUP_FORMAT ? raw.data : raw;
    var validated = storage.validatePersistedDocument(candidate);

    return {
      backupFormat: raw.backupFormat || BACKUP_FORMAT,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : null,
      accountEmail: typeof raw.accountEmail === 'string' ? raw.accountEmail : '',
      entryCount: Object.keys(validated.entries).length,
      hourlyEntryCount: Object.keys(validated.hourlyEntries || {}).length,
      data: validated
    };
  }

  async function driveFetch(fetchImpl, url, accessToken, options) {
    if (!accessToken) {
      throw new Error('Please connect your Google account before accessing Google Drive.');
    }
    var fn = fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
    if (!fn) {
      throw new Error('Network fetch API is unavailable.');
    }

    var opts = options || {};
    var headers = Object.assign({
      Authorization: 'Bearer ' + accessToken
    }, opts.headers || {});

    var res = await fn(url, Object.assign({}, opts, { headers: headers }));
    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) {
        cachedAccessToken = null;
      }
      var authErrPayload = null;
      try {
        authErrPayload = await res.json();
      } catch (_) {
        authErrPayload = null;
      }
      var authDetail = authErrPayload && authErrPayload.error && authErrPayload.error.message
        ? authErrPayload.error.message
        : '';
      if (res.status === 401) {
        throw new Error('Google Drive session expired. Please click Reconnect Google Drive and try again.');
      }
      throw new Error(authDetail || 'Google Drive access was denied. Check Drive permissions and try again.');
    }

    if (!res.ok) {
      var errText = '';
      try {
        var errJson = await res.json();
        errText = errJson && errJson.error && errJson.error.message ? errJson.error.message : '';
      } catch (_) {
        errText = '';
      }
      throw new Error(errText || ('Google Drive request failed (' + String(res.status) + ').'));
    }

    return res;
  }

  async function findBackupFile(accessToken, options) {
    var fetchImpl = options && options.fetchImpl;
    var query = "name='" + BACKUP_FILENAME + "' and trashed=false";
    var url = 'https://www.googleapis.com/drive/v3/files' +
      '?q=' + encodeURIComponent(query) +
      '&spaces=drive' +
      '&orderBy=' + encodeURIComponent('modifiedTime desc') +
      '&pageSize=5' +
      '&fields=' + encodeURIComponent('files(id,name,modifiedTime,size)');

    var res = await driveFetch(fetchImpl, url, accessToken, { method: 'GET' });
    var data = await res.json();
    var files = data && Array.isArray(data.files) ? data.files : [];
    return files.length > 0 ? files[0] : null;
  }

  async function saveBackupToDrive(accessToken, backupPayload, existingFileId, options) {
    var fetchImpl = options && options.fetchImpl;
    var boundary = 'hk_backup_' + String(Date.now()) + '_' + String(Math.floor(Math.random() * 1000000));
    var metadata = existingFileId
      ? { name: BACKUP_FILENAME, mimeType: 'application/json' }
      : { name: BACKUP_FILENAME, mimeType: 'application/json', description: 'Housekeeping Points backup data' };

    var body =
      '--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n' +
      '--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(backupPayload, null, 2) + '\r\n' +
      '--' + boundary + '--';

    var endpoint = existingFileId
      ? ('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(existingFileId) + '?uploadType=multipart&fields=id,name,modifiedTime,size')
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size';

    var res = await driveFetch(fetchImpl, endpoint, accessToken, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'multipart/related; boundary=' + boundary
      },
      body: body
    });

    return res.json();
  }

  async function downloadBackupFromDrive(accessToken, fileId, options) {
    var fetchImpl = options && options.fetchImpl;
    if (!fileId) {
      throw new Error('Backup file ID is missing.');
    }
    var url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media';
    var res = await driveFetch(fetchImpl, url, accessToken, { method: 'GET' });
    var raw = await res.json();
    return parseBackupPayload(raw);
  }

  return {
    SCOPES: SCOPES,
    BACKUP_FORMAT: BACKUP_FORMAT,
    BACKUP_FILENAME: BACKUP_FILENAME,
    initAuth: initAuth,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    getAccessToken: getAccessToken,
    getCurrentUser: getCurrentUser,
    clearCachedAccessToken: clearCachedAccessToken,
    buildBackupPayload: buildBackupPayload,
    parseBackupPayload: parseBackupPayload,
    findBackupFile: findBackupFile,
    saveBackupToDrive: saveBackupToDrive,
    downloadBackupFromDrive: downloadBackupFromDrive
  };
}));
