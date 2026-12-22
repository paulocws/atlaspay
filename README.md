# Atlas Play

Painel para testar cobranças Pix no **sandbox** da Woovi. Não movimenta dinheiro real.

## Publicar

1. Crie um repositório novo no GitHub e envie estes arquivos.
2. No Netlify, crie um site a partir desse repositório. Arrastar a pasta para o Netlify não serve, porque o servidor (`netlify/functions`) não é publicado.
3. No site do Netlify, em variáveis de ambiente, cadastre:
   - `WOOVI_APP_ID`: a chave AppID da API do sandbox (Woovi > API/Plugins)
   - `ATLAS_CODE`: um código de acesso criado por você, com 12 caracteres ou mais
4. Publique de novo para as variáveis valerem.
5. Abra o site, clique em **Conectar ao sandbox** e digite o `ATLAS_CODE`.

Nunca coloque a chave da Woovi no código, no GitHub ou em conversas.

## O que faz

- Mostra o saldo da conta de teste
- Cria cobrança Pix com QR Code e copia e cola
- Consulta o status a cada 5 segundos, por até 5 minutos
- Mostra o que foi enviado e recebido em cada chamada

Sem conexão, abre em modo demonstração, com dados fictícios.

## Ainda não faz

- Receber webhook (o status vem por consulta)
- Cadastro de lojistas, contas BaaS e divisão de taxas
- Enviar Pix
- Produção: o endereço está travado no sandbox
