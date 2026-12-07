/**
 * scrape-staged.ts — Resumable, Checkpointed, Staged RunRepeat Scraper
 *
 * Dirancang untuk scraping bertahap (staged) seluruh katalog sepatu lari RunRepeat
 * (Road + Trail) tanpa kehilangan progres jika terhenti, serta dilengkapi:
 *   - Discovery multi-halaman otomatis (running-shoes + trail-running-shoes)
 *   - Skip otomatis URL yang sudah tersimpan di database
 *   - Checkpoint atomik per sepatu (data/scrape-queue.json)
 *   - Jitter delay adaptif + Circuit Breaker anti-blokir (429/403/503)
 *   - Graceful shutdown (SIGINT / SIGTERM)
 *
 * Pemakaian langsung (foreground):
 *   npx tsx scripts/scrape-staged.ts discover
 *   npx tsx scripts/scrape-staged.ts run --batch-size 180 --delay 3500 --concurrency 2
 *   npx tsx scripts/scrape-staged.ts run --retry-failed
 *   npx tsx scripts/scrape-staged.ts status
 *   npx tsx scripts/scrape-staged.ts reset-failed
 *
 * Untuk menjalankan di background (disarankan): gunakan `npm run scrape:bg -- start`.
 */

import * as fs from "fs";
import * as path from "path";
import * as cheerio from "cheerio";
import { createClient } from "@libsql/client";
import { scrapeRunRepeatShoe, NeedsReviewError } from "./scrape-runrepeat";

try {
  process.loadEnvFile(".env");
} catch {}
try {
  process.loadEnvFile(".env.local");
} catch {}

// ─────────────────────────────────────────────
// Paths & Constants
// ─────────────────────────────────────────────

const APP_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(APP_ROOT, "data");
export const QUEUE_FILE = path.join(DATA_DIR, "scrape-queue.json");
export const PID_FILE = path.join(DATA_DIR, "scrape-bg.pid");
export const LOGS_DIR = path.join(DATA_DIR, "logs");

const CATALOG_SOURCES = [
  { name: "running-shoes", baseUrl: "https://runrepeat.com/catalog/running-shoes" },
  { name: "trail-running-shoes", baseUrl: "https://runrepeat.com/catalog/trail-running-shoes" },
];

const IGNORED_PREFIXES = [
  "catalog",
  "guides",
  "guide",
  "ranking",
  "rankings",
  "best",
  "compare",
  "deals",
  "reviews",
  "about",
  "contact",
  "privacy",
  "terms",
  "newsletter",
  "brand",
  "brands",
  "uk",
  "ca",
  "au",
  "de",
  "fr",
  "es",
  "it",
  "jp",
  "nl",
  "se",
  "no",
  "dk",
  "fi",
  "pl",
  "br",
  "mx",
];

const IGNORED_EXACT_SLUGS = new Set([
  "footwear-testing-services",
  "media-enquiries",
  "shoe-pipeline",
  "size-charts",
  "testing-methodology",
  "legal-disclaimer",
  "cookies-policy",
  "cookie-policy",
  "affiliate-disclosure",
  "editorial-guidelines",
  "how-we-test",
  "our-team",
  "write-for-us",
  "press-kit",
]);

// Gunakan User-Agent identik dengan scrape-runrepeat.ts agar tidak memicu WAF mismatch
const DEFAULT_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type QueueItemStatus =
  | "pending"
  | "already_in_db"
  | "success"
  | "needs_review"
  | "failed";

export interface QueueItem {
  url: string;
  source: string;
  status: QueueItemStatus;
  shoe?: string;
  attempts: number;
  lastError?: string;
  updatedAt: string;
}

export interface ScrapeQueueFile {
  version: 1;
  createdAt: string;
  lastDiscoveredAt: string | null;
  lastRunAt: string | null;
  targetDeadline: string;
  items: QueueItem[];
}

// ─────────────────────────────────────────────
// Queue Persistence (Atomic)
// ─────────────────────────────────────────────

