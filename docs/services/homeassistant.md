# Home Assistant

You can control your lights, locks, thermostat and alarm from SignalBox, and see your cameras.

## Connect it

1. In Home Assistant, click **your profile (bottom left) → Security → Long-lived access tokens → Create token**. Call it "SignalBox" and copy it right away, because you can't see it again.
2. In SignalBox, open **Settings → Services → Home → Home Assistant**, enter its address (usually `http://<ip>:8123`), paste the token and press **Test and save**.

The token can do anything your user can. If you'd rather limit that, make a separate Home Assistant user for SignalBox and create the token there. SignalBox itself only calls the Home Assistant services its buttons need, and only for things Home Assistant lists.

## The Home card

The top of the card says whether any doors are open, an alarm is going off or a battery is low, and what your smoke, CO and leak sensors report. There's also a button to open Home Assistant. Below that, SignalBox sorts what it finds into sections:

- **Security** has your alarm, locks, garage doors, door and window sensors, and any battery under 20%. **Unlock** and **Open** ask you to confirm, but locking doesn't.
- **Lights & fans** has a tile for each one. Tap to switch it, or slide to dim it. **All lights off** does what it says.
- **Climate** has your thermostat, with − and + for the temperature and whatever modes it supports (heat, cool, off and so on).
- **Recent activity** lists what changed in the last day.
- **Cameras** shows a snapshot from each one, updated every few seconds. Click one to make it nearly as wide as the screen, with a new picture every second. You can switch cameras from there.

With a cloud thermostat like a Nest or ecobee, Home Assistant can take a few seconds to report a new temperature. The card shows the one you picked until it does.

## The alarm

If Home Assistant has an alarm panel, it's at the top of Security with **Arm home**, **Arm away** and **Disarm**. If your panel can't do one of those, the button isn't there. The card shows what the panel reports, including the countdowns when you leave and come in. When the alarm goes off, its box turns red, and it's the first thing at the top of the card.

If your panel has a code, SignalBox asks for it every time you disarm, and when you arm if the panel wants it then too. It sends the code straight to Home Assistant without saving or logging it. If there's no code, you press the button twice.

Some panels don't say when a code is wrong. If nothing has changed after about 25 seconds, the card tells you.

Only admins see the Home card, so nobody else can arm, disarm or unlock anything. You can't set the alarm off from SignalBox.

## Docker Compose

If you don't have Home Assistant yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  homeassistant:
    image: ghcr.io/home-assistant/home-assistant:stable
    container_name: homeassistant
    restart: unless-stopped
    stop_grace_period: 60s
    privileged: true
    network_mode: host
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
      - /etc/localtime:/etc/localtime:ro
      - /run/dbus:/run/dbus:ro
```

Once it's running, open `http://<server-ip>:8123`. It uses the host's network so it can find devices around your home. You don't get the add-on store this way. If you want that, run Home Assistant OS in a VM instead.
