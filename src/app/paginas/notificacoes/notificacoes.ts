import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, ChangeDetectorRef, Input, Output, EventEmitter } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { NotificacaoDoacao, NotificacaoInterna } from '../../modelos/catalogo';
import { CatalogoServico } from '../../servicos/catalogo.servico';

@Component({
  imports: [DatePipe],
  standalone: true,
  selector: 'app-notificacoes',
  templateUrl: './notificacoes.html',
})
export class Notificacoes implements OnInit {
  @Input() modo: 'completo' | 'historico' = 'completo';
  @Output() verMais = new EventEmitter<void>();

  private readonly catalogo = inject(CatalogoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  protected avisos: NotificacaoDoacao[] = [];
  protected internas: NotificacaoInterna[] = [];
  protected carregando = true;
  protected erro = '';

  constructor() {}

  protected ultimosAvisos(): NotificacaoDoacao[] {
    return this.avisos.slice(0, 3);
  }

  async ngOnInit(): Promise<void> {
    try {
      const resultado = await firstValueFrom(forkJoin({
        emails: this.catalogo.listarNotificacoes(),
        internas: this.catalogo.listarNotificacoesInternas(),
      }));
      this.avisos = resultado.emails;
      this.internas = resultado.internas;
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível carregar as notificações.');
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  protected naoLidas(): number {
    return this.internas.filter((aviso) => !aviso.lida).length;
  }

  async marcarComoLida(aviso: NotificacaoInterna): Promise<void> {
    if (aviso.lida) return;
    try {
      await firstValueFrom(this.catalogo.marcarNotificacaoInternaComoLida(aviso.id));
      this.internas = this.internas.map((item) => item.id === aviso.id ? { ...item, lida: true } : item);
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível marcar como lida.');
    } finally {
      this.alteracoes.detectChanges();
    }
  }

  async marcarTodasComoLidas(): Promise<void> {
    try {
      await firstValueFrom(this.catalogo.marcarTodasNotificacoesInternasComoLidas());
      this.internas = this.internas.map((aviso) => ({ ...aviso, lida: true }));
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível atualizar as notificações.');
    } finally {
      this.alteracoes.detectChanges();
    }
  }

}
