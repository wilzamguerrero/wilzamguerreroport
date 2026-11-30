# WilZamGuerrero

Sitio estático precompilado con tema **`wzg-v1`** (datos de Notion + imágenes WebP + commit atómico en GitHub).

## Despliegue en Cloudflare Pages

1. Conecta este repositorio en **Workers & Pages → Create → Pages → Connect to Git**.
2. Como el sitio ya está precompilado, deja el **Build command** vacío y **Build output directory** en `.` (o usa `wrangler.toml` con nombre `wilzamguerreroport`).
3. *(Opcional)* Variables de entorno en Cloudflare Pages:
   - `NOTION_TOKEN` (o `NOTION_PORTFOLIO_KEY`): para reproducir vídeos alojados en Notion (`functions/api/media/[id].ts`).
   - `CONTACT_PAGE_ID` y `NOTION_CONTACT_KEY`: para recibir mensajes y archivos del formulario de contacto.

## Estructura

- `index.html` + `assets/` — Aplicación React compilada (sin dependencias ni build step).
- `site.config.json` — Tema activo, página raíz de Notion y proveedor de hosting.
- `data/snapshot.json` — Snapshot completo de Notion con rutas relativas `./media/*.webp`.
- `media/` — Imágenes optimizadas a WebP.
- `sync-manifest.json` — Manifiesto incremental para sincronizar solo cambios futuros.
