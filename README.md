# Sistema de Gestión de Tareas Colaborativo (Microservicios)

Bienvenido al repositorio oficial del **Proyecto 4: Sistema de Gestión de Tareas**. Este sistema está diseñado bajo una **arquitectura de microservicios**, utilizando tecnologías modernas para garantizar escalabilidad, seguridad y comunicación en tiempo real.

## Arquitectura del Proyecto

El sistema está compuesto por 4 microservicios independientes, orquestados mediante **Docker Compose**, y utiliza **Redis** como caché y bus de eventos (Pub/Sub).

*   **API Gateway:** Punto único de entrada y validación de JWT *(En desarrollo)*.
*   **auth-service:** Registro, login y emisión de tokens JWT.
*   **task-service:** CRUD de proyectos y tareas (Patrón Cache-Aside con Redis).
*   **notification-service:** Envío de notificaciones en tiempo real (WebSockets + Redis Pub/Sub).
*   **presence-service:** Gestión del estado de usuarios en línea.

## Stack Tecnológico

*   **Backend:** Python 3.11 + FastAPI
*   **Base de Datos:** PostgreSQL 15
*   **Caché y Mensajería:** Redis 7
*   **Contenerización:** Docker & Docker Compose
*   **Seguridad:** JWT (JSON Web Tokens)

---

## Guía de Instalación Rápida

Sigue estos pasos para levantar el entorno completo en tu computadora.

### Requisitos Previos
1. Tener instalado **Git**.
2. Tener instalado y abierto **Docker Desktop** (debe decir "Engine running").

### Pasos

**1. Clonar el repositorio:**
```bash
git clone https://github.com/Paulina-Ramirez/Tareas-Micros.git
cd Tareas-Micros
```

**2. Levantar la infraestructura:**
```bash
docker-compose up --build
```
**3.Verificar que todo esté funcionando 
Abre tu navegador y visita los siguientes puertos. Deberías ver un mensaje {"status": "ok"} en cada uno:

http://localhost:8001 - Auth Service

http://localhost:8002 - Task Service

http://localhost:8003 - Notification Service

http://localhost:8004 - Presence Service

**4.Detener el entorno
Presiona Ctrl + C en la terminal o ejecuta: 
```bash
docker-compose down
```

## Actualización: integrantes de proyectos y gestión de tareas

Esta versión incorpora la relación `proyecto_integrantes`.

- Al iniciar `task-service`, `create_all()` crea la tabla nueva sin borrar tablas existentes.
- Una migración idempotente registra como integrantes a cada líder y a los usuarios que ya tienen tareas en cada proyecto.
- Admin y el líder del proyecto pueden consultar, agregar y retirar integrantes. Solo se pueden agregar usuarios con rol Miembro; el líder queda asociado automáticamente.
- No se permite retirar a una persona que aún tenga tareas asignadas; primero deben reasignarse o eliminarse esas tareas.
- Los formularios de creación y edición de tareas muestran únicamente integrantes del proyecto seleccionado.
- El backend valida la pertenencia, independientemente de la interfaz.

### Actualizar el contenedor sin borrar datos

Haz primero el respaldo de PostgreSQL. Con el proyecto abierto en esta carpeta y el nombre de proyecto Docker que ya usabas, reconstruye únicamente el servicio de tareas:

```powershell
docker compose -p tareas-presence-test up -d --build task-service
```

No ejecutes `docker compose down -v` ni cambies el nombre del proyecto Compose: el volumen `tareas-presence-test_postgres_data` contiene los datos actuales.

Esta actualización fue revisada con compilación estática de Python y validación sintáctica de JavaScript. Debe probarse en el entorno Docker real antes de darla por validada funcionalmente.
