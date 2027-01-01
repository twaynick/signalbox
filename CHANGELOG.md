# Changelog

## 0.136.0 · 2027-01-01
The order of the profiles is set in the web app now.
- **Settings → People → Who's watching** lists everyone in the order Shared TVs show them. Drag people up or down, or use the arrows. An order you already set on a TV is kept.
- **Move profiles** is gone from the Roku app and the other TV apps. **Add profile** stays.

## 0.135.0 · 2027-01-01
Add profiles from the TV, and put them in the order you like.
- **Add profile** is the last one on "Who's watching?" on a Shared TV. Type a name, choose what they can watch, and then pick their picture and color like anyone else. It's in the Roku app and the other TV apps.
- If every admin has a PIN on their profile, adding someone asks for an admin's PIN. Without one, anyone in the room could already open the admin's profile, so it doesn't ask.
- **Move profiles** is the button underneath. Press OK on a profile, move it with the arrows and press OK again. The order is the same on all your Shared TVs.
- A profile made on a TV is a member without a password, so it only works on Shared TVs. **Settings → People** marks it **Shared TVs only**, and **Set a password** there lets that person sign in on the web and on their own TV. SignalBox doesn't match it to a Plex or Jellyfin account by name until then.
- "Who's watching?" now shows two rows at a time when you have more than five people.
- The Roku app needs this version on your server for both. With an older server it looks the way it did.

## 0.134.0 · 2027-01-01
All your trailers in one list, where you can delete them.
- **Settings → Video playback → See them all** lists every trailer Trailarr has for your movies and shows, with its length, size and a link to watch it. You can search the list, sort it by date or size, and pick one, several or all of them.
- **Delete** asks once, and lets you say what happens next. SignalBox can get a better trailer, or leave the title without one. If it finds no other trailer it's sure about, the one you have stays.
- Trailers you added yourself are marked. This page never deletes them.
- **No trailer for this movie** (or show) now also tells Trailarr to stop monitoring the title. Before, Trailarr could download a trailer again by itself. Choosing a trailer later turns that back on.
- Nothing has changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.133.1 · 2027-01-01
A new front page for signalbox.site.
- It opens with SignalBox on a TV, a laptop and a phone, and then goes through watching, requests, your home and your server with pictures of the real app.
- Sharing a link to the site now shows a picture.
- Nothing has changed in the app itself or in the TV apps. The Roku app's number went up to match.

## 0.133.0 · 2027-01-01
Replacing a wrong trailer works now, and movies get the same check.
- **Replace** put shows back in the list. Trailarr remembers every trailer it ever had, and SignalBox took the deleted ones for files that were still there. When it then tried to delete one of those again, it stopped and never asked for the new trailer.
- Trailers you deleted yourself don't count as wrong anymore, whether you did that in Trailarr or on the disk. If SignalBox knows the right trailer, the show is listed with **Get it**.
- The list follows each download. It says when Trailarr is waiting, downloading or done. If a download fails, you see Trailarr's reason and can try again or choose another video.
- **Check movie trailers** is new, in **Settings → Video playback**. It works like the one for shows. Movies it can't decide on are in a list of their own, so you can have a look yourself.
- Movies also have **Choose the trailer** in the ⋯ menu, and their own **Only get trailers SignalBox is sure about** switch. It's off until you turn it on.
- Nothing has changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.132.1 · 2027-01-01
For Roku's launch-time test, which timed the whole first setup as the app's launch.
- On a Roku that isn't set up or signed in, the app now counts as launched when the server and sign-in screen is up. That screen is the app's home until someone signs in, so finding the server and typing a password no longer count toward Roku's 15 seconds. A Roku that's already signed in still counts the launch when Home has its rows.
- The demo's sign-in script types `script-login` and `script-password` on Home at the end. Roku's dashboard won't take a sign-in script without them, and SignalBox ignores typed letters on Home.

## 0.132.0 · 2026-12-31
Approve movies automatically and keep shows waiting for you.
- **Movies and shows have their own switch** for automatic approval, for each person in **Settings → People** and for everyone in **Settings → Requests**. If you had automatic approval on, both start out on.
- **Approve without searching** is a new button for shows on the Requests page. The show is added to Sonarr but Sonarr doesn't search, so you can pick a season pack under **⋯ → Find releases**. New episodes still download as they air.
- Requests made in Seerr, Pulsarr or Ombi still follow the rules in those apps.
- Nothing has changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.131.5 · 2026-12-31
Your place in downloaded movies and episodes gets back to your server more reliably.
- SignalBox sends your place as soon as it notices the connection is back. Before, that could wait until you closed SignalBox and opened it again. It also leaves offline mode by itself, but never in the middle of a video.
- A download goes on from where you left off, also after that place has been sent. Before, it started at the beginning again. If you got further on your TV, the download goes on from there.
- The newest place wins. An older one from your phone no longer replaces what you've watched on another screen since, and it isn't passed on to Plex or Jellyfin either. It still works if the phone's clock is wrong.
- Opening a download for a moment without watching it doesn't change your place anymore.
- One place the server won't take doesn't hold up the others, and a Wi-Fi sign-in page isn't mistaken for your server.
- If two people use the same phone or tablet, each one's place in a download is kept and sent separately.
- If you were signed out while you were away, your downloads keep playing until you're ready to sign in.
- Nothing has changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.131.4 · 2026-12-31
TVs sign in like a streaming app.
- After you pick your server, the Roku app, the /tv page and the other TV apps ask **How do you want to sign in?** **Sign in on this TV** comes first and takes your username and password, then you're on Home. Two-factor codes work the same as before.
- **Use my phone** shows the QR code and short code, for when typing with the remote is too slow, or to set up a Shared TV. Back returns to the question.
- On a demo server, **Try the demo** stays the first button, so Roku's sign-in script doesn't change.
- The Roku and other TV guides, the two-factor page and the privacy policy describe the new screen.

## 0.131.3 · 2026-12-31
A sign-in for Roku's tests that doesn't depend on Roku's keyboards.
- **Try the demo:** a server with `SB_DEMO_USER` set offers a **Try the demo** button first on the Roku link screen. One press signs the TV in to that demo account. It never works for an admin account, and normal servers don't show it. The demo kit turns it on.
- The demo's sign-in script now types the server address and presses **Try the demo**, so there's no username or password keyboard to get through.

## 0.131.2 · 2026-12-31
For Roku's Static Analysis, which won't publish an app with a sign-in unless it shows Roku's "share your info" screen.
- On the Roku, **Sign in on the TV** now opens Roku's own screen asking whether to share your Roku email with SignalBox, then the username keyboard as before. SignalBox doesn't use the answer. Continue and Cancel both carry on, and the email isn't saved or sent anywhere.
- The privacy policy and the Roku guide say so.
- The demo's sign-in script answers that screen with OK.

## 0.131.1 · 2026-12-31
Fixes for Roku's App Behavior Analysis, which kept ending up on the Link this TV screen.
- On the Roku, the keyboards for the server address, your username, your password and a two-factor code now have just one button (Connect, Next or Sign in). Press Back to cancel. Roku's sign-in script presses Down to reach the button, and with two buttons a different keyboard layout could leave it on a key or on Cancel, so the TV never signed in. Now extra Down presses always stop on the one button.
- The demo's sign-in script presses Down 8 times on each keyboard and waits a little longer on slower Rokus.
- The demo README makes the Cloudflare tunnel in the right order. Cloudflare won't let you add the hostname until the tunnel has connected, so that step now comes after `setup.sh`.

## 0.131.0 · 2026-12-31
The dashboard has tabs, and you can pick how the lettering looks.
- **Tabs:** your cards are sorted into Overview, Media, Home, Server and Stats, so there's a lot less to scroll through. Overview has the everyday things, and the tabs stay at the top while you scroll.
- **Make them yours:** in **Edit layout** you can rename, move and delete tabs, or make your own with **+ New tab**. **Add cards** lists every card there is, **Take off** removes one from a tab, and you can drag a card onto another tab. A card can be on more than one, with a different size on each.
- If you'd already moved, resized or hidden cards, that carries over to the tabs.
- **What needs you** is next to the greeting now: services that are down, requests that are waiting, a disk that's filling up. Click one to go to its card. A tab shows a number when something on it needs a look. These replace the big headline and the row of number boxes.
- Alerts under the bell and on your phone open the right tab and card too.
- **Lettering:** keep the small spaced-out capitals, or switch to normal words, either in SignalBox's font or in the one your device uses. It's under **Account → How it looks**, and each person picks their own. New people are asked on their first sign-in on the web.
- Shared demo accounts aren't asked anything, same as before.
- Nothing has changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.130.1 · 2026-12-31
- The planet profile picture's ring now goes around the planet. Before, the whole ring rocked back and forth. It's the same on the web and in the TV apps, and it still plays once and stops.
- Nothing else has changed. The Roku app's number went up to match.

## 0.130.0 · 2026-12-30
Fix stuck imports and answer reported problems without leaving SignalBox.
- **Needs a manual import:** there's a **Fix** button next to it on the Downloads page. You see the files, what Radarr or Sonarr thinks they are and what bothered it. Pick the right movie or episodes if it guessed wrong, then press **Import**.
- If the download is no good, remove it there, and have Radarr or Sonarr look for another one if you like.
- Downloads that Radarr or Sonarr can't match to anything are on the page now too. They were missing before.
- **Warnings from Radarr and Sonarr**, like an indexer that stopped working, are on the Downloads page and under the bell. Errors that last also go to your phone.
- **Reported problems:** what people report in Seerr is on the Requests page. Read it, reply, and mark it as fixed. New ones go to your phone with the requests. Replies show up under the name of Seerr's owner.
- Nothing has changed in the Roku app or the other TV apps.

## 0.129.0 · 2026-12-30
Podcasts from Audiobookshelf.
- If your Audiobookshelf has a podcast library, **Books** gets a **Podcasts** tab, with the episodes you've started, the new ones and all your podcasts.
- Play an episode right from the list, or check it off if you've already heard it. A podcast's page has a search, and you can hide finished episodes or turn the order around.
- Episodes use the same player as books, with the speed, sleep timer, skip buttons and chapters. When one ends, the one that came out next plays, unless you turned that off for books.
- Your place in an episode is kept the same in SignalBox and Audiobookshelf, both ways. Started episodes show under **Continue listening**.
- Search finds podcasts and episodes too.
- On TVs, the newest episodes are at the bottom of **Books**. That goes for the Roku app as well.
- Fixed: a bookmark in an audiobook could stop someone's Links card from loading. This happened to people whose bookmarks SignalBox keeps itself, so everyone but the owner of the Audiobookshelf account. Bookmarks they already had are kept.

## 0.128.0 · 2026-12-30
Stop someone's stream, and see what music is playing.
- **Now playing** has a ✕ next to streams from Plex, Jellyfin and Emby. It asks first, and you can add a message for the person watching. Only admins can do this.
- Plex only allows it if the server's owner has Plex Pass. Jellyfin and Emby pass it on to the app, and some apps ignore it, so SignalBox checks and tells you if it's still playing. Apps that can't be stopped this way have no ✕.
- Music playing on Plex, Jellyfin and Emby is in **Now playing** too, with the album cover, artist, album and format. Before, only Navidrome's was.
- Fixed: a song with the same name as one of your shows linked to that show.
- Nothing has changed in the Roku app.

## 0.127.0 · 2026-12-30
More of Home Assistant on the Home card.
- **Scenes & scripts:** a button for each one. If its name says it could open, unlock or restart something, you press twice. A running script can be stopped.
- **Light colors:** a light that can change color has a round button in the color it is now. It opens colors, warm to cool whites and brightness. Lights that only go from warm to cool white have it too.
- **Vacuums:** what your robot is doing and its battery, with buttons to start, pause, send it back to its dock and find it, and a menu for the suction.
- They show up by themselves if Home Assistant has them. **Customize** on the card turns them off one by one, or moves the whole section.
- Recent activity lists scenes, scripts and vacuums too.
- Nothing has changed in the TV apps.

## 0.126.1 · 2026-12-30
Brings the Roku demo kit up to date with the newer Roku app.
- The shared demo account (`SB_LOCKED_USERS`) skips the TV's first-run questions, so a TV signed in to it goes straight to Home. Roku's tests expect Home after signing in.
- The sign-out script for Roku's App Behavior Analysis goes to **Change server** again. Settings has more buttons now, so the old script landed on Picture.
- The sign-in script goes down to **Enter the address** first, in case the TV found a SignalBox on its network.

## 0.126.0 · 2026-12-30
Seven more small animations, and a fix for one of the last ones.
- **Tabs:** the highlight slides to the tab or season you pick. In the Library and on a season's page, the new list fades in. Also on Fire TV, Google TV, LG and Samsung.
- **Play:** the page dims to black and the movie comes up out of it. It loads in the meantime, so you don't wait for it. Also on Fire TV, Google TV, LG and Samsung.
- **Lists:** when a download finishes or you remove one, its line fades out and the ones below move up. Requests you answer do the same.
- **Cards and settings** that fold open and close smoothly, and the page moves along with them.
- **Books:** press the small player and the cover grows into its place on the full page. Going back returns it.
- **Lights and plugs:** when you turn one on, the switch slides over and your theme color spreads across the tile for a moment.
- **The bell** swings once when there's a new alert.
- Fixed: after you opened a movie or show and went back, a few buttons could be missing from the page, such as **Edit layout** and **Trailer**. This was new in 0.125.0.
- The play and skip sign in the web player has the glass look now.
- Nothing has changed in the Roku app. Reduce motion turns all of this off too.

## 0.125.0 · 2026-12-30
Small animations, all short, and only when you do something.
- Open a movie or show and its poster grows into the artwork on its page. Go back and it returns to its place. This is in the web app and the Fire TV, Google TV, LG and Samsung apps. Roku keeps its fade.
- Pop-ups, menus and messages ease in and out in every app. On Roku, pop-ups ease in and just close.
- Posters fade in as they load. Ones you've already seen are there right away.
- Buttons give a little when you press them. The watched check draws itself, the watchlist button bounces, and stars light up one after another. On Roku that's the press and the stars.
- On Roku, the poster or album you're on is a little bigger than the others. On the other TVs, rows and pages glide instead of jumping.
- The player shows a quick sign when you play, pause or skip (not on Roku, which has its own).
- When you come back from watching something, its progress bar moves up to where you are now.
- If your phone or computer is set to reduce motion, all of this stays off.

## 0.124.0 · 2026-12-30
The profile pictures move.
- All 16 have their own little animation. The rocket takes off and comes back from below, the owl looks around, the popcorn pops and the fox winks.
- They don't move all the time. A picture plays once, for about two and a half seconds, when you point at it, tap it or pick it, and then it's still again.
- On TVs, it plays when you highlight a picture on **Who's watching** or while choosing one. That goes for the Roku app too.
- If your phone or computer is set to reduce motion, they stay still.

