'use strict';

var express = require('express');
var validation = require('../validation');

function createBackupRouter(storage) {
  var router = express.Router();

  router.post('/restore', async function (req, res, next) {
    try {
      var body = req.body;
      if (!validation.isPlainObject(body)) {
        throw validation.ValidationError('Restore request body must be a JSON object.');
      }
      var mode = body.mode !== undefined ? body.mode : 'replace';
      if (mode !== 'replace' && mode !== 'merge') {
        throw validation.ValidationError('Restore mode must be "replace" or "merge".');
      }
      var snapshot = body.data !== undefined ? body.data : body;
      var state = await storage.restoreBackup(snapshot, mode);
      res.status(200).json({
        schemaVersion: state.schemaVersion,
        settings: state.settings,
        entries: state.entries,
        hourlyEntries: state.hourlyEntries || {},
        mode: mode
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createBackupRouter;
