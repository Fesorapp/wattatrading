# Cuentas de usuario y sincronización en la nube (Supabase)

Especificación de la fase 1 de cuentas y sincronización de WATATRADING. La app sigue siendo **local-first**: sin cuenta y sin conexión funciona exactamente igual que antes; al iniciar sesión, el estado local se sincroniza por usuario entre Windows y Android a través de Supabase (Postgres + Auth + RLS).

Este documento es el contrato entre el backend Rust (`src-tauri/src/`) y el frontend (`src/lib/`, `src/components/`): define la configuración, los comandos IPC, las unidades de sincronización, los endpoints REST y los mensajes de error.

> **Estado (2026-12-21):** implementado y conectado al proyecto Supabase real `pklthrisfnwktiqucpxn` (`src-tauri/supabase.json` lleva su URL y la clave `publishable`; el instalador de Windows y el APK la llevan incrustada). Backend en `src-tauri/src/accounts.rs` (comandos registrados en `lib.rs`), frontend en `src/lib/accounts.ts`, `src/lib/sync.ts`, `src/components/AccountDialog.tsx` y el motor de sincronización de `App.tsx`, botón de cuenta en `TitleBar.tsx`. Probado de extremo a extremo contra un servidor Supabase simulado local y contra el proyecto real (2026-12-21): registro, inicio y cierre de sesión, errores (contraseña incorrecta, correo duplicado, correo no válido), subida inicial de las 34 unidades, fusión con un cambio más reciente de la nube, subida por unidades tras operar, orden hecha sin conexión que se sube al volver a iniciar sesión, renovación de token, persistencia de la sesión entre reinicios, borrado de la copia en la nube y resubida. En el proyecto real **«Confirm email» está desactivado** (`mailer_autoconfirm = true`); ver el aviso sobre el SMTP por defecto en la sección 2. **Vinculación de dispositivos por QR (2026-12-21):** añadida, desplegada y probada contra el proyecto real en ambos sentidos — migración `0003_device_links.sql` aplicada y Edge Function `device-link` desplegada con `verify_jwt = false`; Windows sin sesión muestra el QR y otro dispositivo lo aprueba (inicio de sesión sin contraseña) y Windows con sesión aprueba el QR del otro dispositivo leyéndolo con la cámara (probado con la cámara falsa de WebView2) o escribiendo el código; ver sección 8. **Inicio por QR desde el PC y recuperación de contraseña (2026-12-21):** además, el dispositivo con sesión muestra el QR («Mostrar QR para entrar en el móvil») y el dispositivo sin sesión lo escanea («Escanear QR del PC») y entra al instante, sin cambios en Supabase; y la cuenta estrena «¿Olvidaste tu contraseña?» (código de 6 dígitos por correo con Supabase Auth) y «Cambiar contraseña» desde la cuenta abierta. La recuperación por correo necesita un SMTP propio (Gmail) y la plantilla «Reset Password» con `{{ .Token }}`; ver sección 2.

| Pieza | Dónde vive | Qué es |
| --- | --- | --- |
| `supabase/migrations/0001_accounts.sql`, `supabase/migrations/0002_allow_null_data.sql`, `supabase/migrations/0003_device_links.sql` | Repo | Esquema SQL para pegar en el SQL Editor de Supabase (idempotentes). `0002` hace anulable `user_items.data` y solo hace falta si `0001` se aplicó antes del 2026-12-21. `0003` crea `public.device_links` para la vinculación por QR (solo la usa la Edge Function). |
| `supabase/functions/device-link/index.ts` | Repo (Edge Function Deno) | Emite, aprueba y canjea los códigos de vinculación y crea la sesión nueva; única pieza que usa la clave secreta, siempre en el servidor. |
| `supabase.json` | `src-tauri/supabase.json` (repo, público) | `url` y `anonKey` de Supabase. |
| `account-session.json` | Carpeta de datos de la app | Sesión local (tokens + usuario). **No** va en `userdata.json`. |
| `userdata.json` | Carpeta de datos de la app | Estado completo (`AppStateData`), como siempre. |
| Código Rust | `src-tauri/src/accounts.rs`, `lib.rs` | Comandos IPC y llamadas HTTPS a Supabase. |
| Código frontend | `src/lib/accounts.ts`, `src/lib/sync.ts`, `src/components/AccountDialog.tsx`, `src/components/DeviceLinkQr.tsx`, `src/components/DeviceLinkApprove.tsx`, `src/components/DeviceLinkShowQr.tsx`, `src/components/DeviceLinkScan.tsx`, `src/components/QrScanner.tsx`, `src/components/QrSvg.tsx`, `src/components/PasswordRecover.tsx`, `src/components/PasswordChange.tsx`, `App.tsx`, `TitleBar.tsx` | Pantallas de cuenta, vinculación por QR en ambos sentidos (QR + escáner + código), recuperación y cambio de contraseña, y orquestación del last-write-wins. |

---

## 1. Resumen de la arquitectura

```mermaid
flowchart LR
  UI["Frontend React 19<br/>src/"] -->|"invoke IPC"| Rust["Backend Rust<br/>src-tauri/src/"]
  Rust -->|"HTTPS (reqwest)"| Auth["Supabase Auth<br/>/auth/v1/*"]
  Rust -->|"HTTPS (reqwest)"| REST["PostgREST + RLS<br/>/rest/v1/*"]
  Rust --> Disk[("Carpeta de datos de la app<br/>userdata.json<br/>account-session.json")]
```

