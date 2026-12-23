# Komga

Komga is a media server for comics and manga. You can see what you're reading on the dashboard, and read it in SignalBox.

## Connect it

1. In Komga, click your account (top right), go to **API Keys** and press **Generate**. You need Komga 1.13 or newer for this.
2. In SignalBox, open **Settings → Services → Books → Komga**, enter its address (usually port `25600`), paste the key and press **Test and save**.

The key works as your Komga user, so SignalBox only sees the libraries you can. On the **Reading** card you'll find the books you're in the middle of, the newest series, and how many series and books you have.

## Reading in SignalBox

Tap a cover to open it in SignalBox's reader. If it's a series, it starts with the first book you haven't finished.

For comics, tap the right side, press → or drag the slider to turn the page. SignalBox also saves the pages you've read in Komga, so its own reader and apps know where you are. EPUBs show one chapter at a time, with buttons for the text size and page color, and PDFs open in your browser's PDF viewer. The [Kavita page](/docs/services/kavita/) has more about the reader, since it's the same one.

## Docker Compose

If you don't have Komga yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  komga:
    image: gotson/komga:latest
    container_name: komga
    restart: unless-stopped
    user: "1000:1000"
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/comics:/data
    ports:
      - 25600:25600
```

Komga runs as your own user in this file, so create its folder before you start it:

```sh
mkdir config
```

Once it's running, open `http://<server-ip>:25600`. Your comics are under `/data`.
