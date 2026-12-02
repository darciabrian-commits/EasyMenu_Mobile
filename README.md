# EasyMenu Mobile

Aplicación Expo para que clientes consulten el menú, creen pedidos sin iniciar sesión, consulten su estado por código corto y cancelen pedidos que sigan pendientes de pago. La administración, caja, cocina, reembolsos y reservaciones corresponden a EasyMenu Web.

## Arquitectura

La navegación activa de `App.js` es cliente únicamente: bienvenida, menú, carrito, confirmación, seguimiento e historial local. Las pantallas administrativas permanecen en el repositorio, desconectadas de esta navegación. No se debe incorporar a Mobile la clave de servicio de Reservas.

La consulta pública por código conserva el código, estado, nombre de producto, cantidad, precios, subtotales y total. Oculta IDs internos, cliente/mesa, notas y metadatos administrativos; `detalles[].id` y `detalles[].productoId` son `null`. Mobile representa los artículos sin depender de esos identificadores y usa el código corto para seguimiento.

## Contrato público y preparación de integración

Las operaciones públicas que usa el cliente son:

- `GET /api/productos`: cargar el menú; Mobile muestra productos activos y disponibles.
- `POST /api/pedidos`: crear pedido sin autenticación. Envía `clienteOMesa` e `items`; el servidor calcula precios y total. Mobile envía `Idempotency-Key` con UUID v4.
- `GET /api/pedidos/codigo/{codigoCorto}`: seguimiento por código corto, no por ID interno.
- `PATCH /api/pedidos/codigo/{codigoCorto}/cancelar`: cancelar por código solo si continúa `PENDIENTE_PAGO`; una aceptación responde `204` y Mobile vuelve a consultar el estado.

El backend admite códigos históricos de 6 caracteres hexadecimales y códigos actuales de 10 caracteres con el alfabeto `[0-9A-HJKMNP-TV-Z]`. Las consultas públicas pueden entregar ID y `clienteOMesa` como `null`; el código corto es la referencia de Mobile.

### Pruebas manuales en Android

Realiza estas verificaciones contra una API de pruebas, nunca contra producción:

1. Abrir la app y comprobar carga, búsqueda, filtros de categoría, disponibilidad y reintento de carga del menú.
2. Agregar productos, modificar cantidades, eliminar y comprobar el bloqueo de un carrito inválido antes de continuar.
3. Enviar un pedido válido y confirmar que el servidor devuelve un código corto y calcula el total.
4. En un entorno controlado, interrumpir la respuesta después del envío, cerrar y reabrir la app, y verificar que el intento recuperado usa la misma clave/payload y no crea un segundo intento.
5. Simular timeout, desconexión, `409` y `429` con Retry-After; confirmar que el pedido queda pendiente de verificación y no se envía automáticamente con otra clave.
6. Consultar un pedido con código válido y comprobar actualización del estado y del historial local.
7. Cancelar un pedido de prueba que aún esté `PENDIENTE_PAGO`; comprobar la consulta posterior. Verificar que un `404` provoca reconsulta y que otros estados no permiten cancelar.
8. Reiniciar Metro y repetir con la API de pruebas accesible desde la red del dispositivo.

No se ejecutaron pruebas manuales en un dispositivo durante este cierre.

### Estados y HU-13

Mobile reconoce y presenta los estados de pedido existentes: `PENDIENTE`, `PENDIENTE_PAGO`, `RECIBIDO`, `EN_PREPARACION`, `LISTO`, `ENTREGADO`, `PENDIENTE_REEMBOLSO`, `REEMBOLSADO`, `CANCELADO` y `EXPIRADO`. Muestra `PENDIENTE_REEMBOLSO` como **Solicitud de reembolso pendiente** y `REEMBOLSADO` como **Reembolso registrado por el personal**; solo reflejan el estado público del pedido, sin motivos ni datos administrativos. La cancelación de cliente se limita a `PENDIENTE_PAGO`. Cocina y Administración solicitan reembolsos desde Web; Caja y Administración registran la devolución completa. Mobile no inicia solicitudes, cancela pedidos pagados ni procesa pagos o reembolsos.

La consulta pública de HU-13 expone el estado y los datos de pedido permitidos descritos arriba; no expone nombres de responsables, motivos internos ni metadatos del trámite. Mobile no inventa campos o endpoints de reembolso. Reservaciones y administración siguen en Web.

## Tecnologías verificadas

Versiones declaradas y usadas en el entorno de este proyecto:

- Node.js `v24.22.2` y npm `11.19.1` (entorno validado; no se declara como versión mínima).
- Expo SDK `54.0.0`, paquete `expo ~54.0.37`.
- React `19.1.0` y React Native `0.81.5`.
- AsyncStorage `2.2.0` y expo-crypto `~15.0.9`.
- JavaScript, con dependencias bloqueadas en `package-lock.json` (lockfile v3).

## Requisitos e instalación

Se requiere Node.js/npm compatibles con Expo SDK 54. Para Android, usar Expo Go en un dispositivo compatible o tener Android Studio/emulador configurado. La exportación web requiere las dependencias web incluidas en el lockfile.

Instala exactamente las dependencias bloqueadas:

```sh
npm ci
```

Comprueba compatibilidad de paquetes con el SDK:

```sh
npm run start -- --clear
node_modules/.bin/expo install --check
```

