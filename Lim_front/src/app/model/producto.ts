export class Producto {
	constructor(
		public id: number,
        public nombre: string,
        public descripcion: string,
        public tipo: number,
        public estado:number,
        public stock:string,
        public precio:string        
	){}
	// RF-BOD-01: INSUMO | EPP (secciones de la solicitud de bodega)
	public categoria: string = 'INSUMO';
}