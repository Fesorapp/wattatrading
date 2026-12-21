# WATATRADING en Android

Guía de la versión Android de WATATRADING: por qué es viable, qué se adaptó, cómo se compila el APK, cómo se firma y qué queda pendiente de probar en un móvil real.

## Estado (2026-12-20; actualizado el 2026-12-21 con la 0.3.0)

- **APK release firmado generado:** `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.
  - Paquete `com.wattatrading.desktop`. La 0.3.0 es la versión actual (`0.2.0` fue la primera: versionCode `2000`; el versionCode se deriva de la versión: `0.3.0` → `3000`). `minSdk 24`, `compileSdk`/`targetSdk 37`.
  - **Actualizaciones desde la 0.3.0:** la app avisa de versiones nuevas, descarga el APK del release de GitHub, comprueba su SHA-256 y abre el instalador del sistema (ver [UPDATES.md](UPDATES.md) y la sección «Actualizaciones» de abajo).
  - Única ABI: `arm64-v8a` (`lib/arm64-v8a/libwattatrading_lib.so`, ~20 MB). Es la que usan todos los móviles Android actuales; para emuladores x86_64 habría que compilar con `--target x86_64`.
  - Permiso `android.permission.INTERNET` incluido por la plantilla de Tauri.
  - Firma verificada con `apksigner verify` (certificado `CN=WATATRADING, OU=WATATRADING, O=WATATRADING, L=Madrid, ST=Madrid, C=ES`; SHA-256 `2dde863d346a830730fd8dbf809c53ddd76dbba9fe9d8e6ce11c8f1edb65eb45`).
- **Probado:** compilación completa (Rust `aarch64-linux-android` + Gradle), inspección del APK (`aapt2 dump badging`, `apksigner verify`, contenido del ZIP) y la interfaz móvil verificada sobre la app de escritorio con emulación de móvil Android (viewport 390×844, táctil, user agent Android, recarga): pestañas inferiores **Mercado / Gráfico / Panel**, cabecera sin botones de ventana, lista de seguimiento, panel de órdenes, gráfico y diálogo de cuenta.
- **Pendiente:** instalar el APK en un móvil físico y comprobar allí la WebView real (insets del sistema, teclado, rendimiento). En este equipo no hay dispositivo ni emulador Android.

## Por qué es viable

WATATRADING ya cumplía la mitad de los requisitos de Tauri 2 para Android; el resto se adaptó sin cambiar la arquitectura:

| Pieza | Situación inicial | Cambio |
| --- | --- | --- |
| `src-tauri/src/lib.rs` | `#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()` y `crate-type = ["staticlib", "cdylib", "rlib"]` ya presentes | Sin cambios |
| Dependencias Rust | `reqwest` con `native-tls` (OpenSSL) no cruza a Android sin compilar OpenSSL | `reqwest` pasa a `rustls-tls` solo en Android (tablas `[target.'cfg(...)'.dependencies]` de `Cargo.toml`); en escritorio sigue con `native-tls` |
| Exportaciones (`save_export`) | Usaba `USERPROFILE\Downloads` / `APPDATA` (no existen en Android) | En Android guarda en `app_data_dir()/exports`; en escritorio igual que antes. `AppHandle` lo inyecta Tauri, el frontend no cambia |
| `bridge.rs`, `mcp.rs` | Servidor MCP por stdio y puente local `127.0.0.1` | Compilan sin cambios; el puente es inocuo en Android y `--mcp` sigue siendo solo de escritorio |
| Interfaz | Tres columnas con ancho mínimo de ventana 1180 px, botones de ventana propios, fondo Mica transparente | Punto de corte `max-lg:` de Tailwind (<1024 px): barra de pestañas inferior, cabecera sin botones de ventana, filas de herramientas desplazables, panel de métricas superpuesto, ventana de configuración de indicadores a ancho completo, viewport bloqueado (sin zoom al enfocar campos) |
| Ventana y bordes | Plantilla Tauri con `enableEdgeToEdge()` y sin relleno para las barras del sistema | `MainActivity.kt` aplica el relleno de `systemBars()`, `displayCutout()` e `ime()` al contenedor raíz, pinta el fondo `#06070A` e iconos claros en las barras |
| Firma | La plantilla no trae `signingConfigs` (el APK release saldría sin firmar) | `signingConfigs` de release leyendo `keystore.properties` |

## Herramientas instaladas en esta máquina

Todo el toolchain quedó fuera del repositorio, en `F:\Android`:

| Herramienta | Ruta | Versión |
| --- | --- | --- |
| JDK | `F:\Android\jdk-17` | Eclipse Temurin 17.0.21.1 |
| Android SDK | `F:\Android\Sdk` | cmdline-tools `17093898`, `platform-tools`, `platforms;android-37.0` (y `android-36`), `build-tools;36.0.0`, `ndk;28.2.13676358` |
| Targets Rust | `rustup target list --installed` | `aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android` |

Variables de entorno de usuario (las usan Tauri y Gradle):

