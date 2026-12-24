# Actualizaciones de WATATRADING

Guía del sistema de actualizaciones de la app de Windows y del APK de Android: qué ve el usuario, cómo se firma y se publica una versión y cómo se comprueba que llega.

## Estado (2026-12-24)

- **Versión 0.4.2:** versión actual (la 0.3.0 fue la primera con actualizador; la 0.3.1 endurece la firma y mejora los avisos de error; la 0.3.2 añade el aviso flotante con las mejoras principales; la 0.3.3 fue una versión de servicio con el mismo código para estrenar ese aviso; la 0.3.4 añade el indicador LPWN superpuesto sobre las velas, el panel LPWN fiel a TradingView, las noticias de mercado en la portada y el selector de activo por panel; la 0.3.5 añade entrar en el móvil escaneando el QR del PC y recuperar la contraseña por código de un solo uso enviado por correo; la 0.3.6 añade el mapa de calor de liquidaciones con deslizador de umbral, el Laboratorio de simulación y backtesting, el Open Interest real de Binance y correcciones del simulador wrun, de LPWN y del rango del gráfico; la 0.3.7 rediseña la interfaz Android estilo TradingView con navegación inferior de Mercado, Gráfico, Noticias y Menú, barra del gráfico anclada abajo y más espacio para las velas, y hace que la leyenda del mapa de calor se oculte por completo; la 0.3.8 añade Crypto Burbujas con burbujas interactivas, lista y mapa de calor, el muelle derecho con notificaciones, alertas, calendario y métricas, pestañas y plantillas de gráfico con captura para compartir, la temporalidad de 4 horas, el panel de seguimiento con categorías y los controles de ventana en Laboratorio y Crypto Burbujas; la 0.3.9 convierte el Laboratorio en un banco de pruebas con historial y ranking, barrido de parámetros, OOS revelado una sola vez, herramientas MCP locales y runner headless para VPS con importación de resultados desde carpeta, y ajusta Crypto Burbujas al redimensionar; la 0.4.0 añade al Laboratorio las reglas v2 con cortos, stop por precio y costes por pip obligatorios, la descarga local de USDJPY 5M de Candl Replay, el editor de ejecución y las plantillas Tokyo Fix USDJPY Gotobi y Control; la 0.4.1 añade al Laboratorio la cuenta realista de 100 $, el apalancamiento con margen para forex y la corrección del P&L de USDJPY en dólares, y el tema Abisal con paneles de vidrio; la 0.4.2 añade el creador de estrategias local del Laboratorio, el tamaño por margen × apalancamiento en cripto con liquidación (motor 0.4.0) y la corrección de capas de diálogos y desplegables). La 0.2.0 no lo traía, así que para pasar de la 0.2.0 a la 0.3.x hay que instalar una vez a mano. A partir de la 0.3.0 las siguientes llegan solas en Windows y con aviso + instalador en Android.
- **Canal:** GitHub Releases del repositorio `Fesorapp/wattatrading` (público). Cada release `vX.Y.Z` lleva el instalador de Windows (firmado con minisign para el actualizador), el APK de Android y los dos manifiestos (`latest.json` y `latest-android.json`).
- **Windows:** actualizador oficial de Tauri (`tauri-plugin-updater` 2.14.1) con firma minisign.
- **Android:** sin Play Store: la app descarga el APK del release, comprueba su SHA-256 y abre el instalador del sistema.

## Qué ve el usuario

### Aviso en la app (igual en Windows y Android)

- Al abrirse (a los 6 s) y cada 6 horas la app consulta si hay versión nueva. No interrumpe: mientras no haya nada, no se ve nada.
- Si hay versión nueva, desde la 0.3.2 aparece una **tarjeta flotante arriba a la derecha** (bajo la barra de título) con **«Salió WATATRADING X.Y.Z»** y el resumen de las **mejoras principales** (campo `highlights` del manifiesto, hasta 3 líneas; si el manifiesto no las trae, resume los puntos de las notas). **Actualizar** abre el diálogo con las novedades completas; **Luego** o la X la descarta igual que la píldora. Se oculta mientras el diálogo está abierto y en el móvil ocupa el ancho disponible bajo la cabecera.
- Además se mantiene el **botón cian «Actualizar»** en la barra de título (en el móvil, icono; también está en el menú «Más» como **Actualizar a X.Y.Z**).
- En **Cuenta y sincronización** (botón de cuenta de la barra de título), el pie muestra la versión instalada (`WATATRADING 0.3.4`), el enlace **Buscar actualizaciones** (responde «Estás al día.» o el error si no hay conexión) y, si existe una nueva, el botón cian **Nueva versión X.Y.Z · Actualizar**.
- Cualquiera de esos botones abre el diálogo **Actualización disponible**: salto de versión (`0.3.3 → 0.3.4`), las novedades de la versión, **Actualizar ahora** y **Luego**. «Luego» oculta el aviso para esa versión concreta (en `localStorage`, clave `wata.update.dismissed.v1`); cuando salga otra versión, el aviso vuelve.

