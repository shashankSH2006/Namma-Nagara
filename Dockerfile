# Namma Nagara: one container that serves the website + API on one port.
# PostgreSQL records and private evidence are stored in the configured Supabase project.
FROM node:24-bookworm-slim

WORKDIR /app

# Install dependencies first (cached between deploys unless package files change)
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

# Copy the source and build the React website into client/dist
COPY . .
RUN npm run build

ENV NODE_ENV=production \
    TRUST_PROXY=1 \
    PORT=4000

EXPOSE 4000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.js"]
