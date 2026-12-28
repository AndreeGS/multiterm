# MultiTerm

Central visual para executar e acompanhar varios terminais/agentes ao mesmo tempo
(Claude Code, Codex CLI, Gemini CLI, `npm run dev`, `docker compose up`, ...).

Nao e um substituto do terminal do sistema: e um painel unico onde cada projeto
tem o seu shell real, com indicador de atividade.

## Stack

| Camada | Escolha | Motivo |
| --- | --- | --- |
| Shell real | [`node-pty`](https://github.com/microsoft/node-pty) | PTY de verdade em Linux/macOS/Windows (ConPTY). Da stdin/stdout/stderr, sinais, resize e job control — o mesmo que o VS Code usa. |
| Emulador | [`xterm.js`](https://xtermjs.org) | ANSI, 256/true color, cursor, mouse, scrollback, links. |
| Desktop | Electron 44 | Acesso direto a processos do SO, uma unica janela. Testado no Linux; macOS e Windows devem funcionar (node-pty e Electron suportam), mas ainda nao foram validados e nao ha instalador para eles. |
| Build | esbuild | Build completo em ~80ms, um arquivo de configuracao. |

## Instalacao

### Pelo pacote (recomendado)

Baixe o `.deb` ou o `.AppImage` da pagina de
[Releases](https://github.com/AndreeGS/multiterm/releases) — nao precisa de
Node, git nem compilador.

**Debian / Ubuntu (.deb)** — instala em `/opt/MultiTerm`, poe o MultiTerm no
menu e o comando `multiterm` no PATH, com o sandbox do Chromium configurado:

```bash
sudo apt install ./multiterm_0.4.0_amd64.deb
```

**Qualquer distro (AppImage)** — um arquivo so, sem instalar:

```bash
chmod +x MultiTerm-0.4.0-x86_64.AppImage
./MultiTerm-0.4.0-x86_64.AppImage
```

No Ubuntu 22.04+ o AppImage precisa da libfuse2 (`sudo apt install libfuse2t64`
no 24.04, `libfuse2` no 22.04); sem ela, prefira o `.deb`.

**Atualizacoes**: instalado pelo `.deb` ou pelo AppImage, o app procura versoes
novas nas Releases a cada 6 horas e baixa em segundo plano; quando termina,
aparece `⬆ v<versao>` na barra, e clicar reinicia atualizando (os terminais
fecham: restaure a sessao depois). No AppImage o proprio arquivo e trocado; no
`.deb` o sistema pede a senha de administrador. Da para desligar em
Configuracoes. Instalado pelo codigo, quem atualiza e o `git pull`.

Seus dados (`~/.config/multiterm`) sao os mesmos em qualquer forma de
instalacao. Se voce usava o `npm run app:install`, rode `npm run app:uninstall`
antes: o atalho dele, em `~/.local`, tem prioridade sobre o do pacote.

Para gerar os pacotes localmente: `npm run dist` (saem em `release/`). Uma tag
`v*` publicada no GitHub gera a Release automaticamente. Ela leva o `latest-linux.yml`, que e o
que o auto-update dos apps instalados le. Para testar o update sem publicar, rode
o app empacotado com `MULTITERM_UPDATE_FEED=<url de uma pasta com o
latest-linux.yml e o AppImage novo>`.

### A partir do codigo

```bash
npm install       # compila o node-pty para o ABI do Electron (postinstall)
npm run app:install
```

`app:install` integra o app ao Linux, sem sudo e sem tocar em `/usr`:

- atalho no menu de aplicativos, com icone (`~/.local/share/applications`)
- comando `multiterm`, chamavel de qualquer diretorio (`~/.local/bin`)
- icones 64/128/256/512 no tema hicolor

Depois disso e so procurar "MultiTerm" no menu, ou digitar `multiterm`.
Para desfazer: `npm run app:uninstall`.

O lancador (`bin/multiterm`) compila o bundle se estiver faltando e detecta se o
`chrome-sandbox` tem setuid root — se nao tiver, ele mesmo passa `--no-sandbox`,
entao o Chromium nunca aborta na sua cara. Se preferir o sandbox ligado, ajuste
uma vez:

```bash
sudo chown root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Outros comandos:

```bash
npm start          # roda direto do diretorio do projeto
npm run dev        # abre com DevTools
npm run typecheck  # tsc --noEmit (main) e o renderer sem tipos do Node
npm run lint       # eslint: promessas soltas e afins
npm run check      # typecheck + lint + test (o que o CI roda antes do smoke)
npm test           # testes unitarios do dominio (node:test, sem Electron)
npm run smoke      # teste de integracao do PTY (headless, dentro do Electron)
```

## Atalhos

| Atalho | Acao |
| --- | --- |
| `Ctrl+T` | Novo terminal (fora do foco de um terminal) |
| `Ctrl+Shift+T` | Novo terminal (sempre) |
| `Ctrl+Shift+N` | Novo bloco de notas |
| `Ctrl+Shift+L` | Nova lista de tarefas |
| `Ctrl+Shift+E` | Abrir um documento `.md` do projeto |
| `Ctrl+Shift+W` | Fechar o painel em foco |
| `Ctrl+Shift+M` | Maximizar / restaurar o painel em foco |
| `F2` | Renomear o painel em foco |
| `Ctrl+Shift+P` | Paleta: ir para qualquer painel ou executar qualquer acao |
| `Alt+1` … `Alt+9` | Ir direto para o painel N (segurar `Alt` mostra os numeros) |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Aba (painel) seguinte / anterior; `Ctrl+PageDown` / `Ctrl+PageUp` fazem o mesmo |
| `Ctrl+Shift+A` | Proximo terminal aguardando voce (troca de workspace se preciso) |
| `Ctrl+Shift+D` | Dividir a aba com outro painel / desfazer |
| `Ctrl+Shift+O` | Workspaces: trocar, criar, renomear, apagar |
| `Ctrl+Shift+B` | Barra lateral: workspaces e seus terminais |
| `Ctrl+Shift+G` | Painel de agentes |
| `Ctrl+Enter` (numa nota) | Envia a selecao ou a linha do cursor ao terminal vinculado |
| `Ctrl+,` | Configuracoes (tema e tamanho da fonte) |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | Copiar / colar (o `Ctrl+C` puro continua sendo SIGINT) |
| `Ctrl+Shift+F` (num terminal) | Buscar no scrollback (`Enter` / `Shift+Enter` navegam, `Esc` fecha) |
| `Ctrl+Shift+↑` / `Ctrl+Shift+↓` (num terminal) | Prompt anterior / seguinte no scrollback (shell com marcas OSC 133, ver abaixo) |
| Botao direito (num terminal) | Menu: copiar, colar, buscar, limpar, renomear, cor, reiniciar, diff do worktree, abrir no editor, duplicar, fechar |
| Arrastar arquivos para um terminal | Cola os caminhos (com aspas quando precisam), sem Enter |
| `F1` | Lista de atalhos |
| Duplo clique no nome | Renomear |

Os atalhos com `Ctrl+Shift`, `Alt+N` e `Ctrl+PageUp/PageDown` valem mesmo com o
foco dentro de um terminal, e nao chegam ao shell. Com um dialogo aberto
(paleta, configuracoes, confirmacao...), nenhum atalho global age: a tecla e
do dialogo, e ao fechar o foco volta para onde estava. Fechar o painel em foco
passa o foco ao vizinho, e trocar de pagina leva o foco para a pagina nova.

A paleta (`Ctrl+Shift+P`) lista os paineis abertos (os que pedem atencao com
`●`) e as acoes do app; digitar filtra, sem diferenciar acento nem caixa.

Botoes de cada painel: `■` interromper (Ctrl+C), `⟳` reiniciar o shell,
`⤢` maximizar, `✕` fechar.

## Workspaces

Conjuntos nomeados de terminais, notas, tarefas, textos e grupos ("Projeto X",
"Infra", "Estudos"), cada um com o **seu layout, as suas proporcoes e a sua
vista da area livre**. Cada um tem uma **cor**, que pinta a
moldura das abas dele e o nome na barra lateral; ela e escolhida sozinha, e o
botao direito no nome troca. O botao `▤ <nome>` na barra (ou `Ctrl+Shift+O`)
abre a lista de workspaces:

- clicar no nome troca para ele; o campo embaixo cria um novo (e ja troca);
- `✎` renomeia ali mesmo, na linha (`Enter` salva, `Esc` cancela);
- `🗑` pede confirmacao na propria linha, dizendo o que vai junto.

- **Trocar nao fecha nada.** Os terminais dos outros workspaces continuam
  rodando e avisando: o `● N` conta todos, o `▤` ganha um `●`
  quando o aviso e de outro workspace, e percorrer os avisos (`Ctrl+Shift+A`)
  troca de workspace sozinho;
- tudo que voce cria nasce no workspace em uso. Para levar um painel para
  outro: paleta, `Mover "<painel>" para outro workspace…`;
- a paleta (`Ctrl+Shift+P`) tem `Workspace: <nome>` para trocar direto e
  abre a lista de workspaces; ela tambem lista primeiro os paineis do workspace em uso e
  depois os dos outros (com `▤ <workspace>`); escolher um troca para la.
  `Alt+N` e `Ctrl+PageUp/PageDown` ficam no workspace em uso;
- vincular nota/lista so oferece terminais do workspace em uso;
- **apagar** um workspace fecha os terminais dele e apaga notas, listas,
  textos e grupos. Da para apagar qualquer um, nao so o em uso; o ultimo nao
  pode ser apagado.

### Barra lateral

`☰` na barra (ou `Ctrl+Shift+B`) abre uma coluna a esquerda com todos os
workspaces, cada um expansivel com os seus terminais (estado, cor, diretorio,
branch do worktree e comando):

- `▸` expande ou recolhe **sem trocar** de workspace; clicar no nome troca (no
  que ja esta em uso, expande/recolhe);
- clicar num terminal leva ate ele, trocando de workspace se preciso;
- o `+` da linha abre um terminal naquele workspace; `● N` conta os que
  aguardam voce, inclusive com o workspace recolhido;
- um terminal com o Claude mostra embaixo os **subagentes** dele, em arvore (ver
  "Subagentes");
- botao direito: num workspace, trocar, novo terminal ou gerenciar; num
  terminal, ir, mover para outro workspace ou fechar.

Vem aberta; aberta ou fechada, e o que esta recolhido, fica lembrado. Notas e
listas nao aparecem nela. Para ver os terminais por ordem de urgencia, use o
painel de agentes.

Quem ja usava o app antes dos workspaces cai num workspace **Principal** com
tudo que tinha, no layout e na vista de antes.

## Comando inicial

O dialogo de novo terminal tem um campo **Comando inicial** (ex.: `claude`,
`npm run dev`), com sugestoes e os comandos que voce ja usou. O comando e
digitado no shell assim que ele imprime o prompt, como se voce tivesse
digitado — com o PATH, aliases e rc de sempre. Ele aparece no cabecalho
(`~/projeto · claude`) e:

- roda de novo a cada `⟳` (reiniciar);
- e salvo com a sessao.

Cada terminal com `claude` tem **a sua conversa**. O app escolhe um id para
ela e digita `claude --session-id <id>` na primeira vez. Ao reiniciar (`⟳`)
ou restaurar a sessao, digita `claude --resume <id>`, voltando exatamente
para a conversa daquele terminal, mesmo com varios no mesmo diretorio. No
cabecalho continua aparecendo so `claude`. Comandos que ja escolhem a conversa
(`-c`, `--resume`, `-p`...) ficam como voce escreveu. Terminais salvos por
versoes anteriores, sem id, voltam como `claude --continue`, e so se existir
conversa salva para o diretorio em `~/.claude/projects` (ou `$CLAUDE_CONFIG_DIR`).

O comando inicial nao arma o aviso de ocioso: um agente recem-aberto esperando
instrucao nao e motivo de alerta.

## Worktree por terminal

Para deixar um agente trabalhar sem mexer na sua copia do repositorio: no
dialogo de novo terminal, quando o diretorio esta num repositorio git, aparece
**Worktree isolado**. Marcando, voce escolhe a branch (sugerida a partir do
nome do terminal) e o app:

- cria o worktree em `<pai>/<repo>.worktrees/<branch>`, ao lado do repo (fora
  dele, nada para por no `.gitignore`), com a branch nova a partir do HEAD.
  Se a branch ja existe, usa ela; se ja tem um worktree, reaproveita;
- abre o terminal la dentro. O cabecalho mostra `⎇ <branch>`.

### Acompanhar o que o agente mudou

- **Status no cabecalho**: ao lado do nome aparece `+novos ~alterados ↑a frente
  ↓atras` (ou `✓`, sem nada pendente), com o detalhe por extenso no tooltip. A
  comparacao e com a **base**: a branch em que a copia principal estava quando
  o worktree foi criado (worktrees de versoes anteriores comparam com a branch
  atual da copia principal). Atualiza quando o terminal para de produzir output
  (o agente terminou uma volta), quando voce foca o terminal e a cada minuto,
  com `git status` sem lock opcional, para nao disputar o index com o agente.
- **Ver diff**: clicar no status (ou no menu do terminal, ou na paleta: `Diff do
  worktree de "<terminal>"`) abre tudo o que a branch mudou desde que saiu da
  base: os commits, o que nao foi commitado e os arquivos novos. A lista de
  arquivos fica a esquerda (`↑`/`↓` trocam), o diff a direita; `R` atualiza.
  So leitura. O diff roda sem `diff.external` nem textconv do repo, e um diff
  enorme e cortado (com aviso) em vez de travar a janela.
- **Abrir no editor**: no menu do terminal ou na paleta, abre a pasta do
  terminal (a do worktree, se tiver) no editor das Configuracoes — vale para
  qualquer terminal, nao so os com worktree.

### Fechar o ciclo pelo diff

O rodape do diff entrega o que o agente fez sem sair do app:

- **Commitar tudo**: `git add -A` e `git commit` no worktree, com a mensagem do
  campo (sugerida pelo nome da branch: `feat/login` vira `feat: login`;
  `Enter` commita). Roda os seus hooks e a sua assinatura (GPG pode pedir a
  senha);
- **Mesclar em `<base>`**: mescla a branch na base, na copia principal do
  repositorio. Pede confirmacao (segundo clique) e exige o worktree todo
  commitado e a copia principal na base e sem mudancas. Se der conflito,
  nada muda (`merge --abort`) e o aviso diz como resolver no worktree;
- **Abrir PR**: `git push -u origin <branch>` e `gh pr create --fill` contra
  a base (precisa do [GitHub CLI](https://cli.github.com) autenticado). O link
  do PR aparece no rodape; um PR que ja existe tambem.

O resultado (ou o erro do git) aparece embaixo dos botoes, e o diff e o status
do cabecalho se atualizam.

Ao fechar (`✕`) um terminal com worktree, o app pergunta se remove a pasta,
avisando se ha mudancas nao commitadas. **A branch nunca e apagada**: o que foi
commitado continua no repositorio. Se outro terminal ainda esta no mesmo
worktree, nem pergunta. Na paleta: `Fechar "<terminal>" e remover o worktree`.

Um template salvo com worktree guarda o diretorio do repo; abrir o template
mostra o dialogo preenchido, pedindo so a branch.

O app chama o `git` da maquina sempre com argumentos em lista, sem shell, e
com `core.fsmonitor` desligado (o dialogo consulta o git em qualquer diretorio
digitado). Para remover, confere antes que a pasta e mesmo um worktree daquele
repo e nao a copia principal.

## Templates

Um template guarda diretorio, comando inicial, nome e cor de um terminal que
voce abre sempre (ex.: "API dev", "Claude no front"):

- no dialogo de novo terminal, marque **Salvar como template**. Sem nome
  digitado, o template leva o nome que o terminal ganhou. Salvar de novo com o
  mesmo nome substitui o anterior;
- `▾` ao lado do `+`, `Terminal de um template…`, lista os templates e abre direto, sem dialogo;
- a paleta (`Ctrl+Shift+P`) tem `Novo: <template>` e `Apagar template: <nome>`;
- no dialogo, os templates aparecem como chips no topo e preenchem o
  formulario, para ajustar antes de criar.

Ficam no `config.json`, no maximo 20 (salvar o 21o descarta o mais antigo).

## Cor do terminal

O `●` no cabecalho escolhe uma cor de destaque (ou nenhuma). Ela aparece como
uma faixa a esquerda do cabecalho, em qualquer layout, e pinta a linha de
vinculo na area livre — menos quando o terminal esta aguardando ou com pedido
explicito: ai a linha usa a cor do estado, que e o que pede acao. A cor tambem
pode ser escolhida no dialogo de novo terminal, vem do template e e salva com
a sessao. Na paleta: `Cor de "<terminal>"`.

As cores sao chaves (`blue`, `green`...), e cada tema define o tom em
`--pane-<cor>` no `styles.css`.

## Configuracoes

O botao `⚙` na barra superior (ou `Ctrl+,`) abre as configuracoes. Tudo e
aplicado na hora e fica salvo no `config.json`:

- **Tema**: *Escuro* (o original) ou *Papel pardo*, um bege claro em tom de
  papel kraft. No tema claro o xterm usa uma paleta ANSI escurecida e corrige o
  contraste de cores que os programas pintam por conta propria
  (`minimumContrastRatio`), para nada sumir no fundo claro. Abaixo deles, seis
  combinacoes prontas (*Oceano*, *Floresta*, *Vinho*, *Violeta*, *Grafite*,
  *Nevoa*);
- **Suas cores**: destaque, fundo, paineis/terminais e texto, uma a uma; `↺`
  volta a do tema. Bordas, realces e texto apagado sao calculados a partir
  delas, e o app avisa quando o texto fica com pouco contraste;
- **Foto de fundo**: PNG, JPG, WebP, AVIF ou GIF de ate 25 MB, com opacidade da
  foto, opacidade dos paineis (de 30% a 100%) e desfoque. O app guarda uma
  copia. Na area livre a foto aparece so no fundo, e os paineis ficam opacos;
- **Fonte dos terminais e notas**: de 9 a 24px. Na area livre o zoom continua
  multiplicando por cima;
- **Fonte dos terminais**: as familias (lista CSS, ex.: `"Iosevka", monospace`);
  vazio volta ao padrao;
- **Cursor dos terminais**: bloco, barra ou sublinhado, piscando ou nao;
- **Historico de cada terminal**: de 1.000 a 100.000 linhas (padrao 10.000);
- **Tamanho da interface**: 90% a 140% para barra, cabecalhos e dialogos;
- **Documentos**: abrir numa aba o `.md` que o Claude criar;
- **Atualizacoes**: procurar versoes novas (so no app instalado por pacote);
- **Editor**: o programa do "Abrir no editor" (padrao `code`; ex.: `cursor`,
  `subl -n`). As palavras sao separadas por espaco e o diretorio vai no fim,
  sem shell no meio.

As cores da UI sao variaveis CSS em `renderer/styles.css` (`:root` e
`:root[data-theme="paper"]`); as escolhidas entram por cima, calculadas em
`domain/workspace/palette.ts`; as do xterm ficam em `renderer/theme.ts`, porque
ele pinta num canvas e nao enxerga CSS.

## Layouts

O botao de layout na barra superior mostra a forma em uso e abre a lista:

| Layout | Forma |
| --- | --- |
| Abas | um painel por vez, com abas na barra superior (o padrao) |
| 2 | dois lado a lado |
| 3 | um painel de altura inteira a esquerda, dois empilhados a direita |
| 4, 6, 8 | grades 2x2, 3x2, 4x2 |
| Livre | area livre com paineis flutuantes (ver abaixo) |

Nas **abas**, cada terminal, nota ou lista do workspace em uso ocupa a tela
inteira. Elas ficam numa moldura com o nome e a cor do workspace. A aba mostra o
estado, a cor do terminal (um risco), o nome e o numero do `Alt+N`, e fica
destacada quando o terminal aguarda voce. Clicar troca, duplo clique renomeia, `✕`
ou o botao do meio fecha, o botao direito abre o menu, e **arrastar muda a
ordem**, que fica salva (`Esc` cancela); quando nao cabem todas, a roda do mouse rola.
O cabecalho do terminal nao repete o nome e o estado: mostra o diretorio, numa
linha so.

**Dividir a aba** (`Ctrl+Shift+D`, ou o botao direito na aba) mostra outro painel, ou um
terminal novo, lado a lado com o atual. As duas abas ficam vizinhas, marcadas com
`◫`, e andam juntas ao arrastar; a divisoria do meio e arrastavel. O mesmo
atalho desfaz. As divisoes ficam salvas e voltam ao restaurar a sessao.

 Trocar
de workspace volta para a aba em que voce estava nele. Quem vem de uma versao
sem abas tem os workspaces em grade trocados para abas uma vez; a area livre
fica como estava, e as grades continuam no botao de layout.

Nas grades, **as divisorias entre os paineis sao arrastaveis**; duplo clique
numa divisoria volta as proporcoes para iguais. As proporcoes ficam salvas por
layout no `config.json`.

Quando ha mais paineis do que cabem, a grade pagina. Uma pagina incompleta usa
a menor grade que comporta o que sobrou (3 paineis no layout 4 aparecem na
forma do layout 3) em vez de deixar celulas vazias.

### Area livre

O fundo vira um plano infinito, e cada painel e uma janela flutuante:

- arrastar o **cabecalho** move o painel; a **quina inferior direita** redimensiona;
- clicar num painel traz ele para a frente;
- arrastar o **fundo** (ou usar a roda do mouse nele) move a vista;
- **texto solto**: duplo clique no fundo (ou o botao `T`) escreve direto no
  plano, sem painel (ver abaixo);
- **zoom**: `Ctrl` + roda do mouse (ancorado no cursor, funciona ate em cima
  de um painel) ou os botoes `−` / `+` no canto inferior direito, de 30% a 200%.
  Clicar na porcentagem volta a 100%; `Ajustar` enquadra todos os paineis;
- `⤢` maximiza o painel ocupando a vista inteira (sempre em 100%).

O zoom e "semantico": em vez de um `transform: scale` (que borra o texto e
desalinha o mouse das celulas do xterm), posicao e tamanho dos paineis sao
multiplicados pelo zoom e cada painel ajusta a propria fonte. Selecao e clique
no terminal continuam precisos em qualquer zoom, e como fonte e painel escalam
juntos, o numero de colunas/linhas do shell praticamente nao muda.

A posicao das notas e dos terminais na area livre e salva, assim como o pan e
o zoom da vista.

#### Texto solto

Para titulos e anotacoes rapidas no quadro, sem abrir um bloco de notas:

- duplo clique no fundo cria um texto ali e ja entra em edicao (`Enter` quebra
  linha; `Esc` ou clicar fora termina);
- arrastar move; clicar sem arrastar volta a editar;
- passando o mouse aparecem `A−` / `A+` (tamanho, de 12 a 64px) e `✕` (apagar).
  Um texto que fica vazio some sozinho;
- os textos ficam sempre por baixo dos paineis, acompanham o zoom e entram no
  `Ajustar`. So aparecem na area livre — nas grades nao ha onde po-los.

#### Grupos

Uma moldura com titulo que junta paineis e textos de um mesmo assunto ("API",
"Front", "Infra"):

- o botao `▭` na barra de zoom (ou `Novo grupo na area livre` na paleta) cria
  uma moldura no meio da vista; arraste os paineis para dentro;
- **arrastar o titulo move o grupo inteiro**: vai junto todo painel e texto
  com o centro dentro da moldura no momento do arrasto. Pertencer e so isso,
  nao ha vinculo guardado: tirar um painel do grupo e arrasta-lo para fora;
- a quina inferior direita redimensiona so a moldura; duplo clique no titulo
  renomeia; passando o mouse no titulo aparecem a cor (`●`) e o `✕`, que apaga
  a moldura sem tocar nos paineis;
- o corpo da moldura deixa o mouse passar: arrastar e dar duplo clique dentro
  dela funciona como no fundo (move a vista, cria texto);
- molduras ficam por baixo de textos e paineis, entram no `Ajustar` e sao
  salvas em `frames.json`. Nas grades nao aparecem.

Ao abrir o app, se havia terminais na sessao anterior, aparece o botao
**⟲ Restaurar (N)** na barra: ele reabre cada terminal com o mesmo nome,
diretorio, shell e posicao — mas com um shell novo, os processos nao
sobrevivem ao fechamento. O **historico** de cada um volta junto, com as cores,
e uma linha `── sessao anterior, restaurada em ... ──` separa o que era do shell
novo. A tela de um programa que estava aberto (o Claude, um `vim`) nao entra no
historico: ele volta por conta propria ou nao volta. O ✕ ao lado descarta a sessao (e os historicos). Enquanto voce nao
escolher, ela continua guardada.

### Diretorio atual e Duplicar

O terminal acompanha o `cd`: o shell avisa o diretorio a cada prompt (OSC 7;
no bash o MultiTerm liga isso sozinho, junto com as marcas de prompt), e o
cabecalho, o `⟳` e a sessao restaurada passam a usar o diretorio em que voce
esta, nao o de quando o terminal abriu. Caminhos de outra maquina (dentro de um
`ssh`) sao ignorados. Um terminal com `claude` fica no diretorio em que abriu:
a conversa e daquele projeto.

**Duplicar terminal** (menu do botao direito ou paleta) abre outro igual — nome
com `(copia)`, comando inicial, cor e shell — no diretorio atual dele. Um
`claude` ganha conversa nova; um terminal de worktree abre no mesmo worktree.

## Bloco de notas

`▾` › `Nova nota` (ou `Ctrl+Shift+N`) abre um painel de texto puro ao lado dos
terminais, para comandos, TODOs, anotacoes de um agente etc. Funciona em
qualquer layout, igual a um terminal (maximizar, renomear com duplo clique).

- Salva sozinho enquanto voce digita, em `notes.json` ao lado do `config.json`,
  e as notas reabrem quando o app inicia.
- `Tab` indenta; `⧉` copia o texto inteiro.
- Fechar (`✕`) **apaga** a nota; se ela tiver conteudo, o app pede confirmacao.

## Documentos Markdown

Um `.md` do projeto (a spec que o agente escreveu, o README) abre formatado num
painel proprio, como uma aba ao lado do terminal. Quatro jeitos de abrir:

- **clicando no caminho** no terminal: `docs/spec.md`, `Write(docs/spec.md)`,
  `~/notas.md`. Um caminho relativo vale a partir do diretorio do terminal e
  das pastas acima, ate a raiz do repositorio. Caminhos com espaco nao sao
  reconhecidos;
- **`Ctrl+Shift+E`** (ou `▾`, a paleta, o menu do terminal): lista os `.md` do
  projeto, do mexido por ultimo ao mais antigo;
- **pelos links** de outro documento;
- **sozinho**, quando o Claude **cria** um `.md` dentro do projeto: a aba entra
  ao lado da do terminal, destacada, sem tirar voce de onde esta. Editar um que
  ja existia nao abre nada, nem os planos e memorias do `~/.claude`. Desliga em
  Configuracoes; precisa dos hooks (ver *Estado do Claude Code pelos hooks*).

O painel e so leitura e acompanha o arquivo: mudou no disco, redesenha sem
perder a rolagem. `✎` abre no editor e `⧉` copia o caminho. Para ler a spec ao
lado do terminal, divida a aba (`Ctrl+Shift+D`). Fechar nao toca no arquivo, e
os documentos abertos voltam quando o app reabre.

O conteudo nunca vira HTML da pagina: marcacao embutida aparece so como texto, e
imagens remotas nao sao baixadas (as locais aparecem). Limite de 2 MB.

## Lista de tarefas

`▾` › `Nova lista de tarefas` (ou `Ctrl+Shift+L`) abre um painel de checklist, para ir anotando
o que falta e marcando o que ja foi feito. Funciona em qualquer layout, como
as notas (maximizar, renomear com duplo clique).

- Digite no campo de cima e `Enter` adiciona; o foco fica no campo para
  emendar varias seguidas.
- Marcar o checkbox conclui: a tarefa vai riscada para **Concluidas** (a mais
  recente no topo, com a data no tooltip). Desmarcar devolve para o mesmo
  lugar entre as pendentes. A secao de concluidas recolhe com um clique.
- Duplo clique no texto edita (`Enter` confirma, `Esc` cancela; apagar o texto
  remove a tarefa). Passando o mouse aparece o `✕` para apagar.
- Arrastar uma pendente sobre outra reordena.
- **Pelo teclado**: `↓` no campo entra na lista; `↑`/`↓` percorrem as tarefas,
  `Espaco` conclui (o cursor fica na vizinha, para marcar varias seguidas),
  `Enter` ou `F2` edita, `Delete` apaga, `Alt+↑`/`Alt+↓` move a pendente e
  `Ctrl+Enter` envia ao terminal vinculado.
- O cabecalho mostra `N/M concluidas` e uma barra de progresso; `⌫` apaga
  todas as concluidas (com confirmacao).
- Salva sozinho em `tasks.json`. Fechar (`✕`) **apaga** a lista; se ela tiver
  tarefas, o app pede confirmacao.

### Fila

Com a lista vinculada a um terminal onde o MultiTerm abriu o Claude Code (ver
"Estado do Claude Code pelos hooks"), o `⏵⏵` no cabecalho (ou `Ligar a fila`
na paleta) manda as pendentes uma a uma:

- a primeira vai assim que o Claude estiver parado esperando voce; se ele
  estiver no meio de uma volta, espera ela terminar;
- quando ele termina a volta (hook `Stop`, sem subagentes rodando), a tarefa enviada e **concluida** e
  a seguinte vai, na ordem da lista. A que esta com ele mostra `⏵ <terminal>`;
- entre uma tarefa e outra o terminal nao pede atencao: a fila responde por
  voce. Quando ela acaba (ou para), o aviso volta;
- para sozinha quando as pendentes acabam, quando o Claude sai, ou quando o
  vinculo muda; `⏵⏵` de novo para na hora (a tarefa ja enviada segue com o
  agente). Esc ou Ctrl+C interrompem a volta, e o Claude nao avisa que ela
  terminou: a fila espera. Desligar e ligar de novo manda a proxima pendente.

A fila vive so enquanto o app esta aberto: reabrir o app nao a religa sozinho.

## Enviar texto aos terminais

Notas e tarefas viram roteiros para os agentes:

- **Nota**: `Ctrl+Enter` envia a selecao — ou, sem selecao, a linha do cursor,
  descendo para a proxima (da para "executar" um roteiro linha a linha). O
  botao `▶` no cabecalho faz o mesmo. Texto de varias linhas vai como colagem
  (bracketed paste), entao chega ao Claude Code como um prompt so.
- **Tarefa**: o `▶` que aparece passando o mouse manda o texto da tarefa como
  prompt. Ela ganha a marca `→ terminal` ate ser concluida (so nesta sessao).

### Vinculo com um terminal

Cada nota e cada lista de tarefas tem um `🔗` no cabecalho, que diz para qual
terminal o texto vai. O vinculo e sempre escolhido por voce:

- **clicar** no `🔗` abre a lista de terminais (e `Remover vinculo`);
- **arrastar** o `🔗` ate um terminal vincula a ele (o terminal acende ao
  passar por cima);
- enviar sem vinculo pergunta o terminal, e a escolha vira o vinculo;
  `Ctrl+Shift+Enter` na nota, ou `Shift`+clique no `▶`, pergunta de novo e
  troca o vinculo;
- a paleta (`Ctrl+Shift+P`) tem `Vincular "<painel>" a um terminal`.

O vinculo e salvo junto com a nota/lista e sobrevive ao reinicio: o terminal
restaurado volta com o mesmo id. Enquanto a sessao nao e restaurada o `🔗`
aparece apagado; descartar a sessao ou fechar o terminal (`✕`) desfaz o
vinculo.

**Na area livre**, uma linha liga o card da nota/lista ao card do terminal,
de borda a borda (do lado que um mostra para o outro), acompanhando arrasto,
zoom e pan. Ela muda de cor com o terminal (ambar aguardando, roxo com pedido
explicito) e some quando os cards se sobrepoem ou uma das pontas esta coberta
por outro painel. Nas grades nao ha linha — os paineis sao vizinhos
fixos e ela cruzaria o conteudo; la o nome no `🔗` basta. Da para desligar a
linha em Configuracoes.

## Indicador de atividade

O ponto colorido no cabecalho reflete o fluxo de bytes do PTY e o ciclo de vida
do processo — sem interpretar o que o agente esta fazendo:

| Cor | Estado |
| --- | --- |
| azul | iniciando |
| verde | produzindo output agora |
| ambar | vivo e silencioso (provavelmente aguardando interacao) |
| cinza | processo saiu com codigo 0 |
| vermelho | processo saiu com codigo != 0, ou falhou ao iniciar |

Limitacao conhecida: um comando que roda muito tempo sem imprimir nada
(`sleep 60`) aparece como ambar. Ver "Proximos passos".

### Aviso de agente ocioso

Quando um terminal para de produzir output (ou o processo sai), ele passa a
pedir atencao — que e o momento em que um agente normalmente devolve o controle
para voce:

- o painel ganha borda ambar e o ponto de status pulsa;
- a barra superior mostra `● N`; clicar percorre esses terminais,
  trocando de pagina se preciso;
- se a janela **nao** estiver em foco, o icone pisca na barra de tarefas e o
  contador aparece no badge. Ficar ocioso nao gera notificacao nativa (seria
  uma a cada comando); ela fica reservada ao pedido explicito, abaixo.

O pedido some assim que voce foca o terminal, ou se ele voltar a produzir
output. Nada disso tenta interpretar o que o agente esta fazendo.

Duas regras evitam aviso falso:

- **Um terminal recem-criado nunca pede atencao.** O prompt do shell faz a
  sessao ficar ociosa logo de cara, mas nada foi executado ali. A sessao so
  "arma" o aviso depois que voce escreve algo nela (e desarma no restart).
- **Uma sessao descartada para de emitir eventos.** O `exit` do pty chega
  depois do `dispose()`; sem essa trava ele emitia um update para um terminal
  ja fechado e o contador "N aguardando" travava alto para sempre.

Ambas tem teste de regressao em `src/test/pty-smoke.ts` (PTY real) e em
`src/test/unit/terminal.test.ts` (PTY falso).

### Pedido explicito do agente

O silencio e um palpite. Quando o proprio processo avisa, o MultiTerm usa o
aviso dele:

- **BEL** (`\a`) fora de uma sequencia de escape;
- **notificacoes de terminal** OSC 9 (iTerm2), OSC 777 (Ghostty/urxvt) e
  OSC 99 (kitty), com a mensagem que vier nelas.

O painel fica roxo, a mensagem toma o lugar do diretorio no cabecalho
(`🔔 precisa de permissao`) e a notificacao do sistema usa esse texto. Ao
contrario do aviso de ocioso, ele **nao some quando o agente volta a imprimir**
(TUIs redesenham a tela depois de avisar): so quando voce olha o terminal ou
digita nele. O titulo da janela (`OSC 0/2`, terminado em BEL) e a barra de
progresso (`OSC 9;4`) sao ignorados.

Para o Claude Code mandar esse aviso, escolha o canal de notificacao em
`/config` (`preferredNotifChannel`): `ghostty` ou `iterm2` mandam a mensagem;
`terminal_bell` manda so o BEL. Num terminal em que o proprio MultiTerm abriu o
Claude, nao precisa: os hooks (abaixo) ja avisam.

### Estado do Claude Code pelos hooks

Num terminal com o comando inicial `claude`, o app abre o Claude com
`--settings <dados>/claude-hooks.json`, que liga hooks em `SessionStart`,
`UserPromptSubmit`, `Stop`, `Notification`, `PermissionRequest`, `SubagentStart`,
`SubagentStop`, `SessionEnd` e `PostToolUse` (so da ferramenta `Write`). Os hooks somam com
os seus: nada no `~/.claude` e tocado, e o cabecalho continua mostrando so
`claude`. Cada hook roda um script do app que manda o evento ao MultiTerm por
um socket local (em `$XDG_RUNTIME_DIR`, so do seu usuario), com o token do
terminal. Com isso, nesse terminal:

- **o aviso vem do Claude, nao do silencio**: acende quando ele termina a volta
  (`Stop`) e apaga quando voce manda outro prompt. Uma ferramenta lenta que
  deixa a tela parada nao vira "aguardando", e a TUI redesenhando depois de
  terminar nao apaga o aviso. O ponto e o tooltip dizem *Claude trabalhando*,
  *aguardando voce* ou *pedindo permissao*;
- **pedido de permissao respondido pelo app** (ver abaixo), e pergunta do
  Claude vira pedido explicito, com o texto dele e notificacao do sistema se a
  janela nao estiver em foco;
- **a conversa segue o `/clear` e o `/resume`**: o terminal passa a acompanhar
  a conversa nova, o consumo no cabecalho tambem, e reiniciar (`⟳`) ou
  restaurar a sessao retoma a conversa em que voce estava;
- habilita a **fila** da lista de tarefas;
- **a spec que o Claude cria abre numa aba** (ver *Documentos Markdown*).

Um `claude` digitado a mao no terminal nao passa por isso (fica com o palpite
pelo silencio), nem um comando que ja traga `--settings` ou rode com `-p`. Se o
Claude cair sem o `SessionEnd`, o app percebe pelo programa em foreground e
volta ao palpite. No Windows os hooks ficam desligados.

### Subagentes

Quando o Claude do terminal abre subagentes, a barra lateral mostra cada um
abaixo do terminal: a tarefa, ha quanto tempo roda e os tokens que ja usou. Um
subagente aberto por outro fica recuado sob o pai; os terminados se juntam em
`✓ N concluidos` (clicar abre a lista). O tooltip diz o tipo (`Explore`,
`general-purpose`...).

- Se o Claude termina a volta com subagentes ainda rodando, o terminal fica em
  *Claude aguardando N subagentes*: **nao pede atencao, e a fila de tarefas nao
  anda**. Ele retoma sozinho quando eles terminam, e so ai a volta conta.
  Comandos em segundo plano (um `npm run dev`) nao seguram a volta;
- o pedido de permissao de um subagente aparece no terminal como os outros;
- se um subagente for morto e o Claude nao retomar em 15 segundos, a volta e
  dada por terminada.

Inicio e fim vem dos hooks `SubagentStart` e `SubagentStop`. A tarefa, o pai e
os tokens vem dos arquivos que o Claude grava em `~/.claude/projects`, um
formato interno dele: se mudar, os subagentes continuam aparecendo, com menos
detalhe. E so para acompanhar: parar ou escrever a um subagente continua sendo
pelo proprio Claude (`/tasks`).

### Permitir ou negar pelo app

Quando o Claude pede permissao para uma ferramenta, o terminal ganha um cartao
no topo (`Claude quer usar Bash` e o comando, o arquivo ou a URL) com
**Permitir**, **Negar** e **No terminal**; o mesmo cartao aparece no painel de
agentes e a paleta tem `Permitir/Negar <ferramenta> em "<terminal>"`. O cabecalho
mostra `🔔 quer usar Bash: <comando>` e sai a notificacao do sistema.

- O dialogo do proprio Claude continua no terminal ao mesmo tempo: **vale quem
  responder primeiro**. Respondeu no terminal (qualquer tecla, nao o foco nem o
  mouse), o cartao some;
- *Permitir* vale so para esta chamada; para "sempre permitir" e as outras
  opcoes do Claude, use *No terminal*, que tira o cartao e deixa o dialogo dele;
- *Negar* manda a recusa ao Claude, que segue a volta sabendo que nao pode;
- sem resposta em 2 minutos o cartao sai sozinho, e o pedido fica so no
  terminal. Nada e decidido sem voce.

Por baixo e o hook `PermissionRequest`: o script fica esperando a resposta do
app pelo socket e devolve a decisao ao Claude. Nos modos que nao perguntam
(`auto`, aceitar edicoes, bypass) o hook nem dispara.

### Painel de agentes

`◨` na barra (ou `Ctrl+Shift+G`) abre uma coluna a direita com todos os
terminais de todos os workspaces, na ordem do que precisa de voce: pedidos de
permissao (respondiveis ali), aguardando (o que espera ha mais tempo primeiro),
Claude trabalhando, os demais. Cada linha mostra o estado, ha quanto tempo
espera, o workspace (quando e outro) e o consumo da conversa; clicar leva ao
terminal, trocando de workspace se preciso. Aberto ou fechado, fica lembrado.

### Comandos do shell e espera

O cabecalho de cada terminal ganha selos, a esquerda do status do worktree:

- `ha 5 min`: ha quanto tempo ele esta aguardando voce (a partir de 1 minuto);
- `✓ 12s` / `✗ 1 · 3m 2s`: o ultimo comando, quando levou 3s ou mais, com o
  exit code e a duracao. Some quando o proximo comando comeca;
- `▸ vim`: o programa em foreground, quando nao e o do comando inicial
  (conferido a cada 1,5s).

O resultado do comando e o pulo entre prompts (`Ctrl+Shift+↑/↓`) dependem das
**marcas de prompt OSC 133** do shell. No bash o MultiTerm as liga sozinho pelo
ambiente (`PROMPT_COMMAND` e `PS0`, sem rc proprio); o fish 4 ja as emite; no
zsh, so se voce (ou o seu tema) configurou. Se o seu `.bashrc` substituir o
`PROMPT_COMMAND` inteiro, as marcas nao aparecem e o resto do app segue igual.

## Consumo de tokens

O topo das configuracoes (`⚙`) agrega as transcricoes locais do Claude Code
(`~/.claude/projects/**/*.jsonl`, ou `$CLAUDE_CONFIG_DIR`) e mostra tokens e
custo estimado de hoje e dos ultimos 7 dias. `Por modelo` abre o detalhe;
`Atualizar agora` rele na hora (tambem atualiza sozinho a cada minuto).

**Por terminal**: o cabecalho de cada terminal com `claude` mostra o consumo
da conversa dele (`90k · US$ 0,18`, com o detalhe no tooltip), e a paleta
repete o numero. Conta a conversa inteira, inclusive subagentes. Com os hooks
ligados, `/clear` e `/resume` dentro do Claude levam o numero para a conversa
nova; sem eles (um `claude` digitado a mao), o numero fica na primeira.

Leitura incremental — cada arquivo e lido so a partir de onde parou, em
streaming, e arquivos sem escrita recente sao ignorados. Uma linha que ainda
esta sendo escrita fica para a proxima passada. Na pratica: ~150ms na
primeira passada e ~4ms nas seguintes, sem travar a interface.

**Isto e consumo, nao percentual do limite do plano.** O quanto do limite
semanal/diario ja foi usado nao existe em nenhum arquivo local: vem do servidor,
e so o `/usage` dentro do Claude Code mostra. O custo e estimado pela tabela
publica de precos da API (`src/domain/usage/pricing.ts`) — nao e fatura, e
precisa de atualizacao quando saem modelos novos. Modelos fora da tabela contam
tokens, mas nao custo, e sao listados ali.

## Persistencia

Seis arquivos em `app.getPath('userData')` (`~/.config/MultiTerm/` no Linux),
todos com escrita atomica, sem banco de dados:

- `config.json`: tamanho/posicao da janela, os workspaces (nome, layout,
  proporcoes das divisorias de cada grade, vista da area livre) e o em uso,
  diretorios e comandos recentes, terminais abertos (nome, diretorio, shell,
  comando inicial, cor, workspace, posicao), templates e as configuracoes de
  aparencia;
- `notes.json`: as notas (titulo, texto, posicao na area livre e terminal
  vinculado);
- `texts.json`: os textos soltos da area livre (conteudo, posicao, tamanho);
- `frames.json`: as molduras (grupos) da area livre (titulo, cor, retangulo);
- `tasks.json`: as listas de tarefas (titulo, itens, posicao na area livre e
  terminal vinculado);
- `docs.json`: os documentos abertos (so o caminho e a posicao).

A foto de fundo fica copiada em `backgrounds/`.

Notas, listas, documentos, textos e grupos guardam o workspace a que pertencem.

Os processos dos terminais nao sobrevivem ao fechamento. O historico de cada
terminal (ate 5.000 linhas, no maximo 2 MB) fica em `scrollback/<id>.txt`, so
legivel pelo seu usuario: gravado a cada minuto para quem teve output e ao
fechar a janela, apagado ao fechar o terminal ou descartar a sessao. Tudo o
que passou pelo terminal vai para esse arquivo.

## Dialogos

Confirmacoes e avisos sao modais do proprio app, nunca `window.confirm` ou
`window.alert`: no Electron eles bloqueiam a janela e, no Linux, podem nem
aparecer, deixando o app travado esperando um clique impossivel.

## Arquitetura

```text
src/
  domain/          regras e tipos, sem Electron e sem node-pty
    terminal/      TerminalSession (ciclo de vida, atividade, replay), porta Pty,
                   comando inicial, deteccao de BEL/OSC de notificacao, marcas
                   de prompt (OSC 133) e estado do agente pelos hooks
    workspace/     workspaces, layouts (templates, divisorias), templates de
                   terminal, cores e formato do config.json
    notes/         formato e validacao das notas
    canvas/        textos soltos e molduras (grupos) da area livre
    tasks/         formato e validacao das listas de tarefas
    docs/          documentos Markdown: formato e caminhos citados no terminal
    git/           worktrees: porta Git, caminho, nome de branch, parse do porcelain
  application/     casos de uso (orquestram o dominio)
    terminal/      TerminalService — unico dono do conjunto de sessoes
    workspace/     WorkspaceService — workspaces e preferencias, com save debounced
    notes/         NotesService — notas, com save debounced
    canvas/        TextsService e FramesService, com save debounced
    tasks/         TasksService — listas de tarefas, com save debounced
    docs/          DocsService — documentos abertos, e o aviso de que o arquivo mudou
  infrastructure/  adaptadores concretos
    terminal/      NodePtyFactory implementa a porta Pty
    agent/         socket dos hooks do Claude Code, script e --settings
    docs/          achar, ler e listar os `.md` do projeto
    persistence/   JsonConfigStore, JsonNotesStore, JsonTextsStore,
                   JsonTasksStore, JsonFramesStore, JsonDocsStore
                   (escrita atomica) e PhotoStore (foto de fundo)
  main/            processo principal do Electron: janela + IPC + wiring
  renderer/        UI: paineis (terminal, nota, tarefas, documento), grade, area livre, toolbar
  shared/          contrato de IPC tipado, compartilhado pelos tres bundles
  test/            unit/ (node:test, logica pura) e pty-smoke (PTY real)
```

Regras que mantem o acoplamento baixo:

- `domain` nao importa nada de Electron nem de `node-pty`; depende da interface
  `Pty`. E por isso que a `TerminalSession` e testavel com um PTY falso.
- Testes unitarios ficam em `src/test/unit/*.test.ts`. O `npm test` empacota
  cada arquivo com esbuild (os imports `.js` apontam para `.ts`, o que o Node
  sozinho nao resolve) e roda com `node --test`.
- Ate 12 terminais usam o renderizador WebGL ao mesmo tempo (acima de ~16
  contextos o Chromium derruba o mais antigo). Os slots ficam com os terminais
  na tela: quem sai de vista (outra pagina, outro workspace, atras de um
  maximizado) devolve o seu depois de 2s, e o resto usa o renderizador DOM.
- A camada das linhas de vinculo so redesenha enquanto algo pode estar se
  mexendo (arrasto, um instante depois de clique ou roda, ou quando o App
  avisa); parada, nao custa nada. Arrastando uma quina ou divisor, o xterm se
  reajusta no maximo a cada 120ms e uma ultima vez ao soltar.
- O output dos ptys cruza o IPC em lotes de ~16ms (`main/output-batcher.ts`),
  com uma entrada por terminal, e o `App` entrega cada uma ao painel pelo id.
  Cada chunk tem um `seq`; o replay diz ate qual `seq` ja trouxe, e o painel
  descarta o que chegou ao vivo e ja estava nele (nada aparece duplicado ao
  reabrir um painel).
- O renderer nao tem acesso a Node: `contextIsolation` ligado e uma API unica
  exposta pelo `preload`, tipada em `shared/contract.ts`.
- Nada e executado automaticamente. O app so sobe o shell que voce pediu, no
  diretorio que voce escolheu. Os outros processos sao o `git` — so para
  terminais com worktree (porta `Git` em `domain/git`, adaptador `GitCli`) —,
  o editor, quando voce pede "Abrir no editor", e o script de hook, que o
  proprio Claude roda (com o binario do app em modo Node) quando foi aberto
  pelo comando inicial. O diff e o editor recebem o terminal pelo id: o main e
  quem decide que pasta usar. O socket dos hooks so aceita eventos com o token
  de um terminal aberto, e um evento so mexe no estado daquele terminal.

## Proximos passos naturais

- Atividade mais precisa usando o processo em foreground do PTY (`IPty.process`,
  ja usado para confirmar ao fechar) em vez de so o fluxo de bytes.
- Pacotes para macOS e Windows (o electron-builder ja esta configurado so para Linux).
- Quebrar o `renderer/app.ts` em controladores (vinculos, atencao, paleta,
  workspaces) e uma base comum para os paineis de nota e de tarefas.
- Teste de ponta a ponta da interface (Playwright + Electron) no CI.

## Licença

Distribuído sob a licença MIT. Veja [LICENSE](LICENSE).
