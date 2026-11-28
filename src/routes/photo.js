'use strict';

var express = require('express');
var validation = require('../validation');

function createPhotoRouter(storage, openrouter) {
  var router = express.Router();

  router.get('/status', function (_req, res) {
    res.json({
      aiConfigured: openrouter.isConfigured()
    });
  });

  router.post('/analyze', async function (req, res, next) {
    try {
      var validated = validation.validatePhotoAnalyzePayload(req.body);
      var settings = await storage.getSettings();

      var result = await openrouter.analyzeWorksheetPhoto({
        imageBase64: validated.imageBase64,
        mimeType: validated.mimeType,
        fixNo: validated.fixNo || settings.fixNo,
        model: validated.model || settings.ai.model
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createPhotoRouter;
