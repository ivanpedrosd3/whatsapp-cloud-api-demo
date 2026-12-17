FROM node:26.5.0-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
USER node
CMD ["node","src/server.js"]
