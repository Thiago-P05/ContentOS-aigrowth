# CLAUDE.md

## Proyecto

Content OS Local es un dashboard privado para una sola marca. Analiza Reels de Instagram publicados desde el 1 de diciembre de 2025, guarda metricas en Supabase y genera insights con Gemini.

## Stack

- Next.js App Router
- TypeScript estricto
- Tailwind CSS
- Supabase + pgvector
- Gemini API
- Instagram Graph API

## Convenciones

- Mantener toda la logica de integracion en `src/lib`
- Las rutas API no deben duplicar logica de dominio; llaman al repositorio o al pipeline
- El dashboard debe degradar con gracia cuando falten variables de entorno o una API no entregue transcript o media
- No usar claves en el cliente; todo acceso sensible se ejecuta del lado servidor

## Modulos principales

- `src/app/page.tsx`: overview
- `src/app/content/page.tsx`: biblioteca
- `src/app/content/[id]/page.tsx`: detalle
- `src/lib/clients/*`: conectores e integraciones
- `src/lib/ai/*`: transcripcion, embeddings e insights
- `src/lib/sync/*`: sincronizacion completa

## Notas

- El proyecto vive en esta subcarpeta porque la carpeta raiz del workspace tiene un nombre invalido para `create-next-app` y npm package naming.
