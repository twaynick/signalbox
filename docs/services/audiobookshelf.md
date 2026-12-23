# Audiobookshelf

Connect Audiobookshelf and your audiobooks can be played right inside SignalBox.

## Set it up

1. In Audiobookshelf, go to **Settings → API Keys → Add**. On older versions there's no API Keys page; go to **Settings → Users**, pick your user and copy the **API token** instead.
2. In SignalBox, open **Settings → Services → Books → Audiobookshelf**, put in its address (usually port `13378`), paste the key and press **Test and save**.

## What you get

A **Books** page with your whole library, including covers, authors, narrators and chapters.

The player has chapters and speed control, and a mini player that keeps going while you look around the rest of SignalBox. Everyone's progress is saved separately, and the dashboard shows **Books in progress**.

## On your TV

The Roku app and the [other TV apps](/docs/other-tvs/) have a **Books** page too, and books show up in their search. Start a book on your phone and it's under **Continue listening** on the TV, at the same spot, and the other way around.

A book keeps playing while you look around. On the remote, **Play/Pause** pauses it, and rewind and fast forward skip 30 seconds. Remotes without those buttons can use the ones on the book's page, where you can also pick a chapter or change the speed.

## Good to know

The audio streams through SignalBox, so the key never leaves your server. The Roku can't speed up audio by itself, so at any speed other than normal (and for files a TV can't play, like Opus) your server converts the book while you listen. That takes very little work.
