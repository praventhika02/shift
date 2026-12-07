import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const python = process.platform === "win32" ? "..\\..\\.venv\\Scripts\\python.exe" : "../../.venv/bin/python";

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:create_app --factory --port 8000 --no-access-log`,
      cwd: resolve(import.meta.dirname, "../api"),
      url: "http://localhost:8000/health",
      timeout: 30000,
      env: { SHIFT_ENVIRONMENT: "test", SHIFT_SUPABASE_URL: "", SHIFT_SUPABASE_PUBLISHABLE_KEY: "",
        SHIFT_SUPABASE_SECRET_KEY: "", SHIFT_OPENAI_API_KEY: "", SHIFT_ALLOWED_ORIGINS: '["http://localhost:3000"]' },
    },
    {
      command: "npm run start",
      url: "http://localhost:3000",
      timeout: 30000,
    },
  ],
});
