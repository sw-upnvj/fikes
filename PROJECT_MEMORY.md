# Memori Proyek: fikes-app

## Satu kalimat deskripsi bisnis
Aplikasi internal FIKES untuk mengelola kelas, lab keperawatan, jadwal meeting,
pemilihan dosen, BHP, dan laporan. Backend Flask, frontend HTML statis (PWA),
data disimpan di Google Sheets melalui Google Apps Script.

## Peta modul
- `backend-flask/backend.py` — server API Flask, entry point utama
- `backend-flask/requirements.txt` — daftar dependensi Python
- `backend-flask/.gitignore` — file yang tidak di-commit (kunci API, env, dll.)
- `frontend/index.html` — halaman masuk / awal
- `frontend/beranda.html` — halaman utama setelah login
- `frontend/kelas/` — fitur manajemen kelas
- `frontend/labKeperawatan/` — fitur lab keperawatan
- `frontend/meet/` — fitur meeting / jadwal
- `frontend/shared/` — komponen & utilitas yang dipakai bersama
- `frontend/manifest.json` — konfigurasi PWA
- Google Apps Script — [isi nama project/URL] — baca/tulis Google Sheets

## Alur bisnis inti
1. User buka `frontend/index.html`, login
2. Frontend memanggil endpoint API di `backend.py`
3. Backend memproses aturan bisnis, lalu memanggil Google Apps Script untuk baca/tulis Google Sheets
4. Hasil dikembalikan ke frontend dan ditampilkan

## Fitur yang sudah ada (dari riwayat Git)
- Manajemen prodi/bagian
- Perhitungan BHP
- Pemilihan dosen
- Laporan (beberapa iterasi perbaikan)
- Manifest PWA
- Catatan: fitur peminjaman dan mapping jadwal pernah dihapus

## Keputusan teknis kunci
- Backend: Python + Flask, alasan: [isi alasan]
- Database: Google Sheets via Apps Script, alasan: [isi alasan]
- Frontend: HTML + JS statis (PWA), alasan: [isi alasan]
- Riwayat perubahan: Git, remote `origin/main` sudah terhubung

## Masalah yang diketahui
- [isi kalau ada, misal: laporan lambat jika data banyak, timeout Sheets API]