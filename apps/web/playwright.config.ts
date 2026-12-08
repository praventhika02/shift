import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const python = process.platform === "win32" ? "..\\..\\.venv\\Scripts\\python.exe" : "../../.venv/bin/python";
const apiPort = Number(process.env.SHIFT_E2E_API_PORT ?? 8000);
const webPort = Number(process.env.SHIFT_E2E_WEB_PORT ?? 3000);
const webURL = `http://localhost:${webPort}`;

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: webURL },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:create_app --factory --port ${apiPort} --no-access-log`,
      cwd: resolve(import.meta.dirname, "../api"),
      url: `http://localhost:${apiPort}/health`,
      timeout: 30000,
      env: { SHIFT_ENVIRONMENT: "test", SHIFT_SUPABASE_URL: "", SHIFT_SUPABASE_PUBLISHABLE_KEY: "",
        SHIFT_SUPABASE_SECRET_KEY: "", SHIFT_OPENAI_API_KEY: "", SHIFT_GEMINI_API_KEY: "",
        SHIFT_ALLOWED_ORIGINS: JSON.stringify([webURL]) },
    },
    {
      command: `npm run start -- --port ${webPort}`,
      url: webURL,
      timeout: 30000,
    },
  ],
});