- **Local-first.** El estado completo de la app (`AppStateData`: cartera, órdenes, watchlist, ajustes…) vive en `userdata.json`, en la carpeta de datos de la app (`%APPDATA%\com.wattatrading.desktop\` en Windows; `app_data_dir` en Android). Sin sesión iniciada no se hace ninguna llamada de cuenta y la app funciona igual que siempre.
- **Supabase = Postgres + Auth + PostgREST con RLS.** La nube guarda el perfil (`public.profiles`) y **unidades granulares** de sincronización (`public.user_items`, una fila por clave de estado o de ajustes), nunca el estado completo como un único blob. Las políticas RLS limitan cada fila a `auth.uid() = user_id` (o `id`), así que cada cuenta solo puede leer y escribir lo suyo aunque la clave `anon` sea pública.
- **El cliente habla por HTTPS desde Rust.** Todo el tráfico a Supabase lo hace el backend Rust con `reqwest` (mismo código en Windows y Android; en Android usa `rustls`, ver `src-tauri/Cargo.toml`). El frontend nunca llama a Supabase directamente: no hace falta tocar la CSP de Tauri ni hay problemas de CORS. En modo demo/navegador (sin backend Tauri) no hay cuentas: `configured` será `false`.
- **Sesión fuera de `userdata.json`.** El token de sesión **no** se guarda en `userdata.json` (ese archivo se respalda, se exporta y forma parte del estado de la app). Se guarda en `account-session.json`, en la misma carpeta de datos de la app. Forma recomendada (archivo interno de Rust, no es contrato IPC):

  ```json
  {
    "accessToken": "eyJ...",
    "refreshToken": "v1...",
    "expiresAt": 1797728500,
    "user": {
      "id": "00000000-0000-0000-0000-000000000000",
      "email": "ana@example.com",
      "username": "ana",
      "createdAt": "2026-12-20T10:00:00.000Z"
    }
  }
  ```

  `expiresAt` es el instante de caducidad del access token en segundos Unix (`expires_at` de Supabase o `ahora + expires_in`). El archivo se borra al cerrar sesión y cuando el refresh falla por sesión caducada. No se registra en logs.
- **Identificador de dispositivo.** `device_id` es un identificador estable por instalación (se recomienda generarlo una vez y guardarlo en `device.json` dentro de la carpeta de datos, p. ej. `{ "deviceId": "…" }`). No se guarda en `userdata.json` ni se sincroniza; Rust lo inyecta en cada `sync_push`.
- **Clave pública, nunca `service_role`.** La `anon`/`publishable` key está pensada para repartirse con la app; RLS es la barrera de seguridad. La clave `service_role`/secret da acceso total y se salta RLS: **nunca** debe ir en `supabase.json`, en el repo ni en la app.

---

## 2. Puesta en marcha en Supabase

1. **Crear el proyecto.** Entra en [supabase.com](https://supabase.com), crea un proyecto (el plan gratuito sirve) y espera a que termine de aprovisionarse.
2. **Crear el esquema.** En el panel del proyecto: **SQL Editor → New query**, pega el contenido completo de `supabase/migrations/0001_accounts.sql` y pulsa **Run**, y repite con `supabase/migrations/0002_allow_null_data.sql` y `supabase/migrations/0003_device_links.sql`. Los tres deben terminar con «Success. No rows returned» y son idempotentes: si los vuelves a ejecutar, no fallan. (`0001` ya crea `user_items.data` anulable para instalaciones nuevas; `0002` aplica ese cambio a proyectos que ya tenían la versión anterior de `0001`, porque PostgREST convierte en `NULL` los `null` de JSON y las unidades con valor `null` — como `activeLayoutId` — hacían fallar el lote con el error `23502`.)
3. **Copiar URL y clave pública.** En **Project Settings → API** (según la versión del panel, «Data API» / «API Keys»):
   - copia **Project URL** (`https://<ref>.supabase.co`);
   - copia la clave **`anon`** o **`publishable`**.
   - **NUNCA** uses la clave `service_role`/secret en la app.
4. **Rellenar `src-tauri/supabase.json`** (archivo público, va en el repo):

   ```json
   {
     "url": "https://<ref>.supabase.co",
     "anonKey": "<clave anon o publishable>"
   }
   ```

   Si `url` o `anonKey` están vacíos (o el archivo no existe), las cuentas quedan **no configuradas**: la app funciona en local y `account_status().configured` devuelve `false`.
5. **Desplegar la Edge Function `device-link`** (solo hace falta para la vinculación por QR; el resto de cuentas y la sincronización funcionan sin ella). Con la CLI de Supabase: `npx supabase functions deploy device-link --project-ref <ref> --no-verify-jwt` (la acción `approve` valida el JWT del usuario por su cuenta; la puerta de la plataforma va sin JWT porque `create` y `poll` son sin sesión). Por la Management API: `POST https://api.supabase.com/v1/projects/<ref>/functions` con `{"slug":"device-link","name":"device-link","body":"<contenido de index.ts>","verify_jwt":false}` y un token personal `sbp_…`. La función lee las variables que Supabase inyecta sola: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (o `SUPABASE_SECRET_KEY`) y `SUPABASE_ANON_KEY` (o `SUPABASE_PUBLISHABLE_KEY`); no hay que pegar claves en el código. Si la función no está desplegada, la vista de QR muestra el error con «Reintentar» y el resto de la app no se ve afectado.
6. **Correo de confirmación (opcional).** En **Auth → Providers → Email** (o **Auth → Sign In / Providers**):
   - Con **Confirm email** activado (lo habitual por defecto), el registro devuelve `confirmation_required`: el usuario recibe un correo y debe confirmarlo antes de poder iniciar sesión. Si intenta entrar antes, Supabase responde `Email not confirmed` → «Confirma tu correo antes de iniciar sesión.».
   - Si lo **desactivas**, el registro devuelve sesión directamente (`state: "signed_in"`) y se entra sin confirmar. Para pruebas rápidas es lo más cómodo.
   - El enlace de confirmación abre una página de Supabase en el navegador; después el usuario ya puede iniciar sesión en la app. No hace falta configurar deep links en fase 1.
   - **SMTP por defecto:** si dejas «Confirm email» activado sin configurar un SMTP propio, Supabase solo entrega esos correos a miembros del proyecto y limita el envío (2 por hora); los registros de usuarios nuevos responden `429 over_email_send_rate_limit` y la app muestra el aviso genérico. Para abrir el registro al público, desactiva «Confirm email» o configura un SMTP propio en **Authentication → Emails → SMTP Settings**. En el proyecto real actual está desactivado.
7. **Recuperación de contraseña (SMTP propio + plantilla con código).** La app pide a Supabase el correo de recuperación y espera un **código de un solo uso** (`{{ .Token }}`) de **6 a 10 dígitos**. Supabase solo permite editar la plantilla si hay un SMTP propio; el de por defecto limita a 2 correos/hora y no entrega a cualquiera. Configuración gratuita con Gmail:
   - En la cuenta de Google: **Seguridad → Verificación en dos pasos** activada y luego **Contraseñas de aplicaciones** → crear una (p. ej. «WATATRADING»); copia las 16 letras sin espacios.
   - En Supabase: **Authentication → Emails → SMTP Settings → Enable custom SMTP**: Host `smtp.gmail.com`, Port `587`, Username tu dirección completa de Gmail, Password la contraseña de aplicación, Sender email la misma dirección, Sender name `WATATRADING`. Guardar.
   - En Supabase: **Authentication → Emails → Templates → Reset Password**: escribe un cuerpo que muestre el código, sin depender del enlace (la app no usa deep links). Ejemplo de asunto `WATATRADING · Tu código: {{ .Token }}` y cuerpo:

     ```html
     <h2>Recuperar tu contraseña</h2>
     <p>Tu código de verificación es:</p>
     <p style="font-size: 26px; font-weight: 700; letter-spacing: 6px">{{ .Token }}</p>
     <p>Caduca en 1 hora y sirve una sola vez. Si no lo pediste, ignora este correo.</p>
     ```

   - **Largo del código:** lo fija **Authentication → Sign In / Providers → Email → Email OTP Length** (6 a 10). El proyecto real está en **8** (el correo llega como `58593785`); la app acepta de 6 a 10, así que no hace falta tocarlo, pero si prefieres 6 cámbialo ahí.
   - Sin estos dos pasos el flujo de recuperación no puede funcionar (la app envía el correo, pero no con el código). Mientras tanto, la contraseña se puede cambiar desde la cuenta abierta (QR o sesión activa) o desde el panel de Supabase.

---

## 3. Contrato de configuración

### Archivo `src-tauri/supabase.json`

```json
{
  "url": "https://<ref>.supabase.co",
  "anonKey": "<anon o publishable key>"
}
```

- Es público y va en el repo (solo contiene la clave pública `anon`).
- `url` es la Project URL sin barra final (Rust debe recortar espacios y barras finales sobrantes).
- Si `url` o `anonKey` están vacíos o el archivo no existe → **cuentas no configuradas** (`configured: false`). La app local funciona igual.
- En Android no hay árbol de fuentes en tiempo de ejecución: se recomienda incrustar el archivo al compilar (`include_str!`) o incluirlo como recurso. Las variables de entorno de abajo permiten sobrescribirlo.

### Override en tiempo de ejecución (variables de entorno)

| Variable | Sustituye a |
| --- | --- |
| `WATTATRADING_SUPABASE_URL` | `url` |
| `WATTATRADING_SUPABASE_ANON_KEY` | `anonKey` |

- Se resuelven al arrancar el proceso (cambiar la variable requiere reiniciar; no hace falta recompilar). Útil para pruebas.
- Precedencia por campo: si la variable de entorno existe y no está vacía, gana sobre el archivo; si no existe o está vacía, se usa el valor del archivo.
- Las variables pueden configurar las cuentas por sí solas aunque `supabase.json` no exista.
- `configured` es `true` solo si `url` y `anonKey` resueltos (tras `trim()`) son ambos no vacíos.
- Si las cuentas no están configuradas, `account_status()` devuelve `{ configured: false, signedIn: false, user: null }` y los demás comandos de cuenta/sync (salvo `account_sign_out`, que es un no-op) fallan con `"Las cuentas en la nube no están configuradas."`. El frontend debe ocultar o deshabilitar la UI de cuentas cuando `configured` sea `false`.

---

## 4. Contrato IPC (Tauri)

- **Comandos en `snake_case`** (nombre exacto del comando en `invoke`).
- **Datos en `camelCase`** en JS (parámetros y respuestas).
- Todos los comandos devuelven `Result<T, String>` en Rust: si fallan, la promesa de `invoke` se rechaza con un **string en español** (los mensajes de la tabla de errores). `account_status` y `account_sign_out` no fallan.

### Tipos TypeScript (especificación)

```ts
interface AccountUser {
  id: string;
  email: string;
  username: string | null;
  createdAt?: string | null;
}

interface AccountStatus {
  configured: boolean;
  signedIn: boolean;
  user: AccountUser | null;
}

type AuthOutcome =
  | { state: "signed_in"; user: AccountUser }
  | { state: "confirmation_required"; email: string };

interface SyncRow {
  collection: "state" | "settings";
  itemId: string;
  data: unknown;
  updatedAt: string; // ISO UTC, p. ej. "2026-12-20T12:00:00.000Z"
  deleted: boolean;
}

interface LinkStart {
  code: string; // "ABCDE-FGHJK"
  expiresAt: string; // ISO UTC; 120 s desde su creación
}

type LinkPollOutcome =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "session"; user: AccountUser };
```

Notas para Rust (serde):

- `AccountUser`: `rename_all = "camelCase"` (`createdAt`). `username` es `null` si no hay metadato; `createdAt` puede omitirse o ser `null`.
- `AccountStatus`: `{ "configured": true, "signedIn": false, "user": null }`; `signedIn === (user !== null)`.
- `AuthOutcome`: enum con etiqueta interna `#[serde(tag = "state", rename_all = "snake_case")]`:
  - `SignedIn { user }` → `{ "state": "signed_in", "user": { … } }`
  - `ConfirmationRequired { email }` → `{ "state": "confirmation_required", "email": "ana@example.com" }`
- `SyncRow`: `rename_all = "camelCase"` (`itemId`, `updatedAt`). `data` es `serde_json::Value` opaco (Rust no lo interpreta ni lo valida). Al leer de PostgREST, `item_id`/`updated_at` se mapean a `itemId`/`updatedAt`.

### Comandos

| Comando (`invoke`) | Parámetros (JS) | Devuelve | Requiere sesión |
| --- | --- | --- | --- |
| `account_status` | — | `AccountStatus` | No |
| `account_sign_up` | `{ email: string, password: string, username: string }` | `AuthOutcome` | No |
| `account_sign_in` | `{ email: string, password: string }` | `AccountUser` | No |
| `account_request_password_reset` | `{ email: string }` | `void` (`null`) | No |
| `account_reset_password` | `{ email: string, code: string, newPassword: string }` | `AccountUser` | No |
| `account_change_password` | `{ newPassword: string }` | `void` (`null`) | Sí |
| `account_sign_out` | — | `void` (`null`) | No (no-op si no hay sesión) |
| `account_delete_cloud_data` | — | `void` (`null`) | Sí |
| `sync_pull` | — | `SyncRow[]` | Sí |
| `sync_push` | `{ rows: SyncRow[] }` | `void` (`null`) | Sí |
| `account_link_start` | — | `LinkStart` | No |
| `account_link_poll` | `{ code: string }` | `LinkPollOutcome` | No |
| `account_link_approve` | `{ code: string }` | `void` (`null`) | Sí |

Ejemplos de llamada:

```ts
const status = await invoke<AccountStatus>("account_status");
const outcome = await invoke<AuthOutcome>("account_sign_up", { email, password, username });
const user = await invoke<AccountUser>("account_sign_in", { email, password });
await invoke("account_sign_out");
await invoke("account_delete_cloud_data");
const rows = await invoke<SyncRow[]>("sync_pull");
await invoke("sync_push", { rows });
```

### Semántica de cada comando

**`account_status()`**
- Solo lee la configuración resuelta y `account-session.json`. **No hace red** (la app debe abrir sin conexión).
- Si no hay sesión o el archivo está corrupto/ilegible → `{ configured, signedIn: false, user: null }` (un archivo corrupto se ignora y se elimina).
- Si hay sesión guardada → `signedIn: true` y `user` con la instantánea guardada en la sesión, aunque el access token esté caducado; la renovación se hace de forma perezosa en la siguiente llamada de red.

**`account_sign_up(email, password, username)`**
1. Valida los campos en cliente (tabla de validaciones) antes de cualquier llamada HTTP. Se recorta el correo, se recorta y pasa a minúsculas el `username`; la contraseña no se recorta.
2. `POST /auth/v1/signup` con `{ email, password, data: { username } }`.
3. Si la respuesta trae `access_token` y `refresh_token`:
   - construye la sesión en memoria y hace el upsert del perfil con ese token (`POST /rest/v1/profiles?on_conflict=id`);
   - si el upsert va bien, persiste `account-session.json` y devuelve `{ state: "signed_in", user }`, con `user.username` = username normalizado y `user.createdAt` = `user.created_at` si viene;
   - si el upsert falla (p. ej. username duplicado), devuelve el error mapeado y **no** deja la sesión persistida (descarta la sesión recién creada).
4. Si la respuesta **no** trae tokens (solo `user`, o `session: null`), devuelve `{ state: "confirmation_required", email }` con el correo registrado (el `user.email` devuelto o, si falta, el correo recortado de entrada). No guarda sesión.
   - Con «Confirm email» activado, Supabase puede responder así aunque el correo ya exista (protección anti-enumeración); en fase 1 se trata igualmente como `confirmation_required`.

**`account_sign_in(email, password)`**
1. Valida correo y contraseña (no vacía) en cliente.
2. `POST /auth/v1/token?grant_type=password` con `{ email, password }`.
3. Guarda `account-session.json` (`access_token`, `refresh_token`, `expires_at` o `ahora + expires_in`, y la instantánea de `user`).
4. Devuelve `AccountUser`: `id` y `email` del usuario; `username` = `user.user_metadata.username` si es un string no vacío, si no `null`; `createdAt` = `user.created_at` si existe.

**`account_request_password_reset(email)`**
1. Valida el correo en cliente y en Rust (`normalize_email`).
2. `POST /auth/v1/recover` con `{ email }`. Responde bien aunque el correo no exista (protección anti-enumeración); la UI muestra siempre el mismo aviso.
3. Límite de envío (`429 over_email_send_rate_limit`) → «Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.».

**`account_reset_password(email, code, newPassword)`**
1. Valida correo, código (exactamente 6 dígitos, se ignoran espacios y guiones) y contraseña nueva (≥ 6 caracteres).
2. `POST /auth/v1/verify` con `{ type: "recovery", email, token }`. Si el código es incorrecto o caducó (400/401/403 con `invalid`/`expired`/`otp`) → «El código no es válido o ha caducado. Pide uno nuevo.».
3. Con la sesión de recuperación resultante, `PUT /auth/v1/user` con `{ password: newPassword }` y el Bearer nuevo.
4. Si todo va bien, persiste `account-session.json` (como un login) y devuelve `AccountUser`.

**`account_change_password(newPassword)`**
- Requiere sesión. Valida la contraseña nueva (≥ 6). `PUT /auth/v1/user` con `{ password }` y el Bearer de la sesión actual (si da 401 se renueva una vez, como el resto).
- **No pide la contraseña anterior:** la sesión ya está verificada y así sirve para quien entró por QR y no recuerda la clave vieja. Devuelve `null`.

**`account_sign_out()`**
- Si hay sesión, llama a `POST /auth/v1/logout` con el Bearer actual como **mejor esfuerzo** (sin refresh ni reintento; ignora errores, códigos y timeouts).
- Siempre borra `account-session.json` y la sesión en memoria. Devuelve `null` (no falla por falta de red).
- No toca `userdata.json` ni las filas de la nube.

**`account_delete_cloud_data()`**
- Requiere sesión (`"No hay ninguna sesión iniciada."` si no la hay).
- `DELETE /rest/v1/user_items?user_id=eq.<uid>` (con la regla de refresco en 401).
- Borra solo las filas de `user_items` del usuario. **La cuenta de Auth y su perfil permanecen**, y `userdata.json` local no se toca.
- Consecuencia: la siguiente sincronización verá la nube vacía y volverá a subir el estado local. La UI debería advertirlo (es «borrar la copia en la nube», no «borrar la cuenta»).

**`sync_pull()`**
- Requiere sesión.
- `GET /rest/v1/user_items?select=collection,item_id,data,updated_at,deleted&deleted=eq.false`.
- Devuelve las filas mapeadas a `SyncRow[]` (puede ser `[]`). No devuelve filas con `deleted = true`.

**`sync_push(rows)`**
- Requiere sesión. Si `rows` está vacío, devuelve `null` sin hacer HTTP.
- Valida mínimamente cada fila: `collection` ∈ `{"state","settings"}`, `itemId` no vacío, `updatedAt` ISO 8601 válido; si no, error de operación.
- Construye el array para PostgREST inyectando `user_id` (de la sesión) y `device_id` (del dispositivo); el cliente no los envía. Fuerza `deleted: false` en fase 1 (aunque la fila traiga `true`).
- `POST /rest/v1/user_items?on_conflict=user_id,collection,item_id` (ver endpoint). Cualquier 2xx es éxito; devuelve `null`.

**`account_link_start()`**
- No requiere sesión. Llama a la Edge Function `device-link` con `{ action: "create" }` y devuelve `{ code, expiresAt }` (`code` con formato `XXXXX-XXXXX`). Valida que el código no venga vacío y que `expiresAt` sea un instante ISO válido.

**`account_link_poll(code)`**
- No requiere sesión. Llama a `{ action: "poll", token: <código> }`.
- `pending` → `{ status: "pending" }`; `expired` (o cualquier otro estado desconocido) → `{ status: "expired" }`.
- `session` → parsea el objeto `session` como el mismo `TokenPayload` del login, construye la sesión, **persiste `account-session.json`** y devuelve `{ status: "session", user }`. El canje es de un solo uso: una segunda consulta devuelve `expired`.

**`account_link_approve(code)`**
- Requiere sesión (`"No hay ninguna sesión iniciada."` si no la hay).
- Normaliza el código (10 caracteres del alfabeto, sin guiones ni espacios) y llama a `{ action: "approve", token }` con el Bearer del usuario.
- `approved` → `null`. `expired` (código inexistente, caducado o ya usado) → `"El código ha caducado o ya se usó. Genera uno nuevo en el otro dispositivo."`. Código mal formado en cliente → `"El código no es válido. Revísalo e inténtalo de nuevo."` (sin llamada de red).

### Unidades de sincronización

El estado local se descompone en filas independientes identificadas por `(collection, itemId)`:

| `collection` | `itemId` | `data` | Unidades |
| --- | --- | --- | --- |
| `"state"` | Clave de nivel superior de `AppStateData` | Valor de esa clave | `startingCash`, `cash`, `positions`, `orders`, `fills`, `watchlist`, `equityHistory`, `dayHistory` |
| `"settings"` | Clave de `AppStateData.settings` | Valor de esa clave | **Todas** las claves de `state.settings` **excepto** `lastSymbol`, `lastRange`, `lastInterval` |

Reglas:

- `version` (raíz de `AppStateData`) **no se sincroniza**; es local.
- `lastSymbol`, `lastRange` y `lastInterval` son preferencias por dispositivo: nunca se suben ni se aplican desde la nube.
- Para `settings` la regla es **genérica**: cualquier clave presente en `state.settings` excepto las tres excluidas es una unidad, aunque se añadan claves nuevas en el futuro. No hay lista blanca que mantener. Claves actuales (referencia, `src/lib/types.ts`): `chartPrefs`, `chartDrawings`, `indicators`, `scripts`, `appearance`, `chartDisplay`, `compareSymbols`, `alerts`, `alertLog`, `alertChannels`, `notes`, `theses`, `ledgerAccounts`, `ledgerEntries`, `ledgerSettings`, `layouts`, `activeLayoutId`, `savedScreens`, `watchlistView`, `heatmapPeriod`, `heatmapWeight`, `watchLists`, `activeWatchListId`, `indicatorTemplates`, `drawingTools`, `stripSymbols`.
- Los arrays y mapas grandes viajan **como una sola unidad cada uno** (`settings.scripts`, `settings.indicators`, `settings.indicatorTemplates`, `settings.chartDrawings`, `settings.alerts`, `settings.ledgerEntries`, `settings.notes`, etc.). No hay mezcla interna: si cambia una unidad, se sustituye entera.
- `data` es el valor JSON tal cual (número, string, booleano, array, objeto o `null`). Rust lo transporta opaco.
- El frontend debe aplicar los datos de nube con las mismas precauciones que al cargar `userdata.json` (saneado/normalización existente) para que un dato raro no rompa la app.

### Flujo de sincronización (last-write-wins por unidad)

La nube **no** guarda el estado completo como un único blob: cada unidad es una fila con su `updated_at`. El conflicto se resuelve por unidad comparando instantes UTC (last-write-wins).

**Metadatos locales.** El frontend mantiene por unidad un `updatedAt` local (clave lógica `collection:itemId`, p. ej. `"state:cash"` o `"settings:scripts"`). Se actualiza a la hora actual (`new Date().toISOString()`) cuando esa unidad cambia en local, y se persiste en el dispositivo (no se sincroniza como fila; p. ej. `localStorage` o un archivo local fuera de `userdata.json`). Al aplicar una unidad desde la nube, su `updatedAt` local se fija **exactamente** al `updatedAt` de la fila de nube (no a la hora actual).

**Algoritmo de una sincronización:**

1. `cloud = invoke("sync_pull")`. Indexar por `collection:itemId`.
2. Reunir las unidades locales: las 8 claves de `state` y todas las claves de `state.settings` excepto las tres excluidas.
3. Para cada unidad local:
   - **No existe fila en la nube** → entra en la lista de subida con su `updatedAt` local. Si la unidad nunca tuvo marca (p. ej. estado anterior a las cuentas), se toma la hora actual como marca y se persiste.
   - **Fila en la nube más nueva** (`cloud.updatedAt > local.updatedAt`, o la unidad no tenía marca) → se aplica `data` de la nube al estado local y se fija `local.updatedAt = cloud.updatedAt`.
   - **Unidad local más nueva** (`local.updatedAt > cloud.updatedAt`) → entra en la lista de subida con su `updatedAt` local.
   - **Mismo instante** → ya están sincronizadas; no se hace nada.
4. Filas de la nube cuya unidad no existe en local (p. ej. un ajuste nuevo) → se aplican al estado local y se fija su `updatedAt` al de la nube.
5. Aplicar los cambios en memoria en una sola actualización de estado y guardar `userdata.json` como siempre (sin marcar esas unidades como modificadas localmente). Persistir los `updatedAt` locales.
6. Si la lista de subida no está vacía, `invoke("sync_push", { rows })` en una sola llamada (cada fila con `collection`, `itemId`, `data`, `updatedAt`, `deleted: false`).
7. Si la nube está vacía (`sync_pull` devuelve `[]`), el paso 3 sube todas las unidades locales.

Notas de implementación para el frontend:

- Las fechas se comparan como instantes (`Date.parse`), no como cadenas. Al enviar se usa siempre ISO UTC (`toISOString()`). El `updated_at` que devuelve PostgREST es ISO 8601 con zona (`+00:00`); es válido para comparar y para aplicar.
- `deleted: true` se ignora en fase 1 (reservado para el futuro); `sync_pull` solo trae `deleted=eq.false` y `sync_push` fuerza `false`.
- Detectar cambios por unidad comparando la clave anterior y la nueva (o marcando explícitamente las claves tocadas): cambiar `cash` y `positions` marca `state:cash` y `state:positions`, no todas.
- Evitar sincronizaciones concurrentes (una en curso cada vez). Si el usuario edita mientras se sincroniza, marcar la unidad como sucia con hora nueva para que la siguiente pasada la suba.
- Momentos sugeridos para sincronizar: al iniciar sesión, al arrancar la app si hay sesión, y con retardo (debounce) tras cambios locales o con un botón «Sincronizar ahora». Un fallo de red no debe perder cambios: quedan en local y se reintentan en la siguiente pasada.
- Limitación conocida: el LWW usa el reloj de cada dispositivo; un reloj adelantado puede hacer ganar una edición antigua. Es aceptable en fase 1.

---

## 5. Endpoints REST de Supabase

Base: `{SUPABASE_URL}` = `url` de la configuración, sin barra final.

**Cabeceras comunes:**

| Cabecera | Cuándo | Valor |
| --- | --- | --- |
| `apikey` | Siempre | `<anonKey>` |
| `Authorization` | Llamadas con sesión | `Bearer <access_token>` |
| `Authorization` | Registro y login (sin sesión) | `Bearer <anonKey>` (o se omite; GoTrue acepta solo `apikey`) |
| `Content-Type` | Peticiones con cuerpo JSON | `application/json` |
| `Prefer` | Upserts/inserts de PostgREST | `resolution=merge-duplicates,return=minimal` |

- Cualquier 2xx es éxito. Con `return=minimal`, la respuesta suele tener cuerpo vacío: no intentar parsearlo.
- Los errores de Supabase son JSON. Auth suele usar `{ "code", "error_code", "msg" }` o `{ "error", "error_description" }`; PostgREST usa `{ "code", "message", "details", "hint" }`. Para mapear mensajes, buscar de forma insensible a mayúsculas en `error_code`, `msg`, `message`, `error_description`, `error`, `details` (ver tabla de errores).

### Registro (sign up)

```http
POST {SUPABASE_URL}/auth/v1/signup
apikey: <anonKey>
Content-Type: application/json

{ "email": "ana@example.com", "password": "secreto123", "data": { "username": "ana" } }
```

- Respuesta 200 **con sesión**: incluye `access_token`, `refresh_token`, `expires_in`, `expires_at` y `user`. → Sesión iniciada; continuar con el upsert del perfil.
- Respuesta 200 **sin sesión** (confirmación pendiente): solo `user` (puede traer `"session": null`), sin `access_token`. → Devolver `{ state: "confirmation_required", email }`.
- `user` contiene `id`, `email`, `user_metadata` (con `username`), `created_at`.

**Upsert del perfil (solo si hay sesión):** se hace por si el trigger no creó la fila. El trigger ya la crea al insertar en `auth.users`; este upsert la deja igual o la crea si faltaba.

```http
POST {SUPABASE_URL}/rest/v1/profiles?on_conflict=id
apikey: <anonKey>
Authorization: Bearer <access_token>
Content-Type: application/json
Prefer: resolution=merge-duplicates,return=minimal

{ "id": "<user.id>", "username": "ana", "display_name": "ana" }
```

- `username`: el username recortado y en minúsculas (mismas reglas que el trigger: `[a-z0-9_.-]`, 3–24). `display_name`: el mismo valor.
- Éxito: 201/204 con cuerpo vacío.
- Si el username ya está ocupado, Postgres devuelve conflicto (`409`/`422`, `code: "23505"`, restricción `profiles_username_lower_key`) → mensaje «Ese nombre de usuario ya está en uso.» y no se persiste la sesión. (Si el trigger ya había asignado un sufijo como `ana2`, el upsert con `ana` choca igualmente y se informa de ese error.)

### Login

```http
POST {SUPABASE_URL}/auth/v1/token?grant_type=password
apikey: <anonKey>
Content-Type: application/json

{ "email": "ana@example.com", "password": "secreto123" }
```

Respuesta 200:

```json
{
  "access_token": "eyJ...",
  "token_type": "bearer",
  "expires_in": 3600,
  "expires_at": 1797728500,
  "refresh_token": "v1...",
  "user": {
    "id": "uuid",
    "email": "ana@example.com",
    "user_metadata": { "username": "ana" },
    "created_at": "2026-12-20T10:00:00.000Z"
  }
}
```

- `expires_at` está en segundos Unix. Si faltara, calcular `ahora + expires_in`.
- Guardar `account-session.json` y devolver `AccountUser` (`id`, `email`, `username` de `user_metadata.username` o `null`, `createdAt` de `created_at` o `null`).

### Refresh (renovar tokens)

```http
POST {SUPABASE_URL}/auth/v1/token?grant_type=refresh_token
apikey: <anonKey>
Content-Type: application/json

{ "refresh_token": "<refresh_token>" }
```

- Respuesta 200 con el mismo formato que el login: nuevos `access_token`, `refresh_token`, `expires_in`, `expires_at` y `user`. Reemplazar **ambos** tokens, la caducidad y la instantánea de usuario en `account-session.json`.
- Si responde 400 con `invalid_grant` (o 401): borrar `account-session.json` y la sesión en memoria, y devolver `"Tu sesión ha caducado. Vuelve a iniciar sesión."`.
- Si falla por red (sin respuesta HTTP): **no** borrar la sesión; devolver `"Sin conexión con el servidor de cuentas. Inténtalo de nuevo."`.

### Logout

```http
POST {SUPABASE_URL}/auth/v1/logout
apikey: <anonKey>
Authorization: Bearer <access_token>
```

- Sin cuerpo. Respuesta esperada 204.
- Mejor esfuerzo: ignorar errores, códigos y timeouts. Siempre borrar la sesión local después.

### Usuario actual

```http
GET {SUPABASE_URL}/auth/v1/user
apikey: <anonKey>
Authorization: Bearer <access_token>
```

- Respuesta 200 con el objeto `user` (`id`, `email`, `user_metadata.username`, `created_at`).
- Sirve para validar/actualizar la sesión (p. ej. refrescar la instantánea de `AccountUser` en `account-session.json`). En 401 se aplica la regla de renovación.
- `account_status()` **no** llama a este endpoint (debe funcionar sin red).

### Pull (descargar unidades)

```http
GET {SUPABASE_URL}/rest/v1/user_items?select=collection,item_id,data,updated_at,deleted&deleted=eq.false
apikey: <anonKey>
Authorization: Bearer <access_token>
```

Respuesta 200 (array; `[]` si no hay filas):

```json
[
  {
    "collection": "state",
    "item_id": "cash",
    "data": 100000,
    "updated_at": "2026-12-20T12:00:00.000Z",
    "deleted": false
  }
]
```

- RLS filtra automáticamente por `auth.uid()`; no hace falta (ni se envía) filtro por `user_id`.
- `deleted=eq.false` excluye las filas borradas. Mapear a `SyncRow`: `itemId = item_id`, `updatedAt = updated_at`, `deleted = deleted`, `data` tal cual.

### Push (subir unidades / upsert)

```http
POST {SUPABASE_URL}/rest/v1/user_items?on_conflict=user_id,collection,item_id
apikey: <anonKey>
Authorization: Bearer <access_token>
Content-Type: application/json
Prefer: resolution=merge-duplicates,return=minimal

[
  {
    "user_id": "<uid de la sesión>",
    "collection": "state",
    "item_id": "cash",
    "data": 100000,
    "updated_at": "2026-12-20T12:00:00.000Z",
    "device_id": "<id del dispositivo>",
    "deleted": false
  }
]
```

- Cuerpo = array de filas. Rust inyecta `user_id` (de la sesión) y `device_id`; el cliente **no** los envía.
- `updated_at` es el `updatedAt` ISO UTC de la fila; `deleted` se envía siempre `false` en fase 1.
- `server_updated_at` no se envía: lo fija el trigger del servidor.
- Respuesta 201 Created con cuerpo vacío (`return=minimal`). Cualquier 2xx es éxito.

### Borrar datos en la nube

```http
DELETE {SUPABASE_URL}/rest/v1/user_items?user_id=eq.<uid>
apikey: <anonKey>
Authorization: Bearer <access_token>
```

- Respuesta 204 No Content.
- RLS restringe igualmente a las filas propias. No borra `auth.users` ni `public.profiles` (el perfil se elimina en cascada solo si se borra la cuenta de Auth desde administración).

### Regla de renovación en 401

Para cualquier llamada autenticada (REST o `GET /auth/v1/user`):

1. Si la respuesta es **401**, llamar **una vez** a refresh (`grant_type=refresh_token`), guardar los tokens nuevos en `account-session.json` y repetir la petición original **una sola vez** con el nuevo `access_token`.
2. Si el refresh falla con 400 `invalid_grant` (o 401): borrar la sesión local y devolver `"Tu sesión ha caducado. Vuelve a iniciar sesión."`.
3. Si el refresh falla por red: mantener la sesión y devolver `"Sin conexión con el servidor de cuentas. Inténtalo de nuevo."`.
4. Si la petición repetida vuelve a dar 401: tratar como sesión caducada (borrar sesión y devolver el mensaje de sesión caducada).
5. El logout no renueva ni reintenta. No se reintenta más de una vez por petición.

### Mapeo de errores a mensajes en español

Rust devuelve siempre un string en español listo para mostrar; nunca el texto crudo en inglés de Supabase. Emparejar de forma insensible a mayúsculas en los campos de error de la respuesta:

| Causa / texto de Supabase | Mensaje al usuario |
| --- | --- |
| `Invalid login credentials` / `invalid_credentials` | Correo o contraseña incorrectos. |
| `Email not confirmed` / `email_not_confirmed` | Confirma tu correo antes de iniciar sesión. |
| `User already registered` / `already been registered` / `user_already_exists` | Ya existe una cuenta con ese correo. |
| Usuario duplicado en perfiles: `code: "23505"` / `profiles_username_lower_key` / `duplicate key ... profiles` | Ese nombre de usuario ya está en uso. |
| Contraseña corta (menos de 6): validación de cliente o `weak_password` / `Password should be at least 6 characters` | La contraseña debe tener al menos 6 caracteres. |
| Fallo de red, DNS, TLS o timeout (sin respuesta HTTP) | Sin conexión con el servidor de cuentas. Inténtalo de nuevo. |
| Sesión caducada (refresh con `invalid_grant`, tokens ausentes o 401 tras reintento) | Tu sesión ha caducado. Vuelve a iniciar sesión. |
| Cuentas sin configurar (`url` o `anonKey` vacíos) | Las cuentas en la nube no están configuradas. |
| Comando que requiere sesión sin sesión | No hay ninguna sesión iniciada. |
| Correo con formato inválido | Introduce un correo electrónico válido. |
| Username inválido | El nombre de usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, puntos, guiones y guiones bajos. |
| Código de vinculación mal formado (validación de cliente) | El código no es válido. Revísalo e inténtalo de nuevo. |
| Código de vinculación inexistente, caducado o ya usado (`approve`/`poll` responden `expired`) | El código ha caducado o ya se usó. Genera uno nuevo en el otro dispositivo. |
| Código de recuperación mal formado (validación de cliente: 6 a 10 dígitos) o incorrecto/caducado (`verify` recovery 400/401/403) | El código no es válido o ha caducado. Pide uno nuevo. |
| Límite de envío de correos (`over_email_send_rate_limit`, `over_request_rate_limit`, 429) | Demasiados intentos seguidos. Espera unos minutos y vuelve a probar. |
| Contraseña nueva igual a la actual (`same_password`, 422) | La contraseña nueva no puede ser igual a la actual. Escribe una diferente. |
| Cualquier otro error (incluidos 5xx) | No se pudo completar la operación con la cuenta. Inténtalo de nuevo. |

### Validaciones de cliente antes de llamar

Se aplican en el formulario (frontend) y se repiten en Rust antes de hacer HTTP (defensa en profundidad). Si fallan, no se hace ninguna llamada de red.

| Campo | Regla | Mensaje |
| --- | --- | --- |
| `email` | Tras `trim()`: formato básico `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` | Introduce un correo electrónico válido. |
| `password` / `newPassword` | Al menos 6 caracteres (sin recortar) | La contraseña debe tener al menos 6 caracteres. |
| `code` (recuperación) | Tras quitar espacios y guiones: exactamente 6 dígitos ASCII | Escribe el código de 6 dígitos que te llegó por correo. |
| `username` (solo registro) | Tras `trim()`: `/^[a-zA-Z0-9_.-]{3,24}$/`; después se pasa a minúsculas para enviar (equivale a `/^[a-z0-9_.-]{3,24}$/`) | El nombre de usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, puntos, guiones y guiones bajos. |

- Se acepta el username con mayúsculas, pero se envía en minúsculas; el trigger de Supabase también lo normaliza.
- En login basta con validar el formato del correo y que la contraseña no esté vacía (la longitud mínima se exige al registrarse).
- La disponibilidad del username la garantiza el índice único de `profiles`: RLS no permite consultar perfiles ajenos, así que el duplicado se detecta al registrar (mensaje «Ese nombre de usuario ya está en uso.»).

---

## 6. Alcance fase 1 y limitaciones

- **Sin login social:** no hay Google ni Apple (solo correo + contraseña).
- **Recuperación de contraseña:** código de 6 a 10 dígitos por correo con Supabase Auth (sin deep links). Necesita SMTP propio y la plantilla «Reset Password» con `{{ .Token }}` (ver sección 2); sin eso solo se puede cambiar desde la cuenta abierta o desde el panel de Supabase. «Cambiar contraseña» con sesión abierta no pide la contraseña anterior.
- **Sin compartir indicadores/scripts públicamente:** la biblioteca compartida queda para fase 2.
- **No se borra la cuenta de Auth desde el cliente:** `account_delete_cloud_data` solo borra las filas de `user_items`; la cuenta y su perfil permanecen. Para eliminar la cuenta por completo hay que hacerlo desde el panel de Supabase (o con una futura Edge Function con `service_role`).
- **`--mcp` y el puente local no existen en Android:** son solo de escritorio.
- **`deleted = true` se ignora en fase 1:** el borrado lógico queda reservado para el futuro.
- **Preferencias por dispositivo:** `settings.lastSymbol`, `settings.lastRange` y `settings.lastInterval` no se sincronizan; `version` y `device_id` tampoco.
- **Sincronización solo con backend Tauri:** en el modo demo/navegador (`npm run dev` sin Rust) no hay cuentas; `configured` es `false`.
- **LWW por unidad completa:** no hay fusión dentro de arrays/mapas (si cambia un script, se sincroniza toda la lista `scripts`). Se usa el reloj del dispositivo.
- **Sin tiempo real:** no hay WebSocket ni push; la sincronización se lanza desde la app (al iniciar sesión/arrancar y tras cambios o a petición del usuario).
- **Un solo `userdata.json` local:** no está separado por cuenta. En un mismo dispositivo, cambiar de cuenta mezcla el estado local y la nube según LWW; cerrar sesión no borra los datos locales y borrar la nube no borra `userdata.json` (la siguiente sincronización vuelve a subir lo local).
- **Vinculación por QR:** requiere conexión a internet; el código caduca a los 120 s y es de un solo uso. El dispositivo que aprueba necesita sesión iniciada y cámara (o el código escrito a mano). Solo vincula a la cuenta que aprueba: no sirve para crear cuentas nuevas.
- **Perfil:** RLS solo permite ver el propio perfil; no hay lista pública de usuarios ni comprobación de disponibilidad de username antes de registrar.

---

## 7. Comandos rápidos de prueba con `curl`

Variables de ejemplo (bash/WSL/Git Bash; en PowerShell usa `curl.exe` y `$env:SUPABASE_URL`, `$env:ANON_KEY`, `$env:TOKEN`):

```bash
export SUPABASE_URL="https://<ref>.supabase.co"
export ANON_KEY="<anon o publishable key>"
```

**1) Registro** (con «Confirm email» desactivado devuelve `access_token`; activado devuelve solo `user`):

