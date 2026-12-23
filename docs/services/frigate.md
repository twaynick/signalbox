# Frigate

Frigate records your cameras and recognizes what's in the picture, using a Coral or a GPU. SignalBox shows what each camera sees right now and what Frigate spotted recently.

## Connect it

Frigate has two ports. I'd use `8971`, because it has a sign-in:

1. In Frigate, go to **Settings → Users** and make a user for SignalBox. The viewer role is enough.
2. In SignalBox, open **Settings → Services → Home → Frigate** and enter `https://your-frigate:8971` with that username and password.
3. Press **Test and save**.

Frigate uses a self-signed certificate on that port. SignalBox reads it the first time and only trusts that one from then on, which is why the test says "Trusted its certificate". If you change the certificate later, SignalBox won't connect until you save Frigate again. That way, nobody can swap in a different server without you noticing.

The other port is `5000`, which has no sign-in. If you use that one, leave the username and password empty. Anyone who can reach port 5000 can see your cameras, so make sure it's not reachable from outside your network.

## The Cameras card

You get the latest picture from every camera, updated every 15 seconds. Click a camera to open it in Frigate. If one isn't sending video, it's red and says offline.

Under the cameras are the latest detections (person, car, dog and so on), with the name if Frigate recognized a face or a plate. The card also shows how full the recordings drive is, how fast your detector is, and whether there's a newer Frigate.

Only admins see this card. SignalBox won't give the pictures to anyone else, even if they have the address.

## Docker Compose

If you don't have Frigate yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  frigate:
    image: ghcr.io/blakeblackshear/frigate:stable
    container_name: frigate
    restart: unless-stopped
    stop_grace_period: 30s
    shm_size: 512mb    # raise this if you have a lot of cameras
    environment:
      - FRIGATE_RTSP_PASSWORD=change-me
    volumes:
      - /etc/localtime:/etc/localtime:ro
      - ./config:/config
      - ./storage:/media/frigate
      - type: tmpfs
        target: /tmp/cache
        tmpfs:
          size: 1000000000
    ports:
      - 8971:8971        # web page, with sign-in
      - 8554:8554        # camera streams
      - 8555:8555/tcp    # live view
      - 8555:8555/udp
    # Uncomment what you have:
    # devices:
    #   - /dev/bus/usb:/dev/bus/usb                  # USB Coral
    #   - /dev/dri/renderD128:/dev/dri/renderD128    # Intel or AMD graphics
```

Once it's running, open `https://<server-ip>:8971`. It has to be https. Sign in as `admin` with the random password that `docker logs frigate` shows. Then add your cameras to Frigate's config.
