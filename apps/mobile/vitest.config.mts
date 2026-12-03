import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// "Today" is judged in the phone's local time, so tests pin the time zone to the business's.
process.env.TZ = 'America/New_York';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/**/*.test.ts'] },
});