### Windows

1. **Actualizar ahora** descarga el instalador NSIS de la versión nueva (el mismo `.exe` de la release) con barra de progreso y porcentaje (`Descargando actualización… 3,2 MB de 7,9 MB · 45 %`).
2. El plugin oficial verifica la firma minisign del `.exe` (el `.sig` que Tauri genera junto al instalador) contra la clave pública del proyecto; si no coincide, no instala.
3. Ejecuta el instalador NSIS en modo pasivo (`/P`): una ventana pequeña muestra el progreso y la app se cierra.
4. La app se vuelve a abrir sola ya con la versión nueva (`0.3.1`). Cartera, listas, gráficos e indicadores se conservan: el instalador va por usuario (`%LOCALAPPDATA%\WATATRADING`, sin administrador) y no toca `%APPDATA%\com.wattatrading.desktop`.

### Android

1. **Actualizar ahora** descarga el APK del release con barra de progreso, comprueba el SHA-256 publicado y lo guarda en la caché de la app (`wattatrading-update.apk`).
2. Abre el instalador del sistema con el APK (vía `FileProvider`). Android pide confirmar **Instalar**; los datos se conservan porque es la misma app firmada con la misma clave.
3. **Primera vez:** Android exige permitir «Instalar apps desconocidas» para WATATRADING. La app abre la pantalla del ajuste y el diálogo lo explica («Android necesita permiso para instalar apps desconocidas…»). Al volver y pulsar **Ya lo permití: instalar**, no se vuelve a descargar el APK: se reutiliza el de la caché (comprobado por hash).
4. Si el APK descargado no coincide con el SHA-256 del manifiesto, se borra y se avisa («El archivo descargado no coincide con el publicado. Inténtalo de nuevo.»).

## Cómo funciona por dentro

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Manifiesto Windows | `latest.json` en cada release | `version`, `notes`, `highlights`, `pub_date` y `platforms.windows-x86_64` con `signature` (contenido del `.exe.sig`) y `url` del instalador `.exe`. Endpoint fijo: `https://github.com/Fesorapp/wattatrading/releases/latest/download/latest.json`. |
| Manifiesto Android | `latest-android.json` en cada release | `version`, `versionCode`, `url` del APK, `notes`, `highlights`, `pubDate`, `sha256` y `size`. Endpoint fijo: `releases/latest/download/latest-android.json`. |
| Backend Rust | `src-tauri/src/updates.rs` | Comandos `update_check` y `update_install`. En escritorio usa `tauri-plugin-updater` (`UpdaterExt`: `check`, `download_and_install`, `app.restart()`). En Android descarga con `reqwest` por trozos, calcula SHA-256 con `sha2` y llama al plugin Kotlin. |
| Configuración | `src-tauri/tauri.conf.json` | `bundle.createUpdaterArtifacts: true` y `plugins.updater` con `pubkey`, `endpoints`, `requireSignedVersion: true` (la versión firmada debe coincidir con la del manifiesto) y `windows.installMode: "passive"`. |
| Plugin Kotlin | `src-tauri/gen/android/app/src/main/java/com/wattatrading/desktop/UpdaterPlugin.kt` | Comando `installApk`: si Android 8+ no permite instalar apps desconocidas abre `ACTION_MANAGE_UNKNOWN_APP_SOURCES` y devuelve `permission_required`; si no, abre el instalador con `ACTION_VIEW` + `FileProvider`. |
| Puente del plugin | `updates::android_installer_plugin()` | Plugin Tauri `wata-updater` que registra `UpdaterPlugin` (`register_android_plugin`) y guarda el `PluginHandle` en el estado. Solo se engancha en Android (`#[cfg(target_os = "android")]`). |
| Permiso Android | `AndroidManifest.xml` | `android.permission.REQUEST_INSTALL_PACKAGES`. El `FileProvider` (`${applicationId}.fileprovider`) y `res/xml/file_paths.xml` ya existían y cubren `cache-path`. |
| ProGuard | `app/proguard-rules.pro` | Conserva `UpdaterPlugin` e `InstallApkArgs` (R8 está activo en release y se instancian por nombre/reflexión). |
| Frontend | `src/lib/update.ts`, `src/lib/useAppUpdate.ts` | Tipos (`UpdateStatus`, `UpdateInstallOutcome`, `UpdateProgress`, `UpdatePhase`), `parseNotes`, `summarizeHighlights`, `formatBytes`, `progressPercent` y el hook `useAppUpdate` (auto-comprobación a los 6 s y cada 6 h, «Luego» en `localStorage`, escucha de eventos). |
| Interfaz | `src/components/UpdateDialog.tsx`, `UpdateNotice.tsx`, `TitleBar.tsx`, `AccountDialog.tsx`, `App.tsx` | Tarjeta flotante con las mejoras principales, diálogo, botón cian de la barra de título (y entrada del menú «Más» en móvil) y pie de versión en Cuenta y sincronización. |
| Publicación | `scripts/release.mjs` (`npm run release`) | Compila ambas plataformas, genera los manifiestos, prepara `release-out/` y crea/publica la release en GitHub. |

