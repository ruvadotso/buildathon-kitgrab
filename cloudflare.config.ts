import { defineConfig, exports } from "cf/config";
export default defineConfig({
  worker: {
    name: "kitgrab",
    compatibilityDate: "2026-12-19",
    entrypoint: "./web/worker.ts",
    workersDev: true,
    previewUrls: false,
    exports: { Allowance: exports.durableObject({ storage: "sqlite" }) },
    observability: {
      enabled: true,
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
