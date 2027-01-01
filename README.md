# Gilla VR Mobile 1.3

Reescrita do fangame multiplayer mobile em **Kotlin para Android + JavaScript**, com **Three.js** e **cannon-es**. A implementação não usa Godot, Unity, Photon ou Mirror.

## Versão 1.3

- **Multiplayer HTTP/WS no Android:** o WebView carrega o bundle local, mas usa o endereço HTTP(S) configurado no menu **Enter Server** para a API e o WebSocket. HTTP é convertido para WS e HTTPS para WSS; URLs `ws://` e `wss://` também são aceitas. O APK permite cleartext e mixed content para servidores da rede local.
- **Dois clientes em uma sala:** autenticação, estado dos avatares, chat, nível de voz e relay de áudio usam o mesmo servidor Node. O teste de dois contextos de navegador valida a sincronização; isso não substitui o teste com dois Apps em dispositivos reais.
- **Câmera e personagem:** a câmera em primeira pessoa acompanha a posição do corpo, e a orientação do GLB é alinhada à direção do olhar com interpolação pelo menor ângulo. O macaco não fica virado ao contrário durante as viradas.
- **Movimento direto:** o analógico funciona nos modos **um analógico** e **dois analógicos**, com velocidade aumentada para 4,6 m/s. A entrada de um ou dois analógicos contribui para a locomoção sem exigir puxar para baixo.
- **Sem impulso da mão:** o contato do braço ou da mão com o chão não aplica impulso ao personagem. A caminhada depende somente dos analógicos ou do teclado.
- **Modo Dono como observador:** a câmera voa independentemente do corpo. O personagem permanece no lugar, visível, e não voa com a câmera. No teclado, Space sobe e Shift/C desce; ao sair do modo, o controle e a posição anterior do corpo são restaurados.
- **PC no mundo 3D:** um marcador **USAR PC** fica ancorado junto ao objeto `Computer` normalizado no lobby. Toque no marcador perto do PC ou pressione **E** para abrir o menu; não há mais botão flutuante “Usar PC” no HUD.
- **Foto do jogo:** o botão **Foto** captura o canvas como PNG opaco, com o fundo original da cena. A imagem ocupa a tela sem menus/HUD, sem recorte ou transparência; toque, Esc ou o botão Android voltam ao jogo.
- Cena e controles existentes preservados: spawn seguro, colliders do lobby, mãos/braços extraídos do GLB, dedos, cores, chat, voz, luminosidade, layout salvo e servidores públicos/privados.

## Arquitetura

```text
Android (Kotlin, MainActivity + WebViewAssetLoader)
  └── cliente JavaScript (Three.js + cannon-es)
        ├── HTTP /api/servers
        ├── WebSocket /ws (estado, chat e voz)
        └── Node.js server/ (salas em memória)
```

O Android carrega o cliente de `https://appassets.androidplatform.net/assets/web/index.html`. Essa origem é apenas para os assets: ela não é usada como fallback de servidor. O servidor Node também pode servir o cliente web e a API na mesma origem.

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

O workflow de CI executa os testes unitários, valida os GLBs, executa os smoke tests no Chromium, compila e assina um APK de teste e só então cria ou atualiza `v1.3.0`.

## Endereço do servidor no Android

No menu **Enter Server**, informe a URL HTTP(S) de uma instância do `server/` acessível pelos dispositivos. Para dois Apps na mesma rede local, use o IP da máquina que executa o servidor, por exemplo `http://192.168.0.10:8080`, e permita a porta no firewall. O endereço fica salvo no Android via SharedPreferences. Sem esse endereço, o lobby local funciona, mas o multiplayer pede a configuração do servidor; não há uma URL pública fictícia no APK.

## Controles

- **Um analógico:** analógico inferior esquerdo para andar; botões de virada no centro.
- **Dois analógicos:** os dois analógicos contribuem para a locomoção e para as mãos; não é necessário empurrar no chão para andar.
- **Dedo 1/2/3:** toque alterna aberto/fechado e mantém o estado até outro toque. **Abrir/Fechar** aplicam aos três dedos da mão.
- **Olhar:** arraste a área 3D quando essa opção estiver ativa.
- **PC:** toque no marcador 3D **USAR PC** perto do computador ou pressione **E**. Setas navegam, Enter seleciona e Esc fecha.
- **Configuração:** engrenagem no topo; salvar mantém modo, sensibilidade, viradas, olhar, voz, luminosidade e layout.
- **Dono:** ative em Config para voar como observador. O macaco continua visível no lugar; desative para restaurar o controle.
- **Foto:** toque em **Foto** para ver somente a imagem; toque na foto, pressione Esc ou use Voltar para retornar.

## Assets e animação

Os GLBs são carregados do pacote do aplicativo. As animações são geradas pelo código, não copiadas de outro jogo. Mãos e braços usam a geometria e o skeleton do modelo enviado. A boca procedural usa somente uma peça escura; não há dentes animados.

## Validação

A validação local da 1.3 inclui servidor **5/5**, lógica/GLB/física **11/11**, build web e smoke tests no Chromium (**7/7**), incluindo dois clientes, movimento, Dono, marcador do PC e foto. O CI executa novamente essas verificações e o assembly do APK antes da publicação.

Física, microfone e multiplayer entre **dois dispositivos/Android Apps reais** ainda exigem validação no hardware. A release de CI usa uma chave temporária de teste e não é uma assinatura de produção.
