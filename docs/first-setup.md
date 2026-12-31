# First setup

## Make your admin account

When SignalBox starts for the first time, it writes an 8-digit **setup code** to its log. You need the code to make the first account, so nobody can claim your server just by finding the address.

```sh
docker logs signalbox
```

Open SignalBox at `http://<server-ip>:1111` and type in the code. Then pick your name, a username and a password with at least 10 characters. That account is the admin, and SignalBox takes you to **Settings → Services**.

> If you've lost the code, run `docker restart signalbox && docker logs signalbox`. SignalBox prints it every time it starts until the admin account exists.

## Connect your services

Every service has a card in **Settings → Services**, in the same groups as the dashboard. Radarr and Sonarr are the best ones to start with, because requests, the library and the video player all need them. The rest mostly add a card to the dashboard, so you can connect those whenever you like.

1. Open the service's card and enter its **address**, like `http://192.168.1.20:7878`. Use the LAN IP or a hostname that SignalBox can reach. `localhost` won't work, because inside the container that's SignalBox itself.
2. Enter its **key**, or its **username and password**. If you don't know where to find those, tap the ⓘ next to the service's name. It tells you, and links to the full page here.
3. Press **Test** to try it, then **Test and save**. If the service doesn't answer, SignalBox doesn't save anything.

You can also fill in a **Remote address**, which is what you'd type to reach that service when you're out (say `https://sonarr.example.com` behind a reverse proxy). SignalBox uses it for the "Open" links when you're away from home, and [remote access](/docs/remote-access/) has more about it.

## The dashboard

Cards appear as you connect services: Now playing, Downloads, Requests waiting on you, Recently added, Coming up, Servers, Uptime and more. They're sorted into tabs:

- **Overview** has what you look at every day: what you're in the middle of, what's playing, requests, downloads, your links, and the locks, lights and thermostat from Home Assistant.
- **Media** has your library, what's new and coming up, books, music and photos.
- **Home** has everything from Home Assistant, along with cameras, recipes, news and the like.
- **Server** has your servers, uptime, services, network and backups.
- **Stats** has who watched what.

You only see the tabs that have something on them. The row of tabs stays at the top while you scroll.

Anything that needs you is next to the greeting, like a service that's down or a request that's waiting. Click it to go straight to its card or page. A number on a tab means something on it needs a look.

People who aren't admins get a simpler dashboard with their list and what's new, all on one page. They can make their own tabs too.

Once people start watching, the **SignalBox stats** card shows admins how much. You can look at the last 7 days, 30 days or year, and see who watched, the top shows and movies, and what was played lately and on which screen. It only counts what's played in SignalBox itself, on the web or a TV app, and only after two minutes. For Plex, connect [Tautulli](/docs/services/tautulli/) and you get a card for that too.

The **Services** card on the Server tab has a status light for each service you've connected. Tap a name to open that service, or the gear to change its settings in SignalBox.

While you're setting up, there's also a **Getting started** list at the top. It ticks off Radarr and Sonarr, a download client, people, a TV and so on as you add them. Press **Hide the guide** when you don't need it any more. You can get it back from Edit layout.

### Make it yours

Press **Edit layout** next to the greeting to rearrange the dashboard. You can drag cards around, or use the arrows on a phone. To resize one, pull its right edge or pick a third, half, two thirds or full width. **Auto** goes back to the card's usual size and stretches it to fill the row.

On a phone, a long card shows its first few rows, with a button under it for the rest. The phone remembers which cards you opened.

**Take off** takes a card off the tab you're on but leaves the service connected. **Add cards** lists every card there is, with a switch for each, so that's also how you get one back. The same card can be on more than one tab, with its own size and parts on each.

The tabs are yours to change as well. While you're editing, you can rename the open tab, move it left or right, or delete it. **+ New tab** makes an empty one for the cards you want together, say a "Movie night" tab with Now playing and the living room lights. With a mouse, you can also drag a card onto another tab to move it there. You can have up to 12 tabs.

Everything saves as you go. If you don't like where you ended up, **Reset to default** undoes all of it and brings back the tabs you started with.

Cards change what they show depending on their size. At full width, for example, Downloads puts the queue on the left and unpacking on the right, while a small one only has room for the basics. When a list gets long in a card narrower than the page, that card scrolls, so its neighbors don't get stretched. Your rows stay the same on a wide monitor, an upright one and a tablet. Phones always show the cards full width in one column, and nothing scrolls inside them.

Many cards also have parts you can turn off by tapping them. Say you only use the Home card for lights: turn off everything except **Lights & fans**, make the card half width, and it's a panel of switches. If you turn off **Unpacking** on Downloads, the progress bars get the whole width.

### Lettering and color

The first time someone signs in on the web, SignalBox asks how they'd like it to look. There are three kinds of lettering: SignalBox's own small spaced-out capitals, normal words that are a little bigger, or normal words in the font your phone or computer uses. They can pick a color too.

Both are under **Account → How it looks** later, and each person has their own. The TV apps follow the color, but their lettering stays the same.

Your layout is only yours, so taking the Cameras card off doesn't change it for anyone else. When you connect a new service later, its card shows up on the tab where it would normally go, and you can move it from there.

### Your own links

Use the **Links** card for sites you open a lot. Press **Add link** and type an address, like `github.com` or `192.168.1.10`. You can add a name, a note and a group if you want them, and links in the same group are listed together.

SignalBox gets the site's icon and puts it in a circle like the other logos. If the link goes to one of your services, like `radarr.example.com`, it uses that service's logo. When a site has no icon, or your server can't reach it, you get the first two letters of the name. You can also use any picture on the web by putting its address in **Picture address**.

Press **Edit** on the card to move, change or remove links. Nobody else sees yours. Everyone has their own card.

For people who aren't admins, SignalBox only gets icons from public websites. They can still link to something on the home network, but that link shows letters.

## What next

You'll probably want to [add the people you live with](/docs/people-and-requests/) and set up [video playback](/docs/video-playback/) so everyone can watch in the browser. After that, put the [Roku app](/docs/roku/) on the TV.
