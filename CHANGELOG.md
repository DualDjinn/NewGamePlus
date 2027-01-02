# Changelog

## [2.4.2] - 2027-01-02

- **Intros cinematográficas AAA al lanzar juegos (`ConsoleBootScreen`):** 6 secuencias puras en `<canvas>` 2× DPR a 60 FPS por compañía (*PlayStation*, *Nintendo*, *SEGA*, *Xbox*, *Arcade* y *PC*) con salto inmediato por clic, teclado o mando, omisión automática en reinicios desde el menú in-game y sincronización limpia vía `emulator-started` para entrar sin parpadeos al emulador.
- **Videos de intro personalizados por consola (`.mp4` / `.webm`):** nuevo apartado en *Ajustes → Apariencia* para previsualizar las 6 compañías integradas, asignar videos propios a cualquier consola individual con selector de encuadre (*Ajustar / Llenar*), *fade* suave de audio/video y fallback automático si el archivo falta.
- **Audio espacial Web Audio (`audioFx.ts`):** reverberación de sala estéreo procedural (`ConvolverNode`), paneo estéreo y compresor/limitador suave aplicados tanto a **Cinema Monolith+** como a las 6 intros de compañía, con rampa de salida sin *pops* al saltar.
- **Pulido óptico y rendimiento 4K (`cinemaPostFx.ts` & `SplashScreen.tsx`):** barrido metálico recortado estrictamente a los glifos (sin rectángulo detrás de las letras), reflejos degradados bajo monolitos 3D, micro-grano fílmico anti-*banding*, viñeta óptica, caché tipográfico y respiración continua durante el *fade-out*.

## [2.4.1] - 2027-01-02

- **Nueva intro cinematográfica Cinema Monolith+ (`SplashScreen`):** reemplaza la pantalla de inicio anterior por una secuencia 100% en `<canvas>` 2× DPR a 60 FPS que fusiona monolitos 3D sombreados, ensamblaje de 5 bloques de cristal formando el símbolo `+`, estallido de 72 haces prismáticos en perspectiva con micro-vibración y brasas *bokeh*, transición 3D → 2D hacia el logo `NEWGAME+`, destello estelar de 4 puntas y barrido metálico final.
- **Audio de arranque unificado (`bootSound.ts`):** nuevo paisaje sonoro sintetizado en Web Audio API (100% offline) sincronizado con los 4 actos de la intro (*pad* cristalino, 5 chimes de ensamblaje, doble impacto *"Ta-Dum!"*, acorde Major 9th y campana final).
- **Adaptación total a temas y accesibilidad:** lectura automática de los 5 temas de acento (`Gold`, `Arcade`, `Console`, `SNES`, `Crimson`), soporte para `prefers-reduced-motion` y salto inmediato por clic, teclado o mando.

## [2.4.0] - 2027-01-02

- **Nuevo menú de pausa In-Game 10-foot UI (estilo consola translúcida):** rediseño completo en 3 pestañas (`Juego`, `Estados`, `Ajustes`) a escala de TV (~90% de pantalla), con firma `NewGame+`, hora actual (`HH:MM`), tema de acento dinámico y detección automática de mando (`LB`/`RB`, `A`/`B`) vs teclado (`Q`/`E`, `Enter`/`Esc`).
- **Transición FLIP ida y vuelta en GPU:** al pausar, la pantalla se encoge de forma fluida hacia la tarjeta **Volver al juego** con coreografía escalonada y crossfade hacia la captura real del juego; al reanudar desde `Juego`, vuelve a expandirse a pantalla completa.
- **Apertura directa con `Esc` y devolución automática de foco:** `Esc` abre y cierra el menú en RetroArch (con `F9` y combos de mando como respaldo), sin rebotes al soltar la tecla y devolviendo el foco de Windows directamente a RetroArch al reanudar.
- **Captura real sin cartel ni basura en disco:** usa `SCREENSHOT` nativo de RetroArch con aviso OSD y destello silenciados (`notification_show_screenshot = "false"`), borrando el PNG temporal apenas se carga en memoria y mostrando el logo oficial + arte de biblioteca como respaldo instantáneo.
- **Guardado y carga en ROMs comprimidas (`.zip`/`.7z`):** detección automática del archivo `.state` generado con el nombre interno del ROM dentro de `ra_states` y restauración en caliente compatible.
- **Fix vinculación Moonlight / Sunshine:** soporte para el nuevo endpoint `GET /api/pin` + `pairing_id` de Sunshine 2025/2026+ (evitando el error `400 Bad Request`).

