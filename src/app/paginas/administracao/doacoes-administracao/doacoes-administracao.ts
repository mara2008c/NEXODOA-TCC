import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DoacaoAdministracao } from '../../../modelos/administracao';
import { SituacaoDoacao } from '../../../modelos/catalogo';
import { AdministracaoServico } from '../../../servicos/administracao.servico';

@Component({
  imports: [FormsModule],
  standalone: true,
  selector: 'app-doacoes-administrativo',
  templateUrl: './doacoes-administracao.html',
})
export class DoacoesAdministracao implements OnInit {
  protected readonly administracao = inject(AdministracaoServico);
  protected doacoes: DoacaoAdministracao[] = [];
  protected carregando = true;
  protected erro = '';

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    try {
      this.doacoes = await firstValueFrom(this.administracao.listarDoacoes());
      this.erro = '';
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível carregar as publicações.',
      );
    } finally {
      this.carregando = false;
    }
  }

  async cancelar(doacao: DoacaoAdministracao): Promise<void> {
    const motivo = window.prompt(`Informe o motivo do cancelamento de "${doacao.titulo}":`, 'Conteúdo inadequado identificado pela administração.')?.trim();
    if (motivo === undefined) return;
    if (motivo.length > 0 && motivo.length < 10) {
      this.erro = 'Informe um motivo com pelo menos 10 caracteres.';
      return;
    }
    try {
      await firstValueFrom(this.administracao.cancelarDoacao(doacao.id, motivo));
      await this.carregar();
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível cancelar a publicação.',
      );
    }
  }

  protected busca = '';
  protected filtroSituacao = '';

  protected get doacoesFiltradas(): DoacaoAdministracao[] {
    const texto = this.busca.trim().toLowerCase();
    return this.doacoes.filter((doacao) => {
      const correspondeSituacao = !this.filtroSituacao || doacao.situacao === this.filtroSituacao;
      const correspondeTexto = !texto || [
        doacao.titulo,
        doacao.category.nome,
        doacao.doador.company?.razaoSocial ?? '',
        doacao.doador.email,
      ].some((valor) => valor.toLowerCase().includes(texto));
      return correspondeSituacao && correspondeTexto;
    });
  }

  async revisar(doacao: DoacaoAdministracao): Promise<void> {
    const motivo = window.prompt(`Motivo para colocar "${doacao.titulo}" em revisão:`, 'A publicação precisa de uma análise administrativa.')?.trim();
    if (!motivo) return;
    if (motivo.length < 10) {
      this.erro = 'Informe um motivo com pelo menos 10 caracteres.';
      return;
    }
    try {
      await firstValueFrom(this.administracao.revisarDoacao(doacao.id, motivo));
      await this.carregar();
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(erro, 'Não foi possível colocar a publicação em revisão.');
    }
  }

  async rejeitar(doacao: DoacaoAdministracao): Promise<void> {
    const motivo = window.prompt(`Motivo para rejeitar "${doacao.titulo}":`, 'A publicação apresenta inconsistências que impedem a divulgação.')?.trim();
    if (!motivo) return;
    if (motivo.length < 10) {
      this.erro = 'Informe um motivo com pelo menos 10 caracteres.';
      return;
    }
    try {
      await firstValueFrom(this.administracao.rejeitarDoacao(doacao.id, motivo));
      await this.carregar();
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(erro, 'Não foi possível rejeitar a publicação.');
    }
  }

  async liberar(doacao: DoacaoAdministracao): Promise<void> {
    const motivo = window.prompt(`Motivo para liberar "${doacao.titulo}":`, 'A análise foi concluída e a publicação pode ser disponibilizada.')?.trim() ?? '';
    try {
      await firstValueFrom(this.administracao.liberarDoacao(doacao.id, motivo));
      await this.carregar();
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(erro, 'Não foi possível liberar a publicação.');
    }
  }

  rotuloSituacao(situacao: SituacaoDoacao | 'EM_REVISAO' | 'REJEITADA'): string {
    const rotulos: Record<SituacaoDoacao | 'EM_REVISAO' | 'REJEITADA', string> = {
      DISPONIVEL: 'Disponível',
      EM_NEGOCIACAO: 'Em negociação',
      CONCLUIDA: 'Concluída',
      CANCELADA: 'Cancelada',
      EXPIRADA: 'Expirada',
      EM_REVISAO: 'Em revisão',
      REJEITADA: 'Rejeitada',
    };
    return rotulos[situacao];
  }
}
