-- Banco de Questões: tabela própria no Supabase.
-- Rode uma vez em: Supabase → SQL Editor → New query → cole tudo → Run.
-- Cria SÓ a tabela bq_dados; não altera nenhuma outra tabela do projeto.

create table if not exists public.bq_dados (
  tipo text not null,          -- usuario | questao | prova | chave (config, numeração) | meta | copia
  id text not null,
  valor jsonb not null,
  ordem bigint not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (tipo, id)
);

-- Protegida: só o servidor do sistema (chave secreta) lê e grava.
-- A chave pública (anon) e usuários logados no Supabase não têm acesso.
alter table public.bq_dados enable row level security;
alter table public.bq_dados force row level security;
revoke all on table public.bq_dados from public, anon, authenticated;
grant all on table public.bq_dados to service_role;

-- Este projeto Supabase também guarda o Gerador de Horários (tabelas turmas, disciplinas, professores,
-- horarios_gerados, profiles… com contas do Supabase Auth). Os dois sistemas ficam separados:
--  - o Banco de Questões tem logins próprios (dentro de bq_dados), não usa o Supabase Auth;
--  - contas do Gerador (anon/authenticated) não têm nenhum acesso a bq_dados;
--  - o servidor do Banco de Questões só lê e grava bq_dados.
comment on table public.bq_dados is
  'Banco de Questões (EEEFM Deputado Genival Nunes da Costa) — tabela exclusiva deste sistema. '
  'Acesso só pelo servidor (service_role). Não usar no Gerador de Horários. Não criar políticas para anon/authenticated.';
