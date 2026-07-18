const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: 'inherit' });
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, item.name);
    if (item.isDirectory()) walk(p, out);
    else if (p.endsWith('.php')) out.push(p);
  }
  return out;
}

run(process.execPath, ['--check', path.join(__dirname, '..', 'server.js')]);
const lms = path.join(__dirname, '..', 'workspaces', 'workspace', 'pro_project_1782750399389', 'lms');
for (const file of walk(lms)) run('php', ['-l', file]);
console.log('Smoke check passed.');