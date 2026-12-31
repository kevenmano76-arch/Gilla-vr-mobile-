import { createApiServer } from './src/http.js';

const port = Number(process.env.PORT || 8080);
const server = createApiServer();

server.listen(port, '0.0.0.0', () => {
  console.log(`Gilla server API listening on 0.0.0.0:${port}`);
});
