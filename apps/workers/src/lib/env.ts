import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

/** Load monorepo root `.env` even when cwd is `apps/workers`. */
export function loadWorkerEnv(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
    resolve(here, "../../../../.env"),
    resolve(here, "../../../.env"),
  ];

  for (const path of candidates) {
    if (existsSync(path)) {
      loadEnv({ path, override: false });
      return;
    }
  }

  loadEnv();
}

// Always load as soon as this module is imported.
loadWorkerEnv();
