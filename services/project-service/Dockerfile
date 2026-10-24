FROM node:22-alpine
WORKDIR /app/services/project-service
COPY services/project-service/package*.json ./
RUN npm install --omit=dev
COPY services/project-service/src ./src
COPY services/project-service/templates ./templates
COPY platforms /app/platforms
EXPOSE 3000
CMD ["npm", "start"]
