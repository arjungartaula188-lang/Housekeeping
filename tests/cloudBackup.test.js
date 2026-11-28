'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var calc = require('../public/js/calculations');
var storage = require('../public/js/storage');
var cloudBackup = require('../public/js/cloudBackup');

test('cloudBackup builds and validates portable backup payloads without leaking secrets', function () {
  var base = storage.createDefaultData();
  base.settings.fixNo = '076';
  base.settings.ai.apiKey = 'sk-should-not-appear';
  base.entries['2026-11-18'] = {
    date: '2026-11-18',
    counts: Object.assign(calc.createEmptyCounts(), { king_out: 2, exb: 1.5 }),
    createdAt: '2026-11-18T10:00:00.000Z',
    updatedAt: '2026-11-18T10:00:00.000Z'
  };
  base.hourlyEntries['2026-11-19'] = {
    date: '2026-11-19',
    startTime: '09:00',
    endTime: '17:30',
    breakMinutes: 45,
    overnight: false,
    note: 'Hourly test shift',
    createdAt: '2026-11-19T10:00:00.000Z',
    updatedAt: '2026-11-19T10:00:00.000Z'
  };

  var payload = cloudBackup.buildBackupPayload(base, 'user@example.com');
  assert.equal(payload.backupFormat, cloudBackup.BACKUP_FORMAT);
  assert.equal(payload.entryCount, 1);
  assert.equal(payload.hourlyEntryCount, 1);
  assert.equal(payload.data.settings.fixNo, '076');
  assert.equal(Object.prototype.hasOwnProperty.call(payload.data.settings.ai, 'apiKey'), false);
  assert.equal(JSON.stringify(payload).indexOf('sk-should-not-appear'), -1);

  var parsed = cloudBackup.parseBackupPayload(payload);
  assert.equal(parsed.entryCount, 1);
  assert.equal(parsed.hourlyEntryCount, 1);
  assert.equal(parsed.data.entries['2026-11-18'].counts.king_out, 2);
  assert.equal(parsed.data.entries['2026-11-18'].counts.exb, 1.5);
  assert.equal(parsed.data.hourlyEntries['2026-11-19'].startTime, '09:00');
  assert.equal(parsed.data.hourlyEntries['2026-11-19'].breakMinutes, 45);

  assert.throws(function () {
    cloudBackup.parseBackupPayload({ bad: true });
  });
});

test('cloudBackup Drive API helpers find, create/update, download, and handle 401 cleanly', async function () {
  assert.deepEqual(cloudBackup.SCOPES, ['https://www.googleapis.com/auth/drive.file']);

  var calls = [];
  var sampleData = storage.createDefaultData();
  sampleData.entries['2026-11-19'] = {
    date: '2026-11-19',
    counts: Object.assign(calc.createEmptyCounts(), { twin_out: 3 }),
    createdAt: '2026-11-19T09:00:00.000Z',
    updatedAt: '2026-11-19T09:00:00.000Z'
  };
  var payload = cloudBackup.buildBackupPayload(sampleData, 'user@example.com');

  var mockFetch = async function (url, opts) {
    calls.push({ url: url, opts: opts });
    if (url.indexOf('/drive/v3/files?') !== -1 && opts.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async function () {
          return {
            files: [{ id: 'file_123', name: cloudBackup.BACKUP_FILENAME, modifiedTime: '2026-11-28T04:00:00Z' }]
          };
        }
      };
    }
    if (url.indexOf('/upload/drive/v3/files') !== -1) {
      return {
        ok: true,
        status: 200,
        json: async function () {
          return { id: 'file_123', name: cloudBackup.BACKUP_FILENAME, modifiedTime: '2026-11-28T05:00:00Z' };
        }
      };
    }
    if (url.indexOf('/drive/v3/files/file_123?alt=media') !== -1) {
      return {
        ok: true,
        status: 200,
        json: async function () {
          return payload;
        }
      };
    }
    return {
      ok: false,
      status: 401,
      json: async function () { return { error: { message: 'Invalid Credentials' } }; }
    };
  };

  var found = await cloudBackup.findBackupFile('tok_abc', { fetchImpl: mockFetch });
  assert.equal(found.id, 'file_123');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok_abc');

  var created = await cloudBackup.saveBackupToDrive('tok_abc', payload, null, { fetchImpl: mockFetch });
  assert.equal(created.id, 'file_123');
  assert.equal(calls[1].opts.method, 'POST');

  var updated = await cloudBackup.saveBackupToDrive('tok_abc', payload, 'file_123', { fetchImpl: mockFetch });
  assert.equal(updated.id, 'file_123');
  assert.equal(calls[2].opts.method, 'PATCH');

  var downloaded = await cloudBackup.downloadBackupFromDrive('tok_abc', 'file_123', { fetchImpl: mockFetch });
  assert.equal(downloaded.entryCount, 1);
  assert.equal(downloaded.data.entries['2026-11-19'].counts.twin_out, 3);

  await assert.rejects(
    function () { return cloudBackup.findBackupFile('expired_tok', { fetchImpl: async function () {
      return { ok: false, status: 401, json: async function () { return {}; } };
    } }); },
    /session expired/i
  );
});
