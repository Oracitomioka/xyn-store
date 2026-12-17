# XYN Store

Loja digital da XYN para Counter-Strike 2. Esta branch `main` contém o frontend estático atualmente publicado no GitHub Pages.

## Site público

https://oracitomioka.github.io/xyn-store/

## Estado atual

- O site e as telas de navegação/catálogo estão publicados como frontend estático.
- Login, cadastro e painel de administração ainda são apenas demonstrações no navegador; não use para contas, pagamentos ou dados reais.
- O catálogo publicado ainda não está conectado a um banco de dados ou painel administrativo real.
- Supabase, autenticação segura, pagamentos PIX e processamento de pedidos não estão configurados nem ativos nesta publicação.
- O projeto Railway em `xyn-store-production.up.railway.app` é uma hospedagem separada e não é atualizado por esta publicação do GitHub Pages.

Uma implementação com backend Supabase e integração de PIX está em desenvolvimento em uma branch separada. Ela só será considerada disponível após revisão, integração ao `main`, configuração dos serviços e validação em produção.

## Prévia local

A partir da raiz do repositório, execute:

```powershell
python -m http.server 4173
```

Abra http://localhost:4173.

## Segurança

Não publique senhas, tokens privados ou chaves de serviço no frontend, neste repositório ou no histórico do Git. Uma loja real precisa de autenticação e autorização no servidor e validação de pagamento por backend.