```bash
curl -sS -X POST "$SUPABASE_URL/auth/v1/signup" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@example.com","password":"secreto123","data":{"username":"demo"}}'
```

**2) Login** (copia `access_token`, `refresh_token` y `user.id` de la respuesta):

```bash
curl -sS -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@example.com","password":"secreto123"}'

export TOKEN="<access_token>"
export REFRESH="<refresh_token>"
export UID="<user.id>"
```

**3) Usuario actual:**

```bash
curl -sS "$SUPABASE_URL/auth/v1/user" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN"
```

**4) Refresh:**

```bash
curl -sS -X POST "$SUPABASE_URL/auth/v1/token?grant_type=refresh_token" \
  -H "apikey: $ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"refresh_token\":\"$REFRESH\"}"
```

**5) Subir una unidad (push / upsert):**

```bash
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/user_items?on_conflict=user_id,collection,item_id" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Prefer: resolution=merge-duplicates,return=minimal" \
  -d "[{\"user_id\":\"$UID\",\"collection\":\"state\",\"item_id\":\"cash\",\"data\":100000,\"updated_at\":\"2026-12-20T12:00:00.000Z\",\"device_id\":\"curl-test\",\"deleted\":false}]"
```

**6) Descargar unidades (pull):**

```bash
curl -sS "$SUPABASE_URL/rest/v1/user_items?select=collection,item_id,data,updated_at,deleted&deleted=eq.false" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN"
```

