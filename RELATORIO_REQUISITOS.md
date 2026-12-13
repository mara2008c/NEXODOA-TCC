# Relatorio de Requisitos do NexoDoa

**Versao:** 1.0
**Data-base:** 13/12/2026
**Escopo:** frontend Angular, API Express, banco SQLite e fluxo de arquivos

## 1. Visao geral

O NexoDoa e uma plataforma web para conectar empresas doadoras a organizacoes receptoras. O fluxo principal permite que uma empresa publique doacoes, que uma ONG visualize e filtre o catalogo, configure interesses e receba notificacoes. A plataforma tambem oferece autenticar, recuperar acesso, editar perfis, enviar fotos e executar operacoes administrativas.

A arquitetura atual possui:

- frontend Angular no diretorio `src/`;
- API REST Express no diretorio `server/`;
- banco SQLite com Better SQLite3;
- imagens em `public/uploads/`;
- proxy local de `/api` para `127.0.0.1:3001`;
- autenticacao por cookie HTTP-only com sessao armazenada no banco.

## 2. Perfis e permissoes

| Perfil | Finalidade principal |
|---|---|
| EMPRESA_DOADORA | Publicar, editar, cancelar e gerenciar suas proprias doacoes |
| ORGANIZACAO_RECEPTORA | Consultar catalogo, configurar interesses e receber notificacoes |
| ADMIN | Administrar empresas, doacoes, categorias, denuncias e notificacoes |

O sistema bloqueia o acesso a rotas protegidas sem sessao valida e valida novamente o perfil no backend por meio do middleware `requer(perfis)`.

## 3. Requisitos funcionais

### RF-01 - Cadastro de conta

O sistema deve permitir o cadastro como empresa doadora ou organizacao receptora.

Regras associadas:

- tipo da conta deve ser `EMPRESA_DOADORA` ou `ORGANIZACAO_RECEPTORA`;
- e-mail deve ser valido;
- senha deve possuir pelo menos 8 caracteres;
- os termos de uso devem ser aceitos;
- nao deve haver contas com o mesmo e-mail;
- o nome organizacional e obrigatorio;
- o cadastro deve criar usuario e organizacao associados;
- o usuario recebe uma sessao inicial de 7 dias;
- um token de verificacao de e-mail de 24 horas deve ser criado.

### RF-02 - Login e logout

O sistema deve autenticar pela combinacao de e-mail e senha, rejeitar contas bloqueadas e encerrar todas as sessoes atuais ao sair.

### RF-03 - Sessao autenticada

O sistema deve recuperar o usuario atual pelo cookie `nexodoa_session`, expirando sessoes apos 7 dias.

### RF-04 - Verificacao de e-mail

O sistema deve confirmar o e-mail por token, impedir o reuso do token e permitir reenviar uma nova verificacao.

### RF-05 - Recuperacao de senha

O sistema deve solicitar recuperacao por e-mail e redefinir a senha por token valido por uma hora.

- uma resposta neutra deve ser apresentada quando o e-mail nao existir;
- tokens anteriores devem ser invalidados ao gerar um novo;
- a nova senha deve ter pelo menos 8 caracteres;
- o token usado ou expirado nao pode ser reutilizado.

### RF-06 - Perfil do usuario

O usuario autenticado deve poder alterar nome e telefone, escolher um avatar valido, enviar uma foto JPEG/PNG/WebP de ate 5 MB e remover a foto atual.

### RF-07 - Dados da organizacao

A empresa ou ONG autenticada deve consultar e atualizar razao social/nome, CNPJ/identificacao, responsavel, endereco, cidade, estado e descricao.

### RF-08 - Catalogo de doacoes

O sistema deve listar doacoes com situacao `DISPONIVEL` ou `EM_NEGOCIACAO` e permitir filtros por texto, categoria, cidade e estado.

A busca por texto deve considerar titulo e descricao. A listagem deve ser ordenada pela data de publicacao, da mais recente para a mais antiga.

### RF-09 - Detalhes de doacao

O sistema deve disponibilizar detalhes de uma doacao, incluindo categoria, doadora, quantidade, localidade, conservacao, situacao, datas e imagens.

### RF-10 - Publicacao de doacao

Somente uma empresa doadora autenticada deve publicar doacoes.

Campos obrigatorios:

- titulo;
- descricao;
- categoria ativa;
- quantidade;
- conservacao;
- cidade;
- estado.

O titulo deve ter no maximo 120 caracteres, a descricao no maximo 2000, a quantidade no maximo 100 caracteres e o estado deve ser normalizado para maiusculas.

A conservacao aceita somente `NOVO` ou `USADO`. A situacao inicial e `DISPONIVEL`.

### RF-11 - Gestao das doacoes da empresa

A empresa doadora deve consultar suas doacoes, editar dados permitidos e alterar situacao.

Situacoes permitidas:

- `DISPONIVEL`;
- `EM_NEGOCIACAO`;
- `CONCLUIDA`;
- `CANCELADA`;
- `EXPIRADA`.

A empresa somente pode alterar doacoes vinculadas a sua propria organizacao.

