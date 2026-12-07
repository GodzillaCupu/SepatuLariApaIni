/**
 * sync-turso.ts — Sinkronisasi incremental SQLite lokal → Turso Cloud (Production)
 * menyalin tabel `shoes` DAN `shoe_images` via batch UPSERT tanpa menghapus tabel/data target.
 *
 * Contoh pemakaian:
 *   npm run db:sync -- --dry-run
 *   npm run db:sync
 *   npm run db:sync -- --batch-size 50
 *   npm run db:sync -- --shoes-only
 *   npm run db:sync -- --images-only
 */
import * as path from "path";
import { createClient, type Client, type InStatement, type InValue } from "@libsql/client";

try {
  process.loadEnvFile(".env");
} catch {}
try {
  process.loadEnvFile(".env.local");
} catch {}

export const DEFAULT_LOCAL_DB_URL = "file:./data/shoes.db";
export const DEFAULT_SHOES_BATCH_SIZE = 25;
export const DEFAULT_IMAGES_BATCH_SIZE = 100;

/** Batas konservatif parameter bind per statement SQLite (< 999). */
const MAX_BIND_PARAMS_PER_STMT = 900;

export const SHOE_COLUMNS = [
  "id",
  "brand",
  "model",
  "release_year",
  "category",
  "sub_category",
  "terrain",
  "primary_use",
  "secondary_use",
  "target_pace_range",
  "runner_type",
  "surface",
  "weight_grams",
  "drop_mm",
  "heel_stack_mm",
  "forefoot_stack_mm",
  "foam_type",
  "plate_type",
  "cushion_feel",
  "sizing",
  "length_fit",
  "width_fit",
  "fit_votes",
  "breathability",
  "upper_material",
  "verdict_summary",
  "pros",
  "cons",
  "image_url",
  "source_url",
  "created_at",
  "updated_at",
] as const;

export type ShoeColumn = (typeof SHOE_COLUMNS)[number];

/** Semua kolom non-PK kecuali `created_at` (diperbarui saat ON CONFLICT(id)). */
export const SHOE_UPDATE_COLUMNS: readonly ShoeColumn[] = SHOE_COLUMNS.filter(
  (col) => col !== "id" && col !== "created_at"
);

/** Kolom `shoe_images` tanpa autoincrement `id` lokal. */
export const SHOE_IMAGE_COLUMNS = [
  "shoe_id",
  "url",
  "kind",
  "label",
  "usable",
  "source",
  "created_at",
] as const;

export type ShoeImageColumn = (typeof SHOE_IMAGE_COLUMNS)[number];

const SHOE_COLUMN_DDL: Record<ShoeColumn, string> = {
  id: "id TEXT PRIMARY KEY NOT NULL",
  brand: "brand TEXT NOT NULL",
  model: "model TEXT NOT NULL",
  release_year: "release_year INTEGER NOT NULL",
  category: "category TEXT NOT NULL",
  sub_category: "sub_category TEXT",
  terrain: "terrain TEXT",
  primary_use: "primary_use TEXT NOT NULL",
  secondary_use: "secondary_use TEXT",
  target_pace_range: "target_pace_range TEXT NOT NULL",
  runner_type: "runner_type TEXT NOT NULL DEFAULT 'Neutral'",
  surface: "surface TEXT NOT NULL DEFAULT 'Road'",
  weight_grams: "weight_grams REAL NOT NULL",
  drop_mm: "drop_mm REAL NOT NULL",
  heel_stack_mm: "heel_stack_mm REAL NOT NULL",
  forefoot_stack_mm: "forefoot_stack_mm REAL NOT NULL",
  foam_type: "foam_type TEXT NOT NULL",
  plate_type: "plate_type TEXT NOT NULL DEFAULT 'None'",
  cushion_feel: "cushion_feel TEXT NOT NULL DEFAULT 'Balanced'",
  sizing: "sizing TEXT NOT NULL DEFAULT 'unknown'",
  length_fit: "length_fit TEXT NOT NULL DEFAULT 'unknown'",
  width_fit: "width_fit TEXT NOT NULL DEFAULT 'unknown'",
  fit_votes: "fit_votes INTEGER",
  breathability: "breathability TEXT NOT NULL DEFAULT 'unknown'",
  upper_material: "upper_material TEXT",
  verdict_summary: "verdict_summary TEXT NOT NULL",
  pros: "pros TEXT NOT NULL",
  cons: "cons TEXT NOT NULL",
  image_url: "image_url TEXT",
  source_url: "source_url TEXT NOT NULL",
  created_at: "created_at TEXT NOT NULL DEFAULT ''",
  updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
};

