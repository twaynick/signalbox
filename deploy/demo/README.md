# SignalBox public demo

This folder runs the demo server that Roku's reviewers sign in to. It's a separate SignalBox with its own Radarr and Sonarr and a handful of Creative Commons films from the Blender Studio (Big Buck Bunny, Sintel, Tears of Steel and friends, plus the Caminandes llama shorts as a little series). None of your own media or services go anywhere near it.

The only thing reachable from the internet is SignalBox itself, through a free Cloudflare Tunnel, so you don't open any ports on your router.

## What you need

- A small Linux machine or container with Docker. On Proxmox, an unprivileged Debian 12 LXC with nesting turned on works well: 2 cores, 2 GB of memory and 15 GB of disk is plenty. Install Docker inside it with `curl -fsSL https://get.docker.com | sh`.
- A domain on Cloudflare (the free plan is fine) for the demo's address, like `demo.signalbox.site`.

## 1. Make the tunnel

In the Cloudflare dashboard, go to **Zero Trust → Networks → Tunnels → Create a tunnel**, pick **Cloudflared**, and name it `signalbox-demo`. On the install step choose **Docker**, copy the command and keep just the token (the long string after `--token`).

Leave that page open. Cloudflare's **Continue** button stays grey until the tunnel connects, and it only connects once step 2 has started it.

## 2. Start it

Copy this folder to the machine, then:

```sh
cp .env.example .env
nano .env            # the demo password, your admin password and the tunnel token
./setup.sh
```

`setup.sh` starts everything, downloads the films (about 2 GB), adds them to Radarr and Sonarr, creates your admin account and the shared `demo` account, and connects it all. It finishes by printing what goes in Roku's dashboard, like this:

```
Deep Linking (contentId / mediaType):
  1      movie     Big Buck Bunny (2008)
  ...
  3      episode   Caminandes S01E02 Gran Dillama
```

Now go back to the Cloudflare page. It shows the tunnel as connected, so press **Continue** and add a **Public hostname**: subdomain `demo`, domain `signalbox.site`, service type **HTTP**, URL `signalbox:1111`.

Running it again is safe, and prints that list again.

Open your demo address in a browser and sign in as `demo` to check the films play. The demo account can't change its own password (that's `SB_LOCKED_USERS` in the compose file), so the login Roku has keeps working.

## The "Try the demo" button

The compose file sets `SB_DEMO_USER` to the demo account. With that set, the Roku app's sign-in screen gets a **Try the demo** button, first in the list, that signs the TV in to that account without typing anything. It's only for a demo whose password is public anyway: it never works for an admin account, and a normal server doesn't have it. Roku's sign-in script uses it, so the test doesn't depend on Roku's keyboards. Reviewers can still pick **Sign in on this TV** and type the test credentials. The /tv page and the other TV apps get the same button.

## 3. Roku's Developer Dashboard

1. **Test Credentials:** add `demo` and the password from `.env`.
2. **Customer account requirement** (in the app's store listing / properties): say an account is required. That's what makes **Sign In/Out Scripts** show up on the App Behavior Analysis page.
3. **Deep Linking:** add one movie and one episode from the list `setup.sh` printed, with mediaType `movie` and `episode`.
4. **App Behavior Analysis → Sign In/Out Scripts → Edit:** upload `rasp/signalbox-sign-in.rasp` and `rasp/signalbox-sign-out.rasp`, pick the test credentials, save, and run the analysis again.

It's worth playing both scripts on your own TV with the Roku Remote Tool first (sideloaded build, starting from a TV that isn't set up), since the number of Down presses depends on Roku's keyboard layout. If one is off, record your own with the Remote Tool. A sign-in script has to contain `script-login` and `script-password`, or Roku's dashboard won't accept it. Ours doesn't need them, so it types both on Home at the end, where typed letters do nothing.

## Looking after it

- Update: `docker compose pull && docker compose up -d`
- Logs: `docker compose logs -f signalbox`
- Radarr and Sonarr only listen on the machine itself (`127.0.0.1:7878` and `:8989`). Use an SSH tunnel if you ever need their web pages.
- The films are CC BY from the Blender Studio (https://studio.blender.org). SignalBox shows them with the titles and artwork Radarr and Sonarr fetch, as it would for any library.
