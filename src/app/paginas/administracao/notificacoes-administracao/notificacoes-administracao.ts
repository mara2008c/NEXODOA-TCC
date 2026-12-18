import { DatePipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { NotificacaoAdministracao } from '../../../modelos/administracao';
import { AdministracaoServico } from '../../../servicos/administracao.servico';

@Component({
  imports: [DatePipe],
  standalone: true,
  selector: 'app-notificacoes-administrativo',
  templateUrl: './notificacoes-administracao.html',
})
export class NotificacoesAdministracao implements OnInit {
  protected readonly administracao = inject(AdministracaoServico);
  protected avisos: NotificacaoAdministracao[] = [];
  protected carregando = true;
  protected erro = '';

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  async carregar(): Promise<void> {
    this.carregando = true;
    this.erro = '';
    try {
      this.avisos = await firstValueFrom(
        this.administracao.listarNotificacoes(),
      );
    } catch (erro) {
      this.erro = this.administracao.mensagemErro(
        erro,
        'Não foi possível carregar o histórico.',
      );
    } finally {
      this.carregando = false;
    }
  }
}
