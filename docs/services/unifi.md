# UniFi Network

SignalBox can show which of your UniFi gateways, switches and access points are up, and how many devices are connected. It works with a Dream Machine, Cloud Gateway, Cloud Key or your own Network server.

1. In UniFi Network, go to **Settings → Control Plane → Integrations** and create an API key. You need UniFi Network 9.0 or newer for this. Copy the key right away, because UniFi only shows it once.
2. In SignalBox, open **Settings → Services → Network → UniFi Network**.
3. Enter your console's address with `https://`, like `https://192.168.1.1`, paste the key and press **Test and save**.

UniFi consoles use a self-signed certificate. SignalBox trusts it when you first save, and only that one afterwards.

The **Network** card says how many UniFi devices are online and how many clients are connected, on Wi-Fi and wired. Under that is every device with its model and IP. If one is offline, it's at the top in red, and the ones with a firmware update say so. If you have more than one site, each has its own list.

SignalBox only reads from UniFi. It doesn't restart or change anything.

## Docker Compose

If you have a Dream Machine, Cloud Gateway or Cloud Key, UniFi Network is already on it and you can skip this. To run it on your own server, save this as `docker-compose.yml` in an empty folder. The second container is the MongoDB database it needs.

```yaml
services:
  unifi:
    image: lscr.io/linuxserver/unifi-network-application:latest
    container_name: unifi
    restart: unless-stopped
    depends_on:
      - unifi-db
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Etc/UTC
      - MONGO_HOST=unifi-db
      - MONGO_PORT=27017
      - MONGO_USER=unifi
      - MONGO_PASS=change-this-password
      - MONGO_DBNAME=unifi
      - MONGO_AUTHSOURCE=admin
    volumes:
      - ./config:/config
    ports:
      - 8443:8443         # web page
      - 8080:8080         # your UniFi devices report here, so don't change it
      - 3478:3478/udp
      - 10001:10001/udp

  unifi-db:
    image: docker.io/mongo:8.0    # keep the version number
    container_name: unifi-db
    restart: unless-stopped
    environment:
      - MONGO_INITDB_ROOT_USERNAME=root
      - MONGO_INITDB_ROOT_PASSWORD=change-this-root-password
      - MONGO_USER=unifi
      - MONGO_PASS=change-this-password    # the same as above
      - MONGO_DBNAME=unifi
      - MONGO_AUTHSOURCE=admin
    volumes:
      - ./db:/data/db
      - ./init-mongo.sh:/docker-entrypoint-initdb.d/init-mongo.sh:ro
```

Before you start it, save this next to the compose file as `init-mongo.sh`. It makes UniFi's database user the first time MongoDB starts. Copy it exactly, then run `docker compose up -d`:

```sh
#!/bin/bash

if which mongosh > /dev/null 2>&1; then
  mongo_init_bin='mongosh'
else
  mongo_init_bin='mongo'
fi
"${mongo_init_bin}" <<EOF
use ${MONGO_AUTHSOURCE}
db.auth("${MONGO_INITDB_ROOT_USERNAME}", "${MONGO_INITDB_ROOT_PASSWORD}")
db.createUser({
  user: "${MONGO_USER}",
  pwd: "${MONGO_PASS}",
  roles: [
    "clusterMonitor",
    { db: "${MONGO_DBNAME}", role: "dbOwner" },
    { db: "${MONGO_DBNAME}_stat", role: "dbOwner" },
    { db: "${MONGO_DBNAME}_audit", role: "dbOwner" },
    { db: "${MONGO_DBNAME}_restore", role: "dbOwner" }
  ]
})
EOF
```

Once it's running, open `https://<server-ip>:8443`. Use that address in SignalBox too. In UniFi's settings, set the **Inform Host** to this machine's address, or your devices won't find it. MongoDB 8 needs a CPU with AVX, which some older Celerons and Pentiums don't have.

If you haven't used compose files before, [this guide](/docs/docker-compose/) explains how.
