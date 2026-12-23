# Storyteller

Storyteller matches your ebooks with their audiobooks, so you can switch between reading and listening. SignalBox shows which books are ready.

In SignalBox, open **Settings → Services → Books → Storyteller**, enter its address (usually port `8001`) with your Storyteller username and password, and press **Test and save**. SignalBox signs in once and keeps that session for a while.

The **Storyteller** card counts your books, how many are synced and how many are still processing. The latest ones are listed with their status.

## Docker Compose

If you don't have Storyteller yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  storyteller:
    image: registry.gitlab.com/storyteller-platform/storyteller:latest
    container_name: storyteller
    restart: unless-stopped
    environment:
      - STORYTELLER_SECRET_KEY=change-this-to-a-long-random-secret
    volumes:
      - ./data:/data
    ports:
      - 8001:8001
```

Make the secret with `openssl rand -base64 32`. Once it's running, open `http://<server-ip>:8001`. Matching a book with its audio takes a lot of CPU, so run it on a fast machine if you can.