### Eventos y comandos IPC

| Comando | Argumentos | Devuelve |
| --- | --- | --- |
| `update_check` | — | `UpdateStatus { currentVersion, available, latestVersion, highlights, notes, pubDate }`. |
| `update_install` | — | `InstallOutcome { status, message }`: `installing` (escritorio; la app se reinicia), `started` (Android abrió el instalador), `permission_required` (Android pidió el permiso de apps desconocidas). |

Eventos que emite el backend durante `update_install`:

- `update-progress` → `{ downloaded, total }` (`total` puede ser `null` si el servidor no da tamaño).
- `update-installing` → se emitió cuando la descarga y la verificación terminaron y empieza la instalación.

En el navegador (modo demostración, sin Tauri) `update_check` responde «sin actualizaciones» y `update_install` lanza «Las actualizaciones solo están disponibles en la app instalada.».

## Claves y firma

| Clave | Ubicación | Para qué |
| --- | --- | --- |
| Clave privada del actualizador (minisign) | `%USERPROFILE%\.tauri\wattatrading-updater.key` (contraseña en `wattatrading-updater.pass`) | Firmar el instalador NSIS de cada build de Windows (genera el `.exe.sig`). **Fuera de git.** |
| Clave pública del actualizador | `plugins.updater.pubkey` en `src-tauri/tauri.conf.json` | La app la incrusta y verifica con ella cada actualización antes de instalar. |
| Keystore de Android | `src-tauri/gen/android/wattatrading-release.jks` + `keystore.properties` (ver [ANDROID.md](ANDROID.md)) | Firmar el APK. **Fuera de git.** Android solo instala encima si la firma es la misma. |
| Token de GitHub | `GH_TOKEN` / `GITHUB_TOKEN` o el ayudante de credenciales de git | Crear la release y subir los archivos. |

- **Copia de seguridad obligatoria** de `wattatrading-updater.key` y `.pass`: sin la clave privada no se pueden firmar actualizaciones que acepten las instalaciones existentes (habría que publicar con otra clave y pedir reinstalación manual). Si se filtra, cualquiera podría firmar un paquete que la app aceptaría.
- El `.key.pub` (texto `dW50cnVzdGVk…`) es el mismo valor que `plugins.updater.pubkey`; no es secreto.
- La clave privada nunca se guarda en el repositorio. `scripts/release.mjs` la busca en `%USERPROFILE%\.tauri\` o en `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## Publicar una versión

1. **Sube la versión** en los tres sitios (deben coincidir; el script lo comprueba):
   - `package.json` → `"version"`.
   - `src-tauri/tauri.conf.json` → `"version"`.
   - `src-tauri/Cargo.toml` → `version` (y `Cargo.lock` se actualiza al compilar).
   - El `versionCode` de Android lo calcula Tauri CLI a partir de la versión (`0.3.0` → `3000`, `0.3.1` → `3010`); siempre crece.
2. **Añade la sección al `CHANGELOG.md`**: `## [X.Y.Z] — fecha` con viñetas `- ` y subtítulos `### `. De ahí salen tres textos:
   - el cuerpo de la release en GitHub (sección completa);
   - las notas del diálogo de actualización (los subtítulos y hasta 10 viñetas de primer nivel, recortadas a ~230 caracteres);
   - las mejoras principales del aviso flotante (`highlights` de los dos manifiestos: los subtítulos `###` sin el tipo ni la fecha, hasta 4, recortados a 80 caracteres).
