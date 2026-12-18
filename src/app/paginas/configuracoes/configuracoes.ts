import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AvatarGaleria } from '../../componentes/avatar-galeria/avatar-galeria';
import { CategoriaNotificacao, CanalNotificacao, PreferenciasUsuario, categoriasPreferenciasNotificacao } from '../../modelos/preferencias-usuario';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CatalogoServico } from '../../servicos/catalogo.servico';
import { ConfiguracoesServico } from '../../servicos/configuracoes.servico';

type CategoriaConfiguracao =
  | 'conta'
  | 'notificacoes'
  | 'privacidade'
  | 'acessibilidade'
  | 'aparencia'
  | 'ajuda'
  | 'gerais';

const preferenciasPadrao: PreferenciasUsuario = {
  notificacoes: {
    canais: { email: true, plataforma: true },
    categorias: {
      novasMensagens: { email: true, plataforma: true },
      atualizacoesPublicacoes: { email: true, plataforma: true },
      comentariosInteracoes: { email: true, plataforma: true },
      doacoesRecebidas: { email: true, plataforma: true },
      atualizacoesCampanhas: { email: true, plataforma: true },
      avisosPlataforma: { email: true, plataforma: true },
      segurancaConta: { email: true, plataforma: true },
      novidades: { email: true, plataforma: true },
    },
  },
  acessibilidade: {
    tamanhoFonte: 'padrao',
    altoContraste: false,
    reduzirAnimacoes: false,
    legibilidade: false,
  },
  aparencia: { tema: 'escuro' },
  privacidade: { compartilharTelefone: true },
  gerais: { lembrarCategoria: true, categoriaInicial: 'conta' },
};

@Component({
  imports: [AvatarGaleria, ReactiveFormsModule],
  standalone: true,
  selector: 'app-configuracoes',
  templateUrl: './configuracoes.html',
})
export class Configuracoes implements OnInit, OnDestroy {
  private readonly formularioBuilder = inject(FormBuilder);
  protected readonly autenticacao = inject(AutenticacaoServico);
  private readonly catalogo = inject(CatalogoServico);
  private readonly configuracoesServico = inject(ConfiguracoesServico);
  private readonly roteador = inject(Router);
  private readonly rota = inject(ActivatedRoute);
  private readonly alteracoes = inject(ChangeDetectorRef);
  private temporizadorSalvamento: ReturnType<typeof setTimeout> | null = null;
  private salvamentoEmAndamento = false;
  private salvamentoPendente = false;

  protected readonly categorias = [
    { id: 'conta', rotulo: 'Conta', icone: '♙' },
    { id: 'notificacoes', rotulo: 'Notificações', icone: '✉' },
    { id: 'privacidade', rotulo: 'Privacidade e segurança', icone: '◇' },
    { id: 'acessibilidade', rotulo: 'Acessibilidade', icone: '◉' },
    { id: 'aparencia', rotulo: 'Aparência', icone: '◐' },
    { id: 'ajuda', rotulo: 'Ajuda e suporte', icone: '?' },
    { id: 'gerais', rotulo: 'Preferências gerais', icone: '⚙' },
  ] as const;
  protected readonly categoriasNotificacao = categoriasPreferenciasNotificacao;
  protected readonly canais: { chave: CanalNotificacao; rotulo: string }[] = [
    { chave: 'email', rotulo: 'E-mail' },
    { chave: 'plataforma', rotulo: 'Dentro da plataforma' },
  ];

  protected readonly categoriaSelecionada = signal<CategoriaConfiguracao>('conta');
  protected readonly preferencias = signal<PreferenciasUsuario>(preferenciasPadrao);
  protected readonly carregando = signal(true);
  protected readonly salvandoPreferencias = signal(false);
  protected readonly mensagemPreferencias = signal('');
  protected readonly erro = signal('');
  protected readonly mensagemConta = signal('');
  protected readonly erroConta = signal('');
  protected readonly salvandoConta = signal(false);
  protected readonly emailVerificado = signal(false);
  protected readonly suporteDisponivel = signal(false);
  protected readonly carregandoSessoes = signal(false);
  protected readonly sessoes = signal({ totalAtivas: 0, outrasSessoes: 0, historicoAcessosDisponivel: false });
  protected readonly mensagemSessoes = signal('');
  protected readonly erroSessoes = signal('');
  protected readonly revogandoSessoes = signal(false);
  protected readonly confirmarExclusao = signal(false);
  protected readonly excluindoConta = signal(false);
  protected readonly erroExclusao = signal('');
  protected readonly mensagemEmail = signal('');
  protected readonly erroEmail = signal('');
  protected readonly enviandoEmail = signal(false);
  protected readonly mensagemSenha = signal('');
  protected readonly erroSenha = signal('');
  protected readonly salvandoSenha = signal(false);
  protected readonly mensagemSuporte = signal('');
  protected readonly erroSuporte = signal('');
  protected readonly enviandoSuporte = signal(false);

