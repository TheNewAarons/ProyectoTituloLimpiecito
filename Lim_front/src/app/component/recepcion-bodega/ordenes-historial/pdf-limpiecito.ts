import * as html2pdf from 'html2pdf.js';

// RF-BOD-03 (pedido del dueño): genera el PDF de un bloque con el diseño Limpiecito y agrega en cada hoja
// el pie "<pie> · Página X de Y". Lo usan el reporte mensual y el PDF de una orden.
export function descargarPdfLimpiecito(elemento: HTMLElement, archivo: string, pie: string): Promise<any> {
  const opciones = {
    filename: archivo,
    margin: [10, 10, 14, 10],
    image: { type: 'jpeg', quality: 0.95 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: 'mm', orientation: 'portrait', format: 'letter' },
    pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.pdf-sin-corte'] }
  };
  return html2pdf().from(elemento).set(opciones).toPdf().get('pdf').then((doc: any) => {
    const paginas = doc.internal.getNumberOfPages();
    const ancho = doc.internal.pageSize.getWidth();
    const alto = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= paginas; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text(pie, 10, alto - 6);
      doc.text('Página ' + i + ' de ' + paginas, ancho - 10, alto - 6, { align: 'right' });
    }
  }).save();
}

export function fechaEmision(): string {
  return new Date().toLocaleString('es-CL', {
    timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}
