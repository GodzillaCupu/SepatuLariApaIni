/**
 * backup-turso-prod.ts — Buat backup SQL penuh (READ-ONLY) dari Turso Cloud Production
 * ke `data/turso-prod-backup-YYYYMMDD-HHMMSS.sql` dan `data/turso-prod-backup.sql`
 * sebelum menjalankan `npm run db:sync`.
 */
import * as fs from "fs";
import * as path from "path";
import { createClient } from "@libsql/client";

try {
  process.loadEnvFile(".env");
} catch {}
try {
  process.loadEnvFile(".env.local");
} catch {}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
  if (typeof val === "bigint") return val.toString();
  if (typeof val === "boolean") return val ? "1" : "0";
  if (val instanceof Uint8Array) return `X'${Buffer.from(val).toString("hex")}'`;
  return `'${String(val).replace(/'/g, "''")}'`;
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function main() {
  const url = (process.env.TURSO_SYNC_URL || process.env.TURSO_DATABASE_URL || "").trim();
  const authToken = (process.env.TURSO_SYNC_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN || "").trim() || undefined;
  if (!/^libsql:\/\//i.test(url) && !/^https:\/\//i.test(url)) {
    throw new Error(`Target backup harus Turso remote (libsql:// atau https://), diterima: "${url}"`);
  }

  const client = createClient({ url, authToken });
  try {
    const tblRes = await client.execute(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream_%' AND name NOT LIKE 'libsql_%' ORDER BY CASE name WHEN 'shoes' THEN 0 WHEN 'shoe_images' THEN 1 ELSE 2 END, name;"
    );
    const lines: string[] = ["PRAGMA foreign_keys=OFF;", "BEGIN TRANSACTION;"];
    const counts: Record<string, number> = {};

    for (const row of tblRes.rows) {
      const tbl = String(row.name);
      const createSql = String(row.sql ?? "");
      if (createSql) lines.push(`${createSql};`);

      const dataRes = await client.execute(`SELECT * FROM \`${tbl}\`;`);
      counts[tbl] = dataRes.rows.length;
      const cols = dataRes.columns;
      if (cols.length > 0) {
        const colList = cols.map((c) => `\`${c}\``).join(", ");
        for (const r of dataRes.rows) {
          const vals = cols.map((c) => sqlLiteral((r as Record<string, unknown>)[c])).join(", ");
          lines.push(`INSERT INTO \`${tbl}\` (${colList}) VALUES (${vals});`);
        }
      }

      const idxRes = await client.execute({
        sql: "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name;",
        args: [tbl],
      });
      for (const idx of idxRes.rows) {
        if (idx.sql) lines.push(`${String(idx.sql)};`);
      }
    }

    lines.push("COMMIT;", "PRAGMA foreign_keys=ON;");
    const sqlText = lines.join("\n") + "\n";

    const dataDir = path.resolve(process.cwd(), "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const stampedFile = path.join(dataDir, `turso-prod-backup-${stamp()}.sql`);
    const latestFile = path.join(dataDir, "turso-prod-backup.sql");
    fs.writeFileSync(stampedFile, sqlText, "utf8");
    fs.writeFileSync(latestFile, sqlText, "utf8");

    console.log(`✅ Backup Turso Production selesai (READ-ONLY):`);
    console.log(`   URL    : ${url}`);
    console.log(`   File   : data/${path.basename(stampedFile)} (${(Buffer.byteLength(sqlText) / 1024).toFixed(1)} KB)`);
    console.log(`   Alias  : data/turso-prod-backup.sql`);
    console.log(`   Tabel  : ${JSON.stringify(counts)}`);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("❌ Backup Turso Production gagal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
