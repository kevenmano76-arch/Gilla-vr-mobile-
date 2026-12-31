# Servidor Gilla 1.1

Node.js em memória, sem banco de dados.

```bash
npm ci
npm test
npm start
```

- `GET /api/health`
- `GET|POST /api/servers`
- `GET /api/servers/:code`
- `POST /api/servers/:code/join`
- `POST /api/servers/:code/leave`
- `POST /api/servers/:code/start`
- `WS /ws`

O mesmo processo serve `web/dist` quando ele existe. Salas têm no máximo 10 jogadores; privadas exigem senha no create e no join. Tokens e hashes de senha não são retornados nas listas.

O WebSocket recebe `authenticate`, `state`, `chat`, `voice` e binary PCM. O cliente Android informa a URL desta instância no menu **Enter Server**.
