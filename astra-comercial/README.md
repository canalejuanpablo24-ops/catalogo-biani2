# ASTRA Comercial · piloto separado

Worker HTTP + Durable Object SQLite. No cambia GitHub Pages, Google Sheets, el catálogo ni el WhatsApp laboral. No hay envíos masivos, plantillas, conversaciones iniciadas por el sistema, ni escritura a Biani. Las aprobaciones quedan internas.

## Pruebas y verificación

Desde este directorio, con Node 22 o posterior:

```sh
npm ci
npm test
npm run check
```

Para una prueba local de Workers: `npm run dev`. El panel es `/panel`, con usuario `juan`. Configurar una contraseña de piloto (mínimo 24 caracteres) en `.dev.vars`; ese archivo se excluye de Git. No unir esta rama a main: GitHub Pages publica el árbol de producción completo. El Worker se despliega desde este directorio en forma independiente. Nunca pegar tokens o contraseñas en chats, documentos o commits.

## Activación, en este orden

1. Acceder a la cuenta Cloudflare del dueño y confirmar que **Workers sigue en Free**. Ejecutar `npx wrangler whoami`. Crear **un Worker nuevo** con `npm run deploy:pilot` y conservar su URL `workers.dev`. No configurar dominios, rutas con Biani ni actualizaciones del plan. Si existe un Worker con el mismo nombre, detenerse y verificar que es este piloto antes de reemplazarlo.
2. Preparar una app de prueba en Meta Developers con **el número de prueba provisto por Meta**, sin registrar, migrar o desconectar números existentes. Añadir solo un destinatario propio autorizado y nunca un número laboral. Usar la **versión de Graph que muestre el panel de Meta** en `META_GRAPH_VERSION`.
3. Cargar mediante `npx wrangler secret put NOMBRE` los valores `PANEL_PASSWORD`, `META_APP_SECRET`, `META_VERIFY_TOKEN` (secreto aleatorio propio de ≥24 caracteres), `META_WABA_ID`, `META_PHONE_ID`, `META_ACCESS_TOKEN`, `META_GRAPH_VERSION`, `PILOT_NUMBERS` (solo destinatarios de prueba, dígitos internacionales sin +) y `BLOCKED_NUMBERS` (exclusiones). No usar números compartidos con la empresa. Meta debe verificar HTTPS en `/webhook` y suscribirse a `messages`. Usar los identificadores y token de prueba de la **misma** cuenta de prueba.
4. Después del verificado y manteniendo OpenAI apagado, poner `ENABLE_WEBHOOK = "yes"` y `ENABLE_REPLIES = "yes"` en **una configuración local no versionada**, basada en `wrangler.toml`. Desplegar solo esa configuración, no hacer push de credenciales ni incorporar estos cambios a producción. Verificar con un chat entrante de prueba: «precio de [producto]» → «agrega [múltiplo] [código]» → «carrito» → «CONFIRMAR» → abrir panel y aprobar. Sin permiso para responder, no procesar chats ni activar switches para un número real.
5. Solo si Juan acepta previamente gasto y uso de OpenAI: cargar `OPENAI_API_KEY` de un proyecto dedicado; habilitar `ENABLE_OPENAI` y fijar un máximo inicial bajo en `OPENAI_DAILY_CALLS` (1–50, compartido entre audio y texto, por día UTC). El Worker corta llamadas adicionales antes de enviarlas. El límite es de llamadas, no una garantía de facturación ni un tope monetario externo. Mantener alcance de prueba y no habilitar créditos, método de pago, cargos ni upgrade durante la puesta en marcha sin permiso. Probar una nota de voz corta y un pedido libre. Sin OpenAI, funcionan los comandos de texto explícitos; una nota de voz pide texto por escrito.

## Datos y límites

- Importes en centavos de ARS. El asistente no promete stock de depósito, descuentos ni reparto. El catálogo es de solo lectura. El borrador toma precios y mínimos verificados al prepararlo; si cambió el importe desde la consulta, vuelve a pedir confirmación. Al aprobar, vuelve a comprobar precio, mínimo y disponibilidad publicada. El panel no envía una confirmación ni carga pedidos reales.
- La memoria de cada cliente guarda carrito y último borrador por separado. No se conserva audio ni texto tras procesarlos; solo se mantiene la referencia del evento de Meta por un máximo operativo de un día, con limpieza diaria. Carritos, borradores y marcas de atención expiran a los 30 días.
- Meta puede reenviar un webhook. La cola usa su identificador como clave única y no repite automáticamente una respuesta tras un error ambiguo de envío; en ese caso deja una marca para Juan.
- El piloto es intencionalmente por lista permitida; habilitar clientes reales es una operación separada. Para apagar la atención basta desplegar con `ENABLE_WEBHOOK` y `ENABLE_REPLIES` en `no`.
- Proveedores: [Cloudflare Workers Free y Durable Objects SQLite](https://developers.cloudflare.com/workers/platform/pricing/), [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview), [precios de OpenAI API](https://developers.openai.com/api/docs/pricing/).
