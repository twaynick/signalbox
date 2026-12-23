# Minecraft server

SignalBox can show who's playing on your Minecraft server. It has to be Java Edition, because Bedrock servers aren't supported.

Open **Settings → Services → Games → Minecraft server**, enter the server's address and game port, like `192.168.1.30:25565`, and press **Test and save**. You don't have to install anything on the server. SignalBox asks it the same way Minecraft's multiplayer screen does.

The **Games** card shows how many people are on and how many fit, the version and the message of the day. If the server shares player names, you'll see those too.

## Docker Compose

If you don't have a server yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  minecraft:
    image: itzg/minecraft-server:latest
    container_name: minecraft
    restart: unless-stopped
    tty: true
    stdin_open: true
    environment:
      - EULA=TRUE    # says you accept Minecraft's EULA
      - TZ=Etc/UTC
      - MEMORY=2G
    volumes:
      - ./data:/data
    ports:
      - 25565:25565
```

The first start downloads the newest Minecraft version, so give it a few minutes. Players connect to `<server-ip>`. To type server commands, run `docker exec -i minecraft rcon-cli`.
