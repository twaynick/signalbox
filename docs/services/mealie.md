# Mealie

If you plan your meals in Mealie, SignalBox can put this week's plan on the dashboard.

1. In Mealie, open your profile (bottom left), go to **API Tokens** and generate one.
2. In SignalBox, open **Settings → Services → Everyday → Mealie**, enter Mealie's address (usually port `9000`), paste the token and press **Test and save**.

The **Meals** card has today and the next six days. Click a meal to open its recipe in Mealie. Your newest recipes are below that with their photos, and the corner of the card says how many you have.

Mealie keeps a separate plan for each household. You'll see the one for the user who made the token.

## Docker Compose

If you don't have Mealie yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  mealie:
    image: ghcr.io/mealie-recipes/mealie:latest
    container_name: mealie
    restart: always
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - ALLOW_SIGNUP=false
      - BASE_URL=http://192.168.1.20:9925    # the address you'll open it at
    volumes:
      - mealie-data:/app/data
    ports:
      - 9925:9000

volumes:
  mealie-data:
```

Once it's running, open `http://<server-ip>:9925`. Use that port in SignalBox too. The first sign-in is `changeme@example.com` with the password `MyPassword`, so change both.
