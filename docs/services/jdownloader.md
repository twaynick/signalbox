# JDownloader

SignalBox reaches JDownloader 2 through your My.JDownloader account, the same way the JDownloader website does.

1. In JDownloader, open **Settings → My.JDownloader** and sign in to your account.
2. In SignalBox, open **Settings → Services → Downloads → JDownloader**. Leave the address as it is, and enter your My.JDownloader email and password.
3. If you have more than one JDownloader on that account, type the name of the one you want in **JDownloader name**.
4. Press **Test and save**.

Your password never leaves SignalBox. My.JDownloader signs requests with keys made from the password, so SignalBox only sends your email and the signed requests.

JDownloader's downloads are on the **Downloads** card and page with everything else, including their speed and time left, and finished ones are in the history. The pause and resume buttons work too, but JDownloader can only pause everything at once, so a single download doesn't have a pause button. You can remove one from the Downloads page. If it isn't finished, what's there so far is deleted.

## Docker Compose

If you don't have JDownloader yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  jdownloader:
    image: jlesage/jdownloader-2:latest
    container_name: jdownloader
    restart: unless-stopped
    environment:
      - USER_ID=1000
      - GROUP_ID=1000
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /mnt/media/downloads:/output
    ports:
      - 5800:5800
```

JDownloader's window opens in your browser at `http://<server-ip>:5800`. You only need that to sign in to My.JDownloader, because SignalBox doesn't use this port.
