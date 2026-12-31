# Gilla VR Mobile 1.1

Reescrita do fangame multiplayer mobile em **Kotlin para Android + JavaScript**. A implementação atual não usa Godot, Unity, Photon ou Mirror.

## Versão 1.1

- Cena em primeira pessoa com os modelos enviados pelo usuário:
  - `assets/character/Gilla_Player.glb`
  - `assets/lobby/source/Gilla_Map_ModeLobby.glb`
- As mãos locais são extraídas da geometria skinning do GLB do personagem. Os jogadores remotos usam o modelo completo.
- Animação procedural original de andar, dedos e boca. O GLB não possui animações ou controles de boca.
- Modo **um analógico** e modo **dois analógicos / mãos**, com física e colisão das mãos contra o lobby.
- No modo de dois analógicos, os botões quadrados **Dedo 1/2/3** de cada mão ficam **acima dos analógicos**, não em uma aba. O estado aberto/fechado permanece até a próxima interação.
- Viradas esquerda/direita, ângulo configurável, sensibilidade, olhar arrastado opcional, edição e salvamento do layout.
- Respawn seguro procurado no centro do lobby, longe de colisões e do PC.
- Botão de voz on/off, permissão de microfone no Android, relay de áudio e lip sync procedural na boca escura, sem dentes.
- PC do lobby com teclado virtual, setas, Enter e abas **Enter Server**, **Color** e **Config**. Os botões de andar desaparecem enquanto o menu está aberto.
- Servidores com nome, máximo de 10 jogadores, público/privado e senha obrigatória para privados; lista pública e entrada por código.
- Código da sala e temporizador no topo; o código também aparece no chat.
- Logo enviado pelo usuário em `assets/logo.jpg`.

## Arquitetura

```text
Android (Kotlin, MainActivity + WebViewAssetLoader)
  └── cliente JavaScript (Three.js + cannon-es)
        ├── HTTP /api/servers
        ├── WebSocket /ws (estado, chat e voz)
        └── Node.js server/ (salas em memória)
```

O Android carrega o cliente de `https://appassets.androidplatform.net/assets/web/index.html`. O servidor Node também pode servir o cliente web e a API na mesma origem.

## Executar localmente

Requisitos: Node.js 22+, JDK 17 e Android SDK 34 para gerar o APK.

```bash
npm ci --prefix server
npm ci --prefix web
npm test --prefix server
npm test --prefix web
npm run build --prefix web
npm start
```

Abra `http://localhost:8080` em um navegador compatível com WebGL. Para preparar o APK:

```bash
npm run build --prefix web
node scripts/prepare-android.mjs
# com ANDROID_HOME configurado e Gradle 8.9 instalado:
gradle -p android :app:assembleRelease
```

O CI executa os testes unitários, valida os GLBs, faz o smoke test no Chromium, compila e assina um APK de teste e só então publica `v1.1.0`.

## Endereço do servidor no Android

No menu **Enter Server**, informe a URL HTTP(S) de uma instância do `server/`. O aplicativo converte HTTP para WS e HTTPS para WSS automaticamente. Não há uma URL pública fictícia no APK; sem esse endereço, o lobby local funciona, mas o multiplayer pede a configuração do servidor.

## Controles

- **Um analógico:** analógico inferior esquerdo para andar; botões de virada no centro.
- **Dois analógicos:** analógicos menores para as mãos; o deslocamento das mãos gera locomoção, com fallback pelos analógicos.
- **Dedo 1/2/3:** toque alterna aberto/fechado e mantém o estado até outro toque. **Abrir/Fechar** aplicam aos três dedos da mão.
- **Olhar:** arraste a área 3D quando essa opção estiver ativa.
- **PC:** aproxime-se do computador e toque em **Usar PC** ou pressione **E**. Setas navegam, Enter seleciona e Esc fecha.
- **Configuração:** engrenagem no topo; salvar mantém modo, sensibilidade, viradas, olhar, voz e layout.

## Assets e animação

Os GLBs são carregados do pacote do aplicativo. As animações são geradas pelo código, não copiadas de outro jogo. A boca procedural usa somente uma peça escura; não há dentes animados.

## Validação

Os testes unitários, a validação dos GLBs, o bundle e os smoke tests do CI são executados antes do APK. Os testes cobrem carregamento da cena, alternância de controles, dedos, cor com Enter, criação de sala e chat. Física, microfone e dois clientes em um aparelho Android real ainda precisam ser validados; a release não é garantia de zero erros em todos os dispositivos.
