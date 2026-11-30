import vinext from "vinext";
import { defineConfig, loadEnv } from "vite";
import hostingConfig from "./.openai/hosting.json" with { type: "json" };
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin.ts";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "86245ee8-4a6e-450d-a4ed-dc6d843aa079";

const { d1 } = hostingConfig;
const stagingBuild = process.env.VIVREPLAY_DEPLOY_TARGET === "staging";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

// PaddleOCR's generated worker is a large self-contained bundle with its own
// import.meta.url references. Vite's asset URL transform recursively walks it
// and can overflow while preparing the OCR module, even when worker mode is
// disabled. Keep the URL runtime-resolved; the app runs OCR inline.
const paddleOcrWorkerUrl = {
  name: "paddleocr-worker-url-runtime",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.includes("/@paddleocr/paddleocr-js/dist/index.mjs")) return;
    const transformed = code.replace(
      /new URL\((["'])\.\/assets\/(worker-entry-[^"']+\.js)\1,\s*import\.meta\.url\)/g,
      'new URL("./assets/" + "$2", import.meta.url)',
    );
    return transformed === code ? undefined : { code: transformed, map: null };
  },
};

const localBindingConfig = {
  name: "vivreplay",
  main: "vinext/server/fetch-handler",
  compatibility_date: "2026-10-08",
  compatibility_flags: ["nodejs_compat"],
  cache: { enabled: true },
  workers_dev: true,
  preview_urls: true,
  triggers: { crons: ["*/15 * * * *"] },
  routes: [
    { pattern: "vivreplay.com", zone_name: "vivreplay.com" },
    { pattern: "www.vivreplay.com", zone_name: "vivreplay.com" },
  ],
  vars: {
    BETTER_AUTH_URL: "https://vivreplay.com",
    NEXT_PUBLIC_SUPABASE_URL: "https://shqwaqxpxsyjafxdcibj.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_yg4vygJx5VP-ecakkYF8WA_WTwBloIZ",
    XENITH_MODE: "sandbox",
    IPAYMU_MODE: "sandbox",
    VIVREPLAY_MARKET_CHECKOUT_ENABLED: "true",
    VIVREPLAY_MARKET_SELLER_OPERATIONS_READY: "true",
    VIVREPLAY_MARKET_LIVE_PAYMENTS_ENABLED: "false",
    SUPABASE_JWKS_URL:
      "https://shqwaqxpxsyjafxdcibj.supabase.co/auth/v1/.well-known/jwks.json",
  } as Record<string, string>,
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "vivreplay",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
          migrations_dir: "drizzle",
        },
    ]
    : [],
  r2_buckets: [
    { binding: "CARD_IMAGES", bucket_name: "tcg-card-images" },
  ] as Array<{ binding: string; bucket_name: string; remote?: boolean }>,
  durable_objects: {
    bindings: [{ name: "AUCTION_ROOM", class_name: "AuctionRoom" }],
  },
  migrations: [{ tag: "v1", new_sqlite_classes: ["AuctionRoom"] }],
  images: { binding: "IMAGES" },
};