## 0.123.0 · 2026-12-30
Show trailers that are really for the show.
- SignalBox now picks a show's trailer much more carefully. It uses the ones TMDB lists for that show, and the first season's trailer comes before later ones. If TMDB has none, it searches YouTube, but only takes a video that has the show's full name and comes from the network's own channel. If nothing fits, there's no trailer.
- Trailarr used to take the first YouTube result when you pressed **Get the trailer** on a show. SignalBox now tells it which video to get.
- Under **Settings → Video playback**, **Check show trailers** goes through the trailers Trailarr already saved and lists the ones that look wrong, with a button to replace them.
- **Only get trailers SignalBox is sure about**, in the same place, stops Trailarr from searching for show trailers by itself. SignalBox gives it the right videos every hour.
- **Choose the trailer** in a show's ⋯ menu lets you pick one, paste a YouTube link, or have no trailer for that show.
- Trailers still don't start by themselves on show pages.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.122.2 · 2026-12-29
- **Throw the zip away** is now next to the commit button, so there's a clear way out of an import.
- If a repo already has everything in the zip, SignalBox says that instead of showing a gray button.
- A zip shared from the iPhone is named after the project and version in it, like "signalbox 0.122.2". It used to say "Shared zip".
- If the Shortcut has the wrong address, method or key, it now shows what to fix. The steps also warn about Shortcut Input ending up in the address.
- A big zip on a slow connection isn't cut off after two minutes any more.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.122.1 · 2026-12-29
- **Import zip** now says which repo the files go in before you pick a zip, and you can choose one there.
- The **Import zip** button in a repo's **Changes** tab was missing unless you had commits to push. It's always there now, with that repo already chosen.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.122.0 · 2026-12-29
Follow a GitHub build without leaving SignalBox.
- Press a build to open it. You see the commit, the tag and each job with its time and the step it's on, and it all updates while the build runs.
- If a job failed, you see what it wrote right there, and you can copy that.
- You can cancel a build, run it again, or only run the jobs that failed.
- A build that was running could show as queued, and be up to two minutes behind. The list now says how many jobs are done and keeps itself up to date.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.121.0 · 2026-12-29
Put a zip in one of your GitHub repos, right from your phone.
- **Import zip** on the GitHub card takes a zip and shows which files are new and which ones change. When it looks right, one button commits it, pushes it and makes the tag.
- You can send a zip to SignalBox with the iPhone's Share button. That takes a Shortcut you make once, and [the GitHub page in the docs](https://signalbox.site/docs/services/github/) has the steps. Its key can only drop off a zip. It can't see your repos or push.
- Tags can be deleted, also when they're already on GitHub. SignalBox asks first.
- On phones, the list of repos is a lot tidier. A lock shows which ones are private, each build status is on the same line as the date, and **Copy to server** is a small round button.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.120.1 · 2026-12-29
Fixes the 0.120.0 build, which failed its tests and was never published. Everything listed under 0.120.0 is new in this one.
- **Bring back** works again with newer versions of Git when your changes clash with newer ones. SignalBox asks what to keep, where it used to show an error.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.120.0 · 2026-12-29
Connecting GitHub is a lot easier.
- Press **Sign in with GitHub** and type a short code on GitHub's page. You don't have to make a token any more.
- If you'd rather limit SignalBox to a few repos, a token still works. There's now a link that opens GitHub's page with the permissions filled in.
- Copies of your repos go in SignalBox's own data folder, so there's no folder to make and no `docker-compose.yml` to edit. If you already added a `/repos` folder, SignalBox keeps using that.
- SignalBox checks that a repo fits on the disk before it copies it, and **Remove from server** deletes a copy again. It tells you first if something in it isn't on GitHub.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.119.0 · 2026-12-29
The GitHub card now does nearly everything GitHub Desktop does. Click a repo that's on your server to see its new tabs.
- **Tags:** make one on the newest commit or an older one, and push it to GitHub right away.
- **History:** look through a branch's commits and what changed in each file. Tag a commit, start a branch from it, revert it or copy it to another branch. Commits you haven't pushed can be reordered, joined or undone.
- **Branches:** make, switch, rename, merge, rebase and delete them, and open a pull request.
- **Changes:** see what changed in a file and commit only the lines you pick. Put changes aside and bring them back, discard them, and undo or change your last commit until you push it.
- When the same lines changed in two places, you can keep yours, keep theirs or edit the text in SignalBox. You don't need a terminal for that any more.
- Make a new repo, copy any repo by its address, put a repo that's only on your server on GitHub, and try an open pull request before you merge it.
- On phones, the card shows what's waiting to be pushed or pulled on one line.
- To make new repos, the token needs more access. [The GitHub page in the docs](https://signalbox.site/docs/services/github/) says what to add. Everything else works with the token from 0.117.0.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.118.0 · 2026-12-29
A Proxmox VM's screen now opens inside SignalBox.
- Running VMs have a **Screen** button where containers have **Terminal**. You see the VM from the moment it boots, and use it with your mouse and keyboard.
- On a phone, tap to click, open the phone's keyboard with **Keyboard**, and use the row at the bottom for Esc, Ctrl, the arrows and Ctrl+Alt+Del. **Zoom** shows the screen at its real size.
- **Type a text** types a long password for you.
- It uses the same API token or console sign-in as the terminals. The small arrow next to it still opens Proxmox's own console.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.117.0 · 2026-12-29
Your GitHub repos are on the dashboard, and you can fetch, pull, commit and push from any browser.
- New service: **GitHub**. Connect it with an access token, and a card lists your repos, when each was last pushed and whether its latest build passed. A build that failed can be started again from there.
- Give SignalBox a folder on your server, and it can keep copies of your repos in it. Each copy shows what's waiting to be pulled or pushed, with a button for it, and **Fetch all** checks them all.
- Click a repo to see its changed files, commit the ones you pick, and see its commits, builds and open pull requests. Files that often hold passwords, like `.env`, aren't picked by themselves.
- A push is never forced, and a pull never overwrites files you changed.
- To use the copies, add a line to SignalBox's `docker-compose.yml`. [The GitHub page in the docs](https://signalbox.site/docs/services/github/) has the steps.
- The Docker image now includes Git.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.116.0 · 2026-12-29
Look after your Proxmox machines from your phone. Press a VM's, container's or node's name on the Servers card to open it.
- **Overview:** charts of its CPU, memory and network for the last hour up to the last year, its IP addresses, and its cores, memory and disks, which you can change there. **Force stop** is there for a machine that won't shut down, and with more than one node you can move it to another.
- **Snapshots:** take one before an update, go back to it, or delete it.
- **Backups:** see every backup of a machine, make one now and watch how far it is, and restore one as a copy or over the original. It says so when no scheduled backup includes the machine.
- **Tasks:** what Proxmox did lately, what failed and the log of each.
- **Nodes:** charts, how full each storage is, updates that are waiting, tasks, and buttons to reboot, shut down or wake it.
- New alerts when a Proxmox backup, restore or move fails, and when a Proxmox storage is more than 90% full.
- Your API token may need more permissions for some of this. If one's missing, SignalBox names it. The [Proxmox page](https://signalbox.site/docs/services/proxmox/#what-the-token-may-do) has the list.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.115.1 · 2026-12-29
- The bell next to **Requests** in the phone's bottom bar and More menu is now the same one as at the top right.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.115.0 · 2026-12-29
SignalBox now tells you when something goes wrong inside a service, not only when the service stops answering.
- New alerts, under the bell and on your phone (or ntfy or Gotify): the VPN behind Gluetun stopped, a monitor is down in Uptime Kuma or Gatus, a Proxmox node is offline, and Home Assistant reports smoke, gas, a water leak or an alarm going off. Except for Home Assistant's, you also hear when it's fixed.
- Downloads that get stuck on the way into Radarr or Sonarr used to be under the bell only. Now you get a notification for those too, once.
- A lot going wrong at once is one message. If Uptime Kuma and SignalBox both notice the same service is down, you hear it once.
- **Requests waiting for you** now covers new requests in Seerr, Pulsarr and Ombi. If one of those apps already notifies you, turn it off in one of them.
- Requests page: a request that Seerr couldn't send to Radarr or Sonarr has a **Try again** button.
- Fixed: the Tailnet card counted keys that had already expired as "expiring soon".
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.114.0 · 2026-12-28
Long dashboard cards are shorter on phones.
- On a phone, a long card like Services, Uptime, Tailnet or Caddy shows its first few rows. A button under it, like **Show 9 more**, opens the rest, and **Show less** closes it again. Your phone remembers which cards you left open.
- Home, Now playing, Downloads and the requests waiting for you are always shown in full. Tablets and computers look the same as before.
- A service that's down moves to the front of the Services card while the card is short, so you don't miss it.
- The Caddy card lists each site once. A site with a sign-in check or its own error page was there twice, the second time as "Fixed page", and the two site counts didn't match. Sites that are failing come first, and up to 50 are listed instead of 12.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.113.2 · 2026-12-28
- Fixed: on an iPhone, the dashboard could jump up by itself while you were looking at the cards near the bottom. Every time a tall card further up refreshed, it was empty for an instant, which made the page too short for where you were. Cards on the dashboard now keep their height while they refresh.
- The Home card is only drawn again when something in it changed.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.113.1 · 2026-12-28
- Fixed: on a slow connection, the camera in a TV's remote could stay black. The Home card kept asking for new camera pictures before the last ones had arrived, and the remote's had to wait behind them. The card now waits its turn, and stops while a remote or a big camera view is open.
- Cameras need less data. The card and the remote ask Home Assistant for smaller pictures. Opening a camera from the card still shows it in full.
- The remote starts with the picture the card already has, and says so while it's loading or when a camera doesn't answer.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.113.0 · 2026-12-28
See your TV while you use its remote.
- Got a camera that looks at your TV? Pick it in the TV's **Remote**, and its picture shows together with the buttons: above them on a phone, beside them on a computer. There's a new picture every second.
- Tap the picture to zoom in on the TV. SignalBox remembers the camera and the zoom for each TV.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.112.2 · 2026-12-28
- Fixed: while a downloaded video played, the back arrow, title and **Downloaded** tag stayed on the screen. They fade away after a few seconds now, and come back when you tap or pause.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.112.1 · 2026-12-28
- Idle speakers on the Home card all look the same now. An Echo whose volume Home Assistant doesn't know had a bigger tile, and its volume buttons did nothing. It has a slider like the others, which is dimmed until the volume is known.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.112.0 · 2026-12-28
Alexa on the Home card.
- A new **Alexa** section sends commands to your Echos, like "Turn off all the lights". It works for anything Alexa controls, even if it isn't in Home Assistant.
- **Edit** lets you write your own commands and pick which Echo each one goes to. You can also type a command once without saving it.
- Your Alexa routines have buttons there too, if you use Home Assistant's Alexa Devices integration.
- An Echo or other speaker with nothing playing takes one line, with its volume. Up to 12 TVs and speakers show by themselves instead of 8.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.111.1 · 2026-12-28
Recent activity on the Home card takes less room, and you can move the card's sections.
- **Recent activity** shows the last three things. A button under it opens the rest.
- The **Devices** button is now **Customize**. The card's sections are at the top of the list there, so you can move Recent activity to the bottom, put your TVs first, or leave a section out.
- A TV that's off takes one line instead of two.
- Door and window sensors say "opened" and "closed" in Recent activity instead of "on" and "off".
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.111.0 · 2026-12-27
TVs, plugs, blinds and temperatures on the Home card, and you pick what shows.
- **TVs & speakers** from Home Assistant are on the Home card, with what's on, power, playback and volume.
- **Remote** opens a full remote for Roku, Android TV and Google TV, Fire TV, Samsung, LG, Sony and Apple TV: arrows, OK, Back, Home, and the TV's apps and inputs. On a Roku you can type from your keyboard too.
- **Switches & plugs**, **Blinds** and **Temperatures** have their own sections. You can turn each section off in **Edit layout**.
- **Devices** at the top of the card lets you pick which devices show and in what order. It's only for your own dashboard. New devices still show up by themselves.
- The alarm, smoke and leak sensors and low batteries always stay, so you can't hide one by accident.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.110.3 · 2026-12-27
Offline downloads can't fill up your server's disk anymore.
- Your server keeps the videos it converts for phones, up to 20 GB. The Proxmox installer makes an 8 GB disk by default, so those copies could fill it, and then conversions and updates failed. Now SignalBox always leaves 2 GB free: it deletes the oldest copies first, and stops a conversion that doesn't fit.
- If there really isn't enough room, the download says **Your server's disk is full** and how much is free.
- Half-made files from a conversion that was cut off by a restart are deleted right away. They used to stay for up to 7 hours.
- **Settings → Cached files** shows how much is free on the disk SignalBox is on, and admins get a warning under the bell when it's almost full.
- Fixed: if a conversion couldn't even start, the ones after it waited forever.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.110.2 · 2026-12-27
Offline downloads don't disappear anymore.
- Fixed: an episode's download could disappear while your server was converting it. Your phone checks every few seconds, and each time SignalBox asked Sonarr where the file is. When Sonarr didn't answer in time, SignalBox said there was no file, and your phone dropped the download. Now it remembers the file and goes on.
- If something else goes wrong, your phone tries a few more times. A download that really can't be done stays on the **Offline** page with the reason, and you can press **Try again** or **Remove**.
- After a failed conversion, trying again right away really starts it again. It used to give the same error for 10 minutes. The reason is in the container log too.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.110.1 · 2026-12-27
Stopping an offline download also stops the conversion on your server.
- Fixed: **Stop** only took the download off your phone. Your server kept converting the video, so the next download said "Waiting its turn on the server" until that was done. Now the conversion stops too, unless another phone is waiting for the same one.
- If you download the same video again in another size, the old conversion stops as well.
- While a download waits its turn, the **Offline** page says how many videos are before it.
- Fixed: behind Cloudflare, restarting your server could make a download fail. Now it waits and goes on.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.110.0 · 2026-12-27
Settings while something plays on your TV, like in Plex. Press **Down** during a movie or episode.
- **Quality:** Original, 1080p, 720p or 480p, as far as the file goes. Your server converts the video for the lower ones, and it goes on from the same place. The TV remembers what you pick, and it's also in the TV's own Settings.
- **Audio:** pick another track, like the original language or a commentary. The next episode starts in the same language.
- **Subtitles:** pick a track or turn them off. If they're early or late, you can move them by up to 12 seconds, and there are three sizes. The TV remembers the timing for each title.
- **Sleep timer** is in the same list now.
- The top line says what you're getting: the file as it is, or converted by your server.
- On the Roku, there's also a **Settings** button on the pause screen.
- If your server is already converting as many videos as it's allowed to, the TV plays the original instead of a lower quality, if it can.
- Fixed: a converted video could hang for up to 45 seconds when the player started over or skipped around quickly.
- Fixed: a file whose main audio track isn't the first one was converted for no reason.
- Roku app version 0.110.0. Update both the server and the Roku app.

## 0.109.0 · 2026-12-27
A sleep timer for movies and shows.
- Pick 15, 30, 45, 60 or 90 minutes, or **After this episode**. When it's time, the video pauses and remembers your place, and nothing plays after it.
- **On the Roku and the other TV apps,** press **Down** while something plays. On the Roku you can also set the minutes beforehand, under **Settings → Sleep timer**.
- **On the web,** it's the moon button in the player. The sound fades out in the last few seconds, except on iPhones and iPads.
- The minutes carry on into the next episode. A minute before it stops, it tells you, and you can add 15 more.
- If you're watching together, it only stops for you. The others keep watching.
- Roku app version 0.109.0. Update both the server and the Roku app.

## 0.108.0 · 2026-12-27
A show's theme plays quietly on its page, like in Plex.
- It plays once when you open the show, on computers, the Roku and the other TV apps. It goes on while you look through the seasons and episodes, and stops when you play something or leave the show.
- If you have music or an audiobook playing, that keeps going and the theme stays off. On a TV, that's also the case while it's paused.
- The themes come from what you already have: a `theme.mp3` in the show's folder, or else your Plex, Jellyfin or Emby server. A show without one is just quiet.
- Your server makes a quiet copy of each theme, so they're all about as loud. It needs a moment for that the first time. **Settings → Cached files** shows how much space they take.
- Phones and tablets don't play themes, because that would stop whatever else you're listening to.
- To turn it off, go to **Account → Playback** on the web, or **Settings → Playback → Theme music** on a TV. Everyone has their own switch.
- Roku app version 0.108.0. Update the server and the Roku app both.

## 0.107.0 · 2026-12-27
You choose the rows on your TV's Home screen.
- On the TV, go to **Settings → Home rows**. You can hide a row, or move it up or down. It's in the Roku app and in the Android TV, Fire TV, LG and Samsung apps.
- On the web it's under **Account → Home on your TV**.
- Everyone has their own rows, and they're the same on every TV you use. On a Shared TV they change with the profile.
- **Back to the usual rows** puts everything back.
- If you don't change anything, Home stays the way it was. When a friend wants to watch something together with you, that's still the first row.
- A TV app that hasn't been updated yet already leaves out the rows you hide, but it keeps the old order.
- On the Roku, the buttons in Settings now go on a second line when they don't fit.
- Roku app version 0.107.0. Update the server first, then the Roku app.

## 0.106.0 · 2026-12-27
Rate movies and shows with stars, and get suggestions from your own library.
- **Stars** on every movie and show page, on the web, the Roku and the other TV apps. On a TV, it's the star button, **Rate it**. Everyone's ratings are their own, and other people don't see them.
- **Picked for you**, a new row in the Library and on your TV's Home. It shows up once you've given something 4 or 5 stars, with things you have but haven't started yet, and it usually says why: "Because you liked Dune".
- Low stars count too: you'll see less of what's like it.
- **More like this** puts the kinds of things you rate high a little earlier, and what you didn't like further back.
- Your ratings stay on your server, are part of your backups, and are deleted when a person is removed. The privacy policy says so too.
- For the stars and the new row on a Roku, update the Roku app as well as your server.

## 0.105.1 · 2026-12-27
Trailers don't start by themselves on TV shows anymore.
- Show, season and episode pages stay quiet, on the web and in every TV app. If you want to see a show's trailer, press **Trailer** on its page.
- Movies still play theirs after a few seconds. The switch in your **Playback** settings is now called **Play trailers behind movie pages**.
- With Trailarr, opening a show on a Roku no longer makes it download a trailer. It only does that when you press **Trailer**.
- Updating your server is enough to stop them on the Roku too, for shows in your library.

## 0.105.0 · 2026-12-27
Offline downloads tell you when they're ready, and can delete themselves after you've watched them.
- **A notification when it's ready to save.** You can close SignalBox while your server converts a video for your phone. When it's done, that phone gets a notification, and the saving starts when you open SignalBox. You need notifications turned on for the phone, on your **Account** page. You can turn this kind off there too.
- **Delete after watching**, a new switch on the **Offline** page. When you've watched a download to the end, it's deleted from that device. It's off until you turn it on, and the video on your server stays.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.104.0 · 2026-12-26
Downloads for watching offline go on where they stopped, and on Android they keep going in the background.
- **Every phone and computer:** if you leave SignalBox or lose your connection, the download picks up where it was when you're back. It used to start over, or fail.
- **Android with Chrome:** once a video is saving to your phone, you can close SignalBox and it goes on. It shows in your notifications, and you can stop it there. If Chrome can't do it, SignalBox downloads it the ordinary way.
- iPhones and iPads can't download in the background, because Apple doesn't let web apps do that. There, it goes on as soon as you open SignalBox again.
- When you download a season, your server already converts the next two episodes while the first one saves.
- Videos you downloaded before still play. New ones are kept in small pieces, which also takes less memory while you watch.
- Fixed: when a download failed or was stopped, it could delete another one whose number starts the same.
- Fixed: the test that made the 0.103.12 build fail on GitHub. SignalBox checks more often how fast it reads a video for the fast-forward previews, so it stays closer to its limit on a fast disk.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.12 · 2026-12-26
Downloads for watching offline show their speed and the time left.
- While a video saves to your phone or computer, the **Offline** page shows the download speed, how much of the file is there, and about how long it still takes.
- While your server converts a video first, you see how fast that goes and the time left. `2.0× speed` means an hour of video takes half an hour.
- The **Download** button on a movie or episode page shows it too, so you can tell whether it's still converting or already downloading.
- Fixed: if SignalBox restarted while it was converting a video for you, the download could stay at 0% forever. Now it starts the conversion again.
- If your connection stalls, the speed drops to 0 instead of the percentage just standing still.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.11 · 2026-12-26
Playing something for the first time on a Roku shouldn't stop partway anymore, and the fast-forward pictures don't repeat.
- Fixed: an episode could stop with a loading circle the first time you played it, until you went back and pressed play again. Since 0.103.8, the Roku added the fast-forward pictures while the video was playing, and that looks like the cause. Now it only adds them before a video starts.
- So the first time you play something, there are no pictures yet. The next episode's are made while you watch, and those are there from the start.
- Fixed: every box could show the same picture. The ffmpeg that comes with SignalBox skips parts of some HEVC (H.265) files when it's asked for the pictures in one go, and sometimes only the first one came out. Now SignalBox asks for them one at a time.
- The pictures made before this version are deleted and made again when you play something.
- Making them is easier on your disk, because SignalBox no longer reads the whole file for most videos. It uses one CPU core at most.
- Roku app version 0.103.11. The server's part is enough to stop the videos from getting stuck, but update both.

## 0.103.10 · 2026-12-26
The terminal's ✕ stays on screen when the connection drops.
- Fixed: on a phone, when the terminal disconnected (like when you update SignalBox from it), the **Reconnect** button pushed the ✕ partly off the right side. Now everything fits, on smaller phones too.
- **Paste** is hidden while the terminal is disconnected, since there's nothing to paste into. It's back when you reconnect.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.9 · 2026-12-26
You choose how much space the fast-forward previews get.
- **Settings → Video playback** has a new choice, **Space for fast-forward previews**, from 1 to 50 GB. It was always 2 GB, unless you set `SB_BIF_CACHE_MB` on the server. It stays the way it is until you change it.
- 1 GB is enough for about 100 to 200 movies. You can also see how much room is left on the disk SignalBox is on.
- If you pick a smaller size, the previews nobody has used for longest are deleted right away.
- When that disk has less than 1 GB free, SignalBox stops making previews ahead of time, so they can't fill it up.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.8 · 2026-12-26
Fast-forward previews on the Roku show up much sooner.
- Fixed: the first time you played something on the Roku, there were no preview pictures over the time bar, however long you watched. Your server makes them on the first play, but the TV only looked for them at the start, before they were done. Now it keeps asking while you watch.
- While you watch an episode, SignalBox makes the previews for the next one too, so those are there from the start. This also goes for playlists and collections.
- A movie's previews still take a minute or so on the first play, and longer for a big 4K file. To have them for everything beforehand, turn on **Settings → Video playback → Make fast-forward previews ahead of time**.
- Roku app version 0.103.8. Update the server and the Roku app both. Nothing changed for the web or the other TV apps.

## 0.103.7 · 2026-12-26
When you watch together on a Roku, pause means pause.
- Fixed: after you pressed pause on the Roku, it could start playing again. Usually it stopped a moment later, but not always. This happened when the server's last word that everyone was playing came in just after your press.
- Every so often a Roku waits a moment for the others to catch up. If you pressed pause right then, it started playing instead. Now it pauses for everyone.
- Roku app version 0.103.7. Nothing changed for the server, the web or the other TV apps.

## 0.103.6 · 2026-12-26
Recently added shows what's new from all your services, and each title only once.
- The **Recently added** row on the dashboard now uses Radarr and Sonarr as well as Plex, Jellyfin, Emby and Kodi. Something new shows up as soon as Radarr or Sonarr has imported it, even if Plex hasn't found it yet.
- A title that's in more than one of them is there once, also when they don't spell it the same way. Films that share a name, like the two Dunes, stay separate.
- You don't need a media server for this row anymore. With only Radarr or Sonarr connected, you get it too.
- When Radarr or Sonarr swaps a file for a better copy, they don't count that as new.
- Under a show you now only see the seasons that came in the last two weeks before its newest one.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.4 · 2026-12-26
Now playing is only about what's playing.
- When nobody was watching, the **Now playing** card on the dashboard filled up with posters of what you added last. **Recently added** has its own row, so those posters are gone, along with their switch in Edit layout.
- Nothing changed in the Roku app or the other TV apps. The Roku app's number went up to match.

## 0.103.3 · 2026-12-26
Pressing OK twice on **Watch together** no longer leaves a list stuck on the Roku.
- Fixed: on the Roku, if the list of who to ask took a moment and you pressed OK again, it opened twice. Picking someone or pressing Back closed only one of them, and the other stayed on that page. **Add to playlist** did the same thing. Now you get one list however often you press.
- If you've already gone to another page by the time the list is ready, it doesn't open anymore.
- Roku app version 0.103.3. Nothing changed for the server, the web or the other TV apps.

## 0.103.2 · 2026-12-26
Up next on the Roku works when you press OK, and it shows up when the credits start.
- Fixed: on the Roku, pressing OK on the **Up next** card did nothing. The video kept the remote to itself, so OK only brought up the title at the top of the screen. The Skip intro and Skip credits buttons had the same problem, and so did the box you get when a video can't play.
- Fixed: Up next often came only seconds before the end. If all the episodes had in common was the studio's logo at the very end, SignalBox took that for the credits. Now it also looks for the names on black before it.
- If SignalBox is still looking for the credits when you press play, the player now asks again while you watch. Before, you only got them the next time you played that episode. This goes for the web and every TV app.
- SignalBox goes through your episodes once more to find the right spot, in the background and only while nothing is being converted. The one you're playing goes first.
- Some shows run their credits over the last scene, with different music each time. SignalBox can't find those, so there Up next still comes 20 seconds before the end.
- Roku app version 0.103.2. Update the server and the Roku app both: the button is fixed in the app, and the timing on the server.

## 0.103.1 · 2026-12-25
Names in the last row of the Library on the Roku are back on the screen.
- Fixed: on the Roku, the names under the lowest row fell off the bottom of the TV. In the last row of a list there was no way to see them. Now the row you're on is always the top one, with its names under it. This goes for every Library tab, and for an artist's albums.
- Roku app version 0.103.1. Nothing changed for the web or the other TV apps.

## 0.103.0 · 2026-12-25
Browse by category, on the web and on every TV app.
- **The Library has a Categories tab.** It sorts your movies and shows by genre, and by things that aren't really genres: Christmas, Halloween, superhero, space, heists, true stories, time travel and more. Open one to see everything in it. You only get the ones you have something for.
- Search finds them too. Type "christmas" and the category comes first, before the titles with that word in them.
- On a computer, there's a menu next to the title filter to show one category. You can sort a category or see what's missing from it, like the rest of the Library. The categories on a movie or show's page are links now.
- Christmas is first in the list in November and December, and Halloween in October.
- There's nothing to set up. Movies need Radarr 5.25 or newer for the best results, and shows need Seerr or a TMDB key. Without those, SignalBox goes by titles and descriptions.
- Kids' limits apply here too.
- On the TVs, the number of titles in the Library moved next to the page's name, to make room for the new tab.
- Roku app version 0.103.0. The Android TV, Fire TV, LG and Samsung apps get this from your server, so you don't have to update them.

## 0.102.4 · 2026-12-25
The season button on the Roku no longer covers the season below it.
- Fixed: in a season, the button around the season you're on was almost twice as tall as it should be, so it hid part of the next one. Now it fits its own line.
- The lists that pop up, like the one for adding something to a playlist, had the same problem and got the same fix.
- When you're on the episodes, the season you're looking at stays marked in the list on the left.
- Roku app version 0.102.4. Nothing changed for the web or the other TV apps.

## 0.102.3 · 2026-12-25
The loading logo on the Roku stays where it belongs.
- Fixed: when you switched quickly between the tabs in the Library, the loading logo and the word next to it could move further to the right each time, until they were off the screen. Every page with that logo gets the fix.
- Fixed: on a slow connection, going to another Library tab and straight back could show every poster twice.
- Roku app version 0.102.3. Nothing changed for the web or the other TV apps.

## 0.102.2 · 2026-12-25
The boxes at the top of the dashboard work on the first tap.
- Fixed: tapping **Streaming now** or **Listening** loaded the dashboard again and left you at the top. You had to tap a second time to get to the card. Now the first tap scrolls you there.
- You also end up in the right place if the cards above are still loading.
- If you've hidden the Continue listening card, **Listening** opens your books. If you've hidden Now playing, **Streaming now** only shows the number.
- Roku app version 0.102.2. Nothing changed in it, only the number.

## 0.102.1 · 2026-12-24
The menu's profile button and the now-playing card, on the Roku and every other TV app.
- Fixed: on the Roku, the profile button at the bottom of the menu hung over the menu's edge when you were on it.
- **The menu shows your profile picture at the bottom.** Open the menu and your name is to the right of it, with **Switch profile** under it on a Shared TV. If you haven't picked a picture, it's the first letter of your name.
- **The now-playing card stays up for as long as a book or music is on**, also when it's paused. On the Roku it used to disappear after eight seconds.
- **You can get to that card with the remote.** Press Up from the top of a page, or Right from the end of a row, and OK opens the book or the album. Left, Down or Back takes you back to where you were.
- The card moved from the bottom right corner to the top right. Now that it stays up, it would have covered the poster you were on down there.
- When you look at photos full screen, the card only shows for a few seconds when the song changes.
- Roku app version 0.102.1. The Android TV, Fire TV, LG and Samsung apps get this from your server, so you don't have to update them.

## 0.102.0 · 2026-12-24
Delete single episodes instead of a whole season.
- **Delete files** on a season now lists its episode files with their sizes. Tick the ones you're done with, or select them all. On a show's page you get every season in one list, specials included.
- An episode's own page has **Delete file** in the ⋯ menu.
- If one file holds more than one episode, the list says so, because those can only be deleted together.
- **Stop Sonarr downloading it again** counts only for the episodes you delete. The rest of the season, and new episodes, still download.
- If Sonarr replaced a file while the list was open, nothing is deleted and you're asked to look again.
- Fixed: after pressing **Delete** once, choosing something else in that box kept the button on "Yes, delete". It asks again now.
- Nothing changed in the Roku app besides the version number.

## 0.101.1 · 2026-12-24
Dropdowns are as tall as the buttons next to them.
- Fixed: on iPads, iPhones and Macs, dropdowns like **Jump to…** on Photos, the sort order in the Library, and Speed, Sleep timer and Skip on a book's page came out shorter than everything around them. Safari was picking its own height. SignalBox draws them now, so they look the same in every browser.
- Buttons are 2 pixels taller, which makes them exactly as tall as the search boxes and dropdowns they sit next to.
- Roku app version 0.101.1. Nothing changed in it, only the number.

## 0.101.0 · 2026-12-24
The next audiobook in a series starts by itself, and the page for a book does more.
- **When a book ends, the next one in its series plays.** On the web you get ten seconds to say **Not now**; with your phone locked it starts right away. The Roku and the other TV apps go straight on. Books you've finished are skipped, and one you'd already started picks up where you were.
- You can turn that off under **Account → Playback**, or in the playback settings on a TV. It's off or on for all of your devices.
- **The other books in the series are on the book's page**, in order, with how far you are in each.
- **Mark as finished** (and as not finished) is on the book's page. With Audiobookshelf connected to your account it's marked there too.
- The book's page follows along while the book plays, and the chapter list opens at the chapter you're in.
- Fixed: long descriptions were cut off in the middle of a word. You get all of it now, folded up behind **Read more**.
- Fixed: on the Roku, the small card for the playing book didn't show on the page of a different book.
- Roku app version 0.101.0, with the next book in a series. The Android TV, Fire TV, LG and Samsung apps get this from your server, so you don't have to update them.

## 0.100.0 · 2026-12-24
A real player for audiobooks, and your place in them is the same in Audiobookshelf and SignalBox.
- **Books you started in Audiobookshelf are in Continue listening**, at the right spot, and what you listen to in SignalBox shows up in Audiobookshelf. SignalBox never looked at Audiobookshelf's progress before. The newest one counts, and books you've finished or reset carry over too.
- The Audiobookshelf key belongs to one account, so this is for one person: the first admin, unless you pick someone else under **Settings → People**. Nobody else sees that account's progress.
- **Tap the cover in the small player to open the whole page for the book**, with a big cover, the chapters, previous and next chapter, and a bar for how far you are in the book.
- **The progress bar covers the chapter you're in**, with the time left in the book next to it. That's the same in the small player, on the lock screen, on the Roku and on the other TV apps. Books without chapters keep a bar for the whole book.
- New on that page: bookmarks (shared with Audiobookshelf), a sleep timer that stops after some minutes or at the end of a chapter, speeds from 0.5× to 3×, and a choice of how far the skip buttons go.
- After a break, a book starts a few seconds earlier. If you listened somewhere else in the meantime, it moves to that spot. If you jump by accident, a button takes you back.
- Fixed: the speed went back to normal when a book moved on to its next file. It's also remembered now.
- Fixed: closing a player that had been paused for a while could overwrite a newer spot from another screen.
- The Android TV and Fire TV app has a new numbering behind the scenes, so app stores keep accepting updates after version 0.99.
- Roku app version 0.100.0, with the chapter bar. The Android TV, Fire TV, LG and Samsung apps get this from your server, so you don't have to update them.

## 0.99.0 · 2026-12-24
You and a friend can watch the same thing at the same time from different houses.
- **Watch together** is a new button on every movie and episode, in the browser, on phones and in all of the TV apps. Pick who to ask, or send them a link or a code. It starts for everyone at once, and pausing or skipping does it for everyone.
- If someone's video has to load, the others wait for them. The next episode opens for everyone too.
- People you ask see it at the top of Home and can get a notification.
- **On a Roku, expect half a second to a second of difference**, and a short pause now and then. A Roku can't speed up or slow down a little to catch up, so the others follow it.
- Everyone needs their own account. Members only see the admins and people they've watched with before, not everyone on your server.
- Fixed: when only the sound was being converted, a video resumed a few seconds earlier than it should have, and the time and subtitles were off by as much. Skipping back a few seconds in Chrome could also jump too far. Both now go to the right place.
- There's a new guide, and the privacy policy mentions that your server remembers who you've watched with.
- Roku app version 0.99.0. The Android TV, Fire TV, LG and Samsung apps get this from your server, so you don't have to update them.

## 0.98.1 · 2026-12-24
- **Year in review is stricter about whose Plex history is whose.** If you've connected your Plex account, it goes by the account's number and never by its name, which people can change in Plex. Changing your name in SignalBox never affected it.
- If you connected Plex before this version and your Plex name isn't your name here, connect it once more on the Account page. Your year in review tells you if you need to.
- Roku app version 0.98.1 (number only). The TV apps haven't changed.

## 0.98.0 · 2026-12-24
Everyone gets a year in review.
- **Your year in one page**: hours watched, movies and episodes finished, your top shows and movies, a chart by month, your biggest day and your longest streak. It's on the Account page, and under Settings on every TV app. In December and January the dashboard points to it.
- **It counts SignalBox, Plex and Jellyfin together.** If two of them saw the same viewing, it counts once. With Tautulli or Jellystat connected, the hours are the real ones. Without them, Plex and Jellyfin hours go by the length of the title, and the page says so.
- **It shows how many movies and shows you added to the library**, from your Watchlist, your Plex watchlist, Seerr, Pulsarr or Ombi.
- Nobody sees anyone else's, not even admins. If part of a year is missing, the page says why.
- Plays older than about 13 months used to be thrown away. Now a short version stays for the year in review. It's in backups, and removing a person removes theirs. The privacy policy covers this.
- Roku app version 0.98.0, with the new page.

## 0.97.0 · 2026-12-24
Artist pages for music on TVs, on the Roku and every other TV app.
- **An artist has their own page**, with all their albums, newest first. **Play** and **Shuffle** there play everything of theirs, up to 500 songs.
- **Three ways to get there:** the new Artists row in Music, **Go to artist** on an album, and search, which now shows the artist as well as their albums. The row has the first 200 artists from A to Z, and search finds the rest.
- The Roku guide covers the new page. It needs Navidrome, like the rest of Music.
- Roku app version 0.97.0.

## 0.96.0 · 2026-12-24
Removing someone now deletes everything SignalBox kept about them.
- **Their watch progress, requests and Watchlist go with the account**, along with their history, playlists and settings, which already did. Movies and shows they asked for stay in the library, and Plex, Jellyfin, Seerr and Pulsarr keep what they have.
- **Remove asks first**, and says what gets deleted. There's no undo.
- **Leftovers from people you removed before are deleted too**, the first time SignalBox starts after this update. Their old requests, shown as "Removed person", disappear from the Requests page. If you want to keep any of that, make a backup before you update.
- The privacy policy and the docs say how this works now.
- Roku app version 0.96.0 (number only). The TV apps haven't changed.

## 0.95.0 · 2026-12-24
Stats for what people watch in SignalBox, like the Plex ones from Tautulli.
- **A SignalBox stats card on the dashboard**, for admins. It has plays, hours and people for the last 7 days, 30 days or year, with a chart, who watched, the top shows and movies, and the last few things played and on which screen.
- It counts the web app and every TV app, and videos watched offline once the phone is back. Something counts after two minutes, and skipped or paused time doesn't add up. What's watched in Plex or Jellyfin stays out of it.
- Counting starts with this version, so the card is empty at first. Plays are kept for a bit over a year, they're in backups, and removing a person removes theirs.
- The privacy policy mentions the new history.
- Fixed: the backup tests could fail by chance when two of them picked the same port.
- Roku app version 0.95.0 (number only). The TV apps haven't changed.

## 0.94.3 · 2026-12-23
- **The SignalBox name shows on an iPad held sideways.** It used to be hidden at that size even with plenty of room. Now it only steps aside when the menu needs the space.
- The services count in the menu is there right away when you change pages, instead of popping in.
- Roku app version 0.94.3 (number only). The apps haven't changed.

## 0.94.2 · 2026-12-23
- **Your profile picture at the top is as big as the search and bell buttons beside it**, on phones, tablets and computers. It was meant to be, but an older, smaller size won.
- Roku app version 0.94.2 (number only). The apps haven't changed.

## 0.94.1 · 2026-12-23
The privacy policy and terms cover every app.
- **The privacy policy now covers the web app and the TV apps** for Roku, Android TV, Google TV, Fire TV, LG and Samsung. It used to go into detail only for Roku. It says what each one keeps on your device and what it sends to your server.
- It also lists what comes from other companies, such as posters, YouTube trailers, Chromecast and notifications, and which sites your server contacts by itself.
- **The terms name all the apps** and mention YouTube, TMDB and the app stores.
- Fixed: the link to Roku's privacy policy had stopped working.
- Roku app version 0.94.1 (number only). The apps haven't changed.

## 0.94.0 · 2026-12-23
The website, docs and README have been rewritten.
- **Every page at signalbox.site has new text**: the front page, the guides, the page for each service, the privacy policy and the terms. The privacy policy and the terms still say the same things, in plainer words. The compose files haven't changed.
- Fixed: the docs said that downloading service logos is the only time SignalBox contacts another site. It also checks GitHub for updates and looks up shows on TVmaze, for example. The docs home page now says so, and the settings reference explains how to turn those off.
- Fixed: the Roku guide said fast-forward previews are always made ahead of time. That's a setting, and it's off by default.
- Fixed: the compose lines on the Photos page were garbled.
- Roku app version 0.94.0 (number only). The apps haven't changed.

## 0.93.0 · 2026-12-23
Docker Compose files in the docs.
- **A ready-to-paste compose file on 85 service pages,** from Radarr and Sonarr to Immich, Nextcloud and Home Assistant, for when you don't run that service yet. Each one starts from the project's own defaults and says which address it opens at and how you sign in the first time.
- **A new guide, Docker Compose,** covers what to change in them (passwords, your user, time zone, folders and ports) and what to do when port 53 is taken or a folder can't be written to.
- The other 7 pages, like Proxmox, Unraid and pfSense, are whole systems, so they say how to get them instead.
- Roku app version 0.93.0 (number only). Nothing changed on the server.

## 0.92.3 · 2026-12-23
- **The SignalBox name is next to the logo when the menu is open**, on the Roku and the other TV apps.
- Fixed: on the Roku, the open menu had faint square corners sticking out past its round ones. The progress bars on posters and album covers had them too.
- Roku app version 0.92.3.

## 0.92.2 · 2026-12-23
The glass look, everywhere that didn't have it yet.
- **The front page, privacy policy and terms** at signalbox.site match the docs and the app.
- **Web app:** the video player's buttons and pop-ups, the photo viewer, the reader's bars, the terminal's bars, the casting screen, and the small boxes inside cards (Home, Servers, Hosts, Uptime and the delete and download choices).
- **TVs:** the title and hints over a photo on the Roku, and the "Find your SignalBox" page on Android TV, LG and Samsung. Those three need the new app for it.
- Fixed: the red "Yes, delete" button went dark and hard to read under the mouse, and so did buttons that were switched on.
- Fixed: the chapter buttons in the reader were nearly invisible on the light and sepia pages.
- Fixed: text touched the top edge in boxes with more than one line.
- Roku app version 0.92.2.

## 0.92.0 · 2026-12-23
Arm and disarm your alarm from the Home card.
- **Your alarm panel is at the top of Security** when Home Assistant has one, with **Arm home**, **Arm away** and **Disarm**. It shows arming, the entry delay, armed and going off as the panel reports them. If it goes off, its box turns red and it's named along the top of the card.
- **It asks for the code** if your panel uses one. The code goes straight to Home Assistant, and SignalBox doesn't save it or log it. Without a code, the buttons ask first, like Unlock does. If the panel doesn't take the code, the card says so.
- Only admins can use it, the same as the locks and the garage door.
- Alarm changes are in Recent activity too.
- Roku app version 0.92.0 (number only).

## 0.91.0 · 2026-12-23
The menu on more pages, and quicker photos on TVs.
- **The side menu is on every page you open from it** on the Roku: Search, Watchlist, Library, Music, Books, Photos, Downloads and Settings, with the page you're on lit. Press Left at the edge of the page to open it and go straight to another page. Back still takes you Home. Movie and show pages, albums and the player keep the whole screen.
- **Photos opens quicker on the Roku.** The first pictures start loading while Photos is lit in the menu, and the next rows load before you scroll to them. SignalBox also gets each page of Immich thumbnails ready at once, so TVs don't wait for Immich one picture at a time.
- **Full-screen photos show right away.** You see the small copy while the sharp one loads, and the photos on both sides load ahead. The other TV apps do this too.
- Fixed: in Settings on the Roku, the Cyan theme's dot was drawn in the color of the theme in use.
- Update the server and the Roku app in any order. Photos are quickest with both. Roku app version 0.91.0.

## 0.90.5 · 2026-12-23
- **Fixed: opening a movie or show straight from Roku search** could start before SignalBox knew what the TV can play, a mistake from 0.90.3. It could mean converting a video the TV plays as it is.
- Roku app version 0.90.5. Nothing changed on the server.

## 0.90.4 · 2026-12-23
- **The docs have the glass look.** Every page at signalbox.site/docs now matches the app: a floating bar at the top, see-through boxes, and the same wash of color, on computers and phones.
- Fixed: a few service pages were wider than a phone's screen.
- Nothing changed in the server or the TV apps. Roku app version 0.90.4 (number only).

## 0.90.3 · 2026-12-23
A smoother start on the Roku.
- **Fixed: a flash of the background just before the logo was drawn.** The first pictures of the opening are now in place before the Roku's own startup picture goes away.
- **The logo is there from the start.** The startup picture now has the logo in it, unlit, above the name. When SignalBox opens, the box and the wave light up as they're drawn.
- **The drawing starts sooner.** It used to wait for all of its pictures to load. Now it begins with the first few and loads the rest as it goes.
- Roku app version 0.90.3. Nothing changed on the server.

## 0.90.2 · 2026-12-23
- **The loading logo while a trailer is on its way.** On the Roku, the "Getting the trailer" box shows the SignalBox logo with its wave rolling, the same one you see while pages load.
- Roku app version 0.90.2.

## 0.90.1 · 2026-12-23
- **Fixed: YouTube trailers on the Roku always ended at the QR code.** SignalBox told yt-dlp where ffmpeg was in a way yt-dlp read as "there's no ffmpeg", so it couldn't join a trailer's video and sound and every fetch failed. yt-dlp now finds ffmpeg itself.
- **yt-dlp uses SignalBox's own Node.js** for the puzzles YouTube now sets, so it gets every version of a trailer, not just some.
- **The real reason, when a trailer can't be fetched.** Settings → Video playback → Trailers shows the last trailer that worked and the last that failed, with yt-dlp's own message, and **Test YouTube fetching** downloads one straight away to check. The TV names more failures plainly too (bot check, too many requests, no playable version), and `docker logs signalbox` has yt-dlp's message.
- **YouTube cookies, if YouTube asks the server to prove it isn't a bot:** put a `youtube-cookies.txt` file in the config folder. The video playback guide says how.
- Roku app version 0.90.1 (number only).

## 0.90.0 · 2026-12-23
A walk through the whole app, fixing what got crowded or didn't fit together.
- **Back takes you to where you were.** Open a movie from far down the Library, press Back, and you're at the same poster with the same filter. It used to jump to the top every time. Every page does this now, forward too.
- **Find a service in Settings.** There are about 90, so there's a box to type a name or what it's for, and a button for just the ones you've connected.
- **Fixed: connecting Plex for someone else.** Under Settings → People it stayed on "Waiting for the sign-in" even after they had signed in, and Disconnect Plex didn't show that it had worked.
- **Fixed: blank pictures under Trailers and extras.** When a movie had several, only the first ones got a picture. Now they all do, on TVs too.
- **Fixed: searching Music right after opening it** did nothing if you typed before the albums had loaded.
- **Account is in order.** You, how it looks, watching, and signing in. The long bottom bar list is folded until you open it, and the getting-started guide takes you straight to the picture or the notifications.
- **Settings → People is shorter.** Each person's Plex and Jellyfin choices are folded away, and open by themselves if something needs a look.
- **Library:** the buttons fit on two tidy lines, and Continue watching stays out of the way on Collections and Playlists.
- A movie's page says which subtitles it has once instead of twice, with the languages written out.
- Small things: "months ago" instead of "751 days ago", one spelling of color, "Watchlist" everywhere it used to say list, and no buttons that do nothing before a service is connected.
- The README is up to date again.
- Update the server and the Roku app in any order. The TV changes are only wording.

## 0.89.0 · 2026-12-23
Back up SignalBox and restore it from the web page.
- **Download a backup under Settings → Backup.** It's one file with your people, services and their keys, settings, requests, playlists, linked TVs and watch progress. Before this you had to copy a file out of the container by hand.
- **The file is locked with your password,** since it has all your service keys in it. You need the password you had on the day you made it to restore it.
- **See what's in a backup before you restore it,** next to what you have now. SignalBox then starts again by itself, and everyone signs in again.
- **Moving to a new server?** Its first page can restore a backup, so you don't have to set everything up again.
- **A bad file can't break your server.** Damaged files and ones from a newer SignalBox are refused. The settings from before a restore are kept, and SignalBox goes back to them if it can't start with the restored ones. There's a command to undo a restore yourself, too.
- A `signalbox.json` you copied by hand before can be restored the same way.
- Roku app version 0.89.0 (no changes on the TV).

## 0.88.0 · 2026-12-23
Two-factor sign-in, for when you open SignalBox away from home.
- **A code from your phone after your password.** Turn it on under Account → Two-factor sign-in and scan the QR code with any authenticator app. It's off until you turn it on, and everyone decides for their own account.
- **You're only asked when you sign in somewhere new.** Browsers and TVs that are signed in already stay signed in.
- **10 recovery codes** get you in if you lose your phone. An admin can also turn it off for someone under Settings → People, and there's a command to run on the server if the only admin gets stuck.
- **"Sign in on the TV" asks for the code too,** on the Roku app and the other TV apps. Linking a TV with the QR code or the code it shows works as before.
- Many wrong passwords sent at the same moment all count toward the lockout now. Before, a burst of them could get past it.
- Update the server and the Roku app both to 0.88.0 if you want to type a code on a Roku.

## 0.87.0 · 2026-12-23
Picture subtitles, and subtitles you can move and resize.
- **Subtitles from Blu-ray and DVD rips show now.** Those are stored as pictures (PGS and VobSub), and SignalBox used to skip them. They're in the Subtitles menu marked "Picture", in the web player, the Roku app and the other TV apps.
- **Nothing extra gets converted.** The pictures are laid over the video, so a file that played as it is still does. The first time, SignalBox reads through the file to find them, starting from where you're watching. That usually takes seconds, and longer on a very big file or a slow disk. After that they're kept.
- **Subtitles early or late?** Press the new **Aa** button in the web player and move them by a tenth or half a second at a time. It's remembered for that title on that device. **G** and **H** on a keyboard do the same.
- **Bigger or smaller subtitles,** from 60% to 200%, behind the same button. It stays that way for everything you watch on that device.
- Subtitles on the web come on closer to the right moment. They could be up to a quarter of a second late.
- A Chromecast and downloads on your phone still only show text subtitles.
- Update the server and the Roku app both to 0.87.0 for this one.

## 0.86.0 · 2026-12-23
Notifications on your phone, even with SignalBox closed.
- **Turn them on under Account → Notifications,** on each phone or computer you want them on. Nobody gets any until they do. There's no extra app or account.
- **Everyone picks what they get:** something on their Watchlist is ready, new episodes, and answers to their requests. Admins can also get requests waiting for them and server problems.
- **Only your own things.** You hear about your Watchlist, including the Plex and Jellyfin ones shown there, and nobody else's.
- A whole season coming in is one notification. Tapping one opens the page it's about.
- **On an iPhone it works from the Home Screen icon.** If you added SignalBox before this version, remove the icon and add it again from Safari, then sign in. Your phone needs iOS 16.4 or newer.
- You need to have SignalBox open at an https:// address. The Account page says so if that's what's missing.
- SignalBox can now be installed as an app from Chrome and Edge too.
- Roku app version 0.86.0 (no changes on the TV).

## 0.85.0 · 2026-12-22
Audiobooks on the TV.
- **Books on the Roku app and the other TV apps.** Your Audiobookshelf library, with the books you're in the middle of first. They're in the TV's search too, and Home has a Continue listening row.
- **The same place everywhere.** Start a book on your phone and carry on from the same spot on the TV, or the other way around. Everyone has their own place in each book.
- **Chapters, speed and 30-second skips,** from the book's page or with the remote's rewind and fast forward buttons. The TV remembers the speed you pick.
- A book keeps playing while you look around. Starting music or a video stops it, and it keeps your place.
- **Fixed: songs and audiobooks could stop partway through,** on the web and on TVs. SignalBox cut off a file that took longer than 30 seconds to send.
- On Roku, trailers no longer start by themselves over music that's playing.
- Update the server and the Roku app both to 0.85.0 for this one.

## 0.84.0 · 2026-12-22
Collections and playlists, on the web and on every TV app.
- **Collections.** Movies from the same series are together on one page, in the order they came out. You'll find them under **Library → Collections**, and there's nothing to set up: Radarr already knows which movies belong together. Ones you don't have yet show up too, so you can add them from there.
- **The rest of the series on a movie's page.** Open a movie that's part of a series and there's a row with the others.
- **Playlists.** Make your own from movies, episodes, a season or a whole show with the new **Add to playlist** button. Change the order, rename them, or take things out. Nobody else sees your playlists.
- **They play one after another.** Start a collection or a playlist and the next one comes up by itself at the end, whether that's a movie or an episode. **Shuffle** plays them in a random order.
- **Kids' limits count here too.** Someone with a limit only sees what they're allowed to watch, in collections and in playlists.
- Search finds collections and your playlists.
- Update the server and the Roku app both to 0.84.0 for this one.

## 0.83.0 · 2026-12-22
Your Immich library on the TV.
- **Photos on the Roku app and the other TV apps can show Immich now:** the timeline, favorites, albums and people, with photos and videos full screen and a slideshow. It says when and where each one was taken. Photo folders move to their own Folders tab.
- **It's off until you turn it on.** Other people use your TVs too, so you pick which ones show your photos, under **Settings → TVs** on the web. Only the person who connected Immich sees that choice.
- **Shared TVs need a PIN on your profile.** Without one anyone could pick your profile, so SignalBox won't show your photos there. If another admin changes your PIN, Immich goes off on Shared TVs until you turn it on again.
- TVs can only look. Deleting, uploading and editing stay on the web.
- The photo viewer on Roku carries on through the whole timeline. It used to stop at the photos the grid had loaded.
- Fixed on the TV apps other than Roku: pressing Up from the first photo went to the side menu when it should go to the tabs.
- Update the server and the Roku app both to 0.83.0 for this one.

## 0.82.1 · 2026-12-22
- **Fixed: long lines cut off in the Proxmox terminal.** Docker's progress bar uses dot characters that drew wider than the rest of the text, which pushed the timer off the right side of the screen. Every character now stays in its own column.
- The terminal keeps room for its scroll bar from the start, so the end of a line isn't covered once there's enough text to scroll.
- Roku app version 0.82.1 (no changes on the TV).

## 0.82.0 · 2026-12-22
Your own links on the dashboard.
- **A Links card.** Press Add link, type an address, and it's on your dashboard. Give it a name, a short note, and a group like Homelab or Work if you want. Everyone has their own links, and nobody else sees them.
- **Each site's icon, in a circle** like the other logos. SignalBox gets it from the site and works out how it fits: a full background goes right to the edge, and a black icon gets a light circle. A site without an icon shows its first two letters.
- **Links to your services get their usual logo.** Radarr at radarr.example.com looks like Radarr, even behind a sign-in page like Cloudflare Access.
- Don't like a site's icon? Give the link the address of another picture.
- **Edit** on the card moves links around (drag them or use the arrows), moves whole groups, and changes or removes a link.
- On phones and narrow cards, links look like a home screen: the icon with the name under it.
- For safety, only an admin's links can get an icon from an address on your home network. Everyone else's icons come from public websites only.
- Settings → Cached files shows the saved icons and can empty them.
- Roku app version 0.82.0 (no changes on the TV).

## 0.81.0 · 2026-12-22
Your dashboard keeps its layout on every screen.
- **The same rows everywhere.** Three cards side by side on a wide monitor are now three side by side on an upright monitor and on a tablet too. They used to turn into halves, which left a card alone next to an empty space, or into one long column.
- **What's in the cards adapts instead.** The gaps shrink first, then long lines wrap, so the text stays the same size and nothing gets cut off. Phones still stack the cards in one column.
- **The numbers at the top stay on one row** on tablets.
- **The menu fits on one line** on upright monitors and tablets on their side. It used to take two, and the name beside the logo makes room for it.
- Edit layout has the card sizes on tablets now.
- Roku app version 0.81.0 (no changes on the TV).

## 0.80.2 · 2026-12-22
- **Fixed: the loading logo on iPhones, iPads and Safari.** The orange wave slid out of the box and left it nearly empty before starting over. It rolls inside the box now, like everywhere else. The opening had the same problem on slow connections.
- Roku app version 0.80.2 (no changes on the TV).

## 0.80.1 · 2026-12-22
- **Fixed: Caddy wouldn't connect** and said it "didn't accept that key", even though Caddy has no key. Caddy 2.11 and newer took SignalBox for a web page and turned it away.
- If Caddy does refuse SignalBox, the message now says what to check.
- The Caddy guide says to restart Caddy after adding the `admin` line, because a reload stops with "host not allowed" the first time.
- Roku app version 0.80.1 (no changes on the TV).

## 0.80.0 · 2026-12-22
The glass look on computers and tablets, so SignalBox looks the same everywhere.
- **The bar at the top floats,** and the page blurs as it goes by underneath. The page you're on is lit up in your colour.
- **Menus, alerts, pop-ups and the audio player are floating glass too.** Cards and buttons are see-through, over a soft wash of colour that follows your theme.
- **Movie and show artwork** runs up behind the bar and fades into the page, instead of into black.
- **Tablets and narrow windows:** the menu is one line under the logo that slides sideways. With everything connected it used to take up to three lines.
- Settings has its list of sections on one piece of glass.
- If your computer or phone is set to reduce transparency, the glass turns solid.
- Phones look the same as in 0.78.0.
- Roku app version 0.80.0 (no changes on the TV).

## 0.79.0 · 2026-12-22
The glass look, on every TV: Roku, Android TV, Fire TV, LG and Samsung.
- **The menu floats over the picture.** The artwork behind Home now fills the whole screen, and it shows through the menu, blurred.
- **Buttons, rows and panels are see-through** with a bright edge, over a soft wash of colour. The corner by the menu is in the colour you picked.
- **The highlight hasn't changed.** Whatever you're on is still filled or ringed in your colour, so it's easy to spot from the couch.
- **On Roku,** SignalBox makes the blurred picture for the menu on your server, because a Roku can't blur by itself. It's a few KB for each title, kept in memory only.
- **On older LG and Samsung TVs** (before 2021) the menu and pop-ups are a darker tint, because those TVs can't blur.
- Nothing is blurred over a playing video, so 4K and HDR play as before.
- Fixed: your name at the bottom of the menu was pushed off to the side on Android TV, Fire TV, LG and Samsung.
- Fixed: a photo album without folders inside it showed the word "null" above the photos on those TVs.
- Fixed: a note that popped up while music was on landed underneath the now-playing card.
- Roku app version 0.79.0. TVs need both the new server and the new Roku app for the menu's glass.

## 0.78.1 · 2026-12-22
- **A cleaner opening.** The logo draws itself and stops there: the box first, then the orange wave in its place. The wave used to roll as it came in, and the app would cut it off partway through a roll. It's the same on the web, on phones and on every TV app.
- If SignalBox still isn't ready about a second later, the wave starts rolling so you can see it's working. All the other loading screens keep the rolling wave.
- Roku app version 0.78.1.

## 0.78.0 · 2026-12-22
A glass look on your phone, like the rest of iOS.
- **The bars and menus are floating glass.** The page blurs behind the bottom bar, the More menu, the buttons at the top, alerts and the audio player.
- **Cards are see-through,** over a soft wash of colour that follows your theme. Movie and show artwork now runs up behind the top of the screen.
- **Press, hold and slide along the bottom bar.** A glass lens lifts off the button and follows your finger, and letting go opens the page under it. Slide well off the bar to change your mind. A normal tap works as before.
- **Made to scroll smoothly.** Only the things that float blur what's behind them. Cards don't.
- The small number bubbles inside cards have room around the numbers, and long client names on Downloads stay inside theirs.
- Fixed: rows you can tap in the Subtitles card and a few others stuck out past the rest of the card.
- It's for any phone, iPhone or Android. Computers and tablets look the same as before.
- Roku app version 0.78.0 (no changes on the TV).

## 0.77.0 · 2026-12-22
Pick the buttons in your phone's bottom bar.
- **Choose which buttons sit in the bar, and in what order.** It's under **Account → Bottom bar**, or press **More** and then **Choose buttons**. Whatever you leave out goes under **More**.
- **Everyone has their own bar,** and it follows you to any phone you sign in on.
- **It stays the way you set it.** Connecting Music or Photos no longer moves your buttons around once you've picked them. If you haven't, the bar still fills itself like before, and **Back to automatic** returns to that.
- Requests waiting for your OK now show their number on **More** when Requests is in there.
- Roku app version 0.77.0 (no changes on the TV).

## 0.76.0 · 2026-12-22
Your Immich library, inside SignalBox.
- **Open your photos and videos.** Press **Open library** on the dashboard's Photos card, or **Photos** in the menu. You get your timeline, favorites, albums, people, archive and trash, and the latest uploads on the card open when you click them.
- **Manage them.** Favorite, archive, download, delete and restore, one at a time or lots at once. Make albums, rename them, pick a cover, and add or remove photos. Fix a photo's date, write a description, or put a name to a face.
- **Search by what's in the picture,** like "dog in the snow", or by file name or description.
- **Upload from your phone or computer.** Pick files or drag them onto the page. Big videos go up in small parts, so they get through a Cloudflare tunnel and carry on after a dropped connection.
- **Deleting is careful.** Photos go to Immich's trash first. Anything that can't be undone asks you first.
- **Only you can see it.** The library belongs to the admin who typed the Immich key in. Other people can't open it, and other admins no longer see the latest uploads on the card.
- Works with Immich 2, 3 and 4. Changing things needs a key with **All** permissions.
- Your photo folders are still there, under **Folders**.
- Roku app version 0.76.0 (no changes on the TV).

## 0.75.0 · 2026-12-22
A new look for the Proxmox install script.
- **It looks and works like the Proxmox community scripts.** You get the big title, an icon for each setting, and a tick as each step finishes, with menus instead of typed questions.
- **Default Install** picks everything itself. It only asks for your media folder, and which storage to use if you have more than one.
- **Advanced Install** goes through every setting, and Back takes you to the screen before. New here: IPv6, VLAN tag, DNS server, the port, where the template is kept, and a verbose mode.
- **Bad answers are caught before anything is made,** like an ID another container or VM is using, or a folder that isn't there.
- **If a step fails, you see the error.** It then offers to remove the half-made container.
- **It checks your graphics chip first.** Intel and AMD chips are passed in by default. NVIDIA cards aren't, because SignalBox can't use them this way.
- The settings you can put in front of the command (like `CTID=120 YES=1`) still work.
- Roku app version 0.75.0 (no changes on the TV).

## 0.74.0 · 2026-12-22
SignalBox opens with its own logo now.
- **The logo draws itself when SignalBox opens.** The box is drawn first, then the orange wave comes in and keeps rolling until the page is ready. It's the same on the web, on phones and on every TV app.
- **It never stops halfway.** SignalBox is often ready before the logo is, so the logo always finishes drawing first. That takes a little under 3 seconds. Reloading the page skips it, and so does opening a movie or show straight from your Roku's search.
- **The rolling wave is the loading sign everywhere else too,** in place of the plain spinning ring and next to "Loading…" on the Roku. Buttons keep their small ring.
- If your phone or computer is set to reduce motion, the logo stays still.
- **The Roku home screen icon has the SignalBox name** under the logo.
- **The iPhone home screen icon fits better.** The logo fills more of the icon. If SignalBox is already on your home screen, remove it and add it again to get the new one.
- Roku app version 0.74.0.

## 0.73.0 · 2026-12-22
Every episode has its own page, and shows have a cast.
- **Episode pages.** Click an episode to open its page, with a bigger picture, the full description, who directed and wrote it, its guest stars, and the rest of the season underneath. You can play it, mark it watched, download it, or step to the previous and next one. The play button on an episode's picture still starts it straight away.
- **Cast on show pages.** Shows in your library have a Cast row like movies do, and clicking someone opens their page. The cast comes from Seerr or TMDB if you've set one up, and from TVmaze if you haven't, so there's nothing to connect.
- **On your TV too.** In a season, press OK on an episode to open its page, or the Play button on the remote to start it. The Roku app and the Android TV, Fire TV, LG and Samsung apps all have the new pages.
- **Continue watching opens the episode.** Picking an episode there used to open the show's page. The play button on it still picks up where you left off.
- **Shows that aren't in your library** have a cast without Seerr or a TMDB key as well.
- Roku app version 0.73.0.

## 0.72.0 · 2026-12-22
Manage your downloads without opening the download client.
- **Remove downloads.** Every row on the Downloads page has a trash button, for SABnzbd, NZBGet, qBittorrent, Transmission, Deluge, rTorrent and JDownloader. Press **Select** to remove several at once. Half-finished files are deleted too, except with rTorrent, which leaves them on the disk.
- **Remove and find another.** If Radarr, Sonarr or Lidarr asked for the download, you can have them block that release and look for a different one.
- **Pause one, or move it to the top.** Next to the trash button. JDownloader can only pause everything at once, and rTorrent has no queue order to change.
- **Stop unpacking** a SABnzbd or NZBGet download that's stuck.
- **Tidy up History.** Remove old entries, and download failed SABnzbd and NZBGet ones again. For torrents and JDownloader you can delete the files as well. That's off unless you tick it.
- **On your TV too.** On the Downloads screen, press OK on a download to pause it, move it up or remove it.
- The Downloads page shows up to 100 SABnzbd downloads now. It used to stop at 20.
- Roku app version 0.72.0.

## 0.71.2 · 2026-12-22
- **Size per episode in Find releases on the TV.** Season packs on the Roku, Android TV, Fire TV, LG and Samsung now show their size per episode under the total size, like "1.5 GB an episode". Releases that cover a few episodes show it too. Before, it was mixed into the green line under each release, and only sometimes.
- Roku app version 0.71.2.

## 0.71.1 · 2026-12-21
- **The dashboard stays put while you scroll on an iPhone.** Cards refresh every few seconds, and in Safari 27 each refresh could throw the page ahead, sometimes by half a screen. That was worse further down, with more cards above you. Safari's part in it is switched off now, and the Watchlist, Downloads, Requests and Services cards are only redrawn when something in them changed.
- Roku app version 0.71.1 (number only).

## 0.71.0 · 2026-12-21
- **Trailers behind Roku Home.** Stay on a poster for a few seconds and its trailer plays behind the title and description, like on the movie and show pages. Only trailers already on your server play there, so moving along a row never starts downloads.
- **Roku trailer previews have sound now,** on Home and on movie and show pages. They play once through, then the picture comes back.
- Roku app version 0.71.0.

## 0.70.4 · 2026-12-21
- **Trailer previews on the Roku play again.** Sit on a movie or show page for a few seconds and the trailer plays quietly behind the title and buttons.
  - With Trailarr connected, a title with no trailer file yet asks Trailarr for one, and the preview starts once it's downloaded. If Trailarr can't get it, the server fetches the YouTube trailer instead.
  - A trailer file the Roku can't play as it is (for example with Dolby audio) is converted while it plays, instead of being skipped.
- Roku app version 0.70.4.

## 0.70.3 · 2026-12-21
- **Every service logo is in a circle,** in the logo's own colour: dashboard cards, Services tiles, Settings, and the small ones in lists. They're all the same shape now and match the stacked Radarr and Sonarr logo.
- Roku app version 0.70.3 (number only).

## 0.70.2 · 2026-12-21
- **One logo for your media servers.** Recently added shows Plex, Jellyfin, Emby and Kodi as one logo, a stack of overlapping circles in each one's colour. Radarr and Sonarr's combined logo now has the same look.
- **Kodi in Recently added.** New movies and episodes in Kodi's own library show up there too. If the Kodi box is off, the row just leaves them out.
- **Scroll bars under sideways rows.** With a mouse, rows like Continue watching, Recently added and Cast now have a scroll bar underneath as well as the arrows, so you can drag straight to the end.
- Roku app version 0.70.2 (number only).

## 0.70.1 · 2026-12-21
- **Edit layout sits at the top of the dashboard,** above the row of boxes, so there's no longer a gap between the boxes and your cards.
- Roku app version 0.70.1 (number only).

## 0.70.0 · 2026-12-21
People can change their own name.
- **Your name, your choice.** Account has a Name box, and so does Settings on your own TV (Roku and the other TV apps). It's the name on Who's watching and next to your requests. The username you sign in with stays the same.
- **Admins have the last word.** Settings → People has Change name for everyone, with a switch so that only admins can change it from then on.
- **No pretending.** Nobody can pick a name someone else here already goes by, and a name you pick yourself never changes which Plex or Jellyfin account you're matched with. Names can't be changed from a Shared TV.
- Roku app version 0.70.0.

## 0.69.0 · 2026-12-21
Click someone in the cast to see what else they're in.
- **A page for everyone in the cast.** Pick a face in a Cast row, on the web, the Roku app or the other TV apps. The page starts with the movies and shows in your library, with the part they play, then lists the rest of their work, best known first. Titles you don't have open their own page, with the trailer and **Add to Watchlist**.
- **Works without extra services.** With Seerr or a TMDB key you also get their life story and the most complete list. Without either, the list comes from Wikidata and the cast lists in your own Radarr.
- **Rating limits count here too.** A limited profile only sees titles within its limit.
- Roku app version 0.69.0.

## 0.68.3 · 2026-12-21
- **Narrow cards stay a sensible height.** A dashboard card that isn't full width now scrolls inside when its list is long, so Services or Tailnet no longer stretches the whole row. The bottom fades while there's more below. Full-width cards, and every card on a phone, still show everything.
- **Fixed: Recently added and Trending** had their posters squeezed in beside the title since 0.68.1. They're back underneath it.
- Roku app version 0.68.3 (number only).

## 0.68.2 · 2026-12-21
- **The Watchlist button sits right next to Play** on movie and show pages, on the web, the Roku app and the other TV apps.
- Roku app version 0.68.2.

## 0.68.1 · 2026-12-21
- **Arrows on rows.** Cast, seasons, extras, Recently added, Trending, Reading and every other row that scrolls sideways lost its scroll bar. The side with more fades out and has an arrow button to click. On phones and tablets you swipe, as before.
- **Quieter scroll bars.** Pages, windows and lists have a slim dark scroll bar that turns your theme colour when the mouse is on it. In Firefox it stays dark, because Firefox can't change it under the mouse.
- Roku app version 0.68.1 (number only).

## 0.68.0 · 2026-12-21
My list is now your Watchlist, and it can hold things you already have.
- **My list is called Watchlist** everywhere: the web, the Roku app, the other TV apps and the docs.
- **Add anything to it.** Movies and shows in your library have a bookmark button on their page, on the web and on TVs. Press it to remember a title for later, press it again to take it off. If it's on your Plex or Jellyfin watchlist already, the button says so.
- **One line per title on Requests.** The same movie or show asked for in Pulsarr, Seerr and SignalBox, or by several people, is now one line with every name and every tag. Approve and Deny answer all of them at once. 4K requests, and different seasons waiting for an OK, stay separate.
- **Titles in your library are recognised every time.** Radarr's and Sonarr's own lookup sometimes misses that they already have a title, which could turn adding one into a new request.
- Roku app version 0.68.0.

## 0.67.0 · 2026-12-21
Everyone's own Plex progress syncs now, not just the admin's.
- **Connect Plex.** Each person can connect their own Plex account on their Account page, and their progress syncs both ways from then on. Your Plex server has to be shared with them.
- **Admins can do it for them.** Settings → People has Connect Plex for each person, so everything is in place before they first sign in. Open the link in a private window and sign in to Plex as them. If Plex signs in as you by mistake, SignalBox says so and changes nothing.
- **Nothing more than it needs.** You sign in on Plex's own page, so SignalBox never sees a password. It keeps a key to this one server for that person, not one for their whole Plex account, and no key is ever sent to a browser or a TV.
- **Fixed: Off didn't stay off.** With Plex or Jellyfin progress turned off or set to another account for someone, opening Home could bring in the automatic account's progress again.
- Roku app version 0.67.0 (number only).

## 0.66.1 · 2026-12-21
- **One logo for Radarr and Sonarr.** My list and Coming up on the dashboard now use the same combined logo as the Library card.
- Roku app version 0.66.1 (number only).

## 0.66.0 · 2026-12-21
Pick up in SignalBox where you left off in Plex or Jellyfin, and the other way around.
- **Progress from Plex and Jellyfin.** Something you're halfway through on either server shows in Continue watching with the time left, on the web and the TV apps. Posters, seasons and pages show the same progress and watched marks. The newest position wins.
- **And back again.** What you watch, or mark watched or unwatched, in SignalBox is sent to both servers.
- **On by itself.** Jellyfin users are matched to people by name. Plex progress belongs to the account whose token is saved, so it goes to the first admin. Settings → People has who's who, a switch to stop sending progress back, when it was last checked, and **Sync now**.
- **Good to know.** Titles are matched to Radarr and Sonarr by id. Progress isn't copied between Plex and Jellyfin themselves. Marking something unwatched there can take up to 12 hours to show here, unless you press Sync now.
- Roku app version 0.66.0 (number only).

## 0.65.0 · 2026-12-21
Resize the dashboard's cards, and choose what each one shows.
- **Card sizes.** In Edit layout, each card can be a third, half, two thirds or the full width of the page. Pick a size or pull the card's right edge. Auto, the default, keeps a card's usual size and lets it stretch to fill its row.
- **Cards change with their size.** A wide Downloads card shows more of the queue, with unpacking on the right. Now playing, My list, Requests and Coming up use two columns at full width, the last three with room for more. Small cards stack their contents and drop the extras.
- **Leave out what you don't need.** Many cards list their parts in Edit layout: tap Cameras on the Home card, or Unpacking on Downloads, to turn it off. Cameras you turn off aren't loaded either.
- **Trailers and VPN share a row** by default, since neither needs the full width.
- **Your picture opens your account page,** on phones too, and it now sits at the far top right. Sign out moved there from the top of every page.
- Roku app version 0.65.0 (number only).

## 0.64.1 · 2026-12-21
- **Chip text is centred on Roku.** The words in the small chips on posters, albums, episodes and movie pages sat too high, because the pill behind them was drawn taller than it should be.
- Roku app version 0.64.1.

## 0.64.0 · 2026-12-21
Trending movies and shows, and a real page for titles you don't have yet.
- **Trending row.** Popular movies and shows, whether or not they're in your library, on the web dashboard and on Home in the Roku app and the other TV apps. Titles you have say so and open their page.
- **It works without another service.** Movies come from Radarr, which already knows what's trending on TMDB. Shows come from Seerr if it's connected, or TMDB if you saved a key under Settings → Video playback. With neither, they come from TVmaze, which needs no account: popular shows with new episodes this week. The list is made in the background and kept for 6 hours. Outside the US, set `SB_DISCOVER_COUNTRY` (two letters, like `GB`) for TVmaze's TV schedule.
- **Titles you don't have open on a page too.** From Trending, Search or My list, a movie or show that isn't in your library opens a page like the ones that are: artwork, description, similar titles from your library, and the cast when Seerr or a TMDB key is there to look it up. **Add to my list** sits where Play would be, next to **Trailer**. Admins on a TV also get **Add and pick a release**. The old pop-up on the TVs is gone.
- **Kids' limits apply.** A limited profile only sees and opens titles rated within its limit; unrated ones are hidden.
- **The player no longer opens on top of another page.** If you left while a video was still loading, the player could cover the page you went to.
- Turn the row off for everyone under Settings → Requests, or just hide the card on your own dashboard with Edit layout.
- Roku app version 0.64.0.

## 0.63.1 · 2026-12-21
- **Fast-forward previews are made when something plays.** "Make fast-forward previews ahead of time" in Settings → Video playback is now off unless you turn it on, so SignalBox no longer works through the whole library in the background. Previews are made the first time something plays, which takes under a minute for most movies. A server where this was saved as on keeps it on; turn it off there to match.
- Roku app version 0.63.1 (number only).

## 0.63.0 · 2026-12-21
SignalBox's background work no longer keeps a CPU core busy.
- **Fast-forward previews stop when their folder is full.** The previews folder has a 2 GB limit. On a big library the pass used to make more than fit, so the oldest were deleted and then made again on the next pass, every 6 hours, forever. Now the pass stops when the folder is nearly full and keeps what it made. The rest are made the first time each one plays. Settings → Video playback says when this happens. To keep more, raise `SB_BIF_CACHE_MB` (in megabytes).
- **Files that fail aren't tried again and again.** A file ffmpeg can't read used to be tried on every pass. Now it's skipped until the file changes (a new copy is tried). A play tries it again after a day.
- **Lowest CPU priority.** Previews and the intro and credits search run ffmpeg at the lowest priority, so Plex, Jellyfin, playback and the rest of the server always go first. The previews pass also keeps to one core.
- **Previews wait while someone watches.** Like the intro and credits search, the previews pass now pauses while anyone is watching something SignalBox converts.
- Roku app version 0.63.0 (number only).

## 0.62.3 · 2026-12-21
- **Recently added scrolls sideways.** It's one row of posters, like Plex. To see the rest, swipe, use a trackpad or Shift + mouse wheel, or press the arrow buttons at the card's top right. The buttons show only when there's more to see.
- Roku app version 0.62.3 (number only).

## 0.62.2 · 2026-12-21
- The Recently added card no longer shows a thin strip of the next row of posters under the first one (from the extra hover room added in 0.62.0).
- Roku app version 0.62.2 (number only).

## 0.62.1 · 2026-12-21
- Same app as 0.62.0. The 0.62.0 release check stopped because the Roku app's version number wasn't bumped with it. Roku app version 0.62.1 (number only).

## 0.62.0 · 2026-12-21
Dashboard card polish from Tanner's feedback.
- **Cameras open big and live.** On the Home card, click a camera to open it across nearly the whole screen, with a new picture every second (like twaynick-dashboard). Buttons along the bottom switch to the other cameras. The cameras on the card now share the card's full width, up to four to a row.
- **No more camera flicker.** The card used to rebuild the camera pictures on every refresh, so they went blank for a moment. Each new picture now loads out of sight and replaces the old one only once it's ready.
- **Smoke detector chip moved up.** Smoke, CO and leak sensors sit with the other chips at the top right of the Home card. With more than two, they share one chip ("3 detectors OK"), and any that's going off is always shown by name.
- **The thermostat doesn't jump back.** Cloud thermostats take a few seconds to report a new set point, so the card flipped back to the old temperature and the next + or − started from the old number. The card now keeps what you picked (for up to 45 seconds) until Home Assistant reports it. Mode buttons work the same way.
- **Recently added posters have room to breathe.** A bit more space under the title, and a hovered poster's lift and glow are no longer cut off at the top.
- **Approved requests open their page.** On the Requests card's Approved tab, click a title or poster to open its movie or show page.
- **Proxmox buttons line up.** A VM has no terminal inside SignalBox, only Proxmox's own console, so its Console button now takes the space of Terminal and ↗. Reboot and Shut down sit in the same place on every row.

## 0.61.4 · 2026-12-21
- **Every chip's text is centred.** On the web and the TV page, chips and tags were spaced letter by letter, which left a gap after the last letter and pushed the words left. They're now balanced and centred both ways. On the Roku, the album badges and the episode Watched chip are centred like the poster badges and the chips on movie pages.
- Roku app version 0.61.4.

## 0.61.3 · 2026-12-21
- Roku: the badges on posters (Watch, Tracked, Downloading and so on) are sized to their words again. On a real Roku a label reports the width it was given, not the width of its text, so 0.61.1 stretched every badge across the poster. The label now sizes itself to the text before the pill is measured.
- Roku app version 0.61.3.

## 0.61.2 · 2026-12-21
- Fixes the release check that failed on 0.61.1: one clean-up test timed a 50 ms cache too tightly, and GitHub's slower runner went past it. Nothing else changed; same app as 0.61.1.
- Roku app version 0.61.2 (number only).

## 0.61.1 · 2026-12-21
Roku fixes from Tanner's TV.
- **Search on the Roku opens the page for anything in your library.** A title marked Tracked now opens its movie or show page instead of the "nothing has downloaded" pop-up. The page reads your library directly, so a movie with a file plays even when the server is older than 0.61.0. A movie with nothing on disk says "Not downloaded yet" and still has its trailer, and admins get Find releases there.
- **Trailer falls back to YouTube instead of a QR code.** When Trailarr can't get a trailer for a title in your library, the Roku now asks your server to fetch the YouTube trailer itself and plays it, like it does for search results. The QR code only shows if that fails too.
- **No more blank white square.** If the QR picture can't load, the pop-up just says why. If the server is too old for TV trailers (it answers "Not found"), the TV says the server needs an update.
- **Chip text is centred.** The quality chips on movie pages (BLURAY-1080P, H.264 and so on) and the badges on posters are sized to their words, with the text centred both ways.
- Roku app version 0.61.1.

## 0.61.0 · 2026-12-21
Search finds what's on disk, and movie and show pages look more like Plex.
- **Search knows what's in your library.** Radarr's search sometimes says a movie in your library has no file (or isn't in the library at all), so the Roku said "It's in Radarr but nothing has downloaded" for titles you do have, like A Charlie Brown Christmas. Search results are now checked against the library itself, so anything on disk opens its page and plays. Library titles that match what you typed show up even when Radarr or Sonarr's search leaves them out.
- **Icon buttons, like Plex.** On movie, show and season pages the buttons are round icons (play, start over, mark watched, trailer, subtitles, find releases and so on). The words slide out when you hover over one on the web, or land on it with the remote on a TV. On phones, Play keeps its words and the rest sit in a row of round icons.
- **Round, smaller cast photos** on the Roku, and a bit smaller on the web and other TVs.
- Roku app version 0.61.0.

## 0.60.1 · 2026-12-21
Cached files are kept tidy.
- **Regular clean-up.** A minute after SignalBox starts, then every 6 hours, it removes half-made files left behind by a restart (trailer downloads, phone conversions, preview pictures, conversion folders in `/tmp`), and cached files nobody has used in 60 days. Each cache is also trimmed back to its size limit, so a lowered limit takes effect.
- **Settings → Cached files** (admins) shows how much room YouTube trailers for Roku, phone downloads, fast-forward previews, photo thumbnails, subtitles and books take, with an **Empty** button for each, **Empty all**, **Clean up now**, and how long unused files are kept (14, 30, 60 or 90 days, or never).
- **Conversions for TVs and iPhones stay just ahead.** ffmpeg used to keep converting to the end of the film while you watched, filling `/tmp` with gigabytes and keeping the CPU or GPU busy. Now it pauses once it's about 3 minutes ahead of the viewer and carries on as they catch up.
- **Fast-forward previews for files that left your library** (deleted, or replaced by a better copy) are removed after the next full pass over the library. Nothing is removed if Radarr or Sonarr didn't answer during the pass.
- **Less memory over time.** Remembered answers from services (trailer lookups, titles and so on) no longer pile up for good: expired ones are dropped and there's a ceiling. Seek-bar preview pictures kept in memory are capped at 16 MB.
- Backups: anything in the config folder's `cache` folder can be left out. The docs say so now.
- Includes 0.59.0 (terminal copy and paste). 0.60.0 was the same clean-up built without it, so skip that one.
- Roku app version 0.60.1 (no changes besides the number).

## 0.59.0 · 2026-12-20
- **Copy and paste in the terminal** (node shells and container consoles).
  - Copy: select text and press **Copy**, or use Ctrl+C or Cmd+C. While text is selected, Ctrl+C copies it instead of interrupting the shell, and Ctrl+Shift+C works too. With nothing selected, **Copy** takes the whole screen. The spaces that pad each line are trimmed off.
  - Paste: press **Paste**, or use Ctrl+V or Cmd+V (or Ctrl+Shift+V). Editors like vim and nano get it as one paste, so it isn't auto-indented.
  - On phones, long-press to select, then use **Copy**. Browsers only let a page read the clipboard on https, so on a plain http address or a phone, **Paste** opens a small box: paste into it, then send it to the terminal. If a browser won't let SignalBox copy, it shows the text selected in a box so you can copy it yourself.
- Roku app version 0.59.0.

## 0.58.0 · 2026-12-20
Trailarr.
- **Trailarr as a service.** Connect it under Settings → Services → Library. Trailarr saves trailers next to your movies and shows, so they play straight away on the web and every TV, Roku included.
- **Trailer on a Roku asks Trailarr.** For a movie or show in Radarr or Sonarr that has no trailer yet, pressing Trailer asks Trailarr for it, waits while it downloads, then plays it. After that it's there for everyone. If Trailarr can't get one, the TV says why and shows the QR code.
- **YouTube fetching only for the rest.** With Trailarr connected, the Roku only fetches YouTube trailers itself for titles that aren't in Radarr or Sonarr (search results, requests).
- **Trailers card on the dashboard:** how many titles have a trailer, what Trailarr is downloading, and anything that keeps failing, with Trailarr's reason.
- Admins get **Get the trailer (Trailarr)** in the ⋯ menu on movie and show pages.
- Roku app version 0.58.0.

## 0.57.0 · 2026-12-20
Trailers and previews.
- **Trailers for everything.** Movies and shows get a Trailer button even with no trailer file. Movie trailers come from Radarr. Show trailers come from Seerr, or from a free TMDB key you can add under Settings → Video playback → Trailers.
- **Trailers before you add something.** Search results, My list and Requests have a Trailer button on the web. On the TV apps, picking something you don't have yet offers Watch the trailer.
- **Previews behind the page.** After a few seconds on a movie or show page, the trailer plays muted behind the artwork, like Plex. A trailer file is used first, then YouTube. Turn it off under Settings → Account → Playback on the web, or Settings → Playback on a TV.
- **YouTube trailers on the TV page** (LG, Samsung, Android TV and Fire TV): they play full screen, Play/Pause pauses, Back closes.
- **YouTube trailers on the Roku, right on the TV.** Roku can't play YouTube itself, so the first time someone presses Trailer your server fetches it once with yt-dlp and keeps it, and the Roku plays it like any video. Previews behind the page work the same way, and Search has Watch the trailer too. If YouTube won't give a trailer up, the Roku shows a QR code to watch it on your phone. Admins can turn this off under Settings → Video playback → Trailers.
- Roku app version 0.57.0.

## 0.56.5 · 2026-12-20
- **Keep just your first letter.** It's now the first choice on the TV's picture screen too (the web already had it), drawn on your colour.
- **Pick the colour behind your picture.** A row of 12 colours sits under the pictures on the TVs and on the web's Account page. Pick one and every picture (and your letter) is drawn on it. The rainbow one goes back to each picture's own colour. Who's watching, the web header, People and Requests all use it.
- Fixed: some pictures (the cat, owl, star, controller and a few others) didn't show on the web and the TV page in 0.56.2 to 0.56.4. The Roku wasn't affected.
- Roku app version 0.56.5.

## 0.56.4 · 2026-12-20
- The rocket profile picture's fins now start at the edge of the body, so their line ends no longer show inside it.
- Roku app version 0.56.4.

## 0.56.3 · 2026-12-20
- Profile picture fixes: the fox looks like a fox (tall ears and a fluffy ruff), the planet is back to a clean ringed planet, the game controller has four buttons, the lightning bolt has its fourth spark on the top right, and the crown has three jewels.
- Roku app version 0.56.3.

## 0.56.2 · 2026-12-20
- **Profile pictures are white line art.** No more coloured fills inside the drawings, just clean white lines on each colour circle, so the whole set matches.
- The game controller is redrawn.
- The SignalBox logo picture is replaced with headphones. Anyone who picked the logo gets the headphones.
- Roku app version 0.56.2.

## 0.56.1 · 2026-12-20
- **Nicer profile pictures.** All 16 are redrawn to fit a circle, with soft lighting, a shadow under each character, and faces with eyes that shine. The fox, owl, cat, rocket and popcorn got the biggest makeovers.
- On the Roku's Who's watching screen, people without a picture now get a round face too, so everyone matches.
- Roku app version 0.56.1.

## 0.56.0 · 2026-12-20
Profile pictures.
- **Pick a picture:** 16 SignalBox pictures to choose from (a robot, a fox, popcorn, a rocket and more). The TV asks for one the first time each person uses it, before the colour and subtitle questions. People who already went through those questions get asked once for just the picture. Back skips it.
- **Who's watching** on shared TVs shows everyone's picture instead of their initial.
- **Change it any time:** Settings → Picture on the TV, or the new Profile picture card on the web's Account page. "No picture" goes back to the initial.
- Pictures also show in the web header, People, and next to requests. The getting-started guide has an optional "Pick a profile picture" step.
- Roku app version 0.56.0.

## 0.55.0 · 2026-12-20
TV apps: Home order, switching profiles, and SignalBox's own icons (Roku and the other TV apps).
- **Home order:** Continue watching first, then Recently added movies and Recently added shows, then My list.
- **Switch profile from the name:** "Who's watching" is gone from the side menu. On a shared TV, go down past Settings to your name in the bottom corner and press OK to switch profiles.
- **New icons:** a matching set drawn for SignalBox: Home, Search, My list (a bookmark), Library, Music, Photos, Downloads, Settings, and more. The Library tabs now have their own Movies (clapperboard) and Shows (TV) icons instead of the Radarr and Sonarr logos.
- Up and down in the side menu stay in the menu.
- Roku app version 0.55.0.

## 0.54.4 · 2026-12-20
- **New container / New VM fits phones.** On a phone it now fills the screen edge to edge like the other pop-ups, so it doesn't stick off the right side with the page showing behind it, and the ✕ isn't up against the edge anymore. The **Delete files** pop-up had the same problem and is fixed too.
- Roku app version 0.54.4.

## 0.54.3 · 2026-12-19
More fixes from Tanner's TV.
- **Live download numbers on My list.** The progress now comes straight from SABnzbd, qBittorrent or your other download client, instead of Radarr/Sonarr's copy, which can be up to a minute old. It also shows the download speed, like "50.8 MB/s · About 6 min left". The Roku checks every 2 seconds, the other TV apps every 3, and the web every 3.
- **Find releases on Shared TVs without a PIN** is now a setting. Turn on **Allow on Shared TVs without a PIN** under **Settings → TVs** on the web. It's off by default.
- The **\*** hint at the bottom of the Roku's My list is easier to read, and the list can't run over it anymore.
- Button text is centred on the Roku and on the other TV apps' pop-ups.
- Roku app version 0.54.3.

## 0.54.2 · 2026-12-19
Roku fixes from Tanner's TV.
- **My list** shows 5 rows at a time, so the last one isn't cut off at the bottom of the screen.
- A show with nothing downloaded yet no longer shows the SEASONS label on top of More like this.
- **\*** on a movie or show page opens Find releases too.
- When Find releases isn't available, pressing **\*** says why: the server is older than 0.52, it's a Shared TV and your profile has no PIN, or Radarr/Sonarr isn't connected.
- Roku **Settings** shows the server's version next to the app's.
- Roku app version 0.54.2.

## 0.54.1 · 2026-12-19
- **Find releases on Shared TVs** for admin profiles that have a PIN. The TV only acts as you after the PIN is typed, so it stays safe. Profiles with no PIN still don't get it, and neither do members. Downloads stays on admins' own TVs.
- Roku app version 0.54.1.

## 0.54.0 · 2026-12-19
Small TV polish for shows you've watched.
- **Watch again:** a show you've seen all of now has a **Watch again** button for its first episode on the Roku and the other TV apps. Before, it had no play button at all.
- **\* on an episode** marks it watched, or unwatched if it already is. This works on the Roku's season screen and on the episodes of a show page in the other TV apps. The Roku shows a hint at the bottom of the screen.
- Roku app version 0.54.0.

## 0.53.1 · 2026-12-19
- **\* on My list opens Find releases** on the Roku (and the menu key on the other TV apps), for admins on their own TV. A title that isn't in Radarr or Sonarr yet, like one only on your Plex watchlist, is added without searching first. My list shows a reminder of the key at the bottom.
- A request still waiting for approval says so instead of a vague error when you try to pick a release for it.
- Roku app version 0.53.1.

## 0.53.0 · 2026-12-19
Mark watched and unwatched, like Plex.
- **On the web:** every episode has a tick at its top right to mark it watched or unwatched. A season page has **Mark season watched**, and a show page has **Mark watched** for the whole show (or **Mark unwatched** once it's all seen). Movies already had this.
- **On the Roku and the other TV apps:** movies get **Mark watched** / **Mark unwatched**. Shows get **Watched…**, where you can mark the next episode, a season or the whole show.
- Marking episodes watched moves Continue watching and Up next on to the episode after them, the same as watching them would.
- Roku app version 0.53.0.

## 0.52.0 · 2026-12-19
Find releases from the TV.
- **Find releases on the Roku and the other TV apps** (Android TV, Fire TV, LG, Samsung), for admins on their own TV. Open a movie or show and pick **Find releases**: SignalBox searches your indexers through Radarr or Sonarr and lists every release with its size, quality, indexer, age and seeders. OK on one, confirm, and it's grabbed, just like Find releases on the web.
- For shows it opens on the season that's missing the most, on season packs when there are any, with the size per episode and the smallest pack marked. Buttons along the top pick another season or one episode, switch between packs, episodes and everything, sort by size or age, and narrow it to 4K, 1080p, 720p or SD. Releases Radarr or Sonarr turned down show the reason in amber and ask before grabbing.
- **Add and pick a release** in TV search: a title you don't have yet is added without searching, and Find releases opens for it straight away. Titles already in your library but not downloaded offer Find releases too.
- Never on a Shared TV and never for members; the server checks that on every call.
- Roku app version 0.52.0.

## 0.51.0 · 2026-12-19
One search for everything, like Plex.
- **Search everything** from the magnifying glass next to the logo, or press **/** on any page. One box finds movies and shows you have, artists, albums and songs, books, and titles you could add, each filling in as soon as it's found. The words stay in the address, so Back from a movie brings you straight back to your results.
- **Music in TV search** on the Roku and the other TV apps: type an artist and you get their albums, type an album and it's there next to the movies and shows.
- **Recently added music** on the TV Home screen (Roku and the other TV apps) when Navidrome is connected. OK opens the album.
- Roku app version 0.51.0.

## 0.50.0 · 2026-12-19
Music and photos on your TVs.
- **Music on the Roku and the other TV apps** (Android TV, Fire TV, LG, Samsung). Rows of albums, an album page with Play and Shuffle, and music that keeps playing while you look around, with a small now-playing card in the corner. Play/Pause, >> and << on the remote work from anywhere. Starting a video stops the music.
- **Photos on the TVs:** the timeline and your albums, a full-screen viewer (left and right to move, OK for the details) and a slideshow on Play/Pause. Phone videos play too. Put an album on first for a slideshow with music.
- The Roku menu fits Music and Photos by moving its items a little closer together.
- Roku app version 0.50.0.

## 0.49.0 · 2026-12-19
Plex-style libraries, part 2: photos.
- **New Photos page.** Add the folders where your photos already live in **Settings → Photos**, and everyone gets a timeline (newest first, by month, with a Jump to menu) and albums made from your folders, with folders inside folders.
- **Full-screen viewer** with arrow keys and swipes, details (date taken, camera, file), download the original, and the browser's Back button closes it.
- **Slideshow** from the viewer or any album. Phone videos sit next to the photos and play in the viewer.
- Dates come from the photo's own EXIF data (JPEG, TIFF and iPhone HEIC) or the video's recording time. Photos are turned the right way up. Smaller copies are kept in the config folder (`SB_PHOTO_CACHE_MB`, 4 GB by default).
- A folder can be for everyone or only for admins. SignalBox only reads the folders.
- Web only for now.
- Roku app version 0.49.0 (no changes).

## 0.48.0 · 2026-12-19
Plex-style libraries, part 1: music.
- **New Music page** for everyone when Navidrome is connected: recently added, recently played, most played and a few random albums, plus Albums, Artists and search across artists, albums and songs.
- **Album and artist pages** with big covers, **Play** and **Shuffle**, and every song listed with its length.
- **Music player** along the bottom of the page that keeps playing while you move around SignalBox, with next/previous, a seek bar and lock-screen controls on phones. Songs a browser can't play are converted to MP3 on the way. Plays count in Navidrome, so they show up in "recently played".
- Starting music pauses an audiobook and the other way round.
- Web only for now; the TV apps don't have music yet.
- Roku app version 0.48.0 (no changes).

## 0.47.0 · 2026-12-19
Plex-style playback, part 5: downloads for offline.
- **Download movies and episodes to a phone, tablet or computer** and watch them with no connection. **Download** on a movie, **Download season** (the episodes you haven't watched) or the download button next to an episode, in Best, Good or Small quality.
- Files a phone can't play as they are get converted to MP4 on the server first (one at a time), and the copy is kept so the next download of it starts right away. Subtitles go along.
- New **Offline** page lists what's on the device and how much room it takes. With no connection, SignalBox opens straight to it, and your place is sent back to the server once it's reachable.
- Downloads need SignalBox on an https address (a browser rule), and the page has to stay open while it downloads.
- Removed a leftover copy of the old app.js from the public folder.
- Roku app version 0.47.0 (no changes).

## 0.46.0 · 2026-12-19
Plex-style playback, part 4: casting.
- **Cast to a Chromecast or Google TV** from Chrome on a phone or computer. The player becomes a remote (play/pause, skip, subtitles), **Stop casting** carries on where the TV was, and the next episode plays on the TV when one ends. Chromecast needs SignalBox on an https address (Google's rule); see the docs.
- **AirPlay** from Safari on an iPhone, iPad or Mac to an Apple TV or AirPlay TV, with its own button in the player.
- **Play on a Roku** from any browser: the TV button in the player lists your Rokus (and shared ones), and the Roku opens SignalBox and carries on from where you were. The Roku app now tells SignalBox its address on your network when it starts.
- The TV gets a key for just that one video (12 hours), so it can fetch it without signing in. Files a Chromecast can't play are converted on the way.
- Roku app version 0.46.0.

## 0.45.0 · 2026-12-19
Plex-style playback, part 3: trailers and extras.
- **Trailers and extras on the movie and show pages.** Trailers, featurettes, behind the scenes, deleted scenes and the rest show in a row under the cast, with a **Trailer** button next to Play. They're found next to your files with the same folder names Plex and Jellyfin use (`Trailers/`, `Featurettes/`, `Deleted Scenes/`, `name-trailer.mkv` and so on), including season folders for shows. Works on the web, the Roku app and the other TV apps.
- No trailer on disk? On the web, the Trailer button plays Radarr's YouTube trailer in a pop-up (privacy-enhanced player).
- Extras play like anything else (converted if needed, subtitles, previews) and don't end up in Continue watching. Kids' limits apply to them too.
- Roku app version 0.45.0.

## 0.44.0 · 2026-12-19
Plex-style playback, part 2: kids' limits.
- **Cap what someone can watch at a rating.** In **Settings → People**, set a member to Teens (up to PG-13 / TV-14), Kids (up to PG / TV-PG) or Little kids (G, TV-Y7, TV-G). Everything above it disappears for them on the web and every TV app: Library, Home, Continue watching, More like this, Recently added, the calendar and search. Unrated things are hidden too. The server also refuses the files themselves, so a saved link doesn't get around it.
- A limited person can only request what fits their limit, and those requests always wait for an admin.
- **Profile PINs for shared TVs.** Give your profile a 4-number PIN under **Account → Profile PIN**, and "Who's watching?" on a shared TV asks for it before opening your profile (Roku uses its own number pad, and the other TV apps take the remote's number keys too). Changing it needs your password; an admin can clear a forgotten one. Five wrong tries locks that TV out for 5 minutes.
- Fixed: changing Playback settings on the Roku (from 0.43.0) didn't save.
- Roku app version 0.44.0.

## 0.43.0 · 2026-12-19
Plex-style playback, part 1.
- **Skip intro.** A Skip intro button shows during a show's theme song, on the web, the Roku app and the other TV apps (press OK on a TV).
- **Up next when the credits start.** The next episode shows with its picture and a countdown, then plays. **Watch credits** puts it away. Movies, and the last episode you have of a show, get a **Skip credits** button instead.
- **"Are you still watching?"** After 3 episodes in a row with nobody pressing a button, the next one waits until someone answers.
- SignalBox finds intros and credits itself: chapters named Intro or Credits, the theme song that a season's episodes share (it listens to the first and last minutes of each), or credits on screen (mostly black with small white text). Each file is looked at once, in the background, newest shows first, and never while someone's watching something converted. Whatever you press play on goes first. See or turn it off in **Settings → Video playback → Find intros and credits**.
- **Account → Playback** (web) and **Settings → Playback** (TV): skip intros and credits with a button, by themselves, or not at all; play the next episode by itself or wait; and when to ask "Are you still watching?" (after 2 to 8 episodes, or never). It's per person, and the web and TVs share it.
- Roku app version 0.43.0.

## 0.42.1 · 2026-12-19
- Home Assistant card: malfunction and trouble sensors (an alarm panel makes two for every door and light) are no longer listed one by one in green. Like twaynick-dashboard, they're counted in the health chip at the top ("All systems normal", or "2 issues" in red), and one shows up by name, in red, only while it's reporting a problem. Smoke, CO, gas and leak sensors are still listed, now as "Hall smoke OK" or "Hall smoke ALERT".
- Roku app version 0.42.1.

## 0.42.0 · 2026-12-19
- **Make new containers and VMs from the Servers card.** Press **+ New**, pick Container (LXC) or Virtual machine, and fill in the form. Templates, ISOs, storage, bridges and the next free ID all come from your Proxmox.
  - Containers: a template you already have, or one Proxmox offers that SignalBox downloads first. Disk, cores, memory, swap, bridge, VLAN, DHCP or a fixed address, a root password and/or SSH keys, and nesting for Docker (on by default). Always unprivileged.
  - VMs: install from an ISO (Linux, Windows 10/11 with UEFI + TPM + a SATA disk, or something else), or make a full copy of a VM template with new cores and memory.
  - Each step ticks off while Proxmox works, and you can close the window while it runs. When it's done, a container gets **Open its terminal** and a VM gets **Console**.
  - When Proxmox refuses, the error names the missing permission. The API token needs PVEVMAdmin, PVEDatastoreAdmin and PVESDNUser for this (see the Proxmox VE docs page). On an older Proxmox that won't let tokens turn on nesting, the container is made without nesting and SignalBox tells you so.
- Roku app version 0.42.0.

## 0.41.0 · 2026-12-19
- **First-time questions on the TV apps** (Roku, Android TV, Fire TV, LG, Samsung and the TV page). The first time someone uses a TV app it asks two things: their colour (the screen previews each one as you move across) and how subtitles should work on that TV. Each person is asked once, on whichever TV they use first. Back skips the questions. The colour is saved to their account, so the web app and their other TVs use it too.
- On a shared Roku, picking a profile now loads that person's own colour.
- **Continue watching opens the movie or show page**, like Plex, on the web, the Roku app and the other TV apps. To start playing straight away, press Play on the remote, or on the web use the round play button on the poster.
- Roku app version 0.41.0.

## 0.40.3 · 2026-12-19
Roku polish.
- The focus border now sits right on the edge of the picked poster, person or "Who's watching?" tile, with no gap in between, and its corners follow the tile's rounded corners.
- Cast photos on the movie and show pages have rounded corners too, like the posters.
- Roku app version 0.40.3.

## 0.40.2 · 2026-12-18
Roku polish.
- The focus border on the "Who's watching?" screen now goes all the way round the picked person. Before, it showed only on the right and bottom.
- Posters have rounded corners on Home, Library, Search and the movie and show pages, like the TV page on other TVs. Older Rokus that can't do this keep square corners.
- Roku app version 0.40.2.

## 0.40.1 · 2026-12-18
Getting ready for the app stores.
- GitHub now also builds `signalbox-tv-v….aab` (the app bundle Google Play asks for) next to the Android `.apk` on every release.
- LG app: Back on the first screen now goes straight to the TV's Home screen without asking "Leave SignalBox?", as LG's store rules require. Other TVs still ask.
- Roku app version 0.40.1.

## 0.40.0 · 2026-12-18
- **Downloads on the TV page** (Android TV, Fire TV, LG, Samsung and TV browsers), like the Roku app has: an admin's own TV gets a Downloads item in the menu with the total speed, time and space left, each download's progress, then anything being unpacked or imported. It updates every few seconds. **Pause all** / **Resume all**, or the remote's Play/Pause button, pauses or resumes every download client at once. Shared TVs and members don't see it.
- Roku app version 0.40.0.

## 0.39.1 · 2026-12-18
- The TV page (and so the LG and Samsung apps) now works on 2020 TVs, whose built-in browsers are a few years behind: spacing that relied on newer CSS falls back to margins, and a newer page call is filled in. Same look as on newer TVs.
- Roku app version 0.39.1.

## 0.39.0 · 2026-12-18
LG and Samsung TV apps.

- **LG (webOS) and Samsung (Tizen) apps.** Like the Android TV app, they find SignalBox on your network (or you type its address) and then show the TV page full screen. The remote's Back, play and pause buttons work, and **Change server** and leaving the app work too. Each release now has `signalbox-lg-v….ipk` and `signalbox-samsung-v….zip`. Installing them takes a few steps because they aren't in LG's or Samsung's stores yet: see [Android TV and other TVs](https://signalbox.site/docs/other-tvs/).
- The TV page also works on older TV browsers that don't know the CSS `inset` shorthand.
- Roku app version 0.39.0.

## 0.38.0 · 2026-12-18
SignalBox on more TVs.

- **TV page** at `/tv` that you drive with a remote: Home, My list, Search, the Library, movie and show pages, seasons and episodes, and a player with captions, up next and resume. It links like the Roku app (setup code, QR code or Sign in on the TV), knows Shared TVs and profiles, and shows an admin's alerts. Any TV with a browser can open it at `http://<your-server>:1111/tv`.
- **Android TV, Google TV and Fire TV app.** A small app that opens the TV page full screen, finds SignalBox on your network by itself, and makes the remote's Back button work. Each release on GitHub now has a `signalbox-tv-v….apk` next to the Roku zip. How to install it: [Android TV and other TVs](https://signalbox.site/docs/other-tvs/).
- Roku: on Home the background picture now waits a quarter second (it was 0.2) after you stop on a poster before it loads. Holding an arrow then never loads the pictures you scroll past, on any Roku.
- Roku app version 0.38.0.

## 0.37.2 · 2026-12-18
Smoother Roku app.
- **Background pictures fade** from one to the next instead of popping in, on Home, movie and show pages and seasons. On Home it waits until you stop on a poster for a moment, so scrolling along a row no longer flickers through every picture (and doesn't make the TV load each one).
- **Screens fade in** when you open them or go back, instead of snapping.
- **The menu slides** open and shut.
- Roku app version 0.37.2.

## 0.37.1 · 2026-12-18
- Restarting Radarr or Sonarr no longer pops up "… is ready" for everything on your list. That message now only shows for something that was actually downloading or being imported, once per title on each device, and as a single message when several finish at once (so no more doubles like Point Break twice).
- The Plex this week (Tautulli) card no longer runs off the side on phones when a title is long.

## 0.37.0 · 2026-12-18
A bell for the things that need you.

- **Alerts bell** in the top bar for admins (it's in the top corner on phones too). It lists what needs fixing, worst first: a service that's down, a library disk almost full (under 10% free, or under 3% and it turns red), SABnzbd's download folder running out of room, a download Radarr, Sonarr or Lidarr couldn't move into the library, a download that failed, and a new SignalBox version. The number counts what's new since you last opened it; each line goes away once it's fixed. Tap a line to go where you fix it.
- **On the TV**, an admin's own TV shows the same alerts as a toast on Home (amber or red, with a bell), once for each new set. Shared TVs and members never see them.
- If you've set up ntfy or Gotify alerts, a disk almost full and a new version now go there too, once each.
- SignalBox checks GitHub for a new version every 6 hours. `SB_UPDATE_URL=off` turns that off.
- Roku app version 0.37.0.

## 0.36.0 · 2026-12-18
Getting the Roku app through Roku's certification tests, plus a public demo server for their reviewers.

- **Demo server kit** in `deploy/demo/`: SignalBox with its own Radarr and Sonarr, a few Creative Commons films from the Blender Studio and the Caminandes shorts, reachable through a free Cloudflare Tunnel. `setup.sh` downloads the films, adds them, makes the accounts and prints the ids Roku's Deep Linking page needs. Sign-in and sign-out scripts for Roku's App Behavior Analysis are in `deploy/demo/rasp/`.
- `SB_LOCKED_USERS` stops the listed accounts from changing their own password, so a shared demo login keeps working.
- Roku: a deep link that starts a video now tells Roku the app has finished launching when the video starts, as Roku asks.
- Roku: the address keyboard starts empty (with an example) instead of "http://192.168.1.", and the network search finishing no longer pulls focus away from the keyboard if you've already started typing.
- Roku: the network search checks the server this TV used before first (even on another network or port), and retries addresses the TV couldn't check the first time because it had too many connections open.
- Roku: Settings → Change server now unlinks the TV on SignalBox too, like Unlink does.

## 0.35.0 · 2026-12-18
- **Rename TVs.** Settings → TVs has a Rename button next to each one. You can rename your own TVs, and admins can rename any of them. The TV picks up the new name the next time it opens.

## 0.34.1 · 2026-12-18
- The TV's network search also finds SignalBox servers older than 0.34, so the server doesn't have to be updated first.
- If it finds nothing, the setup screen says which network it looked on (like "192.168.1.x"), which makes a TV on a different VLAN easy to spot.
- Proxmox: the Console sign-in hint no longer says two-factor users won't work. They do since 0.33.

## 0.34.0 · 2026-12-18
The Roku app finds SignalBox by itself.

- **No more typing an IP on first run** (most of the time). The setup screen looks for SignalBox on the TV's own network for up to about 20 seconds and offers **Use 192.168.x.x:1111** for each one it finds. **Enter the address** is still there for anything it can't see.
- It only checks port 1111 on the TV's own subnet. A server on another port, VLAN or behind a reverse proxy only still needs the address typed in.
- `/healthz` now says it's SignalBox (and which version), so the TV can tell it apart from anything else answering on that port.

## 0.33.0 · 2026-12-18
Fixes and polish from trying 0.32.0 on a real Roku, plus a round of dashboard changes.

On the TV:
- **Colour themes.** Pick cyan, amber, green, violet or pink in Settings. It's per person, so the web app follows (Account → Theme on the web).
- **Settings** is laid out properly now: this TV's details in one card, the theme in another, buttons underneath.
- **Subtitles button** on every movie and show page. It says whether there are any, and lets you pick a language, turn them off, or follow the TV's caption setting. The choice sticks on that TV.
- **Fast-forward previews are made ahead of time** for the whole library, newest first, one at a time in quiet moments. Settings → Video playback shows how far it's got and can turn it off.
- **More like this** row on movie and show pages.
- **Library**: Up from the posters goes back to the All / Movies / Shows tabs, which now carry the Radarr and Sonarr logos. Posters load smaller (and faster).
- **Search**: a proper tall search field, and the stray little box in the middle of the keyboard is gone.
- **"Add to my list"** pops up in the app's own look instead of Roku's stock box.
- The last episode in a season list isn't cut off any more, and the connect screen no longer shows an empty box where an arrow was (the TV's font has no arrow).
- "Sign in on the TV" now says plainly when the server is too old for it, instead of "Please sign in".

On the web:
- **Requests card** has Pending / Approved / Denied tabs.
- **Recently added** fills the whole row, however wide the card is.
- **Proxmox**: server tiles fill the card's width and shrink to fit more servers; names no longer run into the uptime. **Two-factor sign-in** works for the console user: the first terminal asks for the code, and SignalBox keeps the sign-in alive after that.
- **Home Assistant card** laid out like twaynick-dashboard: Security (locks, garage, door and window sensors, smoke and leak sensors, low batteries), Lights & fans with switches and dimmers, Climate with modes, recent activity, and cameras with name tags. Status chips and Open HA up top.
- Movie and show pages show which subtitles a title has even without Bazarr.
- Roku app version 0.33.0.

## 0.32.0 · 2026-12-18
Captions and fast-forward previews, the two things Roku's store review needs.
- **Subtitles everywhere.** SignalBox finds text subtitles inside a file (SRT, ASS, MP4 text, WebVTT) and subtitle files next to it named the way Bazarr saves them (`Movie.en.srt`, `Movie.en.forced.srt`, `.sdh`, `.ass`). They come out as clean WebVTT, with styling and odd tags stripped and old Windows-encoded files read correctly. Picture subtitles (PGS, VobSub) are skipped, since they'd need OCR.
- **On the Roku**, captions follow the TV's own caption setting (On, Off, On replay, On mute), and every track is in the `*` menu with its language.
- **In the browser**, there's a Subtitles menu in the player. SignalBox draws the captions itself, so they stay in step even on converted streams after you skip around. Your language is remembered on that device.
- **Fast-forward previews on the Roku.** The first time something plays, the server makes a strip of small pictures (one every 10 seconds, from keyframes only so it's quick) and the TV shows them while you fast-forward or rewind. They're kept in the config folder, 2 GB at most (`SB_BIF_CACHE_MB` to change it).
- Roku app version 0.32.0.

## 0.31.0 · 2026-12-17
Getting ready for 1.0: a security, speed and bug pass, and sign-in on the TV.
- **Sign in on the TV.** The Roku's link screen has a new **Sign in on the TV** button: type your username and password with the remote (the password is hidden, and voice works where the remote has a mic). It's always a personal TV, and wrong passwords count toward the same 15-minute lockout as the sign-in page. Linking with a code or QR code works as before. Roku's store review needs this, since its testers sign in with the remote.
- **Faster pages.** The app's own files are sent gzipped and remembered by the browser (a return visit checks in and gets "nothing changed" instead of downloading 300 KB of app again). Big API answers like the whole library are gzipped for browsers too, so first load away from home is about a quarter of the size. The TV app still gets plain answers.
- **Setup code can't be guessed.** Five wrong setup codes from one address lock it out for 15 minutes, and every 20 wrong codes from anywhere swap in a fresh code (printed to the log).
- **Sturdier streaming.** A service dropping its connection halfway through a picture, PDF or audiobook, or a converted video part being cleaned up while it's sent, now just ends that one response instead of possibly stopping SignalBox. A missing ffmpeg during conversion is reported instead of crashing.
- A broken address (like a stray `%`) gets a plain "bad address" instead of a server error. Video playlists carry the same safety headers as everything else. The list of wrong sign-in tries can't grow without limit.
- The compose files (and the Proxmox script) drop every Linux capability and set no-new-privileges. SignalBox never needed them.
- Roku app version 0.31.0.

## 0.30.0 · 2026-12-17
A reader inside SignalBox, for books and comics from Kavita, Komga and Calibre-Web.
- **Tap a book on the Reading card and it opens right in SignalBox.** Kavita series open at the chapter you're up to, Komga series at the first book you haven't finished.
- **Comics and manga** turn page by page: tap or click the right side, press →, or drag the slider. The next two pages load ahead, and **Fit width** suits webtoons. Kavita and Komga unpack CBZ, CBR and the rest, so every comic format they read works here. Your page is saved back to them, so their own apps agree.
- **EPUBs** show a chapter at a time in a clean reading column, with text size, dark, sepia and light pages, and the book's table of contents. Every chapter is cleaned on the server first: only plain text tags, pictures and links survive, so nothing in a book can run code or restyle the app.
- **PDFs** open in your browser's own PDF viewer, with an "Open in a new tab" button for phones.
- Your place is kept per person and picked up on any device. EPUBs are cached in the config folder (1 GB at most, oldest cleared first).
- Calibre-Web books open from their EPUB, CBZ or PDF. Grimmory and BookOrbit still open in their own apps.
- Admins only for now, like the Reading card, since it reads through the account you connected.
- Roku app version 0.30.0 (version number only).

## 0.29.0 · 2026-12-17
Downloads on the Roku, for admins.
- **A Downloads screen on the TV.** Admins on their own TV get a Downloads item in the menu: what's downloading across every client, speed, time left, space to go and free space, then what's being unpacked or imported. It updates every three seconds. **Play/Pause** on the remote (or the Pause all button) pauses or resumes everything.
- It never shows on a Shared TV, even with an admin's profile picked, since anyone can pick any profile there. The server checks this too, not just the app.
- Roku app version 0.29.0.

## 0.28.0 · 2026-12-17
Every row left on the compatibility list (the P3 ones), 34 services in all. Admins only, shown once connected, each with a docs page and an ⓘ hint.
- **Watching:** Kodi (what's playing, Play/Pause and Stop), Jellystat (library sizes, recent plays, most watched this week), Maintainerr (a **Leaving soon** card with what its rules will remove and when).
- **Books:** Storyteller (synced, processing and latest books), LazyLibrarian (**Wanted books** with a Search for all wanted button).
- **Requests:** Ombi's movie and TV requests now show on the Requests page next to Seerr's, with Approve and Decline (your note goes along as the reason).
- **Downloads:** JDownloader 2 joins the Downloads card and page through your My.JDownloader account (signed, encrypted requests; the password never leaves SignalBox), with pause, resume and history. autobrr gets its own card with grabs, rejections and errors.
- **Photos and files:** PhotoPrism, FileBrowser and Seafile (one **Files** card for the last two).
- **Network:** Technitium DNS joins the Ad blocking card and its pause button. OPNsense and pfSense share a **Firewall** card (gateways, delay and loss, traffic, updates; self-signed certificates pinned on first save). wg-easy shows VPN peers. Caddy lists your sites and failing upstreams. Cloudflare Tunnels and Pangolin share a **Tunnels** card.
- **Monitoring and security:** Netdata (active alerts), Healthchecks (**Scheduled jobs**, down and late first), CrowdSec (blocked addresses and why), plus Authelia and Pocket ID as up/down tiles.
- **Everyday:** Tandoor joins the Meals card next to Mealie. Karakeep and Linkwarden share a **Bookmarks** card. n8n shows failed runs (no run button: n8n's API can't start a workflow). Actual Budget is an up/down tile and SignalBox never reads your budget. **Gotify** can receive SignalBox's alerts, alongside or instead of ntfy.
- **Code and games:** Gitea and Forgejo share a **Code** card (repos, open issues and pull requests). RomM and a Minecraft server (players online, over the game's own status ping) share a **Games** card.
- Scrypted is an up/down tile only. It has no simple camera API, and I didn't want SignalBox holding its password just for a list.
- Fixed: the Ad blocking card showed logos for blockers that weren't connected.
- Roku app version 0.28.0 (version number only).

## 0.27.0 · 2026-12-17
The dashboard is now yours to arrange.
- **Edit layout.** Move cards around (drag them, or use the arrows on a phone) and hide the ones you don't need. Each person's layout is saved to their account, so it follows them to other devices and doesn't change anyone else's. Hidden cards don't load anything in the background. Reset to default puts it all back.
- Cards that end up alone on a row now stretch to full width instead of leaving a gap.
- **Getting started guide.** A checklist at the top of the dashboard that ticks itself off: Radarr and Sonarr, a download client, Plex/Jellyfin/Emby (optional), people, a TV, reaching it from away (optional), ntfy alerts (optional) and your layout. Each step has a button to the right setting and a link to its docs page. Members get a shorter one (add something to your list, link your TV). Hide it when you're done; Edit layout can bring it back.
- A brand-new install with nothing connected now shows the same guide instead of a single "connect your first service" box.
- Roku app version 0.27.0 (version number only).

## 0.26.0 · 2026-12-17
The Roku app catches up with the web.
- **Scan to link.** The TV's link screen now shows a QR code under the six-letter code. Scan it with your phone's camera and it opens the link page with the code already filled in. The QR only works for the TV that asked for it, and it changes whenever the code does.
- **My list on the TV matches the web.** Your Plex and Jellyfin watchlists now show on the TV's My list and in the Home screen's My list row, merged with your SignalBox requests the same way the web does it. Each one says where it came from ("Plex watchlist", "Plex + Jellyfin watchlists"), and pressing OK on one that's already in your library opens it.
- The home screen's My list row no longer needs Radarr or Sonarr to show up, since watchlists can fill it on their own.
- Roku app version 0.26.0.

## 0.25.0 · 2026-12-17
The last eight services on the compatibility list (admins only, shown once connected).
- **Dockge and Komodo** (Settings → Services → Servers). One **Stacks** card: every compose stack, running, stopped or unhealthy, which server it's on (Komodo), and Start / Stop / Restart with a confirm. Dockge signs in like its own web page does (it has no API keys); Komodo uses an API key and secret.
- **Synology** (Settings → Services → Servers). Joins the **Storage servers** card: volumes and their space, drives and their SMART status and temperature, containers running. Signs in with a DSM admin (no two-step sign-in) and keeps the session; the password only goes in request bodies, never in an address. Its self-signed certificate is pinned on first save.
- **rTorrent** (Settings → Services → Downloads). Joins the Downloads card and page, with pause and resume and finished torrents in the history, over its XML-RPC endpoint (usually /RPC2).
- **ntfy** (Settings → Services → Everyday). A **Notifications** card with the latest messages on the topics you pick. And SignalBox can now **send its own alerts** to an ntfy topic: a service going down (after two failed checks in a row) and coming back, and new requests waiting for approval.
- **Mealie** (Settings → Services → Everyday). A **Meals** card: this week's meal plan by day and the newest recipes with photos.
- **FreshRSS** (Settings → Services → Everyday). A **News** card: unread count and the newest unread articles, through its API password.
- **authentik** (Settings → Services → Security). A **Sign-ins** card: users, apps, failed sign-ins in the last day and from where, the latest sign-ins, and updates.
- Fixed: the services added in 0.24.0 showed two letters instead of their logos.
- A docs page for each new service, and ⓘ hints in Settings.
- Roku app version 0.25.0 (version number only).

## 0.24.0 · 2026-12-17
Six more services (admins only, shown once connected).
- **Frigate** (Settings → Services → Home). A **Cameras** card: the latest frame from every camera (refreshed every 15 seconds, offline ones in red), recent detections with the recognized name if there is one, recording storage, detector speed and whether a newer Frigate is out. Signs in on the authenticated port 8971 with a Frigate user, or uses the internal port 5000 with no sign-in. Click a camera to open it in Frigate.
- **Unraid and TrueNAS** (Settings → Services → Servers). One **Storage servers** card: array or pool state and free space, parity checks, scrubs and resilvers, disks that are disabled, erroring or running warm, warnings and alerts, and how many containers, apps and VMs are running. Unraid uses its built-in API (7.2+, or the Unraid Connect plugin). TrueNAS uses its current JSON-RPC API on 25.04+ and the older REST API before that, over https only (TrueNAS turns off a key sent over plain http).
- **UniFi Network** (Settings → Services → Network). A **Network** card: gateways, switches and access points online or not, firmware updates waiting, and clients (Wi-Fi, wired, VPN). Uses the official Integration API (Network 9.0+).
- **Tailscale** (Settings → Services → Network). A **Tailnet** card: every machine, online or last seen, its Tailscale IP, and the ones waiting for approval, with a key expiring within two weeks, or with an update. Takes an OAuth client secret (doesn't expire) or an API access token. Its Services tile opens the Tailscale admin console.
- **Calibre-Web** (Settings → Services → Books). Recently added books and library totals join the Reading card, through its OPDS feed.
- Self-signed certificates on Frigate, UniFi, Unraid and TrueNAS are trusted on first save and pinned, the same way as Proxmox.
- Camera, photo, document and book cover pictures now go to admins only, since the cards that show them are admin-only.
- A docs page for each new service, and ⓘ hints in Settings.
- Roku app version 0.24.0 (version number only).

## 0.23.0 · 2026-12-17
Book and comic readers (admins only, shown once connected).
- **Kavita, Komga, Grimmory (BookLore) and BookOrbit** (Settings → Services → Books). One **Reading** card for all of them: what the connected account is reading or listening to (with progress), what was just added, and each library's size. Tapping a cover opens it in that app's own reader, at home or through its remote address. Covers come through SignalBox, so keys stay on the server.
- Kavita and Komga use an API key, BookOrbit a read-only API key, and Grimmory a username and password (it has no API keys). SignalBox signs in to Kavita and Grimmory once and reuses the session.
- A docs page for each, and ⓘ hints in Settings.
- Roku app version 0.23.0 (version number only).

## 0.22.0 · 2026-12-17
Six more services (admins only, shown once connected).
- **Traefik and Nginx Proxy Manager** (Settings → Services → Network). A **Reverse proxy** card with every site: its domains, where it forwards to, and whether it's working. Broken ones go to the top with the reason (a disabled Traefik router and its error, backend servers that are down, an Nginx Proxy Manager host that nginx marks offline), and certificates expiring within 14 days are flagged. Traefik needs its API turned on; Nginx Proxy Manager signs in with your email and password and reuses the session.
- **Scrutiny** (Settings → Services → Monitoring, no key). A **Drives** card: every drive with its SMART result (Failing, Watch or OK), model, size, temperature and power-on time, failing ones first.
- **Gluetun** (Settings → Services → Network). A **VPN** card: connected or stopped, the public IP, city and country, network and forwarded port. Uses an API key from a role on Gluetun's control server.
- **Gatus** (Settings → Services → Monitoring). Its endpoints join the **Uptime** card next to Uptime Kuma's monitors, with response time, 24-hour uptime and the error when one is down. Basic auth works if you turned it on.
- **Vaultwarden** (Settings → Services → Security). Up or down and its version on the Services card. SignalBox only calls its alive and version checks, nothing in the vault.
- Logos for Pi-hole, AdGuard Home, Uptime Kuma, Home Assistant and Speedtest Tracker now load (the icon site names them differently, so they showed letters before).
- A docs page for each new service, and ⓘ hints in Settings.
- Roku app version 0.22.0 (version number only).

## 0.21.0 · 2026-12-17
Docs for new users.
- **signalbox.site/docs.** Guides for installing SignalBox, first setup, people and requests, video playback (including graphics cards), the Roku app, remote access (reverse proxies, WebSockets), updates and backups, every setting, and troubleshooting. Plus a page for each of the 33 services: what SignalBox shows from it, what key or sign-in it needs and where to find it, the usual port, and step-by-step setup. Works on phones too.
- **ⓘ next to each service** in Settings → Services. Tap it for a short note on what that service needs and its usual port, with a link to its full setup guide. It doesn't open the card.
- The docs live in `docs/` as Markdown and are built into `site/docs/` with `node docs/build.js` (no dependencies). Tests check the built pages are current, every service has a page and no docs link is broken.
- Docker: the settings hint and the error when a button is refused now point at the socket proxy's ALLOW_START, ALLOW_STOP and ALLOW_RESTARTS switches. Those are enough on linuxserver's proxy, so POST=1 is no longer suggested.
- Roku app version 0.21.0 (version number only).

## 0.20.0 · 2026-12-17
Five more services (admins only, shown once connected).
- **Glances and Beszel** (Settings → Services → Monitoring). A **Hosts** card with every machine: CPU, memory, disks, load, uptime and temperature, machines that are down first (and in red), plus Beszel's pending package updates and failed services. Glances 4 and 5 both work and usually need no password; Beszel uses your sign-in email and password (a separate read-only Beszel user works too). A machine in both shows once.
- **Syncthing** (Settings → Services → Files, API key from its settings). A **Syncthing** card: each folder as up to date, syncing (with % and how much is left), paused or with errors; which devices are connected; and **Rescan all**.
- **Tdarr** (Settings → Services → Library). A **Transcoding** card: how many files are queued, done and failed, the space saved, and what each node is working on now (file, %, time left, GPU or CPU, fps). The API key is only needed when Tdarr's authentication is on.
- **Nextcloud** (Settings → Services → Files, an admin user with an app password). A **Nextcloud** card: version, users, files, shares, free space, people active today, and which app updates are waiting. Uses Nextcloud's built-in Server info app.
- Settings show "Email" instead of "Username" where a service signs in with an email (Beszel).
- Roku app version 0.20.0 (version number only).

## 0.19.0 · 2026-12-17
A terminal inside SignalBox, for admins.
- **Shell and Terminal on the Servers card.** Each node gets **Shell** (the node's own shell) and each running container gets **Terminal**. Both open a full terminal on the page: colours, cursor keys, tab completion, top / htop, nano, vim and less all work, and copy and paste do too. On a phone there's a key bar (Esc, Tab, Ctrl, arrows) and the terminal stays above the on-screen keyboard. VMs keep **Console**, which opens Proxmox's own screen in a new tab. The small ↗ next to Shell and Terminal opens Proxmox's console as before.
- **How it connects.** The page asks SignalBox for a one-time ticket (good for 30 seconds, only for that admin's session), then opens a WebSocket to SignalBox, which opens the terminal on Proxmox with your saved token and passes keys and screen output back and forth. The browser never sees the token. A terminal closes after 30 minutes without typing, after 12 hours, or when you sign out, and each admin can have 4 open at once. SignalBox logs who opened which terminal.
- **Console sign-in (optional).** Some Proxmox versions don't accept API tokens for terminals. If yours says so, add a Proxmox user and password (like root@pam) under Settings → Services → Proxmox VE → Console sign-in. It's only used for terminals, and it's checked when you save. Users with two-factor sign-in can't be used for this. The token needs **Sys.Console** for node shells and **VM.Console** for containers.
- If SignalBox sits behind a reverse proxy, turn on its WebSocket support (in Nginx Proxy Manager it's the "Websockets Support" switch), or the terminal can't connect.
- Phones: the admin dashboard no longer scrolls sideways (long service names and container images are cut off with "…"), and VM and container buttons move under the name.
- Roku app version 0.19.0 (version number only).

## 0.18.0 · 2026-12-17
More homelab cards (admins only, shown once connected).
- **Home Assistant** (Settings → Services → Home, with a long-lived access token). A **Home** card that finds things by type: lights (tap to toggle, a slider for dimmable ones, **All lights off**), locks and garage doors (**Unlock** and **Open** ask "Unlock Front door?" first; locking doesn't), each thermostat (− / + sends the new temperature after a short pause) and camera snapshots, refreshed every 10 seconds. SignalBox only calls the Home Assistant services those buttons need, and only for things Home Assistant lists.
- **Docker and Portainer** (Settings → Services → Servers). A **Containers** card listing every container per host (Docker, and each Portainer Docker environment), unhealthy and stopped ones first, with image, status, and **Start / Stop / Restart** (each asks first). Docker is reached through a socket proxy and needs no key; the settings say which proxy switches to turn on. The header says "12/14 running · 1 unhealthy".
- **Paperless-ngx** (Settings → Services → Everyday). A **Documents** card: total documents, how many are waiting in the inbox (and which), correspondents, and thumbnails of the latest ones.
- **Speedtest Tracker** (Settings → Services → Monitoring, 1.x API token). An **Internet speed** card: latest download, upload and ping with ISP and server, a bar per recent test, the average, and **Run a test**.
- **Proxmox Console and Shell buttons.** Each node gets **Shell** and each running VM or container gets **Console**. They open Proxmox's own console (xterm.js for shells and containers, noVNC for VMs) in a new tab, at its home or remote address. A terminal inside SignalBox itself is planned for 0.19.0.
- Roku app version 0.18.0 (version number only).

## 0.17.0 · 2026-12-17
Homelab cards. All are for admins and only show up once the service is connected.
- **Proxmox VE** (Settings → Services → Servers). A **Servers** card with each node's CPU, memory, root disk and uptime, and every VM and container (templates left out) with CPU, memory and uptime. **Start**, **Shut down** and **Reboot** each ask "Shut down homeassistant?" first. Uses an API token (PVEAuditor to read, VM.PowerMgmt to start and stop). Proxmox's own self-signed certificate is read and trusted the first time you save, and saving says which one (its SHA-256 fingerprint). After that SignalBox only talks to that address if it shows that exact certificate, and refuses before sending the token if it doesn't. A normal trusted certificate (like Let's Encrypt) just works.
- **Uptime Kuma** (Settings → Services → Monitoring). An **Uptime** card: every monitor with a status light, down ones first (and in red), response time and 24-hour uptime, plus a line for certificates expiring within 14 days. The card header says "1 down" or "12/12 up". Reads Uptime Kuma's /metrics with an API key.
- **Pi-hole 6 and AdGuard Home** (Settings → Services → Network). An **Ad blocking** card: queries, blocked and blocked share for the last 24 hours across both, each server's state ("Blocking" or "Paused · back in 4 min"), the most blocked domains, and **Pause for 5 min** / **Turn blocking back on**, which does both at once. Pi-hole asks only for its password (an app password works best); SignalBox signs in once and keeps that session, because Pi-hole allows only a few at a time. Pi-hole 5 isn't supported.
- **Immich** (Settings → Services → Photos). A **Photos** card: photos, videos, library size, disk use, background jobs still running or waiting, failed jobs, use per person and the 8 latest uploads as thumbnails (fetched through SignalBox, so the key stays on the server).
- Roku app version 0.17.0 (version number only).

## 0.16.0 · 2026-12-16
Five more services.
- **NZBGet, Transmission and Deluge** (Settings → Services → Downloads). Their downloads join SABnzbd's and qBittorrent's everywhere: the dashboard's Downloads card and tile, the Downloads page (each with its logo and an NZB or TOR tag), **Pause all / Resume all**, total speed, free disk space, and the History list with finished and failed ones. NZBGet's unpacking and repairing show under "Unpacking & moving" with a percentage, and its data used today and this month count toward the totals. Transmission works with 2.x through 4.x; Deluge uses the Web UI password (no username) and connects the Web UI to its daemon if needed.
- **Lidarr** (Settings → Services → Music). A new **Music** card for admins: artists, albums, how many tracks are on disk, missing albums and **Search for missing albums**, what's coming out in the next 30 days, and what's downloading. Albums Lidarr is importing show under "Unpacking & moving" like Radarr's and Sonarr's.
- **Navidrome** (Settings → Services → Music). Whoever is listening shows in **Now playing** with the album cover, artist, album, format and bitrate. The Music card shows Navidrome's newest albums. SignalBox signs each request with a salted token, so your password isn't sent as-is.
- **Readarr is not included.** Its developers retired it (the Servarr wiki marks it "retired, no longer in active development").
- Logs hide Navidrome's token and salt along with the other keys.
- Roku app version 0.16.0 (version number only).

## 0.15.0 · 2026-12-16
A new Now playing card, Emby and Tautulli.
- **Now playing looks like twaynick-dashboard.** Each stream has its server's logo (SignalBox, Plex, Jellyfin or Emby) next to the title, with the season, episode and episode name on the same line. Under it: who, which device, then the quality and Direct Play (green) or Transcoding (amber), and **Paused** when it is. The bar has the elapsed and total time under it and moves every second between updates, without redrawing. The card header has a pulsing **Live** tag and the total bandwidth of all streams ("32.2 Mbps total") when the servers report it.
- **Emby** (Settings → Services → Watch). Its streams show in Now playing and its new titles in Recently added, like Jellyfin. Uses an API key from Emby's Dashboard → Advanced → API Keys. Pointing it at a Jellyfin server says so instead of connecting.
- **Tautulli** (Settings → Services → Watch). A new **Plex this week** dashboard card for admins: plays, hours watched and how many people, a bar for each of the last 7 days, who watched how much, the most watched show and movie, and the latest plays.
- Roku app version 0.15.0 (version number only).

## 0.14.0 · 2026-12-16
Indexers and subtitles.
- **Prowlarr** (Settings → Services → Library). A new **Indexers** card on the dashboard shows how many indexers are working ("1/2"), which ones Prowlarr has paused after failures and until when, Prowlarr's own warnings, and today's grabs, searches and failed searches. **Test all indexers** runs Prowlarr's test and lists each failure with Prowlarr's reason. Admins only.
- **Bazarr** (Settings → Services → Library). A new **Subtitles** card shows how many movies and episodes are missing subtitles, the first few by name with the missing languages, how many subtitle providers are having trouble, and **Search for all missing**.
- **Subtitles on title pages.** With Bazarr connected, a movie page shows "Subtitles: EN" and, in amber, "Missing: ES". A show page says how many episodes are missing subtitles, and its season pages mark each of those episodes ("No ES subs"). Everyone sees these; only admins get **Find subtitles** in the ⋯ menu, which asks Bazarr to look for that movie's or show's missing subtitles.
- Roku app version 0.14.0 (version number only).

## 0.13.0 · 2026-12-16
Your other request apps and watchlists, in SignalBox.
- **Seerr and Pulsarr on the Requests page.** Connect them under Settings → Services (new "Requests" group). Their requests show next to SignalBox's own, each with a small Seerr or Pulsarr chip, who asked for it, and the same live progress from Radarr/Sonarr ("Downloading 64%", "Searching", "Ready"). The ones waiting for an OK sit in "Waiting for your OK" and can be approved or declined from SignalBox; the count on the Requests tab includes them. Seerr means the merged Seerr app or the older Overseerr and Jellyseerr; they all use the same API key from Settings → General.
- **Plex watchlists on My list.** With Pulsarr connected, each person sees their own Plex watchlist on My list, marked with a Plex chip. Without Pulsarr, the first admin sees the watchlist of the Plex account whose token is saved, read straight from Plex. A title that's on the watchlist but not in Radarr/Sonarr yet says "Not requested" and has a **Get it** button; once it's requested it becomes one row, not two.
- **Jellyfin watchlists on My list** when Jellyfin Enhanced or KefinTweaks is installed (SignalBox checks Jellyfin's plugin list). Those plugins keep the watchlist as Jellyfin's "liked" flag, so that's what SignalBox reads.
- **Settings → People: whose watchlist is whose.** SignalBox matches people to Plex/Pulsarr and Jellyfin users by name. Each person now has a "Plex watchlist" and a "Jellyfin watchlist" picker to change the match or turn it off.
- Synced titles are removed in their own app (Plex, Jellyfin, Seerr), so they have no Remove button here. If one of those apps can't be reached, its line says so above the list and the rest still loads.
- Fix: leaving the Library page right after opening it could log an error in the browser.
- Not on the TV yet: the Roku app's My list still shows only SignalBox's own list. Roku app version 0.13.0 (version number only).

## 0.12.2 · 2026-12-16
- **The dashboard's Library card logo follows the All / Movies / Shows buttons:** the Radarr logo for Movies, the Sonarr logo for Shows, and both together for All.
- Roku app version 0.12.2 (version number only).

## 0.12.1 · 2026-12-16
Fixes the release build. No changes to the app.
- **The Docker image builds again.** Since 0.11.1 the "image" step failed at once with "authentication required - incorrect username or password". The real reason was Docker Hub's pull limit for GitHub's shared machines ("429 Too Many Requests" in the full log), not a password. The release now gets the three images it needs (QEMU's binfmt, BuildKit and the `node:22-alpine` base) from Google's copy of Docker Hub, `mirror.gcr.io`, and never talks to Docker Hub. Still published to `ghcr.io` for amd64 and arm64. No secrets or settings needed.
- The 0.11.1 and 0.12.0 images were never published; 0.12.1 includes everything from them.
- Roku app version 0.12.1 (version number only).

## 0.12.0 · 2026-12-16
New logo.
- **A new SignalBox logo:** a rounded cyan box with an orange signal wave inside, replacing the radio box. It's on the web app's header and sign-in page, the browser tab icon, the project site, and the Roku app (channel tiles, splash screen, side menu, setup, pairing, profile and error screens). The Roku splash now shows the SIGNALBOX wordmark under the logo.
- **Home Screen icon on iPhone and iPad.** "Add to Home Screen" in Safari now uses the new logo (`apple-touch-icon.png`) and names the icon "SignalBox", instead of a screenshot of the page. The project site has the same icon.
- The "SIGNAL" half of the wordmark in the web app is a touch brighter, to match the new logo.
- Roku app version 0.12.0 (new pictures only).

## 0.11.1 · 2026-12-16
- **My list on the TV (and on the web) shows unpacking and moving.** A finished download used to sit at "Almost ready" until it landed in the library. Now it says what's happening: **Unpacking 40%** or **Repairing** while SABnzbd works on it, **Moving** while qBittorrent moves the files, then **Importing** while Radarr or Sonarr puts it in the library. These show in violet, with the percentage on the bar when the client gives one. SignalBox matches each download to the client by its download id, falling back to its name.
- Roku app version 0.11.1 (only the new violet color for unpacking changed on the TV side; the words come from the server).

## 0.11.0 · 2026-12-16
Remote addresses, storage clean-up, and a fuller Downloads page.
- **Remote address per service** (Settings → Services, optional). Put in the address you use away from home, like `https://radarr.example.com` through a reverse proxy. "Open" links use it when SignalBox itself is opened from outside your network, and the LAN address when you're at home (localhost, 10.x, 192.168.x, 172.16–31.x, .local/.lan names). SignalBox never connects to the remote address itself.
- **Dashboard Services tiles open the service.** Tap the name to open Radarr, SABnzbd and the rest (at the right address for where you are); the ⚙ goes to its settings. Each service's settings show "Open: at home ↗ · away ↗".
- **Library: Biggest first.** A new sort shows what takes up the most space, and the line above the grid says how much the list adds up to ("18.9 TB on disk"). The sort is kept in the address.
- **Delete files…** in the admin ⋯ menu on movie, show and season pages. Pick what to delete and see how much it frees: a movie's file (keeping it in Radarr, so Find releases can get a smaller copy), a season's files, or the whole title. "Stop downloading it again by itself" is on by default. Nothing is deleted until you press the button a second time; the server refuses without that confirmation too.
- **Unpacking & moving** on the dashboard's Downloads card and the Downloads page: SABnzbd verifying, repairing and unpacking (with a percentage when SABnzbd gives one), qBittorrent moving finished files, and Radarr/Sonarr importing them. A bar when there's a percentage, a moving stripe when there isn't, and amber when an import needs you.
- **Download history** on the Downloads page: what finished or failed in SABnzbd and qBittorrent, newest first, with size, when, how long it took and why it failed. **All / Finished / Failed** filters, **Show more**, and data downloaded today and this month.

## 0.10.0 · 2026-12-16
Fixes and additions from the first look at 0.7–0.9.
- **Recently added under Now playing fits again.** The posters were squashed into small squares because they borrowed a style meant for the audiobook player. They now sit five across (three on a phone) at full poster size. The Library card's results had the same problem and are fixed too.
- **More like this** on movie and show pages: up to 12 titles from your own library that share genres, a collection (sequels), a studio or a network, newest-alike first. Things you've already finished go to the back. Nothing is looked up outside your server.
- **Find releases, one episode at a time.** The season list now has **Season packs · Episodes · All** tabs, and a row of episode numbers (green on disk, gold missing). Pick a number to search for just that episode; **Whole season** goes back. It opens on Season packs when there are any, else on Episodes, and says when no packs exist yet.
- Find releases also: **sort** by the app's own order, smallest, lowest bitrate or newest; each pack shows its size per episode and an estimated bitrate; the smallest good pack is marked; a line compares grabbing every episode one by one with the smallest pack; long lists show 40 at a time with **Show more**.
- Cards that use two services (Downloads with SABnzbd and qBittorrent, Now playing with Plex and Jellyfin) show both logos side by side.

## 0.9.0 · 2026-12-16
Scan to link, server and web side. The TV app shows the QR code in a later release, once the TV has been checked.
- **/link?code=ABC-123:** the page a phone opens from the TV's QR code. After signing in it shows "Living Room TV (Roku Ultra) wants to link", whose profile it will use, and one **Link** button. No typing. Admins can make it a shared TV from the same page; members link TVs to their own profile only.
- If the code has run out or doesn't match, the page says so and offers a box to type the code. Typing it under Settings → TVs still works too.
- **QR code for the TV:** `/api/tv/pair/qr.png?pairId=…&poll=…` makes the QR picture for a TV's own waiting code. A wrong secret, an old code or a linked TV gets nothing. The QR encoder is a plain-JavaScript copy of Nayuki's MIT-licensed QR Code generator, and the PNG is written with Node's own zlib, so still no npm packages.
- The QR points at the address the TV used to reach SignalBox. Set `SB_PUBLIC_URL` if phones should open a different one.
- `GET /api/tvs/pending?code=` (signed in) tells the page which TV is waiting.

## 0.8.0 · 2026-12-16
Dashboard and Library polish.
- **Library card on the dashboard:** one search box with the Radarr and Sonarr logos. **In my library** jumps straight to a movie or show you have; **Add new** finds something and puts it on your list. All / Movies / Shows narrows either one. If nothing in the library matches, one tap looks for it to add.
- **Downloads card:** the current speed big, then what's left, time left, free disk space, and data downloaded today and this month (from SABnzbd). **Full / 50% / 25%** buttons set SABnzbd's speed limit; they need "Maximum line speed" set in SABnzbd (Settings → General), and say so if it isn't.
- **Now playing:** when nobody's watching, a "Recently added · tap to check" row shows the newest titles, so you can open one and check it plays.
- **Service logos** beside the card titles (Downloads, Now playing, My list, Recently added, Coming up, Continue listening).
- **Library page:** **On disk / Partial / Missing** buttons with counts. Partial is shows missing some episodes; Missing is everything Radarr and Sonarr track that has no files yet. Show posters carry an episode badge (3/8, green when complete), and each poster says its seasons and size. "Showing 60 of 254" above the grid.

## 0.7.0 · 2026-12-16
Pick releases by hand, mainly to get season packs. Admins only; members never see it, and the server refuses it for them.
- **Find releases** in the ⋯ menu on movie, show and season pages. SignalBox asks Radarr or Sonarr to search all your indexers, shows a progress bar while it works (usually 10 to 90 seconds, it gives up after 2 minutes), then lists every release: title, quality, size, age, Usenet or torrent, seeders, indexer, and which episodes it covers.
- **Season packs first** (on by default for shows), filters for quality and size, and **Hide rejected**. Releases Sonarr or Radarr turned down are greyed with their reason, and grabbing one asks twice. Their own best-first order is kept otherwise.
- **Grab** asks to confirm, then sends the release to your download client through Radarr/Sonarr. It shows in Downloads and in the request's status like any other download.
- On a show page, pick any season Sonarr knows, including ones with nothing on disk yet. A season with no episodes still offers **Find releases**.
- Results are kept for 5 minutes, so closing and reopening doesn't search again. **Search again** asks the indexers fresh.
- **Add without searching** (admins, in My list search): adds a show to Sonarr without starting a search, so you can wait for a season pack and grab it by hand. Members' requests always search right away. My list says "Not searched yet" for these.

## 0.6.3 · 2026-12-16
- **Auto quality on iPhones, iPads and Safari.** When a video needs converting for an Apple device, the phone now gets a choice of 720p, 1080p and 480p and picks what the connection can carry. It starts at 720p so the picture comes up quickly away from home, then steps up or down by itself. The quality picker's first choice is **Auto quality**; picking a fixed quality still works and is remembered.
- **The server log says what's converting:** a line when a conversion starts (title, person, where in the video, quality, method), and a line for any part that took more than 4 seconds. Useful when a video is slow to start.

## 0.6.2 · 2026-12-16
- **Preview pictures on the seek bar.** Drag the bar (or hover it with a mouse) to see a small picture from that point and its time. The server makes each picture from the file the first time it's asked for, every 10 seconds of the movie, and keeps it in memory.
- **Quality picker on phones.** It was there on computers but hidden on phones. Pick a lower quality (1080p · 8 Mbps, 720p · 4 Mbps, 480p · 2 Mbps) when you're away from home and the video keeps stopping to load. The choice is remembered on that device until you pick Original quality again.
- **No more endless black screen.** The player shows a spinner while it loads. If nothing plays for 40 seconds, it says what the server answered and offers Try again.

## 0.6.1 · 2026-12-16
Fixes from the first look on a phone.
- **Movies play on iPhone and in Safari.** Safari can't open MKV files, but SignalBox treated them as Direct play, so the player just sat there. Safari and every browser on an iPhone or iPad now get MKV files (and anything else that needs converting) as HLS, the streaming format Apple devices play natively. The movie page shows "Converts while playing" for these.
- **Season posters that won't load** (TheTVDB has some broken ones) now show the show's poster instead of a blank tile.
- **Switching seasons** no longer reloads the page or jumps back to the start of the season picker. The season you picked stays in view.
- **Subtitles chip** lists each language once ("Subs: ENG" instead of "ENG, ENG, ENG"), with "+2" when there are more than three.

## 0.6.0 · 2026-12-16
The web movie and show pages now look like the TV app, so the two feel like one product.
- **Movie page:** the backdrop fills the top of the page, with the title, one line of facts (year · length · rating · genres), small file chips, the summary and the buttons over it. **Play**, or **Resume** with the time, is the first and brightest button, then Start over and Mark watched, and a progress bar. A **Cast** row from Radarr sits underneath.
- **Show page:** the same layout, a Play or Resume button for the next episode (or Watch again once you've seen it all), and a **Seasons** row with each season's poster and how much you've watched.
- **Season page (new):** every episode with its picture, number, title, length, air date, a two-line summary, and watched or progress marks. Click anywhere on an episode to play it. The episode you're up to is marked Up next. Switch seasons along the top.
- **Converting is a quiet chip now.** The big yellow box is gone. A small "Converts while playing" chip shows instead; tap it, or hover, to see why.
- **Admins get a ⋯ menu** on movie, show and season pages: **Search automatically** (Radarr or Sonarr looks for a copy again; on a season page, just that season, which can find season packs), **Refresh from Radarr/Sonarr**, and **Open in Radarr/Sonarr**. Members don't see it, and the server refuses it for them.
- **Phones:** the artwork sits on top, the buttons stack full width, and the rows scroll sideways.
- **No dead ends:** if a page can't load, it says why with **Try again** and a way back. Titles with no artwork skip the empty space at the top.
- **Tests:** the sample videos the tests make are no longer broken when the test files run side by side on a fresh machine.

## 0.5.0 · 2026-12-16
The Roku app, reworked after a first look on a real TV, with Plex's layouts as the model.
- **Posters load quickly.** TMDB pictures are fetched at a sensible size instead of the 2000×3000 originals, and the TV decodes them at tile size. Most posters had stayed blank before.
- **The focus border isn't cut off** on Home, Library, Search and the new rows. Tiles now have room around the poster.
- **Side menu:** it takes the focus properly, so up/down only moves in the menu and OK opens the menu item, never the poster behind it. It opens out with names while you're in it. Right or Back returns to the rows.
- **Movie page:** big backdrop, title, details and file chips, Play/Resume and Start over buttons with a real play icon (the TV font had shown an empty box), progress, and a **Cast** row from Radarr.
- **Show page:** the same layout, a Play/Resume button for the next episode, an **Episodes** button, and a **Seasons** row.
- **Season page (new):** seasons down the left, that season's episodes on the right, each with a picture, length, air date, summary, and watched/progress marks. OK plays from where you left off.
- **Library:** All / Movies / Shows tabs. Left and right switch tabs, down goes into the posters, and up from the top row comes back. Before, down jumped to the next tab.
- **Search:** keyboard on the left, results on the right, in dark colors. The hint no longer sits on top of the keyboard.
- **Home:** the line above the title says what it is (Continue watching, Up next, Movie, Show) instead of repeating the row name, and the backdrop shows behind it. Home no longer redraws, or moves the focus, every 30 seconds when nothing has changed.
- **Dark pop-ups and keyboards** throughout.
- **The player:** OK on an error retries.

Also in this release:
- **Search finds the right title first.** Results were shows first, then movies, in whatever order each app gave. Now the exact title comes first, then titles starting with it, then those with all its words, on the web and the TV.
- **"Ready" means playable right away.** When a download had just finished, My list said Ready but the player could say there was no file for up to a minute, because SignalBox's copy of the library was older. Now it asks Radarr/Sonarr again before saying that. The message also says the file may still be moving into place, and the web player has a **Try again** button.

## 0.4.5 · 2026-12-16
Dashboard items open what they show.
- **Recently added:** each poster opens that movie or show in the Library. Plex and Jellyfin titles are matched to Radarr and Sonarr by name and year.
- **Now playing:** each stream, from SignalBox, Plex or Jellyfin, opens what's being watched.
- **My list:** items open their page once Radarr or Sonarr has them, on the dashboard and on the My list page. Items that aren't in the library yet open My list.
- **Coming up:** each entry opens the movie or show. Download rows open Downloads.

## 0.4.4 · 2026-12-16
- **Linking a Roku works on real TVs.** A real Roku lowercases the key names in the data the app sends (`pairId` arrives as `pairid`), so the server never recognized the TV checking in. The TV threw its code away every few seconds and asked for a new one, until the server said too many TVs were trying to link. The server now accepts any capitalization from TVs, so copies of the app already on TVs work once the server is updated. The app also sends the right names now, which fixes adding to My list from the TV as well. A TV asking for a new code now gives up its old one.
- **Library:** an **All** view (movies and shows together, the default when both are connected), with the Radarr and Sonarr logos on the Movies, Shows and All buttons
- **Proxmox setup script:** asks whether the container's Console should log in as root automatically (the default, as the Proxmox community scripts do). If you answer no, the summary shows how to set root's password.

## 0.4.3 · 2026-12-15
Phones and logos.
- **Phone layout:** the menu is now a bar along the bottom (Home, Library, My list, Requests, and More for the rest). Before, it was a row that ran off the screen. Settings sections show as a grid of buttons. Service rows put their status under the name, so long versions like Plex's no longer push the page wider than the screen. Dashboard numbers sit two to a row, and download names get their own line. The audiobook player sits above the bottom bar.
- **Service logos:** Radarr, Plex and the rest show their real logos in Settings, on the dashboard and in Downloads. SignalBox downloads each one once from the dashboard-icons project, keeps it in the config volume, and serves it itself. Without internet, or with `SB_LOGOS=off`, they stay as two-letter tiles.
- **Proxmox setup script:** picks the Debian template for the host's processor (it had chosen the ARM one, so the container wouldn't start), runs commands in the container with a locale it has, and prints how to remove a half-made container if a step fails

## 0.4.2 · 2026-12-15
Roku: passes the dashboard's static analysis checks.
- **Deep links:** Roku launch arguments and roInput events (`contentId` + `mediaType`) play a movie or episode from where you left off, or open a show. Links that arrive before Home are kept until it opens.
- **Manifest:** `rsg_version=1.3` (set the minimum firmware to 15.1.0 on the dashboard), an HD splash screen, and no more deprecated `subtitle`
- **Launch timing beacons:** `AppDialogInitiate`/`AppDialogComplete` around setup, linking, "Who's watching?" and start-up errors, and `AppLaunchComplete` once Home has its rows
- **Memory warnings:** the app asks Roku OS for low-memory warnings (roAppMemoryMonitor, or the device-wide warning on older models) and logs them
- HTTPS no longer calls the deprecated `InitClientCertificates()`
- `roku/README.md`: how to sign the app (genkey, Packager, or curl on Linux) and upload the `.pkg` to a beta app; the simulator harness can send deep links

## 0.4.1 · 2026-12-15
- Release fix: the Roku zip step ran `roku/package.sh` directly, which fails when the file loses its "executable" flag (as it does when committed from Windows), so the v0.4.0 release never got made. It now runs through `bash`.

## 0.4.0 · 2026-12-15
Stage 4: the Roku app.
- **Roku app** (`roku/`): link with a code, then Home (Continue watching, My list, recently added), My list with live progress and reasons, Search (watch what you have, add what you don't), Library, show and movie pages, and a player with resume, "Up next" and progress saved per person
- **Shared TVs:** an admin can link a family TV that asks "Who's watching?"; personal TVs act as the person who linked them
- **Linking TVs:** Settings → TVs (and `/link`) to type the code from the TV, see linked TVs, and remove them; removing one cuts it off straight away. A TV can also unlink itself.
- **TV playback:** files the TV can play go as they are; everything else is converted to HLS with 6-second parts made on demand, so the TV can seek anywhere (seeking far restarts the conversion at that spot)
- TVs get their own keys: a token for the TV API and a media key for pictures and video only; neither works anywhere else
- Website for signalbox.site (`site/`): home, privacy policy and terms of use
- Releases attach the Roku app zip; the release check also makes sure `roku/manifest` matches the tag
- License: AGPL-3.0-or-later; SECURITY.md and issue forms

## 0.3.1 · 2026-12-15
- The container runs as its own user, ID 10001, instead of 1000 (often your own account on the server)
- If SignalBox can't write its config folder, the log says exactly which command fixes it
- `deploy/docker-compose.yml`: the one file a server needs once the image is published

## 0.3.0 · 2026-12-15
Stage 3: converting what browsers can't play.
- SignalBox looks inside each file (ffprobe) and picks the lightest option: play it as it is, convert only the audio (DTS, TrueHD, Dolby Digital in Chrome…), or convert the picture too (XviD/AVI, 10-bit H.264, HEVC where unsupported)
- Converting starts at any point, so skipping ahead works; the clock and progress stay in real time
- Audio track picker (switching to a non-default track converts the audio) and a quality picker (Original, 1080p, 720p, 480p)
- If a browser says it can play a file and then can't, the player switches to converting by itself
- Hardware converting: Intel/AMD (VA-API), NVIDIA (NVENC) or Intel Quick Sync, with automatic fallback to software; Settings → Video playback has a real test encode
- A limit on conversions at once (one per person), and a switch to turn converting off
- HDR is tone-mapped to normal range when the picture is converted (where ffmpeg supports it)
- The admin's Now playing card shows people watching in SignalBox, and whether they're converting
- The Docker image now includes ffmpeg (plus Intel/AMD video drivers on x86)
- GitHub Actions workflow that tests, builds (amd64 + arm64) and publishes the image to ghcr.io when you push a version tag

## 0.2.0 · 2026-12-15
Stage 2: the players.
- Library: your Radarr movies and Sonarr shows with files, filter and sort, show pages with seasons and episodes
- Video player: neon controls, keyboard shortcuts, resume where you left off, "Up next" with a countdown between episodes
- Each file is checked before playing; anything a browser can't play (DTS, TrueHD, AVI…) says why instead of failing
- Each person has their own progress; Continue watching on the dashboard and in the Library
- Settings → Video playback: point SignalBox at your media folders and check it finds a real file
- Books: your Audiobookshelf library, book pages with chapters, and an audiobook player that keeps playing while you move around the app (speed, ±30 s, lock-screen controls on phones), with each person's own progress
- Files are only ever streamed by library id, from inside your media folders (links and ../ tricks are refused)

## 0.1.1 · 2026-12-15
- Default port is now 1111

## 0.1.0 · 2026-12-15
First working prototype (stage 1, web).
- First-run setup with a code from the container log; admin + member accounts
- Services: Radarr, Sonarr, SABnzbd, qBittorrent, Jellyfin, Plex, Audiobookshelf (tested before saving)
- Dashboard: now playing, downloads (pause/resume all), requests waiting, recently added, coming up, books in progress, service health
- Built-in requests straight to Radarr/Sonarr with approvals, per-person and global auto-approve, quality/folder/episode choices
- My list: live progress with a plain reason for every state, and a pop-up when something is ready
