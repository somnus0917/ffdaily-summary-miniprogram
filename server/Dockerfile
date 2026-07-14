FROM node:20-alpine

WORKDIR /app
COPY package.json index.js ./
RUN mkdir -p /app/.data && chown -R node:node /app

USER node
EXPOSE 3000

CMD ["node", "index.js"]
