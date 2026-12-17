# XYN Store

Loja digital da XYN para Counter-Strike 2. O repositório contém a interface estática publicada no GitHub Pages e uma integração Supabase/Mercado Pago em desenvolvimento nesta branch.

## Estado da publicação

- **Site publicado:** [oracitomioka.github.io/xyn-store](https://oracitomioka.github.io/xyn-store/). A publicação atual ainda usa o protótipo estático legado: login e administração são demonstrações locais, sem banco, autenticação segura, checkout ou processamento real de pedidos. Não use para contas ou dados reais.
- **Esta branch:** implementa a integração de frontend, schema/RLS, Edge Functions e automação de build descritos abaixo, mas ainda não foi publicada nem configurada em um projeto Supabase/Mercado Pago.
- **Domínio próprio:** `xynstore.com.br` está pendente de configuração DNS e verificação/HTTPS no GitHub Pages. Até isso estar concluído, use apenas o endereço publicado acima.
- O projeto Railway é uma hospedagem separada e não é atualizado por esta publicação do GitHub Pages.

Não há conta ou senha administrativa padrão. Nesta implementação, o papel administrativo é atribuído somente por `auth.users.raw_app_meta_data.role` e validado por RLS; não é concedido pelo navegador.

## Implementado nesta branch

- Frontend estático integrado ao Supabase Auth, Database e Storage; catálogo, área do cliente, pedidos e licenças.
- CRUD de produtos e upload privado, autorizado pelo papel de admin validado no servidor.
- Pedido com preço calculado no banco e chave idempotente.
- Pagamento PIX iniciado no servidor e webhook que verifica a assinatura, consulta o pagamento diretamente ao Mercado Pago e só então concede acesso.
- Downloads privados com links assinados de curta duração; reembolsos e chargebacks revogam a licença.
- Workflow GitHub Actions para testar, compilar e publicar o frontend após integração e configuração.

Esses recursos ainda precisam ser aplicados, configurados e testados em serviços reais antes de receber pagamentos. Nenhum segredo do Mercado Pago ou chave Supabase privilegiada deve ser colocado no frontend, neste repositório ou no histórico do Git.

## Configuração do Supabase

1. Crie um projeto Supabase e configure **Authentication → URL Configuration**:
   - Site URL: `https://oracitomioka.github.io/xyn-store/`
   - Redirect URL adicional: `https://oracitomioka.github.io/xyn-store/**`
2. Em **Authentication → Providers → Email**, mantenha a confirmação de e-mail ativada e configure o envio de e-mail para produção.
3. Instale e autentique a [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). Vincule o projeto e aplique o schema:

   ```powershell
   supabase login
   supabase link --project-ref SEU_PROJECT_REF
   supabase db push
   ```

4. Publique as Edge Functions:

   ```powershell
   supabase functions deploy create-pix-payment
   supabase functions deploy order-status
   supabase functions deploy download-entitlement
   supabase functions deploy mercadopago-webhook --no-verify-jwt
   ```

   O webhook não exige JWT Supabase do gateway porque o Mercado Pago não envia um; a função exige assinatura HMAC válida, consulta o pagamento na API do Mercado Pago e só então atualiza o pedido. As funções de usuário exigem e validam uma sessão Supabase.

5. Cadastre uma conta usando um e-mail que você controla. Só então promova-a pelo **SQL Editor do Supabase**, substituindo o endereço:

   ```sql
   update auth.users
   set raw_app_meta_data =
     coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
   where lower(email) = lower('ADMIN_EMAIL');

   select email, raw_app_meta_data ->> 'role' as role
   from auth.users
   where lower(email) = lower('ADMIN_EMAIL');
   ```

   Confirme que apenas uma linha foi atualizada e que o papel retornado é `admin`. Encerre e inicie a sessão dessa conta novamente para obter um token atualizado. Não conceda o papel via `user_metadata`, formulário público ou variável de frontend.

6. Configure secrets em **Edge Function Secrets** no Dashboard:
   - `MERCADOPAGO_ACCESS_TOKEN`: token privado da aplicação Mercado Pago.
   - `MERCADOPAGO_WEBHOOK_SECRET`: segredo de assinatura configurado para notificações da aplicação Mercado Pago.

   O Supabase injeta a chave privilegiada nas Edge Functions. Nunca a copie para o navegador, GitHub Pages ou variáveis públicas. Não compartilhe secrets pelo chat.

## Mercado Pago PIX

1. Crie uma aplicação em **Suas integrações** no Mercado Pago e comece com credenciais de teste.
2. Configure a notificação HTTPS para `https://SEU_PROJECT_REF.supabase.co/functions/v1/mercadopago-webhook` e habilite o evento de pagamento (`payment` para a API `/v1/payments`).
3. Cadastre o segredo de assinatura da aplicação como `MERCADOPAGO_WEBHOOK_SECRET` e o token de teste como `MERCADOPAGO_ACCESS_TOKEN`. Não use um segredo inventado nem o access token como assinatura.
4. Teste pagamentos e callbacks de ponta a ponta e confira pedido, status e licença no Supabase.
5. Só depois de aprovação operacional, substitua pelas credenciais de produção e configure os webhooks de produção. Valide compras, rejeições, expiração, reembolso, callback repetido e confirmação atrasada antes de abrir vendas.

O preço é calculado no banco e o navegador não determina o valor cobrado. Uma licença só é criada após confirmação servidor-servidor de um pagamento PIX aprovado com ID, moeda e valor correspondentes. A confirmação repetida é idempotente; reembolso/chargeback revoga acesso. O bucket `product-files` é privado, limitado a 50 MiB, e downloads são URLs assinadas por 60 segundos.

## GitHub Pages e domínio

Faça esta integração somente quando o Supabase e o Mercado Pago estiverem configurados e testados. Antes de integrar:

1. Em **Settings → Secrets and variables → Actions → Variables**, crie `SUPABASE_URL` com a URL HTTPS do projeto e `SUPABASE_PUBLISHABLE_KEY` com uma chave pública `sb_publishable_...` ou legada `anon`. A chave pública não substitui RLS; não coloque chaves secret/service-role nessas variáveis.
2. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions** como source. O workflow monta apenas arquivos estáticos e testa o frontend. Sem as variáveis públicas, deixa placeholders e desabilita autenticação e compra.
3. Depois da integração à `main`, verifique o workflow e a URL publicada. Teste cadastro/confirmação de e-mail, login, CRUD admin, RLS com conta comum, PIX e webhook usando primeiro credenciais de teste.
4. Para ativar `xynstore.com.br`, configure no provedor DNS os registros indicados por GitHub Pages para o domínio raiz e conclua a verificação de domínio e HTTPS em **Settings → Pages**. O domínio permanece pendente até propagação e HTTPS ativo.

GitHub Pages hospeda somente o frontend. Segredos, autorização privilegiada, atualização de pedidos e validação de pagamento permanecem nas Edge Functions/Postgres do Supabase. A implantação desta branch ainda não está ativa. A publicação atual continua sendo o protótipo legado; o projeto Railway é independente.

## Verificações automatizadas

```powershell
node --test tests/*.test.js
node --check app.js
```
