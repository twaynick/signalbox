# Calibre-Web

If you use Calibre-Web (or Calibre-Web Automated) for your ebooks, SignalBox can show your newest ones and open them. It gets them from Calibre-Web's OPDS feed, the same one e-reader apps use.

In SignalBox, open **Settings → Services → Books → Calibre-Web** and enter its address (usually port `8083`) with the username and password you sign in with. You can leave both empty if you've turned on anonymous browsing. Then press **Test and save**.

The books are in the **Recently added** row on the Reading card, with your total number of books and series. Click one to read it in SignalBox. It opens the EPUB if there is one, then a CBZ, then a PDF.

SignalBox remembers your place in those books, but Calibre-Web has nowhere to share reading progress. That's why they don't show in **Continue reading**. Kavita, Komga and BookOrbit do support that. To send a book to your e-reader, use Calibre-Web itself.

## Docker Compose

If you don't have Calibre-Web yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  calibre-web:
    image: lscr.io/linuxserver/calibre-web:latest
    container_name: calibre-web
    restart: unless-stopped
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/calibre:/books
    ports:
      - 8083:8083
```

Once it's running, open `http://<server-ip>:8083`. Sign in as `admin` with the password `admin123` and change it. When it asks where your Calibre library is, enter `/books`. That folder has to have a `metadata.db` in it, which you get from Calibre on your computer.
