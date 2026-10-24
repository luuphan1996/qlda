FROM node:22-alpine
WORKDIR /app/services/notification-worker
COPY services/notification-worker/package*.json ./
COPY services/notification-worker/src ./src
CMD ["npm", "start"]
