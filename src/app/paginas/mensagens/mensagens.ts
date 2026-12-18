import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MensagemSolicitacao, SolicitacaoDoacao } from '../../modelos/catalogo';
import { AutenticacaoServico } from '../../servicos/autenticacao.servico';
import { CatalogoServico } from '../../servicos/catalogo.servico';

@Component({
  imports: [DatePipe],
  standalone: true,
  selector: 'app-mensagens',
  templateUrl: './mensagens.html',
})
export class Mensagens implements OnInit {
  private readonly catalogo = inject(CatalogoServico);
  private readonly autenticacao = inject(AutenticacaoServico);
  private readonly rota = inject(ActivatedRoute);
  protected readonly conversas = signal<SolicitacaoDoacao[]>([]);
  protected readonly selecionada = signal<SolicitacaoDoacao | null>(null);
  protected readonly mensagens = signal<MensagemSolicitacao[]>([]);
  protected readonly textoMensagem = signal('');
  protected readonly carregando = signal(true);
  protected readonly carregandoMensagens = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');

  protected participante(conversa: SolicitacaoDoacao): string {
    const perfil = this.autenticacao.usuario()?.perfil;
    if (perfil === 'EMPRESA_DOADORA') return conversa.solicitante || 'Organização receptora';
    if (perfil === 'ORGANIZACAO_RECEPTORA') return conversa.doadora || 'Empresa doadora';
    return [conversa.solicitante, conversa.doadora].filter(Boolean).join(' · ') || 'Participantes';
  }

  async ngOnInit(): Promise<void> {
    try {
      const conversas = await firstValueFrom(this.catalogo.listarSolicitacoes());
      this.conversas.set(conversas);
      const solicitacaoId = this.rota.snapshot.queryParamMap.get('solicitacao');
      const inicial = conversas.find((item) => item.id === solicitacaoId) ?? conversas[0];
      if (inicial) await this.abrir(inicial);
    } catch (erro) {
      this.erro.set(this.catalogo.mensagemErro(erro, 'Não foi possível carregar as conversas.'));
    } finally {
      this.carregando.set(false);
    }
  }

  async abrir(conversa: SolicitacaoDoacao): Promise<void> {
    this.selecionada.set(conversa);
    this.mensagens.set([]);
    this.erro.set('');
    this.carregandoMensagens.set(true);
    try {
      this.mensagens.set(await firstValueFrom(this.catalogo.listarMensagensSolicitacao(conversa.id)));
    } catch (erro) {
      this.erro.set(this.catalogo.mensagemErro(erro, 'Não foi possível carregar esta conversa.'));
    } finally {
      this.carregandoMensagens.set(false);
    }
  }

  async enviar(evento: SubmitEvent): Promise<void> {
    evento.preventDefault();
    const conversa = this.selecionada();
    const mensagem = this.textoMensagem().trim();
    if (!conversa || !mensagem || this.enviando()) return;

    this.enviando.set(true);
    this.erro.set('');
    try {
      const criada = await firstValueFrom(this.catalogo.enviarMensagemSolicitacao(conversa.id, mensagem));
      this.mensagens.update((atuais) => [...atuais, criada]);
      this.textoMensagem.set('');
    } catch (erro) {
      this.erro.set(this.catalogo.mensagemErro(erro, 'Não foi possível enviar a mensagem.'));
    } finally {
      this.enviando.set(false);
    }
  }
}