# Home Assistant

## Set it up

1. In Home Assistant, click **your profile (bottom left) → Security → Long-lived access tokens → Create token**. Call it "SignalBox" and copy it straight away, because you only get to see it once.
2. In SignalBox, open **Settings → Services → Home → Home Assistant**, put in its address (usually `http://<ip>:8123`), paste the token and press **Test and save**.

## What you get

A **Home** card. SignalBox looks through your Home Assistant setup and picks out a few kinds of things:
- **Lights**: tap one to switch it, slide to dim it, or hit **All lights off**
- **Locks and garage doors**: **Unlock** and **Open** check with you first, but locking doesn't
- **Thermostats**: − and + change the temperature
- **Cameras**: a snapshot from each, refreshed every 10 seconds

SignalBox only ever calls the Home Assistant services those buttons need, and only for things Home Assistant itself lists.

## Good to know

The token can do anything your user can. If you'd like to keep things tighter, make a separate Home Assistant user just for SignalBox and create the token there.