const CREATE_SHOES_TABLE_SQL = `CREATE TABLE IF NOT EXISTS shoes (
  ${SHOE_COLUMNS.map((col) => SHOE_COLUMN_DDL[col]).join(",\n  ")}
);`;

const CREATE_SHOE_IMAGES_TABLE_SQL = `CREATE TABLE IF NOT EXISTS shoe_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  shoe_id TEXT NOT NULL REFERENCES shoes(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'product',
  label TEXT NOT NULL DEFAULT '',
  usable INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'runrepeat',
  created_at TEXT NOT NULL
);`;

const CREATE_SHOE_IMAGES_UNIQUE_IDX_SQL =
  "CREATE UNIQUE INDEX IF NOT EXISTS shoe_images_shoe_url_uq ON shoe_images (shoe_id, url);";

const CREATE_SHOE_IMAGES_SHOE_IDX_SQL =
  "CREATE INDEX IF NOT EXISTS shoe_images_shoe_idx ON shoe_images (shoe_id);";

export interface SyncOptions {
  sourceUrl: string;
  targetUrl: string;
  targetAuthToken?: string;
  dryRun: boolean;
  batchSize?: number;
  shoesBatchSize: number;
  imagesBatchSize: number;
  shoesOnly: boolean;
  imagesOnly: boolean;
  allowFileTarget: boolean;
}

export interface SyncToTursoOptions {
  sourceUrl?: string;
  targetUrl: string;
  targetAuthToken?: string;
  dryRun?: boolean;
  batchSize?: number;
  shoesBatchSize?: number;
  imagesBatchSize?: number;
  shoesOnly?: boolean;
  imagesOnly?: boolean;
  allowFileTarget?: boolean;
  silent?: boolean;
}

export interface TableCounts {
  shoes: number;
  shoeImages: number;
}

export interface SyncSummary {
  dryRun: boolean;
  sourceUrl: string;
  targetUrl: string;
  sourceHasShoeImages: boolean;
  targetReachable: boolean;
  localRead: TableCounts;
  targetBefore: TableCounts | null;
  targetAfter: TableCounts | null;
  upserted: TableCounts;
  batchesExecuted: TableCounts;
  skippedOrphanImages: number;
}

function normalizeDbLocation(url: string): string {
  const trimmed = url.trim();
  if (/^file:/i.test(trimmed)) {
    const rawPath = trimmed.slice("file:".length).split("?")[0];
    if (rawPath === "" || rawPath === ":memory:") {
      return "file::memory:";
    }
    const normalizedPath = rawPath.startsWith("//") ? rawPath.slice(2) : rawPath;
    return `file:${path.resolve(normalizedPath)}`;
  }
  return trimmed.replace(/\/+$/, "");
}

export function validateSyncTargets(
  sourceUrl: string,
  targetUrl: string,
  allowFileTarget: boolean
): void {
  if (!sourceUrl || !sourceUrl.trim()) {
    throw new Error("Source database URL tidak boleh kosong.");
  }
  if (!targetUrl || !targetUrl.trim()) {
    throw new Error(
      "Target Turso URL belum diatur. Set TURSO_SYNC_URL / TURSO_DATABASE_URL (libsql://...) atau gunakan --to <url>."
    );
  }

  if (normalizeDbLocation(sourceUrl) === normalizeDbLocation(targetUrl)) {
    throw new Error(
      `Self-sync ditolak: source (${sourceUrl}) dan target (${targetUrl}) menunjuk ke database yang sama.`
    );
  }

  const isRemoteScheme = /^libsql:\/\//i.test(targetUrl.trim()) || /^https:\/\//i.test(targetUrl.trim());
  if (!isRemoteScheme && !allowFileTarget) {
    throw new Error(
      `Target URL harus diawali libsql:// atau https:// (diterima: "${targetUrl}"). Sertakan --allow-file-target hanya untuk pengujian lokal.`
    );
  }
}