## [2.2.9] - 2026-12-30

- **Sin flash blanco al iniciar:** fondo oscuro nativo `#0b0d14` en `tauri.conf.json` e `index.html` desde el primer frame.
- **Descarga nativa de Sunshine Portable:** eliminada la dependencia de `setup-sunshine.ps1` (descarga directa de `Sunshine-Windows-AMD64-lite.zip` desde GitHub).
- **Controles RetroArch y Nintendo corregidos:** fijado `input_joypad_driver = "xinput"`, `input_autodetect_enable = "false"` y `joypad_index 0..3`; eliminada la doble inversión `swap_ab_xy` en SNES/NES/GBA/NDS/Nintendo (ahora B=abajo y Y=izquierda coinciden 1:1).
- **Menú in-game `F9` y reinicio seamless:** fallback directo `GetAsyncKeyState(VK_F9)` + debounce compartido, y flag `SEAMLESS_RESTARTING` para que la ventana principal y la música de NewGame+ no reaparezcan por debajo del juego al aplicar cambios de mando.
- **RPCS3 (PS3):** preservación de `dev_flash`, `dev_flash2` y `dev_flash3` al actualizar RPCS3 para no perder el firmware de PS3.

## [2.2.8] - 2026-12-29

- **Fix descarga de Azahar (Nintendo 3DS):** `fetch_latest_azahar` ahora exige `.zip` para no seleccionar el archivo `-installer.exe` publicado antes alfabéticamente en GitHub Releases.
- **Estilo de botones del modal de emulador faltante:** corregidas las clases CSS en `EmulatorRequiredModal.tsx`.

## [2.2.7] - 2026-12-29

- **Extracción `.7z` 100% nativa en Rust (`sevenz-rust2`):** NewGame+ ahora descomprime `RetroArch.7z`, `RPCS3.7z`, `Eden.7z`, etc. sin requerir 7-Zip instalado en Windows 10/11 y sin abrir ventanas de consola.

## [2.2.6] - 2026-12-29

- **Lanzamiento mejorado de juegos de PC no-Steam (`standalone.rs`):** fallback automático vía `ShellExecute` (`Start-Process` con `CREATE_NO_WINDOW`) cuando un `.exe` requiere elevación UAC (`os error 740`), soporte para accesos directos `.url` y preservación del directorio de trabajo (*Iniciar en*) en accesos directos `.lnk`.

## [2.2.5] - 2026-12-29

