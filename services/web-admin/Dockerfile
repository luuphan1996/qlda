FROM nginx:1.27-alpine
COPY services/web-admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY services/web-admin/src /usr/share/nginx/html
EXPOSE 80
