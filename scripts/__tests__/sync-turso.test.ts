import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { eq } from "drizzle-orm";
import { shoes, shoeImages, type NewShoeRecord } from "../../src/db/schema";
import {
  parseSyncArgs,
  syncToTurso,
  DEFAULT_LOCAL_DB_URL,
  DEFAULT_SHOES_BATCH_SIZE,
  DEFAULT_IMAGES_BATCH_SIZE,
} from "../sync-turso";

const CREATE_SHOES_DDL = `
  CREATE TABLE shoes (
    id TEXT PRIMARY KEY NOT NULL,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    release_year INTEGER NOT NULL,
    category TEXT NOT NULL,
    sub_category TEXT,
    terrain TEXT,
    primary_use TEXT NOT NULL,
    secondary_use TEXT,
    target_pace_range TEXT NOT NULL,
    runner_type TEXT NOT NULL DEFAULT 'Neutral',
    surface TEXT NOT NULL DEFAULT 'Road',
    weight_grams REAL NOT NULL,
    drop_mm REAL NOT NULL,
    heel_stack_mm REAL NOT NULL,
    forefoot_stack_mm REAL NOT NULL,
    foam_type TEXT NOT NULL,
    plate_type TEXT NOT NULL DEFAULT 'None',
    cushion_feel TEXT NOT NULL DEFAULT 'Balanced',
    sizing TEXT NOT NULL DEFAULT 'unknown',
    length_fit TEXT NOT NULL DEFAULT 'unknown',
    width_fit TEXT NOT NULL DEFAULT 'unknown',
    fit_votes INTEGER,
    breathability TEXT NOT NULL DEFAULT 'unknown',
    upper_material TEXT,
    verdict_summary TEXT NOT NULL,
    pros TEXT NOT NULL,
    cons TEXT NOT NULL,
    image_url TEXT,
    source_url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const CREATE_SHOE_IMAGES_DDL = `
  CREATE TABLE shoe_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    shoe_id TEXT NOT NULL,
    url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'product',
    label TEXT NOT NULL DEFAULT '',
    usable INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'runrepeat',
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX shoe_images_shoe_url_uq ON shoe_images (shoe_id, url);
  CREATE INDEX shoe_images_shoe_idx ON shoe_images (shoe_id);
