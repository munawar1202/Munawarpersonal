from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str
    s3_bucket: str
    # Set only for local S3-compatible storage. Unset on AWS, where boto3 finds S3 and its credentials itself.
    s3_endpoint_url: str | None = None
    # Address used inside upload/view links when clients reach storage differently than the server does
    # (local dev: the server uses a container name, the phone uses the laptop's address).
    s3_public_endpoint_url: str | None = None


settings = Settings()
