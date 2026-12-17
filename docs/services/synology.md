# Synology

SignalBox can keep an eye on your Synology NAS: whether each volume is healthy, how much space is left, the state of every drive, and what's running in Container Manager.

## Set it up

Synology's storage information is only for administrators, so SignalBox needs a DSM admin account. I'd make a separate one just for SignalBox (Control Panel → User & Group → Create, then add it to the administrators group) so you can switch it off any time.

1. In SignalBox, open **Settings → Services → Servers → Synology**.
2. Put in the NAS's address with `https://` and port `5001`, like `https://192.168.1.30:5001`.
3. Enter that account's username and password and press **Test and save**.

DSM uses a self-signed certificate unless you've added your own. SignalBox trusts it the first time you save and only that one afterwards.

Accounts with two-step sign-in can't be used, because SignalBox can't type in the code. That's another reason a separate account is handy.

## What you get

Your Synology shows up on the **Storage servers** card, next to Unraid or TrueNAS if you have them. Each volume gets a bar with its free space and a note if it's degraded or crashed. Any drive that isn't healthy (including a SMART warning) shows in red, and drives running at 50°C or more are flagged. You'll also see how many containers are running and how long the NAS has been up.

## Good to know

SignalBox signs in once and keeps the session for about 15 minutes. The password is only ever sent in the body of the request, never in an address, so it doesn't show up in logs.
