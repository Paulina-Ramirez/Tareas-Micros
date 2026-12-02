from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cache import (
    K_PROYECTOS_TODOS, cache_delete, cache_get, cache_set, k_proyectos_usuario, k_tareas_proyecto,
)
from app.database import get_db
from app.dependencies import (
    ROL_ADMIN, ROL_LIDER, ROL_MIEMBRO, UsuarioActual, get_current_user, require_roles,
)
from app.events import CANAL_PROYECTO_CREADO, crear_notificacion, publish_event
from app.models import Proyecto, Tarea, ProyectoIntegrante, usuarios
from app.schemas import ProyectoCreate, ProyectoResponse, IntegranteCreate, IntegranteResponse, UsuarioDisponibleResponse
from app.users import validar_lider, obtener_usuario

router = APIRouter(prefix="/projects", tags=["Proyectos"])


def _proyecto_o_404(db: Session, id_proyecto: int) -> Proyecto:
    proyecto = db.get(Proyecto, id_proyecto)
    if proyecto is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"El proyecto {id_proyecto} no existe")
    return proyecto


@router.post("/", response_model=ProyectoResponse, status_code=status.HTTP_201_CREATED)
def crear_proyecto(
    datos: ProyectoCreate,
    db: Session = Depends(get_db),
    user: UsuarioActual = Depends(require_roles(ROL_ADMIN, ROL_LIDER)),
):
    # 1) Autorización + determinar quién será el líder
    if user.rol == ROL_LIDER:
        if datos.id_lider is not None and datos.id_lider != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Un Líder solo puede crear proyectos a su propio nombre",
            )
        id_lider = user.id
    else:  # Admin
        if datos.id_lider is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El Admin debe indicar id_lider",
            )
        validar_lider(db, datos.id_lider)
        id_lider = datos.id_lider

    # 2) BD: proyecto (+ notificación si un Admin se lo asigna a un Líder),
    #    todo en una sola transacción
    proyecto = Proyecto(nombre=datos.nombre.strip(), id_lider=id_lider)
    db.add(proyecto)
    db.flush()
    db.add(ProyectoIntegrante(id_proyecto=proyecto.id, id_usuario=id_lider))  # para obtener proyecto.id

    notificacion = None
    if id_lider != user.id:
        notificacion = crear_notificacion(
            db, id_lider, f"Se te asignó como líder del proyecto '{proyecto.nombre}'"
        )
    id_proyecto, nombre, id_notificacion = (
        proyecto.id, proyecto.nombre, notificacion.id if notificacion else None,
    )
    db.commit()
    db.refresh(proyecto)

    # 3) Caché: invalidar las listas afectadas
    cache_delete(k_proyectos_usuario(id_lider), K_PROYECTOS_TODOS)

    # 4) Evento (solo si hay a quién avisar)
    if notificacion is not None:
        publish_event(CANAL_PROYECTO_CREADO, {
            "id_proyecto": id_proyecto,
            "nombre": nombre,
            "id_destinatario": id_lider,
            "id_actor": user.id,
            "id_notificacion": id_notificacion,
            "mensaje": f"Se te asignó como líder del proyecto '{nombre}'",
        })

    return proyecto


@router.get("/", response_model=List[ProyectoResponse])
def listar_proyectos(
    db: Session = Depends(get_db),
    user: UsuarioActual = Depends(get_current_user),
):
    """Admin: todos. Líder: los suyos. Miembro: aquellos donde tiene tareas."""
    key = K_PROYECTOS_TODOS if user.rol == ROL_ADMIN else k_proyectos_usuario(user.id)

    en_cache = cache_get(key)  # Cache Hit
    if en_cache is not None:
        return en_cache

    # Cache Miss → PostgreSQL
    stmt = select(Proyecto).order_by(Proyecto.id)
    if user.rol == ROL_LIDER:
        stmt = stmt.where(Proyecto.id_lider == user.id)
    elif user.rol == ROL_MIEMBRO:
        stmt = (select(Proyecto).join(ProyectoIntegrante, ProyectoIntegrante.id_proyecto == Proyecto.id)
                .where(ProyectoIntegrante.id_usuario == user.id).order_by(Proyecto.id))
    proyectos = db.execute(stmt).scalars().all()

    resultado = [ProyectoResponse.model_validate(p).model_dump(mode="json") for p in proyectos]
    cache_set(key, resultado)
    return resultado


