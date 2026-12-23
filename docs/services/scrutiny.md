# Scrutiny

Scrutiny reads the SMART data from your hard drives and SSDs, so you can replace a drive before it dies.

Its API has no sign-in, so there's no key. In SignalBox, open **Settings → Services → Monitoring → Scrutiny**, enter the address of its web app (usually port `8080`) and press **Test and save**. The test says how many drives it found. You don't have to change anything about the collectors on your machines.

The **Drives** card has every drive with its name, model, size, temperature and how long it's been powered on. "Failing" drives are at the top in red, and didn't pass their own SMART check. "Watch" drives are amber. Those passed SMART, but went over one of Scrutiny's stricter limits, which are based on real-world failure rates.

SignalBox uses the friendly names you've given drives in Scrutiny, and leaves out the ones you've archived.

## Docker Compose

If you don't have Scrutiny yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. It's one container, and it includes the collector for the drives in this machine.

```yaml
services:
  scrutiny:
    image: ghcr.io/analogj/scrutiny:latest-omnibus
    container_name: scrutiny
    restart: unless-stopped
    cap_add:
      - SYS_RAWIO
      - SYS_ADMIN    # only needed for NVMe drives
    volumes:
      - /run/udev:/run/udev:ro
      - ./config:/opt/scrutiny/config
      - ./influxdb:/opt/scrutiny/influxdb
    ports:
      - 8080:8080
    devices:         # list your own drives here
      - /dev/sda
      - /dev/sdb
```

Run `lsblk -d` to see what your drives are called. Docker won't start the container if you list one that isn't there. For an NVMe drive, add `/dev/nvme0`.

Once it's running, open `http://<server-ip>:8080`. It checks the drives once a day at midnight. To check them right away, run `docker exec scrutiny /opt/scrutiny/bin/scrutiny-collector-metrics run`.