export default defineConfig(async ({ command, mode }) => {
  // The Sites local runtime currently supports Workers dates through May 22,
  // 2026. Keep its preview compatible without changing production builds.
  localBindingConfig.compatibility_date =
    command === "serve" ? "2026-05-22" : "2026-10-08";

  const localEnv = loadEnv(mode, process.cwd(), "");
  if (command !== "serve") {
    localBindingConfig.vars.XENITH_MODE = localEnv.XENITH_MODE?.trim() || "production";
    localBindingConfig.vars.XENITH_EGRESS_PROXY_URL =
      "https://scan.vivreplay.com/api/xenith-egress";
    localBindingConfig.vars.IPAYMU_MODE = "production";
    localBindingConfig.vars.IPAYMU_EGRESS_PROXY_URL =
      "https://scan.vivreplay.com/api/ipaymu-egress";
    localBindingConfig.vars.VIVREPLAY_MARKET_LIVE_PAYMENTS_ENABLED = "true";
  }
  if (command === "serve") {
    localBindingConfig.vars.XENITH_MODE = "sandbox";
    localBindingConfig.vars.IPAYMU_MODE = "sandbox";
    localBindingConfig.vars.VIVREPLAY_MARKET_LIVE_PAYMENTS_ENABLED = "false";
    localBindingConfig.vars.BETTER_AUTH_URL = "http://localhost:5173";
    localBindingConfig.vars.VIVREPLAY_LOCAL_TURNSTILE_TEST_MODE = "true";
    localBindingConfig.vars.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    // Local dev mirrors production catalog rows into D1, so read catalog art
    // from the matching production bucket too. Keep CARD_IMAGES local for any
    // development-only uploads or restored images.
    localBindingConfig.r2_buckets.push({
      binding: "CATALOG_IMAGES",
      bucket_name: "tcg-card-images",
      remote: true,
    });

    // Cloudflare's local worker only receives explicit bindings. Keep the AI
    // gateway credential local to Miniflare, sourced from ignored .env files.
    for (const key of [
      "AZEKHA_AI_GATEWAY_URL",
      "AI_GATEWAY_URL",
      "OPENAI_BASE_URL",
      "AZEKHA_AI_MODEL",
      "AI_GATEWAY_MODEL",
    ]) {
      if (localEnv[key]) {
        localBindingConfig.vars[key] = localEnv[key];
      }
    }
    for (const key of [
      "AZEKHA_AI_GATEWAY_TOKEN",
      "AZEKHA_AI_GATEWAY_API_KEY",
      "AI_GATEWAY_INTERNAL_TOKEN",
      "OPENAI_API_KEY",
      "SUMOPOD_API_KEY",
      "ZAI_API_KEY",
    ]) {
      if (localEnv[key]) {
        localBindingConfig.vars[key] = localEnv[key];
        break;
      }
    }

    // Server-only local credential: Vite's Node env is separate from the
    // Cloudflare Worker env, so pass the shipping key into the dev binding.
    for (const key of [
      "BITESHIP_API_KEY",
      "BITESHIP_WEBHOOK_SECRET",
      "BITESHIP_WEBHOOK_INSTALLATION_MODE",
      "PAYOUT_ACCOUNT_ENCRYPTION_KEY",
      "XENITH_READ_ACCESS_KEY",
      "XENITH_READ_SECRET_KEY",
      "XENITH_WRITE_ACCESS_KEY",
      "XENITH_WRITE_SECRET_KEY",
      "XENITH_WEBHOOK_SIGNATURE_SECRET",
      "IPAYMU_VA",
      "IPAYMU_API_KEY",
    ]) {
      if (localEnv[key]?.trim()) {
        localBindingConfig.vars[key] = localEnv[key].trim();
      }
    }
  }

  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    resolve: {
      // PaddleOCR configures ONNX Runtime to load WASM from its CDN. Select
      // the package's external-WASM entry so Vite doesn't also emit a 27 MiB
      // fallback asset that Cloudflare Workers cannot deploy.
      conditions: [
        "module",
        "browser",
        "development|production",
        "onnxruntime-web-use-extern-wasm",
      ],
    },
    define: {
      "process.env.NEXT_PUBLIC_DEPLOY_ENV": JSON.stringify(
        stagingBuild ? "staging" : "production"
      ),
      "process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED": JSON.stringify(
        stagingBuild ? "false" : "true"
      ),
      "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        localBindingConfig.vars.NEXT_PUBLIC_SUPABASE_URL
      ),
      "process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        localBindingConfig.vars.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ),
      "process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY": JSON.stringify(
        command === "serve"
          ? "1x00000000000000000000AA"
          : stagingBuild
            ? ""
          : process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
            localEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
            "0x4AAAAAAFLjvjAWmkfLwlgD"
      ),
    },
    server: {
      headers: {
        "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self)",
      },
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    ...(command === "serve"
      ? {
          environments: {
            client: {
              optimizeDeps: {
                // PaddleOCR's bundled OpenCV/WASM assets overflow Vite's
                // import.meta.url asset transform when prebundled. Let Vite
                // serve its ESM modules directly instead. Its OpenCV and
                // clipper dependencies are legacy CommonJS/UMD packages, so
                // prebundle them separately for Vite's ESM interop wrappers.
                exclude: ["vinext", "@paddleocr/paddleocr-js"],
                include: ["clipper-lib", "@techstark/opencv-js"],
              },
            },
          },
        }
      : {}),
    plugins: [
      paddleOcrWorkerUrl,
      vinext(),
      sites({ mockAuth: !managedLinux }),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        persistState: {
          path: process.env.VIVREPLAY_LOCAL_D1_STATE || ".wrangler/state",
        },
        inspectorPort: false,
        config: localBindingConfig,
      }),
    ],
  };
});
