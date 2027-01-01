# Arquitetura do Gilla VR Mobile 1.3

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
4. O spawn faz raycast somente em altura compatível com o chão e verifica a cápsula com raios, evitando tetos, mobília alta e AABBs de malhas complexas.
5. O jogador usa uma cápsula composta por esferas e controle de velocidade. Nos modos um e dois analógicos, a entrada é convertida diretamente em movimento; o contato da mão com o chão não gera impulso no corpo.
6. A câmera em primeira pessoa usa a posição do corpo e a orientação do olhar. O avatar usa o offset de orientação do GLB e interpolação angular pelo menor caminho.
7. As mãos locais e os braços são recortados da malha skinning do GLB pelos pesos dos ossos correspondentes. Se a extração falhar, o modelo skinning original permanece visível.
8. O modo Dono guarda a posição e a orientação do jogador, congela o corpo e move uma câmera independente. O avatar completo continua visível e parado; ao sair, o corpo dinámico e o controle anterior são restaurados.
9. O marcador **USAR PC** é um sprite ancorado no `Computer` normalizado. O raycast do toque no canvas identifica o marcador; a distância permite abrir o menu, sem botão flutuante no HUD.
10. O botão Foto renderiza o canvas e lê um PNG opaco com `preserveDrawingBuffer`. O visualizador esconde toda a interface e preserva a proporção da imagem, sem recorte ou transparência.
11. O WebSocket autentica com código, playerId e token retornados pelo HTTP. Estado, chat, nível de voz e PCM são relayados para a sala. O WebView permite HTTP/WS cleartext entre a origem dos assets e o servidor configurado.
12. O microfone é solicitado pelo Kotlin e capturado pelo JavaScript. A energia RMS gera o lip sync procedural da boca escura.

## Requisitos implementados

- Um e dois analógicos com locomoção direta e mais rápida, física das mãos, colisão, viradas, sensibilidade, olhar arrastado e layout salvo com cancelar.
- Controles de dedos acima dos analógicos e visíveis somente no modo de dois analógicos; toques não são roubados pelo gesture de layout.
- Spawn no nível do lobby, movimento nos dois modos e ausência de impulso de mão no contato com o chão.
- Câmera em primeira pessoa e orientação consistente do personagem/macaco.
- Dono como observador/câmera independente, com o avatar visível e sem voo do personagem.
- Braços e mãos visíveis com a geometria do GLB fornecido.
- Marcador visual do PC no mundo 3D e foto sem menus/HUD, fundo original, sem recorte ou transparência.
- PC interativo, teclado virtual, setas/Enter e abas Enter Server/Color/Config.
- Servidores públicos/privados, senha obrigatória, máximo de 10 e entrada por código.
- Código/temporizador no topo e código no chat; voz on/off e lip sync sem dentes.

## Limites explícitos

- O servidor de salas é em memória e precisa ser hospedado ou acessível na rede local para multiplayer entre dispositivos.
- O APK de CI usa uma chave temporária de teste; não é uma assinatura de produção.
- O CI executa os testes e o assembly antes de publicar `v1.3.0`; o resultado do run deve ser conferido antes de considerar a entrega concluída.
- Física, microfone e duas instâncias em dispositivos Android reais ainda devem ser validados. Os smoke tests de dois contextos de navegador não são um teste de hardware.
- Meta Quest é um alvo posterior; esta versão é Android/mobile.
