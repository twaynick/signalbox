# The release build passes a mirror of the same image here so it doesn't hit Docker Hub's pull limit.
ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production \
    PORT=1111 \
    SB_CONFIG_DIR=/config \
    TZ=America/Chicago
# git is for the repos folder (GitHub on the dashboard). ffmpeg converts what browsers can't play. On x86 the Intel and AMD drivers let it use the graphics chip (VA-API).
RUN apk add --no-cache tzdata ffmpeg git \
 && if [ "$(apk --print-arch)" = "x86_64" ]; then apk add --no-cache intel-media-driver libva-intel-driver mesa-va-gallium; fi \
 && addgroup -S -g 10001 signalbox && adduser -S -D -H -u 10001 -G signalbox signalbox \
 && mkdir -p /config && chown signalbox:signalbox /config
COPY package.json ./
COPY src ./src
COPY public ./public
# Its own user, with an ID no normal account on your server uses (those start at 1000)
USER 10001:10001
VOLUME /config
EXPOSE 1111
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "src/server.js"]
