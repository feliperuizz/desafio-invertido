# 🎙️🔄 Desafio Invertido

Party game multiplayer de áudio para jogar com os amigos, cada um no seu celular. Ninguém precisa se cadastrar, e as telas atualizam sozinhas, sem recarregar a página.

## Modos

| Modo | Como funciona |
|---|---|
| 🔄 **Áudio Invertido** | Um jogador grava uma palavra ou frase. Os outros ouvem o áudio de trás para frente e gravam uma imitação, que o jogo inverte de novo. Na revelação, todos ouvem o invertido, as imitações desinvertidas e por último o original. |
| 📞 **Telefone Sem Fio** | O primeiro jogador grava uma frase secreta. Cada jogador seguinte ouve só a gravação de quem veio antes e grava de novo do jeito que entendeu. O último escreve a frase. No fim, a corrente inteira é tocada em sequência. |
| 👂 **Repete e Adivinha** | Um jogador fala uma frase secreta (frases, trava-línguas, palavras difíceis). Os outros escrevem o que entenderam. |
| 🎭 **Dublagem Maluca** | O jogador grava com uma voz sorteada (robô, alienígena, monstro, bebê, grave, aguda, acelerada, lenta, locutor, desenho animado). O efeito é aplicado ao áudio de verdade. Os outros adivinham a frase e dão estrelas. |
| ❓ **Que Palavra É Essa?** | A palavra chega distorcida (invertida, acelerada, lenta, tom alto ou baixo, distorcida ou robótica). Quem acertar primeiro ganha bônus. |

## Como funciona por dentro

- **Servidor:** Node.js + Socket.IO. As salas ficam em memória e o servidor sincroniza o estado em tempo real.
  - Cada jogador recebe só a sua "visão" da sala. Textos secretos e áudios só são enviados a quem pode ver, e o download de cada áudio confere essa permissão.
  - Quem recarrega a página ou perde a conexão volta para a mesma vaga, com os pontos (o token da sessão fica salvo no navegador).
  - Cada fase tem um cronômetro, para o jogo nunca travar. Se o anfitrião cair, outro jogador assume depois de 20 s.
- **Áudio:** todo o processamento acontece no navegador.
  1. A gravação é feita pelo MediaRecorder.
  2. O áudio é decodificado e convertido para mono a 16 kHz.
  3. O silêncio das pontas é cortado.
  4. Inversão e efeitos são aplicados (tom, velocidade, ring modulator, distorção, eco, bitcrusher, tremolo).
  5. O resultado é codificado em WAV, com no máximo 15 s e 1,5 MB.

  Funciona no Chrome, Safari (iPhone) e Firefox.
- **Pontuação:** configurável no lobby.
  - Acertar uma palavra ou frase dá pontos. Acertos parciais, entre 60% e 85% de semelhança, valem metade.
  - O primeiro a acertar ganha bônus, e quem responde ganha pontos de participação.
  - Quem gravou ganha pontos por cada pessoa que entendeu (e, na dublagem, pelas estrelas).
  - No telefone sem fio, todos da corrente ganham pontos conforme quanto da frase original sobreviveu.

## Rodar localmente

```bash
npm install
npm start          # http://localhost:3100
```

Para testar com o celular na mesma rede, o microfone exige HTTPS (ou `localhost`).

## Publicar (VM Oracle)

1. Crie o DNS: registro **A** `jogo` → `136.248.114.242`.
2. Na VM:
   ```bash
   git clone https://github.com/feliperuizz/desafio-invertido.git ~/desafio-invertido
   bash ~/desafio-invertido/deploy/setup_jogo.sh jogo.rumo.tec.br seu-email@exemplo.com
   ```
3. Para atualizar depois:
   ```bash
   cd ~/desafio-invertido && git pull
   bash deploy/setup_jogo.sh jogo.rumo.tec.br seu-email@exemplo.com
   ```

O instalador:
- instala o Node 20;
- cria o serviço `desafio` no systemd, que reinicia sozinho se cair e ao ligar a VM, com limite de 300 MB de RAM para não afetar os outros sites;
- configura o nginx com WebSocket e emite o certificado HTTPS.

Comandos úteis:
- Logs: `sudo journalctl -u desafio -f`
- Status: `systemctl status desafio`
- Saúde: `curl localhost:3100/health`

## Adicionar conteúdo ou modos

- **Palavras e frases:** `server/words.js`.
- **Efeitos de voz:** `public/js/audio.js` (`EFFECTS`).
- **Novo modo:**
  1. registre em `MODES` (`server/game.js`);
  2. defina como sorteia o conteúdo (`POOLS`);
  3. desenhe as telas em `gameHTML()` (`public/js/app.js`).

  Os modos com "quem grava → os outros respondem" reutilizam o mesmo fluxo.