## Configuración de API

`EXPO_PUBLIC_API_BASE_URL` debe ser una URL completa con el prefijo `/api`, sin credenciales, query ni fragmento. Es una variable pública incluida en el bundle: no pongas contraseñas, tokens ni claves en ella. Si no se define, Mobile usa la URL predeterminada configurada en `services/api.js`.

Para desarrollo local, el backend debe estar accesible desde el dispositivo. Por ejemplo, en una terminal:

```sh
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:8080/api npm start
```

Sustituye la dirección por la IP LAN del equipo que sirve la API de pruebas. En un teléfono físico, `localhost` apunta al teléfono, no al ordenador. HTTP se permite durante desarrollo; en producción la app exige HTTPS. Reinicia Metro después de cambiar la variable para que Expo vuelva a cargarla.

Nunca configures Mobile con `X-Reservas-Service-Key` ni con credenciales administrativas.

## Ejecutar con Expo

```sh
npm start
npm run android
npm run ios
npm run web
```

Para un dispositivo físico, conecta el ordenador y el móvil a una red accesible, inicia `npm start` y escanea el QR con Expo Go. La API de pruebas también debe aceptar conexiones desde esa red y usar una configuración compatible con el dispositivo. No uses la API de producción para pruebas que creen o cancelen pedidos.

## Pruebas y diagnóstico

```sh
node --test services/*.test.mjs
node_modules/.bin/expo install --check
node_modules/.bin/expo config --type public
git diff --check
```

Expo Doctor puede ejecutarse si está instalado localmente (`node_modules/.bin/expo-doctor`). No instales ni actualices dependencias solo para ejecutar ese diagnóstico.

## Exportaciones y APK

La exportación local genera bundles y recursos JavaScript; **no** genera un APK:

```sh
node_modules/.bin/expo export --platform android --output-dir /tmp/easymenu-export/android
node_modules/.bin/expo export --platform web --output-dir /tmp/easymenu-export/web
```

Para generar un APK, el perfil existente `preview` de `eas.json` configura `distribution: internal` y `android.buildType: apk`. El siguiente procedimiento inicia una compilación EAS remota, requiere una cuenta autenticada y puede consumir cuota; no se ejecuta como parte de una exportación local:

```sh
npx eas-cli build --profile preview --platform android
```

Una vez descargado el APK, se puede instalar con Android Debug Bridge en un dispositivo conectado y autorizado:

```sh
adb install -r ruta/al-archivo.apk
```

La exportación y compilación dependen del entorno de destino; la generación de un bundle no demuestra que exista un APK instalable.

## Recuperación idempotente

Antes de enviar un pedido, Mobile guarda en AsyncStorage el UUID v4 de `Idempotency-Key` y el payload exacto. Los reintentos de una operación ambigua reutilizan ambos valores. No se crea automáticamente otro intento tras una desconexión, timeout o conflicto `409`; un `429` respeta Retry-After si el servidor lo proporciona. Si falla la escritura local, la solicitud no se envía. El registro no supone una vigencia/TTL que el backend no haya definido.

Un pedido pendiente se recupera al reabrir la app y bloquea pedidos nuevos hasta resolverlo. Si el servidor confirmó la creación pero falla guardar el historial, el intento aceptado permanece para poder recuperar la respuesta idempotente.

## Seguridad y almacenamiento local

La app no incorpora credenciales administrativas ni autenticación de clientes. Las consultas públicas usan HTTPS en producción y un timeout HTTP de 15 segundos. El historial local conserva únicamente código corto, estado y total; el intento pendiente conserva temporalmente nombre/mesa, productos, cantidades y notas para poder repetir exactamente el mismo pedido. AsyncStorage no es almacenamiento cifrado: evita incluir datos personales innecesarios en notas y protege el acceso al dispositivo.

El código corto permite consultar el pedido y es necesario para su seguimiento. No compartas códigos de pedidos ajenos.

## Solución de problemas

- **No carga el menú:** confirma que `EXPO_PUBLIC_API_BASE_URL` termina en `/api`, que la API de pruebas es alcanzable desde el móvil y reinicia Metro tras cambiar la variable.
- **No conecta desde el teléfono:** usa la IP LAN del equipo, no `localhost`; comprueba firewall y que ambos dispositivos tengan conectividad.
- **El pedido queda pendiente de verificación:** vuelve a abrir la app y reintenta solo la misma operación; no limpies el almacenamiento ni crees otro pedido mientras se desconozca el resultado.
- **Código no aceptado:** los códigos históricos tienen 6 caracteres hexadecimales; los actuales, 10 caracteres del alfabeto backend. Introduce el código recibido sin caracteres adicionales.
- **HTTPS rechazado:** producción requiere una URL HTTPS válida que apunte exactamente al prefijo `/api`.

## Limitaciones

- No incluye rutas activas de administrador, cajero, cocina ni gestión de personal; esas tareas pertenecen a Web. Los componentes administrativos desconectados se conservan para una limpieza posterior.
- Mobile puede presentar los estados públicos de reembolso, pero no solicita ni procesa reembolsos; esas acciones corresponden a Web.
- Reservaciones permanecen en Web.
- La guía de ejecución y APK describe procedimientos; solo deben considerarse ejecutados los comandos que se informen en el cierre de validación.
