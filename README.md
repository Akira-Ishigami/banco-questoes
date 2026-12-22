# Banco de Questões · PEI

Sistema web para a escola manter um banco de questões compartilhado e produzir avaliações, com fluxo de trabalho entre professores, supervisão/coordenação e direção.

```
Professor(a) cadastra a questão ──► Supervisão revisa ──► questão aprovada entra no banco
                                                              │
Professor(a) monta a prova (automática ou manual) ◄───────────┘
        │
        └──► Supervisão aprova a prova ──► Direção imprime e registra
```

Desenvolvido sem frameworks nem dependências externas: servidor em **Node.js** (apenas módulos nativos) e interface em **HTML, CSS e JavaScript**. Os dados ficam em um único arquivo (`data/db.json`), o que facilita instalação, backup e manutenção na escola.

---

## Sumário

1. [Funcionalidades](#funcionalidades)
2. [Requisitos](#requisitos)
3. [Instalação e execução](#instalação-e-execução)
4. [Primeiro acesso](#primeiro-acesso)
5. [Perfis e permissões](#perfis-e-permissões)
6. [Importação de questões](#importação-de-questões)
7. [Backup](#backup)
8. [Segurança e privacidade](#segurança-e-privacidade)
9. [Estrutura do projeto](#estrutura-do-projeto)
10. [Limitações conhecidas e próximos passos](#limitações-conhecidas-e-próximos-passos)
11. [Licenças e créditos](#licenças-e-créditos)

---

## Funcionalidades

O sistema tem duas partes, separadas no menu e na tela inicial:

- **Banco de questões:** guarda todas as questões da escola (enviadas por arquivo ou escritas na tela). Cada questão é cadastrada uma vez só e passa pela aprovação da coordenação.
- **Gerador de provas:** monta **provas, simulados, recuperação, reforço, listas de exercícios, atividades e trabalhos**. Todos usam as questões aprovadas do banco: a prova não copia a questão, apenas aponta para ela (até ser aprovada, quando a versão é congelada).

### Questões (banco)
- Questões **objetivas** (2 a 6 alternativas, com a alternativa correta marcada) e **discursivas** (enunciado e número de linhas para resposta; a resposta esperada é opcional).
- Classificação obrigatória por **disciplina, série/ano e dificuldade**; assunto, origem, fonte e **valor em pontos** opcionais.
- **Habilidades da BNCC** (ex.: `EF69AR04`) com busca por código ou palavra-chave em um catálogo de **1.397 habilidades** da Educação Infantil e do Ensino Fundamental. Códigos do Ensino Médio (ex.: `EM13LGG101`) são aceitos por digitação. Ao colar um enunciado que já contém o código, o sistema oferece cadastrá-lo.
- Editor com negrito, itálico, sobrescrito, subscrito, listas e **imagens** (inclusive colagem com Ctrl+V). Suporte a questões cujas alternativas estão dentro de uma imagem.
- **Enviar questões por arquivo (forma principal de cadastro):** o professor solta o documento do Word (.docx), com a prova inteira e o gabarito, ou cola o texto; o sistema separa questões, alternativas, códigos BNCC e a resposta certa (gabarito no fim do arquivo, "Resposta: B", "(X)" ou alternativa destacada) e mostra tudo numa tela de conferência. O professor corrige o que precisar e confirma antes de salvar; as questões seguem para a revisão da supervisão.
- **Dificuldade lida do arquivo:** "(Fácil)", "(Média)", "(Difícil)" ou "Nível: médio" na questão, ou títulos de bloco como "QUESTÕES DIFÍCEIS". O sistema só pergunta a dificuldade das questões que vierem sem nível.
- Banco com filtros por disciplina, assunto, série, tipo, dificuldade, origem, autor, situação, **habilidade BNCC** e texto.

### Gerador de provas
- **O que gerar:** prova, simulado, recuperação, reforço, lista de exercícios, atividade ou trabalho (escolhido no primeiro passo de "Gerar prova"; a tela inicial tem atalhos para cada tipo).
- **Geração automática:** sorteio entre questões aprovadas da disciplina, série e dificuldade escolhidas, com filtro opcional por assuntos e **habilidades BNCC**. A dificuldade "Mista" equilibra questões fáceis, médias e difíceis. O sorteio prioriza questões ainda não usadas em outras provas da mesma série. Cada questão pode ser trocada individualmente por outra equivalente.
- **Montagem manual:** o banco abre filtrado para a prova e o professor seleciona as questões.
- Organização da ordem, valor de cada questão com soma automática e verificação contra o valor total, até **4 versões embaralhadas** (A–D) e embaralhamento de alternativas.

### Revisão e fluxo
- Supervisão aprova ou devolve questões e provas com comentário; tudo fica registrado no histórico.
- Prova aprovada fica **congelada**: alterações posteriores no banco não a modificam.
- Fila de impressão para a direção, ordenada pela data de aplicação, com registro da impressão.

### Impressão
- Folha A4 no modelo de cabeçalho da escola: logo do governo e da escola, linhas da instituição, programa (PEI) e quadro com Disciplina, Professor(a), Aluno(a), Turma, Data, título da avaliação, Valor/Nota, Conteúdo e instrução, com borda na página. Linhas e logos são editáveis em *Configurações › Escola e cabeçalho*.
- Marcação de turma quando a prova atende várias turmas e código BNCC antes de cada questão.
- **Fonte configurável** (Arial por padrão; também Times New Roman, Verdana e Public Sans) e tamanho de 11 a 14 pt.
- **Cartão-resposta** e **gabarito do professor** no mesmo formato do cartão, com a alternativa correta preenchida.
- Exportação em PDF pela janela de impressão do navegador ("Salvar como PDF").

### Uso e acessibilidade
- Telas enxutas: menu curto por perfil, tela de **Início** com grandes botões ("Enviar questões", "Fazer uma prova", "Revisar", "Imprimir provas"…) e opções menos usadas recolhidas em "Mais opções".
- **Assistente** em todas as telas: diz, em poucos passos, o que fazer na tela atual, aponta onde clicar ("Mostrar onde") e lê as instruções em voz alta. A direção pode deixá-lo sempre aberto para quem precisar de mais apoio (*Usuários › Editar*), e cada pessoa também pode ligá-lo.
- Acessibilidade no próprio assistente: tamanho do texto (A / A+ / A++), **alto contraste** e leitura dos avisos em voz alta. Navegação por teclado e respeito à preferência de "reduzir animações".
- Interface responsiva para computador, tablet e celular.
- **Ajuda** com passo a passo por perfil e perguntas frequentes.

---

## Requisitos

- **Node.js 22** ou superior ([nodejs.org](https://nodejs.org)).
- Um computador da escola para atuar como servidor, acessível pelos demais na rede local.
- Navegador atualizado (Chrome, Edge ou Firefox) nos computadores dos usuários.

Não é necessário acesso à internet: fontes, ícones e catálogo da BNCC são servidos pelo próprio sistema.

---

## Instalação e execução

```bash
npm install      # opcional — o projeto não possui dependências
npm start        # inicia o servidor (equivale a: node server.js)
```

No Windows também é possível iniciar com duplo clique em `iniciar.bat`.

O terminal exibe os endereços de acesso:

```
Neste computador:   http://localhost:3000
Na rede da escola:  http://192.168.0.10:3000
```

| Comando | Uso |
|---|---|
| `npm start` | Execução normal. |
| `npm run dev` | Desenvolvimento: reinicia ao salvar `server.js` ou `seed.js`. |
| `npm run reset` | Apaga os dados (com o servidor parado). O próximo início recria o banco com os dados de exemplo. |

Para usar outra porta: `PORT=8080 npm start` (PowerShell: `$env:PORT=8080; npm start`).

---

## Primeiro acesso

Na primeira execução (banco vazio) o sistema cria só a configuração da escola e **uma conta da Direção** (login `direcao`) com uma **senha aleatória mostrada uma única vez no terminal**. Entre com ela, troque a senha em *Minha conta* e cadastre os usuários da escola em *Usuários*.

**Dados de demonstração (só para testes):** com `DADOS_EXEMPLO=1` o banco novo vem com contas demo e 103 questões de exemplo. Nunca use isso no banco da escola.

Recomenda-se configurar, nesta ordem: **Configurações › Escola e cabeçalho** (nome, logo, fonte das provas), **Séries e turmas**, **Disciplinas e assuntos** e **Usuários**.

---

## Perfis e permissões

O **Professor** é quem usa o gerador no dia a dia: inclui as questões, monta e **gera** a avaliação pronta. A **Coordenação** revisa, aprova e acompanha. A **Direção** configura e consulta. Padrão (ajustável pela direção em *Configurações › Quem pode fazer o quê*):

| Ação no gerador | Professor | Coordenação | Direção |
|---|---|---|---|
| Definir cabeçalho, prazos (calendário) e acessos | — | Consulta | Configura |
| Incluir questões, pesos, habilidades e gabarito (ou rubrica) | Executa | Orienta (revisa e cuida do banco) | — |
| Organizar a avaliação: ordem, versões A/B e adaptações (AEE) | Executa | Acompanha | — |
| Revisar e liberar para aplicação | Ajusta se pedido | Revisa / aprova | Consulta |
| Gerar a avaliação final (impressão/PDF, cartão-resposta, gabarito) | Executa (as suas) | Pode ver e baixar | Consulta |
| Histórico e relatórios | Das suas avaliações | Acompanhamento da escola | Visão geral |

A direção sempre mantém o acesso a usuários e configurações, para que o sistema não fique sem administrador.

---

## Importação de questões

**Arquivo do Word (professores).** Em *Enviar questões* (menu Questões ou direto no Painel), o professor solta a prova em `.docx` ou cola o texto. A leitura acontece no próprio navegador; nada é salvo antes da conferência na tela. O salvamento é feito de uma vez: se alguma questão tiver problema, nenhuma é gravada e o sistema indica qual corrigir.

**Arquivo JSON (direção).** Em *Configurações › Backup e importação › Importar questões*, o sistema aceita um arquivo JSON no formato:

```json
{
  "questoes": [
    {
      "disciplina": "Arte", "assunto": "Cores", "serie": "6º ano EF", "dificuldade": 1,
      "tipo": "objetiva", "enunciado": "<p>Quais são as cores primárias?</p>",
      "alternativas": [{ "texto": "Vermelho, amarelo e azul", "correta": true }, { "texto": "Roxo" }],
      "bncc": ["EF69AR04"], "valor": 2
    }
  ]
}
```

Disciplinas e assuntos inexistentes são criados automaticamente, e as questões importadas entram como aprovadas.

**Pendrive SmartProfessor.** O script `tools/importar_smartprof.py` converte o banco do pendrive (SQLite + arquivos RTF, com conversão das imagens WMF) para esse formato. O arquivo convertido (`importacao/questoes_smartprof.json`, 698 questões) é gerado localmente e **não é publicado no repositório**, por ser material licenciado.

```bash
python tools/importar_smartprof.py D:\MOD2\DB questoes_smartprof.json
```

**Catálogo da BNCC.** O arquivo `public/dados/bncc.json` foi gerado a partir do documento oficial da BNCC pelo script `tools/extrair_bncc.py` e pode ser regenerado com uma versão mais recente do documento.

---

## Banco de dados na nuvem (Supabase) e Vercel

Sem configuração, os dados ficam em `data/db.json`. Para guardar no Supabase:

1. No Supabase, abra **SQL Editor → New query**, cole o conteúdo de [`supabase/banco-questoes.sql`](supabase/banco-questoes.sql) e clique em **Run**. Isso cria só a tabela `bq_dados` (protegida: a chave pública não acessa); as outras tabelas do projeto não são alteradas.
2. Copie `.env.example` para `.env` e preencha `SUPABASE_URL`, `SUPABASE_SECRET_KEY` e `SESSION_SECRET`. O `.env` nunca vai para o GitHub.
3. Inicie o servidor. Na primeira vez, se a tabela estiver vazia, os dados de `data/db.json` são enviados automaticamente.

**Vercel:** o projeto já tem `vercel.json` e `api/index.js`. Em *Settings → Environment Variables*, cole o conteúdo do `.env` (sem `PORT`). Na Vercel os dados precisam estar no Supabase. A função roda em São Paulo (`gru1`), perto do banco.

**Como os dados são gravados no Supabase:** pelas funções `bq_carregar`, `bq_gravar`, `bq_versao` e `bq_manter_ativo` (criadas pelo mesmo SQL; rode o arquivo de novo após atualizar o sistema). A gravação é tudo ou nada e recusa alterações cruzadas: se duas pessoas salvarem a mesma coisa ao mesmo tempo, uma recebe o aviso para recarregar e refazer — nada é perdido. Não há limite de 1000 linhas.

**Manter o banco ativo:** o plano grátis do Supabase pausa projetos parados. Na Vercel, um agendamento diário (`crons` no `vercel.json`) chama `/api/manter-ativo`; defina `CRON_SECRET` nas variáveis da Vercel para que só ela possa chamar. No servidor local, se passar 24 horas sem uso, o próprio servidor envia o sinal.

## Pasta da escola no Google Drive

Os arquivos colocados numa pasta do Google Drive aparecem em **Enviar questões → Pasta da escola no Google Drive**, com os botões *Puxar* e *Puxar todos os novos*. Aceita Word (.docx), Google Docs (convertido para .docx) e .txt; as questões passam pela conferência normal. O sistema marca cada arquivo como *Novo*, *Já puxado (quando e por quem)* ou *Alterado depois de puxado*.

Configuração (uma vez):

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie um projeto (grátis) e ative a **Google Drive API**.
2. Em *IAM e administrador → Contas de serviço*, crie uma conta de serviço e, em *Chaves*, adicione uma chave do tipo **JSON** (baixa um arquivo).
3. No Google Drive, crie a pasta da escola e **compartilhe com o e-mail da conta de serviço** (termina em `iam.gserviceaccount.com`) como **Leitor**.
4. No `.env` (e na Vercel): `GOOGLE_CREDENCIAIS` = conteúdo do arquivo JSON numa linha só (ou em base64) e `GOOGLE_DRIVE_PASTA` = o endereço ou o ID da pasta.

A conta de serviço só enxerga essa pasta e só tem leitura. O navegador baixa os arquivos direto do Google com uma chave de acesso que vale 1 hora.

## Backup

Todo o conteúdo do sistema (usuários, questões, provas e configurações) está em `data/db.json`.

- **Pelo sistema:** *Configurações › Backup e importação › Baixar backup*. Recomenda-se fazer semanalmente e guardar fora do servidor.
- **Restauração:** na mesma tela. Antes de restaurar, o sistema salva uma cópia do estado atual em `data/`.
- O arquivo é gravado de forma atômica (arquivo temporário + renomeação), o que evita corrompê-lo em caso de queda de energia durante a gravação.

---

## Segurança e privacidade

- Senhas armazenadas com **scrypt** e sal individual; nunca são guardadas em texto.
- Sessão por cookie `HttpOnly` e `SameSite=Lax`, com validade de 12 horas.
- **Bloqueio temporário** de 15 minutos após 8 tentativas de senha incorretas seguidas no mesmo computador.
- Todas as permissões são verificadas no servidor, não apenas na interface.
- Conteúdo das questões é sanitizado antes de ser exibido (sem scripts ou atributos perigosos).
- Cabeçalhos de segurança (Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, Referrer-Policy).
- Nenhum recurso é carregado de serviços externos: o sistema não envia dados de uso a terceiros.

**Recomendação:** utilize o sistema apenas na rede interna da escola. Para acesso pela internet, publique-o atrás de um proxy reverso com HTTPS.

---

## Estrutura do projeto

```
server.js                 servidor HTTP, API, regras de negócio e permissões
seed.js                   criação do banco na primeira execução
dados-exemplo.js          questões de exemplo e habilidades BNCC por assunto
data/db.json              banco de dados (criado automaticamente)
public/
  index.html
  css/app.css             interface (identidade visual do PEI)
  css/impressao.css       folhas A4: prova, cartão-resposta e gabarito
  fonts/                  Public Sans (hospedada localmente) e licença
  dados/bncc.json         catálogo de habilidades da BNCC
  img/                    logo e ícone do PEI
  js/app.js               login, navegação, menu por perfil e tela de início
  js/assistente.js        assistente de cada tela e ajustes de acessibilidade
  js/leitor-questoes.js   leitura de questões de arquivos do Word ou texto
  js/estado.js            estado global, componentes compartilhados e prova em montagem
  js/ui.js                utilitários: modal, avisos, editor de texto, sanitização
  js/icones.js            conjunto de ícones SVG
  js/bncc.js              catálogo, busca e campo de habilidades BNCC
  js/sorteio.js           algoritmo de geração automática de provas
  js/telas/               telas: banco, questão, provas, revisão, impressão, administração, tutorial
tools/
  importar_smartprof.py   conversor do pendrive SmartProfessor
  extrair_bncc.py         gerador do catálogo da BNCC
importacao/               arquivos prontos para importar
```

---

## Limitações conhecidas e próximos passos

| Limitação atual | Evolução sugerida |
|---|---|
| Banco em arquivo JSON, adequado a uma escola | Migrar para SQLite ou PostgreSQL ao atender várias escolas |
| Sessões em memória: reiniciar o servidor desconecta os usuários | Persistir sessões no banco |
| Sem HTTPS nativo | Proxy reverso com certificado (ex.: Caddy, Nginx) |
| Imagens armazenadas dentro do banco (reduzidas a 900 px) | Armazenamento de arquivos separado |
| Fórmulas matemáticas apenas como imagem | Editor de fórmulas (ex.: MathML/LaTeX) |

---

## Licenças e créditos

- **Public Sans** — fonte de uso livre (SIL Open Font License 1.1), desenvolvida pela GSA/USWDS. Licença em `public/fonts/LICENCA-PublicSans.md`.
- **BNCC** — Base Nacional Comum Curricular, documento público do Ministério da Educação.
- **Logo do PEI** — Programa de Educação Integral; utilizado para identificação institucional das escolas participantes.
- **Conteúdo do SmartProfessor** — material licenciado pela Smart Editora; uso restrito à escola detentora da licença.