@router.get("/{id_proyecto}/members", response_model=List[IntegranteResponse])
def listar_integrantes(id_proyecto: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    proyecto = _proyecto_o_404(db, id_proyecto)
    if user.rol == ROL_LIDER and proyecto.id_lider != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No puedes consultar integrantes de otro proyecto")
    if user.rol == ROL_MIEMBRO and db.execute(select(ProyectoIntegrante).where(ProyectoIntegrante.id_proyecto == id_proyecto, ProyectoIntegrante.id_usuario == user.id)).scalar_one_or_none() is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No perteneces a este proyecto")
    rows = db.execute(select(usuarios.c.id, usuarios.c.nombre, usuarios.c.email, usuarios.c.rol)
        .join(ProyectoIntegrante, ProyectoIntegrante.id_usuario == usuarios.c.id)
        .where(ProyectoIntegrante.id_proyecto == id_proyecto).order_by(usuarios.c.nombre)).all()
    return [IntegranteResponse(id_usuario=r.id, nombre=r.nombre, email=r.email, rol=r.rol) for r in rows]


@router.get("/{id_proyecto}/available-users", response_model=List[UsuarioDisponibleResponse])
def usuarios_disponibles(id_proyecto: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(require_roles(ROL_ADMIN, ROL_LIDER))):
    proyecto = _proyecto_o_404(db, id_proyecto)
    if user.rol == ROL_LIDER and proyecto.id_lider != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo puedes administrar integrantes de tus proyectos")
    rows = db.execute(select(usuarios.c.id, usuarios.c.nombre, usuarios.c.email, usuarios.c.rol)
        .where(usuarios.c.rol == ROL_MIEMBRO)
        .where(~select(ProyectoIntegrante.id).where(
            ProyectoIntegrante.id_proyecto == id_proyecto,
            ProyectoIntegrante.id_usuario == usuarios.c.id
        ).exists())
        .order_by(usuarios.c.nombre)).all()
    return [UsuarioDisponibleResponse(id=r.id, nombre=r.nombre, email=r.email, rol=r.rol) for r in rows]


@router.post("/{id_proyecto}/members", status_code=status.HTTP_201_CREATED)
def agregar_integrante(id_proyecto: int, datos: IntegranteCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(require_roles(ROL_ADMIN, ROL_LIDER))):
    proyecto = _proyecto_o_404(db, id_proyecto)
    if user.rol == ROL_LIDER and proyecto.id_lider != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo puedes administrar integrantes de tus proyectos")
    persona = obtener_usuario(db, datos.id_usuario)
    if persona.rol != ROL_MIEMBRO:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Solo se pueden agregar usuarios con rol Miembro")
    existente = db.execute(select(ProyectoIntegrante).where(ProyectoIntegrante.id_proyecto == id_proyecto, ProyectoIntegrante.id_usuario == datos.id_usuario)).scalar_one_or_none()
    if existente:
        raise HTTPException(status.HTTP_409_CONFLICT, "El usuario ya pertenece al proyecto")
    db.add(ProyectoIntegrante(id_proyecto=id_proyecto, id_usuario=datos.id_usuario))
    db.commit()
    cache_delete(k_proyectos_usuario(datos.id_usuario), K_PROYECTOS_TODOS)
    return {"detail": "Integrante agregado", "id_usuario": datos.id_usuario}


@router.delete("/{id_proyecto}/members/{id_usuario}")
def quitar_integrante(id_proyecto: int, id_usuario: int, db: Session = Depends(get_db), user: UsuarioActual = Depends(require_roles(ROL_ADMIN, ROL_LIDER))):
    proyecto = _proyecto_o_404(db, id_proyecto)
    if user.rol == ROL_LIDER and proyecto.id_lider != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo puedes administrar integrantes de tus proyectos")
    if id_usuario == proyecto.id_lider:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No se puede retirar al líder del proyecto")
    miembro = db.execute(select(ProyectoIntegrante).where(ProyectoIntegrante.id_proyecto == id_proyecto, ProyectoIntegrante.id_usuario == id_usuario)).scalar_one_or_none()
    if miembro is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El usuario no pertenece al proyecto")
    # Evita dejar tareas asignadas a alguien que ya no pertenece al proyecto.
    if db.execute(select(Tarea.id).where(Tarea.id_proyecto == id_proyecto, Tarea.id_asignado == id_usuario).limit(1)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "No puedes retirar a un integrante que tiene tareas asignadas. Reasigna o elimina sus tareas primero.")
    db.delete(miembro); db.commit()
    cache_delete(k_proyectos_usuario(id_usuario), k_tareas_proyecto(id_proyecto), K_PROYECTOS_TODOS)
    return {"detail": "Integrante retirado", "id_usuario": id_usuario}
