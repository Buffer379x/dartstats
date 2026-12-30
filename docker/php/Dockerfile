# Development and CI image only. Production runs on plain PHP hosting without Docker.
FROM php:8.4-cli
RUN apt-get update \
 && apt-get install -y --no-install-recommends libzip-dev libicu-dev unzip git \
 && docker-php-ext-install -j"$(nproc)" pdo_mysql zip intl bcmath pcntl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
WORKDIR /app