function parsePositiveInt(raw: string, flagName: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Nilai ${flagName} harus bilangan bulat positif (diterima: "${raw}").`);
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Nilai ${flagName} harus lebih besar dari 0 (diterima: "${raw}").`);
  }
  return parsed;
}

/**
 * Parse argumen CLI & environment variables untuk sinkronisasi SQLite → Turso.
 */
export function parseSyncArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env
): SyncOptions {
  let fromArg: string | undefined;
  let toArg: string | undefined;
  let authTokenArg: string | undefined;
  let dryRun = false;
  let batchSize: number | undefined;
  let shoesOnly = false;
  let imagesOnly = false;
  let allowFileTarget = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--shoes-only") {
      shoesOnly = true;
    } else if (arg === "--images-only") {
      imagesOnly = true;
    } else if (arg === "--allow-file-target") {
      allowFileTarget = true;
    } else if (arg === "--from") {
      const next = argv[++i];
      if (!next || next.startsWith("--")) {
        throw new Error("Flag --from membutuhkan nilai URL database sumber.");
      }
      fromArg = next;
    } else if (arg.startsWith("--from=")) {
      fromArg = arg.slice("--from=".length);
      if (!fromArg) throw new Error("Flag --from membutuhkan nilai URL database sumber.");
    } else if (arg === "--to") {
      const next = argv[++i];
      if (!next || next.startsWith("--")) {
        throw new Error("Flag --to membutuhkan nilai URL database target.");
      }
      toArg = next;
    } else if (arg.startsWith("--to=")) {
      toArg = arg.slice("--to=".length);
      if (!toArg) throw new Error("Flag --to membutuhkan nilai URL database target.");
    } else if (arg === "--auth-token") {
      const next = argv[++i];
      if (!next || next.startsWith("--")) {
        throw new Error("Flag --auth-token membutuhkan nilai token.");
      }
      authTokenArg = next;
    } else if (arg.startsWith("--auth-token=")) {
      authTokenArg = arg.slice("--auth-token=".length);
    } else if (arg === "--batch-size") {
      const next = argv[++i];
      if (!next) {
        throw new Error("Flag --batch-size membutuhkan angka positif.");
      }
      batchSize = parsePositiveInt(next, "--batch-size");
    } else if (arg.startsWith("--batch-size=")) {
      batchSize = parsePositiveInt(arg.slice("--batch-size=".length), "--batch-size");
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }
  }

  if (shoesOnly && imagesOnly) {
    throw new Error("Flag --shoes-only dan --images-only tidak dapat digabungkan.");
  }

  const sourceUrl = (fromArg ?? env.LOCAL_DATABASE_URL ?? DEFAULT_LOCAL_DB_URL).trim();
  const targetUrl = (toArg ?? env.TURSO_SYNC_URL ?? env.TURSO_DATABASE_URL ?? "").trim();
  const rawToken = authTokenArg ?? env.TURSO_SYNC_AUTH_TOKEN ?? env.TURSO_AUTH_TOKEN;
  const targetAuthToken = rawToken && rawToken.trim() ? rawToken.trim() : undefined;

  validateSyncTargets(sourceUrl, targetUrl, allowFileTarget);

  return {
    sourceUrl,
    targetUrl,
    targetAuthToken,
    dryRun,
    batchSize,
    shoesBatchSize: batchSize ?? DEFAULT_SHOES_BATCH_SIZE,
    imagesBatchSize: batchSize ?? DEFAULT_IMAGES_BATCH_SIZE,
    shoesOnly,
    imagesOnly,
    allowFileTarget,
  };
}