**7) Perfil propio:**

```bash
curl -sS "$SUPABASE_URL/rest/v1/profiles?select=id,username,display_name,created_at,updated_at&id=eq.$UID" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN"
```

**8) Borrar datos en la nube:**

```bash
curl -sS -i -X DELETE "$SUPABASE_URL/rest/v1/user_items?user_id=eq.$UID" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN"
```

**9) Logout:**

```bash
curl -sS -i -X POST "$SUPABASE_URL/auth/v1/logout" \
  -H "apikey: $ANON_KEY" \
  -H "Authorization: Bearer $TOKEN"
```

Notas:

- Las URLs con `&` deben ir entre comillas (como arriba).
- Para ver el código HTTP, `-i` o `-w "\n%{http_code}\n"`. Con `-sS` solo se muestra el cuerpo/errores de `curl`.
- Comprobación rápida tras el push: el pull (paso 6) debe devolver `cash` con `updated_at` igual al enviado y `deleted: false`; en la tabla `user_items` el `server_updated_at` lo habrá puesto el trigger.
- Un `401` en `/rest/v1/*` suele indicar `apikey` ausente o token caducado; un `403`/`401` en RLS con sesión válida indica que el `user_id` no coincide con el usuario del token.

---

## 8. Vinculación de dispositivos por QR (inicio de sesión sin contraseña)

