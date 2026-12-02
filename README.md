# TautTabel

TautTabel membantu mahasiswa memahami hasil penggabungan dua tabel CSV. Misalnya, jika dua anggota berada dalam kelompok yang memiliki dua jadwal, kunci kelompok itu menghasilkan empat pasangan. Aplikasi menunjukkan kunci penyebabnya, baris tanpa pasangan, dan pratinjau sebelum hasil diunduh.

![FULL OUTER JOIN data contoh fiktif di desktop](docs/desktop.jpg)

[Tampilan awal](docs/awal.jpg) · [Tampilan ponsel](docs/ponsel.jpg) · [Berkas rusak ditolak](docs/validasi.jpg)

## Cara menjalankan

Ekstrak ZIP lalu buka **TautTabel.html** dengan Chrome atau Edge. HTML siap pakai mengandung seluruh kode dan gaya. Aplikasi berjalan offline tanpa instalasi.

1. Klik **Muat contoh praktikum**, atau pilih dua CSV di **Tabel kiri** dan **Tabel kanan**. Pilih pemisah tiap berkas dan kolom kuncinya.
2. Pilih **INNER JOIN**, **LEFT JOIN**, atau **FULL OUTER JOIN**. Centang **Pangkas spasi di tepi kunci** bila spasi di tepi sering terbawa dari sumber. Klik **Gabungkan**.
3. Lihat jumlah hasil, baris dari setiap sisi yang tidak mendapat pasangan, dan tabel **Dampak kunci**. Gunakan filter **Menggandakan** atau cari kunci tertentu.
4. Periksa pratinjau, lalu klik **Unduh CSV hasil**. Untuk menghapus sesi dari browser, klik **Bersihkan sesi**.

## Contoh fiktif

Contoh bawaan memuat 6 baris anggota dan 5 baris sesi. Kolom kunci keduanya bernama `kelompok`. Kelompok `P01` memiliki dua anggota dan dua sesi sehingga muncul empat kali. `P02` menghasilkan satu pasangan. Kunci kosong pada kedua sisi ditampilkan sebagai baris tanpa pasangan.

| Pilihan | Baris hasil | Aturan |
| --- | ---: | --- |
| INNER JOIN | 5 | Hanya pasangan dengan kunci yang sama |
| LEFT JOIN | 8 | Lima pasangan dan tiga baris kiri tanpa pasangan |
| FULL OUTER JOIN | 10 | Delapan hasil LEFT JOIN ditambah dua baris kanan tanpa pasangan |

Contoh dua potongan CSV yang dapat diimpor untuk melihat pengganda `P01`.

> **anggota.csv**
>
> ```csv
> kelompok,anggota
> P01,Alya
> P01,Damar
> ```
>
> **sesi.csv**
>
> ```csv
> kelompok,sesi,ruang
> P01,Senin 09.00,Lab A
> P01,Rabu 13.00,Lab B
> ```

Mode INNER JOIN menghasilkan empat baris data. Baris pertama setelah header adalah `P01,Alya,P01,Senin 09.00,Lab A`. Nama kolom hasil diawali `Kiri.` atau `Kanan.` agar kolom dengan nama sama tetap bisa dibedakan.

## Jaminan dan batasan

