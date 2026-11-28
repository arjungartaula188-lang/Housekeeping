'use strict';

var fs = require('node:fs');
var path = require('node:path');
var childProcess = require('node:child_process');

var rootDir = path.resolve(__dirname, '..');
var targetDirs = ['server.js', 'src', 'public/js', 'tests', 'scripts'];
var files = [];

function collectJsFiles(targetPath) {
  var fullPath = path.join(rootDir, targetPath);
  if (!fs.existsSync(fullPath)) {
    return;
  }
  var stat = fs.statSync(fullPath);
  if (stat.isFile() && fullPath.endsWith('.js')) {
    files.push(fullPath);
    return;
  }
  if (stat.isDirectory()) {
    var entries = fs.readdirSync(fullPath, { withFileTypes: true });
    for (var i = 0; i < entries.length; i += 1) {
      collectJsFiles(path.join(targetPath, entries[i].name));
    }
  }
}

for (var i = 0; i < targetDirs.length; i += 1) {
  collectJsFiles(targetDirs[i]);
}

var hasError = false;
for (var j = 0; j < files.length; j += 1) {
  var res = childProcess.spawnSync(process.execPath, ['--check', files[j]], {
    encoding: 'utf8'
  });
  if (res.status !== 0) {
    hasError = true;
    console.error('Syntax error in ' + path.relative(rootDir, files[j]) + ':\n' + res.stderr);
  }
}

if (hasError) {
  process.exit(1);
}

console.log('Syntax check passed for ' + String(files.length) + ' JavaScript files.');
