# Gilla VR Mobile

Protótipo inicial do jogo em **Godot 4**, voltado para **Android**, com multiplayer **ENet** nativo do Godot.

A arquitetura alvo recomendada para o escopo completo está documentada em `ARCHITECTURE.md`.

## Stack escolhida

- Engine: **Godot 4**
- Primeira plataforma: **Android**
- Multiplayer: **ENet** nativo do Godot
- Personagem: modelo GLB com rig, sem animação original inclusa
- Animação de andar: **procedural e original**, criada no projeto

## Como abrir e testar

1. Instale o Godot 4.3 ou superior.
2. Abra este diretório como projeto Godot.
3. Aguarde a importação dos arquivos `.glb`.
4. Execute a cena `res://scenes/main.tscn`.

Para importar os assets pelo terminal, com o Godot instalado:

```bash
godot --headless --path . --editor --quit
```

## Assets

- Logo do jogo enviado pelo usuário: `assets/logo.jpg`
- Logo alternativo gerado: `assets/logo.png`
- Lobby: `assets/lobby/source/Gilla_Map_ModeLobby.glb`
- Personagem: `assets/character/Gilla_Player.glb`
- Texturas do lobby: `assets/lobby/textures/`

O ZIP original foi descompactado e organizado nesta estrutura para o projeto Godot.

## Controles do protótipo

- **Um analógico:** movimento para frente, trás e lados, com animação de andar procedural.
- **Dois analógicos:** controles independentes das mãos e locomoção baseada no deslocamento das mãos, com alternativa pelos sticks.
- **WASD/setas e gamepad:** alternativas para teste no desktop.
- **Config:** modo de movimento, sensibilidade, botões de virar, olhar pela tela e edição básica da posição dos botões.
- **Mão:** painel de rotação das mãos e botões de dedos no modo de dois analógicos.

## Backend de servidores

O protótipo inclui uma API HTTP em `server/` para criar/listar servers, entrar por código, senha privada e limite de jogadores.

```bash
cd server
npm test
npm start
```

## Multiplayer ENet

O script `scripts/multiplayer_manager.gd` expõe `host(port)` e `join(address, port)`.
O painel **Config** também tem os botões **Host ENet** e **Entrar ENet**.
O transporte usa `ENetMultiplayerPeer`; a sincronização de transforms está na estrutura inicial e precisa ser integrada aos players remotos.

## Status

Este é um **protótipo em construção**, não uma release pública. A compilação Android, os testes de física das mãos, a integração completa do multiplayer e a publicação da release ainda precisam ser feitos e validados.
