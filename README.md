# XYN Store

Loja digital da XYN para Counter-Strike 2. O repositório contém a interface estática publicada no GitHub Pages e a implementação de uma integração Supabase com checkout PIX manual nesta branch.

## Estado da publicação

- **Site publicado:** [oracitomioka.github.io/xyn-store](https://oracitomioka.github.io/xyn-store/). A publicação ainda usa o protótipo estático legado: login e administração são demonstrações locais, sem banco, autenticação segura, checkout ou processamento real de pedidos. Não use para contas ou dados reais.
- **Esta branch:** implementa frontend, schema/RLS, Edge Functions e automação de build, mas ainda não foi publicada nem configurada em um projeto Supabase. O checkout manual exige a chave PIX pública nas variáveis do GitHub Actions.
- **Domínio próprio:** `xynstore.com.br` está pendente de DNS e verificação/HTTPS no GitHub Pages. Até isso estar concluído, use apenas o endereço publicado acima.
- O projeto Railway é uma hospedagem separada e não é atualizado por esta publicação do GitHub Pages.

Não há conta ou senha administrativa padrão. O papel de admin é atribuído somente por `auth.users.raw_app_meta_data.role` e validado no banco; não é concedido pelo navegador.

## Implementado nesta branch

- Frontend estático integrado ao Supabase Auth, Database e Storage; catálogo, área do cliente, pedidos e licenças.
- CRUD de produtos e upload privado, autorizado pelo papel administrativo conferido no servidor.
- Pedido idempotente, com preço calculado pelo banco e vinculado à conta autenticada.
- Checkout PIX manual: mostra e permite copiar a chave pública configurada, valor calculado no servidor, e permite ao cliente solicitar conferência.
- Painel admin lista os pedidos aguardando e permite confirmá-los. A confirmação exige sessão admin validada no Postgres e libera a licença uma única vez.
- Downloads privados com links assinados de curta duração.
- Workflow GitHub Actions para testar, compilar e publicar o frontend após integração/configuração.

O checkout **não consulta o Nubank nem verifica comprovantes**. A solicitação do cliente não libera o produto: o admin precisa confirmar o recebimento no banco antes de liberar a licença. Não há confirmação, reembolso ou conciliação automática. A implementação ainda precisa ser instalada e validada em serviços reais antes de receber pagamentos.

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

4. Publique as Edge Functions de pedido e download:

   ```powershell
   supabase functions deploy create-manual-order
   supabase functions deploy download-entitlement
   ```

   Ambas exigem JWT Supabase. A função de criação valida a sessão e e-mail confirmado; o Postgres calcula o valor e valida a propriedade do pedido.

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

## Chave PIX pública e confirmação manual

1. Nas configurações do repositório, abra **Settings → Secrets and variables → Actions → Variables** e crie:
   - `PIX_PHONE_KEY`: a chave de telefone escolhida para recebimento. Ela é intencionalmente exibida publicamente no checkout e será incluída no frontend compilado. Não coloque dados bancários adicionais nessa variável.
2. O cliente transfere o valor exato mostrado e seleciona **Já paguei — solicitar conferência**. O pedido muda para aguardando conferência, sem liberar o produto.
3. No painel administrativo, confira o recebimento diretamente no Nubank e só então use **Confirmar recebimento**. O banco confirma o papel administrativo, impede atualizações diretas pelo cliente e libera a licença de forma idempotente.

Não confie no botão do cliente, em comprovantes enviados ao site ou em qualquer informação enviada pelo navegador para verificar pagamento. A solicitação apenas coloca o pedido na fila do painel. Não compartilhe dados de acesso do Nubank ou credenciais Supabase no chat, no código ou em arquivos públicos.

## GitHub Pages e domínio

Antes de integrar à `main`, configure as variáveis públicas em **Settings → Secrets and variables → Actions → Variables**:

- `SUPABASE_URL`: URL HTTPS do projeto Supabase.
- `SUPABASE_PUBLISHABLE_KEY`: chave `sb_publishable_...` ou legada `anon`.
- `PIX_PHONE_KEY`: chave de telefone PIX que será exibida publicamente no checkout.

A chave publicável e a chave PIX são entregues ao navegador; a segurança do backend depende de autenticação, RLS e funções Postgres. Nunca coloque chaves secret/service-role, senhas bancárias ou outros segredos nas variáveis públicas.

Selecione **GitHub Actions** como origem em **Settings → Pages → Build and deployment**. Depois da integração, verifique o workflow e teste cadastro, confirmação de e-mail, login, CRUD admin, RLS com conta comum, pedido PIX e confirmação admin. A branch atual ainda não foi publicada; a publicação existente continua sendo o protótipo legado. GitHub Pages hospeda somente o frontend; o projeto Railway é independente.

Para ativar `xynstore.com.br`, configure os registros indicados por GitHub Pages no provedor DNS e conclua a verificação de domínio e HTTPS em **Settings → Pages**. O domínio não está ativo até a propagação e a ativação do HTTPS.

## Verificações automatizadas

```powershell
node --test tests/*.test.js
node --check app.js
```
