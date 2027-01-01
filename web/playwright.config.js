import { defineConfig } from '@playwright/test';

const executablePath = process.env.GILLA_CHROMIUM_EXECUTABLE || undefined;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  // Software WebGL in CI can take longer than a hardware-accelerated browser.
  timeout: 120000,
  use: {
    baseURL: 'http://127.0.0.1:8080',
    headless: true,
    launchOptions: {
      executablePath,
      args: [
        ...(executablePath ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] : []),
        '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: 'node ../server/index.js',
    url: 'http://127.0.0.1:8080/api/health',
    reuseExistingServer: true,
    timeout: 30000,
  },
});
