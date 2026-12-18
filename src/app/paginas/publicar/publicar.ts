import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, firstValueFrom, timeout } from 'rxjs';
import { CatalogoServico } from '../../servicos/catalogo.servico';
import { CategoriaCatalogo, DoacaoCatalogo } from '../../modelos/catalogo';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  standalone: true,
  selector: 'app-publicar',
  templateUrl: './publicar.html',
})
export class Publicar implements OnInit {
  private readonly formulario = inject(FormBuilder).nonNullable;
  protected readonly catalogo = inject(CatalogoServico);
  private readonly alteracoes = inject(ChangeDetectorRef);
  protected readonly formularioDoacao = this.formulario.group({
    titulo: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    descricao: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(2000)]],
    categoriaId: ['', Validators.required],
    conservacao: ['NOVO' as 'NOVO' | 'USADO', Validators.required],
    quantidade: ['', [Validators.required, Validators.maxLength(100)]],
    unidade: ['unidades', Validators.required],
    cidade: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    estado: ['', [Validators.required, Validators.pattern(/^[a-zA-Z]{2}$/)]],
    expiraEm: [''],
    enviarNotificacao: [true],
  });

  protected categorias: CategoriaCatalogo[] = [];
  protected arquivos: File[] = [];
  protected doacaoCriada: DoacaoCatalogo | null = null;
  protected falhasNotificacao = 0;
  protected carregandoCategorias = true;
  protected enviando = false;
  protected erro = '';
  protected mensagem = '';

  async ngOnInit(): Promise<void> {
    try {
      this.categorias = await firstValueFrom(this.catalogo.listarCategorias());
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível carregar as categorias. Tente novamente.',
      );
    } finally {
      this.carregandoCategorias = false;
      this.alteracoes.detectChanges();
    }
  }

  selecionarArquivos(evento: Event): void {
    const entrada = evento.target as HTMLInputElement;
    const selecionados = Array.from(entrada.files ?? []);
    const invalidos = selecionados.filter(
      (arquivo) =>
        !['image/jpeg', 'image/png', 'image/webp'].includes(arquivo.type) ||
        arquivo.size > 5 * 1024 * 1024,
    );
    if (invalidos.length > 0) {
      this.erro = 'Use imagens JPEG, PNG ou WebP de até 5 MB cada.';
      entrada.value = '';
      return;
    }
    this.erro = '';
    this.arquivos = selecionados;
  }

  async publicar(): Promise<void> {
    if (this.enviando) return;
    this.erro = '';
    this.mensagem = '';

    if (this.doacaoCriada) {
      await this.enviarFotosPendentes();
      return;
    }

    if (this.formularioDoacao.invalid) {
      this.formularioDoacao.markAllAsTouched();
      this.erro = 'Revise os campos obrigatórios antes de publicar.';
      return;
    }

    this.enviando = true;
    const dados = this.formularioDoacao.getRawValue();
    const expiraEm = dados.expiraEm
      ? new Date(`${dados.expiraEm}T23:59:59`).toISOString()
      : undefined;

    try {
      const resultado = await firstValueFrom(
        this.catalogo.criarDoacao({
          titulo: dados.titulo.trim(),
          descricao: dados.descricao.trim(),
          categoriaId: dados.categoriaId,
          conservacao: dados.conservacao,
          quantidade: `${dados.quantidade.trim()} ${dados.unidade}`,
          cidade: dados.cidade.trim(),
          estado: dados.estado.trim().toUpperCase(),
          enviarNotificacao: dados.enviarNotificacao,
          ...(expiraEm ? { expiraEm } : {}),
        }).pipe(
          timeout(30000),
          finalize(() => {
            this.enviando = false;
          }),
        ),
      );
      this.doacaoCriada = resultado;
      this.falhasNotificacao = resultado.notificacoes.falhas;
      this.formularioDoacao.disable();
      if (this.arquivos.length > 0) {
        await this.enviarArquivosSelecionados();
      } else {
        this.mensagem = 'Doação publicada com sucesso.';
      }
    } catch (erro) {
      this.erro = this.catalogo.mensagemErro(
        erro,
        'Não foi possível publicar a doação. Tente novamente.',
      );
    } finally {
      this.enviando = false;
    }
  }

  private async enviarFotosPendentes(): Promise<void> {
    this.enviando = true;
    this.erro = '';
    this.mensagem = '';
    try {
      await this.enviarArquivosSelecionados();
    } finally {
      this.enviando = false;
    }
  }

  private async enviarArquivosSelecionados(): Promise<void> {
    const pendentes: File[] = [];
    const falhas: string[] = [];
    for (const arquivo of this.arquivos) {
      try {
        await firstValueFrom(
          this.catalogo.adicionarImagem(this.doacaoCriada!.id, arquivo).pipe(
            timeout(30000),
            finalize(() => {
              this.enviando = false;
            }),
          ),
        );
      } catch (erro) {
        pendentes.push(arquivo);
        falhas.push(
          this.catalogo.mensagemErro(
            erro,
            `Falha ao enviar ${arquivo.name}.`,
          ),
        );
      }
    }
    this.arquivos = pendentes;
    if (pendentes.length > 0) {
      this.erro =
        `A doação foi publicada, mas ${pendentes.length} imagem(ns) não foram enviadas. ` +
        `${falhas[0]} Tente enviar novamente.`;
      if (this.falhasNotificacao > 0) {
        this.erro += ` ${this.falhasNotificacao} notificação(ões) por e-mail também falharam; as tentativas foram registradas.`;
      }
      this.alteracoes.detectChanges();
      return;
    }
    this.formularioDoacao.disable();
    if (this.falhasNotificacao > 0) {
      this.erro =
        `Doação publicada; ${this.falhasNotificacao} notificação(ões) por e-mail falharam. ` +
        'As tentativas foram registradas no histórico.';
    } else {
      this.mensagem = 'Doação publicada e imagens enviadas com sucesso.';
    }
    this.alteracoes.detectChanges();
  }
}
