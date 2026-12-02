from pydantic import BaseModel, EmailStr, Field
from typing import Literal

class UsuarioRegistro(BaseModel):
    nombre: str
    email: EmailStr
    password: str
    rol: Literal["Admin", "Lider", "Miembro"] = Field(default="Miembro")

class UsuarioLogin(BaseModel):
    email: EmailStr
    password: str

class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    rol: str