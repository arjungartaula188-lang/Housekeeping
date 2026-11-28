(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./calculations'));
  } else {
    root.HKPhoto = factory(root.HKCalculations);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (calculations) {
  'use strict';

  var MAX_IMAGE_DIMENSION = 1600;
  var JPEG_QUALITY = 0.85;
  var nativeRequestCounter = 0;
  var pendingPhotoPickResolvers = {};
  var pendingPhotoAnalyzeResolvers = {};

  if (typeof window !== 'undefined') {
    window.__hkOnNativePhotoPicked = function (requestId, jsonStr) {
      var entry = pendingPhotoPickResolvers[requestId];
      if (!entry) {
        return;
      }
      delete pendingPhotoPickResolvers[requestId];
      clearTimeout(entry.timer);
      try {
        var parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
        entry.resolve(parsed);
      } catch (err) {
        entry.reject(new Error('Could not read photo selection result from Android.'));
      }
    };

    window.__hkOnNativePhotoResult = function (requestId, jsonStr) {
      var entry = pendingPhotoAnalyzeResolvers[requestId];
      if (!entry) {
        return;
      }
      delete pendingPhotoAnalyzeResolvers[requestId];
      clearTimeout(entry.timer);
      try {
        var parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
        entry.resolve(parsed);
      } catch (err) {
        entry.reject(new Error('Could not parse AI response from Android bridge.'));
      }
    };
  }

  function nextRequestId(prefix) {
    nativeRequestCounter += 1;
    return prefix + '_' + String(Date.now()) + '_' + String(nativeRequestCounter);
  }

  function resizeDataUrlToJpeg(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        try {
          var width = img.naturalWidth || img.width;
          var height = img.naturalHeight || img.height;
          if (!width || !height) {
            reject(new Error('Selected image has invalid dimensions.'));
            return;
          }

          var scale = 1;
          if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
            scale = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height);
          }

          var targetWidth = Math.max(1, Math.round(width * scale));
          var targetHeight = Math.max(1, Math.round(height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = targetWidth;
          canvas.height = targetHeight;

          var ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Could not process image in browser canvas.'));
            return;
          }
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          var compressedDataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
          var commaIdx = compressedDataUrl.indexOf(',');
          var base64 = commaIdx !== -1 ? compressedDataUrl.slice(commaIdx + 1) : compressedDataUrl;
          resolve({
            dataUrl: compressedDataUrl,
            imageBase64: base64,
            mimeType: 'image/jpeg'
          });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = function () {
        reject(new Error('Could not decode the selected image file.'));
      };
      img.src = dataUrl;
    });
  }

  function readFileAsPreparedImage(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('No image file selected.'));
        return;
      }
      if (file.type && ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].indexOf(file.type.toLowerCase()) === -1 && file.type.indexOf('image/') !== 0) {
        reject(new Error('Please select a valid image file (JPEG, PNG, or WebP).'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        resizeDataUrlToJpeg(String(reader.result || '')).then(resolve, reject);
      };
      reader.onerror = function () {
        reject(new Error('Failed to read the selected image file.'));
      };
      reader.readAsDataURL(file);
    });
  }

  function pickNativeAndroidPhoto(bridge) {
    return new Promise(function (resolve, reject) {
      var requestId = nextRequestId('pick');
      var timer = setTimeout(function () {
        delete pendingPhotoPickResolvers[requestId];
        reject(new Error('Photo selection timed out.'));
      }, 120000);

      pendingPhotoPickResolvers[requestId] = {
        resolve: resolve,
        reject: reject,
        timer: timer
      };

      try {
        bridge.pickWorksheetPhoto(requestId);
      } catch (err) {
        clearTimeout(timer);
        delete pendingPhotoPickResolvers[requestId];
        reject(new Error('Could not open Android photo picker.'));
      }
    }).then(function (result) {
      if (!result || result.cancelled) {
        return { cancelled: true };
      }
      if (!result.ok || !result.dataUrl) {
        throw new Error(result.error || 'Failed to read selected photo.');
      }
      return resizeDataUrlToJpeg(result.dataUrl);
    });
  }

  function validateAnalysisResult(rawResult) {
    if (!rawResult || typeof rawResult !== 'object' || !rawResult.counts || typeof rawResult.counts !== 'object') {
      throw new Error('AI photo analysis returned an unexpected response.');
    }

    var validatedCounts = {};
    for (var i = 0; i < calculations.ROOM_TYPES.length; i += 1) {
      var room = calculations.ROOM_TYPES[i];
      var rawCount = Object.prototype.hasOwnProperty.call(rawResult.counts, room.id)
        ? rawResult.counts[room.id]
        : 0;
      var parsed = calculations.parseRoomCount(rawCount);
      if (!parsed.valid) {
        throw new Error('AI returned an invalid count for ' + room.label + ': ' + parsed.error);
      }
      validatedCounts[room.id] = parsed.value;
    }

    return {
      model: String(rawResult.model || ''),
      fixNo: String(rawResult.fixNo || ''),
      fixNoFound: Boolean(rawResult.fixNoFound),
      counts: validatedCounts,
      notes: typeof rawResult.notes === 'string' ? rawResult.notes : ''
    };
  }

  async function analyzeWorksheetPhoto(params, options) {
    var opts = options || {};
    var mode = opts.mode || 'web';
    var nativeBridge = opts.nativeBridge || null;
    var fetchFn = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);

    if (!params || !params.imageBase64 || !params.mimeType) {
      throw new Error('Select a worksheet photo first.');
    }

    if (mode === 'android') {
      if (!nativeBridge || typeof nativeBridge.analyzeWorksheetPhoto !== 'function') {
        throw new Error('Android photo analysis bridge is unavailable.');
      }
      var nativeRes = await new Promise(function (resolve, reject) {
        var requestId = nextRequestId('analyze');
        var timer = setTimeout(function () {
          delete pendingPhotoAnalyzeResolvers[requestId];
          reject(new Error('Worksheet analysis timed out. Please check your internet connection.'));
        }, 45000);

        pendingPhotoAnalyzeResolvers[requestId] = {
          resolve: resolve,
          reject: reject,
          timer: timer
        };

        try {
          nativeBridge.analyzeWorksheetPhoto(requestId, JSON.stringify({
            imageBase64: params.imageBase64,
            mimeType: params.mimeType,
            fixNo: params.fixNo,
            model: params.model
          }));
        } catch (err) {
          clearTimeout(timer);
          delete pendingPhotoAnalyzeResolvers[requestId];
          reject(new Error('Could not start worksheet photo analysis.'));
        }
      });

      if (!nativeRes || nativeRes.ok === false) {
        throw new Error((nativeRes && nativeRes.error) || 'Worksheet analysis failed.');
      }
      return validateAnalysisResult(nativeRes.data || nativeRes);
    }

    if (!fetchFn) {
      throw new Error('Network client unavailable.');
    }

    var response = await fetchFn('/api/photo/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        fixNo: params.fixNo,
        model: params.model
      })
    });

    var payload = null;
    try {
      payload = await response.json();
    } catch (_) {
      payload = null;
    }

    if (!response.ok) {
      throw new Error((payload && payload.error) || ('Photo analysis failed (' + String(response.status) + ').'));
    }

    return validateAnalysisResult(payload);
  }

  return {
    MAX_IMAGE_DIMENSION: MAX_IMAGE_DIMENSION,
    readFileAsPreparedImage: readFileAsPreparedImage,
    pickNativeAndroidPhoto: pickNativeAndroidPhoto,
    validateAnalysisResult: validateAnalysisResult,
    analyzeWorksheetPhoto: analyzeWorksheetPhoto
  };
}));
