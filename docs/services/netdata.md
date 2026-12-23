# Netdata

Netdata watches everything on a machine and raises an alert when something looks wrong. SignalBox shows those alerts on the dashboard.

Open **Settings → Services → Monitoring → Netdata** in SignalBox, enter the address of the Netdata agent (usually port `19999`) and press **Test and save**. Leave the token empty unless you've turned on Netdata's API protection.

The **Netdata** card lists the warnings and critical alerts that are active right now, critical ones first, along with the machine's OS, cores and memory.

## Docker Compose

If you don't have Netdata yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  netdata:
    image: netdata/netdata:latest
    container_name: netdata
    restart: unless-stopped
    pid: host
    network_mode: host
    cap_add:
      - SYS_PTRACE
      - SYS_ADMIN
    security_opt:
      - apparmor:unconfined
    volumes:
      - netdataconfig:/etc/netdata
      - netdatalib:/var/lib/netdata
      - netdatacache:/var/cache/netdata
      - /:/host/root:ro,rslave
      - /etc/passwd:/host/etc/passwd:ro
      - /etc/group:/host/etc/group:ro
      - /etc/localtime:/etc/localtime:ro
      - /proc:/host/proc:ro
      - /sys:/host/sys:ro
      - /etc/os-release:/host/etc/os-release:ro
      - /var/log:/host/var/log:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - /run/dbus:/run/dbus:ro

volumes:
  netdataconfig:
  netdatalib:
  netdatacache:
```

Once it's running, open `http://<server-ip>:19999`. The file is long because Netdata needs all of that to see the whole machine, and not just its own container.
