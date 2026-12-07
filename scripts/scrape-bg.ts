/**
 * scrape-bg.ts — Background Runner & Controller untuk Staged RunRepeat Scraper
 *
 * Memungkinkan user memicu (trigger) scraping di background secara manual,
 * memantau progres/log kapan saja, dan menghentikan proses dengan aman (checkpoint terjaga).
 *
 * Perintah:
 *   npm run scrape:bg -- discover              # Petakan seluruh katalog RunRepeat (road + trail)
 *   npm run scrape:bg -- start                 # Jalankan 1 batch (default 180 sepatu) di background
 *   npm run scrape:bg -- start --batch-size 200 --delay 3500 --concurrency 2
 *   npm run scrape:bg -- start --all           # Jalankan semua sisa antrean di background
 *   npm run scrape:bg -- retry                 # Retry item 'failed' di background
 *   npm run scrape:bg -- status                # Cek status worker + progres antrean + log terakhir
 *   npm run scrape:bg -- logs                  # Tampilkan 40 baris terakhir log terbaru
 *   npm run scrape:bg -- stop                  # Hentikan worker background secara aman (SIGTERM)
 */

import * as fs from "fs";
import * as path from "path";
import { spawn } from "child_process";
import { QUEUE_FILE, PID_FILE, LOGS_DIR, loadQueue, printStatus } from "./scrape-staged";

interface PidMeta {
  pid: number;
  command: string;
  args: string[];
  logFile: string;
  startedAt: string;
}

function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readActivePid(): PidMeta | null {
  if (!fs.existsSync(PID_FILE)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(PID_FILE, "utf-8")) as PidMeta;
    if (meta.pid && isProcessRunning(meta.pid)) {
      return meta;
    }
    // Stale PID file — bersihkan
    fs.unlinkSync(PID_FILE);
    return null;
  } catch {
    return null;
  }
}

function getLatestLogFile(): string | null {
  if (!fs.existsSync(LOGS_DIR)) return null;
  const files = fs
    .readdirSync(LOGS_DIR)
    .filter((f) => f.endsWith(".log"))
    .sort()
    .reverse();
  return files.length > 0 ? path.join(LOGS_DIR, files[0]) : null;
}

function tailLines(filePath: string, count: number): string {
  if (!fs.existsSync(filePath)) return "(file log tidak ditemukan)";
  const content = fs.readFileSync(filePath, "utf-8");
  const lines = content.trimEnd().split("\n");
  return lines.slice(-count).join("\n");
}

