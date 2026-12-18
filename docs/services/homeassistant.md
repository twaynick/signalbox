# Home Assistant

## Set it up

1. In Home Assistant, click **your profile (bottom left) → Security → Long-lived access tokens → Create token**. Call it "SignalBox" and copy it straight away, because you only get to see it once.
2. In SignalBox, open **Settings → Services → Home → Home Assistant**, put in its address (usually `http://<ip>:8123`), paste the token and press **Test and save**.

## What you get

A **Home** card, laid out in three columns. SignalBox looks through your Home Assistant setup and picks out a few kinds of things:
- **Security**: locks and garage doors (**Unlock** and **Open** check with you first, but locking doesn't), door and window sensors, smoke, CO and leak sensors, and any battery under 20%
- **Lights & fans**: tap one to switch it, slide to dim it, or hit **All lights off**
- **Climate**: − and + change the temperature, and the mode buttons (heat, cool, off and so on) come from your thermostat
- **Recent activity**: the last day's changes to the things on the card
- **Cameras**: a snapshot from each, refreshed every 10 seconds

Along the top you get a quick read: doors open or closed, whether any alarm is going off, low batteries, and a button to open Home Assistant.

SignalBox only ever calls the Home Assistant services those buttons need, and only for things Home Assistant itself lists.

## Good to know

The token can do anything your user can. If you'd like to keep things tighter, make a separate Home Assistant user just for SignalBox and create the token there.
