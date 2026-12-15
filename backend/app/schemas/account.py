import re
from pydantic import BaseModel, Field, field_validator

class PasswordBase(BaseModel):
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value):
        if len(value.encode()) > 72 or not all(re.search(pattern, value) for pattern in (r"[a-z]", r"[A-Z]", r"[0-9]")):
            raise ValueError("密碼須含大小寫字母與數字，且不超過 72 位元組")
        return value

class RegisterInput(PasswordBase):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9_]+$")

class RecoverInput(PasswordBase):
    recovery_code: str = Field(min_length=32, max_length=128)

class RotateCodeInput(BaseModel):
    current_password: str
