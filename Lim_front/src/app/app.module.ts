import { NgModule } from '@angular/core';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule, PreloadAllModules } from '@angular/router';
import { HttpModule } from '@angular/http';
import { APP_BASE_HREF, registerLocaleData } from '@angular/common';
import localeEsCl from '@angular/common/locales/es-CL';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';

//IMPORTACIONES PARA LA UTILIZACIÓN DE FUNCIONES HTTP
import { HttpClientModule } from '@angular/common/http';
import {
  MatAutocompleteModule,
  MatButtonModule,
  MatButtonToggleModule,
  MatCardModule,
  MatCheckboxModule,
  MatChipsModule,
  MatDialogModule,
  MatExpansionModule,
  MatGridListModule,
  MatIconModule,
  MatInputModule,
  MatListModule,
  MatMenuModule,
  MatNativeDateModule,
  MatPaginatorModule,
  MatProgressBarModule,
  MatProgressSpinnerModule,
  MatRadioModule,
  MatRippleModule,
  MatSelectModule,
  MatSidenavModule,
  MatSliderModule,
  MatSlideToggleModule,
  MatSnackBarModule,
  MatSortModule,
  MatTableModule,
  MatTabsModule,
  MatToolbarModule,
  MatTooltipModule,
  MatStepperModule
} from '@angular/material';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { AppComponent } from './app.component';
import { SidebarModule } from './sidebar/sidebar.module';
import { FooterModule } from './shared/footer/footer.module';
import { NavbarModule } from './shared/navbar/navbar.module';
import { AdminLayoutComponent } from './layouts/admin/admin-layout.component';
import { AuthLayoutComponent } from './layouts/auth/auth-layout.component';
import { LoginComponent } from './component/login/login.component';
import { AppRoutes } from './app.routing';

//SERVICIOS GUARD
import { AuthGuardService } from './services/guard/auth-guard.service';
import { RestriccionGuardService } from './services/guard/restriccion-guard.service';
import { ArchivoGuardService } from './services/guard/archivo-guard.service';
import { AppGuardService } from './services/guard/app_guard.service';
import { LvlAppGuardService } from './services/guard/lvl-app-guard.service';
import { RolGuardService } from './services/guard/rol-guard.service';

import { NgxCleaveDirectiveModule } from 'ngx-cleave-directive';
import { SoloPermitidosModule } from './shared/solo-permitidos/solo-permitidos.directive';
import { ConfirmarModule } from './shared/confirmar/confirmar.directive';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { SesionHttpModule } from './services/sesion/token-sesion.interceptor';
import { AvisoErroresHttpModule } from './services/sesion/aviso-errores.interceptor';
import { DobleFirmaMontosHttpModule } from './services/sesion/doble-firma-montos.interceptor';

//RECUPERAR PASSWORD
import { RecuperarPasswordComponent } from './component/recuperar-password/recuperar-password.component';
//RECUPERAR PASSWORD APP
import { RecuperarPassAppComponent } from './component/recuperar-pass-app/recuperar-pass-app.component';


//DATOS DE LOCALE es-CL PARA EL PIPE currency (RF-CAJA-01)
registerLocaleData(localeEsCl);

@NgModule({
  exports: [
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatCheckboxModule,
    MatChipsModule,
    MatStepperModule,
    MatDatepickerModule,
    MatDialogModule,
    MatExpansionModule,
    MatGridListModule,
    MatIconModule,
    MatInputModule,
    MatListModule,
    MatMenuModule,
    MatNativeDateModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    MatRippleModule,
    MatSelectModule,
    MatSidenavModule,
    MatSliderModule,
    MatSlideToggleModule,
    MatSnackBarModule,
    MatSortModule,
    MatTableModule,
    MatTabsModule,
    MatToolbarModule,
    MatTooltipModule,
    ConfirmarModule, // retroalimentación: [appConfirmar] pide confirmación antes de borrar/desactivar con un clic
    // Se exporta aquí porque todos los módulos con formularios ya importan MaterialModule.
    SoloPermitidosModule
  ],
  declarations: []
})
export class MaterialModule {}

@NgModule({
  imports: [
    CommonModule,
    BrowserAnimationsModule,
    FormsModule,ReactiveFormsModule,
    RouterModule.forRoot(AppRoutes, {
      useHash: true,
      preloadingStrategy: PreloadAllModules
    }),
    HttpModule,
    MaterialModule,
    MatNativeDateModule,
    SidebarModule,
    NavbarModule,
    FooterModule,
    HttpClientModule,
    SesionHttpModule, // RNF-SEC-02: la sesión viaja también en las llamadas de las pantallas antiguas (auditoría con usuario)
    AvisoErroresHttpModule, // retroalimentación: aviso flotante cuando una pantalla antigua falla en silencio
    DobleFirmaMontosHttpModule, // RF-CAJA-01: montos sobre el tope (centro, cliente) piden el código de otro administrador (va después: ve el 409 primero)
    NgxCleaveDirectiveModule,
    NgbModule.forRoot()
  ],
  declarations: [AppComponent, AdminLayoutComponent, AuthLayoutComponent, LoginComponent, RecuperarPasswordComponent,RecuperarPassAppComponent],
  providers: [AuthGuardService, RestriccionGuardService, ArchivoGuardService, AppGuardService, LvlAppGuardService, RolGuardService],
  bootstrap: [AppComponent]
})
export class AppModule {}
