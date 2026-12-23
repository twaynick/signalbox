# Komodo

Komodo manages Docker on several servers. SignalBox shows all its stacks and lets you start, stop or restart them.

1. In Komodo, go to **Settings → Profile → API Keys** and create a key. Copy the key and the secret right away, because Komodo only shows the secret once.
2. In SignalBox, open **Settings → Services → Servers → Komodo** and enter the address of Komodo Core (usually port `9120`).
3. Paste the key into **API key** and the secret into **API secret**, and press **Test and save**.

The key can do whatever your Komodo user can. If you'd rather limit SignalBox, make another Komodo user that only has access to the stacks you want on the dashboard.

On the **Stacks** card, unhealthy stacks are at the top in amber, then the running ones, then the stopped ones. Each says which server it's on, and the card tells you if a server can't be reached. **Start**, **Stop** and **Restart** ask you to confirm. If you also use Dockge, its stacks are here too.

## Docker Compose

If you don't have Komodo yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file has three containers. They're Komodo Core, a MongoDB database, and Periphery, which does the work on this machine.

```yaml
services:
  core:
    image: ghcr.io/moghtech/komodo-core:2
    container_name: komodo-core
    restart: unless-stopped
    init: true
    depends_on:
      - mongo
    environment:
      - TZ=Etc/UTC
      - KOMODO_HOST=http://192.168.1.20:9120    # the address you'll open it at
      - KOMODO_DATABASE_ADDRESS=mongo:27017
      - KOMODO_DATABASE_USERNAME=komodo
      - KOMODO_DATABASE_PASSWORD=change-this-password
      - KOMODO_LOCAL_AUTH=true
      - KOMODO_INIT_ADMIN_USERNAME=admin
      - KOMODO_INIT_ADMIN_PASSWORD=change-me
      - KOMODO_FIRST_SERVER_NAME=Local
      - KOMODO_PERIPHERY_PUBLIC_KEYS=file:/config/keys/periphery.pub
    volumes:
      - keys:/config/keys
      - ./backups:/backups
    ports:
      - 9120:9120

  periphery:
    image: ghcr.io/moghtech/komodo-periphery:2
    container_name: komodo-periphery
    restart: unless-stopped
    init: true
    depends_on:
      - core
    environment:
      - TZ=Etc/UTC
      - PERIPHERY_ROOT_DIRECTORY=/etc/komodo
      - PERIPHERY_CORE_ADDRESS=ws://core:9120
      - PERIPHERY_CONNECT_AS=Local
      - PERIPHERY_CORE_PUBLIC_KEYS=file:/config/keys/core.pub
    volumes:
      - keys:/config/keys
      - /var/run/docker.sock:/var/run/docker.sock
      - /proc:/proc
      - /etc/komodo:/etc/komodo

  mongo:
    image: mongo:8.0
    container_name: komodo-db
    restart: unless-stopped
    command: --quiet --wiredTigerCacheSizeGB 0.25
    environment:
      - MONGO_INITDB_ROOT_USERNAME=komodo
      - MONGO_INITDB_ROOT_PASSWORD=change-this-password    # the same as above
    volumes:
      - mongo-data:/data/db
      - mongo-config:/data/configdb

volumes:
  keys:
  mongo-data:
  mongo-config:
```

Once it's running, open `http://<server-ip>:9120`. Sign in as `admin` with the admin password from the file.
