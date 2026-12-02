import { defineConfig } from '@playwright/test';

const port = process.env.STANDARD_TIME_E2E_PORT || '48261';
const baseURL = 'http://127.0.0.1:' + port;
const publicPort = String(Number(port) + 1);
const serverCommand = process.platform === 'win32'
  ? '..\\.venv\\Scripts\\python.exe ../backend/tests/serve_e2e.py'
  : '../.venv/bin/python ../backend/tests/serve_e2e.py';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  use: { baseURL, viewport: { width: 1440, height: 1000 },
         channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  projects: [
    { name: 'existing-workspaces', testIgnore: ['public-platform.spec.ts', 'packaging-plans.spec.ts'] },
    { name: 'public-platform', testMatch: ['public-platform.spec.ts', 'packaging-plans.spec.ts'], use: {baseURL:'http://127.0.0.1:' + publicPort} },
  ],
  webServer: [
    { command:serverCommand, env:{STANDARD_TIME_E2E_PORT:port, STANDARD_TIME_REQUIRE_LOGIN:'true'},
      url:baseURL + '/api/health', timeout:30_000 },
    { command:serverCommand, env:{STANDARD_TIME_E2E_PORT:publicPort, STANDARD_TIME_REQUIRE_LOGIN:'false'},
      url:'http://127.0.0.1:' + publicPort + '/api/health', timeout:30_000 },
  ],
});

