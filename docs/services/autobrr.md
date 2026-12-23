# autobrr

autobrr watches IRC announce channels and grabs releases that match your filters as soon as they're posted.

To connect it, make a key in autobrr under **Settings → API keys**. Then open **Settings → Services → Downloads → autobrr** in SignalBox, enter autobrr's address (usually port `7474`), paste the key and press **Test and save**.

The **autobrr** card counts the releases it has seen, grabbed, rejected and failed on. Under that are the latest ones and what happened to each.

## Docker Compose

If you don't have autobrr yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  autobrr:
    image: ghcr.io/autobrr/autobrr:latest
    container_name: autobrr
    restart: unless-stopped
    user: "1000:1000"
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
    ports:
      - 7474:7474
```

autobrr runs as your own user in this file, so create its folder before you start it:

```sh
mkdir config
```

Once it's running, open `http://<server-ip>:7474`.
