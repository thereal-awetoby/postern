# The test desk with everything it needs. Render builds it from render.yaml.
# By hand, from the folder above: docker build -f desk/Dockerfile -t desk . && docker run -p 8787:8787 desk

# The Zcash developers' command line wallet
FROM rust:1.97-slim-bookworm AS wallet
RUN apt-get update && apt-get install -y --no-install-recommends git
RUN cargo install --locked --no-default-features --git https://github.com/zcash/zcash-devtool --rev 952200c305d68a05402a2ae5b5c628ee76e63194

# The contracts, which the desk puts on BNB testnet itself
FROM ghcr.io/foundry-rs/foundry:latest AS contracts
USER root
WORKDIR /contracts
COPY contracts/foundry.toml .
COPY contracts/src src
RUN forge build

FROM node:24-bookworm-slim
WORKDIR /postern
COPY package.json package-lock.json ./
COPY app/package.json app/
COPY desk/package.json desk/
RUN npm ci --omit=dev -w desk && chown node desk
COPY app/src/network.json app/src/proof.ts app/src/zcash.ts app/src/
COPY app/src/lib/hosts.ts app/src/lib/near.ts app/src/lib/record.ts app/src/lib/testnet.ts app/src/lib/
COPY desk/src desk/src
COPY --from=contracts /contracts/out/TestNetwork.sol contracts/out/TestNetwork.sol
COPY --from=wallet /usr/local/cargo/bin/zcash-devtool /usr/local/bin/
USER node
ENV PORT=8787
EXPOSE 8787
CMD ["npm", "run", "desk"]
