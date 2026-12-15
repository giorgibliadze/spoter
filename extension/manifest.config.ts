import { defineManifest } from "@crxjs/vite-plugin";
export default defineManifest({
  manifest_version: 3,
  name: "ბურთის ცენტრი — მზერის ხაზები",
  description:
    "ფოტოს ადგილობრივი AI ანალიზი, მზერის ხაზები და ბურთის შესაძლო ცენტრის ზუსტი ნიშნული.",
  version: "1.0.0",
  minimum_chrome_version: "120",
  permissions: ["storage", "unlimitedStorage"],
  host_permissions: [
    "https://spoter.ge/*",
    "https://www.spoter.ge/*",
    "https://huggingface.co/*",
  ],
  optional_host_permissions: ["http://127.0.0.1/*"],
  background: { service_worker: "src/background/index.ts", type: "module" },
  action: {
    default_title: "ბურთის ცენტრი",
    default_popup: "src/popup/index.html",
    default_icon: {
      16: "icons/icon16.png",
      32: "icons/icon32.png",
      48: "icons/icon48.png",
      128: "icons/icon128.png",
    },
  },
  icons: {
    16: "icons/icon16.png",
    32: "icons/icon32.png",
    48: "icons/icon48.png",
    128: "icons/icon128.png",
  },
  content_scripts: [
    {
      matches: ["https://spoter.ge/*", "https://www.spoter.ge/*"],
      js: ["src/content/index.tsx"],
      run_at: "document_idle",
    },
  ],
  web_accessible_resources: [
    {
      resources: ["src/analysis/runner.html"],
      matches: ["https://spoter.ge/*", "https://www.spoter.ge/*"],
    },
  ],
  content_security_policy: {
    extension_pages:
      "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; worker-src 'self';",
  },
});