Estilo WhatsApp Web: el dispositivo **sin** sesión muestra un QR (y un código de 10 caracteres debajo) y el dispositivo que **ya tiene** sesión lo escanea con la cámara —o escribe el código— y aprueba. El dispositivo nuevo entra sin teclear la contraseña. Funciona en los dos sentidos: Windows → Android y Android → Windows.

**Dirección inversa (recomendada si el PC ya tiene sesión y el móvil no):** el dispositivo **con** sesión abre Cuenta y sincronización → **Mostrar QR para entrar en el móvil**, y el dispositivo **sin** sesión abre **Escanear QR del PC** (o escribe el código) y entra al instante. En esta dirección no hay confirmación aparte en el móvil ni cambios en Supabase: el PC llama a `account_link_start` y aprueba su propio código con su sesión (`account_link_approve`), muestra el QR, y el móvil lo canjea con `account_link_poll`, que devuelve la sesión nueva. La sesión del PC no cambia. El QR caduca a los 120 s y es de un solo uso: quien vea el QR en pantalla durante ese tiempo puede canjearlo, igual que en WhatsApp Web, así que no lo compartas. Si el código escaneado es de un dispositivo sin sesión (flujo anterior), `poll` responde `pending` y la app lo explica.

### Flujo

1. **Dispositivo nuevo (sin sesión):** Cuenta y sincronización → **Iniciar sesión con QR desde otro dispositivo**. La app llama a `account_link_start` y muestra: QR (el texto del QR es el propio código `XXXXX-XXXXX`), el código en texto, y «Esperando aprobación · caduca en m:ss». Consulta el estado con `account_link_poll` a los 1,2 s y luego cada 1,5 s. Si caduca (120 s) ofrece **Generar otro código**; en cualquier momento se puede volver atrás con la flecha o `Esc`.
2. **Dispositivo con sesión:** Cuenta y sincronización → **Vincular otro dispositivo**. Se abre la cámara (escáner QR con `jsqr`) y debajo está el campo «o escribe el código». Al leer un QR válido (o pulsar **Continuar** con el código escrito) pasa a la confirmación, que muestra el código y «El otro dispositivo iniciará sesión como <usuario>…». Al pulsar **Vincular dispositivo** llama a `account_link_approve`.
3. La Edge Function marca el código como aprobado. En la siguiente consulta (`poll`), el dispositivo nuevo recibe una **sesión nueva de verdad** (access + refresh token del usuario que aprobó), la guarda en `account-session.json` y entra; la sincronización inicial se lanza sola como con cualquier inicio de sesión. Si el usuario aprobador cerró sesión o esta caducó antes de pulsar, `approve` responde 401 y la UI muestra el error.

