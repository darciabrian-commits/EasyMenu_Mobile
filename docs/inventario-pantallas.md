# Inventario de pantallas activas

Este inventario describe únicamente rutas alcanzables desde `App.js`. Los nombres entre paréntesis son los valores de estado de navegación actuales, no rutas URL. “Categorías” son filtros dentro del menú y no una pantalla independiente.

## Bienvenida (`bienvenida`)

- **Propósito:** introducir el flujo de cliente.
- **Navegación:** botón **Ver menú y hacer un pedido** abre el menú.
- **Acciones y campos:** no tiene campos; presenta ilustraciones/etiquetas de menú, carrito y seguimiento.
- **Validaciones y mensajes:** no aplica.

## Menú (`clienteMenu`)

- **Propósito:** consultar productos activos y disponibles, buscar y agregarlos al carrito.
- **Navegación:** flecha de regreso a bienvenida; botón de carrito abre el carrito. **Mis pedidos** aparece cuando hay historial local. El aviso **Pedido pendiente de verificación** permite volver al intento existente.
- **Acciones y campos:** campo **Buscar producto...**; botones de categoría; botón **+ Agregar** por producto.
- **Validaciones y mensajes:** solo se muestran productos que pasan `productoDisponible` (ID, nombre, precio válido, `activo` y `disponible` verdaderos). Durante carga muestra **Cargando menú...**; ante fallo muestra **No se pudo cargar el menú.** y **Reintentar**; sin resultados muestra **No se encontraron productos.**

## Categorías (filtro dentro de `clienteMenu`)

- **Propósito:** reducir la lista visible por categoría.
- **Navegación:** permanece en el menú; **Todos** elimina el filtro.
- **Acciones y campos:** selección horizontal entre **Todos** y las categorías derivadas de los productos. Los valores reconocidos se muestran como **Bebidas**, **Plato Principal** o **Postres**; otras categorías conservan el nombre recibido.
- **Validaciones y mensajes:** si no coincide ningún producto, el menú muestra **No se encontraron productos.** No existe una ruta API separada para esta vista.

## Carrito (`carrito`)

- **Propósito:** revisar productos, cantidades y total estimado antes de confirmar.
- **Navegación:** flecha de regreso al menú; **Continuar pedido** abre confirmación.
- **Acciones y campos:** botones `−`/`+` cambian cantidad; **Eliminar** quita el producto.
- **Validaciones y mensajes:** se comprueban productos disponibles, precio válido y cantidad entera positiva. El botón de continuar queda deshabilitado si el carrito no es válido. En vacío muestra **Tu carrito está vacío**. El total mostrado es una vista previa; el servidor calcula el total definitivo.

## Confirmación de pedido (`confirmarPedido`)

- **Propósito:** validar y enviar el pedido del cliente.
- **Navegación:** flecha de regreso al carrito. Con un intento pendiente recuperado, la pantalla muestra su contenido y permite únicamente continuar ese intento.
- **Acciones y campos:** campo **Nombre o número de mesa**; lista de productos; botón **Confirmar pedido** o, para el intento recuperado, **Reintentar mismo pedido**.
- **Validaciones y mensajes:** nombre/mesa obligatorio y carrito válido. Mientras envía aparece indicador de actividad. Un resultado ambiguo bloquea un pedido nuevo y muestra **Resultado pendiente de verificación**; el retry mantiene la misma clave y payload. Si hay Retry-After, informa el tiempo restante.

## Código corto (`misPedidos`)

- **Propósito:** localizar un pedido a partir del código que recibió el cliente.
- **Navegación:** se accede desde **Mis pedidos** en el menú o **Ver mis pedidos** en el detalle. **Volver al menú** regresa al menú.
- **Acciones y campos:** campo **Código de 6 o 10 caracteres** y botón **Consultar**; el campo convierte a mayúsculas y limita a diez caracteres.
- **Validaciones y mensajes:** códigos históricos: seis caracteres hexadecimales; códigos actuales: diez caracteres del alfabeto backend. Un código inválido se rechaza localmente; también se muestran respuestas de pedido inexistente o limitación de consultas.

