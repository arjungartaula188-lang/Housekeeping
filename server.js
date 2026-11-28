'use strict';

var path = require('node:path');
var express = require('express');
var dotenv = require('dotenv');

dotenv.config();

var storageModule = require('./src/services/storage');
var openrouterModule = require('./src/services/openrouter');
var createEntriesRouter = require('./src/routes/entries');
var createHourlyEntriesRouter = require('./src/routes/hourlyEntries');
var createSettingsRouter = require('./src/routes/settings');
var createPhotoRouter = require('./src/routes/photo');
var createBackupRouter = require('./src/routes/backup');

function createApp(options) {
  var opts = options || {};
  var storage = opts.storage || storageModule.createStorageService({ filePath: opts.dataFile });
  var openrouter = opts.openrouter || openrouterModule.createOpenRouterService();

  var app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', function (_req, res) {
    res.json({ ok: true, mode: 'web' });
  });

  app.get('/api/bootstrap', async function (_req, res, next) {
    try {
      var state = await storage.getState();
      res.json({
        schemaVersion: state.schemaVersion,
        settings: state.settings,
        entries: state.entries,
        hourlyEntries: state.hourlyEntries || {},
        aiConfigured: openrouter.isConfigured()
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/entries', createEntriesRouter(storage));
  app.use('/api/hourly-entries', createHourlyEntriesRouter(storage));
  app.use('/api/settings', createSettingsRouter(storage, openrouter));
  app.use('/api/photo', createPhotoRouter(storage, openrouter));
  app.use('/api/backup', createBackupRouter(storage));

  app.use('/api', function (_req, res) {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  var publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir, {
    etag: true,
    maxAge: 0
  }));

  app.get('*', function (req, res, next) {
    if (req.path.indexOf('/api/') === 0) {
      return next();
    }
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(function (err, _req, res, _next) {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Uploaded image is too large. Maximum size is 10MB.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    var statusCode = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    var message = statusCode >= 500
      ? (err && err.name === 'CorruptedStorageError' ? err.message : 'An unexpected server error occurred.')
      : (err && err.message ? err.message : 'Invalid request.');

    if (statusCode >= 500) {
      console.error('[server error]', err && err.message ? err.message : 'Unknown error');
    }

    return res.status(statusCode).json({ error: message });
  });

  return { app: app, storage: storage, openrouter: openrouter };
}

async function startServer() {
  var host = process.env.HOST || '0.0.0.0';
  var port = Number(process.env.PORT) || 3100;
  var instance = createApp();

  // Initialize or validate storage at startup without silently overwriting corrupted files
  await instance.storage.getState();

  return new Promise(function (resolve) {
    var server = instance.app.listen(port, host, function () {
      console.log('Housekeeping Points listening on http://' + host + ':' + String(port));
      resolve({ server: server, app: instance.app, storage: instance.storage });
    });
  });
}

if (require.main === module) {
  startServer().catch(function (err) {
    console.error('Failed to start Housekeeping Points server:', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  createApp: createApp,
  startServer: startServer
};
