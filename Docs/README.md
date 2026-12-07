# Documentación — Limpiecito ERP

Punto de entrada a la documentación del proyecto. La carpeta está separada en dos zonas:

- **Raíz (`Docs/`)** — documentos ancla que `CLAUDE.md`, `.claude/**`, `.gitignore` y los planes activos referencian por ruta exacta. **No mover sin actualizar esas referencias.**
- **Carpetas numeradas** — documentación viva, registros y archivo.

## Documentos ancla (raíz)

| Documento | Para qué | Lo usa |
|---|---|---|
| [requerimientos-limpiecito.md](requerimientos-limpiecito.md) | Especificación v2.0 (RF/RNF, sprints, criterios) | `CLAUDE.md`, agentes, skill |
| [DECISIONES.md](DECISIONES.md) | Registro de decisiones y supuestos (D-001…) | skill, `architect`, `.gitignore` |
| [API_V1.md](API_V1.md) | Contrato de endpoints `/api/v1` | skill, `.gitignore` |
| [MIGRACION_RUTAS.md](MIGRACION_RUTAS.md) | Avance RNF-ARQ-01 (legacy → v1) | skill, código |
| [RECONOCIMIENTO.md](RECONOCIMIENTO.md) | Fase 0: mapeo de nombres reales | skill, `rules/routing-agents` |
| [PEV_ANALISIS.md](PEV_ANALISIS.md) | Análisis del módulo PEV/Cronograma | skill, autorizaciones |
| [migracion_caja.md](migracion_caja.md) | Migración RF-CAJA-01 | skill, migraciones |
| [bodega-solicitudes.md](bodega-solicitudes.md) | Contrato y diseño de bodega | plan RF-BOD-08, código |
| [guia-ramas-y-versionado.md](guia-ramas-y-versionado.md) | Ramas, commits y releases | `CLAUDE.md`, rules, deploy |
| [inicio-proyecto-local.md](inicio-proyecto-local.md) | Levantar backend + frontend | `CLAUDE.md`, rules, deploy |
| [GUIA-ESTILO-UI.md](GUIA-ESTILO-UI.md) | Estilos y patrones de UI | `CLAUDE.md` |
| [variables-de-entorno.md](variables-de-entorno.md) | Referencia de variables | skill, `.env.example` |
| [guia-variables-entorno.md](guia-variables-entorno.md) | Cómo dejar listo el `.env` | `scripts/verificar-entorno.js` |
| `superpowers/` | Planes y specs del flujo SDD | `.superpowers/.../plan-path` (temporal) |

> **Fase 2 (pendiente):** cuando se actualicen `CLAUDE.md` y `.claude/**` (locales, fuera del repo), estos documentos podrán moverse a `01-producto/`, `02-operacion/`, `04-modulos/` y `05-arquitectura/`.

## Carpetas

### 01-producto
- [planes/retroalimentacion-sumativa2.md](01-producto/planes/retroalimentacion-sumativa2.md) — plan de implementación de la retroalimentación Sumativa 2.

### 02-operacion
- [releases/README.md](02-operacion/releases/README.md) — índice de releases y checklists.
- [infra-ti.md](02-operacion/infra-ti.md) — validación de infraestructura con TI (INF-01).
- [pendientes.md](02-operacion/pendientes.md) — backlog único de pendientes.
- [reuniones/2026-12-avances.md](02-operacion/reuniones/2026-12-avances.md) — avances para la reunión de diciembre 2026.

### 03-calidad
- [plan-pruebas.md](03-calidad/plan-pruebas.md) — plan de pruebas de aceptación.
- [pruebas-navegador-2026-11-20.md](03-calidad/pruebas-navegador-2026-11-20.md) — prueba manual de los 18 RF.
- [evidencias/README.md](03-calidad/evidencias/README.md) — evidencias T1–T9 (QA-01) y fixtures.

### 04-modulos
- [bodega-kardex.md](04-modulos/bodega-kardex.md) — valorización y kardex (CPP móvil).
- [web-catalogo.md](04-modulos/web-catalogo.md) — catálogo publicable (RF-WEB-01).
- [seguridad-usuarios.md](04-modulos/seguridad-usuarios.md) — sesión y roles de usuarios.

### 05-arquitectura
- [api-versionado.md](05-arquitectura/api-versionado.md) — versionado de la API (RNF-API-01).

### 06-diagramas
- 18 diagramas `.excalidraw` (arquitectura, flujos, secuencias, modelo ER, estados, permisos, roadmap, wireframes).

### 99-archivo
- `dumps/` — respaldos SQL (ignorados por git vía `*.sql`).

## Convenciones

1. Todo documento vivo lleva cabecera:
   `> Estado: vigente | borrador | obsoleto · Responsable · Última revisión · Requerimiento`.
2. Nombres en `kebab-case`; la fecha solo en documentos de un evento (reunión, prueba, release).
3. Un solo backlog: `02-operacion/pendientes.md`.
4. Lo obsoleto se mueve a `99-archivo/` y se marca `Estado: obsoleto`; no se borra.
5. Los checklists de release no se editan una vez cerrada la versión.
