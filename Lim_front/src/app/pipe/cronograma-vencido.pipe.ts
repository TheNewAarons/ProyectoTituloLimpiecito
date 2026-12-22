import { Pipe, PipeTransform } from '@angular/core';

/** Hoy (YYYY-MM-DD) en America/Santiago. */
export function hoySantiago(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// RF-PEV-03 (AUT-057): cronograma en curso cuya fecha de término ya pasó (no se cierra solo; solo se avisa).
@Pipe({ name: 'cronogramaVencido' })
export class CronogramaVencidoPipe implements PipeTransform {
  transform(c: { estado?: number; fecha_termino?: string }, hoy: string = hoySantiago()): boolean {
    return !!c && c.estado === 1 && !!c.fecha_termino && String(c.fecha_termino).slice(0, 10) < hoy;
  }
}