```text
JAVA_HOME=F:\Android\jdk-17
ANDROID_HOME=F:\Android\Sdk
ANDROID_SDK_ROOT=F:\Android\Sdk
NDK_HOME=F:\Android\Sdk\ndk\28.2.13676358
ANDROID_NDK_HOME=F:\Android\Sdk\ndk\28.2.13676358
Path += F:\Android\jdk-17\bin; F:\Android\Sdk\cmdline-tools\latest\bin; F:\Android\Sdk\platform-tools
```

Versiones que exige la plantilla de Tauri 2.13.1: Gradle 9.9.2 (wrapper del proyecto), AGP 9.5.2, Kotlin 2.2.10, JDK 17+, NDK 28.2.13676358.

## Compilar el APK

Con las variables de entorno de usuario cargadas (en una consola nueva basta; en PowerShell dentro de otra app hay que definirlas a mano):

```powershell
$env:JAVA_HOME="F:\Android\jdk-17"
$env:ANDROID_HOME="F:\Android\Sdk"; $env:ANDROID_SDK_ROOT="F:\Android\Sdk"
$env:NDK_HOME="F:\Android\Sdk\ndk\28.2.13676358"; $env:ANDROID_NDK_HOME="F:\Android\Sdk\ndk\28.2.13676358"
$env:Path="F:\Android\jdk-17\bin;F:\Android\Sdk\cmdline-tools\latest\bin;F:\Android\Sdk\platform-tools;$env:Path"
Remove-Item Env:CI -ErrorAction SilentlyContinue
npm run build
npx tauri android build --apk --target aarch64 --ci
```

- Salida: `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.
- `--target aarch64` es Android arm64 real (móviles y tablets). Opciones de Tauri: `-d/--debug` (APK de depuración, sin firma release), `--split-per-abi`, `--aab` (formato de Play Store).
- La primera compilación descarga Gradle y dependencias (varios minutos); las siguientes son incrementales.
- El proyecto Android (`src-tauri/gen/android`) ya está generado y versionado en el repo con los ajustes descritos; no hace falta repetir `npx tauri android init --ci --skip-targets-install` salvo que se regenere desde cero (en ese caso hay que volver a aplicar los cambios de `MainActivity.kt`, temas, manifest, firma y copiar de nuevo la configuración de `tauri.android.conf.json`).

## Configuración Android del proyecto

- **`src-tauri/tauri.android.conf.json`** (se fusiona con `tauri.conf.json` al compilar para Android): ventana `main` normal —`transparent: false`, sin `windowEffects`/`noRedirectionBitmap`, `minWidth 360`—; el resto de la configuración es la común.
- **`src-tauri/gen/android/app/src/main/java/com/wattatrading/desktop/MainActivity.kt`**:
  - `enableEdgeToEdge()` antes de `super.onCreate` (obligatorio con targetSdk 35+).
  - Fondo `#06070A` en `decorView` y en `android.R.id.content` (sin destello blanco).
  - `WindowCompat.getInsetsController(...)`: iconos claros en barra de estado y de navegación.
  - `ViewCompat.setOnApplyWindowInsetsListener` en el contenedor: relleno con `systemBars() or displayCutout()` y, abajo, el mayor entre la barra de navegación y el teclado (`ime()`), para que el contenido nunca quede bajo las barras ni bajo el teclado. Por eso el CSS no usa `env(safe-area-inset-*)`.
- **Temas** (`res/values/themes.xml`, `res/values-night/themes.xml`, `res/values/colors.xml`): fondo `wata_background #FF06070A` en ventana, arranque y splash; barras transparentes.
- **`AndroidManifest.xml`**: `android:windowSoftInputMode="adjustResize"` en `MainActivity`.
- **Iconos**: mipmaps de `src-tauri/icons/android` (launcher normal, redondo y adaptativo).
- **Interfaz móvil en el frontend**:
  - `src/lib/platform.ts`: `isMobilePlatform()` / `isAndroidPlatform()` por user agent; `App.tsx` añade la clase `mobile` a `<html>` al arrancar y oculta los botones de ventana si es móvil o `appInfo.platform === "android"`.
  - Pestañas inferiores (solo `<1024 px`): **Mercado** (lista de seguimiento), **Gráfico** (cabecera del activo, gráfico, KPI, posiciones) y **Panel** (órdenes / alertas / contable), con la misma información que las tres columnas de escritorio.
  - `index.html`: viewport sin zoom (`maximum-scale=1`, `user-scalable=no`, `viewport-fit=cover`) para que Android no amplíe al enfocar un campo.
  - `src/index.css`: `html.mobile` con fondo opaco, `overscroll-behavior: none`, sin resaltado táctil y utilidad `.no-scrollbar`.
  - `AccountDialog`, `IndicatorSettingsWindow`, `ChartViewer` y diálogos adaptados a menos de 1024 px (ancho completo, objetivos táctiles de 36–40 px, campos a 16 px para evitar el zoom de la WebView).

## Firma release

