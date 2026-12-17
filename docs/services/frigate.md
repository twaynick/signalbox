# Frigate

Frigate is the NVR a lot of homelabs run for their cameras, with object detection on a Coral or a GPU. SignalBox shows you what each camera sees right now and what Frigate spotted recently, without opening Frigate itself.

## Set it up

Frigate has two ports, and either one works.

The one I'd use is the authenticated port, `8971`. It's HTTPS with Frigate's own self-signed certificate, and it wants a Frigate username and password. Make a user for SignalBox in Frigate under **Settings → Users** (the viewer role is plenty), then in SignalBox open **Settings → Services → Home → Frigate**, enter `https://your-frigate:8971` with that username and password, and press **Test and save**. SignalBox reads the certificate the first time and trusts only that one from then on, so you'll see "Trusted its certificate" in the test result.

The other option is the internal port `5000`, which has no sign-in at all. Leave the username and password empty if you use it. Only do that if port 5000 isn't reachable from outside your network, since anyone who can reach it can see your cameras.

## What you get

A **Cameras** card with the latest frame from every camera, refreshed every 15 seconds. Cameras that aren't sending video show as offline in red. Click a camera to open it in Frigate.

Below that are the most recent detections (person, car, dog and so on, with the face or plate name if Frigate recognized one), how full the recordings drive is, how fast your detector is running, and whether there's a newer Frigate out.

## Good to know

Camera pictures only go to admins. Everyone else on your SignalBox never sees the card, and the picture addresses refuse them too.

If you change Frigate's certificate later, SignalBox will refuse to connect until you save Frigate again in Settings. That's on purpose: it means nobody can quietly swap in a different server.
