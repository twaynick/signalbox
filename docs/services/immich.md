# Immich

Connect Immich to look through your photo library, and look after it, without leaving SignalBox.

## Set it up

1. Sign in to Immich as an admin and go to **your avatar → Account Settings → API Keys → New API Key**. Give it **All** permissions. A smaller key works for the dashboard card (`server.statistics`, `server.storage`, `queue.read`, `asset.read` and `asset.view`), but SignalBox can only change things the key is allowed to change.
2. In SignalBox, open **Settings → Services → Photos → Immich**, put in its address (usually port `2283`), paste the key and press **Test and save**.

It works with Immich 2, 3 and 4.

## Who can see your photos

Only you. An Immich key opens one person's library, so SignalBox shows it to the admin who typed the key in and nobody else. Other people don't get the page, and other admins only see the numbers on the dashboard card, not the pictures. The key itself never leaves your server.

If you connected Immich before SignalBox 0.76, the library belongs to the first admin, the one who set SignalBox up. To move it to another admin, have them type a key in again under **Settings → Services**.

Want everyone at home to see some photos? Use [photo folders](/docs/photos/) for that.

## On your TVs

The [Roku app](/docs/roku/) and the [other TV apps](/docs/other-tvs/) can show your library too, but not until you say so, because other people use your TVs.

1. On the web, open **Settings → TVs** and find **Your Immich photos on TVs**.
2. Turn on the TVs you want. The next time SignalBox opens there, **Photos** in the menu has your timeline, favorites, albums and people.

On a TV that's just yours, anyone holding the remote can open Photos, so think about which room it's in. On a Shared TV you need a [profile PIN](/docs/people-and-requests/) first, and your photos only show on your own profile after the PIN is typed. Nobody else's profile gets them, and that includes other admins.

If another admin changes your PIN, Immich goes off on Shared TVs until you turn it on again. Turning a TV off stops it right away.

TVs can only look. To delete, upload or change anything, use the web. People you haven't named and archived photos are left out, though an album still shows everything that's in it.

## The library

Press **Open library** on the dashboard's Photos card, or **Photos** in the menu.

- **Timeline:** everything, newest first, by month. **Jump to** takes you straight to a month.
- **Favorites, Albums, People, Archive and Trash** are the same ones you have in Immich. Whatever you change here changes there too.
- **Search** looks for what's in the picture, so "dog in the snow" works. You can switch it to file names or descriptions. Searching by what's in the picture needs Immich's machine learning to be running.
- **Folders** shows up if you've added photo folders as well.

Click a photo to see it big. From there you can favorite it, add it to an album, archive it, download it or delete it. **i** opens the details, where you can write a description or fix the date.

## Change several at once

Press **Select**, or the circle in a photo's corner, and pick what you want. Hold Shift to pick everything in between, or use **Select all** next to a month. Then favorite them, add them to an album, archive, download (they come as one zip) or delete.

## Upload

Press **Upload**, or drag files onto the page. If you're in one of your albums, they go in that album too. You can keep using SignalBox while they upload, just don't close the tab. Files Immich already has are skipped.

For backing up your phone by itself, use the Immich app. A web page can't do that in the background.

## Deleting

Deleted photos go to Immich's trash first, and you can restore them from **Trash** until Immich clears it (30 days, unless you changed that). **Delete for good** and **Empty trash** remove the original files, so SignalBox asks before it does either. If you've turned the trash off in Immich, it says so and asks before deleting anything.

## The dashboard card

The **Photos** card has your photo and video counts, how big the library is and how much disk it's using, background jobs that are running or waiting, any failed jobs, how much each person is using, and the 8 latest uploads. Click one to open it.
