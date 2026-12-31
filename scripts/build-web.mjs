import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'web/package.json'));
const { build } = require('esbuild');
const dist = path.join(root, 'web/dist');
await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });

await build({
  entryPoints: [path.join(root, 'web/src/main.js')],
  outfile: path.join(dist, 'game.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  sourcemap: false,
  minify: false,
  logLevel: 'info',
});

let html = await fs.readFile(path.join(root, 'web/index.html'), 'utf8');
html = html.replace('<!-- GAME_SCRIPT -->', '<script type="module" src="./game.js"></script>');
await fs.writeFile(path.join(dist, 'index.html'), html);
await fs.copyFile(path.join(root, 'web/src/style.css'), path.join(dist, 'style.css'));
await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
await fs.mkdir(path.join(dist, 'models'), { recursive: true });
await fs.copyFile(path.join(root, 'assets/logo.jpg'), path.join(dist, 'assets/logo.jpg'));
await fs.copyFile(path.join(root, 'assets/character/Gilla_Player.glb'), path.join(dist, 'models/Gilla_Player.glb'));
await fs.copyFile(path.join(root, 'assets/lobby/source/Gilla_Map_ModeLobby.glb'), path.join(dist, 'models/Gilla_Map_ModeLobby.glb'));
await fs.writeFile(path.join(dist, 'build-info.json'), JSON.stringify({ name: 'Gilla VR Mobile', version: '1.1', stack: 'Kotlin Android + JavaScript' }, null, 2));
console.log(`Web build ready: ${path.relative(root, dist)}`);
