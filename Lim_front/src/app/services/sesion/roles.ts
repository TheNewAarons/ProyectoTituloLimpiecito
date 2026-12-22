// RNF-SEC-03 (AUT-056): Gerencial tiene los mismos permisos que Administrador (igual que ROL_ADMIN_NOMBRES del backend).
const ADMINISTRADORES = ['ADMINISTRADOR', 'GERENCIAL'];

/** true si el nombre de rol es Administrador o Gerencial (sin importar mayúsculas). */
export function esAdministrador(rol: any): boolean {
  return !!rol && ADMINISTRADORES.indexOf(String(rol).trim().toUpperCase()) !== -1;
}
