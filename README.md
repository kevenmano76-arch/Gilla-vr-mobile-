# Gilla VR Mobile 1.1

Reescrita do fangame multiplayer mobile em **Kotlin para Android + JavaScript**. Não há Godot, Unity, Photon ou Mirror na implementação atual.

## O que está na versão 1.1

- Cena em primeira pessoa com os modelos enviados pelo usuário:
  - `assets/character/Gilla_Player.glb`
  - `assets/lobby/source/Gilla_Map_ModeLobby.glb`
- As mãos locais são extraídas da geometria skinning do GLB do personagem; os jogadores remotos usam o modelo completo.
- Animação procedural original de andar, dedos e boca. O GLB não possui animações ou controles de boca.
- Modo **um analógico** e modo **dois analógicos / mãos**, com física de mãos e colisões com o lobby.
- Na interface de dois analógicos, os-botões quadrados **Dedo 1/2/3** de cada mão ficam **acima dos analógicos**, nunca em uma aba. O estado de aberto/fechado permanece até a próxima interação.
- Viradas esquerda/direita, ângulo configurável, sensibilidade, olhar arrastado opcional, edição e salvamento do layout.
- Respawn seguro procurado no centro do lobby, longe de colisões e do PC.
- Botão de voz on/off, microfone com permissão Android,Relay de áudio e lip sync procedural na boca escura, sem dentes.
- PC do lobby com teclado virtual, setas, Enter, abas **Enter Server**, **Color** e **Config**. Os botões de andar desaparecem enquanto o menu está aberto.
- Servidores com nome, máximo de 10 jogadores, público/privado e senha obrigatória para privados; lista pública e entrada por código.
- Código da sala e temporizador no topo, código também no chat.
- Logo enviado pelo usuário em `assets/logo.jpg`.

## Arquitetura

```text
Android (Kotlin, MainActivity + WebViewAssetLoader)
  └── cliente JavaScript (Three.js + cannon-es)
        ├── HTTP /api/servers
        ├── WebSocket /ws (estado, chat, voz)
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

Abra `http://localhost:8080` em um navegador compatível com WebGL. Para testar o APK:

```bash
npm run build --prefix web
node scripts/prepare-android.mjs
# com ANDROID_HOME configurado e Gradle 8.9 instalado:
gradle -p android :app:assembleRelease
```

O CI executa os testes, o smoke test no Chromium, compila e assina um APK de teste e só então publica `v1.1.0`.

## endereço do servidor no Android

No menu **Enter Server → Config/Enter Server**, informe a URL HTTP(S) de uma instância do `server/`. O aplicativo converte HTTP para WS e HTTPS para WSS automaticamente. Não há um servidor público escondido ou uma URL fictícia no APK; sem esse endereço, o lobby local funciona, mas a entrada multiplayer pede a configuração.

Para uma instância local no emulador, use o endereço de rede acessível pelo dispositivo, não um caminho de arquivo do projeto.

## Controles

- **Um analógico:** analógico inferior esquerdo para andar; botões de virada no centro.
- **Dois analógicos:** analógicos menores para as mãos; os deslocamento das mãos gera locomoção, com fallback pelos analógicos.
- **Dedo 1/2/3:** toque alterna aberto/fechado e mantém o estado até another toque. **Abrir/Fechar** aplicam aos três dedos da mão.
- **Olhar:** arraste a área 3D quando essa opção estiver ativa.
- **PC:** approximate-se do computador e toque em **Usar PC** ou pressione **E**. Setas navegam, Enter seleciona, Esc fecha.
- **Configuração:** engrenagem no topo; salvar mantém modo, sensibilidade, viradas, olhar, voz e layout.

## Assets e アニメーション

Os GLBs são carregados do pacote do aplicativo. As animações são geradas pelo código, não baixadas de outro jogo. A boca procedural usa somente uma peça escura; não há dentes animados.

## Status de validação

Os testes unitários, a validação dos GLBs, o bundle e o smoke test do CI são ejecutados antes do APK. O teste físico e de voz em um aparelho Android real ainda precisa ser feito; não considere a release como garantia de zero erros em todos os dispositivos.
