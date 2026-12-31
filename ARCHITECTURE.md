# Arquitetura alvo do Gilla VR Mobile

## Decisão recomendada

Para o escopo completo — multiplayer, chat de voz, lobby interativo, servidores públicos/privados e release Android — a arquitetura alvo recomendada é:

- **Engine:** Unity
- **Multiplayer e matchmaking:** Photon Fusion
- **Chat de voz:** Photon Voice
- **Plataforma inicial:** Android; Meta Quest como alvo posterior

A alternativa de manter Godot + ENet + uma solução de voz open source exige mais integração, um relay/servidor dedicado e mais testes. O protótipo Godot criado até agora será preservado como referência durante a avaliação da migração.

## Requisitos registrados

- Botão para ligar/desligar o chat de voz.
- Detecção de microfone por atividade de voz e animação procedural da boca.
- PC interativo no lobby com teclado virtual e menu.
- Navegação por setas, Enter e abas laterais.
- Criação de servidor com nome, máximo de 10 jogadores, público ou privado e senha.
- Lista de servidores e entrada por código.
- Código do servidor visível na interface.
- Configurações de movimento, sensibilidade, layout dos botões e cor do personagem.

## Cuidados técnicos

- O microfone exige permissão da plataforma e tratamento de privacidade.
- O servidor deve validar entrada, senha, capacidade e estado da sala.
- Credenciais e segredos não devem ser commitados no repositório.
- A animação da boca será procedural porque o GLB enviado não possui controls de boca ou morph targets.
- A release só será publicada depois de compilar, testar e revisar a arquitetura.

## Status

Arquitetura recomendada registrada. A migração para Unity e a integração com Photon ainda não foram concluídas. Nenhuma release pública foi publicada.
