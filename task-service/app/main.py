
from fastapi import FastAPI, Depends
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.database import SessionLocal, engine, Base, get_db
from app import models
from app.models import Proyecto, Tarea, ProyectoIntegrante
from app.routers import projects, tasks, notifications


Base.metadata.create_all(bind=engine)


# Migración compatible y no destructiva:
# registra líderes y responsables actuales como integrantes.
with SessionLocal() as _db:
    integrantes_existentes = set(
        _db.execute(
            select(
                ProyectoIntegrante.id_proyecto,
                ProyectoIntegrante.id_usuario
            )
        ).all()
    )

    for _p in _db.execute(select(Proyecto)).scalars():
        relacion = (_p.id, _p.id_lider)

        if relacion not in integrantes_existentes:
            _db.add(
                ProyectoIntegrante(
                    id_proyecto=_p.id,
                    id_usuario=_p.id_lider
                )
            )
            integrantes_existentes.add(relacion)

    for _t in _db.execute(select(Tarea)).scalars():
        relacion = (_t.id_proyecto, _t.id_asignado)

        if relacion not in integrantes_existentes:
            _db.add(
                ProyectoIntegrante(
                    id_proyecto=_t.id_proyecto,
                    id_usuario=_t.id_asignado
                )
            )
            integrantes_existentes.add(relacion)

    _db.commit()


app = FastAPI(title="Task Service")

app.include_router(projects.router)
app.include_router(tasks.router)
app.include_router(notifications.router)


@app.get("/")
def health_check(db: Session = Depends(get_db)):
    return {
        "status": "ok",
        "service": "Task Service conectado a PostgreSQL"
    }
