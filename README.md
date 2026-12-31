# Gilla VR Mobile 1.2

Reescrita do fangame multiplayer mobile em **Kotlin para Android + JavaScript**, com **Three.js** e **cannon-es**. A implementação não usa Godot, Unity, Photon ou Mirror.

## Versão 1.2

- Cena em primeira pessoa com os modelos fornecidos pelo usuário:
  - `assets/character/Gilla_Player.glb`
  - `assets/lobby/source/Gilla_Map_ModeLobby.glb`
- Spawn seguro no **nível do chão do lobby**, sem aceitar o topo do teto como ponto de nascimento. Malhas arquitetônicas grandes usam colliders de triângulos em vez de caixas gigante que bloqueiam o ambiente.
- Andar usable no modo **um analógico** e no modo **dois analógicos / mãos**, com fallback pelos analógicos e controle de teclado.
- No modo de duas mãos, o contato da mão com o chão gera um **impulso para frente proporcional à força aplicada**. O empurrão para baixo não é confundido com andar para trás.
- Mãos e braços locais são extraídos da geometria skinning do GLB enviado; o modelo original é mantido como fallback, sem substituir o personagem por placeholders.
- Animação procedural original de andar, braços, dedos e boca. O GLB não possui animações ou controles de boca.
- Botões **Dedo 1/2/3** acima dos analógicos, com estado aberto/fechado e botões Abrir/Fechar. Toques nos botões não são interceptados pelo arraste do layout.
- Edição de posição dos clusters de controle com **Salvar layout** e **Cancelar**, preservando posições já salvas.
- **Config → Luminosidade**: controle deslizante e botão **Aumentar luminosidade**, aplicados imediatamente.
- **Config → Dono (temporário)**: modo de inspeção com voo e noclip. O analógico segue a direção do olhar; no teclado, Space sobe e Shift/C desce. Desativar restaura a física e faz respawn seguro. Este botão será removido depois da inspeção.
- PC do lobby, servidores públicos/privados, chat, voz e lip sync procedural preservados.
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

O CI executa os testes unitários, valida os GLBs, executa os smoke tests no Chromium, compila e assina um APK de teste e só então publica `v1.2.0`.

## Endereço do servidor no Android

No menu **Enter Server**, informe a URL HTTP(S) de uma instância do `server/`. O aplicativo converte HTTP para WS e HTTPS para WSS automaticamente. Não há uma URL pública fictícia no APK; sem esse endereço, o lobby local funciona, mas o multiplayer pede a configuração do servidor.

## Controles

- **Um analógico:** analógico inferior esquerdo para andar; botões de virada no centro.
- **Dois analógicos:** cada analógico move uma mão. Alcance para frente/para cima e deflexão horizontal fornecem locomoção de fallback; empurrar uma mão para baixo no chão gera impulso para frente conforme a força.
- **Dedo 1/2/3:** toque alterna aberto/fechado e mantém o estado até outro toque. **Abrir/Fechar** aplicam aos três dedos da mão.
- **Olhar:** arraste a área 3D quando essa opção estiver ativa.
- **PC:** aproxime-se do computador e toque em **Usar PC** ou pressione **E**. Setas navegam, Enter seleciona e Esc fecha.
- **Configuração:** engrenagem no topo; salvar mantém modo, sensibilidade, viradas, olhar, voz, luminosidade e layout.
- **Dono temporário:** ative em Config, olhe para cima/baixo e use o analógico para voar; Space/Shift/C no teclado também sobem/descem. Desative para voltar ao modo normal.

## Assets e animação

Os GLBs são carregados do pacote do aplicativo. As animações são geradas pelo código, não copiadas de outro jogo. Mãos e braços usam a geometria e o skeleton do modelo enviado. A boca procedural usa somente uma peça escura; não há dentes animados.

## Validação

Os testes locais de servidor (5/5) e de lógica/GLB (9/9), o bundle web e a preparação dos assets Android foram executados. Os testes de navegador cobrindo spawn, movimento, mão, Config, layout e Dono foram adicionados ao CI. **A compilação Android, os testes em Chromium e a release só devem ser considerados concluídos após o resultado real do CI.** Física, microfone e teste com dois dispositivos Android reais ainda exigem validação; esta versão não afirma zero erros em todos os dispositivos.
