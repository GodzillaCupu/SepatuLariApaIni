import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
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
