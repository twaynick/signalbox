# Authelia

Authelia puts one sign-in page in front of all your apps. If it's down, you can't get into any of them, so SignalBox keeps an eye on it and sends an alert if it stops working.

In **Settings → Services → Security → Authelia**, enter its address (usually port `9091`) and press **Test and save**. You don't need a key. SignalBox only asks Authelia's health endpoint and never signs in. The result is on the **Services** card.

## Docker Compose

If you don't have Authelia yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  authelia:
    image: docker.io/authelia/authelia:latest
    container_name: authelia
    restart: unless-stopped
    environment:
      - TZ=Etc/UTC
    volumes:
      - ./config:/config
    ports:
      - 9091:9091
```

Authelia won't start without a config. Save this small one as `config/configuration.yml` and replace `example.com` with your own domain:

```yaml
server:
  address: 'tcp://:9091'

identity_validation:
  reset_password:
    jwt_secret: 'change-this-to-a-long-random-secret'

authentication_backend:
  file:
    path: '/config/users_database.yml'

access_control:
  default_policy: 'deny'
  rules:
    - domain: '*.example.com'
      policy: 'one_factor'

session:
  secret: 'change-this-to-another-long-secret'
  cookies:
    - domain: 'example.com'
      authelia_url: 'https://auth.example.com'

storage:
  encryption_key: 'change-this-to-a-third-long-secret'
  local:
    path: '/config/db.sqlite3'

notifier:
  filesystem:
    filename: '/config/notification.txt'
```

Make the three secrets with `openssl rand -hex 32`. Then save your first user as `config/users_database.yml`:

```yaml
users:
  yourname:
    displayname: 'Your Name'
    password: 'paste-the-hash-here'
    email: 'you@example.com'
    groups:
      - 'admins'
```

To get the hash for the password line, run this. It asks for the password and prints the hash after `Digest:`.

```sh
docker run --rm -it authelia/authelia:latest authelia crypto hash generate argon2
```

Authelia doesn't protect your apps until you connect it to your reverse proxy. [Its own guides](https://www.authelia.com/integration/proxies/introduction/) explain how for each one.
