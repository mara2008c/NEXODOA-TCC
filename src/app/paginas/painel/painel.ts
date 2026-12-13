import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  CategoriaCatalogo,
  DadosEmpresa,
  PreferenciasNotificacao,
  DoacaoCatalogo,
} from '../../modelos/catalogo';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CatalogoServico } from '../../servicos/catalogo.servico';
import { AvatarGaleria } from '../../componentes/avatar-galeria/avatar-galeria';

@Component({
  imports: [AvatarGaleria, ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-painel',
  templateUrl: './painel.html',
})
export class Painel implements OnInit {
  protected readonly autenticacao = inject(AutenticacaoServico);
  protected readonly catalogo = inject(CatalogoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  private readonly formulario = inject(FormBuilder).nonNullable;
  protected readonly formularioEmpresa = this.formulario.group({
    razaoSocial: [
      '',
      [Validators.required, Validators.minLength(2), Validators.maxLength(160)],
    ],
    cnpj: ['', [Validators.required, Validators.pattern(/^\d{14}$/)]],
    responsavel: [
      '',
      [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    ],
    endereco: [
      '',
      [Validators.required, Validators.minLength(3), Validators.maxLength(200)],
    ],
    cidade: [
      '',
      [Validators.required, Validators.minLength(2), Validators.maxLength(80)],
    ],
    estado: [
      '',
      [Validators.required, Validators.pattern(/^[a-zA-Z]{2}$/)],
    ],
  });
  protected metricas: { valor: number; rotulo: string }[] = [];
  protected doacoes: DoacaoCatalogo[] = [];
  protected doacoesDisponiveis: DoacaoCatalogo[] = [];
  protected categorias: CategoriaCatalogo[] = [];
  protected interessesIds = new Set<string>();
  protected empresa: DadosEmpresa | null = null;
  protected oportunidades = 0;
  protected carregando = true;
  protected salvandoInteresses = false;
  protected salvandoEmpresa = false;
  protected editandoEmpresa = false;
  protected mensagemEmpresa = '';
  protected erro = '';
  protected mensagemInteresses = '';
  protected preferencias: PreferenciasNotificacao = {
    ativo: true,
    emailAtivo: true,
    internaAtiva: true,
    whatsappAtivo: false,
    whatsappConsentimento: false,
    whatsappNumero: '',
  };
  protected salvandoPreferencias = false;
  protected mensagemPreferencias = '';

  async ngOnInit(): Promise<void> {
    try {
      const [minhas, disponiveis] = await Promise.all([
        firstValueFrom(this.catalogo.listarMinhasDoacoes()),
        firstValueFrom(this.catalogo.listarDoacoes()),
      ]);
      this.doacoes = minhas.slice(0, 3);
      this.doacoesDisponiveis = disponiveis;

      const perfil = this.autenticacao.usuario()?.perfil;
      if (perfil === 'ORGANIZACAO_RECEPTORA') {
        const [categorias, interesses, empresa, preferencias] = await Promise.all([
          firstValueFrom(this.catalogo.listarCategorias()),
          firstValueFrom(this.catalogo.listarMeusInteresses()),
          firstValueFrom(this.catalogo.obterMinhaEmpresa()),
          firstValueFrom(this.catalogo.obterPreferenciasNotificacao()),
        ]);
        this.categorias = categorias;
        this.interessesIds = new Set(interesses.map(({ id }) => id));
        this.empresa = empresa;
        this.preferencias = preferencias;
        this.formularioEmpresa.setValue({
          razaoSocial: empresa.razaoSocial,
          cnpj: empresa.cnpj,
          responsavel: empresa.responsavel,
          endereco: empresa.endereco,
          cidade: empresa.cidade,
          estado: empresa.estado,
        });
        this.atualizarOportunidades();
      }

      this.metricas = [
        { valor: disponiveis.length, rotulo: 'Doações disponíveis' },
        ...(perfil === 'ORGANIZACAO_RECEPTORA'
          ? [{ valor: this.oportunidades, rotulo: 'Oportunidades compatíveis' }]
          : []),
        { valor: minhas.length, rotulo: 'Minhas publicações' },
        {
          valor: minhas.filter((doacao) => doacao.situacao === 'CONCLUIDA')
            .length,
          rotulo: 'Doações concluídas',
        },
      ];
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível carregar o painel.',
      );
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  alternarInteresse(id: string, evento: Event): void {
    const selecionado = (evento.target as HTMLInputElement).checked;
    const atualizados = new Set(this.interessesIds);
    if (selecionado) atualizados.add(id);
    else atualizados.delete(id);
    this.interessesIds = atualizados;
    this.mensagemInteresses = '';
  }

  async salvarInteresses(): Promise<void> {
    this.salvandoInteresses = true;
    this.erro = '';
    this.mensagemInteresses = '';
    try {
      const interesses = await firstValueFrom(
        this.catalogo.atualizarMeusInteresses([...this.interessesIds]),
      );
      this.interessesIds = new Set(interesses.map(({ id }) => id));
      this.atualizarOportunidades();
      this.mensagemInteresses = 'Interesses atualizados.';
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível salvar os interesses.',
      );
    } finally {
      this.salvandoInteresses = false;
    }
  }

  async salvarPreferencias(): Promise<void> {
    if (this.preferencias.whatsappAtivo && (!this.preferencias.whatsappConsentimento || !this.preferencias.whatsappNumero.trim())) {
      this.mensagemPreferencias = 'Para ativar WhatsApp, informe o número autorizado e registre o consentimento.';
      return;
    }

    this.salvandoPreferencias = true;
    this.mensagemPreferencias = '';
    try {
      this.preferencias = await firstValueFrom(this.catalogo.atualizarPreferenciasNotificacao(this.preferencias));
      this.mensagemPreferencias = 'Preferências de notificações atualizadas.';
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível salvar as preferências.');
    } finally {
      this.salvandoPreferencias = false;
    }
  }

  async salvarEmpresa(): Promise<void> {
    if (this.formularioEmpresa.invalid) {
      this.formularioEmpresa.markAllAsTouched();
      this.erro = 'Revise os dados empresariais antes de salvar.';
      return;
    }
    this.salvandoEmpresa = true;
    this.erro = '';
    this.mensagemEmpresa = '';
    const dados = this.formularioEmpresa.getRawValue();
    try {
      this.empresa = await firstValueFrom(
        this.catalogo.atualizarMinhaEmpresa({
          ...dados,
          cnpj: dados.cnpj.replace(/\D/g, ''),
          estado: dados.estado.toUpperCase(),
        }),
      );
      this.formularioEmpresa.patchValue({
        cnpj: this.empresa.cnpj,
        estado: this.empresa.estado,
      });
      this.editandoEmpresa = false;
      this.mensagemEmpresa = 'Dados empresariais atualizados.';
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível atualizar os dados da empresa.',
      );
    } finally {
      this.salvandoEmpresa = false;
    }
  }

  rotuloSituacao(situacao: DoacaoCatalogo['situacao']): string {
    const rotulos: Record<DoacaoCatalogo['situacao'], string> = {
      DISPONIVEL: 'Disponível',
      EM_NEGOCIACAO: 'Em negociação',
      CONCLUIDA: 'Concluída',
      CANCELADA: 'Cancelada',
      EXPIRADA: 'Expirada',
    };
    return rotulos[situacao];
  }

  private atualizarOportunidades(): void {
    this.oportunidades = this.doacoesDisponiveis.filter((doacao) =>
      this.interessesIds.has(doacao.categoria.id),
    ).length;
    this.metricas = this.metricas.map((metrica) =>
      metrica.rotulo === 'Oportunidades compatíveis'
        ? { ...metrica, valor: this.oportunidades }
        : metrica,
    );
  }
}
