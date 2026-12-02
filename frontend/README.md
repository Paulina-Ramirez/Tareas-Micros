# TaskFlow Frontend v4

Cliente web en HTML, CSS y JavaScript vanilla para probar la rama `Tareas-Micros-Presence`.

## Requisitos
- Docker Desktop ejecutándose con los microservicios.
- API Gateway accesible en `http://localhost:8100`.
- Navegador moderno.
- Un servidor estático local (por ejemplo, Live Server de VS Code). No abrir `index.html` como `file://`.

## Ejecutar
1. Descomprime la carpeta.
2. Abre `index.html` con Live Server o sirve la carpeta con `python -m http.server 5500`.
3. Si usas Python, abre `http://localhost:5500`.
4. La configuración del Gateway está en `js/config.js`.

## Funcionalidades conectadas
- Registro de usuario (la interfaz registra únicamente rol Miembro).
- Login y lectura de `id`, `sub` y `rol` desde el JWT.
- Consulta y creación de proyectos.
- Consulta, creación/asignación y cambio de estado de tareas.
- Historial de notificaciones y marcado como leídas.
- Heartbeat y consulta de usuarios en línea.
- WebSocket de notificaciones en `ws://localhost:8103/ws/{id}?token=...`.

## Contratos actuales del backend
- `POST /auth/register`, `POST /auth/login`
- `GET|POST /projects/`
- `GET|POST /tasks/`
- `PUT /tasks/{id}/estado`
- `GET /notifications/?incluir_leidas=true&limite=100`
- `PUT /notifications/{id}/leida`
- `POST /presence/heartbeat`
- `GET /presence/online`
- `DELETE /presence/`

## Limitaciones conocidas
- El backend no ofrece directorio de usuarios; para asignar tareas o crear un proyecto como Admin hay que introducir el ID numérico correspondiente.
- El backend no ofrece logout con blacklist JWT. El botón de salida cierra la sesión del navegador y marca al usuario offline, pero no revoca criptográficamente el token.
- El backend permite actualmente enviar el rol en el registro. La interfaz lo oculta y registra como Miembro, pero el endpoint debe corregirse para impedir escalamiento de privilegios.
- El WebSocket se conecta directamente al puerto 8103 porque el Gateway actual no tiene proxy WebSocket.
- La presencia depende de heartbeat cada 25 segundos y del servicio Redis.
- No se implementa edición/eliminación de proyectos ni eliminación de tareas porque esos endpoints no existen en la rama actual.

## Pruebas recomendadas
1. Registrar dos usuarios Miembro.
2. Iniciar sesión como Líder (si existe una cuenta asignada por administración).
3. Crear un proyecto.
4. Crear una tarea asignada al ID de uno de los Miembros.
5. Iniciar sesión como ese Miembro y cambiar el estado.
6. Comprobar la notificación del Líder y el historial.
7. Revisar presencia con dos sesiones abiertas.

La interfaz muestra errores HTTP y mensajes de validación devueltos por el backend; no genera datos ficticios.


## Corrección v4 del formulario de autenticación
- La pantalla inicial muestra exclusivamente el formulario de inicio de sesión.
- Al pulsar «Crear cuenta», cambia el título, aparece el campo «Nombre completo» y se muestra la nota sobre el rol Miembro.
- Al volver a «Iniciar sesión», el campo de nombre se oculta, se deshabilita y deja de ser obligatorio.
- El registro no envía un rol elegido por el navegador: el backend determina el rol permitido.


## Versión 5: selección de rol para pruebas
El formulario de registro incluye un selector de rol (`Miembro`, `Lider`, `Admin`) y envía el valor en la propiedad `rol` al endpoint de registro. El selector se oculta y deshabilita durante el inicio de sesión.

**Advertencia:** esta selección permite elevar privilegios desde el registro. Úsala únicamente en el entorno local de pruebas. Antes de desplegar, el backend debe impedir que usuarios públicos se registren como `Admin` o `Lider`, o proteger esta capacidad con una autorización administrativa.
