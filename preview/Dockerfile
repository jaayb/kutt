FROM node:22-alpine AS build-offline-chromium
RUN apk add --no-cache gcc musl-dev libseccomp-dev
COPY preview/chromium-offline.c /tmp/chromium-offline.c
RUN gcc -O2 -Wall -Wextra -o /tmp/chromium-offline /tmp/chromium-offline.c -lseccomp

FROM node:22-alpine
RUN apk add --no-cache chromium font-noto font-noto-emoji libseccomp
WORKDIR /kutt
COPY preview/package.json preview/package-lock.json ./preview/
RUN npm ci --prefix preview --omit=dev
COPY preview/renderer.js preview/resources.js ./preview/
COPY server/utils/public-ipv4.js ./server/utils/
COPY --from=build-offline-chromium /tmp/chromium-offline /usr/local/bin/chromium-offline
USER 1000:1000
ENV NODE_ENV=production HOME=/tmp
EXPOSE 3030
CMD ["node", "preview/renderer.js"]