function toInValue(val: unknown): InValue {
  if (val === null || val === undefined) return null;
  if (typeof val === "string" || typeof val === "number" || typeof val === "bigint") return val;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (val instanceof Uint8Array) return val;
  return String(val);
}

async function getExistingCoreTables(client: Client): Promise<Set<string>> {
  const res = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('shoes', 'shoe_images');"
  );
  return new Set(res.rows.map((r) => String(r.name)));
}

async function readTableCounts(client: Client): Promise<TableCounts> {
  const tables = await getExistingCoreTables(client);
  let shoesCount = 0;
  let shoeImagesCount = 0;

  if (tables.has("shoes")) {
    const res = await client.execute("SELECT COUNT(*) AS cnt FROM shoes;");
    shoesCount = Number(res.rows[0]?.cnt ?? 0);
  }
  if (tables.has("shoe_images")) {
    const res = await client.execute("SELECT COUNT(*) AS cnt FROM shoe_images;");
    shoeImagesCount = Number(res.rows[0]?.cnt ?? 0);
  }

  return { shoes: shoesCount, shoeImages: shoeImagesCount };
}

async function ensureTargetSchema(targetClient: Client): Promise<void> {
  await targetClient.batch(
    [
      CREATE_SHOES_TABLE_SQL,
      CREATE_SHOE_IMAGES_TABLE_SQL,
      CREATE_SHOE_IMAGES_UNIQUE_IDX_SQL,
      CREATE_SHOE_IMAGES_SHOE_IDX_SQL,
    ],
    "write"
  );

  // Evolusi skema aman bila tabel `shoes` target berasal dari versi lama yang belum memiliki seluruh 32 kolom.
  const infoRes = await targetClient.execute("PRAGMA table_info(shoes);");
  const existingCols = new Set(infoRes.rows.map((r) => String(r.name)));
  const alterStmts: InStatement[] = [];
  for (const col of SHOE_COLUMNS) {
    if (!existingCols.has(col) && col !== "id") {
      alterStmts.push(`ALTER TABLE shoes ADD COLUMN ${SHOE_COLUMN_DDL[col]};`);
    }
  }
  if (alterStmts.length > 0) {
    await targetClient.batch(alterStmts, "write");
  }
}

function buildShoesUpsertStatement(rows: Record<string, unknown>[]): InStatement {
  const colList = SHOE_COLUMNS.join(", ");
  const singleRowPlaceholders = `(${SHOE_COLUMNS.map(() => "?").join(", ")})`;
  const valuesClause = rows.map(() => singleRowPlaceholders).join(", ");
  const updateClause = SHOE_UPDATE_COLUMNS.map((col) => `${col} = excluded.${col}`).join(", ");
  const nowIso = new Date().toISOString();

  const args: InValue[] = [];
  for (const row of rows) {
    for (const col of SHOE_COLUMNS) {
      if ((col === "created_at" || col === "updated_at") && (row[col] === null || row[col] === undefined)) {
        args.push(nowIso);
      } else {
        args.push(toInValue(row[col]));
      }
    }
  }

  return {
    sql: `INSERT INTO shoes (${colList}) VALUES ${valuesClause} ON CONFLICT(id) DO UPDATE SET ${updateClause};`,
    args,
  };
}

function buildShoeImagesUpsertStatement(rows: Record<string, unknown>[]): InStatement {
  const colList = SHOE_IMAGE_COLUMNS.join(", ");
  const singleRowPlaceholders = `(${SHOE_IMAGE_COLUMNS.map(() => "?").join(", ")})`;
  const valuesClause = rows.map(() => singleRowPlaceholders).join(", ");
  const nowIso = new Date().toISOString();

  const args: InValue[] = [];
  for (const row of rows) {
    args.push(toInValue(row.shoe_id));
    args.push(toInValue(row.url));
    args.push(row.kind === null || row.kind === undefined ? "product" : toInValue(row.kind));
    args.push(row.label === null || row.label === undefined ? "" : toInValue(row.label));
    args.push(row.usable === null || row.usable === undefined ? 1 : Number(Boolean(row.usable)));
    args.push(row.source === null || row.source === undefined ? "runrepeat" : toInValue(row.source));
    args.push(row.created_at === null || row.created_at === undefined ? nowIso : toInValue(row.created_at));
  }

  return {
    sql:
      `INSERT INTO shoe_images (${colList}) VALUES ${valuesClause} ` +
      "ON CONFLICT(shoe_id, url) DO UPDATE SET " +
      "kind = excluded.kind, label = excluded.label, usable = excluded.usable, source = excluded.source;",
    args,
  };
}

