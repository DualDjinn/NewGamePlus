# NewGame+ v2.1.0

Launcher/frontend de emulación retro y juegos de PC para Windows con experiencia tipo streaming, multijugador integrado y funciones sociales opcionales.
Biblioteca, metadatos, partidas guardadas y configuración 100% locales en disco.

Stack: **Tauri 2 (Rust) + React 19 + TypeScript + Vite**.

## Novedades en v2.1.0

- **Sidebar unificado y rediseñado en los 3 estilos:** única barra lateral (`68px`) compartida entre **Bento Dashboard**, **Estilo Inmersivo** y **Arcade Wheel** con el logo real de NewGame+, 3 zonas claras (*Marca → Navegación → Utilidades y Ajustes*) y soporte automático de modo claro/oscuro. Se retira el antiguo *Estilo Clásico* con migración automática a Bento.
- **Biblioteca unificada con Géneros integrados y paginación:**
  - El filtro de **Géneros** vive directamente dentro de Biblioteca (junto a Consola, Estado y Orden), eliminando la sección separada de Géneros.
  - **Paginación configurable (`25 / 50 / 100` juegos)** con **switch *Mostrar todos*** para evitar scroll infinito en consolas con cientos de títulos.
  - Filtros de ancho fijo sin saltos de layout y **preview de video gameplay en loop al hacer hover** sobre cualquier tarjeta.
- **Estadísticas en los 3 estilos + Detalle por Consola:**
  - Acceso completo a **Estadísticas** también desde *Estilo Inmersivo* y *Arcade Wheel*.
  - Nueva vista dedicada de **Detalle de Consola** al hacer click en cualquier consola: KPIs propios, Top juegos, géneros, distribución por década (con fila *Sin año*), sesiones recientes (con fallback *Últimas partidas*), backlog de pendientes, selector rápido de consola y acceso directo a Biblioteca.
  - Línea de sesiones cronológica (primera a última del día) y barra resumen diaria en la pestaña *Actividad*.