  protected readonly formularioConta = this.formularioBuilder.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(160)]],
    telefone: ['', [Validators.required, Validators.maxLength(30)]],
  });
  protected readonly formularioEmail = this.formularioBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(160)]],
    senha: ['', Validators.required],
  });
  protected readonly formularioSenha = this.formularioBuilder.nonNullable.group({
    senhaAtual: ['', Validators.required],
    novaSenha: ['', [Validators.required, Validators.minLength(8)]],
    confirmarSenha: ['', Validators.required],
  });
  protected readonly formularioExclusao = this.formularioBuilder.nonNullable.group({
    senha: ['', Validators.required],
  });
  protected readonly formularioSuporte = this.formularioBuilder.nonNullable.group({
    assunto: ['', [Validators.required, Validators.minLength(4), Validators.maxLength(120)]],
    descricao: ['', [Validators.required, Validators.minLength(20), Validators.maxLength(5000)]],
  });

  async ngOnInit(): Promise<void> {
    const usuario = this.autenticacao.usuario();
    this.formularioConta.setValue({
      nome: usuario?.nome ?? '',
      telefone: usuario?.telefone ?? '',
    });

    try {
      const resposta = await firstValueFrom(this.configuracoesServico.obterPreferencias());
      this.preferencias.set(resposta.configuracoes);
      this.emailVerificado.set(resposta.emailVerificado === true);
      this.suporteDisponivel.set(resposta.suporteDisponivel === true);
      this.selecionarCategoriaInicial(resposta.configuracoes);
      this.aplicarPreferenciasVisuais(resposta.configuracoes);
    } catch (erro) {
      this.erro.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível carregar as preferências da conta.'));
    }

    await this.carregarSessoes();
    this.carregando.set(false);
    this.alteracoes.detectChanges();
  }

  ngOnDestroy(): void {
    if (this.temporizadorSalvamento) clearTimeout(this.temporizadorSalvamento);
  }

  protected selecionarCategoria(categoria: CategoriaConfiguracao): void {
    this.categoriaSelecionada.set(categoria);
    const atual = this.preferencias();
    if (atual.gerais.lembrarCategoria && atual.gerais.categoriaInicial !== categoria) {
      this.preferencias.set({
        ...atual,
        gerais: { ...atual.gerais, categoriaInicial: categoria },
      });
      this.agendarSalvamentoPreferencias();
    }
  }

  protected selecionarCategoriaMobile(evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value as CategoriaConfiguracao;
    if (this.categorias.some((categoria) => categoria.id === valor)) {
      this.selecionarCategoria(valor);
    }
  }

  protected async salvarConta(): Promise<void> {
    this.formularioConta.markAllAsTouched();
    this.erroConta.set('');
    this.mensagemConta.set('');
    if (this.formularioConta.invalid) return;
    this.salvandoConta.set(true);
    try {
      const valores = this.formularioConta.getRawValue();
      await firstValueFrom(this.autenticacao.atualizarPerfil(valores));
      this.mensagemConta.set('Informações pessoais salvas.');
    } catch (erro) {
      this.erroConta.set(this.autenticacao.mensagemErro(erro, 'Não foi possível salvar as informações pessoais.'));
    } finally {
      this.salvandoConta.set(false);
      this.alteracoes.detectChanges();
    }
  }

  protected async solicitarAlteracaoEmail(): Promise<void> {
    this.formularioEmail.markAllAsTouched();
    this.erroEmail.set('');
    this.mensagemEmail.set('');
    if (this.formularioEmail.invalid) return;
    this.enviandoEmail.set(true);
    try {
      const valores = this.formularioEmail.getRawValue();
      const resposta = await firstValueFrom(
        this.configuracoesServico.solicitarAlteracaoEmail(valores.email, valores.senha),
      );
      this.mensagemEmail.set(resposta.mensagem);
      this.formularioEmail.reset();
    } catch (erro) {
      this.erroEmail.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível solicitar a alteração do e-mail.'));
    } finally {
      this.enviandoEmail.set(false);
    }
  }

  protected async alterarSenha(): Promise<void> {
    this.formularioSenha.markAllAsTouched();
    this.erroSenha.set('');
    this.mensagemSenha.set('');
    if (this.formularioSenha.invalid) return;
    const valores = this.formularioSenha.getRawValue();
    if (valores.novaSenha !== valores.confirmarSenha) {
      this.erroSenha.set('A confirmação da nova senha não corresponde.');
      return;
    }
    this.salvandoSenha.set(true);
    try {
      const resposta = await firstValueFrom(
        this.autenticacao.atualizarSenha(valores.senhaAtual, valores.novaSenha),
      );
      this.formularioSenha.reset();
      this.mensagemSenha.set(resposta.mensagem);
      await this.carregarSessoes();
    } catch (erro) {
      this.erroSenha.set(this.autenticacao.mensagemErro(erro, 'Não foi possível atualizar a senha.'));
    } finally {
      this.salvandoSenha.set(false);
    }
  }

  protected async carregarSessoes(): Promise<void> {
    this.carregandoSessoes.set(true);
    this.erroSessoes.set('');
    try {
      const resposta = await firstValueFrom(this.configuracoesServico.obterSessoes());
      this.sessoes.set(resposta);
    } catch (erro) {
      this.erroSessoes.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível consultar as sessões.'));
    } finally {
      this.carregandoSessoes.set(false);
    }
  }

  protected async revogarOutrasSessoes(): Promise<void> {
    this.erroSessoes.set('');
    this.mensagemSessoes.set('');
    this.revogandoSessoes.set(true);
    try {
      const resposta = await firstValueFrom(this.configuracoesServico.revogarOutrasSessoes());
      this.mensagemSessoes.set(`${resposta.sessoesRevogadas} sessão(ões) encerrada(s).`);
      await this.carregarSessoes();
    } catch (erro) {
      this.erroSessoes.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível encerrar as outras sessões.'));
    } finally {
      this.revogandoSessoes.set(false);
    }
  }

  protected alterarCanal(canal: CanalNotificacao, evento: Event): void {
    const ativo = (evento.target as HTMLInputElement).checked;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      notificacoes: {
        ...atual.notificacoes,
        canais: { ...atual.notificacoes.canais, [canal]: ativo },
      },
    });
    this.salvarAgoraPreferencias();
  }

  protected alterarCategoriaNotificacao(
    categoria: CategoriaNotificacao,
    canal: CanalNotificacao,
    evento: Event,
  ): void {
    const ativo = (evento.target as HTMLInputElement).checked;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      notificacoes: {
        ...atual.notificacoes,
        categorias: {
          ...atual.notificacoes.categorias,
          [categoria]: { ...atual.notificacoes.categorias[categoria], [canal]: ativo },
        },
      },
    });
    this.salvarAgoraPreferencias();
  }

  protected alterarAcessibilidade(
    campo: 'altoContraste' | 'reduzirAnimacoes' | 'legibilidade',
    evento: Event,
  ): void {
    const valor = (evento.target as HTMLInputElement).checked;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      acessibilidade: { ...atual.acessibilidade, [campo]: valor },
    });
    this.aplicarPreferenciasVisuais(this.preferencias());
    this.salvarAgoraPreferencias();
  }

  protected alterarTamanhoFonte(evento: Event): void {
    const tamanhoFonte = (evento.target as HTMLSelectElement).value as PreferenciasUsuario['acessibilidade']['tamanhoFonte'];
    if (!['menor', 'padrao', 'maior'].includes(tamanhoFonte)) return;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      acessibilidade: { ...atual.acessibilidade, tamanhoFonte },
    });
    this.aplicarPreferenciasVisuais(this.preferencias());
    this.salvarAgoraPreferencias();
  }

  protected alterarTema(evento: Event): void {
    const tema = (evento.target as HTMLSelectElement).value as PreferenciasUsuario['aparencia']['tema'];
    if (!['escuro', 'claro', 'sistema'].includes(tema)) return;
    const atual = this.preferencias();
    this.preferencias.set({ ...atual, aparencia: { tema } });
    this.aplicarPreferenciasVisuais(this.preferencias());
    this.salvarAgoraPreferencias();
  }

  protected alterarPrivacidade(evento: Event): void {
    const compartilharTelefone = (evento.target as HTMLInputElement).checked;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      privacidade: { compartilharTelefone },
    });
    this.salvarAgoraPreferencias();
  }

  protected alterarPreferenciaGeral(evento: Event): void {
    const lembrarCategoria = (evento.target as HTMLInputElement).checked;
    const atual = this.preferencias();
    this.preferencias.set({
      ...atual,
      gerais: { ...atual.gerais, lembrarCategoria },
    });
    this.salvarAgoraPreferencias();
  }

  protected abrirConfirmacaoExclusao(): void {
    this.erroExclusao.set('');
    this.formularioExclusao.reset();
    this.confirmarExclusao.set(true);
  }

  protected cancelarExclusao(): void {
    this.confirmarExclusao.set(false);
    this.erroExclusao.set('');
    this.formularioExclusao.reset();
  }

  protected async excluirConta(): Promise<void> {
    this.erroExclusao.set('');
    this.formularioExclusao.markAllAsTouched();
    if (this.formularioExclusao.invalid) return;
    this.excluindoConta.set(true);
    try {
      await firstValueFrom(this.autenticacao.excluirConta(this.formularioExclusao.controls.senha.value));
      this.confirmarExclusao.set(false);
      await this.roteador.navigateByUrl('/?contaExcluida=1');
    } catch (erro) {
      this.erroExclusao.set(this.autenticacao.mensagemErro(erro, 'Não foi possível concluir a exclusão da conta.'));
    } finally {
      this.excluindoConta.set(false);
    }
  }

  protected async reenviarVerificacao(): Promise<void> {
    const usuario = this.autenticacao.usuario();
    if (!usuario) return;
    this.erro.set('');
    try {
      const resposta = await firstValueFrom(this.autenticacao.reenviarVerificacao(usuario.email));
      this.mensagemEmail.set(resposta.mensagem);
    } catch (erro) {
      this.erro.set(this.autenticacao.mensagemErro(erro, 'Não foi possível reenviar o link de confirmação.'));
    }
  }

  protected async reportarProblema(): Promise<void> {
    this.formularioSuporte.markAllAsTouched();
    this.erroSuporte.set('');
    this.mensagemSuporte.set('');
    if (this.formularioSuporte.invalid) return;
    this.enviandoSuporte.set(true);
    try {
      const resposta = await firstValueFrom(
        this.configuracoesServico.reportarProblema(this.formularioSuporte.getRawValue()),
      );
      this.mensagemSuporte.set(resposta.mensagem);
      this.formularioSuporte.reset();
    } catch (erro) {
      this.erroSuporte.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível encaminhar a solicitação.'));
    } finally {
      this.enviandoSuporte.set(false);
    }
  }

  private selecionarCategoriaInicial(preferencias: PreferenciasUsuario): void {
    if (this.rota.snapshot.url.some((segmento) => segmento.path === 'notificacoes')) {
      this.categoriaSelecionada.set('notificacoes');
      return;
    }
    const query = this.rota.snapshot.queryParamMap.get('categoria');
    const categoriaQuery = query === 'ajuda' ? 'ajuda' : query;
    const preferida = preferencias.gerais.lembrarCategoria
      ? preferencias.gerais.categoriaInicial
      : 'conta';
    const inicial = this.categorias.some((categoria) => categoria.id === categoriaQuery)
      ? categoriaQuery as CategoriaConfiguracao
      : this.categorias.some((categoria) => categoria.id === preferida)
        ? preferida as CategoriaConfiguracao
        : 'conta';
    this.categoriaSelecionada.set(inicial);
  }

  private aplicarPreferenciasVisuais(preferencias: PreferenciasUsuario): void {
    const html = document.documentElement;
    html.dataset['tema'] = preferencias.aparencia.tema;
    html.dataset['tamanhoFonte'] = preferencias.acessibilidade.tamanhoFonte;
    html.dataset['altoContraste'] = String(preferencias.acessibilidade.altoContraste);
    html.dataset['reduzirAnimacoes'] = String(preferencias.acessibilidade.reduzirAnimacoes);
    html.dataset['legibilidade'] = String(preferencias.acessibilidade.legibilidade);
  }

  private agendarSalvamentoPreferencias(): void {
    this.mensagemPreferencias.set('');
    this.erro.set('');
    if (this.temporizadorSalvamento) clearTimeout(this.temporizadorSalvamento);
    this.temporizadorSalvamento = setTimeout(() => {
      void this.salvarPreferencias();
    }, 500);
  }

  private salvarAgoraPreferencias(): void {
    this.aplicarPreferenciasVisuais(this.preferencias());
    this.agendarSalvamentoPreferencias();
  }

  private async salvarPreferencias(): Promise<void> {
    if (this.salvamentoEmAndamento) {
      this.salvamentoPendente = true;
      return;
    }
    this.salvamentoEmAndamento = true;
    this.salvandoPreferencias.set(true);
    do {
      this.salvamentoPendente = false;
      try {
        const resposta = await firstValueFrom(
          this.configuracoesServico.salvarPreferencias(this.preferencias()),
        );
        this.mensagemPreferencias.set(`Salvo às ${new Date(resposta.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`);
        this.erro.set('');
      } catch (erro) {
        this.erro.set(this.configuracoesServico.mensagemErro(erro, 'Não foi possível salvar as preferências.'));
        break;
      }
    } while (this.salvamentoPendente);
    this.salvamentoEmAndamento = false;
    this.salvandoPreferencias.set(false);
    this.alteracoes.detectChanges();
  }
}
