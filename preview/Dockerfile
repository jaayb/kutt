FROM node:22-alpine
RUN apk add --no-cache chromium font-noto font-noto-emoji iptables
WORKDIR /kutt
COPY preview/package.json preview/package-lock.json ./preview/
RUN npm ci --prefix preview --omit=dev
COPY preview/renderer.js preview/proxy.js ./preview/
COPY server/utils/public-ipv4.js ./server/utils/
USER 1000:1000
ENV NODE_ENV=production
EXPOSE 3030
CMD ["node", "preview/renderer.js"]
