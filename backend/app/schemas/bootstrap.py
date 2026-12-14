from pydantic import BaseModel, Field


class BootstrapInput(BaseModel):
    setup_code: str = Field(min_length=12)
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9_]+$")
    password: str = Field(min_length=8, max_length=72)
    store_name: str = Field(min_length=1, max_length=100)
    store_account: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9_]+$")
    pin: str = Field(pattern=r"^[0-9]{6,8}$")
