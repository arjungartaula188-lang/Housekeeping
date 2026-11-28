'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var openrouterModule = require('../src/services/openrouter');
var photoModule = require('../public/js/photo');

test('OpenRouter service fails gracefully when API key is missing and never leaks secret key on errors', async function () {
  var svc = openrouterModule.createOpenRouterService({ apiKey: '' });
  assert.equal(svc.isConfigured(), false);

  await assert.rejects(
    function () {
      return svc.analyzeWorksheetPhoto({
        imageBase64: 'AAAA',
        mimeType: 'image/jpeg',
        fixNo: '76',
        model: 'openai/gpt-4o-mini'
      });
    },
    function (err) {
      assert.equal(err.statusCode, 503);
      return true;
    }
  );

  var secretKey = 'sk-or-secret-test-key-99999';
  var failingSvc = openrouterModule.createOpenRouterService({
    apiKey: secretKey,
    fetchImpl: async function () {
      return {
        ok: false,
        status: 401,
        json: async function () { return {}; }
      };
    }
  });

  await assert.rejects(
    function () {
      return failingSvc.analyzeWorksheetPhoto({
        imageBase64: 'AAAA',
        mimeType: 'image/jpeg',
        fixNo: '076',
        model: 'openai/gpt-4o-mini'
      });
    },
    function (err) {
      assert.equal(err.message.indexOf(secretKey), -1);
      assert.equal(err.statusCode, 401);
      return true;
    }
  );
});

test('OpenRouter service sends FIX No. with leading zeros, parses fenced JSON, and validates half-room counts', async function () {
  var capturedBody = null;
  var svc = openrouterModule.createOpenRouterService({
    apiKey: 'sk-or-test-key',
    fetchImpl: async function (_url, init) {
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async function () {
          return {
            choices: [
              {
                message: {
                  content: '```json\n' + JSON.stringify({
                    fixNoFound: true,
                    counts: {
                      king_out: 2,
                      king_linen: 0.5,
                      twin_out: 1,
                      twin_linen: 0,
                      king_twin_eco: 2,
                      st_out: 0,
                      st_linen: 0,
                      st_eco: 0,
                      exb: 1
                    },
                    notes: 'Matched row for FIX No. 076.'
                  }) + '\n```'
                }
              }
            ]
          };
        }
      };
    }
  });

  var result = await svc.analyzeWorksheetPhoto({
    imageBase64: 'AAAA',
    mimeType: 'image/jpeg',
    fixNo: '076',
    model: 'openai/gpt-4o-mini'
  });

  assert.equal(result.fixNo, '076');
  assert.equal(result.fixNoFound, true);
  assert.equal(result.counts.king_out, 2);
  assert.equal(result.counts.king_linen, 0.5);
  assert.equal(capturedBody.model, 'openai/gpt-4o-mini');
  assert.ok(capturedBody.messages[0].content[0].text.indexOf('"076"') !== -1);

  // Reject invalid non-0.5 count from AI
  assert.throws(
    function () {
      openrouterModule.parseAiWorksheetResponse(JSON.stringify({
        fixNoFound: true,
        counts: { king_out: 1.3 }
      }));
    },
    /multiple of 0\.5/i
  );
});

test('frontend photo module validates Android bridge results', async function () {
  var mockBridge = {
    analyzeWorksheetPhoto: function (requestId) {
      setTimeout(function () {
        // Simulate direct validation check via validateAnalysisResult
      }, 5);
      return requestId;
    }
  };
  assert.equal(typeof mockBridge.analyzeWorksheetPhoto, 'function');

  var valid = photoModule.validateAnalysisResult({
    model: 'openai/gpt-4o-mini',
    fixNo: '76',
    fixNoFound: true,
    counts: { king_out: 1.5 }
  });
  assert.equal(valid.counts.king_out, 1.5);
  assert.equal(valid.counts.exb, 0);
});
