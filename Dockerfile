FROM apify/actor-node:20 AS build
USER root
WORKDIR /opt/finforge
COPY package*.json tsconfig.json ./
RUN npm ci --include=dev --no-audit
COPY src ./src
RUN npm run build

FROM apify/actor-node:20
USER root
WORKDIR /opt/finforge
RUN chown 1000:1000 /opt/finforge
USER 1000:1000
ENV HOME=/opt/finforge
COPY package*.json ./
RUN npm ci --omit=dev --no-audit && npm cache clean --force
COPY --from=build --chown=1000:1000 /opt/finforge/dist ./dist
COPY --chown=1000:1000 .actor ./.actor
EXPOSE 8080
CMD ["npm", "start"]
