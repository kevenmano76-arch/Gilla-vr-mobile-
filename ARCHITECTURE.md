# Arquitetura do Gilla VR Mobile 1.2

## Stack atual

- **Android:** Kotlin, `MainActivity`, WebView e `WebViewAssetLoader`.
- **Cliente 3D:** JavaScript, Three.js e cannon-es.
- **Servidor:** Node.js, HTTP para matchmaking e WebSocket para estado, chat e áudio.
- **Modelos:** os GLBs fornecidos pelo usuário, com geometria e skeleton preservados.
- **Sem Godot:** os arquivos e presets Godot foram removidos desta reescrita.

## Fluxo

1. O Android carrega o bundle local em uma origem segura `appassets.androidplatform.net`.
2. O cliente carrega `Gilla_Player.glb` e `Gilla_Map_ModeLobby.glb`.
3. O lobby é normalizado, centralizado e recebe colliders estáticos. Malhas arquitetônicas grandes usam `CANNON.Trimesh`; objetos simples usam caixas.
4. O spawn faz raycast somente em altura compatível com o chão e verifica a cápsula com raios, evitando tetos, mobília alta e AABBs de malhas komplejas.
5. O jogador usa uma cápsula composta por esferas e controle de velocidade. Nos dois modos, os analógicos têm fallback de locomoção; no modo de duas mãos, o contato com o chão enfileira um impulso proporcional à força na direção para frente.
6. As mãos locais e os braços são recortados da malha skinning do GLB pelos pesos dos ossos correspondentes. Se a extração falhar, o modelo skinning original permanece visível.
7. O WebSocket autentica com código, playerId e token retornados pelo HTTP. Estado, chat, nível de voz e PCM são relayados para a sala.
8. O microfone é solicitado pelo Kotlin e capturado pelo JavaScript. A energia RMS gera o lip sync procedural da boca escura.
9. Config altera luminosidade e o modo temporário Dono. Dono torna o corpo cinemático e sem resposta a colisões; ao desativar, restaura o corpo dinámico e executa respawn seguro.

## Requisitos implementados

- Um e dois analógicos, física das mãos, colisão, viradas, sensibilidade, olhar arrastado e layout salvo com cancelar.
- Controles de dedos acima dos analógicos e visíveis somente no modo de dois analógicos; toques não são roubados pelo gesture de layout.
- Spawn no nível do lobby, movimento nos dois modos e impulso de mão proporcional à força.
- Braços e mãos visíveis com a geometria do GLB fornecido.
- Botão temporário Dono para voo/noclip e controle de luminosidade em Config.
- PC interativo, teclado virtual, setas/Enter e abas Enter Server/Color/Config.
- Servidores públicos/privados, senha obrigatória, máximo de 10 e entrada por código.
- Código/temporizador no topo e código no chat; voz on/off e lip sync sem dentes.

## Limites explícitos

- O servidor de salas é em memória e precisa ser hospedado para multiplayer entre dispositivos.
- O APK de CI usa uma chave temporária de teste; não é uma assinatura de produção.
- O CI `53054814949` validou os smoke tests de Chromium e o assembly Android antes da release `v1.2.0`. Física, microfone e duas instâncias em dispositivos Android reais ainda devem ser validados.
- O botão Dono é temporário e deve ser removido depois da inspeção.
- Meta Quest é um alvo posterior; esta versão é Android/mobile.
