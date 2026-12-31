# Arquitetura do Gilla VR Mobile 1.1

## Stack atual

- **Android:** Kotlin, `MainActivity`, WebView e `WebViewAssetLoader`.
- **Cliente 3D:** JavaScript, Three.js e cannon-es.
- **Servidor:** Node.js, HTTP para matchmaking e WebSocket para estado, chat e áudio.
- **Modelos:** os GLB fornecidos pelo usuário, com geometria e skeleton preservados.
- **Sem Godot:** os arquivos e presets Godot foram removidos desta reescrita.

## Fluxo

1. O Android carrega o bundle local em uma origem segura `appassets.androidplatform.net`.
2. O cliente carrega `Gilla_Player.glb` e `Gilla_Map_ModeLobby.glb`.
3. O lobby é normalizado, centralizado e receives colliders estáticos.
4. O jogador usa uma cápsula composta por esferas; as mãos usam corpos esféricos com spring e colisão contra o mundo.
5. As mãos locais são recortadas da malha skinning do GLB pelo peso dos ossos das mãos. Isso evita placeholders esféricos.
6. O WebSocket autentica com código, playerId e token retornados pelo HTTP. Estado, chat, nível de voz e PCM são relayados para a sala.
7. O microfone é solicitado pelo Kotlin e capturado pelo JavaScript. A energia RMS gera o lip sync procedural da boca escura.

## Requisitos implementados

- Um e dois analógicos, fizik das mãos, colisão, viradas, sensibilidade, olhar arrastado e layout salvo.
- Controles de dedos acima dos analógicos e visíveis somente no modo de dois analógicos.
- Respawn seguro, PC interativo, teclado virtual, setas/Enter e abas Enter Server/Color/Config.
- Servidores públicos/privados, senha obrigatória, máximo de 10 e entrada por código.
- Código/temporizador no topo e código no chat; voz on/off e lip sync sem dentes.

## Limites explícitos

- O servidor de salas é em memória e precisa ser hospedado para multiplayer entre dispositivos.
- O APK de CI usa uma chave temporária de teste; não é uma assinatura de produção.
- Física, microfone, WebRTC/PCM e duas instâncias reais ainda devem ser validados em dispositivo Android.
- Meta Quest é um alvo posterior; esta versão é Android/mobile.
