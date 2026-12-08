# Despliegue 100 % gratuito de NefroIA (desde el celular)

Pila: **Render** (servicio web gratis, Docker, 512 MB de RAM) + **Neon** (PostgreSQL gratis con pgvector) + **Google Gemini** (clave gratuita de Google AI Studio). Sin S3, sin Redis, sin claves de pago.

> **Privacidad: solo datos de demostración.** En el plan gratuito de la API de Gemini, Google puede usar los textos enviados (prompts, respuestas y los protocolos que se indexan con embeddings) para mejorar sus productos. Por eso esta instalación gratuita es **solo para demo/portafolio con datos ficticios**. **Nunca** escribas ni subas datos reales de pacientes (nombres, cédulas, historias clínicas). Para uso real hay que pasar a un plan de pago de la API (que no usa los datos para entrenar), o a un proveedor/alojamiento con acuerdo de tratamiento de datos.

## Qué se configura automáticamente

| Qué | Cómo |
| --- | --- |
| Modelo del chat y de los títulos | `google/gemini-flash-lite-latest` (rápido y barato). Alternativa en el selector: `google/gemini-flash-latest`, además de `gemini-2.5-flash-lite`, `gemini-2.5-flash` y `gemini-2.5-pro`. |
| Embeddings de protocolos (RAG) | `EMBEDDING_PROVIDER=google`: `gemini-embedding-001` con `outputDimensionality=384` (coincide con la columna `vector(384)`; no hace falta migración). Usa la misma clave de Gemini. |
| Migraciones | `RUN_MIGRATIONS_ON_START=true`: el contenedor migra al arrancar (idempotente, con *advisory lock*). |
| Memoria | La imagen fija `NODE_OPTIONS=--max-old-space-size=384`; el modelo de embeddings local (`@huggingface/transformers`) **no se carga** salvo `EMBEDDING_PROVIDER=local`. |
| Redis / S3 | No se usan: los límites de uso quedan en memoria del proceso, no hay streams reanudables y la subida de adjuntos del chat se desactiva (los protocolos sí se indexan; no se conserva el archivo original). |

## Paso 1. Base de datos en Neon

1. Entra a <https://neon.tech> y crea una cuenta (puedes usar GitHub o Google).
2. **Create project**: nombre `nefroia`, región **AWS US East 1 (N. Virginia)**, Postgres 16 o superior.
3. En el panel del proyecto toca **Connect** y copia la cadena de conexión. Debe verse así:
   `postgresql://usuario:clave@ep-xxxx.us-east-1.aws.neon.tech/neondb?sslmode=require`
   - Usa la cadena **directa** (desactiva «Connection pooling» en el cuadro Connect). Con el *pooler* (`-pooler` en el host) los advisory locks de sesión pueden no funcionar; con un solo servicio no daría problemas, pero la directa es lo más seguro.
   - Guárdala (será `POSTGRES_URL`). Es un secreto: no la pegues en el repositorio ni en chats.
4. pgvector no requiere pasos: la migración `0003` ejecuta `CREATE EXTENSION IF NOT EXISTS vector` de forma protegida y Neon la permite.

## Paso 2. Clave gratuita de Gemini

1. Entra a <https://aistudio.google.com/apikey> con tu cuenta de Google.
2. Toca **Create API key** (en un proyecto nuevo o existente de Google Cloud; no pide tarjeta).
3. Copia la clave (será `GOOGLE_GENERATIVE_AI_API_KEY`).

## Paso 3. Generar el secreto SSO

`NEFROIA_SSO_SECRET` debe tener **al menos 32 caracteres** y ser **idéntico** en NefroIA y en Hoja Diaria Renal.

- Desde el celular: usa el generador de contraseñas de tu gestor (Google Password Manager, Bitwarden...) con 48 caracteres, solo letras y números, y cópialo.
- O en una terminal con OpenSSL: `openssl rand -base64 48`.

Guárdalo en tus notas privadas: lo pegarás dos veces (pasos 4 y 5).

## Paso 4. Desplegar NefroIA en Render (Blueprint)

1. Entra a <https://dashboard.render.com> y crea una cuenta con GitHub. Autoriza el acceso al repositorio **devcarmona18/nefroia**.
2. Toca **New +** → **Blueprint** → elige el repositorio `devcarmona18/nefroia` (rama `main`). Render lee `render.yaml` y propone el servicio web **nefroia** (plan *Free*, Docker).
3. Render te pedirá los valores de los secretos (los marcados `sync: false`). Pégalos:

| Variable | Valor |
| --- | --- |
| `POSTGRES_URL` | La cadena de Neon (paso 1). |
| `GOOGLE_GENERATIVE_AI_API_KEY` | La clave de AI Studio (paso 2). |
| `NEFROIA_SSO_SECRET` | El secreto del paso 3. |

   El resto ya viene en `render.yaml`:

| Variable | Valor |
| --- | --- |
| `AUTH_SECRET` | Generado por Render. |
| `AUTH_URL`, `NEXT_PUBLIC_APP_URL` | `https://nefroia.onrender.com` |
| `AUTH_TRUST_HOST` | `true` |
| `HOJA_DIARIA_ORIGIN` | `https://hoja-diaria-renal.onrender.com` |
| `AI_DEFAULT_MODEL`, `AI_TITLE_MODEL` | `google/gemini-flash-lite-latest` |
| `EMBEDDING_PROVIDER` | `google` |
| `RUN_MIGRATIONS_ON_START` | `true` |

