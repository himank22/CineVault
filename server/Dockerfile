FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server/ ./
RUN mkdir -p /tmp/cinevault-uploads && chown -R node:node /app /tmp/cinevault-uploads
USER node
EXPOSE 5000
CMD ["node", "src/index.js"]
