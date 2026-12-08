export class CcIngreso {
	constructor(
		public id: number,
        public monto: string,
        public comentario: string,
        public fecha: string,
        public centroCostoId: number,
        public tipo_documento: string = '',
        public numero_documento: string = '',
        public fecha_emision: string = '',
        public fecha_vencimiento: string = ''
	){}
}