### Seguridad

- Código de 10 caracteres (32^10 ≈ 2^50 combinaciones) del alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (sin `0/O` ni `1/I/L`), generado con aleatoriedad sin sesgo en la Edge Function.
- En `public.device_links` solo se guarda el **hash SHA-256** (`wata-device-link:<código>`); el código en claro solo viaja en la respuesta de `create` al dispositivo que lo muestra.
- Caduca a los **120 s** y es de **un solo uso**: `approve` exige `status = 'pending'` y `expires_at > now()`; `poll` reclama el código con un PATCH condicional (`status=eq.approved`) y devuelve la sesión una única vez. Las filas de más de 24 h se borran al crear códigos nuevos.
- La tabla tiene RLS activo **sin políticas** y permisos revocados a `public`, `anon` y `authenticated`: solo `service_role` (la Edge Function) puede leerla o escribirla.
- `approve` verifica el JWT del usuario contra `GET /auth/v1/user` antes de aprobar; sin Bearer válido responde 401. La función se despliega con `verify_jwt = false` porque `create` y `poll` son sin sesión (el dispositivo nuevo aún no tiene token); la autorización de `approve` la hace la propia función.
- La clave secreta (`service_role`/`sb_secret_…`) solo existe como variable de entorno de la Edge Function: nunca está en la app, en `supabase.json` ni en el repo.

