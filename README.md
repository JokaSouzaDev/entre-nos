# Entre Nós

Cinema privado para dois. Continuem ligados pelo WhatsApp, Discord ou outro app e abram o cinema no navegador de cada um.

O anfitrião entra com uma senha, abre a sala e carrega um vídeo do YouTube. O link de convite libera uma vaga e só pode ser usado uma vez. Os comandos de reprodução do anfitrião são aplicados nos dois aparelhos. Qualquer pessoa pode silenciar o próprio aparelho ou usar tela cheia quando o navegador oferece esse recurso.

## GitHub e Vercel

1. Extraia o ZIP e envie o conteúdo da pasta `entre-nos` para um repositório no GitHub. O `package.json` deve ficar na raiz do repositório.
2. Importe o repositório na Vercel. O projeto usa Next.js e Node.js 24.
3. Conecte um PostgreSQL ao projeto. Na Vercel, você pode instalar a integração Neon pelo Marketplace ou reaproveitar um banco PostgreSQL que já tenha.
4. Em **Settings → Environment Variables**, configure as variáveis a seguir no ambiente **Production**. Configure **Preview** também se for usar deployments de teste.

| Variável | Valor |
| --- | --- |
| `DATABASE_URL` | URL de conexão do PostgreSQL. O código também aceita `POSTGRES_URL` quando a integração já fornece essa variável. |
| `CINEMA_ADMIN_KEY` | Senha forte de pelo menos 16 caracteres. Guarde para você e use na tela inicial para abrir uma sala. |

5. Faça o deploy ou redeploy depois de salvar as variáveis. O build já prepara a tabela do cinema.
6. Abra o endereço de produção, digite a senha do anfitrião e clique em **Abrir minha sala**. Em seguida, use **Copiar convite** e mande o link para a convidada. O endereço de produção precisa estar acessível no aparelho dela. O convite protege a sala.

## Rodar no computador

Instale o Node.js 24 e crie um arquivo `.env.local` com os valores do `.env.example`. Depois rode:

```bash
npm ci
npm run db:setup
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000). Para simular a convidada, abra o convite em outro navegador ou em uma janela anônima. O navegador que cria a sala guarda o acesso do anfitrião.

## Reprodução e acesso

- Use vídeos do YouTube que permitem reprodução incorporada. Se o celular bloquear o início automático, toque em **Ativar reprodução neste dispositivo**.
- Uma sala dura até 24 horas a partir da abertura. O anfitrião pode encerrá-la antes ou gerar outro convite. Gerar outro convite revoga o acesso de quem usou o anterior.
- Para criar uma senha aleatória, rode `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"` e salve o valor apenas nas variáveis de ambiente.
