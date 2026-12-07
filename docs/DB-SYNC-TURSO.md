# Sinkronisasi Database Lokal ke Turso (Production)

Panduan menyelaraskan database Turso Cloud (production) dengan SQLite lokal `data/shoes.db` setelah menjalankan scraper (`npm run scrape:*`), audit data (`npm run db:audit`), atau backfill galeri gambar (`shoe_images`).

- **Database Turso**: `database-sepatulariapaini`
- **Database lokal**: `data/shoes.db`
- **Skrip utama**: `scripts/sync-turso.ts` (`npm run db:sync`)

---

## Cara Utama: Sinkronisasi Incremental Otomatis (`npm run db:sync`)

Metode yang direkomendasikan menggunakan `scripts/sync-turso.ts`. Skrip ini menyalin tabel **`shoes`** (32 kolom) sekaligus **`shoe_images`** dari SQLite lokal ke Turso Cloud secara **incremental batch UPSERT** (`INSERT ... ON CONFLICT DO UPDATE`) **tanpa `DROP TABLE`**, sehingga:
- Tidak memutus trafik pembacaan aplikasi di production.
- Memperbarui baris sepatu & metadata gambar yang berubah (`updated_at`, spesifikasi lab, `usable`, `kind`, `label`), sambil mempertahankan `created_at` asli dan baris yang hanya ada di target.
- Otomatis membuat tabel `shoes`, `shoe_images`, serta indeks `shoe_images_shoe_url_uq` & `shoe_images_shoe_idx` bila belum ada di target.
- Menyaring baris yatim (*orphan*) pada `shoe_images` (tanpa menyalin `id` autoincrement lokal) dan menolak *self-sync* ke file lokal yang sama.

### 1. Konfigurasi Environment Variables

Tambahkan kredensial target Turso di `.env.local` (atau `.env`). Bila sehari-hari `TURSO_DATABASE_URL=file:./data/shoes.db` dipakai untuk development lokal, gunakan `TURSO_SYNC_URL` dan `TURSO_SYNC_AUTH_TOKEN` agar target sync selalu mengarah ke Turso Cloud:

```dotenv
# Sumber SQLite lokal (opsional, default: file:./data/shoes.db)
LOCAL_DATABASE_URL=file:./data/shoes.db

# Target Turso Cloud (diprioritaskan oleh db:sync; fallback ke TURSO_DATABASE_URL & TURSO_AUTH_TOKEN)
TURSO_SYNC_URL=libsql://database-sepatulariapaini-<org>.turso.io
TURSO_SYNC_AUTH_TOKEN=<turso-auth-token>
```

> Jika `TURSO_SYNC_URL` tidak diisi, skrip otomatis membaca `TURSO_DATABASE_URL` dan `TURSO_AUTH_TOKEN` (wajib berskema `libsql://` atau `https://`).

### 2. Backup Turso Production & Jalankan Simulasi (`--dry-run`)

Sebelum menulis ke production, buat snapshot SQL read-only dari Turso Cloud (tanpa perlu memasang Turso CLI), lalu cek selisih jumlah baris sumber vs target dengan `--dry-run`:

```bash
npm run db:backup:prod
npm run db:sync -- --dry-run
```

> `npm run db:backup:prod` (`scripts/backup-turso-prod.ts`) menyimpan dump lengkap skema + data + indeks dari `TURSO_SYNC_URL` (atau `TURSO_DATABASE_URL`) ke `data/turso-prod-backup-YYYYMMDD-HHMMSS.sql` beserta alias terbaru `data/turso-prod-backup.sql`.

### 3. Jalankan Sinkronisasi Incremental ke Turso

Setelah ringkasan `--dry-run` sesuai, jalankan sinkronisasi penuh (`shoes` + `shoe_images`):

```bash
npm run db:sync
```

### Opsi CLI Tambahan

| Opsi | Fungsi |
| :--- | :--- |
| `--dry-run` | Membaca jumlah baris lokal & target serta mensimulasikan batch tanpa menulis ke target. |
| `--batch-size <n>` | Mengatur jumlah baris per batch (default: `25` untuk `shoes`, `100` untuk `shoe_images`). |
| `--shoes-only` | Hanya menyinkronkan tabel `shoes`. |
| `--images-only` | Hanya menyinkronkan tabel `shoe_images`. |
| `--from <url>` | Override URL database sumber (default: `LOCAL_DATABASE_URL` atau `file:./data/shoes.db`). |
| `--to <url>` | Override URL Turso target (`libsql://...` atau `https://...`). |
| `--auth-token <token>` | Override auth token Turso target. |

