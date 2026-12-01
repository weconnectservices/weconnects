FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium
COPY lib ./lib
COPY scraper-service ./scraper-service
RUN ./node_modules/.bin/tsc -p scraper-service/tsconfig.json
ENV NODE_ENV=production
CMD ["node", "dist-scraper/scraper-service/server.js"]
