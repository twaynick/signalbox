# Tandoor Recipes

SignalBox can show this week's meal plan and your newest recipes from Tandoor on the **Meals** card.

In Tandoor, open **Settings → API** and generate a token. Read access is enough. Then open **Settings → Services → Everyday → Tandoor Recipes** in SignalBox, enter Tandoor's address, paste the token and press **Test and save**.

If you use Mealie too, both are on that card, and each recipe opens in the app it came from.

## Docker Compose

If you don't have Tandoor yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file includes the Postgres database it needs.

```yaml
services:
  tandoor:
    image: vabene1111/recipes:latest
    container_name: tandoor
    restart: always
    depends_on:
      db:
        condition: service_healthy
    environment:
      - TZ=Etc/UTC
      - SECRET_KEY=change-this-to-a-long-random-secret
      - ALLOWED_HOSTS=*
      - DB_ENGINE=django.db.backends.postgresql
      - POSTGRES_HOST=db
      - POSTGRES_PORT=5432
      - POSTGRES_DB=djangodb
      - POSTGRES_USER=djangouser
      - POSTGRES_PASSWORD=change-this-password
    volumes:
      - staticfiles:/opt/recipes/staticfiles
      - ./mediafiles:/opt/recipes/mediafiles
    ports:
      - 8080:80

  db:
    image: postgres:16-alpine
    container_name: tandoor-db
    restart: always
    environment:
      - POSTGRES_DB=djangodb
      - POSTGRES_USER=djangouser
      - POSTGRES_PASSWORD=change-this-password    # the same as above
    volumes:
      - ./postgresql:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U djangouser -d djangodb"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  staticfiles:
```

Make the secret key with `openssl rand -hex 32`. Once it's running, open `http://<server-ip>:8080`.