function buildChunkedBatchStatements(
  batchRows: Record<string, unknown>[],
  columnsCount: number,
  buildStmt: (subChunk: Record<string, unknown>[]) => InStatement
): InStatement[] {
  const maxRowsPerStmt = Math.max(1, Math.floor(MAX_BIND_PARAMS_PER_STMT / columnsCount));
  const statements: InStatement[] = [];
  for (let i = 0; i < batchRows.length; i += maxRowsPerStmt) {
    statements.push(buildStmt(batchRows.slice(i, i + maxRowsPerStmt)));
  }
  return statements;
}

function maskUrlForLog(url: string): string {
  return url.replace(/([?&](?:authToken|token)=)[^&]+/gi, "$1***");
}

function printSummaryReport(summary: SyncSummary, opts: { shoesOnly: boolean; imagesOnly: boolean }): void {
  const scopeLabel = opts.shoesOnly
    ? "shoes saja (--shoes-only)"
    : opts.imagesOnly
    ? "shoe_images saja (--images-only)"
    : "shoes + shoe_images";

  const formatTarget = (counts: TableCounts | null) =>
    counts ? `shoes = ${counts.shoes}, shoe_images = ${counts.shoeImages}` : "tidak terjangkau";

  console.log("==========================================================");
  console.log(
    summary.dryRun
      ? "🧪 TURSO INCREMENTAL SYNC — DRY-RUN (TIDAK MENULIS KE TARGET)"
      : "🚀 TURSO INCREMENTAL SYNC — LIVE UPSERT (TANPA DROP TABLE)"
  );
  console.log("==========================================================");
  console.log(`Mode Dry-Run          : ${summary.dryRun ? "YA (--dry-run aktif)" : "TIDAK (live write)"}`);
  console.log(`Cakupan Tabel         : ${scopeLabel}`);
  console.log(`Source Local DB       : ${maskUrlForLog(summary.sourceUrl)}`);
  console.log(`Target Turso DB       : ${maskUrlForLog(summary.targetUrl)}`);
  console.log("----------------------------------------------------------");
  console.log(
    `Local Dibaca          : shoes = ${summary.localRead.shoes}, shoe_images = ${summary.localRead.shoeImages}${
      summary.sourceHasShoeImages ? "" : " (tabel shoe_images belum ada di lokal)"
    }`
  );
  console.log(`Orphan Images Dilewati: ${summary.skippedOrphanImages}`);
  console.log(`Target Sebelum Sync   : ${formatTarget(summary.targetBefore)}`);
  console.log(`Target Sesudah Sync   : ${formatTarget(summary.targetAfter)}`);
  console.log(
    `Batch ${summary.dryRun ? "Disimulasikan " : "Dieksekusi    "}  : shoes = ${summary.batchesExecuted.shoes}, shoe_images = ${summary.batchesExecuted.shoeImages}`
  );
  console.log(
    `Baris ${summary.dryRun ? "Siap Di-upsert" : "Di-upsert     "}  : shoes = ${summary.upserted.shoes}, shoe_images = ${summary.upserted.shoeImages}`
  );
  console.log("==========================================================");
}

/**
 * Jalankan sinkronisasi incremental dari database SQLite sumber ke database Turso target.
 * Hanya menjalankan query `SELECT` terhadap database sumber.
 */
