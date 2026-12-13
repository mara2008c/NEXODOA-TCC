import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';

@Component({
  imports: [RouterLink],
  standalone: true,
  selector: 'app-verificar-email',
  templateUrl: './verificar-email.html',
})
export class VerificarEmail {
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly rota = inject(ActivatedRoute);
  protected readonly token = this.rota.snapshot.queryParamMap.get('token');
  protected readonly carregando = signal(!!this.token);
  protected readonly mensagem = signal('');
  protected readonly erro = signal(
    this.token ? '' : 'Confira seu e-mail para confirmar o endereço cadastrado.',
  );

  constructor() {
    if (this.token) this.verificar();
  }

  private verificar(): void {
    this.autenticacao.verificarEmail(this.token!).subscribe({
      next: ({ mensagem }) => {
        this.carregando.set(false);
        this.mensagem.set(mensagem);
      },
      error: (erro: unknown) => {
        this.carregando.set(false);
        this.erro.set(
          this.autenticacao.mensagemErro(
            erro,
            'Não foi possível confirmar o e-mail. Solicite um novo link.',
          ),
        );
      },
    });
  }
}
