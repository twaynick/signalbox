# Home Assistant

You can control your lights, scenes, plugs, locks, thermostat, vacuum, alarm and TVs from SignalBox, and see your cameras.

## Connect it

1. In Home Assistant, click **your profile (bottom left) → Security → Long-lived access tokens → Create token**. Call it "SignalBox" and copy it right away, because you can't see it again.
2. In SignalBox, open **Settings → Services → Home → Home Assistant**, enter its address (usually `http://<ip>:8123`), paste the token and press **Test and save**.

The token can do anything your user can. If you'd rather limit that, make a separate Home Assistant user for SignalBox and create the token there. SignalBox itself only calls the Home Assistant services its buttons need, and only for things Home Assistant lists.

## The Home card

The top of the card says whether any doors are open, an alarm is going off or a battery is low, and what your smoke, CO and leak sensors report. There's also a button to open Home Assistant. Below that, SignalBox sorts what it finds into sections:

- **Security** has your alarm, locks, garage doors, door and window sensors, and any battery under 20%. **Unlock** and **Open** ask you to confirm, but locking doesn't.
- **Scenes & scripts** has a button for each scene and script you've made in Home Assistant. More on that below.
- **Lights & fans** has a tile for each one. Tap to switch it, or slide to dim it. A light that can change color has a round button in the color it is now. Press it for colors, warm to cool whites and brightness. **All lights off** does what it says.
- **Switches & plugs** has a switch for each one. Settings that come with other devices, like a camera's motion detection, are left out until you pick them.
- **Blinds** has Open, Stop and Close, and a slider if yours can stop halfway. If Home Assistant doesn't say what kind of cover something is, SignalBox asks before it moves, since it could be a door.
- **Climate** has your thermostat, with − and + for the temperature and whatever modes it supports (heat, cool, off and so on).
- **Temperatures** shows the temperature and humidity in each room that has a sensor.
- **Vacuum** says what your robot is doing and how full its battery is, with buttons to start, pause, send it back to its dock and find it, and a menu for the suction. It only has the buttons yours supports.
- **Alexa** sends commands to your Echos and starts your Alexa routines. More on that below.
- **Recent activity** lists the last three things that happened, and a button under it shows more.
- **TVs & speakers** shows what's on, with power, playback and volume. More on that below.
- **Cameras** shows a snapshot from each one, updated every few seconds. Click one to make it nearly as wide as the screen, with a new picture every second. You can switch cameras from there.

With a cloud thermostat like a Nest or ecobee, Home Assistant can take a few seconds to report a new temperature. The card shows the one you picked until it does.

## Pick what shows

New devices show up by themselves a few seconds after you add them in Home Assistant. If that's too many, press **Customize** at the top of the card. You can turn each one on or off there, and put them in the order you like with the arrows or by dragging. The card's sections are at the top of the same list, so you can move Recent activity to the bottom, for example, or leave out Cameras. On a wide card the sections share up to three columns, and the TVs and cameras always go across the whole card. It only changes your own dashboard. **Reset** goes back to what SignalBox shows by itself.

The names come from Home Assistant, so rename things there.

The alarm, smoke and leak sensors and low batteries aren't in the list, so you can't hide one of those by accident.

## Scenes and scripts

One press starts a scene or script. If the name has a word like "open", "unlock", "garage" or "restart" in it, you press twice, since it could open a door. That check only looks at the name, so give anything like that a clear one in Home Assistant.

While a script is running, its button says **Stop**. SignalBox can't fill in values, so a script that needs some to work won't do much from here.

A Philips Hue bridge can add a lot of scenes. The card shows the first 12 scenes and the first 12 scripts, and you can pick others under **Customize**.

If you want your vacuum to clean just one room, make a script for that in Home Assistant and it gets a button too.

## TVs

Add your TV to Home Assistant first, under **Settings → Devices & services**. It usually finds a Roku on its own. The TV is on the card after that.

**Remote** opens a full remote, with arrows, OK, Back, Home, volume and the TV's apps and inputs. On a computer, the arrow keys work too. With a Roku you can also type on your keyboard instead of picking letters on the TV, once a search box is open there.

The remote works with Roku, Android TV and Google TV, Fire TV, Samsung, LG, Sony and Apple TV. Other TVs get whatever buttons Home Assistant has for them, usually power, volume and inputs. I've only been able to test it against a pretend Home Assistant so far, so if a button does nothing on your TV, please open an issue.

If you have a camera that can see the TV, pick it next to **Camera** in the remote. The picture sits above the buttons on a phone and beside them on a computer, so you can see what you're doing on the TV while you're somewhere else. You get a new picture about every second, or slower on a weak connection, without sound. Tap the picture to zoom in on that spot, and tap again to zoom out. SignalBox remembers the camera and the zoom for each TV, just for you. Any camera in Home Assistant works, even one you've turned off on the card.

If a Roku shows up but doesn't react, check **Settings → System → Advanced system settings → Control by mobile apps → Network access** on the Roku itself, because it can block Home Assistant. And if you can turn a Roku TV off from here but not on, look for **Fast TV start** in its power settings. Without it, the TV is usually off the network while it's off, and the card says it can't be reached.

## Alexa

Add your Amazon account to Home Assistant first, with the **Alexa Devices** integration under **Settings → Devices & services**. Alexa Media Player from HACS works too. Your Echos then show up under TVs & speakers, and the card gets an Alexa section.

Pick an Echo there and press a command, such as **Turn off all the lights**. Alexa treats it as if you'd said it to that Echo, so it also works for lights and plugs that are only in the Alexa app and not in Home Assistant. You can type any other command in the box under the buttons.

**Edit** is where you write your own commands. Write them the way you'd say them, without "Alexa". Each one can go to the Echo picked on the card or always to the same one. If you say "the lights", Alexa may only switch the ones in that Echo's room, so say "all the lights" if you mean the whole house.

The Echo usually answers out loud. SignalBox only knows that the command was sent, not whether Alexa understood it, so try a new command once while you're near the Echo.

With Alexa Devices, the routines from your Alexa app have buttons too. If you don't want all of them, or don't need every Echo on the card, turn them off under **Customize**.

Speaker groups and Fire TVs can't take commands this way, so they aren't in the list of Echos. I've only been able to test this against a pretend Home Assistant so far.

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