- **Keystore:** `src-tauri/gen/android/wattatrading-release.jks` (PKCS12, RSA 2048, validez 10.000 días, alias `wattatrading`). **Está fuera de git** (`.gitignore` raíz ignora `*.jks`, `*.keystore` y `keystore.properties`; el `.gitignore` de `gen/android` también ignora `keystore.properties`).
- **Contraseñas:** solo en `src-tauri/gen/android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), también fuera de git.
- **`app/build.gradle.kts`** lee `keystore.properties` y, si existe, asigna `signingConfig = signingConfigs.getByName("release")` al buildType `release`.
- **Importante:** guarda una copia de `wattatrading-release.jks` y `keystore.properties` en un lugar seguro. Sin esa clave no se pueden publicar actualizaciones que Android acepte como la misma app (habría que desinstalar y reinstalar). Si se pierde la contraseña, el keystore no se puede usar.
- **Actualizaciones:** Android solo instala un APK encima de la app existente si está firmado con **este mismo keystore** y tiene un `versionCode` mayor; por eso no se cambia nunca el keystore y cada versión nueva (0.3.3, 0.3.4…) sale con `versionCode` creciente.

## Actualizaciones de la app (desde 0.3.0)

- **Manifiesto:** `https://github.com/Fesorapp/wattatrading/releases/latest/download/latest-android.json` (`version`, `versionCode`, `url`, `notes`, `highlights`, `pubDate`, `sha256`, `size`). Lo genera `npm run release`.
- **Descarga y verificación** (`src-tauri/src/updates.rs`, módulo `android`): compara `version` con la instalada, descarga el APK por trozos en la caché de la app (`wattatrading-update.apk`) emitiendo `update-progress` y comprueba el SHA-256; si no coincide lo borra y avisa. Si ya se descargó en un intento anterior y el hash coincide, lo reutiliza sin volver a bajarlo.
- **Instalador del sistema:** plugin Kotlin `UpdaterPlugin.kt` (paquete `com.wattatrading.desktop`, registrado desde Rust como plugin Tauri `wata-updater` con `register_android_plugin`). Usa el `FileProvider` `${applicationId}.fileprovider` que ya traía la plantilla (`cache-path`) y el permiso `android.permission.REQUEST_INSTALL_PACKAGES` del manifest. En Android 8+ comprueba `canRequestPackageInstalls()`; si falta el permiso abre `ACTION_MANAGE_UNKNOWN_APP_SOURCES` para WATATRADING y devuelve `permission_required` (el diálogo explica qué hacer y permite reintentar). R8 está activo en release: `proguard-rules.pro` conserva `UpdaterPlugin` e `InstallApkArgs`.
- **Primera vez:** Android pide permitir «Instalar apps desconocidas» para WATATRADING; después, cada actualización solo pide confirmar «Instalar» (o «Actualizar»). Los datos de la app se conservan.
- **En la interfaz:** tarjeta flotante arriba a la derecha con la versión nueva y las mejoras principales (desde la 0.3.2), botón cian **Actualizar** en la barra de título (y **Actualizar a X.Y.Z** en el menú «Más»), pie de **Cuenta y sincronización** con la versión y **Buscar actualizaciones**, y diálogo **Actualización disponible** con progreso. Detalle completo en [UPDATES.md](UPDATES.md).

## Verificación del APK

```powershell
$bt = "F:\Android\Sdk\build-tools\36.0.0"
$apk = "src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
& "$bt\aapt2.exe" dump badging $apk      # paquete, versión, minSdk/targetSdk, ABIs, permisos
& "$bt\apksigner.bat" verify --print-certs $apk
```

Resultado esperado (comprobado el 2026-12-20): `package: name='com.wattatrading.desktop' versionCode='2000' versionName='0.2.0'`, `minSdkVersion:'24'`, `targetSdkVersion:'37'`, `native-code: 'arm64-v8a'`, `uses-permission: android.permission.INTERNET`, firma válida con el certificado de WATATRADING.

## Instalar en un móvil

1. Copia `app-universal-release.apk` al teléfono (cable, nube, Telegram…).
2. Ábrelo desde el explorador de archivos y acepta «Instalar apps desconocidas» para esa app cuando Android lo pida (es un APK fuera de Play Store).
3. Al abrir la app por primera vez, la barra de estado y la de navegación deben verse oscuras con iconos claros y el contenido no debe quedar tapado por la cámara ni por la barra de gestos.

## Límites y pendientes

- No se ha probado en un dispositivo físico; la verificación de interfaz se hizo con emulación de móvil sobre la app de escritorio (mismo frontend, WebView Chromium).
- El servidor MCP (`--mcp`) y el puente local son solo de escritorio.
- Las exportaciones (respaldos, CSV, PNG…) se guardan en la carpeta de datos de la app (`exports`), no en Descargas.
- La sincronización de cuenta solo avanza con la app abierta (cada 60 s, al cambiar de datos, al recuperar conexión o al volver a la app); Android puede suspenderla en segundo plano.
- Sin Google/Apple OAuth, recuperación de contraseña ni borrado de la cuenta de Auth desde el cliente (sí se puede borrar la copia en la nube). Ver [ACCOUNTS.md](ACCOUNTS.md).
- Para publicar en Play Store haría falta un `.aab` firmado (`npx tauri android build --aab`) y la ficha de la tienda.
