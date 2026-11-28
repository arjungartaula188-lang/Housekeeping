'use strict';

var express = require('express');
var validation = require('../validation');

function createSettingsRouter(storage, openrouter) {
  var router = express.Router();

  router.get('/', async function (_req, res, next) {
    try {
      var settings = await storage.getSettings();
      res.json({
        settings: settings,
        aiConfigured: openrouter.isConfigured()
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/rates', async function (req, res, next) {
    try {
      var ratesInput = validation.isPlainObject(req.body) && req.body.rates !== undefined
        ? req.body.rates
        : req.body;
      var updated = await storage.updateRates(ratesInput);
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.put('/fix-no', async function (req, res, next) {
    try {
      var fixNoInput = validation.isPlainObject(req.body) ? req.body.fixNo : undefined;
      var updated = await storage.updateFixNo(fixNoInput);
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.put('/shifts', async function (req, res, next) {
    try {
      var shiftsInput = validation.isPlainObject(req.body) && req.body.shifts !== undefined
        ? req.body.shifts
        : req.body;
      var updated = await storage.updateShifts(shiftsInput);
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.put('/ai', async function (req, res, next) {
    try {
      var aiInput = validation.isPlainObject(req.body) && req.body.ai !== undefined
        ? req.body.ai
        : req.body;
      var updated = await storage.updateAiSettings(aiInput);
      res.json({
        settings: updated,
        aiConfigured: openrouter.isConfigured()
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/hourly', async function (req, res, next) {
    try {
      var hourlyInput = validation.isPlainObject(req.body) && req.body.hourly !== undefined
        ? req.body.hourly
        : req.body;
      var updated = await storage.updateHourlySettings(hourlyInput);
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createSettingsRouter;
