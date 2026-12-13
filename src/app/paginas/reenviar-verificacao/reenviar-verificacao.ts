import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-reenviar-verificacao',
  templateUrl: './reenviar-verificacao.html',
})
export class ReenviarVerificacao {
  private readonly formularioBuilder = inject(FormBuilder);
  private readonly autenticacao = inject(AutenticacaoServico);
  protected readonly formulario = this.formularioBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });
  protected readonly mensagem = signal('');
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);

  protected solicitar(): void {
    this.mensagem.set('');
    this.erro.set('');
    this.formulario.markAllAsTouched();
    if (this.formulario.invalid) return;

    this.enviando.set(true);
    this.autenticacao
      .reenviarVerificacao(this.formulario.controls.email.value)
      .subscribe({
        next: ({ mensagem }) => {
          this.enviando.set(false);
          this.mensagem.set(mensagem);
        },
        error: (erro: unknown) => {
          this.enviando.set(false);
          this.erro.set(
            this.autenticacao.mensagemErro(
              erro,
              'Não foi possível solicitar um novo link.',
            ),
          );
        },
      });
  }
}
