import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { urlApi } from '../../configuracao-api';

interface Categoria {
  id: string;
  nome: string;
  descricao?: string | null;
}

interface Preferencias {
  organizacao_id: string;
  ativo: number | boolean;
  email_ativo: number | boolean;
}

interface NotificacaoHistorico {
  id: string;
  destinatario_email: string;
  resultado: 'PENDENTE' | 'SUCESSO' | 'FALHA';
  erro?: string | null;
  criado_em: string;
  doacao_id?: string | null;
}

@Component({
  standalone: true,
  selector: 'app-configuracoes-notificacoes',
  imports: [FormsModule],
  templateUrl: './configuracoes-notificacoes.html',
  styleUrl: './configuracoes-notificacoes.css',
})
export class ConfiguracoesNotificacoes implements OnInit {
  private readonly http = inject(HttpClient);

  protected readonly categorias = signal<Categoria[]>([]);
  protected readonly interesses = signal<Categoria[]>([]);
  protected readonly historico = signal<NotificacaoHistorico[]>([]);
  protected readonly carregando = signal(true);
  protected readonly salvando = signal(false);
  protected readonly mensagem = signal('');
  protected readonly erro = signal('');
  protected emailAtivo = true;

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  protected async carregar(): Promise<void> {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const [categorias, interesses, preferencias, historico] = await Promise.all([
        firstValueFrom(this.http.get<Categoria[]>(`${urlApi}/categorias`)),
        firstValueFrom(this.http.get<Categoria[]>(`${urlApi}/empresas/meus-interesses`)),
        firstValueFrom(this.http.get<Preferencias>(`${urlApi}/empresas/preferencias-notificacao`)),
        firstValueFrom(this.http.get<NotificacaoHistorico[]>(`${urlApi}/empresas/notificacoes/historico`)),
      ]);
      this.categorias.set(categorias);
      this.interesses.set(interesses);
      this.emailAtivo = Boolean(preferencias.email_ativo);
      this.historico.set(historico);
    } catch (erro) {
      this.erro.set(this.mensagemErro(erro, 'Não foi possível carregar as preferências de notificação.'));
    } finally {
      this.carregando.set(false);
    }
  }

  protected estaSelecionada(categoriaId: string): boolean {
    return this.interesses().some((categoria) => categoria.id === categoriaId);
  }

  protected alternarInteresse(categoria: Categoria, marcado: boolean): void {
    if (marcado) {
      if (!this.estaSelecionada(categoria.id)) this.interesses.set([...this.interesses(), categoria]);
    } else {
      this.interesses.set(this.interesses().filter((item) => item.id !== categoria.id));
    }
  }

  protected removerInteresse(categoriaId: string): void {
    this.interesses.set(this.interesses().filter((categoria) => categoria.id !== categoriaId));
  }

  protected selecionarTodasCategorias(): void {
    this.interesses.set([...this.categorias()]);
  }

  protected limparCategorias(): void {
    this.interesses.set([]);
  }

  protected async salvar(): Promise<void> {
    this.salvando.set(true);
    this.mensagem.set('');
    this.erro.set('');
    try {
      await firstValueFrom(this.http.put<Categoria[]>(`${urlApi}/empresas/meus-interesses`, {
        categoriasIds: this.interesses().map((categoria) => categoria.id),
      }));
      await firstValueFrom(this.http.put<Preferencias>(`${urlApi}/empresas/preferencias-notificacao`, {
        ativo: this.emailAtivo,
        emailAtivo: this.emailAtivo,
      }));
      await this.carregar();
      this.mensagem.set('Preferências de notificação salvas.');
    } catch (erro) {
      this.erro.set(this.mensagemErro(erro, 'Não foi possível salvar as preferências.'));
    } finally {
      this.salvando.set(false);
    }
  }

  private mensagemErro(erro: unknown, fallback: string): string {
    const resposta = erro as { error?: { mensagem?: string } };
    return resposta.error?.mensagem || fallback;
  }
}
