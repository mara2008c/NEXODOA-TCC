import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-verificar-email',
  templateUrl: './verificar-email.html',
})
export class VerificarEmail {
  private readonly formularioBuilder = inject(FormBuilder);
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly rota = inject(ActivatedRoute);
  protected readonly token = this.rota.snapshot.queryParamMap.get('token');
  protected readonly email = this.rota.snapshot.queryParamMap.get('email') ?? '';
  protected readonly formulario = this.formularioBuilder.nonNullable.group({
    codigo: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });
  protected readonly emailProtegido = this.mascararEmail(this.email);
  protected readonly destino = signal('/entrar');
  protected readonly carregando = signal(!!this.token);
  protected readonly reenviando = signal(false);
  protected readonly verificacaoConcluida = signal(false);
  protected readonly segundosRestantes = signal(600);
  protected readonly segundosParaReenviar = signal(30);
  protected readonly mensagem = signal('');
  protected readonly erro = signal(!this.token && !this.email ? 'Não encontramos o endereço do cadastro. Informe novamente o e-mail usado no cadastro.' : '');

  constructor() {
    if (this.token) this.verificar();
    interval(1000).pipe(takeUntilDestroyed()).subscribe(() => {
      this.segundosRestantes.update((valor) => Math.max(0, valor - 1));
      this.segundosParaReenviar.update((valor) => Math.max(0, valor - 1));
    });
  }

  private verificar(): void {
    this.autenticacao.verificarEmail(this.token!).subscribe({
      next: ({ mensagem }) => {
        this.carregando.set(false);
        this.mensagem.set(mensagem);
        this.verificacaoConcluida.set(true);
      },
      error: (erro: unknown) => {
        this.carregando.set(false);
        this.erro.set(
          this.autenticacao.mensagemErro(
            erro,
            'Não foi possível confirmar o e-mail. Solicite um novo código.',
          ),
        );
      },
    });
  }

  protected confirmarCodigo(): void {
    if (this.carregando() || this.reenviando() || this.verificacaoConcluida()) return;
    this.erro.set('');
    this.mensagem.set('');
    this.formulario.markAllAsTouched();
    if (this.formulario.invalid) return;

    this.carregando.set(true);
    this.autenticacao.verificarCodigoEmail(
      this.email,
      this.formulario.controls.codigo.value,
    ).subscribe({
      next: ({ mensagem, token }) => {
        this.carregando.set(false);
        this.mensagem.set(mensagem);
        this.verificacaoConcluida.set(true);
        if (token) this.destino.set('/home');
      },
      error: (erro: unknown) => {
        this.carregando.set(false);
        this.erro.set(this.autenticacao.mensagemErro(erro, 'Não foi possível validar o código.'));
      },
    });
  }

  private mascararEmail(email: string): string {
    const [local, dominio] = email.split('@');
    if (!local || !dominio) return '';
    const inicio = local.slice(0, Math.min(2, local.length));
    return `${inicio}${'*'.repeat(Math.max(3, local.length - inicio.length))}@${dominio}`;
  }

  protected formatarTempo(segundos: number): string {
    const minutos = Math.floor(segundos / 60).toString().padStart(2, '0');
    const restante = (segundos % 60).toString().padStart(2, '0');
    return `${minutos}:${restante}`;
  }

  protected reenviarCodigo(): void {
    if (this.carregando() || this.reenviando() || this.verificacaoConcluida()) return;
    if (!this.email) {
      this.erro.set('Informe o endereço associado ao cadastro.');
      return;
    }
    if (this.segundosParaReenviar() > 0) {
      this.erro.set(`Aguarde ${this.segundosParaReenviar()} segundos para solicitar outro código.`);
      return;
    }

    this.erro.set('');
    this.mensagem.set('');
    this.reenviando.set(true);
    this.autenticacao.reenviarVerificacao(this.email).subscribe({
      next: ({ mensagem }) => {
        this.reenviando.set(false);
        this.mensagem.set(mensagem);
        this.segundosRestantes.set(600);
        this.segundosParaReenviar.set(30);
      },
      error: (erro: unknown) => {
        this.reenviando.set(false);
        if (erro instanceof HttpErrorResponse && Number.isInteger(erro.error?.aguardarSegundos)) {
          this.segundosParaReenviar.set(Math.max(0, erro.error.aguardarSegundos));
        }
        this.erro.set(this.autenticacao.mensagemErro(erro, 'Não foi possível reenviar o código. Tente novamente.'));
      },
    });
  }
}
