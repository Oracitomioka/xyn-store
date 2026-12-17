# XYN Store

Loja digital da XYN para Counter-Strike 2. O repositório contém a interface estática atualmente publicada no GitHub Pages.

## Estado atual

- O site e as telas de navegação/catálogo são frontend estático.
- Login, cadastro e painel administrativo são apenas demonstrações no navegador; não use para contas, pagamentos ou dados reais.
- O catálogo publicado ainda não está conectado a um banco de dados ou painel administrativo real.
- Supabase, autenticação segura, pagamentos PIX e processamento de pedidos não estão configurados nem ativos nesta publicação.
- O projeto Railway é uma hospedagem separada e não é atualizado por esta publicação do GitHub Pages.
- A integração Supabase/Mercado Pago está em desenvolvimento numa branch separada e não está publicada.

## Domínio

A configuração do domínio personalizado `xynstore.com.br` está pendente dos registros DNS e da verificação de domínio no GitHub Pages. Até a propagação e a ativação do HTTPS, não divulgue o domínio como endereço ativo.

## Segurança

Não publique senhas, tokens privados ou chaves de serviço no frontend, neste repositório ou no histórico do Git. Uma loja real precisa de autenticação e autorização no servidor e validação de pagamento por backend.