3. **Confirma y sube el código** a `main` (`git push origin main`). Si la etiqueta `vX.Y.Z` no existe, GitHub la crea al publicar la release apuntando a `main`; si prefieres controlarla, créala tú antes (`git tag vX.Y.Z && git push origin vX.Y.Z`).
4. **Ejecuta `npm run release`**: compila Windows (con firma) y Android, genera `latest.json` y `latest-android.json`, copia los archivos a `release-out/`, crea el borrador de la release, sube los archivos y la publica.
5. **Comprueba** la página de Releases: deben estar `WATATRADING_X.Y.Z_x64-setup.exe`, `WATATRADING_X.Y.Z_android-arm64.apk`, `latest.json` y `latest-android.json`. Las URLs `releases/latest/download/latest.json` y `latest-android.json` deben devolver el manifiesto nuevo.

### Opciones de `npm run release`

| Opción | Efecto |
| --- | --- |
| `--no-build` | No compila; reutiliza los artefactos de `src-tauri/target/release/bundle/nsis/` y del proyecto Android. |
| `--no-publish` | Hace todo en local y deja `release-out/` listo, sin tocar GitHub. |
| `--skip-android` | Release solo para Windows (no sube APK ni `latest-android.json`). |
| `--skip-windows` | Release solo para Android. |
| `--notes-file ruta.md` | Usa esas notas en lugar de la sección del `CHANGELOG`. |

Si un intento falla después de crear el borrador, volver a ejecutarlo reutiliza ese borrador y reemplaza los archivos con el mismo nombre. Si la etiqueta ya está publicada, el script se niega: hay que subir la versión.

### Compilación manual

El build de Windows necesita la clave de firma en el entorno (si no, `createUpdaterArtifacts` falla):

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\wattatrading-updater.key" -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Get-Content "$env:USERPROFILE\.tauri\wattatrading-updater.pass" -Raw
Remove-Item Env:CI -ErrorAction SilentlyContinue
npm run app:build
```

Genera en `src-tauri/target/release/bundle/nsis/`: el instalador `WATATRADING_X.Y.Z_x64-setup.exe` y su firma minisign `WATATRADING_X.Y.Z_x64-setup.exe.sig` (si faltara la clave, el build falla o no aparece el `.sig`). El APK sale de `npx tauri android build --apk --target aarch64 --ci` como siempre (ver [ANDROID.md](ANDROID.md)).

## Probar actualizaciones

- **En la app:** **Cuenta y sincronización → Buscar actualizaciones** comprueba al momento; si hay release nueva, aparece el botón cian **Nueva versión … · Actualizar**. El botón cian de la barra de título sale tras la comprobación automática (6 s desde el arranque).
- **Sin publicar:** `node scripts/release.mjs --no-publish` deja en `release-out/latest.json` y `release-out/latest-android.json` lo que se subiría; revisa ahí `version`, `url`, tamaño, `sha256` y `highlights`.
- **Aviso flotante sin publicar:** en una compilación de prueba (nunca en la release) apunta `plugins.updater.endpoints` a `http://127.0.0.1:PUERTO/latest.json` con `dangerousInsecureTransportProtocol: true`, sirve un `latest.json` con una `version` mayor que la app y un array `highlights`, y abre la app: a los ~6 s sale la tarjeta. Restaura `tauri.conf.json` al terminar.
- **Prueba de extremo a extremo en Windows sin tocar a los usuarios:** con una versión `A` ya publicada e instalada (NSIS silencioso: `WATATRADING_A_x64-setup.exe /S`), sube la versión a `B`, publica `vB` y abre la app instalada: en unos segundos aparece el botón **Actualizar**; al pulsarlo se descarga, se instala en pasivo y la app se reabre sola en `B`.
- **Android en móvil físico:** instala el APK de la versión `A`, publica `B` y abre la app: el aviso aparece; **Actualizar ahora** descarga, pide instalar y conserva los datos. La primera vez pedirá activar «Instalar apps desconocidas».

## Verificación

### Publicación real 0.4.2 (2026-12-24)

