# Built from the repository root (dockerContextDir), so the shared package is available.
FROM apify/actor-node:22 AS builder

COPY package*.json ./
COPY packages/core/package.json packages/core/
COPY actors/email-checker/package.json actors/email-checker/
RUN npm ci --include=dev --audit=false --fund=false

COPY packages packages
COPY actors/email-checker actors/email-checker
RUN npm run build -w actors/email-checker

FROM apify/actor-node:22

COPY package*.json ./
COPY packages/core/package.json packages/core/
COPY actors/email-checker/package.json actors/email-checker/
RUN npm ci --omit=dev --audit=false --fund=false -w actors/email-checker \
    && rm -rf ~/.npm

COPY --from=builder /usr/src/app/actors/email-checker/dist actors/email-checker/dist

CMD ["node", "actors/email-checker/dist/main.js"]
