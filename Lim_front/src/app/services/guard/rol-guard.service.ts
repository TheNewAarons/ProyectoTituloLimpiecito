import { Injectable } from '@angular/core';
import { Router, CanActivateChild, ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { LoginService } from '../login/login.service';
import { rolesDeUrl, excluidoDeUrl } from '../../sidebar/sidebar.component';

// Bloquea por URL las pantallas que el menú oculta al rol (misma config `roles`/`excluir` del sidebar).
// El backend sigue siendo quien valida: esto solo evita entrar a una pantalla que respondería 403.
@Injectable()
export class RolGuardService implements CanActivateChild {
  constructor(private loginService: LoginService, private router: Router) {}

  canActivateChild(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean {
    const usuario = this.loginService.obtenerDatosUsuario();
    const rol = usuario && usuario.role ? usuario.role.nombre : null;
    const roles = rolesDeUrl(state.url);
    // `excluir` solo se aplica aquí a roles que pueden volver a /dashboard; al resto ya los redirigen sus guards legacy.
    const excluido = excluidoDeUrl(state.url, rol) && !excluidoDeUrl('/dashboard', rol);
    if (!excluido && (!roles || roles.indexOf(rol) !== -1)) {
      return true;
    }
    this.router.navigateByUrl('/dashboard');
    return false;
  }
}