function timestampSlug(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes()
  )}${pad(d.getSeconds())}`;
}

function spawnDetached(stageArgs: string[], label: string): void {
  const active = readActivePid();
  if (active) {
    console.log(`⚠️  Scraper background sudah berjalan (PID ${active.pid}, sejak ${active.startedAt}).`);
    console.log(`   Log aktif: ${active.logFile}`);
    console.log(`   Gunakan 'npm run scrape:bg -- status' atau 'npm run scrape:bg -- stop'.`);
    process.exit(1);
  }

  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const logFile = path.join(LOGS_DIR, `scrape-${label}-${timestampSlug()}.log`);
  const outFd = fs.openSync(logFile, "a");

  const tsxBin = path.resolve(process.cwd(), "node_modules", ".bin", "tsx");
  const cmd = fs.existsSync(tsxBin) ? tsxBin : "npx";
  const spawnArgs = fs.existsSync(tsxBin)
    ? ["scripts/scrape-staged.ts", ...stageArgs]
    : ["tsx", "scripts/scrape-staged.ts", ...stageArgs];

  const child = spawn(cmd, spawnArgs, {
    cwd: process.cwd(),
    detached: true,
    stdio: ["ignore", outFd, outFd],
    env: process.env,
  });

  child.unref();
  fs.closeSync(outFd);

  if (!child.pid) {
    console.error("❌ Gagal menjalankan proses background.");
    process.exit(1);
  }

  const meta: PidMeta = {
    pid: child.pid,
    command: label,
    args: stageArgs,
    logFile,
    startedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
  fs.writeFileSync(PID_FILE, JSON.stringify(meta, null, 2), "utf-8");

  console.log("🚀 Scraper background berhasil dijalankan!");
  console.log(`   PID      : ${child.pid}`);
  console.log(`   Mode     : ${label} (${stageArgs.join(" ")})`);
  console.log(`   Log file : ${logFile}`);
  console.log("\nPerintah pantau:");
  console.log("   npm run scrape:status");
  console.log(`   tail -f "${logFile}"`);
  console.log("   npm run scrape:bg -- stop");
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || "status";
  const passThrough = args.slice(1);

  if (cmd === "discover") {
    spawnDetached(["discover"], "discover");
    return;
  }

  if (cmd === "start") {
    if (!fs.existsSync(QUEUE_FILE)) {
      console.log("ℹ️  Antrean belum ditemukan — worker akan otomatis menjalankan discovery dulu sebelum batch.");
    }
    spawnDetached(["run", ...passThrough], "stage");
    return;
  }

  if (cmd === "retry") {
    spawnDetached(["run", "--retry-failed", ...passThrough], "retry");
    return;
  }

  if (cmd === "stop") {
    const active = readActivePid();
    if (!active) {
      console.log("ℹ️  Tidak ada proses scraper background yang sedang berjalan.");
      return;
    }
    try {
      process.kill(active.pid, "SIGTERM");
      console.log(`🛑 Sinyal berhenti (SIGTERM) dikirim ke PID ${active.pid}.`);
      console.log("   Worker akan menyelesaikan sepatu yang sedang diproses & menyimpan checkpoint.");
    } catch (err) {
      console.error("❌ Gagal menghentikan proses:", (err as Error).message);
    }
    return;
  }

  if (cmd === "logs") {
    const active = readActivePid();
    const logFile = active?.logFile ?? getLatestLogFile();
    if (!logFile) {
      console.log("ℹ️  Belum ada file log di data/logs/.");
      return;
    }
    console.log(`📄 Log terbaru: ${logFile}\n`);
    console.log(tailLines(logFile, 40));
    console.log(`\nPantau live: tail -f "${logFile}"`);
    return;
  }

  if (cmd === "status") {
    const active = readActivePid();
    console.log("═".repeat(64));
    if (active) {
      console.log(`🟢 WORKER BACKGROUND: RUNNING (PID ${active.pid})`);
      console.log(`   Mode   : ${active.command} (${active.args.join(" ")})`);
      console.log(`   Mulai  : ${active.startedAt}`);
      console.log(`   Log    : ${active.logFile}`);
    } else {
      console.log("⚪ WORKER BACKGROUND: IDLE (tidak ada proses berjalan)");
    }
    console.log("═".repeat(64));

    const queue = loadQueue();
    if (queue) {
      printStatus(queue);
    } else {
      console.log("\nℹ️  Antrean belum dibuat. Jalankan: npm run scrape:bg -- discover");
    }

    const logFile = active?.logFile ?? getLatestLogFile();
    if (logFile) {
      console.log(`\n📄 12 baris terakhir (${path.basename(logFile)}):`);
      console.log("─".repeat(64));
      console.log(tailLines(logFile, 12));
    }
    return;
  }

  console.log(`
RunRepeat Background Scraper Controller

Perintah:
  npm run scrape:bg -- discover                          Petakan seluruh katalog RunRepeat di background
  npm run scrape:bg -- start [--batch-size 180]          Jalankan 1 batch di background
  npm run scrape:bg -- start --all                       Jalankan semua sisa antrean di background
  npm run scrape:bg -- retry                             Retry item 'failed' di background
  npm run scrape:bg -- status                            Cek status worker + progres antrean
  npm run scrape:bg -- logs                              Lihat 40 baris log terakhir
  npm run scrape:bg -- stop                              Hentikan worker secara aman
`);
}

main();
