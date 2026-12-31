# Backend de servidores — protótipo

Backend HTTP sem dependências externas para o protótipo Godot/ENet.

## Executar

```bash
cd server
npm start
```

A API escuta em `0.0.0.0:8080` por padrão. Use a variável `PORT` para trocar a porta.

## Testes

```bash
cd server
npm test
```

## Rotas

- `GET /api/health`
- `GET /api/servers` — lista servers públicos.
- `POST /api/servers` — cria server; recebe `name`, `maxPlayers`, `isPrivate`, `password` e `hostName`.
- `GET /api/servers/:code` — detalhes públicos de um server.
- `POST /api/servers/:code/join` — entra com `playerName` e, se privado, `password`.
- `POST /api/servers/:code/leave` — sai com `playerId` e `token`.
- `POST /api/servers/:code/start` — inicia a partida como host.

Os servers privados não aparecem na lista pública; precisam do código e da senha.
Os tokens e senhas ficam somente em memória neste protótipo. Para produção, será necessário persistir os dados, adicionar rate limiting e integrar a autenticação ao cliente do jogo.
