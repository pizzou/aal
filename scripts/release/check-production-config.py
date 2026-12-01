#!/usr/bin/env python3
"""Check the production Compose template without contacting running services."""

import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
compose = yaml.safe_load((ROOT / "docker-compose.production.yml").read_text())
services = compose["services"]
backend = services["backend"]["environment"]
example = dict(re.findall(
    r"^([A-Z][A-Z0-9_]*)=(.*)$",
    (ROOT / ".env.production.example").read_text(),
    re.MULTILINE,
))

checks = [
    (backend.get("SPRING_PROFILES_ACTIVE") == "prod", "Backend must use the prod profile"),
    ("ports" not in services["postgres"], "PostgreSQL must stay on the Compose network"),
    ("ports" not in services["redis"], "Redis must stay on the Compose network"),
    ("ports" not in services["backend"], "Backend must run behind the proxy"),
    (
        example.get("SPRING_DATASOURCE_USERNAME")
        and example.get("SPRING_FLYWAY_USERNAME")
        and example["SPRING_DATASOURCE_USERNAME"] != example["SPRING_FLYWAY_USERNAME"],
        "Use separate runtime and Flyway roles in the production environment template",
    ),
]
for key in ("JWT_SECRET", "SPRING_DATASOURCE_PASSWORD", "SPRING_FLYWAY_PASSWORD", "BREVO_API_KEY"):
    checks.append((
        bool(re.fullmatch(r"\$\{" + key + r":\?[^}]+\}", str(backend.get(key, "")))),
        f"Compose must require {key}",
    ))
for name, service in services.items():
    for volume in service.get("volumes", []):
        source = volume.split(":", 1)[0]
        if source.startswith("./"):
            checks.append(((ROOT / source).exists(), f"{name} mount source is missing: {source}"))

failures = [message for passed, message in checks if not passed]
if failures:
    sys.exit("\n".join(failures))
print(f"Production Compose template passed {len(checks)} configuration checks.")
