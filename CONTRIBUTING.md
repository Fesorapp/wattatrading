# Cómo contribuir

Gracias por querer mejorar Wattatrading. Esta guía resume lo necesario para trabajar en el proyecto sin romper nada.

## Antes de empezar

- Lee [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para entender capas y flujos, y [ROADMAP.md](ROADMAP.md) para ver qué está hecho y qué sigue.
- Requisitos: Node.js 20+, Rust estable y Windows 10/11 con WebView2.

## Puesta en marcha

```bash
npm install
npm run dev          # interfaz en el navegador (modo demo)
npm run app:dev      # app de escritorio (Tauri + Vite)
```

## Comprobaciones antes de abrir un pull request

```bash
npx tsc -b
npm run lint
npm run build
cargo test --manifest-path src-tauri/Cargo.toml   # si tocaste Rust
```

Para el empaquetado de escritorio (en PowerShell):

```powershell
$env:CI = 'false'; npm run app:build
```

Todos los cambios visibles en la interfaz deben probarse también en la app de escritorio o en el navegador; indica en el pull request qué probaste.

## Estilo de código

- **Idioma:** la interfaz y los mensajes de error se escriben en español. Los identificadores del código, en inglés.
- **TypeScript estricto:** evita `any`; los datos que vienen de disco pasan por las funciones `sanitize*` / `normalizeState` antes de usarse.
- **Sin `eval` ni código remoto:** los scripts del visor se interpretan con el analizador de `src/lib/script.ts`.
- **UI:** usa las primitivas de `src/components/ui/` y los iconos de `lucide-react` (nunca emojis como iconos). No uses `alert()` ni controles nativos sin estilizar. Respeta los tokens de color de `src/index.css` y transiciones de 150–200 ms.
- **Rust:** añade pruebas unitarias para la lógica pura (caché, almacenamiento, transformación de datos) en el mismo módulo.
- **Codificación:** edita los archivos con herramientas que preserven UTF-8 (no reescribas archivos desde PowerShell con `Get-Content`/`Set-Content`).

## Commits y ramas

- `main` debe permanecer estable.
- Commits atómicos y con intención clara. Se recomienda el estilo [Conventional Commits](https://www.conventionalcommits.org/es/): `feat:`, `fix:`, `docs:`, `refactor:`, `chore:`.
- Si un cambio afecta a la interfaz, explica en el mensaje qué se ve distinto para el usuario.
- Actualiza `CHANGELOG.md` (sección «No publicado») cuando el cambio sea visible para quien usa la app.

## Reportes

Usa las plantillas de issues del repositorio. Para errores, incluye versión, pasos para reproducir y, si puedes, captura o mensaje de error.

## Licencia

Al contribuir aceptas que tu aportación se publique bajo la licencia **AGPL-3.0-only** del proyecto. Si añades una dependencia o recurso de terceros, actualiza `THIRD-PARTY.txt`.