Cancelar uma doacao deve mudar sua situacao para `CANCELADA`, sem excluir o registro.

### RF-12 - Imagens das doacoes

Uma empresa doadora pode enviar imagens JPEG, PNG ou WebP com limite de 5 MB para suas proprias doacoes. As imagens devem ser registradas com URL, tipo MIME e ordem.

### RF-13 - Interesses de categoria

Uma organizacao receptora autenticada deve poder consultar e substituir os interesses associados a suas categorias de doacao.

Somente categorias ativas podem ser vinculadas.

### RF-14 - Preferencias de notificacao

Uma organizacao receptora deve poder ativar ou desativar o recebimento de notificacoes por e-mail.

A preferencia padrao e ativa.

### RF-15 - Notificacoes por interesse

Ao publicar uma doacao, o sistema deve localizar organizacoes receptoras com interesse na categoria, notificacoes ativas, conta ativa e e-mail verificado.

A propria organizacao publicadora nao deve receber a notificacao. Tentativas repetidas para a mesma doacao e destinatario nao devem criar duplicidade.

O sistema deve registrar cada tentativa com PENDENTE, SUCESSO ou FALHA.

### RF-16 - Denuncia de doacao

Usuario autenticado deve poder denunciar uma doacao informando motivo e descricao opcional.

A denuncia inicial deve ficar com situacao `ABERTA`.

### RF-17 - Painel do usuario

O sistema deve apresentar contadores e resumo de doacoes publicadas, solicitacoes realizadas e recebidas, solicitacoes aprovadas e notificacoes.

### RF-18 - Administracao

Um usuario com perfil `ADMIN` deve acessar painel administrativo protegido por perfil.

O administrador deve poder:

- consultar empresas e filtrar por razao social ou e-mail;
- ativar ou desativar uma empresa;
- consultar doacoes;
- cancelar doacoes;
- consultar o historico de notificacoes;
- consultar denuncias;
- gerenciar categorias.

Ao desativar uma empresa, o usuario vinculado deve ser bloqueado. Ao reativar, o bloqueio deve ser removido.

### RF-19 - Navegacao e erro de rota

A aplicacao deve possuir rotas publicas e protegidas, titulos especificos por pagina e tela de pagina nao encontrada para caminhos inexistentes.

## 4. Requisitos nao funcionais

### RNF-01 - Seguranca de autenticacao

- senha deve ser armazenada com hash bcrypt;
- sessao deve usar cookie HTTP-only;
- cookie deve usar `SameSite=Lax`;
- cookie deve usar `Secure` em ambiente de producao;
- tokens de verificacao e recuperacao devem ser armazenados apenas como hash SHA-256;
- sessao, conta bloqueada e perfil devem ser revalidados no servidor;
- respostas sensiveis devem usar mensagens neutras para evitar confirmacao da existencia de contas.

### RNF-02 - Controle de acesso

Toda operacao sensivel deve verificar perfil ou propriedade do recurso no backend. Rotas administrativas devem exigir `ADMIN`; publicacao e gestao propria devem exigir `EMPRESA_DOADORA`; interesses e preferencias devem exigir `ORGANIZACAO_RECEPTORA`.

### RNF-03 - Integridade e consistencia

Operacoes que alteram registros relacionados devem usar transacoes SQLite sempre que apropriado. Chaves estrangeiras devem estar habilitadas e registros exclusivos devem ser protegidos por restricoes no banco.

### RNF-04 - Limites e tratamento de dados

- payload JSON limitado a 2 MB;
- imagens limitadas a 5 MB;
- formatos de imagem aceitos limitados a JPEG, PNG e WebP;
- entradas textuais devem ser cortadas aos limites definidos pela API;
- e-mails devem ser normalizados em minusculas;
- estados devem ser normalizados em maiusculas.

### RNF-05 - Disponibilidade e resiliencia de notificacoes

Falhas de SMTP nao devem impedir a criacao da doacao. O sistema deve registrar e retornar contadores de envios bem-sucedidos e falhos.

### RNF-06 - Protecao contra abuso

Login deve ser limitado por IP e por e-mail, cadastro por IP, recuperacao por IP e por e-mail, e reenvio de verificacao por IP e por e-mail. Limites excedidos devem retornar HTTP 429 e cabecalho `Retry-After`.

A configuracao atual inclui:

- login: 20 tentativas por IP e 5 por e-mail em 15 minutos;
- cadastro: 5 tentativas por IP em 1 hora;
- recuperacao: 10 por IP e 5 por e-mail em 15 minutos;
- verificacao: 10 por IP e 5 por e-mail em 15 minutos.

### RNF-07 - Usabilidade e interface

A interface deve seguir portugues brasileiro, fornecer mensagens de erro apresentaveis ao usuario e manter estados de carregamento, sucesso e falha nas operacoes principais.

### RNF-08 - Compatibilidade

A interface deve ser responsiva em desktop e dispositivos moveis e utilizar Angular 22, TypeScript 6 e Express 5.

### RNF-09 - Persistencia

Usuarios, organizacoes, categorias, doacoes, imagens, interesses, preferencias, solicitacoes, notificacoes, denuncias, sessoes e tokens devem ser persistidos em SQLite. O modo WAL deve ser utilizado no banco.

