# task-cli

Mini aplicación de tareas con dos interfaces: una CLI por consola y una interfaz gráfica web. Ambas comparten el mismo archivo de datos JSON local.

Requiere Node.js. No tiene dependencias externas.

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

### Funcionalidades

- Añadir tareas con el formulario (Enter o botón «Añadir»). El botón se desactiva con el campo vacío o mientras se envía.
- Completar tareas con su casilla. La actualización es optimista: si la API falla, la tarea vuelve a pendiente y se muestra un aviso.
- Filtros «Todas», «Pendientes» y «Completadas», con contador en cada uno.
- Resumen «N pendientes · M completadas» y barra de progreso.
- Orden: pendientes primero, de la más reciente a la más antigua; las completadas al final.
- Fecha de creación relativa («hace 5 minutos»), refrescada cada 30 segundos. Las fechas de 30 días o más se muestran como fecha corta.
- Estados de carga (esqueleto), error de carga con botón «Reintentar» y mensajes de lista vacía según el filtro.
- Avisos de error que se ocultan solos a los 4 segundos, con el botón de cerrar o con Escape.
- Modo oscuro según la preferencia del sistema (`prefers-color-scheme`). No hay conmutador manual.
- Accesibilidad: casillas nativas enfocables con teclado, etiquetas para lectores de pantalla, regiones `aria-live`, barra de progreso con `role="progressbar"`, foco gestionado tras completar una tarea y animaciones reducidas con `prefers-reduced-motion`.
- Diseño adaptable desde 320 px de ancho. En pantallas de 400 px o menos, el botón Añadir muestra solo el icono (conserva su nombre accesible).
- Sin JavaScript, la página muestra un aviso en lugar de la lista.

Una tarea completada no se puede desmarcar ni borrar, ni desde la interfaz, ni desde la API, ni desde la CLI.

## CLI

```
node cli.js add <título...>   Añade una tarea
node cli.js list              Lista las tareas
node cli.js done <id>         Marca una tarea como completada
node cli.js help              Muestra esta ayuda
```

Sin argumentos, `node cli.js` equivale a `help`.

### Ejemplo de sesión

```
$ node cli.js add Comprar pan
Añadida #1: Comprar pan
$ node cli.js add Revisar el informe
Añadida #2: Revisar el informe
$ node cli.js list
[ ] #1 Comprar pan
[ ] #2 Revisar el informe
$ node cli.js done 1
Completada #1: Comprar pan
$ node cli.js list
[x] #1 Comprar pan
[ ] #2 Revisar el informe
```

Los argumentos de `add` se unen con espacios, así que no hace falta entrecomillar el título.

Si no hay tareas, `list` imprime `No hay tareas.`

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

### Formato

El archivo es un array JSON con indentación de 2 espacios. Cada tarea tiene esta forma:

```json
{
  "id": 1,
  "title": "Comprar pan",
  "done": false,
  "createdAt": "2026-12-01T10:00:00.000Z"
}
```

- `id`: entero, asignado como el máximo `id` existente + 1.
- `title`: texto sin espacios sobrantes al principio o al final.
- `done`: `false` al crear; `true` tras `done <id>`.
- `createdAt`: fecha ISO 8601 de creación.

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
| `add` sin título o con título vacío | `Error: El título debe ser un string no vacío` |
| `done` sin id | `Error: Falta el id de la tarea. Uso: node cli.js done <id>` |
| `done` con id no numérico, negativo o `0` | `Error: Id inválido: <valor>` |
| `done` con id inexistente | `Error: No existe la tarea con id <id>` |
| Archivo con JSON inválido | `Error: El archivo de tareas está corrupto (JSON inválido): <ruta>` |
| Archivo JSON que no es un array | `Error: El archivo de tareas está corrupto (se esperaba un array): <ruta>` |
| Archivo con una tarea inválida | `Error: El archivo de tareas está corrupto (tarea inválida en la posición <i>): <ruta>` |
| Comando desconocido | `Comando desconocido: <comando>`, seguido de la ayuda; código `1` |

Una tarea es inválida si `id` no es un entero mayor que 0, si `title` no es un string o si `done` no es un booleano. `<i>` es el índice en el array, empezando en 0.

Ejemplo:

```
$ node cli.js done 99
Error: No existe la tarea con id 99
```

