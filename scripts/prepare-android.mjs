import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'web/dist');
const destination = path.join(root, 'android/app/src/main/assets/web');
try {
  await fs.access(path.join(source, 'index.html'));
} catch {
  throw new Error('Execute npm --prefix web run build antes de preparar o Android.');
}
await fs.rm(destination, { recursive: true, force: true });
await fs.mkdir(destination, { recursive: true });
await fs.cp(source, destination, { recursive: true });
console.log(`Android web assets ready: ${path.relative(root, destination)}`);