- Prakiraan sama dengan jumlah baris gabungan. Untuk setiap kunci yang berpasangan aplikasi menghitung jumlah baris kiri × jumlah baris kanan, lalu menambahkan baris tanpa pasangan sesuai mode. Hasil diurutkan menurut urutan CSV kiri, diikuti urutan CSV kanan untuk setiap pasangan. Pada FULL OUTER JOIN, sisa kanan muncul terakhir sesuai urutan sumber.
- Kunci dibandingkan sebagai teks yang peka huruf. Nilai `001` dan `1` berbeda. Kunci kosong diperlakukan sebagai NULL dalam pencocokan persamaan, sehingga dua kunci kosong tidak dipasangkan. Jika pemangkasan diaktifkan, hanya nilai yang dipakai untuk mencocokkan yang berubah. Sel asli tetap tersedia di hasil.
- CSV rusak ditolak sebelum membentuk hasil baru. Hasil valid sebelumnya tetap bisa dilihat dan diekspor. Setelah gabungan berhasil, sepasang CSV dan aturannya disimpan dalam satu snapshot browser. Penyimpanan dapat berbeda antarbrowser, profil, lokasi berkas, dan tab. Gunakan satu tab dan unduh hasil penting. Jika penyimpanan gagal, hasil masih bisa digunakan di halaman yang terbuka.
- Setiap sumber maksimal 512 KiB, 10.000 baris data, dan 24 kolom. CSV harus UTF-8 dengan header unik. Koma, titik koma, dan tab didukung. Sel berkutip boleh berisi pemisah, kutip ganda, atau baris baru. Baris kosong tanpa sel dilewati.
- Pratinjau menampilkan sampai 18 baris. Tabel dampak menampilkan sampai 20 kunci dari hasil pencarian atau filter. Ekspor dibatasi 20.000 baris data dan 8 MiB, sehingga gabungan besar tetap bisa ditinjau. Jika salah satu batas ekspor terlewati, berkas tidak diunduh.
- Ekspor memakai UTF-8 dan pemisah koma. Sisi yang tidak berpasangan ditulis sebagai sel kosong. Nilai menyerupai awalan formula spreadsheet diberi tanda apostrof di awal. Saat mengimpor ke spreadsheet, gunakan tipe teks pada kolom yang memiliki nol di depan.

Rujukan aturan JOIN dan ekspresi NULL dibaca 3 Desember 2026. Data demo dibuat khusus untuk menjelaskan aturan tersebut. [Dokumentasi SELECT SQLite](https://www.sqlite.org/lang_select.html) · [Dokumentasi ekspresi SQLite](https://www.sqlite.org/lang_expr.html)

## Struktur dan pengujian

| Berkas | Peran |
| --- | --- |
| `src/core.js` | Parser dan validasi CSV, indeks kunci, prakiraan, generator baris, serta pembatasan ekspor |
| `src/app.js` | Form, pratinjau, unduhan, dan penyimpanan sesi di browser |
| `src/page.html`, `src/style.css`, `build.py` | Markup, tata letak, dan perakitan satu HTML siap buka |
| `tests/core.test.cjs`, `tests/sqlite_oracle.py` | Uji logika dan pembanding isi serta jumlah baris terhadap SQLite |
| `tests/browser.py` | Uji integrasi Chromium ketika jaringan dimatikan |

Indeks menyimpan posisi baris per kunci. Perkalian ukuran kelompok memberi jumlah hasil tanpa membuat semua baris lebih dulu. Generator menghasilkan pasangan hanya saat diminta untuk pratinjau atau ekspor. Dua CSV dapat memuat banyak pengulangan meskipun ukuran masukannya kecil.

Untuk membangun dan menjalankan ulang tes, siapkan Python 3.10+ dengan SQLite 3.39+ serta Node.js 20+. SQLite hanya dipakai oleh oracle tes, sementara Playwright diperlukan untuk tes browser.

```sh
python3 -B build.py
python3 -B build.py --check
node --test tests/core.test.cjs
python3 -m pip install -r requirements-test.txt
python3 -m playwright install chromium
python3 -B tests/browser.py
```

Atur `TAUTTABEL_CHROMIUM` jika memakai binary Chromium yang tersedia, atau `TAUTTABEL_SCREENSHOTS` ke folder yang ada untuk merekam tangkapan layar uji.

Pada 3 Desember 2026, pemeriksaan sintaks dan build lulus, bersama delapan tes Node.js dan tiga tes integrasi Chromium di Linux. Oracle SQLite mencocokkan jumlah dan urutan baris untuk 192 skenario. Tes browser mencakup pemilihan kunci, filter, unduhan, muat ulang, penolakan CSV rusak tanpa perubahan hasil sebelumnya, dan batas ekspor 25.600 baris pada viewport hingga 320 piksel. Chromium dijalankan dalam keadaan offline.
