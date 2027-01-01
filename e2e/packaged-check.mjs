import { _electron as electron } from 'playwright-core';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-pk-'));
const app = await electron.launch({ executablePath: process.argv[2], args: ['--no-sandbox'], env: { ...process.env, GS_USER_DATA: userData } });
const win = await app.firstWindow();
await win.getByText('Statistics ready').waitFor({ timeout: 90000 });
console.log('packaged app: statistics engine ready');
await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
