import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Router } from '@angular/router';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { DadosCadastro } from '../../modelos/autenticacao';

const validarSenhasIguais: ValidatorFn = (
  controle: AbstractControl,
): ValidationErrors | null => {
  const senha = controle.get('senha')?.value;
  const confirmarSenha = controle.get('confirmarSenha')?.value;

  if (!senha || !confirmarSenha || senha === confirmarSenha) {
    return null;
  }

  return { senhasDiferentes: true };
};

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-cadastro',
  templateUrl: './cadastro.html',
})
export class Cadastro {
  private readonly construtorFormulario = inject(FormBuilder);
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly roteador = inject(Router);

  protected readonly tipoCadastro = signal<'empresa' | 'ong'>('empresa');
  protected readonly tentouEnviar = signal(false);
  protected readonly mensagem = signal('');
  protected readonly enviando = signal(false);
  protected readonly formulario = this.construtorFormulario.nonNullable.group(
    {
      nomeCompleto: ['', Validators.required],
      responsavel: ['', Validators.required],
      cnpj: [''],
      email: ['', [Validators.required, Validators.email]],
      telefone: ['', Validators.required],
      senha: ['', [Validators.required, Validators.minLength(8)]],
      confirmarSenha: ['', Validators.required],
      aceitouTermos: [false, Validators.requiredTrue],
    },
    { validators: validarSenhasIguais },
  );

  protected selecionarTipo(tipo: 'empresa' | 'ong'): void {
    this.tipoCadastro.set(tipo);
    this.tentouEnviar.set(false);
    this.mensagem.set('');

    if (tipo === 'empresa') {
      this.formulario.controls.responsavel.setValidators(Validators.required);
    } else {
      this.formulario.controls.responsavel.clearValidators();
      this.formulario.controls.responsavel.setValue('', { emitEvent: false });
    }

    this.formulario.controls.responsavel.updateValueAndValidity({ emitEvent: false });
    this.formulario.updateValueAndValidity({ emitEvent: false });
  }

  protected mensagemErro(controle: AbstractControl): string | null {
    if (!this.tentouEnviar() && !controle.touched) {
      return null;
    }

    if (controle.hasError('required') || controle.hasError('requiredTrue')) {
      return 'Este campo é obrigatório.';
    }

    if (controle.hasError('email')) {
      return 'Informe um e-mail válido.';
    }

    if (controle.hasError('minlength')) {
      return 'A senha deve ter ao menos 8 caracteres.';
    }

    if (controle.hasError('maxlength')) {
      return 'Informe a sigla de duas letras.';
    }

    return null;
  }

  protected cadastrar(): void {
    this.tentouEnviar.set(true);
    this.mensagem.set('');
    this.formulario.markAllAsTouched();

    if (this.formulario.invalid) {
      return;
    }

    this.enviando.set(true);
    const valores = this.formulario.getRawValue();
    const dados: DadosCadastro = {
      tipo:
        this.tipoCadastro() === 'empresa'
          ? 'EMPRESA_DOADORA'
          : 'ORGANIZACAO_RECEPTORA',
      email: valores.email,
      senha: valores.senha,
      telefone: valores.telefone,
      aceitouTermos: valores.aceitouTermos,
      ...(this.tipoCadastro() === 'empresa'
        ? {
            razaoSocial: valores.nomeCompleto,
            responsavel: valores.responsavel,
            cnpj: valores.cnpj,
          }
        : { nome: valores.nomeCompleto }),
    };

    this.autenticacao.cadastrar(dados).subscribe({
      next: () => {
        this.enviando.set(false);
        void this.roteador.navigate(['/verificar-email'], {
          queryParams: { email: valores.email },
        });
      },
      error: (erro: unknown) => {
        this.enviando.set(false);
        this.mensagem.set(
          this.autenticacao.mensagemErro(
            erro,
            'Não foi possível criar a conta. Verifique os dados e tente novamente.',
          ),
        );
      },
    });
  }
}