- **Release `v0.4.2`:** publicada el 2026-12-24 (`pub_date` del manifiesto: 2026-12-24T17:02:48.403Z) con 4 archivos: `WATATRADING_0.4.2_x64-setup.exe` (8 527 129 bytes), `WATATRADING_0.4.2_android-arm64.apk` (22 799 788 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.4.2`, `highlights: ["Creador de estrategias local en el Laboratorio", "Motor 0.4.0: margen × apalancamiento en cripto", "Diálogos por encima de las vistas a pantalla completa", "Verificado"]` y firma minisign. `latest-android.json`: `version: 0.4.2`, `versionCode: 4002`, `size: 22799788`, `sha256: 1f174f4f92f80260a2d858d699c1ad19103a45a3b4f4089ae678abed497bd390` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.4.2` apunta al commit `61579f9` de `origin/main`. Verificado con `verify-release.mjs 0.4.2` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Instalación local:** instalada en silencio en este PC (`%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.4.2`) y abierta. Incluye el creador de estrategias local del Laboratorio, el motor 0.4.0 (tamaño por margen × apalancamiento en cripto con liquidación) y la corrección de capas de diálogos y desplegables. El almacén oficial del Laboratorio sigue con BTCUSDT 1h/4h y USDJPY 5m; para estrategias en diario hay que sincronizar primero BTC/USDT 1D.
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio desde una instalación anterior.

### Publicación real 0.4.1 (2026-12-24)

- **Release `v0.4.1`:** publicada el 2026-12-24 (`pub_date` del manifiesto: 2026-12-24T09:20:07.750Z) con 4 archivos: `WATATRADING_0.4.1_x64-setup.exe` (8 519 253 bytes), `WATATRADING_0.4.1_android-arm64.apk` (22 792 828 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.4.1`, `highlights: ["Tema Abisal: azul petróleo con paneles de vidrio", "Laboratorio: cuenta realista de 100 $ y corrección USDJPY (motor 0.3.0)", "Verificado"]` y firma minisign. `latest-android.json`: `version: 0.4.1`, `versionCode: 4001`, `size: 22792828`, `sha256: 9b00c4245f1d37c9e85beb36ade944f345951c974a2f270e21d7881ae2e73499` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.4.1` apunta al commit `0aa407f` de `origin/main`. Verificado con `verify-release.mjs 0.4.1` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Instalación local:** instalada en silencio en este PC (`%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.4.1`) y abierta. Incluye la cuenta realista de 100 $ del Laboratorio (motor 0.3.0, `lab-rules-v3`) y el tema Abisal; los experimentos USDJPY del almacén oficial creados con el motor 0.2.0 aparecerán señalados en el Historial como «Motor 0.2.0 · USD no válido».
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio desde una instalación anterior.

### Publicación real 0.4.0 (2026-12-24)

- **Release `v0.4.0`:** publicada el 2026-12-24 (`pub_date` del manifiesto: 2026-12-24T06:27:07.433Z) con 4 archivos: `WATATRADING_0.4.0_x64-setup.exe` (8 518 819 bytes), `WATATRADING_0.4.0_android-arm64.apk` (22 788 972 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.4.0`, `highlights: ["Laboratorio v2: cortos, costes obligatorios y datos forex", "Datos forex de Candl Replay en el Laboratorio", "Plantillas Tokyo Fix USDJPY Gotobi y Control", "Verificado"]` y firma minisign. `latest-android.json`: `version: 0.4.0`, `versionCode: 4000`, `size: 22788972`, `sha256: 564a919829bdf3c8d45d94649d509f4a079ec25dec90a5133c87bd0105216503` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.4.0` apunta al commit `c4c066d` de `origin/main`. Verificado con `verify-release.mjs 0.4.0` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Instalación local:** instalada en silencio en este PC (`%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.4.0`) y abierta; el almacén oficial queda con 3 datasets (BTCUSDT 1h, BTCUSDT 4h y Candl Replay USDJPY 5M con 361 980 velas) y 12 experimentos. El ejecutable 0.4.0 en instancia aislada renderizó el Laboratorio con 5 plantillas y el Historial con Gotobi (+4,14 % IS, OOS revelado +1,43 %) y Control (−2,14 % IS, OOS −4,50 %), ambos con «Tamaño reducido», sin errores de consola.
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio desde una instalación anterior.

### Publicación real 0.3.9 (2026-12-23)

- **Release `v0.3.9`:** publicada el 2026-12-23 (`pub_date` del manifiesto: 2026-12-24T02:41:18.679Z) con 4 archivos: `WATATRADING_0.3.9_x64-setup.exe` (8 491 983 bytes), `WATATRADING_0.3.9_android-arm64.apk` (22 717 368 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.9`, `highlights: ["Laboratorio: historial, ranking, barrido y OOS de una sola vez", "Runner headless del Laboratorio para VPS e importación de resultados", "Crypto Burbujas al redimensionar", "Verificado"]` y firma minisign. `latest-android.json`: `version: 0.3.9`, `versionCode: 3009`, `size: 22717368`, `sha256: 6253575fd563a30b95ba08f4519af0f8853a3c416f98371023ea5c88755996d8` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.3.9` apunta al commit `bf6fd4a` de `origin/main`. Verificado con `verify-release.mjs 0.3.9` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Instalación local:** instalada en silencio en este PC (`%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.3.9`) y abierta; el Laboratorio ve el dataset Binance BTCUSDT 1h y los 9 experimentos (1 con OOS revelado).
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio desde una instalación anterior.

### Publicación real 0.3.8 (2026-12-23)

- **Release `v0.3.8`:** publicada el 2026-12-23 (`pub_date` del manifiesto: 2026-12-23T17:53:02.699Z) con 4 archivos: `WATATRADING_0.3.8_x64-setup.exe` (8 459 811 bytes), `WATATRADING_0.3.8_android-arm64.apk` (22 730 836 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.8`, `highlights: ["Crypto Burbujas: burbujas interactivas, lista y mapa de calor", "Panel derecho con notificaciones, alertas, calendario y métricas", "Gráficos: pestañas, plantillas y captura para compartir", "Temporalidad de 4 horas y selector único de velas"]` y firma minisign. `latest-android.json`: `version: 0.3.8`, `versionCode: 3008`, `size: 22730836`, `sha256: 1b83b99aabac5b6a6c571b607d16a04556a54ef955089a4e1df6159eb06d6fe2` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.3.8` apunta al commit `68cd533` de `origin/main`. Verificado con `verify-release.mjs 0.3.8` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio instalada.

### Publicación real 0.3.7 (2026-12-23)

- **Release `v0.3.7`:** publicada el 2026-12-23 (`pub_date` del manifiesto: 2026-12-23T15:38:21.633Z) con 4 archivos: `WATATRADING_0.3.7_x64-setup.exe` (8 450 085 bytes), `WATATRADING_0.3.7_android-arm64.apk` (22 728 876 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.7`, `highlights: ["Interfaz Android estilo TradingView", "Leyenda del mapa de calor ocultable por completo"]` y firma minisign. `latest-android.json`: `version: 0.3.7`, `versionCode: 3007`, `size: 22728876`, `sha256: 14a972cae5e5da4f1aade3debd5589ff571bfa9ee55cf15c8244ead756483676` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.3.7` apunta al commit `523afc0` de `origin/main`. Verificado con `verify-release.mjs 0.3.7` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio instalada.

### Publicación real 0.3.6 (2026-12-23)

- **Release `v0.3.6`:** publicada el 2026-12-23 (`pub_date` del manifiesto: 2026-12-23T05:02:43.419Z) con 4 archivos: `WATATRADING_0.3.6_x64-setup.exe` (8 448 276 bytes), `WATATRADING_0.3.6_android-arm64.apk` (22 727 540 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.6`, `highlights: ["Mapa de calor de liquidaciones", "Laboratorio de simulación y backtesting", "Open Interest real de Binance para el mapa", "Simulador wrun, LPWN y rango del gráfico"]` y firma minisign. `latest-android.json`: `version: 0.3.6`, `versionCode: 3006`, `size: 22727540`, `sha256: 0bfc0d4205b2d14dffc227386be1deef189ea3557b732e4354b24e91ed521c1a` (igual al APK local) y los mismos `highlights`. La etiqueta `v0.3.6` apunta al commit `4db22b6` de `origin/main`. Verificado con `verify-release.mjs 0.3.6` (manifiestos 200, sha y tamaños coinciden, 4 assets en estado `uploaded`).
- **Escritorio:** el exe release local (`src-tauri\target\release\wattatrading.exe`, compilado en 0.3.6) quedó abierto tras la publicación; la app instalada en `%LOCALAPPDATA%\WATATRADING` sigue en 0.3.5 hasta que se instale o actualice.
- **Pendiente:** probar la actualización en un dispositivo Android físico y en la app de escritorio instalada.

### Publicación real 0.3.5 (2026-12-21)

- **Release `v0.3.5`:** publicada el 2026-12-21 (`pub_date` del manifiesto: 2026-12-21T22:27:25.710Z) con 4 archivos: `WATATRADING_0.3.5_x64-setup.exe` (8 342 872 bytes), `WATATRADING_0.3.5_android-arm64.apk` (22 477 636 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.5`, `highlights: ["Configurado — Recuperación real por Gmail", "Iniciar sesión en el móvil escaneando el QR del PC", "Recuperar la contraseña por código de un solo uso", "Mensaje claro si la contraseña nueva es igual a la actual"]` y firma minisign. `latest-android.json`: `version: 0.3.5`, `versionCode: 3005`, `size: 22477636`, `sha256: f90a813c34c9fd3af1428908586d01baa0942560523d50c7d67410aae8e0108f` (igual al APK local) y los mismos `highlights`. Verificado con `verify-release.mjs 0.3.5` (manifiestos 200, sha y tamaños coinciden).
- **Escritorio:** instalador `WATATRADING_0.3.5_x64-setup.exe /S` sobre la app instalada; `C:\Users\Fesor\AppData\Local\WATATRADING\wattatrading.exe` queda en versión 0.3.5 y abierta.
- **Pendiente:** probar la actualización en un dispositivo Android físico (el teléfono venía de 0.3.4).

### Publicación real 0.3.4 (2026-12-21)

- **Release `v0.3.4`:** publicada el 2026-12-21T20:45:23Z con 4 archivos: `WATATRADING_0.3.4_x64-setup.exe` (8 324 698 bytes), `WATATRADING_0.3.4_android-arm64.apk` (22 347 164 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.4`, `highlights: ["Indicador LPWN superpuesto sobre las velas", "Panel LPWN fiel a TradingView y configurable por módulo", "Noticias de mercado en la portada y selector de activo por panel"]`, `pub_date: 2026-12-21T20:45:09.780Z` y firma minisign. `latest-android.json`: `version: 0.3.4`, `versionCode: 3004`, `size: 22347164`, `sha256: 52f41b6e3a3cc5b8e4eec02878b5d32dab9d44117bb8413128250a3e4d59155f` (igual al APK local) y los mismos `highlights`.
- **Pendiente:** probar la actualización en un dispositivo Android físico (la 0.3.3 sigue instalada en el teléfono de prueba).

### Publicación real 0.3.3 y aviso flotante en vivo (2026-12-21)

- **Release `v0.3.3`:** publicada el 2026-12-21T09:28:41Z con 4 archivos: `WATATRADING_0.3.3_x64-setup.exe` (8 290 971 bytes), `WATATRADING_0.3.3_android-arm64.apk` (22 235 236 bytes), `latest.json` y `latest-android.json`. `latest.json`: `version: 0.3.3`, `highlights: ["Versión de servicio para estrenar el aviso flotante"]`, `pub_date: 2026-12-21T09:28:28.011Z` y firma minisign. `latest-android.json`: `version: 0.3.3`, `versionCode: 3003`, `size: 22235236`, `sha256: 188f9394b9fff63830e62d56096ad5a0531953b5493c07caae6d7ebb243cff2c` (igual al APK local) y los mismos `highlights`.
- **Aviso flotante con la release real:** la 0.3.2 instalada en silencio (`WATATRADING_0.3.2_x64-setup.exe /S`) y abierta detectó la 0.3.3: a los ~6 s apareció la tarjeta arriba a la derecha (`x 1068, y 46, 360×172` en ventana de 1440×900) con «Salió WATATRADING 0.3.3», la mejora principal («Versión de servicio para estrenar el aviso flotante»), **Luego** y **Actualizar**, junto a la píldora «Nueva versión 0.3.3 disponible: actualizar»; sin errores de página.

### Publicación real 0.3.2 (2026-12-21)

- **Release `v0.3.2`:** publicada el 2026-12-21T09:23:56Z con 4 archivos: `WATATRADING_0.3.2_x64-setup.exe` (8 292 804 bytes), `WATATRADING_0.3.2_android-arm64.apk` (22 235 116 bytes), `latest.json` y `latest-android.json`.
- **Manifiestos:** `releases/latest/download/latest.json` responde 200 con `version: 0.3.2`, `highlights: ["Aviso de actualización al abrir la app"]`, `pub_date: 2026-12-21T09:23:44.511Z`, `url` del instalador `WATATRADING_0.3.2_x64-setup.exe` y firma minisign. `latest-android.json` responde 200 con `version: 0.3.2`, `versionCode: 3002`, `size: 22235116`, `sha256: 933f990646f9f7f7d6c198e154f56631901e8945ee5c3833acf1b52f98ee1927` (igual al APK local) y los mismos `highlights`.

### Aviso flotante (0.3.2, 2026-12-21)

Compilación de prueba de la 0.3.2 apuntando a un manifiesto local que anuncia `0.4.0` con 4 `highlights` y notas:

- A los ~6 s de abrir la app apareció la tarjeta arriba a la derecha (`x 1068, y 46, 360×231` en ventana de 1440×900) con «Salió WATATRADING 0.4.0», las tres primeras mejoras principales y los botones **Luego** / **Actualizar**; la píldora cian de la barra de título seguía visible.
- **Actualizar** abrió el diálogo 0.3.2 → 0.4.0 con las novedades y ocultó la tarjeta; al cerrar el diálogo la tarjeta volvió.
- **Luego** ocultó tarjeta y píldora y guardó `wata.update.dismissed.v1 = 0.4.0`; tras recargar seguían ocultas.
- En vista móvil simulada (390×844): tarjeta de 370 px de ancho con 10 px de margen a cada lado y sin desbordamiento horizontal.
- Con un manifiesto sin `highlights` (compatibilidad), la tarjeta resumió las tres primeras viñetas de las notas.
- Pruebas Rust: 56 en verde, incluidas `las_mejoras_del_manifiesto_se_leen` y el caso de manifiesto antiguo en `manifiesto_android_se_deserializa`.

### Actualización real 0.3.0 → 0.3.1

Prueba real del 2026-12-21 con las releases públicas `v0.3.0` y `v0.3.1` de `Fesorapp/wattatrading`:

- **Releases y manifiestos:** `v0.3.0` y `v0.3.1` publicadas, cada una con el instalador NSIS, el APK arm64, `latest.json` y `latest-android.json` (4 archivos). `https://github.com/Fesorapp/wattatrading/releases/latest/download/latest.json` responde 200 con `version: 0.3.1`, `url` del instalador `WATATRADING_0.3.1_x64-setup.exe` (8 284 198 bytes) y firma cuyo comentario de confianza es `timestamp:1797839786 file:WATATRADING_0.3.1_x64-setup.exe version:0.3.1`. `latest-android.json` responde 200 con `version: 0.3.1`, `versionCode: 3001`, `size: 22226908` y `sha256: 7bb7a8615c5623cd341e8b7d0abe8bc8dcf195d39ab414f301cc4536088345a6`.
- **Actualización automática en Windows (0.3.0 → 0.3.1):** se instaló la 0.3.0 en silencio (`WATATRADING_0.3.0_x64-setup.exe /S`, queda en `%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.3.0`) y se abrió. A los ~6 s del arranque apareció sola la píldora cian **Actualizar** en la barra de título (`aria-label`: «Nueva versión 0.3.1 disponible: actualizar»). Al pulsarla se abrió el diálogo con `0.3.0 → 0.3.1`, las novedades y los botones **Luego** / **Actualizar ahora**. Al pulsar **Actualizar ahora**, la 0.3.0 descargó el instalador firmado de la release `v0.3.1`, verificó la firma minisign, se cerró y lanzó el instalador en modo pasivo; el instalador aplicó 0.3.1 y reabrió la app sola (nuevo proceso desde `%LOCALAPPDATA%\WATATRADING`, `ProductVersion 0.3.1`). En la interfaz: pie «WATATRADING 0.3.1», sesión de la cuenta y estado «Sincronizado» intactos, sin botón de actualizar (ya es la última) y sin errores de página.
- **Comprobación manual:** antes de publicar, «Buscar actualizaciones» con la última release sin `latest.json` (v0.2.0) mostró el error controlado en el pie del diálogo de cuenta; la traducción a español de los fallos habituales del plugin está cubierta por el test `errores_del_actualizador_se_traducen`.
- **Limpieza:** tras la prueba se desinstaló la copia instalada (`uninstall.exe /S`): carpeta `%LOCALAPPDATA%\WATATRADING`, acceso directo del menú Inicio y clave de desinstalación eliminados.
- **Pendiente:** probar la actualización en un teléfono Android físico (descarga del APK, SHA-256 y aviso de permiso de instalación); en esta sesión solo se verificaron el APK y `latest-android.json` publicados. El botón **Luego** y el flujo de permiso de Android tampoco se ejercitaron en la prueba real.

## Límites conocidos

- **SmartScreen:** el instalador `.exe` no tiene certificado de firma de código (Authenticode), así que Windows puede avisar al abrirlo a mano. La firma minisign del actualizador es otra cosa: protege las actualizaciones automáticas, no quita el aviso de SmartScreen en la primera instalación.
- **Sin Play Store:** Android siempre pide confirmar la instalación del APK; la primera vez también activar «Instalar apps desconocidas».
- **Repositorio público:** los manifiestos se descargan sin autenticación desde `github.com/.../releases/latest/download/...`. Si el repositorio pasara a privado, este flujo dejaría de funcionar.
- **Sin retrocesos:** solo se ofrece una versión si es mayor que la instalada (`version_is_newer` en Android; el plugin lo comprueba en escritorio).
- **`app:dev`:** en desarrollo la comprobación funciona, pero instalar una actualización dentro de `tauri dev` ejecuta el instalador real; para probar el ciclo completo usa la app instalada.
