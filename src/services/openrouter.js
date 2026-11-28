'use strict';

var calculations = require('../../public/js/calculations');
var validation = require('../validation');

var OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

function buildWorksheetPrompt(fixNo) {
  var roomList = calculations.ROOM_TYPES.map(function (room) {
    return '- "' + room.id + '": ' + room.label;
  }).join('\n');

  return [
    'You are reading a photograph of a hotel housekeeping worksheet in Japan.',
    'The user\'s staff identifier is FIX No.: "' + fixNo + '".',
    '',
    'Instructions:',
    '1. Locate the rows, section, or columns assigned to FIX No. "' + fixNo + '" (if the sheet is already solely for one worker or no FIX column exists, read all listed room counts on the sheet and mention that in notes).',
    '2. Count the rooms cleaned for each of the following 9 stable room IDs:',
    roomList,
    '3. Pay special attention to half-room sharing markings such as "0.5", "1/2", "½", or two FIX numbers sharing one room (which equals 0.5 for this worker).',
    '4. Every room count MUST be a non-negative multiple of 0.5 (e.g., 0, 0.5, 1, 1.5, 2).',
    '5. Return ONLY a single valid JSON object with no markdown or extra commentary, matching this exact structure:',
    '{',
    '  "fixNoFound": true,',
    '  "counts": {',
    '    "king_out": 0,',
    '    "king_linen": 0,',
    '    "twin_out": 0,',
    '    "twin_linen": 0,',
    '    "king_twin_eco": 0,',
    '    "st_out": 0,',
    '    "st_linen": 0,',
    '    "st_eco": 0,',
    '    "exb": 0',
    '  },',
    '  "notes": "Brief summary of what was detected or any uncertainty."',
    '}'
  ].join('\n');
}

function stripCodeFences(text) {
  var trimmed = String(text || '').trim();
  var fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  var firstBrace = trimmed.indexOf('{');
  var lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function parseAiWorksheetResponse(rawContent) {
  var jsonText = stripCodeFences(rawContent);
  var parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    var parseError = new Error('AI response could not be parsed as valid JSON.');
    parseError.statusCode = 502;
    throw parseError;
  }

  if (!validation.isPlainObject(parsed) || !validation.isPlainObject(parsed.counts)) {
    var shapeError = new Error('AI response is missing the expected counts object.');
    shapeError.statusCode = 502;
    throw shapeError;
  }

  var validatedCounts = {};
  for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
    var room = calculations.ROOM_TYPES[i];
    var rawCount = Object.prototype.hasOwnProperty.call(parsed.counts, room.id)
      ? parsed.counts[room.id]
      : 0;
    var check = calculations.parseRoomCount(rawCount);
    if (!check.valid) {
      var countErr = new Error('AI returned an invalid count for ' + room.label + ': ' + check.error);
      countErr.statusCode = 502;
      throw countErr;
    }
    validatedCounts[room.id] = check.value;
  }

  return {
    fixNoFound: Boolean(parsed.fixNoFound),
    counts: validatedCounts,
    notes: typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 400) : ''
  };
}

function createOpenRouterService(options) {
  var opts = options || {};
  var fetchFn = opts.fetchImpl || globalThis.fetch;
  var timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 30000;

  function resolveApiKey() {
    var key = typeof opts.apiKey === 'string' ? opts.apiKey : process.env.OPENROUTER_API_KEY;
    return typeof key === 'string' ? key.trim() : '';
  }

  function isConfigured() {
    return resolveApiKey().length > 0;
  }

  async function analyzeWorksheetPhoto(params) {
    var apiKey = resolveApiKey();
    if (!apiKey) {
      var missingKeyErr = new Error('OPENROUTER_API_KEY is not configured on the server.');
      missingKeyErr.statusCode = 503;
      throw missingKeyErr;
    }

    var validated = validation.validatePhotoAnalyzePayload(params);
    var fixNo = validated.fixNo || '76';
    var model = validated.model || 'openai/gpt-4o-mini';

    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs);

    try {
      var response = await fetchFn(OPENROUTER_API_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Authorization': 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'http://localhost:3100',
          'X-Title': 'Housekeeping Points'
        },
        body: JSON.stringify({
          model: model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: buildWorksheetPrompt(fixNo)
                },
                {
                  type: 'image_url',
                  image_url: {
                    url: 'data:' + validated.mimeType + ';base64,' + validated.imageBase64
                  }
                }
              ]
            }
          ]
        })
      });

      if (!response.ok) {
        var upstreamMsg = 'OpenRouter request failed with status ' + String(response.status) + '.';
        if (response.status === 401 || response.status === 403) {
          upstreamMsg = 'OpenRouter authentication failed. Check the server OPENROUTER_API_KEY.';
        } else if (response.status === 429) {
          upstreamMsg = 'OpenRouter rate limit reached. Please try again shortly.';
        }
        var apiErr = new Error(upstreamMsg);
        apiErr.statusCode = response.status >= 500 ? 502 : response.status;
        throw apiErr;
      }

      var data = await response.json();
      var content = data &&
        Array.isArray(data.choices) &&
        data.choices[0] &&
        data.choices[0].message &&
        data.choices[0].message.content;

      if (typeof content !== 'string' || !content.trim()) {
        var emptyErr = new Error('OpenRouter returned an empty response.');
        emptyErr.statusCode = 502;
        throw emptyErr;
      }

      var parsedResult = parseAiWorksheetResponse(content);
      return {
        model: model,
        fixNo: fixNo,
        fixNoFound: parsedResult.fixNoFound,
        counts: parsedResult.counts,
        notes: parsedResult.notes
      };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        var timeoutErr = new Error('OpenRouter request timed out. Please check your connection and try again.');
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    isConfigured: isConfigured,
    analyzeWorksheetPhoto: analyzeWorksheetPhoto,
    buildWorksheetPrompt: buildWorksheetPrompt,
    parseAiWorksheetResponse: parseAiWorksheetResponse
  };
}

module.exports = {
  OPENROUTER_API_URL: OPENROUTER_API_URL,
  buildWorksheetPrompt: buildWorksheetPrompt,
  parseAiWorksheetResponse: parseAiWorksheetResponse,
  createOpenRouterService: createOpenRouterService
};
