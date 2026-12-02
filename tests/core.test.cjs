'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { parseCsv, planJoin, preview, buildCsv } = require('../src/core.js');

const mode = (name = 'full', trim = false) => ({ mode: name, leftKey: 'kode', rightKey: 'kode', trim });
const bytes = plan => Buffer.concat(buildCsv(plan));

test('membaca BOM, pemisah titik koma, CRLF, kutip ganda, dan sel multibaris', () => {
  const table = parseCsv('\uFEFFkode;catatan\r\n001;"ada; ""tanda""\r\nbaris dua"\r\n\r\n002;\r\n', 'semicolon');
  assert.deepEqual(table, { headers: ['kode', 'catatan'], rows: [['001', 'ada; "tanda"\r\nbaris dua'], ['002', '']] });
  assert.deepEqual(parseCsv('kode\n""\n\n').rows, [['']]);
  assert.deepEqual(parseCsv('kode\tnama\n2\tAni', 'tab').rows, [['2', 'Ani']]);
});

test('menolak CSV yang rusak sebelum ada tabel yang dapat dipakai', () => {
  assert.throws(() => parseCsv('kode, kode\n1,a\n'), /harus unik/);
  assert.throws(() => parseCsv('kode,nama\n1,"a\nb"\n2\n'), /Baris 4/);
  assert.throws(() => parseCsv('kode,nama\n1,"a'), /belum ditutup/);
  assert.throws(() => parseCsv('kode,nama\n1,"a"x'), /setelah kutip/);
  assert.throws(() => parseCsv('kode\n\x00'), /karakter NUL/);
  assert.throws(() => parseCsv('kode\nA', '__proto__'), /pemisah/i);
  assert.throws(() => parseCsv('kode\n' + 'a\n'.repeat(10001)), /10.000/);
});

test('laporan mendeteksi pengganda, baris tanpa pasangan, dan urutan hasil', () => {
  const left = parseCsv('kode,nama\nB,L1\nA,L2\nB,L3\n,L4\nD,L5\n');
  const right = parseCsv('kode,nama\nB,R1\nB,R2\nA,R3\n,R4\nC,R5\n');
  const plan = planJoin(left, right, mode());
  assert.equal(plan.projected, 9);
  assert.equal(plan.pairs, 5);
  assert.equal(plan.onlyLeft, 2);
  assert.equal(plan.onlyRight, 2);
  assert.equal(plan.blankLeft, 1);
  assert.equal(plan.blankRight, 1);
  assert.deepEqual(plan.groups[0], { key: 'B', leftCount: 2, rightCount: 2, combinations: 4, multiplies: true });
  assert.deepEqual(preview(plan, 4), [
    ['B', 'L1', 'B', 'R1'], ['B', 'L1', 'B', 'R2'],
    ['A', 'L2', 'A', 'R3'], ['B', 'L3', 'B', 'R1']
  ]);
  assert.deepEqual([...plan.rows()].at(-2), [null, null, '', 'R4']);
  assert.deepEqual(bytes(plan), bytes(plan));
  assert.match(bytes(plan).toString('utf8'), /^Kiri.kode,Kiri.nama,Kanan.kode,Kanan.nama\r\n/);
});

test('pencocokan peka huruf dan tetap teks, pemangkasan opsional', () => {
  const left = parseCsv('kode,nama\n001,Satu\nx,L2\nX ,L3\n ,L4');
  const right = parseCsv('kode,nama\n1,Satu\nX,R2\n,R3');
  assert.equal(planJoin(left, right, mode('inner')).projected, 0);
  assert.equal(planJoin(left, right, mode('inner', true)).projected, 1);
  assert.equal(planJoin(left, right, mode('full', true)).blankLeft, 1);
});

test('1 juta pasangan dapat dihitung; ekspor berhenti sebelum membuat generator baris', () => {
  const table = parseCsv('kode\n' + 'A\n'.repeat(1000));
  const plan = planJoin(table, table, mode('inner'));
  assert.equal(plan.projected, 1000000);
  assert.equal(preview(plan, 18).length, 18);
  assert.throws(() => buildCsv({ ...plan, rows() { assert.fail('Generator tidak boleh mulai'); } }), /20.000/);
});

test('ekspor berhenti saat byte melewati batas walau jumlah baris di bawah batas', () => {
  const left = parseCsv('kode,catatan\nA,' + 'x'.repeat(8192) + '\n');
  const right = parseCsv('kode\n' + 'A\n'.repeat(1080));
  const plan = planJoin(left, right, mode('inner'));
  assert.equal(plan.projected, 1080);
  assert.throws(() => buildCsv(plan), /8 MiB/);
});

test('CSV mengutip sel dengan pemisah dan menetralkan nilai menyerupai formula', () => {
  const left = parseCsv('kode,catatan\nA,"a,b"\nB,=1+2\n');
  const right = parseCsv('kode\nA\nB');
  const output = bytes(planJoin(left, right, mode('inner'))).toString('utf8');
  assert.equal(output, 'Kiri.kode,Kiri.catatan,Kanan.kode\r\nA,"a,b",A\r\nB,\'=1+2,B\r\n');
});

test('192 join setara SQLite pada baris acak deterministik, tabel kosong, dan NULL', () => {
  let seed = 392;
  const random = max => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed >>> 12) % max;
  };
  const possible = ['', '1', '01', 'a', 'A', 'A ', 'a\t', 'é', 'e\u0301', ' ', '\u2003', 'kelas'];
  const fixtures = [];
  for (let i = 0; i < 32; i++) {
    const sample = prefix => Array.from({ length: random(13) }, (_, index) => [
      possible[random(possible.length)], prefix + index
    ]);
    const left = i === 0 ? [] : sample('l');
    const right = i === 1 ? [] : sample('r');
    for (const kind of ['inner', 'left', 'full']) {
      for (const trim of [false, true]) fixtures.push({ left, right, mode: kind, trim });
    }
  }
  const oracle = spawnSync(process.env.PYTHON || 'python3', ['-B', resolve(__dirname, 'sqlite_oracle.py')], {
    input: JSON.stringify(fixtures), encoding: 'utf8'
  });
  assert.equal(oracle.status, 0, oracle.stderr || String(oracle.error));
  const expected = JSON.parse(oracle.stdout);
  const toTable = rows => ({ headers: ['kode', 'nama'], rows });
  for (const [index, fixture] of fixtures.entries()) {
    const plan = planJoin(toTable(fixture.left), toTable(fixture.right), mode(fixture.mode, fixture.trim));
    assert.equal(plan.projected, expected[index].length, 'kardinalitas kasus ' + index);
    assert.deepEqual([...plan.rows()], expected[index], 'baris berurutan kasus ' + index);
  }
});