export function loadQueue(): ScrapeQueueFile | null {
  if (!fs.existsSync(QUEUE_FILE)) return null;
  const raw = fs.readFileSync(QUEUE_FILE, "utf-8");
  return JSON.parse(raw) as ScrapeQueueFile;
}

export function saveQueue(queue: ScrapeQueueFile): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${QUEUE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(queue, null, 2), "utf-8");
  fs.renameSync(tmpFile, QUEUE_FILE);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function jitterDelay(baseMs: number): number {
  if (baseMs <= 0) return 0;
  const factor = 0.75 + Math.random() * 0.5; // ±25%
  return Math.round(baseMs * factor);
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  return `${min}m ${remSec}s`;
}

function isBlockError(msg: string): boolean {
  return /\b(429|403|503)\b|too many requests|cloudflare|access denied/i.test(msg);
}

// ─────────────────────────────────────────────
// DB Helper — Load Existing Source URLs
// ─────────────────────────────────────────────

async function getExistingDbUrls(): Promise<Set<string>> {
  const dbUrl = process.env.TURSO_DATABASE_URL || "file:./data/shoes.db";
  const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
  const client = createClient({ url: dbUrl, authToken });
  const urls = new Set<string>();
  try {
    const res = await client.execute("SELECT source_url FROM shoes");
    for (const row of res.rows) {
      if (row.source_url) {
        urls.add(String(row.source_url).split("#")[0].split("?")[0].replace(/\/$/, ""));
      }
    }
  } catch (err) {
    console.warn(`[DB] ⚠️ Tidak bisa membaca source_url existing (${dbUrl}):`, (err as Error).message);
  }
  return urls;
}

// ─────────────────────────────────────────────
// Catalog Discovery (All Pages)
// ─────────────────────────────────────────────

async function fetchPageHtml(url: string): Promise<string> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) return await res.text();
      if (res.status === 404) throw new Error(`HTTP 404: ${url}`);
      lastErr = new Error(`HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < 3) await sleep(2000 * attempt);
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function extractShoeUrlsFromCatalogHtml(html: string): { urls: string[]; maxPage: number } {
  const $ = cheerio.load(html);
  const found = new Set<string>();

  $("a").each((_, el) => {
    let href = $(el).attr("href");
    if (!href) return;
    if (href.startsWith("/")) {
      href = `https://runrepeat.com${href}`;
    }
    const clean = href.split("#")[0].split("?")[0].replace(/\/$/, "");
    const match = clean.match(/^https:\/\/runrepeat\.com\/([a-z0-9]+(?:-[a-z0-9]+)+)$/i);
    if (!match) return;

    const slug = match[1].toLowerCase();
    if (IGNORED_EXACT_SLUGS.has(slug)) return;
    if (IGNORED_PREFIXES.some((p) => slug === p || slug.startsWith(`${p}-`))) return;

    found.add(clean);
  });

  const pageSet = new Set<number>();
  const pageRegex = /page=(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = pageRegex.exec(html)) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) pageSet.add(n);
  }
  const pageNums = Array.from(pageSet).sort((a, b) => a - b);

  return {
    urls: Array.from(found),
    maxPage: pageNums.length > 0 ? pageNums[pageNums.length - 1] : 1,
  };
}