- **Motor unificado de metadatos (`enricher.rs`) y búsqueda por plataforma:**
  - Enriquecimiento automático en segundo plano para ROMs nuevos y juegos manuales `.exe` combinando `libretrodb` (normalización mejorada), catálogo curado, **ScreenScraper** (`dates`/`genres`/`developpeur`/`editeur`), **Steam Store** y **Wikipedia**.
  - Búsqueda de *Acerca de* consciente de la consola para distinguir remakes y remasters (ej. *Ocarina of Time 3D* en 3DS o *Link's Awakening* en Switch vs las versiones originales).
  - Botón manual **Completar metadatos faltantes** con barra de progreso en *Configuración → Biblioteca → Descarga Multimedia*.
- **Configuración unificada y rendimiento (0 freezes):**
  - Buscador de configuraciones disponible también en modo Bento.
  - 7 comandos Tauri de red/disco pasados a `async` + `spawn_blocking`, deduplicación *Single-Flight* en `fetchGameDetails`, eliminación de ~360 líneas de código/CSS muerto y `0` warnings de `layout-transition`.

## Novedades en v2.0.0

- **Nueva vista Bento Dashboard:** diseño moderno de pantalla única con tarjeta de estadísticas en vivo (horas jugadas, racha, logros, actividad de los últimos 30 días, Top 5 juegos/plataformas/géneros y últimos logros), barra musical, carruseles y **ficha de juego sin scroll de página** (gameplay en video, descripción enriquecida con secciones de Wikipedia/Steam/ScreenScraper, RetroAchievements, reseña personal y juegos relacionados por saga y género).
- **Salas Multijugador de Nintendo Switch (Eden LAN / LDN) 100% nativas:**
  - **Explorador de salas públicas** en vivo (`api.ynet-fun.xyz/lobby`) con búsqueda, filtros por juego/cupo/clave y lista de jugadores conectados.
  - **Conexión directa** vía `eden-cli.exe` en pantalla completa sin ventana Qt, con sincronización automática de controles e interfaz de red en `sdl2-config.ini`.
  - **Servidor ENet embebido en Rust (`rusty_enet`):** creá y administrá tus propias salas de Switch directamente desde NewGame+ (puerto **UDP 24872**), con lista de jugadores conectados en tiempo real, detección de IP pública/LAN e **invitaciones 1-clic por el chat de amigos**.
  - Disponible en **todas las vistas** (Bento, Netflix/Grid, Modal Clásico y Arcade Wheel) mediante un acceso global y desde cada juego de Switch.
- **Instalación directa de Updates y DLCs (`.nsp`) para Switch:** instalá parches y DLCs en la NAND de Eden desde la ficha del juego sin abrir el emulador.
- **Co-op Remoto P2P y Netplay:** streaming WebRTC con mando virtual ViGEm para jugar cooperativo remoto sin que tu amigo instale el juego, además de Netplay clásico de RetroArch con emparejamiento automático de ROM por CRC32.
- **Sistema Social 1 a 1 (opcional vía Supabase):** perfiles con avatar sincronizado en tiempo real, presencia en vivo (*Jugando*), carpetas de amigos, tarjetas hover y chat directo con envío de juegos e invitaciones a partidas.
- **Controles y gamepads mejorados:** mapeo visual por consola con sincronización automática a RetroArch, RPCS3, Azahar y Eden (`qt-config.ini` y `sdl2-config.ini`), más protección contra micro-desconexiones USB/Bluetooth en el polling del mando.
- **Arquitectura unificada de edición y metadatos:** modales compartidos entre todas las vistas (`GameEditorContext` y `gameAssets`) para Fix Match, Hero Picker, Logo Picker (búsqueda ampliada en SteamGridDB) y Video Picker (ScreenScraper), además de validación automática de años de lanzamiento por plataforma y detección de BIOS faltantes.

## Requisitos

- Node 20+, npm 10+
- Rust estable (via `rustup`) + Tauri 2 requisitos de Windows (WebView2, build tools MSVC)
- Windows 10/11 (única plataforma soportada hoy)

## Uso

```powershell
npm install
npm run dev        # frontend + Tauri en desarrollo
npm run build      # tsc + vite build
.\build.ps1        # instalador NSIS completo
```

### Primer arranque

1. La app auto-descarga RetroArch portable en primer lanzamiento (`setup-retroarch.ps1` para hacerlo manual).
2. Configura tus carpetas de ROMs en Ajustes → Biblioteca → Escanear.
3. Opcional: claves de RetroAchievements y SteamGridDB en Ajustes (se guardan en local; ver nota de seguridad abajo).
4. El instalador ya incluye RetroArch, RPCS3, Azahar y Eden (los `setup-*.ps1` quedan como fallback manual). Para Switch: coloca `prod.keys` y el firmware en la carpeta `user/` de Eden (Ajustes → Emuladores → Eden te muestra el estado y abre la carpeta); sin ellos los juegos no abren.

### Actualización de emuladores

Ajustes → **Emuladores**: muestra la versión instalada vs la última disponible de
RetroArch, RPCS3, Azahar, Eden y Sunshine, con botón de actualización por componente
(descarga → backup `.bak` → reemplazo con restauración automática si falla) y
botón aparte para re-descargar los cores libretro nightly.

- La app comprueba novedades **automáticamente cada 4 días** al iniciar (hilo en
  segundo plano, sin bloquear) y muestra un punto verde en Ajustes si hay algo.
  Se puede desactivar con el toggle de la misma tab o forzar con "Buscar ahora".
- Reglas: no actualiza con un juego en curso; preserva BIOS (`RetroArch/system`),
  saves (`data/`) y datos portables (RPCS3 `dev_hdd0`/`config`, Sunshine `*.conf`).
- Extraer `.7z` requiere 7-Zip instalado (la app avisa si falta).

## Estructura

- `src/` — frontend React (App, componentes, i18n es/en, hooks gamepad)
- `src-tauri/src/` — backend: `commands/`, `emulator/`, `scanner/`, `metadata/`, `platforms.rs`, `state/`, `achievements.rs`, `steamgriddb.rs`
- `src-tauri/binaries/` — **no versionado** (se obtiene con los `setup-*.ps1`): RetroArch, cores, RPCS3, `libretrodb.sqlite`
- `src-tauri/data/` — estado local del usuario (no versionado)

## Tests y calidad

```powershell
npm run build                 # typecheck + build frontend
cargo fmt --check             # formato Rust (desde src-tauri o raíz con --manifest-path)
cargo clippy --all-targets    # lints
cargo test                    # unit tests herméticos (los de red/disco están #[ignore])
cargo test -- --ignored       # integración (requiere ROMs locales y red)
```

CI (`.github/workflows/ci.yml`) corre build frontend + fmt + clippy + `cargo test` en cada push/PR.

## Distribución y firma

- `.\build.ps1` genera el NSIS en `src-tauri/target/release/bundle/nsis/`.
- **Firmar el instalador** antes de publicar (si no, SmartScreen lo bloquea):
  1. Certificado de firma de código (o self-sign solo para pruebas internas).
  2. `signtool sign /fd SHA256 /a /t http://timestamp.digicert.com <instalador>.exe`
- Auto-update con `tauri-plugin-updater` **pendiente** (ver `proximosPasos.md`): requiere clave de firma del updater + endpoint de releases.
- Publicar: tag `vX.Y.Z` → GitHub Release con el `.exe` NSIS + `CHANGELOG.md`.

## Notas legales (leer antes de distribuir)

La app **descarga/empaqueta** software de terceros con sus propias licencias:

- RetroArch + cores Libretro → **GPL** (ver `NOTICE-THIRD-PARTY.md`). Distribuir el binario exige atribución y ofrecer el código fuente correspondiente.
- RPCS3 → GPL-2.0, Azahar (Citra fork) → GPL-2.0+.
- Thumbnails Libretro, metadatos libretrodb, SteamGridDB, RetroAchievements: cada uno con sus términos.

La carpeta `src-tauri/binaries/` está excluida de git a propósito: cada usuario obtiene esos binarios vía los scripts de setup o la auto-descarga. Si vas a redistribuir un instalador que ya los incluya, cumple las obligaciones GPL (atribución + fuente disponible).

## Seguridad

- Las API keys de RetroAchievements y SteamGridDB se guardan **cifradas con
  DPAPI** (ámbito: usuario actual de Windows) en el JSON de estado local, y
  **nunca se exponen al frontend** (los comandos devuelven solo
  usuario vinculado / presencia). El login de RetroAchievements viaja por POST.
  Nota: el token de logros sí queda en `binaries/RetroArch/retroarch.cfg`
  porque RetroArch lo exige para funcionar (carpeta no versionada, disco local).
- Solo se ejecuta lo que está en la biblioteca escaneada (`launch_game`
  rechaza ROMs desconocidas); las carátulas se leen solo bajo `data/` o
  `binaries/`; el arte remoto aceptado es únicamente `https://`.
- No abras ROMs de orígenes no confiables: los parsers de headers/ISOs son
  superficie real de riesgo.

## Estado del proyecto

Ver `proximosPasos.md` (roadmap) y `pendientes2.md` (deuda de matching de metadatos).
