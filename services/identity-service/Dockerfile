FROM node:22-alpine
WORKDIR /app/services/identity-service
COPY services/identity-service/package*.json ./
RUN npm install --omit=dev
COPY services/identity-service/src ./src
COPY platforms /app/platforms
EXPOSE 3001
CMD ["npm", "start"]
