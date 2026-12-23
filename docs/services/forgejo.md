# Forgejo

Forgejo is a community fork of Gitea, and it connects the same way.

In Forgejo, open **Settings → Applications** and generate a token with read access to repositories, issues and your user. Then open **Settings → Services → Code → Forgejo** in SignalBox, enter Forgejo's address, paste the token and press **Test and save**.

The **Code** card shows your repos, open pull requests and issues. If you use Gitea too, both are on that card.

## Docker Compose

If you don't have Forgejo yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. It uses SQLite, which is plenty at home.

```yaml
services:
  forgejo:
    image: codeberg.org/forgejo/forgejo:17
    container_name: forgejo
    restart: always
    environment:
      - USER_UID=1000
      - USER_GID=1000
    volumes:
      - ./forgejo:/data
      - /etc/localtime:/etc/localtime:ro
    ports:
      - 3000:3000
      - 222:22    # git over SSH
```

Once it's running, open `http://<server-ip>:3000` to set it up. The first person to register is the admin.
