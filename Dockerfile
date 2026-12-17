FROM node:22.23.4-alpine3.24@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS build

ARG REACT_APP_SERVICES_HOST=/services/m

# Copy the project once so the reviewed npm policy cannot be overridden later.
WORKDIR /app/src
COPY . /app

# Node 22.23.4 bundles npm 10; verify and install the reviewed npm 11.10.0 bootstrap.
RUN sh /app/scripts/install-pinned-npm.sh

# Install exactly what src/package-lock.json lists
RUN npm ci

# Build the application
RUN npm run build

# nginx pinned by digest, like the Node image. Update the tag, the digest and
# scripts/check_node_image_policy.py together.
# https://hub.docker.com/r/nginxinc/nginx-unprivileged
FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03

# Copy built assets from the build stage
COPY --from=build /app/dist /usr/share/nginx/html

# Set a non-root user
USER nginx