export async function syncToTurso(input: SyncToTursoOptions): Promise<SyncSummary> {
  const sourceUrl = (input.sourceUrl ?? DEFAULT_LOCAL_DB_URL).trim();
  const targetUrl = input.targetUrl.trim();
  const allowFileTarget = Boolean(input.allowFileTarget);
  const dryRun = Boolean(input.dryRun);
  const shoesOnly = Boolean(input.shoesOnly);
  const imagesOnly = Boolean(input.imagesOnly);
  const silent = Boolean(input.silent);

  if (shoesOnly && imagesOnly) {
    throw new Error("Flag --shoes-only dan --images-only tidak dapat digabungkan.");
  }

  const shoesBatchSize = input.shoesBatchSize ?? input.batchSize ?? DEFAULT_SHOES_BATCH_SIZE;
  const imagesBatchSize = input.imagesBatchSize ?? input.batchSize ?? DEFAULT_IMAGES_BATCH_SIZE;
  if (!Number.isInteger(shoesBatchSize) || shoesBatchSize <= 0) {
    throw new Error(`shoesBatchSize harus bilangan bulat positif (diterima: ${shoesBatchSize}).`);
  }
  if (!Number.isInteger(imagesBatchSize) || imagesBatchSize <= 0) {
    throw new Error(`imagesBatchSize harus bilangan bulat positif (diterima: ${imagesBatchSize}).`);
  }

  validateSyncTargets(sourceUrl, targetUrl, allowFileTarget);

  const sourceClient = createClient({ url: sourceUrl });
  const targetClient = createClient({
    url: targetUrl,
    authToken: input.targetAuthToken || undefined,
  });

  try {
    // 1. Baca data sumber (READ-ONLY: hanya SELECT)
    const sourceTables = await getExistingCoreTables(sourceClient);
    if (!sourceTables.has("shoes")) {
      throw new Error(`Database sumber (${sourceUrl}) tidak memiliki tabel 'shoes'.`);
    }

    const shoesRes = await sourceClient.execute("SELECT * FROM shoes ORDER BY id;");
    const shoeRows = shoesRes.rows as unknown as Record<string, unknown>[];
    const sourceShoeIds = new Set<string>(shoeRows.map((r) => String(r.id)));

    const sourceHasShoeImages = sourceTables.has("shoe_images");
    let rawImageRows: Record<string, unknown>[] = [];
    if (sourceHasShoeImages) {
      const imgsRes = await sourceClient.execute(
        "SELECT shoe_id, url, kind, label, usable, source, created_at FROM shoe_images ORDER BY shoe_id, url;"
      );
      rawImageRows = imgsRes.rows as unknown as Record<string, unknown>[];
    }

    // Filter orphan shoe_images yang shoe_id-nya tidak ada di tabel shoes, serta dedupe (shoe_id, url)
    let skippedOrphanImages = 0;
    const dedupedImagesMap = new Map<string, Record<string, unknown>>();
    for (const img of rawImageRows) {
      const shoeId = String(img.shoe_id ?? "");
      const url = String(img.url ?? "");
      if (!shoeId || !sourceShoeIds.has(shoeId)) {
        skippedOrphanImages++;
        continue;
      }
      dedupedImagesMap.set(`${shoeId}\0${url}`, img);
    }
    let validImageRows = Array.from(dedupedImagesMap.values());

    // 2. Cek jumlah baris target sebelum sinkronisasi
    let targetBefore: TableCounts | null = null;
    let targetReachable = false;
    try {
      targetBefore = await readTableCounts(targetClient);
      targetReachable = true;
    } catch (err) {
      if (!dryRun) {
        throw err;
      }
      targetReachable = false;
      targetBefore = null;
    }

    const shoesToSync = imagesOnly ? [] : shoeRows;
    let imagesToSync = shoesOnly ? [] : validImageRows;

    // 3. Bila mode live (!dryRun), pastikan tabel & indeks ada di target lalu jalankan batch UPSERT
    let shoesBatches = 0;
    let shoeImagesBatches = 0;

    if (dryRun) {
      shoesBatches = shoesToSync.length > 0 ? Math.ceil(shoesToSync.length / shoesBatchSize) : 0;
      shoeImagesBatches = imagesToSync.length > 0 ? Math.ceil(imagesToSync.length / imagesBatchSize) : 0;
    } else {
      await ensureTargetSchema(targetClient);

      // Pada mode --images-only, pastikan shoe_id sudah ada di target.shoes agar tidak melanggar FK constraint
      if (imagesOnly && imagesToSync.length > 0) {
        const targetShoesRes = await targetClient.execute("SELECT id FROM shoes;");
        const targetShoeIds = new Set<string>(targetShoesRes.rows.map((r) => String(r.id)));
        const filteredForTarget: Record<string, unknown>[] = [];
        for (const img of imagesToSync) {
          if (targetShoeIds.has(String(img.shoe_id))) {
            filteredForTarget.push(img);
          } else {
            skippedOrphanImages++;
          }
        }
        imagesToSync = filteredForTarget;
      }

      for (let i = 0; i < shoesToSync.length; i += shoesBatchSize) {
        const batchSlice = shoesToSync.slice(i, i + shoesBatchSize);
        const stmts = buildChunkedBatchStatements(
          batchSlice,
          SHOE_COLUMNS.length,
          buildShoesUpsertStatement
        );
        await targetClient.batch(stmts, "write");
        shoesBatches++;
      }

      for (let i = 0; i < imagesToSync.length; i += imagesBatchSize) {
        const batchSlice = imagesToSync.slice(i, i + imagesBatchSize);
        const stmts = buildChunkedBatchStatements(
          batchSlice,
          SHOE_IMAGE_COLUMNS.length,
          buildShoeImagesUpsertStatement
        );
        await targetClient.batch(stmts, "write");
        shoeImagesBatches++;
      }
    }

    const targetAfter = dryRun ? targetBefore : await readTableCounts(targetClient);

    const summary: SyncSummary = {
      dryRun,
      sourceUrl,
      targetUrl,
      sourceHasShoeImages,
      targetReachable,
      localRead: {
        shoes: shoeRows.length,
        shoeImages: rawImageRows.length,
      },
      targetBefore,
      targetAfter,
      upserted: {
        shoes: shoesToSync.length,
        shoeImages: imagesToSync.length,
      },
      batchesExecuted: {
        shoes: shoesBatches,
        shoeImages: shoeImagesBatches,
      },
      skippedOrphanImages,
    };

    if (!silent) {
      printSummaryReport(summary, { shoesOnly, imagesOnly });
    }

    return summary;
  } finally {
    sourceClient.close();
    targetClient.close();
  }
}

