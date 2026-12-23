# FileBrowser

FileBrowser is a web page for the files on a server. SignalBox shows how full that server's disk is, on the **Files** card. The bar turns amber at 80% and red at 90%. The card also says how many share links there are.

To connect it, open **Settings → Services → Files → FileBrowser**, enter FileBrowser's address with the username and password you sign in with, and press **Test and save**. SignalBox signs in once an hour at most and uses the same session in between.

## Docker Compose

If you don't have FileBrowser yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  filebrowser:
    image: filebrowser/filebrowser:latest
    container_name: filebrowser
    restart: unless-stopped
    volumes:
      - /mnt/media:/srv    # the folder you want to browse
      - filebrowser_database:/database
      - filebrowser_config:/config
    ports:
      - 8080:80

volumes:
  filebrowser_database:
  filebrowser_config:
```

Once it's running, open `http://<server-ip>:8080`. Sign in as `admin`. The first password is random, and `docker logs filebrowser` only shows it once, so copy it right away. It runs as user `1000`, which needs to be allowed to read the folder you give it.