Contoh penggunaan opsi selektif:

```bash
# Hanya update data katalog sepatu tanpa menyentuh shoe_images
npm run db:sync -- --shoes-only

# Hanya tambah/update foto referensi dengan ukuran batch kustom
npm run db:sync -- --images-only --batch-size 150
```

### Contoh Output

```text
==========================================================
🚀 TURSO INCREMENTAL SYNC — LIVE UPSERT (TANPA DROP TABLE)
==========================================================
Mode Dry-Run          : TIDAK (live write)
Cakupan Tabel         : shoes + shoe_images
Source Local DB       : file:./data/shoes.db
Target Turso DB       : libsql://database-sepatulariapaini-org.turso.io
----------------------------------------------------------
Local Dibaca          : shoes = 180, shoe_images = 4120
Orphan Images Dilewati: 0
Target Sebelum Sync   : shoes = 57, shoe_images = 1240
Target Sesudah Sync   : shoes = 180, shoe_images = 4120
Batch Dieksekusi      : shoes = 8, shoe_images = 42
Baris Di-upsert       : shoes = 180, shoe_images = 4120
==========================================================
```

---

## Fallback & Disaster Recovery: Backup / Full Replace / Rollback Manual (`turso db shell`)

Gunakan prosedur manual di bawah ini **hanya** untuk kebutuhan backup `.sql` penuh, pembersihan total (*full replace*), atau *rollback* darurat melalui Turso CLI (`turso auth login` dan `sqlite3` terpasang).

> **Peringatan:** Prosedur *full replace* manual menghapus tabel `shoe_images` dan `shoes` di production (`DROP TABLE`) lalu membuatnya ulang dari `data/shoes.db`. Baris yang hanya ada di Turso akan hilang. Wajib jalankan langkah backup terlebih dahulu.

### 1. Backup Production

Menggunakan script bawaan repo (via `@libsql/client`, direkomendasikan):

```bash
npm run db:backup:prod
grep -c "INSERT INTO" data/turso-prod-backup.sql
```

Atau menggunakan Turso CLI secara langsung:

```bash
turso db shell database-sepatulariapaini ".dump" > data/turso-prod-backup.sql
grep -c "INSERT INTO" data/turso-prod-backup.sql
```

### 2. Buat SQL Full Replace dari Database Lokal (`shoes` + `shoe_images`)

```bash
(
  echo "PRAGMA foreign_keys=OFF;"
  echo "DROP TABLE IF EXISTS shoe_images;"
  echo "DROP TABLE IF EXISTS shoes;"
  sqlite3 data/shoes.db ".dump shoes shoe_images" | grep -vE '^(PRAGMA|BEGIN|COMMIT)'
  echo "PRAGMA foreign_keys=ON;"
) > data/replace-to-turso.sql
```

### 3. Kirim ke Turso & Verifikasi

```bash
turso db shell database-sepatulariapaini < data/replace-to-turso.sql

turso db shell database-sepatulariapaini "select 'shoes', count(*) from shoes union all select 'shoe_images', count(*) from shoe_images;"
sqlite3 data/shoes.db "select 'shoes', count(*) from shoes union all select 'shoe_images', count(*) from shoe_images;"
```

Cek skema kolom (opsional, harus selaras dengan `src/db/schema.ts`):

```bash
turso db shell database-sepatulariapaini ".schema shoes"
turso db shell database-sepatulariapaini ".schema shoe_images"
```

### 4. Rollback Darurat dari Backup

Jika hasil *full replace* tidak sesuai, pulihkan dari file backup:

```bash
turso db shell database-sepatulariapaini "drop table if exists shoe_images; drop table if exists shoes;"
turso db shell database-sepatulariapaini < data/turso-prod-backup.sql
```

### Alternatif: Update Satu Baris Tertentu via CLI

Dipakai bila hanya ingin mengoreksi cepat 1–2 nilai kolom di Turso tanpa menjalankan sinkronisasi penuh:

```bash
sqlite3 data/shoes.db "select id, weight_grams, drop_mm from shoes where id='ID_SEPATU';"
turso db shell database-sepatulariapaini "update shoes set weight_grams=250, drop_mm=8 where id='ID_SEPATU';"
```

---

## Catatan

- File `data/*.sql` dan `data/*.bak` adalah artefak lokal, jangan di-commit (sudah masuk `.gitignore`).
- Bila kolom baru belum tersedia di Turso, aplikasi otomatis jatuh ke dataset fallback (lihat `docs/ARCHITECTURE.md`, bagian *Resilience Fallback*).
- Untuk menyelaraskan skema tanpa menyalin data: `TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:push`.
