FROM node:22-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS test
RUN npm ci
COPY server.mjs verify.mjs ./
USER node
CMD ["node", "--test", "verify.mjs"]

FROM base AS production
ENV NODE_ENV=production
RUN npm ci --omit=dev
COPY server.mjs ./
USER node
EXPOSE 3001
CMD ["node", "server.mjs"]