4. Toca **Apply / Deploy Blueprint**. La primera compilación tarda unos minutos.
5. Cuando termine, abre el servicio **nefroia** y mira su URL en la parte superior. **Si no es exactamente `https://nefroia.onrender.com`** (el nombre pudo estar ocupado, p. ej. `nefroia-ab12.onrender.com`): ve a **Environment**, corrige `AUTH_URL` y `NEXT_PUBLIC_APP_URL` con la URL real y guarda (Render redespliega).

## Paso 5. Conectar Hoja Diaria Renal

1. En Render abre el servicio **hoja-diaria-renal** → **Environment**.
2. Agrega:
   - `NEFROIA_URL` = la URL de NefroIA sin barra final (p. ej. `https://nefroia.onrender.com`).
   - `NEFROIA_SSO_SECRET` = **el mismo** secreto del paso 3.
3. Guarda; Render redespliega Hoja Diaria. Detalles del flujo: [`integracion-nefroia.md`](integracion-nefroia.md).

## Paso 6. Verificar

1. Abre `https://TU-URL/ping`: debe responder `pong`. (Si el servicio estaba dormido, la primera respuesta tarda ~1 minuto.)
2. En Render → **Logs** de nefroia busca `Migraciones al día`: confirma que la base de datos quedó migrada. En Neon → **Tables** deben verse las tablas (`User`, `Chat`, `protocol_document`...).
3. Abre la URL principal: entra como invitado o regístrate, escribe «Calcula el URR con urea pre 100 y post 30» y comprueba que Gemini responde y usa la calculadora.
4. Sube un protocolo ficticio en `/protocolos` (indexa con los embeddings de Gemini) y pregunta algo del protocolo.
5. Desde Hoja Diaria Renal abre el módulo NefroIA: debe cargar enmarcado con SSO. Si tu navegador móvil bloquea cookies de terceros, usa «Abrir en pestaña nueva».

## Límites del plan gratuito (a tener en cuenta)

- **Render free**: 512 MB de RAM y CPU compartida; el servicio **se duerme tras unos 15 minutos sin tráfico** y la primera visita despierta el contenedor (~1 minuto). Las horas gratuitas mensuales son limitadas (≈ 750 h). Sin disco persistente: todo lo importante vive en Neon.
- **Neon free**: almacenamiento y cómputo limitados (≈ 0,5 GB por proyecto); el cómputo se suspende tras unos minutos sin uso, así que la primera consulta tras una pausa añade 1-2 s.
- **Gemini free**: límites por minuto y por día **por modelo** (peticiones y tokens), más bajos en los modelos «Pro» (que puede no estar disponible sin facturación). Al superarlos la API devuelve 429: el chat muestra error y los embeddings reintentan solos con espera. Los límites cambian con frecuencia: consúltalos en <https://ai.google.dev/gemini-api/docs/rate-limits> y en el panel de AI Studio. Flash-Lite es el modelo con más margen gratuito, por eso es el predeterminado.
- Sin Redis, los límites de mensajes (`RATE_LIMIT_*`) se cuentan por proceso y se reinician cuando el servicio se duerme.
- Cifras exactas: confirma siempre en los paneles oficiales; este documento no las fija porque cambian.

## Notas técnicas

- **Cambiar de proveedor de embeddings** (p. ej. de `local` a `google`) obliga a **volver a subir los protocolos** (reindexar): cada documento guarda el modelo con el que se indexó y la búsqueda solo compara vectores del mismo modelo. Con `google` el identificador es `google/gemini-embedding-001@384`.
- **Dimensión 384**: se pide con `outputDimensionality: 384` (los vectores se normalizan en L2). Si la API rechazara 384 el código falla con un mensaje claro («respuesta inesperada») en lugar de guardar vectores de otro tamaño; en ese caso habría que migrar la columna `embedding`/`embeddingVec` a otra dimensión y reindexar.
- **Calibración**: el umbral de relevancia (`minRelevantSimilarity = 0.55` en `lib/rag/embeddings/google.ts`) es un valor inicial; ajústalo si las búsquedas devuelven demasiado o muy poco.
- **Migración manual alternativa** (sin `RUN_MIGRATIONS_ON_START`): desde tu PC, `POSTGRES_URL='<cadena de Neon>' pnpm db:migrate`.
- **Memoria**: con `EMBEDDING_PROVIDER=local` el modelo e5 no cabe en 512 MB; no lo uses en Render gratis. Para más RAM sube `NODE_OPTIONS=--max-old-space-size=...` en el servicio.
- **Gemini 3 y herramientas**: los modelos de Gemini 3 devuelven una «firma de pensamiento» en las llamadas a herramientas. El SDK la inserta cuando falta (puede verse un aviso en los logs al reanudar chats guardados); no afecta al resultado.
- **Modelos**: los alias `gemini-flash-lite-latest` y `gemini-flash-latest` apuntan siempre al modelo vigente de Google, de modo que no se retiran. El catálogo está en `lib/ai/models.ts`; ver su historial si Google renombra modelos.