export async function runDiscover(): Promise<ScrapeQueueFile> {
  console.log("═".repeat(64));
  console.log("🔎 [Discover] Memulai pemetaan katalog penuh RunRepeat (Road + Trail)");
  console.log("═".repeat(64));

  const existingQueue = loadQueue();
  const itemMap = new Map<string, QueueItem>();
  if (existingQueue) {
    for (const item of existingQueue.items) {
      itemMap.set(item.url, item);
    }
  }

  const dbUrls = await getExistingDbUrls();
  console.log(`[Discover] 📦 Sepatu sudah ada di DB lokal/aktif: ${dbUrls.size}`);

  let newlyDiscovered = 0;

  for (const catalog of CATALOG_SOURCES) {
    console.log(`\n[Discover] 🌐 Katalog: ${catalog.baseUrl}`);
    const firstHtml = await fetchPageHtml(catalog.baseUrl);
    const firstParsed = extractShoeUrlsFromCatalogHtml(firstHtml);
    const maxPage = firstParsed.maxPage;
    console.log(`[Discover]    Total halaman terdeteksi: ${maxPage}`);

    const registerUrls = (urls: string[]) => {
      const now = new Date().toISOString();
      for (const url of urls) {
        const prev = itemMap.get(url);
        if (prev) {
          if (prev.status === "pending" && dbUrls.has(url)) {
            prev.status = "already_in_db";
            prev.updatedAt = now;
          }
          continue;
        }
        itemMap.set(url, {
          url,
          source: catalog.name,
          status: dbUrls.has(url) ? "already_in_db" : "pending",
          attempts: 0,
          updatedAt: now,
        });
        newlyDiscovered++;
      }
    };

    registerUrls(firstParsed.urls);
    console.log(`[Discover]    Halaman 1/${maxPage} → ${firstParsed.urls.length} link`);

    for (let page = 2; page <= maxPage; page++) {
      await sleep(jitterDelay(1200));
      const pageUrl = `${catalog.baseUrl}?page=${page}`;
      try {
        const html = await fetchPageHtml(pageUrl);
        const parsed = extractShoeUrlsFromCatalogHtml(html);
        registerUrls(parsed.urls);
        if (page % 5 === 0 || page === maxPage) {
          console.log(`[Discover]    Halaman ${page}/${maxPage} → total unik sejauh ini: ${itemMap.size}`);
        }
      } catch (err) {
        console.warn(`[Discover] ⚠️ Gagal memuat halaman ${page}: ${(err as Error).message}`);
      }
    }
  }

  const now = new Date().toISOString();
  const queue: ScrapeQueueFile = {
    version: 1,
    createdAt: existingQueue?.createdAt ?? now,
    lastDiscoveredAt: now,
    lastRunAt: existingQueue?.lastRunAt ?? null,
    targetDeadline: existingQueue?.targetDeadline ?? "2026-12-11",
    items: Array.from(itemMap.values()),
  };

  saveQueue(queue);
  console.log(`\n[Discover] ✅ Selesai! URL baru ditambahkan: ${newlyDiscovered}`);
  printStatus(queue);
  return queue;
}

// ─────────────────────────────────────────────
// Status Summary
// ─────────────────────────────────────────────

export function getQueueStats(queue: ScrapeQueueFile) {
  const counts = {
    total: queue.items.length,
    already_in_db: 0,
    success: 0,
    pending: 0,
    failed: 0,
    needs_review: 0,
  };
  for (const item of queue.items) {
    counts[item.status]++;
  }
  const done = counts.already_in_db + counts.success;
  const pct = counts.total > 0 ? ((done / counts.total) * 100).toFixed(1) : "0.0";
  return { ...counts, done, pct };
}

export function printStatus(queue: ScrapeQueueFile): void {
  const s = getQueueStats(queue);
  const remaining = s.pending + s.failed;
  const recommendedBatch = 180;
  const batchesLeft = Math.ceil(remaining / recommendedBatch);

  console.log("\n" + "─".repeat(64));
  console.log("📊 STATUS ANTREAN SCRAPER RUNREPEAT");
  console.log("─".repeat(64));
  console.log(`   Total katalog unik  : ${s.total}`);
  console.log(`   ✅ Sudah di DB awal : ${s.already_in_db}`);
  console.log(`   ✅ Sukses di-scrape : ${s.success}`);
  console.log(`   ⏳ Pending (sisa)   : ${s.pending}`);
  console.log(`   ⚠️  Needs review     : ${s.needs_review}`);
  console.log(`   ❌ Failed (retry)   : ${s.failed}`);
  console.log(`   📈 Progres selesai  : ${s.done}/${s.total} (${s.pct}%)`);
  console.log(`   🎯 Target selesai   : Jumat, ${queue.targetDeadline}`);
  if (remaining > 0) {
    console.log(
      `   🗓️  Estimasi tahap   : ~${batchesLeft} batch lagi (@${recommendedBatch} sepatu/batch, ~7-10 menit/batch)`
    );
  } else {
    console.log("   🎉 Semua URL pending/failed sudah habis diproses!");
  }
  console.log("─".repeat(64));
}

