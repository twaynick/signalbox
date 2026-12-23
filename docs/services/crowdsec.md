# CrowdSec

CrowdSec finds attacks in your logs and blocks the addresses they come from.

On the machine running it, run `cscli bouncers add signalbox` and copy the key it prints. Then open **Settings → Services → Security → CrowdSec** in SignalBox, enter the address of the local API (usually port `8080`), paste the key and press **Test and save**.

The **CrowdSec** card shows how many addresses are blocked and the most common reasons, along with the ones your own machines caught most recently. The key can only read decisions, so you can't add or remove a block from here.

## Docker Compose

If you don't have CrowdSec yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  crowdsec:
    image: crowdsecurity/crowdsec:latest
    container_name: crowdsec
    restart: always
    environment:
      - TZ=Etc/UTC
      - COLLECTIONS=crowdsecurity/linux
    volumes:
      - ./config:/etc/crowdsec
      - ./data:/var/lib/crowdsec/data
      - /var/log:/var/log:ro    # the logs it reads
    ports:
      - 8080:8080
```

Then make SignalBox's key with `docker exec crowdsec cscli bouncers add signalbox`.

This watches the machine's own sign-in logs. If you run a web server, add its collection too, like `COLLECTIONS=crowdsecurity/linux crowdsecurity/nginx`. CrowdSec only finds the attacks. To block them, you also need one of its [bouncers](https://docs.crowdsec.net/u/bouncers/intro). Keep port 8080 inside your network.
