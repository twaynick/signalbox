# Immich

You can look through your Immich library in SignalBox, and also upload, organize and delete photos. It works with Immich 2, 3 and 4.

## Connect it

1. Sign in to Immich as an admin and go to **your avatar → Account Settings → API Keys → New API Key**. Give it **All** permissions.
2. In SignalBox, open **Settings → Services → Photos → Immich**, enter its address (usually port `2283`), paste the key and press **Test and save**.

SignalBox can only change what the key allows. If you just want the dashboard card, a key with `server.statistics`, `server.storage`, `queue.read`, `asset.read` and `asset.view` is enough.

## Who can see your photos

Only you can. An Immich key opens one person's library, so SignalBox only shows it to the admin who typed the key in. Other admins see the numbers on the dashboard card but not the pictures, and everyone else sees nothing. The key stays on your server. To share photos with everyone at home, use [photo folders](/docs/photos/).

If you connected Immich before SignalBox 0.76, the library belongs to the first admin, the one who set SignalBox up. To give it to another admin, have them type a key in again under **Settings → Services**.

## The library

Press **Open library** on the dashboard's Photos card, or **Photos** in the menu.

The timeline has everything by month, newest first, and **Jump to** takes you to a month. **Favorites**, **Albums**, **People**, **Archive** and **Trash** are the ones from Immich, so if you change something here, it changes there. If you've added photo folders too, they're under **Folders**.

**Search** looks for what's in the picture, so you can type "dog in the snow". Immich's machine learning has to be running for that. You can also search by file name or description.

Click a photo to open it. You can favorite it, add it to an album, archive it, download it or delete it. Press **i** for its details, where you can write a description or fix the date.

To change several photos, press **Select** or the circle in a photo's corner and pick the ones you want. Hold Shift to pick everything in between, or use **Select all** next to a month. If you download several, you get a zip.

## Upload

Press **Upload**, or drag files onto the page. If you have one of your albums open, they're added to that album too. You can use the rest of SignalBox while they upload, but don't close the tab. Files Immich already has are skipped.

To back up your phone automatically, use the Immich app. A web page can't do that in the background.

## Deleting

Photos you delete go to Immich's trash. You can restore them from **Trash** until Immich clears it, which takes 30 days unless you changed that. **Delete for good** and **Empty trash** remove the original files, so SignalBox asks first. If you've turned the trash off in Immich, SignalBox tells you that and asks before it deletes anything.

## On your TVs

The [Roku app](/docs/roku/) and the [other TV apps](/docs/other-tvs/) can show your library. It's off until you turn it on, since other people use your TVs too.

1. On the web, open **Settings → TVs** and find **Your Immich photos on TVs**.
2. Turn on the TVs you want. The next time SignalBox opens there, **Photos** has your timeline, favorites, albums and people.

If a TV is linked to you, anyone holding the remote can open Photos, so think about which room it's in. On a Shared TV, you need a [profile PIN](/docs/people-and-requests/#profile-pins). Your photos then only show on your own profile, after someone types the PIN. Other people's profiles don't have them, and that includes other admins. If another admin changes your PIN, Immich turns off on Shared TVs until you turn it on again.

You can only look at photos on a TV. To upload, delete or change anything, use the web. TVs leave out archived photos and people you haven't named, but an album still shows everything in it. When you turn a TV off in Settings, it stops right away.

## The dashboard card

The **Photos** card counts your photos and videos and shows how much space they use, in total and for each person. You can also see background jobs that are running, waiting or failed, and the 8 latest uploads. Click one of those to open it.

## Docker Compose

If you don't have Immich yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. The file has four containers, for Immich, its machine learning, Valkey and a Postgres database.

```yaml
name: immich

services:
  immich-server:
    image: ghcr.io/immich-app/immich-server:v4
    container_name: immich_server
    restart: always
    depends_on:
      - redis
      - database
    environment:
      - TZ=Etc/UTC
      - DB_USERNAME=postgres
      - DB_PASSWORD=change-this-password
      - DB_DATABASE_NAME=immich
    volumes:
      - ./library:/data            # your photos and videos end up here
      - ./cache:/cache
      - /etc/localtime:/etc/localtime:ro
    ports:
      - 2283:2283

  immich-machine-learning:
    image: ghcr.io/immich-app/immich-machine-learning:v4
    container_name: immich_machine_learning
    restart: always
    volumes:
      - model-cache:/cache

  redis:
    image: docker.io/valkey/valkey:9
    container_name: immich_redis
    restart: always
    healthcheck:
      test: redis-cli ping | grep -q PONG || exit 1

  database:
    image: ghcr.io/immich-app/postgres:19-vectorchord1.5.0
    container_name: immich_postgres
    restart: always
    shm_size: 128mb
    environment:
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=change-this-password    # the same as DB_PASSWORD
      - POSTGRES_DB=immich
      - POSTGRES_INITDB_ARGS=--data-checksums
    volumes:
      - ./postgres:/var/lib/postgresql/data    # keep this on a local disk

volumes:
  model-cache:
```

Only use letters and numbers in the database password. Once it's running, open `http://<server-ip>:2283`. The first account you make is the admin.

Immich changes its compose file now and then, so before a big update compare yours with the one in [Immich's install guide](https://docs.immich.app/install/docker-compose).
