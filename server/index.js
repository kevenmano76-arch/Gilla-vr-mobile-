import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiServer } from './src/http.js';
import { GameServerStore } from './src/store.js';
import { attachRealtime } from './src/realtime.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const staticRoot = path.resolve(here, '../web/dist');
const store = new GameServerStore();
const server = createApiServer(store, { staticRoot });
attachRealtime(server, store);

const port = Number(process.env.PORT || 8080);
server.listen(port, '0.0.0.0', () => {
  console.log(`Gilla 1.1 listening on 0.0.0.0:${port}`);
  console.log(`Web client: http://localhost:${port}/`);
});
