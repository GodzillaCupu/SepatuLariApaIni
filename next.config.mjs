import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
  extendDefaultRuntimeCaching: true,
  // Jangan precache indeks biner vision / dev-samples saat kunjungan pertama; cache on-demand lewat Workbox runtimeCaching.
  publicExcludes: ["!vision/**/*", "!dev-samples/**/*"],
  workboxOptions: {
    // Jangan coba precache biner ONNX Runtime WASM (~27 MB); cache on-demand saat pengguna menyetujui Scan.
    exclude: [/ort-wasm.*\.wasm$/i],
    runtimeCaching: [
      {
        // Indeks vektor on-device (public/vision/manifest-*-v1.json & index-*-v1.bin)
        urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith("/vision/"),
        handler: "CacheFirst",
        options: {
          cacheName: "vision-catalog-index",
          expiration: {
            maxEntries: 16,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 hari
          },
          cacheableResponse: {
            statuses: [0, 200],
          },
        },
      },
      {
        // Bobot ONNX, config, processor, & WASM model AI dari HuggingFace Hub / CDN LFS (~100 MB)
        urlPattern: /^https:\/\/(?:[a-z0-9-]+\.)*(?:huggingface\.co|hf\.co|xethub\.hf\.co)\/.*/i,
        handler: "CacheFirst",
        options: {
          cacheName: "huggingface-vision-models",
          expiration: {
            maxEntries: 64,
            maxAgeSeconds: 365 * 24 * 60 * 60, // 1 tahun agar tidak diunduh ulang
          },
          cacheableResponse: {
            statuses: [0, 200],
          },
        },
      },
      {
        // Runtime WASM ONNX lokal (/_next/static/media/ort-*.wasm) maupun CDN jsDelivr
        urlPattern:
          /(?:\/_next\/static\/media\/ort.*\.(?:wasm|mjs)$|^https:\/\/cdn\.jsdelivr\.net\/npm\/(?:@huggingface\/transformers|onnxruntime-web)@.*)/i,
        handler: "CacheFirst",
        options: {
          cacheName: "transformers-wasm-runtime",
          expiration: {
            maxEntries: 32,
            maxAgeSeconds: 365 * 24 * 60 * 60,
          },
          cacheableResponse: {
            statuses: [0, 200],
          },
        },
      },
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // transformers.js jalan di browser (WASM): jangan tarik modul Node ke bundle klien.
  webpack: (config, { isServer, dev }) => {
    // Klien: tanpa modul Node. Server (SSR komponen klien): modul tidak pernah dijalankan → kosongkan
    // agar webpack tidak mencoba membundel build Node (ort-wasm .wasm tidak bisa di-resolve).
    config.resolve.alias = {
      ...config.resolve.alias,
      sharp$: false,
      "onnxruntime-node$": false,
      ...(isServer ? { "@huggingface/transformers$": false } : {}),
    };

    // Next.js 14 memanggil swc.minify() tanpa meneruskan opsi `module: true` untuk aset .mjs.
    // Aset pre-minified ONNX Runtime Web (static/media/ort.*.mjs) memakai `import.meta` sehingga
    // SWC gagal mem-parse-nya. Tandai sebagai sudah minimized agar SWC minifier tetap aktif
    // untuk seluruh bundle aplikasi lainnya.
    if (!dev && !isServer) {
      config.plugins.push({
        apply(compiler) {
          compiler.hooks.compilation.tap("SkipPreMinifiedOrtMjs", (compilation) => {
            compilation.hooks.processAssets.tap(
              {
                name: "SkipPreMinifiedOrtMjs",
                stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE - 1,
              },
              (assets) => {
                for (const name of Object.keys(assets)) {
                  if (/^static\/media\/ort\..*\.mjs$/i.test(name)) {
                    compilation.updateAsset(name, assets[name], { minimized: true });
                  }
                }
              }
            );
          });
        },
      });
    }

    return config;
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.runrepeat.com",
      },
      {
        protocol: "https",
        hostname: "runrepeat.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
};

export default withPWA(nextConfig);
