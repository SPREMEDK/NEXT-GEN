# NEXT GEN

Jogo de futebol 3D com servidor de salas.

## Arquivos
- `index.html`: jogo completo (precisa de internet para carregar Three.js e PeerJS).
- `server.js`: servidor de salas (WebSocket).
- `package.json`: dependências do servidor.

## Rodar no computador
Requer Node.js 18 ou mais novo.

    npm install
    npm start

Abra http://localhost:8080/health para conferir. No jogo, use o endereço `ws://localhost:8080`.

## Hospedar o servidor (exemplo: Render)
1. Envie estes arquivos para um repositório no GitHub.
2. No Render, crie um **Web Service** ligado ao repositório.
3. Build command: `npm install`. Start command: `npm start`.
4. Copie o endereço gerado e troque `https://` por `wss://`.
5. No `index.html`, preencha `window.NG_SERVER = 'wss://seu-servidor.onrender.com';` e envie a mudança.

Use uma única instância: as salas ficam na memória e somem quando o servidor reinicia.

## Publicar o jogo
No GitHub, ative **Settings > Pages** na branch principal. Para o APK, gere um novo com o `index.html` atualizado.

## Variáveis de ambiente
| Nome | Padrão | Uso |
|---|---|---|
| `PORT` | 8080 | porta do servidor |
| `MAX_PLAYERS` | 50 | limite de vagas ocupadas ou reservadas |
| `PUBLIC_URL` | vazio | endereço que o servidor visita a cada 10 minutos |

## Situação atual
- Partidas online com 2 humanos; bots completam os times.
- Salas públicas, senha e limite global funcionam com o servidor configurado.
- Sem `NG_SERVER`, o jogo conecta os aparelhos direto (PeerJS).
- Ainda não há lobby com times nem mais de 2 humanos por partida.