`;

function makeSampleShoe(overrides: Partial<NewShoeRecord> & { id: string }): NewShoeRecord {
  return {
    id: overrides.id,
    brand: overrides.brand ?? "ASICS",
    model: overrides.model ?? "Novablast 4",
    releaseYear: overrides.releaseYear ?? 2024,
    category: overrides.category ?? "daily-trainer",
    subCategory: overrides.subCategory ?? null,
    terrain: overrides.terrain ?? "road",
    primaryUse: overrides.primaryUse ?? "Daily easy & steady runs",
    secondaryUse: overrides.secondaryUse ?? "Long run",
    targetPaceRange: overrides.targetPaceRange ?? "5:00 - 6:30 min/km",
    runnerType: overrides.runnerType ?? "Neutral",
    surface: overrides.surface ?? "Road",
    weightGrams: overrides.weightGrams ?? 260,
    dropMm: overrides.dropMm ?? 8,
    heelStackMm: overrides.heelStackMm ?? 41.5,
    forefootStackMm: overrides.forefootStackMm ?? 33.5,
    foamType: overrides.foamType ?? "FF Blast+ Eco",
    plateType: overrides.plateType ?? "None",
    cushionFeel: overrides.cushionFeel ?? "Balanced",
    sizing: overrides.sizing ?? "true_to_size",
    lengthFit: overrides.lengthFit ?? "true_to_size",
    widthFit: overrides.widthFit ?? "medium",
    fitVotes: overrides.fitVotes ?? 42,
    breathability: overrides.breathability ?? "moderate",
    upperMaterial: overrides.upperMaterial ?? "Engineered woven",
    verdictSummary: overrides.verdictSummary ?? "Versatile bouncy daily trainer.",
    pros: overrides.pros ?? JSON.stringify(["bouncy", "durable"]),
    cons: overrides.cons ?? JSON.stringify(["warm in summer"]),
    imageUrl: overrides.imageUrl ?? "https://cdn.runrepeat.com/novablast-4.jpg",
    sourceUrl: overrides.sourceUrl ?? "https://runrepeat.com/asics-novablast-4",
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("parseSyncArgs", () => {
  it("membaca flag --dry-run, --batch-size, --shoes-only, dan env Turso", () => {
    const opts = parseSyncArgs(["--dry-run", "--batch-size", "15", "--shoes-only"], {
      NODE_ENV: "test",
      TURSO_SYNC_URL: "libsql://lariyuk-prod.turso.io",
      TURSO_SYNC_AUTH_TOKEN: "secret-token-123",
    });

    expect(opts.sourceUrl).toBe(DEFAULT_LOCAL_DB_URL);
    expect(opts.targetUrl).toBe("libsql://lariyuk-prod.turso.io");
    expect(opts.targetAuthToken).toBe("secret-token-123");
    expect(opts.dryRun).toBe(true);
    expect(opts.shoesBatchSize).toBe(15);
    expect(opts.imagesBatchSize).toBe(15);
    expect(opts.shoesOnly).toBe(true);
    expect(opts.imagesOnly).toBe(false);
  });

  it("memakai ukuran batch default saat --batch-size tidak diberikan", () => {
    const opts = parseSyncArgs(["--to", "https://lariyuk-prod.turso.io"], {
      NODE_ENV: "test",
      LOCAL_DATABASE_URL: "file:/tmp/custom-local.db",
      TURSO_AUTH_TOKEN: "fallback-token",
    });

    expect(opts.sourceUrl).toBe("file:/tmp/custom-local.db");
    expect(opts.targetUrl).toBe("https://lariyuk-prod.turso.io");
    expect(opts.targetAuthToken).toBe("fallback-token");
    expect(opts.shoesBatchSize).toBe(DEFAULT_SHOES_BATCH_SIZE);
    expect(opts.imagesBatchSize).toBe(DEFAULT_IMAGES_BATCH_SIZE);
  });

  it("menolak self-sync ke file lokal yang sama meskipun --allow-file-target aktif", () => {
    expect(() =>
      parseSyncArgs(["--allow-file-target"], {
        NODE_ENV: "test",
        TURSO_DATABASE_URL: "file:./data/shoes.db",
      })
    ).toThrow(/self-sync/i);

    expect(() =>
      parseSyncArgs(
        ["--from", "file:/tmp/same.db", "--to", "file:/tmp/same.db", "--allow-file-target"],
        { NODE_ENV: "test" }
      )
    ).toThrow(/self-sync/i);
  });

  it("menolak target file:* tanpa flag --allow-file-target", () => {
    expect(() =>
      parseSyncArgs(["--from", "file:/tmp/src.db", "--to", "file:/tmp/dst.db"], {
        NODE_ENV: "test",
      })
    ).toThrow(/libsql:\/\/ atau https:\/\//i);
  });

  it("menolak kombinasi --shoes-only dan --images-only", () => {
    expect(() =>
      parseSyncArgs(["--shoes-only", "--images-only", "--to", "libsql://prod.turso.io"], {
        NODE_ENV: "test",
      })
    ).toThrow(/tidak dapat digabungkan/i);
  });
});

describe("syncToTurso (temp SQLite databases di os.tmpdir)", () => {
  let tmpDir: string;
  let sourceUrl: string;
  let targetUrl: string;
  const openClients: Client[] = [];

  function openClient(url: string): Client {
    const c = createClient({ url });
    openClients.push(c);
    return c;
  }

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sepatulari-sync-test-"));
    sourceUrl = `file:${path.join(tmpDir, "source.db")}`;
    targetUrl = `file:${path.join(tmpDir, "target.db")}`;
  });

  afterEach(() => {
    for (const c of openClients.splice(0)) {
      c.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("melakukan incremental upsert shoes + shoe_images, menyaring orphan images, dan mempertahankan baris khusus target", async () => {
    // Siapkan source DB
    const srcClient = openClient(sourceUrl);
    await srcClient.executeMultiple(CREATE_SHOES_DDL + CREATE_SHOE_IMAGES_DDL);
    const srcDb = drizzle(srcClient);

    await srcDb.insert(shoes).values([
      makeSampleShoe({
        id: "asics-novablast-4",
        weightGrams: 262, // diperbarui dibanding target
        verdictSummary: "Updated lab verdict from local SQLite.",
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-03-15T12:00:00.000Z",
      }),
      makeSampleShoe({
        id: "hoka-mach-6",
        brand: "Hoka",
        model: "Mach 6",
        weightGrams: 232,
        createdAt: "2026-03-10T00:00:00.000Z",
        updatedAt: "2026-03-10T00:00:00.000Z",
      }),
    ]);

    // 2 gambar valid + 1 gambar orphan (shoe_id tidak ada di shoes)
    await srcClient.batch(
      [
        {
          sql: "INSERT INTO shoe_images (shoe_id, url, kind, label, usable, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?);",
          args: [
            "asics-novablast-4",
            "https://cdn.runrepeat.com/nb4-main.jpg",
            "product",
            "primary-updated",
            1,
            "runrepeat",
            "2026-03-15T00:00:00.000Z",
          ],
        },
        {
          sql: "INSERT INTO shoe_images (shoe_id, url, kind, label, usable, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?);",
          args: [
            "hoka-mach-6",
            "https://cdn.runrepeat.com/mach6-smoke.jpg",
            "lab",
            "breathability-smoke-test",
            0,
            "runrepeat",
            "2026-03-15T00:00:00.000Z",
          ],
        },
        {
          sql: "INSERT INTO shoe_images (shoe_id, url, kind, label, usable, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?);",
          args: [
            "missing-orphan-shoe",
            "https://cdn.runrepeat.com/orphan.jpg",
            "product",
            "orphan",
            1,
            "runrepeat",
            "2026-03-15T00:00:00.000Z",
          ],
        },
      ],
      "write"
    );

    // Siapkan target DB dengan 1 baris lama yang akan di-update + 1 baris target-only yang harus bertahan
    const dstClient = openClient(targetUrl);
    await dstClient.executeMultiple(CREATE_SHOES_DDL + CREATE_SHOE_IMAGES_DDL);
    const dstDb = drizzle(dstClient);

    await dstDb.insert(shoes).values([
      makeSampleShoe({
        id: "asics-novablast-4",
        weightGrams: 255,
        verdictSummary: "Old target verdict.",
        createdAt: "2025-11-20T08:00:00.000Z", // created_at asli target harus tetap terjaga
        updatedAt: "2025-11-20T08:00:00.000Z",
      }),
      makeSampleShoe({
        id: "target-only-shoe",
        brand: "Nike",
        model: "Pegasus 41",
        createdAt: "2025-10-01T00:00:00.000Z",
        updatedAt: "2025-10-01T00:00:00.000Z",
      }),
    ]);

    await dstDb.insert(shoeImages).values([
      {
        shoeId: "asics-novablast-4",
        url: "https://cdn.runrepeat.com/nb4-main.jpg",
        kind: "detail",
        label: "old-label",
        usable: false,
        source: "legacy",
        createdAt: "2025-11-20T08:00:00.000Z",
      },
      {
        shoeId: "target-only-shoe",
        url: "https://cdn.runrepeat.com/peg41.jpg",
        kind: "product",
        label: "primary",
        usable: true,
        source: "runrepeat",
        createdAt: "2025-10-01T00:00:00.000Z",
      },
    ]);

    const summary = await syncToTurso({
      sourceUrl,
      targetUrl,
      allowFileTarget: true,
      batchSize: 1,
      silent: true,
    });

    expect(summary.dryRun).toBe(false);
    expect(summary.localRead).toEqual({ shoes: 2, shoeImages: 3 });
    expect(summary.skippedOrphanImages).toBe(1);
    expect(summary.targetBefore).toEqual({ shoes: 2, shoeImages: 2 });
    expect(summary.targetAfter).toEqual({ shoes: 3, shoeImages: 3 });
    expect(summary.batchesExecuted).toEqual({ shoes: 2, shoeImages: 2 });

    // Verifikasi isi tabel target: update masuk, created_at lama bertahan, baris target-only tidak terhapus
    const [updatedNb4] = await dstDb.select().from(shoes).where(eq(shoes.id, "asics-novablast-4"));
    expect(updatedNb4.weightGrams).toBe(262);
    expect(updatedNb4.verdictSummary).toBe("Updated lab verdict from local SQLite.");
    expect(updatedNb4.createdAt).toBe("2025-11-20T08:00:00.000Z");
    expect(updatedNb4.updatedAt).toBe("2026-03-15T12:00:00.000Z");

    const [preservedTargetOnly] = await dstDb
      .select()
      .from(shoes)
      .where(eq(shoes.id, "target-only-shoe"));
    expect(preservedTargetOnly?.model).toBe("Pegasus 41");

    const allTargetImages = await dstDb.select().from(shoeImages);
    expect(allTargetImages).toHaveLength(3);

    const updatedNb4Img = allTargetImages.find(
      (img) => img.shoeId === "asics-novablast-4" && img.url === "https://cdn.runrepeat.com/nb4-main.jpg"
    );
    expect(updatedNb4Img?.kind).toBe("product");
    expect(updatedNb4Img?.label).toBe("primary-updated");
    expect(updatedNb4Img?.usable).toBe(true);
    expect(updatedNb4Img?.source).toBe("runrepeat");
    expect(updatedNb4Img?.createdAt).toBe("2025-11-20T08:00:00.000Z");

    const mach6Img = allTargetImages.find((img) => img.shoeId === "hoka-mach-6");
    expect(mach6Img?.usable).toBe(false);
    expect(mach6Img?.kind).toBe("lab");
  });

  it("mode --dry-run tidak mengubah database target sama sekali namun melaporkan jumlah baris akurat", async () => {
    const srcClient = openClient(sourceUrl);
    await srcClient.executeMultiple(CREATE_SHOES_DDL + CREATE_SHOE_IMAGES_DDL);
    const srcDb = drizzle(srcClient);

    await srcDb.insert(shoes).values([
      makeSampleShoe({ id: "saucony-endorphin-speed-4", brand: "Saucony", model: "Endorphin Speed 4" }),
      makeSampleShoe({ id: "adidas-boston-12", brand: "Adidas", model: "Adizero Boston 12" }),
      makeSampleShoe({ id: "puma-deviate-nitro-3", brand: "Puma", model: "Deviate Nitro 3" }),
    ]);
    await srcDb.insert(shoeImages).values([
      {
        shoeId: "saucony-endorphin-speed-4",
        url: "https://cdn.runrepeat.com/es4.jpg",
        kind: "product",
        label: "primary",
        usable: true,
        source: "runrepeat",
      },
    ]);

    const dstClient = openClient(targetUrl);
    await dstClient.executeMultiple(CREATE_SHOES_DDL);
    const dstDb = drizzle(dstClient);
    await dstDb.insert(shoes).values([
      makeSampleShoe({ id: "existing-shoe", brand: "Brooks", model: "Ghost 16" }),
    ]);

    const summary = await syncToTurso({
      sourceUrl,
      targetUrl,
      allowFileTarget: true,
      dryRun: true,
      batchSize: 2,
      silent: true,
    });

    expect(summary.dryRun).toBe(true);
    expect(summary.localRead).toEqual({ shoes: 3, shoeImages: 1 });
    expect(summary.targetBefore).toEqual({ shoes: 1, shoeImages: 0 });
    expect(summary.targetAfter).toEqual({ shoes: 1, shoeImages: 0 });
    expect(summary.batchesExecuted).toEqual({ shoes: 2, shoeImages: 1 });

    // Pastikan target benar-benar tidak tersentuh (masih 1 baris, tabel shoe_images bahkan belum dibuat)
    const remainingTargetShoes = await dstDb.select().from(shoes);
    expect(remainingTargetShoes).toHaveLength(1);
    expect(remainingTargetShoes[0].id).toBe("existing-shoe");

    const targetTables = await dstClient.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shoe_images';"
    );
    expect(targetTables.rows).toHaveLength(0);
  });

  it("tetap berhasil bila database sumber belum memiliki tabel shoe_images dan target masih kosong", async () => {
    const srcClient = openClient(sourceUrl);
    await srcClient.executeMultiple(CREATE_SHOES_DDL);
    const srcDb = drizzle(srcClient);
    await srcDb.insert(shoes).values([makeSampleShoe({ id: "new-balance-rebel-v4" })]);

    const summary = await syncToTurso({
      sourceUrl,
      targetUrl,
      allowFileTarget: true,
      silent: true,
    });

    expect(summary.sourceHasShoeImages).toBe(false);
    expect(summary.localRead).toEqual({ shoes: 1, shoeImages: 0 });
    expect(summary.targetAfter).toEqual({ shoes: 1, shoeImages: 0 });

    const dstClient = openClient(targetUrl);
    const dstDb = drizzle(dstClient);
    const syncedShoes = await dstDb.select().from(shoes);
    expect(syncedShoes).toHaveLength(1);
    expect(syncedShoes[0].id).toBe("new-balance-rebel-v4");
  });
});
