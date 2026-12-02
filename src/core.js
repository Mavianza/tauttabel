'use strict';

const TautCore = (() => {
  const MAX_INPUT_BYTES = 512 * 1024;
  const MAX_INPUT_ROWS = 10000;
  const MAX_COLUMNS = 24;
  const MAX_CELL = 8192;
  const MAX_EXPORT_ROWS = 20000;
  const MAX_EXPORT_BYTES = 8 * 1024 * 1024;
  const MODES = ['inner', 'left', 'full'];
  const SEPARATORS = { comma: ',', semicolon: ';', tab: '\t' };
  const utf8 = new TextEncoder();
  const alphabetic = (a, b) => a < b ? -1 : a > b ? 1 : 0;

  function parseCsv(source, separator = 'comma') {
    if (typeof source !== 'string' || utf8.encode(source).length > MAX_INPUT_BYTES) {
      throw new Error('CSV harus berupa teks UTF-8 maksimal 512 KiB.');
    }
    if (source.includes('\0')) throw new Error('CSV mengandung karakter NUL.');
    const delimiter = SEPARATORS[separator];
    if (!Object.hasOwn(SEPARATORS, separator)) throw new Error('Pemisah CSV tidak dikenal.');

    const input = source.replace(/^\uFEFF/, '');
    const records = [];
    let cells = [];
    let value = '';
    let state = 'plain';
    let used = false;
    let line = 1;
    let start = 1;

    const append = char => {
      value += char;
      if (value.length > MAX_CELL) throw new Error('Sel terlalu panjang pada baris ' + start + '.');
    };
    const finishCell = () => {
      cells.push(value);
      if (cells.length > MAX_COLUMNS) throw new Error('Lebih dari 24 kolom pada baris ' + start + '.');
      value = '';
      state = 'plain';
    };
    const finishRow = () => {
      if (!used) return;
      finishCell();
      records.push({ cells, line: start });
      if (records.length > MAX_INPUT_ROWS + 1) throw new Error('CSV memuat lebih dari 10.000 baris data.');
      cells = [];
      used = false;
    };

    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      const newline = char === '\r' || char === '\n';
      if (state === 'quoted') {
        if (char === '"' && input[i + 1] === '"') {
          append('"');
          i++;
        } else if (char === '"') {
          state = 'closed';
        } else if (newline) {
          const crlf = char === '\r' && input[i + 1] === '\n';
          append(crlf ? '\r\n' : char);
          if (crlf) i++;
          line++;
        } else {
          append(char);
        }
        continue;
      }
      if (newline) {
        finishRow();
        if (char === '\r' && input[i + 1] === '\n') i++;
        start = ++line;
        continue;
      }
      used = true;
      if (char === delimiter) {
        finishCell();
      } else if (state === 'closed') {
        throw new Error('Ada karakter setelah kutip penutup pada baris ' + line + '.');
      } else if (char === '"') {
        if (value !== '') throw new Error('Kutip pembuka tidak pada awal sel di baris ' + line + '.');
        state = 'quoted';
      } else {
        append(char);
      }
    }
    if (state === 'quoted') throw new Error('Kutip belum ditutup pada baris ' + start + '.');
    finishRow();

    if (records.length === 0) throw new Error('CSV belum memiliki header.');
    const headers = records[0].cells.map(value => value.trim());
    if (headers.some(name => !name || /[\u0000-\u001F\u007F]/.test(name) || name.length > 100)) {
      throw new Error('Header harus berisi nama kolom yang terdiri atas 1–100 karakter tanpa karakter kontrol.');
    }
    if (new Set(headers).size !== headers.length) throw new Error('Nama kolom di header harus unik.');
    const rows = records.slice(1).map(record => {
      if (record.cells.length !== headers.length) {
        throw new Error('Baris ' + record.line + ' memiliki ' + record.cells.length +
          ' kolom, seharusnya ' + headers.length + '.');
      }
      return record.cells;
    });
    return { headers, rows };
  }

  function indexRows(rows, column, trim) {
    const byKey = new Map();
    const keys = [];
    let blank = 0;
    for (let i = 0; i < rows.length; i++) {
      const value = trim ? rows[i][column].trim() : rows[i][column];
      const key = value === '' ? null : value;
      keys.push(key);
      if (key === null) {
        blank++;
        continue;
      }
      const bucket = byKey.get(key);
      if (bucket) bucket.push(i);
      else byKey.set(key, [i]);
    }
    return { byKey, keys, blank };
  }

  function planJoin(left, right, options) {
    const { mode, leftKey, rightKey, trim } = options;
    if (!MODES.includes(mode) || typeof trim !== 'boolean') throw new Error('Aturan gabung tidak valid.');
    const leftColumn = left.headers.indexOf(leftKey);
    const rightColumn = right.headers.indexOf(rightKey);
    if (leftColumn < 0 || rightColumn < 0) throw new Error('Pilih kolom kunci dari setiap tabel.');
    const l = indexRows(left.rows, leftColumn, trim);
    const r = indexRows(right.rows, rightColumn, trim);
    const keys = new Set([...l.byKey.keys(), ...r.byKey.keys()]);
    let pairs = 0;
    let onlyLeft = l.blank;
    let onlyRight = r.blank;
    const groups = [];
    for (const key of keys) {
      const leftCount = l.byKey.get(key)?.length ?? 0;
      const rightCount = r.byKey.get(key)?.length ?? 0;
      const combinations = leftCount * rightCount;
      const multiplies = leftCount > 0 && rightCount > 0 && (leftCount > 1 || rightCount > 1);
      pairs += combinations;
      if (rightCount === 0) onlyLeft += leftCount;
      if (leftCount === 0) onlyRight += rightCount;
      groups.push({ key, leftCount, rightCount, combinations, multiplies });
    }
    groups.sort((a, b) => b.combinations - a.combinations || alphabetic(a.key, b.key));

    const headers = left.headers.map(name => 'Kiri.' + name).concat(right.headers.map(name => 'Kanan.' + name));
    const projected = pairs + (mode === 'inner' ? 0 : onlyLeft) + (mode === 'full' ? onlyRight : 0);

    function *rows() {
      const emptyLeft = Array(left.headers.length).fill(null);
      const emptyRight = Array(right.headers.length).fill(null);
      // Preserve CSV order, even when several rows share the same key.
      for (let i = 0; i < left.rows.length; i++) {
        const matches = r.byKey.get(l.keys[i]);
        if (matches) {
          for (const j of matches) yield left.rows[i].concat(right.rows[j]);
        } else if (mode !== 'inner') {
          yield left.rows[i].concat(emptyRight);
        }
      }
      if (mode === 'full') {
        for (let j = 0; j < right.rows.length; j++) {
          if (!l.byKey.has(r.keys[j])) yield emptyLeft.concat(right.rows[j]);
        }
      }
    }

    return { mode, headers, leftColumnCount: left.headers.length, groups, rows, pairs, onlyLeft, onlyRight, projected,
      blankLeft: l.blank, blankRight: r.blank };
  }

  function preview(plan, limit) {
    const result = [];
    if (limit <= 0) return result;
    for (const row of plan.rows()) {
      result.push(row);
      if (result.length === limit) break;
    }
    return result;
  }

  function csvCell(value) {
    if (value === null) return '';
    // Prefix values that a spreadsheet may read as formulas.
    const safe = /^[\t\r\n]|^[\s\uFEFF]*[=+@-]/u.test(value) ? "'" + value : value;
    return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  }

  function buildCsv(plan) {
    if (plan.projected > MAX_EXPORT_ROWS) {
      throw new Error('Ekspor dibatasi 20.000 baris. Gunakan jenis gabung atau kolom kunci lain.');
    }
    const chunks = [];
    let bytes = 0;
    const append = row => {
      const chunk = utf8.encode(row.map(csvCell).join(',') + '\r\n');
      bytes += chunk.length;
      if (bytes > MAX_EXPORT_BYTES) {
        throw new Error('Hasil CSV melebihi 8 MiB. Gunakan jenis gabung atau kolom kunci lain.');
      }
      chunks.push(chunk);
    };
    append(plan.headers);
    for (const row of plan.rows()) append(row);
    if (chunks.length - 1 !== plan.projected) throw new Error('Jumlah baris hasil berbeda dari prakiraan.');
    return chunks;
  }

  return Object.freeze({ MAX_INPUT_BYTES, MAX_EXPORT_ROWS, parseCsv, planJoin, preview, buildCsv });
})();

if (typeof module !== 'undefined') module.exports = TautCore;
