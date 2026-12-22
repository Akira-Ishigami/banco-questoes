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

-- ---------------------------------------------------------------------------
-- Funções do servidor (v2). Pode rodar este arquivo de novo: tudo é "create or replace".
-- ---------------------------------------------------------------------------

-- linha de versão: muda (n + 1) a cada gravação; os servidores comparam para saber se precisam recarregar
insert into public.bq_dados (tipo, id, valor, ordem)
values ('meta', 'versao', '{"n": 1}', 0)
on conflict (tipo, id) do update
  set valor = case when public.bq_dados.valor ? 'n' then public.bq_dados.valor else '{"n": 1}'::jsonb end;

-- Carrega tudo de uma vez (a API do Supabase devolve no máximo 1000 linhas por consulta; aqui não há limite)
create or replace function public.bq_carregar()
returns jsonb
language sql stable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'id', id, 'valor', valor, 'ordem', ordem, 'em', atualizado_em)
                            order by ordem, tipo, id), '[]'::jsonb)
  from public.bq_dados
  where tipo not in ('copia', 'imagem'); -- imagens das questões são lidas uma a uma, quando a tela pede
$$;

-- Versão atual (pergunta barata, feita a cada pedido)
create or replace function public.bq_versao()
returns bigint
language sql stable
set search_path = public
as $$
  select coalesce((valor->>'n')::bigint, 0) from public.bq_dados where tipo = 'meta' and id = 'versao';
$$;

-- Grava de uma vez só (tudo ou nada), uma gravação por vez.
-- mudancas: [{tipo, id, valor, ordem, em}]  em = atualizado_em que o servidor conhecia (null = linha nova)
-- remover:  [{tipo, id, em}]
-- Se alguém alterou a mesma linha depois que o servidor a leu, nada é gravado (erro "bq_conflito").
create or replace function public.bq_gravar(mudancas jsonb, remover jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  m jsonb;
  atual timestamptz;
  agora timestamptz := clock_timestamp();
  nova bigint;
begin
  -- trava a linha de versão: dois servidores nunca gravam ao mesmo tempo
  perform 1 from public.bq_dados where tipo = 'meta' and id = 'versao' for update;

  for m in select * from jsonb_array_elements(coalesce(mudancas, '[]'::jsonb)) loop
    select atualizado_em into atual from public.bq_dados where tipo = m->>'tipo' and id = m->>'id' for update;
    if found then
      if m->>'em' is null or atual <> (m->>'em')::timestamptz then
        raise exception 'bq_conflito: % % foi alterado por outra pessoa', m->>'tipo', m->>'id';
      end if;
      update public.bq_dados
        set valor = m->'valor', ordem = coalesce((m->>'ordem')::bigint, ordem), atualizado_em = agora
        where tipo = m->>'tipo' and id = m->>'id';
    else
      if m->>'em' is not null then
        raise exception 'bq_conflito: % % foi apagado por outra pessoa', m->>'tipo', m->>'id';
      end if;
      insert into public.bq_dados (tipo, id, valor, ordem, atualizado_em)
        values (m->>'tipo', m->>'id', m->'valor', coalesce((m->>'ordem')::bigint, 0), agora);
    end if;
  end loop;

  for m in select * from jsonb_array_elements(coalesce(remover, '[]'::jsonb)) loop
    select atualizado_em into atual from public.bq_dados where tipo = m->>'tipo' and id = m->>'id' for update;
    if found then
      if m->>'em' is not null and atual <> (m->>'em')::timestamptz then
        raise exception 'bq_conflito: % % foi alterado por outra pessoa', m->>'tipo', m->>'id';
      end if;
      delete from public.bq_dados where tipo = m->>'tipo' and id = m->>'id';
    end if;
  end loop;

  update public.bq_dados
    set valor = jsonb_build_object('n', coalesce((valor->>'n')::bigint, 0) + 1), atualizado_em = agora
    where tipo = 'meta' and id = 'versao'
    returning (valor->>'n')::bigint into nova;
  if nova is null then
    insert into public.bq_dados (tipo, id, valor, ordem, atualizado_em) values ('meta', 'versao', '{"n": 1}', 0, agora);
    nova := 1;
  end if;

  return jsonb_build_object('n', nova, 'em', agora);
end;
$$;

-- Mantém o projeto ativo (o plano grátis do Supabase pausa projetos parados). Chamada 1x por dia pela Vercel.
create or replace function public.bq_manter_ativo()
returns jsonb
language sql
set search_path = public
as $$
  insert into public.bq_dados (tipo, id, valor, ordem, atualizado_em)
  values ('meta', 'ping', jsonb_build_object('em', now()), 0, now())
  on conflict (tipo, id) do update set valor = excluded.valor, atualizado_em = excluded.atualizado_em
  returning jsonb_build_object('ok', true, 'em', atualizado_em);
$$;

-- só o servidor (service_role) chama as funções; a chave pública e as contas do Gerador não
revoke all on function public.bq_carregar() from public, anon, authenticated;
revoke all on function public.bq_versao() from public, anon, authenticated;
revoke all on function public.bq_gravar(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.bq_manter_ativo() from public, anon, authenticated;
grant execute on function public.bq_carregar() to service_role;
grant execute on function public.bq_versao() to service_role;
grant execute on function public.bq_gravar(jsonb, jsonb) to service_role;
grant execute on function public.bq_manter_ativo() to service_role;