En PowerShell, el código de salida está en `$LASTEXITCODE`; en Bash, en `$?`.

## Uso como módulo

`store.js` exporta tres funciones. Lanzan una excepción si la operación no es válida.

```js
const store = require('./store');

const tarea = store.addTask('Comprar pan');  // devuelve la tarea creada
const tareas = store.listTasks();            // devuelve el array completo
store.completeTask(1);                       // acepta número o cadena numérica
store.completeTask('1');
```

| Función | Entrada | Devuelve |
|---|---|---|
| `addTask(title)` | `title`: string no vacío (se recorta) | La tarea creada `{ id, title, done, createdAt }` |
| `listTasks()` | — | Array de tareas |
| `completeTask(id)` | `id`: entero >= 1 o cadena con dígitos | La tarea marcada como completada |

`completeTask` no falla si la tarea ya estaba completada; vuelve a marcarla como `done: true`.

Los errores lanzados tienen la propiedad `code`:

- `INVALID`: entrada no válida (título vacío, id no válido).
- `NOT_FOUND`: no existe la tarea con ese id.
- `CORRUPT`: el archivo de tareas está corrupto.

`cli.js` exporta `main(argv)`, que devuelve una promesa con el código de salida.

## API HTTP

El servidor (`server.js`) expone la API bajo `/api/tasks`. Los cuerpos son JSON y el máximo es 10 KB. Las respuestas de error tienen la forma `{ "error": "<mensaje>" }`.

Las peticiones `POST` deben llevar `Content-Type: application/json`. Solo se aceptan peticiones con `Host` `localhost`, `127.0.0.1` o `[::1]` y el puerto del servidor; esto protege contra CSRF y DNS rebinding.

| Método | Ruta | Body | Respuesta correcta |
|---|---|---|---|
| `GET` | `/api/tasks` | — | `200`, array de tareas |
| `POST` | `/api/tasks` | `{ "title": "<texto>" }` | `201`, tarea creada |
| `POST` | `/api/tasks/<id>/done` | — | `200`, tarea completada (repetir la petición no falla) |
| `GET` | `/`, `/app.js`, `/styles.css`… | — | `200`, archivo de `public/` (también `HEAD`) |

Códigos de error:

| Código | Cuándo |
|---|---|
| `400` | JSON inválido; body que no es un objeto; `title` vacío o no string; id no numérico, `0` o negativo; URL mal codificada. |
| `403` | `Host` no permitido; ruta estática fuera de `public/`. |
| `404` | Id inexistente; ruta `/api` desconocida; archivo estático inexistente. |
| `405` | Método no permitido. La cabecera `Allow` indica los válidos. |
| `413` | Body mayor de 10 KB. |
| `415` | `POST` sin `Content-Type: application/json`. |
| `500` | Error interno (`Error interno`). Si el archivo de tareas está corrupto, devuelve `El archivo de tareas está corrupto` sin la ruta; el detalle sale en la consola del servidor. |

Todas las respuestas incluyen `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`. Las respuestas HTML además incluyen una `Content-Security-Policy` que solo permite recursos del mismo origen (y `data:` para imágenes).

Ejemplo con curl:

```bash
curl -s http://localhost:3002/api/tasks
curl -s -X POST http://localhost:3002/api/tasks -H "Content-Type: application/json" -d '{"title":"Comprar pan"}'
curl -s -X POST http://localhost:3002/api/tasks/1/done -H "Content-Type: application/json"
```

En PowerShell, usa `curl.exe` en lugar de `curl`, que es un alias de `Invoke-WebRequest`.

## Tests

```bash
node --test
```

Ejecuta los tests de `server.test.js` con el test runner integrado de Node.

## Estructura

```
task-cli/
├── cli.js            CLI: add, list, done, help
├── store.js          Lectura y escritura de tareas (compartido por CLI y servidor)
├── server.js         Servidor HTTP: API y archivos estáticos (puerto 3002)
├── server.test.js    Tests (node --test)
├── public/
│   ├── index.html    Interfaz gráfica
│   ├── app.js        Lógica del cliente (vanilla JS)
│   └── styles.css    Estilos, incluido el modo oscuro
├── tasks.json        Datos (se crea al guardar la primera tarea)
└── README.md
```
