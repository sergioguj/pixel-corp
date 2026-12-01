# task-cli

Mini aplicación de tareas con dos interfaces: una CLI por consola y una interfaz gráfica web. Ambas comparten el mismo archivo de datos JSON local. Las tareas pueden tener etiquetas, prioridad y fecha/hora de vencimiento, que se escriben directamente en el título en lenguaje natural.

Requiere Node.js. No tiene dependencias externas.

## Captura en lenguaje natural

El título de una tarea se interpreta al crearla (en la CLI, en el formulario de la GUI, en la paleta Ctrl+K y en `POST /api/tasks`). El parser está en `public/parse.js`, que se usa igual en Node y en el navegador.

| Elemento | Sintaxis | Resultado |
|---|---|---|
| Etiqueta | `#etiqueta` (letras, números, `_` y `-`) | Se guarda en minúsculas, sin duplicados, y se quita del título |
| Prioridad alta | `!alta` o `!!` (o más `!`) | `priority: "high"` |
| Prioridad baja | `!baja` | `priority: "low"` |
| Sin marca | — | `priority: "normal"` |
| Hoy | `hoy` | Fecha de hoy |
| Mañana | `mañana` | Hoy + 1 día |
| Pasado mañana | `pasado mañana` | Hoy + 2 días |
| Día de la semana | `lunes` … `domingo`, opcional `el` delante | Próxima ocurrencia (si hoy es ese día, suma 7 días) |
| Relativa | `en N días` o `en N semanas` | Hoy + N días (o N × 7) |
| Fecha | `dd/mm` | Próxima ocurrencia, hoy incluido (puede caer el año siguiente) |
| Fecha con año | `dd/mm/aaaa` | Fecha exacta; si no es válida (p. ej. 31/02), no se interpreta |
| Hora | `HH:mm` o `a las H` / `a las HH:mm` | Hora del vencimiento, en formato 24 h |

Reglas:

- Si hay hora pero no fecha, la fecha es hoy.
- Si hay varias fechas, gana la primera que aparece en el texto.
- Las palabras de fecha, hora, etiqueta y prioridad se quitan del título. Los espacios sobrantes se colapsan y se recortan los signos de puntuación de los extremos.
- Si el título queda vacío tras quitar esas partes, la tarea no se crea (`El título debe ser un string no vacío`).
- Las marcas de prioridad deben ir como palabra suelta (precedidas de espacio o al inicio).
- El texto se normaliza a NFC antes de interpretarlo, así que el texto pegado en NFD (por ejemplo, desde macOS) se reconoce igual.
- El título resultante tiene un máximo de 200 caracteres (ver [API HTTP](#api-http)).

Ejemplos (suponiendo que hoy es martes 1 de diciembre de 2026):

| Entrada | Título | `dueAt` | `tags` | `priority` |
|---|---|---|---|---|
| `Llamar a Ana mañana a las 10 #trabajo !alta` | `Llamar a Ana` | `2026-12-02T10:00` | `["trabajo"]` | `high` |
| `Pagar factura 15/12` | `Pagar factura` | `2026-12-15` | `[]` | `normal` |
| `Hacienda 31/01/2027` | `Hacienda` | `2027-01-31` | `[]` | `normal` |
| `Revisar informe el viernes` | `Revisar informe` | `2026-12-04` | `[]` | `normal` |
| `Reunión lunes #Equipo #proyecto` | `Reunión` | `2026-12-07` | `["equipo","proyecto"]` | `normal` |
| `Cita médica en 2 semanas 09:30` | `Cita médica` | `2026-12-15T09:30` | `[]` | `normal` |
| `Llamar al banco en 3 días` | `Llamar al banco` | `2026-12-04` | `[]` | `normal` |
| `Dentista hoy a las 9 !!` | `Dentista` | `2026-12-01T09:00` | `[]` | `high` |
| `Comprar pan !baja` | `Comprar pan` | `null` | `[]` | `low` |

El formato de `dueAt` es `YYYY-MM-DD` (solo fecha) o `YYYY-MM-DDTHH:mm` (con hora).

## Interfaz gráfica

Arrancar el servidor (desde esta carpeta):

```bash
node server.js
```

Y abrir `http://localhost:3002` en el navegador. Si `localhost` no responde, prueba `http://127.0.0.1:3002`.

Cambiar el puerto con la variable `PORT` (por defecto `3002`):

Bash:

```bash
PORT=4000 node server.js
```

PowerShell:

```powershell
$env:PORT = 4000
node server.js
Remove-Item Env:PORT    # volver al valor por defecto
```

Si `PORT` no es un entero entre 0 y 65535, o el puerto ya está en uso, el servidor muestra un mensaje claro y sale con código `1`.

El servidor solo escucha en `127.0.0.1`, así que no es accesible desde otros equipos.

### Vistas

Tres vistas, seleccionables con los botones «Lista», «Enfoque» y «Hoy»:

- **Lista**: todas las tareas. Pendientes primero, de la más reciente a la más antigua; las completadas al final.
- **Enfoque**: pendientes agrupadas en «Vencidas», «Hoy», «Próximos 7 días», «Más adelante» y «Sin fecha». Las completadas van en un bloque plegable «Completadas».
- **Hoy**: solo las tareas vencidas o con vencimiento hoy. Las completadas quedan al final.

### Funcionalidades

- Añadir tareas con el formulario (Enter o botón «Añadir»). Mientras escribes se muestra una vista previa con la fecha, las etiquetas, la prioridad y el título que se guardará. El campo admite hasta 200 caracteres. El botón se desactiva con el campo vacío, si el título queda vacío tras interpretar la captura, o mientras se envía.
- Completar tareas con su casilla. La actualización es optimista: si la API falla, la tarea vuelve a su estado anterior y se muestra un aviso.
- Editar el título en línea: doble clic o Enter sobre el título. Enter guarda, Esc cancela y perder el foco también guarda. Un título vacío no se guarda y el campo sigue abierto. Máximo 200 caracteres.
- Eliminar con el icono de papelera. No pide confirmación; el aviso «Tarea eliminada» ofrece «Deshacer» durante 8 segundos.
- Deshacer: tras completar una tarea, el aviso ofrece «Deshacer» durante 8 segundos y reabre la tarea (mismo id). Tras eliminar, recrea la tarea (ver [Limitaciones](#limitaciones-conocidas)).
- Filtros «Todas», «Pendientes» y «Completadas», con contador en cada uno.
- Filtro por etiqueta: la barra «Etiquetas» aparece si hay alguna tarea con etiquetas. También se filtra pulsando una etiqueta de una tarea. «Quitar filtro» lo elimina.
- Paleta de comandos con Ctrl+K (o Cmd+K): busca tareas por título o etiqueta, filtra por etiqueta (escribe `#` para ver solo etiquetas), cambia de vista, alterna el tema, quita el filtro de etiqueta o crea una tarea con el texto escrito. Navegación con flechas, Enter para ejecutar y Esc para cerrar.
- Resumen «N pendientes · M completadas» y barra de progreso.
- Fecha de creación relativa («hace 5 minutos»), refrescada cada 60 segundos. Las fechas de 30 días o más se muestran como fecha corta.
- Indicador de conexión en vivo (ver [Sincronización en vivo](#sincronización-en-vivo)).
- Tema claro/oscuro: el botón del encabezado (o «Alternar tema» en la paleta) cambia entre ambos. Por defecto sigue la preferencia del sistema (`prefers-color-scheme`); la elección se guarda en `localStorage`.
- Estados de carga (esqueleto), error de carga con botón «Reintentar» y mensajes de lista vacía según el filtro.
- Avisos que se ocultan solos a los 4 segundos, con el botón de cerrar o con Escape. Se muestran como máximo 3 a la vez.
- Accesibilidad: casillas nativas enfocables con teclado, etiquetas para lectores de pantalla, regiones `aria-live`, barra de progreso con `role="progressbar"`, foco gestionado tras completar una tarea, paleta como diálogo con foco atrapado y animaciones reducidas con `prefers-reduced-motion`.
- Diseño adaptable desde 320 px de ancho. En pantallas de 400 px o menos, el botón Añadir y el de la paleta muestran solo el icono (conservan su nombre accesible).
- Sin JavaScript, la página muestra un aviso en lugar de la lista.

### Sincronización en vivo

La GUI recibe los cambios mediante Server-Sent Events (`GET /api/events`), así que las modificaciones hechas desde la CLI o desde otra pestaña aparecen sin recargar. El indicador del encabezado muestra el estado:

| Indicador | Significado |
|---|---|
| Conectando… | Abriendo la conexión |
| En vivo | Recibiendo cambios por SSE |
| Actualiza cada 10 s | Sin SSE: se consulta `GET /api/tasks` cada 10 segundos |
| Sin conexión | La última consulta o conexión ha fallado |

Si el navegador no soporta `EventSource`, o la conexión SSE falla 3 veces seguidas, la GUI pasa a consultar la API por polling.

## CLI

```
node cli.js add <título...>   Añade una tarea (entiende fechas, #etiquetas y !prioridad)
                              Ej: add "Llamar a Ana mañana a las 10 #trabajo !alta"
node cli.js list [--json]     Lista las tareas
node cli.js today [--json]    Tareas pendientes vencidas o de hoy
node cli.js done <id>         Marca una tarea como completada
node cli.js undo <id>         Reabre una tarea completada
node cli.js rm <id>           Elimina una tarea
node cli.js tag <etiqueta>    Lista las tareas con esa etiqueta
node cli.js help              Muestra esta ayuda
```

Sin argumentos, `node cli.js` equivale a `help`.

| Comando | Qué hace | Salida correcta |
|---|---|---|
| `add <título...>` | Crea la tarea interpretando el título | `Añadida #<id>: <título> · <detalles>` |
| `list [--json]` | Lista todas las tareas | Una línea por tarea, o JSON con `--json` |
| `today [--json]` | Pendientes con vencimiento hoy o vencidas (incluye las que tienen hora ya pasada) | Igual que `list` |
| `done <id>` | Completa la tarea | `Completada #<id>: <título>` |
| `undo <id>` | Reabre la tarea | `Reabierta #<id>: <título>` |
| `rm <id>` | Elimina la tarea (sin confirmación) | `Eliminada #<id>: <título>` |
| `tag <etiqueta>` | Lista las tareas con esa etiqueta (acepta `#etiqueta`) | Igual que `list`, sin `--json` |
| `help` | Muestra la ayuda | Código `0` |

`--json` se reconoce en cualquier posición de `list` y `today`. En `add` no es un flag: se toma como parte del título.

Formato de cada línea de `list`, `today` y `tag`: `[x]` si está completada, `[ ]` si no, el id, el título y, después de ` · `, los detalles: fecha (`hoy`, `mañana`, `dd/mm`, o `dd/mm/aaaa` si es de otro año, con la hora si la tiene), las etiquetas y la prioridad (`alta` o `baja`; la normal no se muestra).

### Ejemplo de sesión

```
$ node cli.js add 'Comprar pan'
Añadida #1: Comprar pan
$ node cli.js add 'Llamar a Ana mañana a las 10 #trabajo !alta'
Añadida #2: Llamar a Ana · mañana 10:00 · #trabajo · alta
$ node cli.js list
[ ] #1 Comprar pan
[ ] #2 Llamar a Ana · mañana 10:00 · #trabajo · alta
$ node cli.js done 1
Completada #1: Comprar pan
$ node cli.js list --json
$ node cli.js tag trabajo
[ ] #2 Llamar a Ana · mañana 10:00 · #trabajo · alta
```

Las comillas simples son necesarias en PowerShell cuando el texto contiene `#` (en PowerShell, `#` sin comillas inicia un comentario). En Bash, usa comillas simples o dobles para evitar que `!` se interprete.

Si no hay tareas, `list` imprime `No hay tareas.`; `today` imprime `No hay tareas para hoy.`; `tag` imprime `No hay tareas con la etiqueta #<etiqueta>.`

## Almacenamiento

- Por defecto, las tareas se guardan en `tasks.json`, en la misma carpeta que `store.js`. El archivo se crea al guardar la primera tarea.
- Para usar otro archivo, define la variable de entorno `TASKS_FILE` (se lee en cada operación). Afecta a la CLI y al servidor.

Bash:

```bash
TASKS_FILE=/ruta/mis-tareas.json node cli.js list
export TASKS_FILE=/ruta/mis-tareas.json   # para toda la sesión
```

PowerShell:

```powershell
$env:TASKS_FILE = "C:\datos\mis-tareas.json"
node cli.js list
Remove-Item Env:TASKS_FILE                  # volver al valor por defecto
```

### Modelo de tarea

El archivo es un array JSON con indentación de 2 espacios. Cada tarea tiene esta forma:

```json
{
  "id": 1,
  "title": "Llamar a Ana",
  "done": false,
  "createdAt": "2026-12-01T10:00:00.000Z",
  "completedAt": null,
  "dueAt": "2026-12-02T10:00",
  "tags": ["trabajo"],
  "priority": "high"
}
```

- `id`: entero, asignado como el máximo `id` existente + 1.
- `title`: texto sin espacios sobrantes al principio o al final.
- `done`: `false` al crear; `true` al completarla. Se puede volver a `false` con `undo` o con la API.
- `createdAt`: fecha ISO 8601 de creación.
- `completedAt`: fecha ISO 8601 en que se completó, o `null`. Se pone al completar y vuelve a `null` al reabrir.
- `dueAt`: `null`, `"YYYY-MM-DD"` o `"YYYY-MM-DDTHH:mm"` (fecha local, sin zona).
- `tags`: array de etiquetas en minúsculas, sin `#` y sin duplicados. Solo letras, números, `_` y `-`.
- `priority`: `"low"`, `"normal"` o `"high"`.

### Compatibilidad con un `tasks.json` antiguo

Un archivo creado antes de estas mejoras (solo `id`, `title`, `done`, `createdAt`) funciona sin cambios. Al leerlo, los campos nuevos se rellenan en memoria con valores por defecto: `completedAt: null`, `dueAt: null`, `tags: []`, `priority: "normal"`. Los valores no válidos de `dueAt`, `tags` o `priority` se descartan con esos mismos valores por defecto. El archivo no se reescribe al leerlo; la forma nueva se escribe en la siguiente operación que guarde el archivo (`add`, `done`, `undo`, `rm`, o cualquier cambio desde la API).

Si el archivo no existe, se trata como lista vacía. Un archivo vacío también se trata como lista vacía. Un BOM UTF-8 al inicio del archivo se acepta y se ignora.

### Escritura atómica

Cada escritura primero guarda el contenido en `<archivo>.<pid>.tmp` y después lo renombra sobre el archivo final con `fs.renameSync`. Así el archivo no queda a medias si el proceso se interrumpe durante la escritura.

No hay bloqueo entre procesos: dos ejecuciones simultáneas que escriban pueden sobrescribirse mutuamente.

## Errores y códigos de salida

| Código | Significado |
|---|---|
| `0` | Operación correcta, o ayuda mostrada. |
| `1` | Error de uso, de validación, de archivo o comando desconocido. |

Los errores se imprimen por stderr con el prefijo `Error: `:

| Situación | Mensaje |
|---|---|
| `add` sin título, o cuyo título queda vacío tras interpretar la captura (p. ej. `add mañana`) | `Error: El título debe ser un string no vacío` |
| `add` con un título de más de 200 caracteres (tras interpretar) | `Error: El título no puede superar 200 caracteres` |
| `done` / `undo` / `rm` sin id | `Error: Falta el id de la tarea. Uso: node cli.js <comando> <id>` |
| `tag` sin etiqueta | `Error: Falta la etiqueta. Uso: node cli.js tag <etiqueta>` |
| `done` / `undo` / `rm` con id no numérico, negativo o `0` | `Error: Id inválido: <valor>` |
| `done` / `undo` / `rm` con id inexistente | `Error: No existe la tarea con id <id>` |
| Archivo con JSON inválido | `Error: El archivo de tareas está corrupto (JSON inválido): <ruta>` |
| Archivo JSON que no es un array | `Error: El archivo de tareas está corrupto (se esperaba un array): <ruta>` |
| Archivo con una tarea inválida | `Error: El archivo de tareas está corrupto (tarea inválida en la posición <i>): <ruta>` |
| Comando desconocido | `Comando desconocido: <comando>`, seguido de la ayuda; código `1` |

Una tarea es inválida si `id` no es un entero mayor que 0, si `title` no es un string o si `done` no es un booleano. Los campos nuevos no invalidan una tarea: si no son válidos se normalizan. `<i>` es el índice en el array, empezando en 0.

Ejemplo:

```
$ node cli.js done 99
Error: No existe la tarea con id 99
```

En PowerShell, el código de salida está en `$LASTEXITCODE`; en Bash, en `$?`.

## Uso como módulo

`store.js` exporta estas funciones. Lanzan una excepción si la operación no es válida.

```js
const store = require('./store');

const tarea = store.addTask('Llamar a Ana mañana a las 10 #trabajo !alta');
const tareas = store.listTasks();                        // array completo
store.completeTask(1);                                   // acepta número o cadena numérica
store.reopenTask('1');
store.updateTask(1, { priority: 'low', tags: ['casa'] }); // PATCH parcial
store.removeTask(1);
```

| Función | Entrada | Devuelve |
|---|---|---|
| `addTask(input)` | `input`: string, o `{ title, dueAt?, tags?, priority?, parse? }`. El título se interpreta salvo que `parse` sea `false`; los campos explícitos tienen prioridad sobre lo interpretado. | La tarea creada |
| `listTasks()` | — | Array de tareas |
| `completeTask(id)` | `id`: entero >= 1 o cadena con dígitos | La tarea completada |
| `reopenTask(id)` | Igual que `completeTask` | La tarea reabierta |
| `updateTask(id, patch)` | `patch`: objeto con `title?`, `done?`, `dueAt?`, `tags?`, `priority?`. Se valida todo antes de tocar el archivo. | La tarea actualizada |
| `removeTask(id)` | Igual que `completeTask` | La tarea eliminada |
| `parseId(id)` | Número o cadena | El id como entero, o `INVALID` |

`completeTask` no falla si la tarea ya estaba completada. `updateTask` sin campos lanza `No hay campos que actualizar`.

Los errores lanzados tienen la propiedad `code`:

- `INVALID`: entrada no válida (título vacío, id, fecha, prioridad o etiquetas no válidas).
- `NOT_FOUND`: no existe la tarea con ese id.
- `CORRUPT`: el archivo de tareas está corrupto.

`cli.js` exporta `main(argv)`, que devuelve una promesa con el código de salida.

`public/parse.js` exporta `parseTask(input, now?)`, que devuelve `{ title, dueAt, tags, priority }` sin tocar el almacenamiento. En el navegador se expone como `window.TaskParse`.

```js
const { parseTask } = require('./public/parse.js');
parseTask('Pagar factura 15/12 #casa !!', new Date(2026, 11, 1));
// { title: 'Pagar factura', dueAt: '2026-12-15', tags: ['casa'], priority: 'high' }
```

## API HTTP

El servidor (`server.js`) expone la API bajo `/api/tasks` y `/api/events`. Los cuerpos son JSON y el máximo es 10 KB. Las respuestas de error tienen la forma `{ "error": "<mensaje>" }`.

Las peticiones con body (`POST`, `PATCH`) deben llevar `Content-Type: application/json`. Solo se aceptan peticiones con `Host` `localhost`, `127.0.0.1` o `[::1]` y el puerto del servidor; esto protege contra CSRF y DNS rebinding.

| Método | Ruta | Body | Respuesta correcta |
|---|---|---|---|
| `GET` | `/api/tasks` | — | `200`, array de tareas |
| `POST` | `/api/tasks` | `{ "title": "<texto>", "dueAt"?, "tags"?, "priority"?, "parse"? }` | `201`, tarea creada |
| `PATCH` | `/api/tasks/<id>` | Objeto parcial con `title`, `done`, `dueAt`, `tags` o `priority` | `200`, tarea actualizada |
| `DELETE` | `/api/tasks/<id>` | — | `204`, sin cuerpo |
| `POST` | `/api/tasks/<id>/done` | — (legado) | `200`, tarea completada (repetir no falla) |
| `GET` | `/api/events` | — | `200`, flujo SSE (ver abajo) |
| `GET` | `/`, `/app.js`, `/styles.css`… | — | `200`, archivo de `public/` (también `HEAD`) |

En `POST /api/tasks`, `title` se interpreta igual que en la CLI, y los campos `dueAt`, `tags` y `priority` explícitos tienen prioridad sobre lo interpretado. Con `"parse": false`, el título se guarda literal (sin interpretar fecha, etiquetas ni prioridad) y los campos no enviados toman los valores por defecto (`dueAt: null`, `tags: []`, `priority: "normal"`). `parse`, si se envía, debe ser booleano. El título (después de interpretarlo, si procede) no puede superar 200 caracteres, tanto en `POST` como en `PATCH`. En `PATCH`, `dueAt` acepta `null`, `"YYYY-MM-DD"` o `"YYYY-MM-DDTHH:mm"`; `priority` acepta `low`, `normal` o `high`; `tags` es un array de strings válidas (un `#` inicial se ignora y se pasa a minúsculas). El `title` de `PATCH` se guarda tal cual, sin interpretar. `POST /api/tasks/<id>/done` es equivalente a `PATCH` con `{ "done": true }`.

Ejemplo de `PATCH`:

```bash
curl -s -X PATCH http://localhost:3002/api/tasks/1 -H "Content-Type: application/json" -d '{"priority":"high","dueAt":"2026-12-02"}'
```

Códigos de error:

| Código | Cuándo |
|---|---|
| `400` | JSON inválido; body que no es un objeto; `title` vacío, no string o de más de 200 caracteres (`El título no puede superar 200 caracteres`); `parse` no booleano; id no numérico, `0` o negativo (en cualquier ruta con id); `dueAt`, `priority`, `tags` o `done` no válidos; `PATCH` sin campos (`No hay campos que actualizar`); URL mal codificada. |
| `403` | `Host` no permitido; ruta estática fuera de `public/`. |
| `404` | Id inexistente en `PATCH`, `DELETE` o `/done`; ruta `/api` desconocida; archivo estático inexistente. |
| `405` | Método no permitido. La cabecera `Allow` indica los válidos. Por ejemplo, `GET /api/tasks/<id>` no existe. |
| `413` | Body mayor de 10 KB. |
| `415` | `POST` o `PATCH` sin `Content-Type: application/json`. |
| `500` | Error interno (`Error interno`). Si el archivo de tareas está corrupto, devuelve `El archivo de tareas está corrupto` sin la ruta; el detalle sale en la consola del servidor. |

Todas las respuestas incluyen `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`. Las respuestas HTML además incluyen una `Content-Security-Policy` que solo permite recursos del mismo origen (y `data:` para imágenes).

### Eventos en vivo (`GET /api/events`)

Flujo `text/event-stream`. Al conectarse, el servidor envía inmediatamente la lista completa de tareas. Después envía otra vez la lista completa cada vez que cambia. Cada evento tiene este formato:

```
event: tasks
data: [{"id":1,"title":"Comprar pan","done":false,...}]

```

- Cada `data` es el array completo de tareas en una sola línea JSON. El cliente sustituye su lista por la recibida.
- Si la lista no ha cambiado, no se envía nada.
- Cada 25 segundos el servidor envía un comentario de keep-alive (`: keep-alive`) para mantener viva la conexión.
- Los cambios hechos por la API (`POST`, `PATCH`, `DELETE`, `/done`) se difunden al instante.
- Los cambios hechos por otro proceso, como la CLI, se detectan vigilando la carpeta del archivo de tareas (`fs.watch`) con un retardo de 100 ms. Esta vigilancia solo está activa mientras hay al menos un cliente conectado. Si `fs.watch` no funciona en el sistema, los cambios externos no se difunden.

Ejemplo (en PowerShell usa `curl.exe`):

```bash
curl -N http://localhost:3002/api/events
```

Ejemplo con curl:

```bash
curl -s http://localhost:3002/api/tasks
curl -s -X POST http://localhost:3002/api/tasks -H "Content-Type: application/json" -d '{"title":"Llamar a Ana mañana a las 10 #trabajo !alta"}'
curl -s -X PATCH http://localhost:3002/api/tasks/1 -H "Content-Type: application/json" -d '{"done":true}'
curl -s -X POST http://localhost:3002/api/tasks/1/done -H "Content-Type: application/json"
curl -i -X DELETE http://localhost:3002/api/tasks/1
```

En PowerShell, usa `curl.exe` en lugar de `curl`, que es un alias de `Invoke-WebRequest`.

## Limitaciones conocidas

- **GUI**: no se pueden editar la fecha, las etiquetas ni la prioridad de una tarea existente. Desde la GUI solo se edita el título. La API (`PATCH`) sí permite cambiar esos campos.
- **CLI**: no hay comando para editar ninguna propiedad de una tarea existente. Solo `add`, `done`, `undo`, `rm`, `list`, `today` y `tag`.
- **Deshacer un borrado** (GUI): la API no tiene «recuperar», así que la GUI vuelve a crear la tarea con `POST` (con `parse: false`, para que el título se guarde literal). La tarea recibe un **id nuevo** y una fecha de creación nueva. Después se restauran estado con `PATCH`.
- **Interpretación**: la captura solo se aplica al crear la tarea. Un título editado en línea o con `PATCH` se guarda literal (por ejemplo, `#casa` o `mañana` se quedan como texto).
- **Concurrencia**: no hay bloqueo entre procesos (ver [Escritura atómica](#escritura-atómica)).

## Tests

Desde la raíz del repositorio:

```bash
node --test sandbox/task-cli/
```

Desde esta carpeta:

```bash
node --test
```

Los tests están en `parse.test.js` (captura en lenguaje natural), `cli.test.js` (CLI) y `server.test.js` (servidor y API).

## Estructura

```
task-cli/
├── cli.js            CLI: add, list, today, done, undo, rm, tag, help
├── cli.test.js       Tests de la CLI (node --test)
├── store.js          Lectura y escritura de tareas (compartido por CLI y servidor)
├── server.js         Servidor HTTP: API, eventos SSE y archivos estáticos (puerto 3002)
├── server.test.js    Tests del servidor y la API (node --test)
├── parse.test.js     Tests del parser de captura (node --test)
├── public/
│   ├── index.html    Interfaz gráfica
│   ├── app.js        Lógica del cliente (vanilla JS)
│   ├── parse.js      Parser de lenguaje natural (navegador y Node)
│   └── styles.css    Estilos, incluido el modo oscuro
├── tasks.json        Datos (se crea al guardar la primera tarea)
└── README.md
```