### Edge Function `device-link` (`supabase/functions/device-link/index.ts`)

`POST {SUPABASE_URL}/functions/v1/device-link` con `apikey: <anonKey>`, `Content-Type: application/json` y cuerpo `{ "action": "create" | "poll" | "approve", "token"?: "<código>" }`:

| Acción | Auth | Cuerpo | Respuesta |
| --- | --- | --- | --- |
| `create` | No | `{ "action": "create" }` | `{ "status": "pending", "code": "ABCDE-FGHJK", "expiresAt": "…Z" }` |
| `poll` | No | `{ "action": "poll", "token": "ABCDE-FGHJK" }` | `{ "status": "pending" }`, `{ "status": "expired" }` o `{ "status": "session", "session": { "access_token", "refresh_token", "expires_in", "expires_at", "user" } }` |
| `approve` | `Authorization: Bearer <access_token>` | `{ "action": "approve", "token": "ABCDE-FGHJK" }` | `{ "status": "approved" }` o `{ "status": "expired" }`; 401 `{ "error": "unauthorized" }` sin token válido |

`poll` crea la sesión con la Admin API: `GET /auth/v1/admin/users/{id}` → `POST /auth/v1/admin/generate_link { type: "magiclink", email }` → `POST /auth/v1/verify { type: "magiclink", token_hash }` (con la clave pública), y devuelve los tokens resultantes. El dispositivo nuevo los guarda tal cual: el flujo es el mismo que un login normal.

