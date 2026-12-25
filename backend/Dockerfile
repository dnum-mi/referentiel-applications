FROM node:26.15.1-alpine3.24@sha256:dd6f241b9c59c6b93629e3b597f4581a834bce342b9834a68cd6cb264abe113f AS base

ARG VERSION
ENV VERSION=${VERSION:-main}

ENV NPM_CONFIG_PREFIX=/home/node/.npm-global
ENV PATH=$PATH:/home/node/.npm-global/bin
WORKDIR /app
RUN chown -R node:root /app
ENV PORT=3500

RUN apk upgrade --no-cache \
    && apk add --no-cache openssl procps-ng \
    && npm install --ignore-scripts --prefix /usr/local --location=global npm@12.2.3 \
    && npm install --ignore-scripts --location=global pnpm@10.34.10

# pnpm-workspace.yaml porte les overrides de sécurité (pnpm 10 ne les lit plus
# depuis package.json) : il doit être présent avant `pnpm install`.
COPY --chown=node:root package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:root patches ./patches

USER node


FROM base AS dev
RUN pnpm install
COPY --chown=node:root . .
RUN pnpm db:generate
EXPOSE 3500
CMD [ "pnpm", "start:dev" ]


FROM base AS prod
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY --chown=node:root . .
RUN pnpm db:generate \
    && pnpm build
# Node exécute directement les scripts de production et de CI sans les dépendances embarquées de npm et pnpm.
USER root
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm /home/node/.npm-global
USER node
EXPOSE 8080
CMD [ "node", "--run", "start:prod" ]
