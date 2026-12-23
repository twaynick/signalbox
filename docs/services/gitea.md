# Gitea

SignalBox can show your open pull requests and issues from Gitea, the self-hosted Git server.

1. In Gitea, open **Settings → Applications** and generate a token with read access to repositories, issues and your user.
2. In SignalBox, open **Settings → Services → Code → Gitea**, enter Gitea's address (usually port `3000`), paste the token and press **Test and save**.

They're on the **Code** card, newest first, with the number of repos you have. Click one to open it in Gitea.

## Docker Compose

If you don't have Gitea yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. It uses SQLite, which is plenty at home.

```yaml
services:
  gitea:
    image: docker.gitea.com/gitea:latest
    container_name: gitea
    restart: always
    environment:
      - USER_UID=1000
      - USER_GID=1000
    volumes:
      - ./gitea:/data
      - /etc/localtime:/etc/localtime:ro
    ports:
      - 3000:3000
      - 222:22    # git over SSH
```

Once it's running, open `http://<server-ip>:3000` to set it up. The first person to register is the admin.