- **Fix bucle de instalación de RetroArch (`updater.rs`):** `update_retroarch` ya no marca RetroArch como "al día" si `retroarch.exe` no existe físicamente en disco (evitando que el modal *"Descargar y jugar"* se repita en bucle).
- **Extracción `.7z` sin depender de 7-Zip externo:** fallback automático al `tar.exe` nativo de Windows 11 cuando 7-Zip no está instalado en la PC.
- **Instalación entre distintos discos (`stage_swap`):** si la carpeta de emuladores está en otro disco (ej. `F:\`) respecto a `C:\Temp`, hace copia recursiva segura en vez de fallar el `rename`.

## [2.2.4] - 2026-12-29

- **Descarga on-demand de emuladores al lanzar un juego:** al hacer clic en *Jugar* en una PC sin RetroArch, Eden, RPCS3 o Azahar todavía instalado, se abre un modal con botón **"Descargar y jugar"** (con barra de progreso en vivo) y lanza el juego automáticamente al finalizar.
- **Sin "amago" de ventana al faltar el emulador:** validación previa del binario en `emulator/mod.rs` antes de ocultar la ventana principal.
- **Errores de lanzamiento siempre visibles en Bento:** `BentoDashboardLayout` ahora propaga errores al banner global `app-error` en todas las vistas (Inicio, Biblioteca, Detalle y Favoritos).

## [2.2.3] - 2026-12-29

- **Inicialización segura de Supabase (`supabase.ts`):** sanitización de variables `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (espacios, comillas o prefijos accidentales) y `try/catch` en `createClient` para evitar pantalla negra ante configuración inválida.

## [2.2.2] - 2026-12-29

- **Sistema Social online en builds de Release:** `release.yml` ahora inyecta `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` desde GitHub Secrets al compilar.
- **Actualizador 100% silencioso (`quiet`):** las actualizaciones automáticas ya no muestran la ventana clásica de NSIS (solo progreso dentro de NewGame+ y reinicio automático).
- **Instalador NSIS en español con ícono de NewGame+:** el instalador inicial usa el ícono oficial y textos en español.

## [2.2.1] - 2026-12-29

- **Selector de Carpeta de emuladores:** nueva opción en *Configuración → Emulación* para elegir cualquier disco o carpeta (por ejemplo `F:\NewGame+\binaries`) donde guardar RetroArch, Eden, RPCS3, Azahar y la NAND de Switch, con migración automática no destructiva de emuladores existentes.
- **Sin ventana de consola en Windows:** agregado `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` en `main.rs` para eliminar la ventana negra de terminal al abrir la app instalada.
- **Arranque limpio sin falso error de RetroArch:** cuando RetroArch aún no está descargado, ya no aparece el cartel engañoso *"Error al instalar RetroArch"* al iniciar.

## [2.2.0] - 2026-12-29

- **Auto-updater nativo (Tauri v2):** actualización automática firmada (Ed25519) desde GitHub Releases con aviso discreto al iniciar y nueva tarjeta *Actualizaciones de NewGame+* en *Configuración → Perfiles & Sistema* (barra de progreso y reinicio automático).
- **Instalador liviano (~12–15 MB) y emuladores persistentes:** los binarios de emuladores se desacoplan del instalador NSIS y pasan a `%LOCALAPPDATA%\NewGame+\binaries` con migración automática desde instalaciones anteriores, preservando `prod.keys`, firmware, NAND y partidas guardadas entre actualizaciones.
- **Releases automáticos en GitHub Actions:** workflow `release.yml` que compila, firma y publica el instalador Windows + `latest.json` automáticamente al publicar un tag `v*`.
- **Switch (Eden) — Updates y DLC:** corregido el guardado de metadatos `.cnmt.nca` como `<id>.nca` dentro de `registered/000000XX/` (compatibilidad exacta con el instalador nativo de Eden) y separación de botones/listas de **Actualizaciones (Updates)** y **DLC** tanto en el detalle del juego como en *Configuración → Emulación*.

## [2.1.0] - 2026-12-28

- **Sidebar unificado y rediseñado:** única barra lateral (`68px`) compartida en los 3 estilos (**Bento Dashboard**, **Estilo Inmersivo** y **Arcade Wheel**) con el logo real de NewGame+, 3 zonas claras (Marca → Navegación → Utilidades/Ajustes) y eliminación del avatar duplicado.
- **Biblioteca unificada en los 3 estilos:** filtro dinámico de **Géneros** integrado (se retira la sección separada de Géneros), paginación `25 / 50 / 100` con switch **Mostrar todos**, filtros de ancho fijo sin saltos de layout y preview de video gameplay al hacer hover.
- **Estadísticas en todos los estilos + Detalle de Consola:** nueva vista dedicada por consola (`BentoConsoleStatsDetail`) con KPIs propios, Top juegos, géneros, distribución por década (con fila *Sin año*), sesiones recientes (con fallback *Últimas partidas*) y backlog; línea de sesiones cronológica y resumen diario en *Actividad*.
- **Motor unificado de metadatos (`enricher.rs`):** enriquecimiento automático en segundo plano para ROMs nuevos y `.exe` manuales (`libretrodb` con normalización mejorada + catálogo curado + ScreenScraper + Steam + Wikipedia con búsqueda por plataforma para remakes/remasters) y botón manual **Completar metadatos faltantes** con barra de progreso en *Configuración → Biblioteca → Descarga Multimedia*.
- **Configuración unificada y limpieza de estilos:** se retira el *Estilo Clásico* con migración automática a `bento`, se unifica la pantalla de Configuración con buscador en los 3 estilos y se eliminan ~360 líneas de código/CSS muerto.
- **Rendimiento y fluidez:** 7 comandos Tauri con I/O/red convertidos a `async` + `spawn_blocking` (0 freezes en UI), deduplicación *Single-Flight* en `fetchGameDetails` y eliminación de `layout-transition` en CSS.

## [2.0.0] - 2026-12-20

- **Bento Dashboard (Moderno):** nuevo layout principal con soporte de tono oscuro/claro, estadísticas interactivas, notificaciones unificadas y ficha de detalle integrada.
- **Salas nativas de Switch (Eden) y Remote Co-op:** servidor de salas multiplayer local y herramientas de juego cooperativo remoto.
- **Editor unificado de juegos:** gestión integrada de portadas, heroes, logos, videos gameplay y Fix Match.

## [1.0.0] - 2026-11-29

- **Sistema Social & Chat 1 a 1 (Supabase):** cuentas opcionales (Email + Contraseña y Google OAuth con callback local PKCE), códigos de amigo `NG-XXXX`, solicitudes de amistad, bloqueos y chat 1 a 1 en tiempo real dentro de un Slide-over Drawer derecho (preparado para tarjetas de juego y futuras invitaciones de Netplay), con toasts no invasivos arriba a la derecha.
- **Presencia en tiempo real:** muestra estado (*En línea / Ausente / Invisible*) y qué juego está ejecutándose en vivo (`game-started` / `retroarch-exited`).
- **Perfiles de amigos y Privacidad granular (RLS):** visualización de librería (con carátulas WebP comprimidas y badge *"En común"*), jugados últimamente/horas y logros de RetroAchievements (solo juegos con ≥ 1 logro desbloqueado), con 6 switches independientes reforzados en servidor vía Row-Level Security.
- **Escalado proporcional automático:** ajuste nativo de zoom en WebView2 basado en referencia 1440p (`viewportScale.ts`) para mantener proporciones y legibilidad consistentes en cualquier pantalla y escala DPI de Windows.
- **Gráficos standalone y ajustes:** mejoras en configuración gráfica por emulador y soporte de logos Xbox 360.

## [0.2.0] - Anterior

- Seguridad: secretos DPAPI en reposo + getters sin secretos al frontend; login RA por POST; `launch_game` solo biblioteca; covers bajo `data/`/`binaries` con tope 10 MB; `.lnk` sin `cmd.exe`; arte remoto solo HTTPS; capabilities sin shell; CSP con `object-src none`/`frame-ancestors none`; `.gitignore` cubre keys/certs.
- Updater endurecido: zip-slip real, verificación del exe, preservación post-swap, cores con reemplazo atómico, tempdirs únicos.
- Tab "Emuladores" en Ajustes: versiones instalada/última de RetroArch, RPCS3, Azahar y Sunshine, update por componente con backup y restauración, re-descarga de cores nightly, auto-check cada 4 días con badge no intrusivo (desactivable).
- A11y: focus-trap con retorno de foco en modales (detalle, cast, fix-match) + `role=dialog`.
- i18n: mensajes de escaneo y categoría "otros" via claves (`scan.*`, `library.otherTitles`, con sentinela independiente del idioma).
- `lock_state()` anti-panic por mutex envenenado en 10 archivos del backend.

- Fuentes 100% locales: se elimina la dependencia de Google Fonts en `index.html` (offline + CSP `font-src 'self'`).
- CSP endurecido: se elimina `http:` de `img-src`/`media-src`.
- Limpieza: eliminados logs temporales (`err_*`, `test_*`) y `test_db.js`.
- Docs: `README.md`, `NOTICE-THIRD-PARTY.md`, CI en GitHub Actions.
- Tests Rust: los tests de red/disco pasan a `#[ignore]`; `cargo test` solo corre unitarios herméticos.
- Robustez: helper `lock_state()` que evita `panic` por mutex envenenado en comandos principales.
- Red: verificado que no bloquea el runtime (66/69 comandos son sync sobre el pool de Tauri; los 3 async usan `spawn_blocking`/cliente async). Sin migración: se evita un refactor grande sin ganancia.
- UX: grid de biblioteca con `content-visibility: auto` para bibliotecas grandes.