## Seguimiento (`pedidoConfirmado`)

- **Propósito:** mostrar código, estado, total y productos del pedido.
- **Navegación:** se abre después de crear un pedido con código válido o al seleccionar uno del historial. **Volver al menú** abre el menú; **Ver mis pedidos** abre el historial.
- **Acciones y campos:** **Actualizar estado** consulta por código corto. **Cancelar pedido** solo aparece cuando el último estado conocido es `PENDIENTE_PAGO`.
- **Validaciones y mensajes:** muestra **Actualizando pedido...** durante la consulta. Si la creación fue aceptada sin código válido, informa que no se debe reenviar y solicita confirmar el estado con el personal. Si una cancelación responde `404`, Mobile consulta el código de nuevo antes de concluir; no permite cancelar estados distintos de `PENDIENTE_PAGO`.

## Historial local (`misPedidos`)

- **Propósito:** conservar y abrir pedidos consultados o creados en este dispositivo.
- **Navegación:** el menú muestra **Mis pedidos** solo con entradas guardadas; desde el detalle se usa **Ver mis pedidos**.
- **Acciones y campos:** seleccionar una tarjeta abre su detalle; cada tarjeta presenta código, estado, total y **Ver pedido →**. Comparte con la pantalla anterior el campo de código corto y **Consultar**.
- **Validaciones y mensajes:** se distingue **Cargando el historial local...**, historial vacío y error de lectura. El historial persiste código corto, estado y total; el seguimiento vuelve a consultar el servidor por código.

## Estados y cancelación

Mobile presenta las etiquetas de los estados que define el backend: `PENDIENTE`, `PENDIENTE_PAGO`, `RECIBIDO`, `EN_PREPARACION`, `LISTO`, `ENTREGADO`, `PENDIENTE_REEMBOLSO`, `REEMBOLSADO`, `CANCELADO` y `EXPIRADO`. `PENDIENTE_REEMBOLSO` se muestra como **Solicitud de reembolso pendiente** y `REEMBOLSADO` como **Reembolso registrado por el personal**, diferenciando la solicitud pendiente de la devolución registrada. La acción de cancelación cliente solo está disponible para `PENDIENTE_PAGO`; Mobile no cancela pedidos pagados ni solicita/procesa reembolsos. Cocina y Administración solicitan reembolsos desde Web, y Caja y Administración registran la devolución completa.

El seguimiento público usa el código corto y conserva nombres de artículos, cantidades y totales aunque los identificadores internos del pedido y de los detalles sean nulos. El normalizador de Mobile no muestra identificadores, cliente/mesa, notas ni metadatos administrativos.

El diálogo de cancelación ofrece **No** y **Sí, cancelar**. Después de aceptar, Mobile consulta de nuevo el pedido por código. Si el primer `PATCH` responde `404`, también intenta refrescar antes de mostrar una conclusión; si no puede consultar, informa que el estado debe volver a verificarse.

## Capturas reales recomendadas

Capturar desde un dispositivo o emulador conectado a una API de pruebas, usando datos de prueba y códigos no pertenecientes a clientes reales:

1. Bienvenida y menú con productos/categorías reales de prueba.
2. Menú filtrado por categoría y resultados de búsqueda.
3. Carrito con cantidades y validación visible.
4. Confirmación antes del envío y estado de carga.
5. Detalle con código corto, productos y estado recibido por la API.
6. Historial con al menos una entrada de prueba.
7. Confirmación de cancelación y estado actualizado de un pedido de prueba que siga pendiente de pago.
8. Aviso de recuperación tras reabrir la app con un intento ambiguo controlado en entorno de pruebas.

No se incluyen capturas simuladas en este inventario.
