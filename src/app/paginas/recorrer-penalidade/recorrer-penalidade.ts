import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModeracaoServico } from '../../servicos/moderacao.servico';

@Component({
  imports: [FormsModule],
  standalone: true,
  selector: 'app-recorrer-penalidade',
  templateUrl: './recorrer-penalidade.html',
})
export class RecorrerPenalidade {
  private readonly servico = inject(ModeracaoServico);
  protected email = '';
  protected senha = '';
  protected informacao = '';
  protected idConsulta = '';
  protected tokenConsulta = '';
  protected carregando = false;
  protected erro = '';
  protected mensagem = '';
  protected recursoCriado: { id: string; token: string } | null = null;
  protected consulta: { id: string; situacao: string; decisao: string | null; decididaEm: string | null } | null = null;

  protected enviar(evento: Event): void {
    evento.preventDefault();
    this.erro = '';
    this.mensagem = '';
    this.recursoCriado = null;
    this.carregando = true;
    this.servico.enviarRecurso({
      email: this.email,
      senha: this.senha,
      informacao: this.informacao,
    }).subscribe({
      next: (resposta) => {
        this.recursoCriado = { id: resposta.id, token: resposta.token };
        this.mensagem = resposta.mensagem;
        this.senha = '';
        this.informacao = '';
        this.carregando = false;
      },
      error: (erro: unknown) => {
        this.erro = this.servico.mensagemErro(erro, 'Não foi possível registrar o recurso.');
        this.carregando = false;
      },
    });
  }

  protected consultar(evento: Event): void {
    evento.preventDefault();
    this.erro = '';
    this.consulta = null;
    this.carregando = true;
    this.servico.consultarRecurso(this.idConsulta, this.tokenConsulta).subscribe({
      next: (resposta) => {
        this.consulta = resposta;
        this.carregando = false;
      },
      error: (erro: unknown) => {
        this.erro = this.servico.mensagemErro(erro, 'Não foi possível consultar o recurso.');
        this.carregando = false;
      },
    });
  }
}