Prueba rápida con `curl` (variables de la sección 7; `$TOKEN` del login):

```bash
# 1) crear (imprime code)
curl -sS -X POST "$SUPABASE_URL/functions/v1/device-link" -H "apikey: $ANON_KEY" -H "Content-Type: application/json" -d '{"action":"create"}'
# 2) aprobar con la sesión del dispositivo que ya tiene cuenta
export CODE="ABCDE-FGHJK"
curl -sS -X POST "$SUPABASE_URL/functions/v1/device-link" -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "{\"action\":\"approve\",\"token\":\"$CODE\"}"
# 3) canjear (una sola vez; devuelve status session con los tokens)
curl -sS -X POST "$SUPABASE_URL/functions/v1/device-link" -H "apikey: $ANON_KEY" -H "Content-Type: application/json" -d "{\"action\":\"poll\",\"token\":\"$CODE\"}"
```

### Cámara y permisos

- **Windows (WebView2):** `src-tauri/src/lib.rs` registra `on_permission_request` en el `Builder` de Tauri y concede `Camera` solo si la página es la propia app (`tauri.localhost` o `localhost` en desarrollo); así no aparece el aviso de permiso de WebView2. Si no hay webcam o el sistema lo deniega, `getUserMedia` falla y la UI muestra «No se pudo abrir la cámara. Escribe el código de abajo.» (o «No hay permiso para usar la cámara…»), con el campo de código siempre disponible. Si la cámara tarda en abrir, a los 4 s aparece «Esperando permiso de cámara… Si no aparece, escribe el código de abajo.».
- **Android:** `AndroidManifest.xml` declara `android.permission.CAMERA` y `uses-feature android.hardware.camera.any required="false"`. En Android el manejador de Tauri devuelve `Default` para que wry pida el permiso nativo de cámara en tiempo de ejecución (su `RustWebChromeClient` concede `RESOURCE_VIDEO_CAPTURE` tras la respuesta del usuario).
- El escáner usa `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })`, dibuja un fotograma cada ~180 ms en un canvas (máx. 640 px de ancho) y lo pasa a `jsQR` (`inversionAttempts: "dontInvert"`). Acepta el código con o sin guiones y con espacios (se normaliza a 10 caracteres del alfabeto) y lo lleva a la confirmación; si el QR no contiene un código válido, lo ignora y sigue escaneando.
- El QR se genera en el cliente con `qrcode-generator` en un SVG nítido (`QrSvg.tsx`, `role="img"`, `aria-label="Código QR"`), sin imágenes externas.
- El visor de cámara está extraído en `src/components/QrScanner.tsx` y lo comparten «Vincular otro dispositivo» (`DeviceLinkApprove`) y «Escanear QR del PC» (`DeviceLinkScan`).
