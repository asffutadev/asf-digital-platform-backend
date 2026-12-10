import { defineConfig } from "vitest/config";
import dotenv from "dotenv";
import fs from "node:fs";

const testEnv = dotenv.config({ path: ".env.test", override: true, quiet: true });
if (testEnv.error || !process.env.DATABASE_URL) {
  throw new Error("Vitest requires a valid .env.test with a dedicated test DATABASE_URL.");
}
process.env.NODE_ENV = "test";

const productionEnv = dotenv.parse(fs.readFileSync(".env"));
const testDatabase = new URL(process.env.DATABASE_URL);
const productionDatabase = productionEnv.DATABASE_URL ? new URL(productionEnv.DATABASE_URL) : null;
if (
  productionDatabase &&
  testDatabase.hostname.toLowerCase() === productionDatabase.hostname.toLowerCase()
) {
  throw new Error("Vitest refuses to run against the same database endpoint as .env.");
}

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    testTimeout: 180000,
    hookTimeout: 180000,
    fileParallelism: false,
    globalSetup: "./tests/globalSetup.ts",
  },
});