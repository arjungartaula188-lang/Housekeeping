'use strict';

var fs = require('node:fs');
var path = require('node:path');

var rootDir = path.resolve(__dirname, '..');
var publicDir = path.join(rootDir, 'public');
var distDir = path.join(rootDir, 'dist');
var androidWwwDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'www');

var vendorCopies = [
  {
    src: path.join(rootDir, 'node_modules', 'd3', 'dist', 'd3.min.js'),
    dest: path.join(publicDir, 'vendor', 'd3.min.js')
  },
  {
    src: path.join(rootDir, 'node_modules', 'write-excel-file', 'bundle', 'write-excel-file.min.js'),
    dest: path.join(publicDir, 'vendor', 'write-excel-file.min.js')
  },
  {
    src: path.join(rootDir, 'node_modules', 'read-excel-file', 'bundle', 'read-excel-file.min.js'),
    dest: path.join(publicDir, 'vendor', 'read-excel-file.min.js')
  },
  {
    src: path.join(rootDir, 'node_modules', 'firebase', 'firebase-app-compat.js'),
    dest: path.join(publicDir, 'vendor', 'firebase-app-compat.js')
  },
  {
    src: path.join(rootDir, 'node_modules', 'firebase', 'firebase-auth-compat.js'),
    dest: path.join(publicDir, 'vendor', 'firebase-auth-compat.js')
  }
];

for (var i = 0; i < vendorCopies.length; i += 1) {
  var item = vendorCopies[i];
  if (fs.existsSync(item.src)) {
    fs.mkdirSync(path.dirname(item.dest), { recursive: true });
    fs.copyFileSync(item.src, item.dest);
  }
}

// Generate public Firebase web client config (public browser fields only)
var firebaseConfigSrc = path.join(rootDir, 'firebase-applet-config.json');
var firebaseConfigDest = path.join(publicDir, 'vendor', 'firebase-config.js');
var publicFirebaseConfig = null;
if (fs.existsSync(firebaseConfigSrc)) {
  try {
    var rawCfg = JSON.parse(fs.readFileSync(firebaseConfigSrc, 'utf8'));
    if (rawCfg && rawCfg.apiKey && rawCfg.authDomain && rawCfg.projectId) {
      publicFirebaseConfig = {
        apiKey: String(rawCfg.apiKey),
        authDomain: String(rawCfg.authDomain),
        projectId: String(rawCfg.projectId),
        storageBucket: rawCfg.storageBucket ? String(rawCfg.storageBucket) : '',
        messagingSenderId: rawCfg.messagingSenderId ? String(rawCfg.messagingSenderId) : '',
        appId: rawCfg.appId ? String(rawCfg.appId) : ''
      };
    }
  } catch (err) {
    console.warn('Warning: could not parse firebase-applet-config.json:', err && err.message ? err.message : err);
  }
}
fs.mkdirSync(path.dirname(firebaseConfigDest), { recursive: true });
fs.writeFileSync(
  firebaseConfigDest,
  'window.HKFirebaseConfig = ' + JSON.stringify(publicFirebaseConfig) + ';\n',
  'utf8'
);

function copyRecursive(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

copyRecursive(publicDir, distDir);
copyRecursive(publicDir, androidWwwDir);

console.log('Built frontend assets to dist/ and android/app/src/main/assets/www/');
