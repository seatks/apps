// バージョン番号とデプロイ日時を gas/index.html に自動反映し、clasp push → clasp deploy を実行するスクリプト。
// 実行：node dev/deploy.js "変更内容のメモ"
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'gas', 'index.html');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const desc = args.filter(a => a !== '--dry-run').join(' ').trim() || '更新';

function runClasp(claspArgs, inherit) {
  return execFileSync('clasp', claspArgs, {
    cwd: ROOT,
    shell: true,
    encoding: 'utf8',
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  });
}

function jstNowStr() {
  const p = {};
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

function getNextVersion() {
  const out = runClasp(['versions'], false);
  let maxVer = 0;
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+-/);
    if (m) maxVer = Math.max(maxVer, Number(m[1]));
  }
  return maxVer + 1;
}

function getProdDeploymentId() {
  const out = runClasp(['deployments'], false);
  const ids = [];
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^-\s+(\S+)\s+@(\S+)/);
    if (m && m[2] !== 'HEAD') ids.push({ id: m[1], ver: m[2] });
  }
  if (ids.length === 0) throw new Error('本番のデプロイ ID（@HEAD 以外）が見つかりません。');
  if (ids.length > 1) throw new Error('本番デプロイが複数見つかりました。手動で -i を指定してください。');
  return ids[0].id;
}

function updateBuildInfo(ver, now) {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const re = /(<div class="build-info" id="buildInfo">)[\s\S]*?(<\/div>)/;
  if (!re.test(html)) throw new Error('gas/index.html に #buildInfo が見つかりません。');
  const next = html.replace(re, `$1<span>ver：${ver}</span><span>Last Update：${now}</span>$2`);
  fs.writeFileSync(HTML_PATH, next, 'utf8');
}

try {
  const nextVer = getNextVersion();
  const deployId = getProdDeploymentId();
  const now = jstNowStr();

  console.log(`次バージョン : ver：${nextVer}`);
  console.log(`更新日時     : ${now}`);
  console.log(`デプロイ ID  : ${deployId}`);
  console.log(`メモ         : ${desc}`);

  if (dryRun) {
    console.log('\n(--dry-run のためファイルの書き換えとデプロイはスキップしました)');
    process.exit(0);
  }

  updateBuildInfo(nextVer, now);
  console.log('\n[1/2] clasp push -f');
  runClasp(['push', '-f'], true);
  console.log('\n[2/2] clasp deploy');
  runClasp(['deploy', '-i', deployId, '-d', desc], true);
  console.log(`\n完了：ver：${nextVer}（Last Update：${now}）をデプロイしました。`);
} catch (e) {
  console.error('\nエラー:', e.stderr || e.message || e);
  process.exit(1);
}
