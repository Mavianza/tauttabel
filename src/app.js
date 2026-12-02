'use strict';

(() => {
  const { MAX_INPUT_BYTES, MAX_EXPORT_ROWS, parseCsv, planJoin, preview, buildCsv } = TautCore;
  const STORAGE = 'tauttabel.last.v1';
  const SIDES = ['left', 'right'];
  const DEMO = {
    left: {
      name: 'anggota-praktikum.csv',
      text: 'kelompok,anggota\nP01,Alya\nP01,Damar\nP02,Raka\nP04,Nisa\n,Asri\nP03,Tegar\n'
    },
    right: {
      name: 'sesi-praktikum.csv',
      text: 'kelompok,sesi,ruang\nP01,Senin 09.00,Lab A\nP01,Rabu 13.00,Lab B\nP02,Selasa 10.00,Lab A\nP05,Kamis 11.00,Lab C\n,Jumat 09.30,Lab B\n'
    }
  };
  const JOIN_LABELS = { inner: 'INNER JOIN', left: 'LEFT JOIN', full: 'FULL OUTER JOIN' };
  const JOIN_HELP = {
    inner: 'Tampilkan hanya baris yang punya pasangan.',
    left: 'Sertakan baris kiri yang tidak memiliki pasangan.',
    full: 'Sertakan baris yang tidak berpasangan dari kedua tabel.'
  };
  const byId = id => document.getElementById(id);
  const el = (tag, value = '', className = '') => {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const format = new Intl.NumberFormat('id-ID');
  const n = value => format.format(value);
  const sides = Object.fromEntries(SIDES.map(side => [side, {
    payload: null, name: '', table: null, pending: false, error: '', ticket: 0,
    file: byId(side + '-file'), separator: byId(side + '-separator'), key: byId(side + '-key')
  }]));
  let active = null;
  let exporting = false;
  let example = false;

  function notice(message = '', state = '') {
    byId('notice').textContent = message;
    byId('notice').dataset.state = state;
  }

  function updateActions() {
    byId('run').disabled = SIDES.some(side => !sides[side].table || sides[side].pending);
    byId('clear').hidden = !active && SIDES.every(side => !sides[side].name);
  }

  function changed() {
    byId('stale').hidden = !active;
    updateActions();
  }

  function showSource(side, preferred = '') {
    const s = sides[side];
    const note = byId(side + '-note');
    const filename = byId(side + '-name');
    filename.textContent = s.name || 'Belum ada CSV';
    filename.title = s.name;
    s.key.disabled = !s.table || s.pending;
    s.key.replaceChildren();
    if (s.table) {
      for (const header of s.table.headers) {
        const option = el('option', header);
        option.value = header;
        s.key.append(option);
      }
      if (s.table.headers.includes(preferred)) s.key.value = preferred;
    } else {
      const option = el('option', s.pending ? 'Sedang membaca…' : 'Pilih CSV');
      option.value = '';
      s.key.append(option);
    }
    note.dataset.state = s.error ? 'error' : '';
    note.textContent = s.error || (s.pending ? 'Membaca berkas…' : s.table ?
      n(s.table.rows.length) + ' baris data · ' + n(s.table.headers.length) + ' kolom' :
      'UTF-8, dengan nama kolom di baris pertama.');
    updateActions();
  }

  function parseSource(side, preferred = '') {
    const s = sides[side];
    if (!s.payload) return;
    try {
      s.table = parseCsv(s.payload.text, s.separator.value);
      s.error = '';
    } catch (error) {
      s.table = null;
      s.error = error.message + ' Periksa pemisah atau pilih berkas lain.';
    }
    showSource(side, preferred);
  }

  async function readSource(side) {
    const s = sides[side];
    const file = s.file.files[0];
    s.file.value = '';
    if (!file) return;
    const ticket = ++s.ticket;
    const previousKey = s.key.value;
    const fileName = file.name.slice(0, 180) || 'data.csv';
    Object.assign(s, { payload: null, name: fileName, table: null, pending: true, error: '' });
    example = false;
    changed();
    notice();
    showSource(side);
    try {
      if (file.size > MAX_INPUT_BYTES) throw new Error('Berkas melebihi 512 KiB.');
      const bytes = await file.arrayBuffer();
      if (ticket !== s.ticket) return;
      let content;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new Error('Berkas harus disimpan sebagai CSV UTF-8.');
      }
      s.payload = { name: fileName, text: content };
      s.pending = false;
      parseSource(side, previousKey);
    } catch (error) {
      if (ticket !== s.ticket) return;
      s.pending = false;
      s.error = (error.message || 'Berkas gagal dibaca.') + ' Pilih berkas lain.';
      showSource(side);
    }
  }

  function options() {
    return { mode: byId('mode').value, trim: byId('trim').checked,
      leftKey: sides.left.key.value, rightKey: sides.right.key.value };
  }

  function snapshot(rule) {
    const source = side => ({ ...sides[side].payload, separator: sides[side].separator.value });
    return { schema: 1, example, left: source('left'), right: source('right'), rule };
  }

  function readSnapshot(data) {
    if (!data || data.schema !== 1 || typeof data.example !== 'boolean' || !data.rule) {
      throw new Error('Format simpanan tidak dikenal.');
    }
    const tables = SIDES.map(side => {
      const file = data[side];
      if (!file || typeof file.name !== 'string' || !file.name || file.name.length > 180 ||
          typeof file.separator !== 'string' || typeof file.text !== 'string') {
        throw new Error('Data sumber tersimpan tidak lengkap.');
      }
      return parseCsv(file.text, file.separator);
    });
    const plan = planJoin(tables[0], tables[1], data.rule);

    for (const [index, side] of SIDES.entries()) {
      const s = sides[side];
      const payload = data[side];
      s.ticket++;
      Object.assign(s, { payload, name: payload.name, pending: false, error: '', table: tables[index] });
      s.separator.value = payload.separator;
      showSource(side, side === 'left' ? data.rule.leftKey : data.rule.rightKey);
    }
    example = data.example;
    byId('mode').value = data.rule.mode;
    byId('mode-help').textContent = JOIN_HELP[data.rule.mode];
    byId('trim').checked = data.rule.trim;
    return plan;
  }

  function save(data, message) {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(data));
      notice(message, 'success');
    } catch {
      notice('Hasil tersedia di halaman ini. Penyimpanan browser penuh atau tidak tersedia.', 'error');
    }
  }

  function showReport(data, plan) {
    active = { data, plan };
    byId('empty').hidden = true;
    byId('report').hidden = false;
    byId('stale').hidden = true;
    byId('report-meta').textContent = (data.example ? 'Data contoh fiktif · ' : '') +
      JOIN_LABELS[plan.mode] + ' · ' + data.left.name + ' [' + data.rule.leftKey + '] ↔ ' +
      data.right.name + ' [' + data.rule.rightKey + ']' + (data.rule.trim ? ' · spasi dipangkas' : '');
    byId('projected').textContent = n(plan.projected);
    byId('pairs').textContent = n(plan.pairs);
    byId('left-only').textContent = n(plan.onlyLeft);
    byId('right-only').textContent = n(plan.onlyRight);
    const limited = plan.projected > MAX_EXPORT_ROWS;
    byId('limit-note').hidden = !limited;
    byId('limit-note').textContent = 'Ekspor melebihi 20.000 baris. Pratinjau tetap tersedia. Ganti kunci atau jenis gabung untuk mengurangi hasil.';
    byId('download').disabled = limited || exporting;
    byId('blank-note').textContent = 'Kunci kosong · ' + n(plan.blankLeft) + ' baris kiri, ' +
      n(plan.blankRight) + ' baris kanan. Kunci kosong tidak dipasangkan.';
    byId('group-filter').value = 'all';
    byId('group-search').value = '';
    renderGroups();
    renderPreview();
    updateActions();
  }

  function renderGroups() {
    if (!active) return;
    const selected = byId('group-filter').value;
    const term = byId('group-search').value;
    const list = active.plan.groups.filter(group => {
      if (term && !group.key.includes(term)) return false;
      if (selected === 'multiply') return group.multiplies;
      if (selected === 'unmatched') return group.combinations === 0;
      return true;
    });
    const shown = list.slice(0, 20);
    const data = document.createDocumentFragment();
    for (const group of shown) {
      const row = el('tr');
      const heading = el('th');
      heading.scope = 'row';
      const keyLabel = el('span', group.key, 'key-value');
      keyLabel.title = group.key;
      heading.append(keyLabel);
      if (group.multiplies) {
        heading.append(el('span', 'Menggandakan', 'group-mark'));
        row.dataset.risk = 'multiply';
      }
      row.append(heading, ...[group.leftCount, group.rightCount, group.combinations].map(value => el('td', n(value))));
      data.append(row);
    }
    if (shown.length === 0) data.append(messageRow('Tidak ada kunci untuk filter ini.', 4));
    byId('group-rows').replaceChildren(data);
    byId('group-note').textContent = n(shown.length) + ' dari ' + n(list.length) + ' kunci · urut pasangan terbanyak';
  }

  function messageRow(message, columns) {
    const row = el('tr');
    const cell = el('td', message);
    cell.colSpan = columns;
    row.append(cell);
    return row;
  }

  function renderPreview() {
    const { plan, data } = active;
    const table = byId('preview-table');
    const samples = preview(plan, 18);
    const firstRight = plan.leftColumnCount;
    const headings = el('tr');
    plan.headers.forEach((value, index) => {
      const th = el('th', value, index === firstRight ? 'right-col' : '');
      th.scope = 'col';
      headings.append(th);
    });
    table.tHead.replaceChildren(headings);

    const rows = document.createDocumentFragment();
    let clipped = false;
    for (const sample of samples) {
      const row = el('tr');
      sample.forEach((value, index) => {
        const cell = el('td', '', index === firstRight ? 'right-col' : '');
        if (value === null) {
          const missing = el('span', '∅', 'absent');
          missing.setAttribute('aria-label', 'Sisi tanpa pasangan');
          cell.append(missing);
        } else if (value === '') {
          cell.append(el('span', 'kosong', 'input-empty'));
        } else if (value.length > 140) {
          cell.textContent = value.slice(0, 140) + '…';
          clipped = true;
        } else {
          cell.textContent = value;
        }
        row.append(cell);
      });
      rows.append(row);
    }
    if (samples.length === 0) rows.append(messageRow(
      'Belum ada baris yang cocok untuk ' + JOIN_LABELS[data.rule.mode] + '.', plan.headers.length));
    table.tBodies[0].replaceChildren(rows);
    byId('preview-note').textContent = n(samples.length) + ' dari ' + n(plan.projected) +
      ' baris · urut dari CSV kiri' + (clipped ? ' · sel panjang diringkas' : '');
  }

  async function download() {
    if (!active || exporting || active.plan.projected > MAX_EXPORT_ROWS) return;
    const current = active;
    exporting = true;
    byId('download').disabled = true;
    byId('download').textContent = 'Menyiapkan CSV…';
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (active !== current) return;
      const chunks = buildCsv(current.plan);
      const url = URL.createObjectURL(new Blob(chunks, { type: 'text/csv;charset=utf-8' }));
      const anchor = el('a');
      anchor.href = url;
      anchor.download = 'tauttabel-' + current.plan.mode + '.csv';
      anchor.hidden = true;
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      notice('Unduhan disiapkan · ' + n(current.plan.projected) + ' baris data.', 'success');
    } catch (error) {
      notice(error.message || 'CSV gagal disiapkan.', 'error');
    } finally {
      exporting = false;
      byId('download').textContent = 'Unduh CSV hasil';
      byId('download').disabled = !active || active.plan.projected > MAX_EXPORT_ROWS;
    }
  }

  for (const side of SIDES) {
    const s = sides[side];
    byId(side + '-open').addEventListener('click', () => s.file.click());
    s.file.addEventListener('change', () => readSource(side));
    s.separator.addEventListener('change', () => {
      parseSource(side, s.key.value);
      changed();
    });
    s.key.addEventListener('change', changed);
  }
  byId('mode').addEventListener('change', event => {
    byId('mode-help').textContent = JOIN_HELP[event.target.value];
    changed();
  });
  byId('trim').addEventListener('change', changed);
  byId('group-filter').addEventListener('change', renderGroups);
  byId('group-search').addEventListener('input', renderGroups);
  byId('download').addEventListener('click', download);
  byId('join-form').addEventListener('submit', event => {
    event.preventDefault();
    if (byId('run').disabled) return;
    try {
      const rule = options();
      const state = snapshot(rule);
      const plan = planJoin(sides.left.table, sides.right.table, rule);
      showReport(state, plan);
      save(state, 'Penggabungan selesai.');
    } catch (error) {
      notice(error.message || 'Penggabungan gagal.', 'error');
    }
  });
  byId('demo').addEventListener('click', () => {
    const data = {
      schema: 1, example: true,
      left: { ...DEMO.left, separator: 'comma' }, right: { ...DEMO.right, separator: 'comma' },
      rule: { mode: 'full', leftKey: 'kelompok', rightKey: 'kelompok', trim: false }
    };
    showReport(data, readSnapshot(data));
    save(data, 'Contoh praktikum fiktif dimuat.');
  });
  byId('clear').addEventListener('click', () => {
    if (!window.confirm('Hapus data sumber dan hasil terakhir di browser ini?')) return;
    active = null;
    example = false;
    for (const side of SIDES) {
      const s = sides[side];
      s.ticket++;
      Object.assign(s, { payload: null, name: '', table: null, pending: false, error: '' });
      s.separator.value = 'comma';
      showSource(side);
    }
    byId('mode').value = 'full';
    byId('mode-help').textContent = JOIN_HELP.full;
    byId('trim').checked = false;
    byId('empty').hidden = false;
    byId('report').hidden = true;
    byId('group-rows').replaceChildren();
    byId('preview-table').tHead.replaceChildren();
    byId('preview-table').tBodies[0].replaceChildren();
    byId('report-meta').textContent = '';
    try {
      localStorage.removeItem(STORAGE);
      notice('Data sesi dihapus.', 'success');
    } catch {
      notice('Tampilan dikosongkan. Browser menolak menghapus simpanan.', 'error');
    }
    byId('left-open').focus();
  });

  try {
    const saved = localStorage.getItem(STORAGE);
    if (saved) {
      const data = JSON.parse(saved);
      showReport(data, readSnapshot(data));
      notice('Hasil terakhir dimuat dari browser.', 'success');
    }
  } catch {
    notice('Hasil tersimpan tidak dapat dibuka. Pilih CSV atau muat contoh untuk memulai.', 'error');
  }
})();
