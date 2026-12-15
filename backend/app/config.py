from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Road Hazard Reporting API"
    api_prefix: str = "/api/v1"
    database_url: str
    jwt_secret_key: str = "change-this-development-secret-before-deploying"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    upload_dir: str = "uploads"
    max_upload_bytes: int = 8 * 1024 * 1024
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"
    overpass_url: str = "https://overpass-api.de/api/interpreter"
    overpass_fallback_urls: str = "https://overpass.private.coffee/api/interpreter,https://maps.vk.com/osm/tools/overpass/api/interpreter"
    nominatim_url: str = "https://nominatim.openstreetmap.org/reverse"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def overpass_endpoint_list(self) -> list[str]:
        endpoints = [self.overpass_url, *self.overpass_fallback_urls.split(",")]
        return list(dict.fromkeys(endpoint.strip() for endpoint in endpoints if endpoint.strip()))


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
