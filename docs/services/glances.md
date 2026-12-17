# Glances

Glances shows you what one machine is up to: CPU, memory, disks and temperatures. You run it on each machine you want to keep an eye on. If you've got a lot of machines, [Beszel](/docs/services/beszel/) might suit you better.

## Set it up

1. Start Glances in web server mode, either with `glances -w` or using the `nicolargo/glances` Docker image with `GLANCES_OPT=-w`. It listens on port `61208`. You'll need Glances 4 or newer.
2. In SignalBox, open **Settings → Services → Monitoring → Glances** and put in its address, like `http://192.168.1.10:61208`.
3. Leave the username and password empty, unless you started Glances with `--password`, in which case the username is `glances`. Then press **Test and save**.

If you're running it in Docker, something like this works:

```yaml
  glances:
    image: nicolargo/glances:latest
    restart: unless-stopped
    pid: host
    network_mode: host
    environment:
      - GLANCES_OPT=-w
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

## What you get

The machine shows up on the **Hosts** card with its CPU, memory, each real disk, load, uptime and its hottest temperature sensor. If Beszel is watching the same machine under the same name, it only shows once.
