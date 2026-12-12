// サーバー側（gas/Code.gs）の動作確認。実行：node dev/test-server.js
'use strict';
const assert = require('assert');
const { createGas } = require('./fake-gas');

const g = createGas();
const G = g.ctx;
let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}
const csvOf = name => {
  const f = g.folders[0].files.find(x => x.name === name && !x.trashed);
  assert.ok(f, 'ファイルがない: ' + name);
  return f.content;
};

test('日付の計算', () => {
  assert.strictEqual(G.addDays_('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(G.addDays_('2028-03-01', -1), '2028-02-29');
  assert.strictEqual(G.mondayOf_('2026-10-04'), '2026-09-28'); // 日曜 → 前の月曜
  assert.strictEqual(G.mondayOf_('2026-09-28'), '2026-09-28');
  assert.strictEqual(G.weekdayOf_('2026-10-03'), '土');
  assert.ok(G.isYmd_('2026-02-28'));
  assert.ok(!G.isYmd_('2026-02-30'));
  assert.ok(!G.isYmd_('2026/02/01'));
});

test('CSV の形式（BOM・引用符・改行・数値・単位）', () => {
  const csv = G.buildCsv_([{ date: '2026-10-03', name: '読書', done: true, comment: '「a"b」\n2行目', value: '30', unit: 'ページ' }]);
  assert.strictEqual(csv,
    '﻿"日付","曜日","項目名","実施","コメント","数値","単位"\r\n"2026-10-03","土","読書","1","「a""b」\n2行目","30","ページ"\r\n');
});

test('setup：フォルダ・スプレッドシート・デフォルト13項目・トリガー', () => {
  g.setNow('2026-10-01 10:00'); // 木曜
  G.setup();
  assert.strictEqual(g.folders.length, 1);
  assert.strictEqual(g.folders[0].name, '習慣化ログ');
  const d = G.getAppData();
  assert.strictEqual(d.today, '2026-10-01');
  assert.deepStrictEqual(d.items.map(i => i.name), [
    '日記（充実度：5良い⇔1悪い）',
    '日記（雑感）',
    '日記（家庭）',
    '日記（食生活）',
    '組込みSW（通信・作る力のスキルアップ）',
    '自分ctrl（聞く・寄添う）',
    '自分ctrl（怒りを制御）',
    '読書（audible）',
    '読書（紙面）',
    'ストレッチ',
    '日記（酒）',
    '日記（O禁・アドレナリンコントロール）',
    '資格',
  ]);
  assert.strictEqual(d.days.length, 1);
  assert.strictEqual(g.triggers.length, 1);
  assert.strictEqual(g.triggers[0].fn, 'dailyJob');
  // 再実行しても重複しない
  G.setup();
  assert.strictEqual(g.folders.length, 1);
  assert.strictEqual(g.triggers.length, 1);
  assert.strictEqual(G.getAppData().items.length, 13);
});

test('当日の保存・上書き・数値正規化・数式になる文字の扱い', () => {
  G.updateItemUnit('i1', '点');
  G.updateItemUnit('i13', '問');
  G.saveEntry('2026-10-01', 'i1', true, '過去問 20問', '４'); // 全角数字も半角に正規化
  G.saveEntry('2026-10-01', 'i1', true, '過去問 30問', '４．５'); // 追記・修正（小数可）
  G.saveEntry('2026-10-01', 'i5', false, '=SUM(1) は数式にしない', '');
  G.saveEntry('2026-10-01', 'i2', true, '');
  assert.throws(() => G.saveEntry('2026-10-01', 'i1', true, '', 'abc'), /半角数字/);
  const d = G.getAppData();
  const t = d.days[0];
  assert.strictEqual(t.done, 2);
  assert.strictEqual(t.total, 13);
  assert.deepStrictEqual(t.cells.i1, [1, '過去問 30問', '4.5', '点']);
  assert.deepStrictEqual(t.cells.i5, [0, '=SUM(1) は数式にしない', '', '']);
  assert.strictEqual(d.items.find(i => i.id === 'i1').unit, '点');
  assert.strictEqual(g.spreadsheets[g.props.SS_ID].getSheetByName('records').rows.length, 4); // 見出し＋3行
});

test('日付が違う保存は拒否（DATE_CHANGED）', () => {
  assert.throws(() => G.saveEntry('2026-09-30', 'i1', true, ''), /DATE_CHANGED/);
});

test('名称・単位変更：今日の記録にも反映される', () => {
  let d = G.renameItem('i2', '雑感メモ');
  assert.strictEqual(d.items.find(i => i.id === 'i2').name, '雑感メモ');
  assert.throws(() => G.renameItem('i3', '読書（紙面）'), /同じ名前/);
  d = G.updateItemUnit('i1', 'pt');
  assert.strictEqual(d.items.find(i => i.id === 'i1').unit, 'pt');
  assert.deepStrictEqual(d.days[0].cells.i1, [1, '過去問 30問', '4.5', 'pt']);
  assert.throws(() => G.updateItemUnit('i1', '12345678901'), /10文字以内/);
});

test('0時台の自動処理で前日を確定（未入力の項目は 0 で行を作る）', () => {
  g.setNow('2026-10-02 00:05');
  G.dailyJob();
  const d = G.getAppData();
  assert.strictEqual(d.today, '2026-10-02');
  const y = d.days.find(x => x.date === '2026-10-01');
  assert.strictEqual(y.done, 2);
  assert.strictEqual(y.total, 13);
  assert.strictEqual(y.live, undefined);
  assert.strictEqual(Object.keys(y.cells).length, 13);
  const t = d.days.find(x => x.date === '2026-10-02');
  assert.ok(t.live);
  assert.strictEqual(t.done, 0);
  assert.deepStrictEqual(t.cells, {});
});

test('項目の追加・終了・並べ替え', () => {
  let d = G.addItem('ジム', '分');
  const gym = d.items.find(i => i.name === 'ジム');
  assert.strictEqual(gym.start, '2026-10-02');
  assert.strictEqual(gym.unit, '分');
  d = G.endItem('i4'); // 日記（食生活）：今日からすぐ外れる（昨日 10/1 まで有効）
  assert.strictEqual(d.items.find(i => i.id === 'i4').end, '2026-10-01');
  assert.strictEqual(d.days[d.days.length - 1].total, 13);
  d = G.moveItem(gym.id, -1);
  const order = d.items.filter(i => !i.end).sort((a, b) => a.order - b.order).map(i => i.name);
  assert.deepStrictEqual(order, [
    '日記（充実度：5良い⇔1悪い）',
    '雑感メモ',
    '日記（家庭）',
    '組込みSW（通信・作る力のスキルアップ）',
    '自分ctrl（聞く・寄添う）',
    '自分ctrl（怒りを制御）',
    '読書（audible）',
    '読書（紙面）',
    'ストレッチ',
    '日記（酒）',
    '日記（O禁・アドレナリンコントロール）',
    'ジム',
    '資格',
  ]);
  // 今日追加した項目の終了 → 今日からすぐ外れる
  d = G.addItem('一時');
  const tmp = d.items.find(i => i.name === '一時');
  d = G.endItem(tmp.id);
  assert.strictEqual(d.days[d.days.length - 1].total, 13);
  G.saveEntry('2026-10-02', gym.id, true, 'ベンチ', '45');
  assert.throws(() => G.saveEntry('2026-10-02', 'i4', true, '終了後は不可'), /入力対象ではありません/);
  assert.throws(() => G.saveEntry('2026-10-02', tmp.id, true, ''), /入力対象ではありません/);
});

test('自動処理が止まっていても、開いたときに未確定の日と週次出力を補う', () => {
  g.setNow('2026-10-06 07:30'); // 火曜。10/3〜10/5 の自動処理は動かなかった想定
  const d = G.getAppData();
  assert.deepStrictEqual(d.days.map(x => x.date),
    ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06']);
  const d3 = d.days.find(x => x.date === '2026-10-03');
  assert.strictEqual(d3.total, 13);
  assert.strictEqual(d3.done, 0);
  const d2 = d.days.find(x => x.date === '2026-10-02');
  assert.strictEqual(d2.done, 1);
  assert.strictEqual(d2.total, 13); // 日記（食生活）は 10/2 から外れ、ジムを追加

  const csv = csvOf('習慣化ログ_2026-09-28_2026-10-04.csv');
  const lines = csv.slice(1).trim().split('\r\n');
  assert.strictEqual(lines.length, 1 + 13 + 13 + 13 + 13); // 見出し＋10/1〜10/4
  assert.ok(lines[1].startsWith('"2026-10-01","木","日記（充実度：5良い⇔1悪い）","1","過去問 30問","4.5","pt"'));
  assert.ok(lines.includes('"2026-10-01","木","雑感メモ","1","","",""')); // その日の名称
  assert.ok(lines.includes('"2026-10-01","木","日記（食生活）","0","","",""')); // 昨日 10/1 の記録は残る
  assert.ok(lines.includes('"2026-10-01","木","資格","0","","","問"')); // 数値未入力でも単位を出力
  assert.ok(lines.includes('"2026-10-02","金","ジム","1","ベンチ","45","分"'));
  assert.ok(!lines.some(l => l.startsWith('"2026-10-02"') && l.includes('日記（食生活）'))); // 終了日 10/2 からは出ない
  assert.strictEqual(g.props.LAST_EXPORTED_WEEK_END, '2026-10-04');
  // 同じ週を二重に出力しない
  G.dailyJob();
  assert.strictEqual(g.folders[0].files.filter(f => f.name.startsWith('習慣化ログ_2026-09-28')).length, 1);
});

test('名称・単位変更後も、過去日の CSV はその日の名称・単位のまま', () => {
  G.renameItem('i1', '充実度');
  G.updateItemUnit('i1', '点');
  const res = G.exportRange('2026-09-01', '2026-12-31'); // 記録期間に丸める
  assert.ok(/^習慣化ログ_手動_2026-10-01_2026-10-06_出力2026-10-06-0730\.csv$/.test(res.name), res.name);
  const lines = csvOf(res.name).slice(1).trim().split('\r\n');
  assert.ok(lines.includes('"2026-10-01","木","日記（充実度：5良い⇔1悪い）","1","過去問 30問","4.5","pt"'));
  assert.ok(lines.includes('"2026-10-06","火","充実度","0","","","点"')); // 当日は未入力でも現在の単位を出力
  assert.strictEqual(res.rows, lines.length - 1);
  assert.throws(() => G.exportRange('2026-10-05', '2026-10-01'), /開始日/);
  assert.throws(() => G.exportRange('2026-01-01', '2026-02-01'), /記録がありません/);
});

test('旧スプレッドシート（unit/value列なし）から見出し自動補完して読み書きできる', () => {
  const gOld = createGas();
  const GO = gOld.ctx;
  gOld.setNow('2026-10-01 09:00');
  GO.setup();
  const ss = gOld.spreadsheets[gOld.props.SS_ID];
  // 旧バージョンの列構成（items 5列、records 6列）に書き戻して移行を模擬
  const itemsSh = ss.getSheetByName('items');
  itemsSh.rows = itemsSh.rows.map(r => r.slice(0, 5));
  const recSh = ss.getSheetByName('records');
  recSh.rows = [
    ['date', 'itemId', 'itemName', 'done', 'comment', 'updatedAt'],
    ['2026-10-01', 'i1', '日記（充実度：5良い⇔1悪い）', '1', '旧データ', '2026-10-01 08:00:00'],
  ];
  const d = GO.getAppData();
  assert.deepStrictEqual(itemsSh.rows[0], ['id', 'name', 'order', 'start', 'end', 'unit']);
  assert.deepStrictEqual(recSh.rows[0], ['date', 'itemId', 'itemName', 'done', 'comment', 'updatedAt', 'value', 'unit']);
  assert.deepStrictEqual(d.days[0].cells.i1, [1, '旧データ', '', '']);
  GO.updateItemUnit('i1', '点');
  GO.saveEntry('2026-10-01', 'i1', true, '旧データ更新', '5');
  assert.deepStrictEqual(GO.getAppData().days[0].cells.i1, [1, '旧データ更新', '5', '点']);
  // 旧仕様で end === today になっていた項目を今日から非表示へ更新できる
  itemsSh.rows[1][4] = '2026-10-01';
  const dAfter = GO.endItem('i1');
  assert.strictEqual(dAfter.items.find(i => i.id === 'i1').end, '2026-09-30');
  assert.strictEqual(dAfter.days[0].total, 12);
});

test('週次出力は月曜0時台の自動処理で先週分を出す', () => {
  g.setNow('2026-10-12 00:05'); // 月曜
  G.dailyJob();
  const lines = csvOf('習慣化ログ_2026-10-05_2026-10-11.csv').slice(1).trim().split('\r\n');
  assert.strictEqual(lines.length, 1 + 7 * 13);
  assert.strictEqual(g.props.LAST_FINALIZED, '2026-10-11');
});

test('最後の1項目は終了できない', () => {
  const ids = G.getAppData().items.filter(i => !i.end).map(i => i.id);
  ids.slice(0, -1).forEach(id => G.endItem(id));
  assert.throws(() => G.endItem(ids[ids.length - 1]), /1つ以上/);
});

console.log(`\n${passed} 件すべて成功`);
