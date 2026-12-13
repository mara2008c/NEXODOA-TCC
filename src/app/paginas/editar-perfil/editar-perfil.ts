import { Location } from '@angular/common';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AvatarGaleria } from '../../componentes/avatar-galeria/avatar-galeria';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CatalogoServico } from '../../servicos/catalogo.servico';

@Component({
  imports: [AvatarGaleria, ReactiveFormsModule],
  standalone: true,
  selector: 'app-editar-perfil',
  templateUrl: './editar-perfil.html',
})
export class EditarPerfil implements OnInit {
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly catalogo = inject(CatalogoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  private readonly localizacao = inject(Location);
  private readonly formulario = inject(FormBuilder).nonNullable;

  protected readonly dados = this.formulario.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    telefone: ['', Validators.required],
    razaoSocial: ['', [Validators.required, Validators.minLength(2)]],
    cnpj: [''],
    responsavel: ['', Validators.required],
    endereco: ['', Validators.required],
    cidade: ['', Validators.required],
    estado: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(2)]],
  });

  protected readonly senha = this.formulario.group({
    senhaAtual: ['', Validators.required],
    novaSenha: ['', [Validators.required, Validators.minLength(8)]],
    confirmarSenha: ['', Validators.required],
  });

  protected carregando = true;
  protected salvando = false;
  protected mensagem = '';
  protected erro = '';

  protected voltar(): void {
    this.localizacao.back();
  }

  async ngOnInit(): Promise<void> {
    try {
      const usuario = this.autenticacao.usuario();
      const empresa = await firstValueFrom(this.catalogo.obterMinhaEmpresa());
      this.dados.setValue({
        nome: usuario?.nome ?? empresa.razaoSocial,
        telefone: usuario?.telefone ?? '',
        razaoSocial: empresa.razaoSocial,
        cnpj: empresa.cnpj,
        responsavel: empresa.responsavel,
        endereco: empresa.endereco,
        cidade: empresa.cidade,
        estado: empresa.estado,
      });
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível carregar o perfil.');
    } finally {
      this.carregando = false;
      this.alteracoes.detectChanges();
    }
  }

  protected async alterarSenha(): Promise<void> {
    this.senha.markAllAsTouched();
    this.erro = '';
    this.mensagem = '';

    if (this.senha.invalid) return;

    const valores = this.senha.getRawValue();
    if (valores.novaSenha !== valores.confirmarSenha) {
      this.erro = 'A confirmação da nova senha não corresponde.';
      return;
    }

    this.salvando = true;
    try {
      const resposta = await firstValueFrom(
        this.autenticacao.atualizarSenha(valores.senhaAtual, valores.novaSenha),
      );
      this.senha.reset();
      this.mensagem = resposta.mensagem;
    } catch (erro) {
      this.erro = this.autenticacao.mensagemErro(erro, 'Não foi possível atualizar a senha.');
    } finally {
      this.salvando = false;
      this.alteracoes.detectChanges();
    }
  }

  protected async salvar(): Promise<void> {
    if (this.dados.invalid) {
      this.dados.markAllAsTouched();
      return;
    }

    this.salvando = true;
    this.erro = '';
    this.mensagem = '';
    const valores = this.dados.getRawValue();

    try {
      await firstValueFrom(
        this.autenticacao.atualizarPerfil({
          nome: valores.nome,
          telefone: valores.telefone,
        }),
      );
      await firstValueFrom(
        this.catalogo.atualizarMinhaEmpresa({
          razaoSocial: valores.razaoSocial,
          cnpj: valores.cnpj,
          responsavel: valores.responsavel,
          endereco: valores.endereco,
          cidade: valores.cidade,
          estado: valores.estado,
        }),
      );
      this.mensagem = 'Perfil atualizado.';
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(erro, 'Não foi possível atualizar o perfil.');
    } finally {
      this.salvando = false;
      this.alteracoes.detectChanges();
    }
  }
}
