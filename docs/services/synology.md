# Synology

SignalBox can show the health of your Synology's volumes and drives, how much space is left, and how many containers are running.

## Connect it

You need a DSM administrator, because Synology only shows storage information to those. I'd make a separate one for SignalBox (Control Panel → User & Group → Create, then add it to the administrators group), so you can turn it off whenever you want. It can't have two-step sign-in, because SignalBox can't type the code.

1. In SignalBox, open **Settings → Services → Servers → Synology**.
2. Enter the NAS's address with `https://` and port `5001`, like `https://192.168.1.30:5001`.
3. Enter that account's username and password, and press **Test and save**.

Unless you've added your own certificate, DSM uses a self-signed one. SignalBox trusts it when you first save, and only that one afterwards.

SignalBox signs in once and keeps the session for about 15 minutes. It sends the password in the body of the request and never in an address, so it won't end up in logs.

## On the dashboard

Your Synology is on the **Storage servers** card, with Unraid or TrueNAS if you have them. Each volume has a bar for its free space, and says so if it's degraded or crashed. Drives with a problem, including a SMART warning, are red. Drives at 50°C or more are flagged too. The card also shows how long the NAS has been up and how many containers it's running.

## Docker Compose

There's no compose file for DSM, because it's the system your NAS runs. You can use the compose files for other apps on it, though. In **Container Manager**, go to **Project → Create** and paste one in.
