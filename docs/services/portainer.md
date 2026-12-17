# Portainer

## Set it up

1. In Portainer, click **your user (top right) → My account → Access tokens → Add access token**.
2. In SignalBox, open **Settings → Services → Servers → Portainer**, put in its address (usually `https://<ip>:9443`), paste the token and press **Test and save**.

## What you get

The **Containers** card lists the containers in every Docker environment Portainer manages, with unhealthy and stopped ones first and **Start**, **Stop** and **Restart** buttons. The first host, and any host with an unhealthy container, start out expanded.
