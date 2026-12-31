# ntfy

ntfy sends push notifications to your phone from scripts and services. SignalBox can show the latest ones on your dashboard, and it can also send its own alerts through ntfy.

> If you only want SignalBox's alerts on your own phone, you don't need ntfy. Turn on [notifications](/docs/notifications/) on your Account page instead.

## Connect it

1. In SignalBox, open **Settings → Services → Everyday → ntfy** and enter your ntfy server's address.
2. In **Topics to show**, list the topics you want on the dashboard with commas between them, like `backups, homelab`.
3. To get SignalBox's alerts, put a topic in **Send SignalBox alerts to**, like `signalbox`, and subscribe to it in the ntfy app.
4. If any of those topics need a sign-in, make an access token in the ntfy web app (**Account → Access tokens**) and paste it in. It has to be able to read the topics you show and write to the alert topic. If they're all open, leave it empty.
5. Press **Test and save**. If you set an alert topic, you'll get a "SignalBox is connected" notification.

The **Notifications** card has the messages from the last two days. Urgent ones (priority 5) have a red dot, and high priority ones (4) have an amber one. If a message has a click link, there's an **Open** link next to it. SignalBox never posts to the topics it shows, only to the alert topic.

## SignalBox's alerts

SignalBox checks your services every minute. It sends an alert when:

- a service stops answering twice in a row, so a quick restart doesn't wake you up (tap the alert to open the service)
- that service is back
- the VPN behind Gluetun stops, a monitor goes down in Uptime Kuma or Gatus, or a Proxmox node goes offline (and again when it's fixed)
- Home Assistant reports smoke, gas, a water leak or an alarm going off
- a download is stuck on its way into Radarr or Sonarr
- Radarr or Sonarr reports an error of its own
- someone reports a problem in Seerr
- someone's request is waiting for your approval, here or in Seerr, Pulsarr or Ombi
- a library disk is almost full, which you only hear about again if it had room in between
- there's a new version of SignalBox

Apart from the requests, which are on the Requests page, you can also see all of these under the bell at the top of SignalBox, even without ntfy.

## Docker Compose

If you don't have ntfy yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  ntfy:
    image: binwiederhier/ntfy:latest
    container_name: ntfy
    restart: unless-stopped
    command: serve
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./cache:/var/cache/ntfy
      - ./config:/etc/ntfy
    ports:
      - 80:80
```

Once it's running, open `http://<server-ip>`. If something else already uses port 80, change the left side, like `8090:80`. By default, anyone who can reach it can read and send messages, so set up access control before you open it to the internet.
