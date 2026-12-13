import { NgTemplateOutlet } from '@angular/common';
import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  imports: [NgTemplateOutlet, RouterLink],
  standalone: true,
  selector: 'app-marca',
  templateUrl: './marca.html',
})
export class Marca {
  @Input() clicavel = true;
  @Input() rota = '/';
}
