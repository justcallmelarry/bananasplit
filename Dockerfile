FROM --platform=$BUILDPLATFORM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM --platform=$BUILDPLATFORM alpine:3 AS pocketbase
# Defaults to the version in .pb-version; pass --build-arg PB_VERSION=x.y.z to override.
ARG PB_VERSION
ARG TARGETARCH
COPY .pb-version /tmp/.pb-version
RUN version="${PB_VERSION:-$(tr -d '[:space:]' < /tmp/.pb-version)}" \
	&& apk add --no-cache unzip \
	&& wget -qO /tmp/pb.zip "https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${version}/pocketbase_${version}_linux_${TARGETARCH}.zip" \
	&& unzip -q /tmp/pb.zip pocketbase -d /pb \
	&& chmod +x /pb/pocketbase

FROM alpine:3
# tzdata: without zoneinfo a TZ setting silently falls back to UTC.
# upgrade: pick up security fixes newer than the base image. su-exec: the entrypoint drops root
# after fixing the ownership of the data volume.
RUN apk upgrade --no-cache \
	&& apk add --no-cache ca-certificates tzdata su-exec \
	&& addgroup -S -g 10001 pocketbase \
	&& adduser -S -u 10001 -G pocketbase -h /pb -H pocketbase
COPY --from=pocketbase /pb/pocketbase /pb/pocketbase
COPY --chmod=0755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY --from=build /app/build /pb/pb_public
COPY migrations /pb/pb_migrations
COPY hooks /pb/pb_hooks
RUN mkdir -p /pb/pb_data && chown pocketbase:pocketbase /pb/pb_data
VOLUME /pb/pb_data
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD wget --spider -q http://127.0.0.1:8090/api/health || exit 1
ENTRYPOINT ["docker-entrypoint.sh"]
# No automigrate: schema changes come from migrations/ in the repo. With it on, an admin UI edit
# would write a migration file into the container (lost on the next image) or, under compose,
# into the mounted checkout.
CMD ["/pb/pocketbase", "serve", "--http=0.0.0.0:8090", "--dir=/pb/pb_data", "--publicDir=/pb/pb_public", "--hooksDir=/pb/pb_hooks", "--migrationsDir=/pb/pb_migrations", "--automigrate=false"]