function printCliHelp(): void {
  console.log(`Penggunaan:
  npm run db:sync -- [opsi]

Opsi:
  --dry-run             Simulasi sinkronisasi (baca jumlah baris tanpa menulis ke target)
  --batch-size <n>      Jumlah baris per batch (default: ${DEFAULT_SHOES_BATCH_SIZE} shoes, ${DEFAULT_IMAGES_BATCH_SIZE} shoe_images)
  --shoes-only          Hanya sinkronisasi tabel shoes
  --images-only         Hanya sinkronisasi tabel shoe_images
  --from <url>          URL SQLite sumber (default: LOCAL_DATABASE_URL atau ${DEFAULT_LOCAL_DB_URL})
  --to <url>            URL Turso target (default: TURSO_SYNC_URL atau TURSO_DATABASE_URL)
  --auth-token <token>  Auth token Turso target (default: TURSO_SYNC_AUTH_TOKEN atau TURSO_AUTH_TOKEN)
  --allow-file-target   Izinkan target file:* (khusus pengujian lokal)
  -h, --help            Tampilkan bantuan ini`);
}

if (typeof require !== "undefined" && require.main === module) {
  const cliArgs = process.argv.slice(2);
  if (cliArgs.includes("--help") || cliArgs.includes("-h")) {
    printCliHelp();
    process.exit(0);
  }

  try {
    const opts = parseSyncArgs(cliArgs);
    syncToTurso(opts)
      .then(() => process.exit(0))
      .catch((err: unknown) => {
        console.error("❌ Sinkronisasi Turso gagal:", err instanceof Error ? err.message : err);
        process.exit(1);
      });
  } catch (err: unknown) {
    console.error("❌ Konfigurasi sync tidak valid:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