### RNF-10 - Execucao e implantacao

O projeto deve iniciar frontend e API com um unico comando de desenvolvimento. A API deve usar porta configuravel por `PORT` e o banco deve aceitar caminho configuravel por `DATABASE_PATH`. O build Angular deve ser servido pela API quando existir em `dist/NexoDoa`.

### RNF-11 - Privacidade

Dados pessoais e dados de organizacao devem ser apresentados apenas ao contexto autorizado. A API nao deve retornar hashes de senha, tokens ou dados internos de sessao ao frontend.

## 5. Regras de negocio

| Codigo | Regra |
|---|---|
| RN-01 | Contas podem pertencer somente aos perfis EMPRESA_DOADORA, ORGANIZACAO_RECEPTORA ou ADMIN. |
| RN-02 | Uma organizacao pertence a um unico usuario, identificado pela chave usuario_id. |
| RN-03 | Nao podem existir dois usuarios com o mesmo e-mail. |
| RN-04 | Apenas empresas doadoras podem publicar doacoes. |
| RN-05 | Uma doacao pertence a uma organizacao e a uma categoria ativa no momento da criacao. |
| RN-06 | Somente o proprietario da doacao pode altera-la ou cancelar-la. |
| RN-07 | A mesma organizacao nao deve receber notificacao da sua propria doacao. |
| RN-08 | A notificacao exige interesse na categoria, organizacao ativa, usuario nao bloqueado e e-mail verificado. |
| RN-09 | Preferencias de notificacao desativadas impedem o envio por categoria. |
| RN-10 | O cancelamento administrativo ou pela empresa muda a situacao para CANCELADA, mas nao exclui o registro. |
| RN-11 | Imagens podem ser JPEG, PNG ou WebP e tem tamanho maximo de 5 MB. |
| RN-12 | Usuarios bloqueados nao podem manter uma sessao valida; sessoes existentes devem ser ignoradas. |
| RN-13 | Uma conta desativada pelo administrador deve ter o usuario vinculado marcado como bloqueado. |
| RN-14 | Senhas devem ter ao menos 8 caracteres. |
| RN-15 | A recuperacao de senha invalida tokens anteriores da mesma conta. |
| RN-16 | A verificacao de e-mail invalida tokens anteriores da mesma conta. |
| RN-17 | O catalogo publico nao deve incluir doacoes canceladas, concluidas, expiradas ou em situacoes nao permitidas. |
| RN-18 | CNPJ/identificacao pode existir como texto, mas o fluxo atual nao valida formato formal nem unicidade. |

## 6. Entidades principais

- Usuario;
- Organizacao;
- Categoria;
- Doacao;
- Imagem da doacao;
- Interesse;
- Preferencia de notificacao;
- Solicitacao;
- Notificacao;
- Historico de doacao;
- Log administrativo;
- Denuncia;
- Sessao;
- Token de recuperacao;
- Token de verificacao de e-mail.

## 7. Estados relevantes

### Situacoes de doacao

- `DISPONIVEL`
- `EM_NEGOCIACAO`
- `CONCLUIDA`
- `CANCELADA`
- `EXPIRADA`

### Situacoes de denuncia

- `ABERTA`
- `EM_ANALISE`
- `RESOLVIDA`
- `REJEITADA`

### Resultados de notificacao

- `PENDENTE`
- `SUCESSO`
- `FALHA`

## 8. Pendencias e inconsistencias identificadas

Os seguintes itens aparecem na interface ou nos modelos, mas ainda exigem implementacao ou correcao no backend:

1. O frontend oferece metodos para criar e atualizar categorias administrativas, mas a API nao possui os respectivos endpoints POST/PATCH `/api/admin/categorias` e `/api/admin/categorias/:id`.
2. O frontend oferece atualizacao da situacao de denuncia, mas a API administrativa de denuncias retorna uma lista vazia e nao implementa PATCH da situacao.
3. O frontend oferece remocao de imagem e consulta de contato da doacao, mas os endpoints correspondentes nao foram encontrados na API atual.
4. A entidade solicitacoes existe no banco e no painel, mas nao foi encontrada API completa para criar ou aprovar solicitacoes no trecho principal analisado.
5. O painel administrativo de pessoas fisicas pode nao corresponder a um endpoint dedicado; a API atual busca principalmente organizacoes em `/api/admin/empresas`.
6. O README anterior afirma que nao havia backend ou banco, mas o projeto atual inclui ambos. Este documento substitui essa descricao desatualizada.

## 9. Criterios de aceitacao gerais

Uma entrega de requisito sera considerada concluida quando:

- a funcionalidade estiver disponivel pela interface;
- a API validar entrada e autorizacao;
- mensagens de sucesso e erro forem apresentadas;
- a persistencia refletir o estado atualizado;
- perfis sem permissao receberem HTTP 401 ou 403;
- o recurso nao puder ser criado, editado ou removido por outro usuario sem autorizacao;
- o fluxo puder ser confirmado por teste funcional manual ou automatizado.