// ─────────────────────────────────────────────
// Staged Batch Runner
// ─────────────────────────────────────────────

interface RunOptions {
  batchSize: number;
  delayMs: number;
  concurrency: number;
  dryRun: boolean;
  retryFailed: boolean;
  runAll: boolean;
}

async function runStage(opts: RunOptions): Promise<void> {
  let queue = loadQueue();
  if (!queue) {
    console.log("[Stage] Queue belum ada, menjalankan discovery otomatis dulu...");
    queue = await runDiscover();
  }

  if (!opts.dryRun) {
    const dbUrls = await getExistingDbUrls();
    let synced = 0;
    for (const item of queue.items) {
      if (item.status === "pending" && dbUrls.has(item.url)) {
        item.status = "already_in_db";
        item.updatedAt = new Date().toISOString();
        synced++;
      }
    }
    if (synced > 0) {
      console.log(`[Stage] 🔄 Sinkronisasi DB: ${synced} item pending ditandai already_in_db.`);
      saveQueue(queue);
    }
  }

  const targetStatuses: QueueItemStatus[] = opts.retryFailed ? ["failed"] : ["pending"];
  const candidates = queue.items.filter((i) => targetStatuses.includes(i.status));
  const batch = opts.runAll ? candidates : candidates.slice(0, opts.batchSize);

  if (batch.length === 0) {
    console.log(
      opts.retryFailed
        ? "[Stage] ✅ Tidak ada item 'failed' untuk di-retry."
        : "[Stage] 🎉 Tidak ada item 'pending' tersisa!"
    );
    printStatus(queue);
    return;
  }

  console.log("═".repeat(64));
  console.log(`🚀 [Stage] Memulai Batch Scraping: ${batch.length} sepatu (dari ${candidates.length} tersedia)`);
  console.log(
    `   Concurrency: ${opts.concurrency} | Delay: ${formatDuration(opts.delayMs)} (±25% jitter)${
      opts.dryRun ? " | MODE: DRY-RUN" : ""
    }`
  );
  console.log("═".repeat(64));

  let stopRequested = false;
  let circuitTripped = false;
  let consecutiveBlocks = 0;
  let nextIndex = 0;
  let batchSuccess = 0;
  let batchReview = 0;
  let batchFailed = 0;
  const startTime = Date.now();

  const handleShutdown = (signal: string) => {
    if (!stopRequested) {
      console.log(`\n[Stage] 🛑 Menerima sinyal ${signal}. Menyelesaikan request aktif & menyimpan checkpoint...`);
      stopRequested = true;
    }
  };
  process.on("SIGINT", () => handleShutdown("SIGINT"));
  process.on("SIGTERM", () => handleShutdown("SIGTERM"));

  async function worker(workerId: number) {
    while (!stopRequested && !circuitTripped) {
      const idx = nextIndex++;
      if (idx >= batch.length) break;

      const item = batch[idx];
      if (idx > 0 && opts.delayMs > 0) {
        await sleep(jitterDelay(opts.delayMs));
      }
      if (stopRequested || circuitTripped) break;

      const label = `[${idx + 1}/${batch.length}][W${workerId}]`;
      const t0 = Date.now();
      item.attempts += 1;

      try {
        const result = await scrapeRunRepeatShoe({
          url: item.url,
          dryRun: opts.dryRun,
        });
        consecutiveBlocks = 0;
        item.shoe = `${result.brand} ${result.model}`;
        item.lastError = undefined;
        item.updatedAt = new Date().toISOString();
        if (!opts.dryRun) {
          item.status = "success";
        }
        batchSuccess++;
        console.log(
          `${label} ✅ ${item.shoe} [${result.category}] (${formatDuration(Date.now() - t0)})`
        );
      } catch (err) {
        const elapsed = Date.now() - t0;
        item.updatedAt = new Date().toISOString();
        if (err instanceof NeedsReviewError) {
          consecutiveBlocks = 0;
          item.lastError = err.reasons.join("; ");
          if (!opts.dryRun) item.status = "needs_review";
          batchReview++;
          console.warn(`${label} ⚠️  needs_review: ${item.url} → ${item.lastError} (${formatDuration(elapsed)})`);
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          item.lastError = msg;
          if (!opts.dryRun) item.status = "failed";
          batchFailed++;
          console.error(`${label} ❌ failed: ${item.url} → ${msg} (${formatDuration(elapsed)})`);

          if (isBlockError(msg)) {
            consecutiveBlocks++;
            const backoffMs = Math.min(60_000, 15_000 * consecutiveBlocks);
            console.warn(
              `${label} 🛡️  Terdeteksi rate-limit/block (${consecutiveBlocks}/3). Backoff ${formatDuration(backoffMs)}...`
            );
            if (consecutiveBlocks >= 3) {
              console.error("[Stage] 🚨 Circuit breaker aktif (3x block berturut-turut). Batch dijeda dengan aman.");
              circuitTripped = true;
              break;
            }
            await sleep(backoffMs);
          } else {
            consecutiveBlocks = 0;
          }
        }
      }

      if (!opts.dryRun) {
        queue!.lastRunAt = new Date().toISOString();
        saveQueue(queue!);
      }
    }
  }

  const workerCount = Math.min(opts.concurrency, batch.length);
  await Promise.all(Array.from({ length: workerCount }, (_, i) => worker(i + 1)));

  if (!opts.dryRun) {
    queue.lastRunAt = new Date().toISOString();
    saveQueue(queue);
  }

  const elapsedTotal = Date.now() - startTime;
  console.log("\n" + "═".repeat(64));
  console.log(
    `🏁 [Stage] Batch selesai dalam ${formatDuration(elapsedTotal)}${
      stopRequested ? " (dihentikan pengguna)" : circuitTripped ? " (dijeda oleh circuit breaker)" : ""
    }`
  );
  console.log(`   ✅ Berhasil     : ${batchSuccess}`);
  console.log(`   ⚠️  Needs review : ${batchReview}`);
  console.log(`   ❌ Gagal        : ${batchFailed}`);
  console.log("═".repeat(64));

  printStatus(queue);
}

