import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import type { PerfilDemonstracao } from '../../modelos/autenticacao';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-entrar',
  templateUrl: './entrar.html',
})
export class Entrar {
  private readonly construtorFormulario = inject(FormBuilder);
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly roteador = inject(Router);
  private readonly rota = inject(ActivatedRoute);

  protected readonly formulario = this.construtorFormulario.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    senha: ['', Validators.required],
  });
  protected readonly tentouEnviar = signal(false);
  protected readonly mensagem = signal('');
  protected readonly enviando = signal(false);
  protected readonly mostrarRecurso = signal(false);
  protected readonly demoHabilitada = signal(false);
  protected readonly demoAberta = signal(false);
  protected readonly acessandoDemo = signal<PerfilDemonstracao | null>(null);
  protected readonly erroDemo = signal('');
  protected readonly contaExcluida =
    this.rota.snapshot.queryParamMap.get('contaExcluida') === '1';

  constructor() {
    this.autenticacao.demonstracaoHabilitada().subscribe({
      next: ({ habilitado }) => this.demoHabilitada.set(habilitado),
      error: () => this.demoHabilitada.set(false),
    });
  }

  protected entrar(): void {
    this.tentouEnviar.set(true);
    this.mensagem.set('');
    this.mostrarRecurso.set(false);
    this.formulario.markAllAsTouched();

    if (this.formulario.invalid) {
      return;
    }

    const voltar = this.rota.snapshot.queryParamMap.get('voltar');
    const destino = voltar?.startsWith('/') && !voltar.startsWith('//')
      ? voltar
      : '/home';
    this.acessar(
      this.formulario.controls.email.value,
      this.formulario.controls.senha.value,
      destino,
    );
  }

  protected alternarDemo(): void {
    this.demoAberta.update((aberta) => !aberta);
    this.erroDemo.set('');
  }

  protected acessarDemonstracao(perfil: PerfilDemonstracao): void {
    this.acessandoDemo.set(perfil);
    this.erroDemo.set('');
    this.autenticacao.entrarDemonstracao(perfil).subscribe({
      next: () => {
        const destino = perfil === 'ADMIN' ? '/administracao/painel' : '/home';
        void this.roteador.navigateByUrl(destino);
      },
      error: (erro: unknown) => {
        this.acessandoDemo.set(null);
        this.erroDemo.set(
          this.autenticacao.mensagemErro(erro, 'Não foi possível acessar a demonstração.'),
        );
      },
      complete: () => this.acessandoDemo.set(null),
    });
  }

  private acessar(email: string, senha: string, destino: string): void {
    this.enviando.set(true);
    this.mensagem.set('');
    this.autenticacao.entrar(email, senha).subscribe({
      next: () => {
        this.enviando.set(false);
        void this.roteador.navigateByUrl(destino);
      },
      error: (erro: unknown) => {
        this.enviando.set(false);
        const codigo = this.codigoErro(erro);
        this.mostrarRecurso.set(codigo === 'CONTA_BANIDA' || codigo === 'CONTA_SUSPENSA');
        this.mensagem.set(
          this.autenticacao.mensagemErro(erro, 'Não foi possível entrar. Tente novamente.'),
        );
      },
    });
  }

  private codigoErro(erro: unknown): string | null {
    if (!(erro instanceof HttpErrorResponse)) return null;
    const corpo: unknown = erro.error;
    if (typeof corpo !== 'object' || corpo === null || !('codigo' in corpo)) {
      return null;
    }
    return typeof corpo.codigo === 'string' ? corpo.codigo : null;
  }
}
