import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  imports: [RouterLink, RouterLinkActive],
  standalone: true,
  selector: 'app-configuracoes',
  templateUrl: './configuracoes.html',
})
export class Configuracoes {}