// ─────────────────────────────────────────────
// CLI Entrypoint
// ─────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || "status";

  const getNum = (flag: string, def: number) => {
    const i = args.indexOf(flag);
    if (i !== -1 && args[i + 1]) {
      const n = parseInt(args[i + 1], 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return def;
  };

  if (cmd === "discover") {
    await runDiscover();
    return;
  }

  if (cmd === "status") {
    const queue = loadQueue();
    if (!queue) {
      console.log("ℹ️  Antrean belum dibuat. Jalankan: npm run scrape:discover");
      return;
    }
    printStatus(queue);
    return;
  }

  if (cmd === "reset-failed") {
    const queue = loadQueue();
    if (!queue) {
      console.log("ℹ️  Antrean belum dibuat.");
      return;
    }
    let count = 0;
    for (const item of queue.items) {
      if (item.status === "failed") {
        item.status = "pending";
        count++;
      }
    }
    saveQueue(queue);
    console.log(`🔄 ${count} item 'failed' dikembalikan ke 'pending'.`);
    printStatus(queue);
    return;
  }

  if (cmd === "run") {
    await runStage({
      batchSize: getNum("--batch-size", 180),
      delayMs: getNum("--delay", 3500),
      concurrency: getNum("--concurrency", 2),
      dryRun: args.includes("--dry-run"),
      retryFailed: args.includes("--retry-failed"),
      runAll: args.includes("--all"),
    });
    return;
  }

  console.log(`
Pemakaian:
  npx tsx scripts/scrape-staged.ts discover
  npx tsx scripts/scrape-staged.ts run [--batch-size 180] [--delay 3500] [--concurrency 2] [--dry-run] [--retry-failed] [--all]
  npx tsx scripts/scrape-staged.ts status
  npx tsx scripts/scrape-staged.ts reset-failed
`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error("[Fatal Error]", err);
    process.exit(1);
  });
}
