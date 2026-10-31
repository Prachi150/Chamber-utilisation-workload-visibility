import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // LG's users are in India: months, days and "This Month" follow IST, as in their browsers.
    env: { TZ: "Asia/Kolkata" },
  },
});
