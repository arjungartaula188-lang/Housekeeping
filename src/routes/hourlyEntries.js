'use strict';

var express = require('express');
var validation = require('../validation');

function createHourlyEntriesRouter(storage) {
  var router = express.Router();

  router.get('/', async function (_req, res, next) {
    try {
      var entries = await storage.listHourlyEntries();
      res.json({ entries: entries });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:date', async function (req, res, next) {
    try {
      var validDate = validation.validateDate(req.params.date);
      var entry = await storage.getHourlyEntry(validDate);
      if (!entry) {
        return res.status(404).json({ error: 'Hourly entry not found for ' + validDate + '.' });
      }
      return res.json({ entry: entry });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/import', async function (req, res, next) {
    try {
      var valid = validation.validateHourlyImportPayload(req.body);
      var result = await storage.importHourlyEntries(valid.entries, valid.mode);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async function (req, res, next) {
    try {
      var valid = validation.validateHourlyEntryPayload(req.body);
      var saved = await storage.upsertHourlyEntry(valid.date, valid.entry);
      res.status(200).json({ entry: saved });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:date', async function (req, res, next) {
    try {
      var valid = validation.validateHourlyEntryPayload(req.body, req.params.date);
      var saved = await storage.upsertHourlyEntry(valid.date, valid.entry);
      res.status(200).json({ entry: saved });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:date', async function (req, res, next) {
    try {
      var validDate = validation.validateDate(req.params.date);
      var deleted = await storage.deleteHourlyEntry(validDate);
      if (!deleted) {
        return res.status(404).json({ error: 'Hourly entry not found for ' + validDate + '.' });
      }
      return res.json({ deleted: deleted });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = createHourlyEntriesRouter;
