from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str
    s3_bucket: str
    # Set only for local MinIO. Unset on AWS, where boto3 finds S3 and its credentials itself.
    s3_endpoint_url: str | None = None


settings = Settings()
