# Atlas Pay

Gateway de cobranças Pix sobre a Woovi. **Travado no sandbox**: não movimenta dinheiro real.

| Endereço | Para quem |
|---|---|
| `/` | Página inicial |
| `/painel` | Lojista: cobranças, chaves de API, webhook, senha |
| `/admin` | Você: aprovar lojistas, taxas, auditoria |
| `/pagar/:id` | Cliente final: QR Code e confirmação |
| `/docs` | Desenvolvedores: documentação da API |

## Variáveis no Netlify

- `WOOVI_APP_ID`: AppID da API do sandbox
- `ATLAS_CODE`: código do administrador, 12 caracteres ou mais

Depois de mudar uma variável, faça um novo deploy. Nunca coloque chaves no código.

## Primeiros passos

1. Entre em `/admin` com o `ATLAS_CODE`. Em Configuração, ative o aviso da Woovi.
2. Crie uma conta de lojista em `/painel` e aprove em `/admin`.
3. Gere uma cobrança. Para simular o pagamento, abra a cobrança no painel da Woovi.

## Código

- `netlify/functions/api.mjs`: rotas e controle de acesso
- `lib/security.mjs`: senhas (scrypt), limites, validações, webhooks assinados
- `lib/charges.mjs`: criação, baixa e totais
- `lib/account.mjs`: saldo, PIN, envio de Pix e devoluções
- `lib/advances.mjs`: antecipação de recebíveis, analisada à mão em `/admin`
- `lib/store.mjs`: Netlify Blobs
- `npm test`: testes automáticos

## Antes de usar dinheiro real

- Conta própria por lojista (BaaS) e taxa pelo Split Partner da Woovi. Hoje tudo cai em uma conta só, e a taxa é apenas calculada.
- Conferir o nome do dono da chave antes do envio, limite noturno e contestação (MED)
- Antecipação: contrato de cessão, conferência das notas e orientação de advogado e contador
- Contrato com a instituição autorizada e revisão jurídica
- Banco de dados transacional (PostgreSQL) no lugar do Netlify Blobs, com backup
- Confirmação de e-mail e verificação em duas etapas
- Nova tentativa automática de webhooks e conciliação diária
- Termos de uso, política de privacidade (LGPD) e teste de invasão independente
