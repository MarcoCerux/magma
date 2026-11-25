# ==============================================================================
# MAGMA (magma.crypto) — Magma Trust Node H24 Multi-Stage Dockerfile (KZ-009)
# ==============================================================================
# Target surface: Trusted Advisor / Trust Network Operator (VPS H24, 0 GPU)
# Build command:  docker build -t magma-trust-node:latest .
# Compose usage:  docker compose -f docker-compose.operator.yml up -d --build
#
# NOTE ON ON-CHAIN SIGNING (`cast` / RM-04 EVOLUTION):
#   In v0.2.x (`RM-03.6`), `magma-trust-node` invokes Foundry `cast` via
#   `CastLedger` when `MAGMA_USDT_ADDR` and `MAGMA_ESCROW_ADDR` are configured
#   (and runs in pure routing / off-chain mode if those env vars are omitted).
#   To enable on-chain `cast` execution inside this minimal Debian image today:
#     Option A (Recommended): bind-mount a Linux `cast` binary read-only into
#       `/usr/local/bin/cast` (see `docker-compose.operator.yml`) and set
#       `MAGMA_CAST_BIN=/usr/local/bin/cast`.
#     Option B: build with `--build-arg INSTALL_FOUNDRY_CAST=true` to install
#       Foundry `cast` into `/usr/local/bin/cast` at image build time.
#   In `RM-04`, `magma-trust-node` will replace the `cast` CLI subprocess with
#   a native Rust EVM signer (Alloy/WDK-compatible) using an isolated Operator
#   key loaded strictly from `.env` / secrets manager — removing the `cast`
#   runtime dependency altogether.
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Pure-Rust Builder (zero GPU / zero CUDA dependencies)
# ------------------------------------------------------------------------------
FROM rust:1.85-slim-bookworm AS builder

WORKDIR /build

# Copy workspace manifests, Rust crates, and embedded HTML asset required by
# `include_str!("../../../web/index.html")` in `crates/magma-trust-node/src/main.rs`.
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY web/index.html ./web/index.html

# Build release binary for `magma-trust-node` only (pure std workspace, fast build)
RUN cargo build --release --locked --bin magma-trust-node \
    && strip /build/target/release/magma-trust-node

# ------------------------------------------------------------------------------
# Stage 2: Minimal Hardened Runtime Image (Non-Root, Debian Bookworm Slim)
# ------------------------------------------------------------------------------
FROM debian:bookworm-slim AS runtime

ARG INSTALL_FOUNDRY_CAST=false

# Install minimal runtime TLS certificates + curl (for Docker HEALTHCHECK)
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

# Optional: install Foundry `cast` inside the image if requested at build time
RUN if [ "$INSTALL_FOUNDRY_CAST" = "true" ]; then \
        curl -fsSL https://foundry.paradigm.xyz | bash \
        && /root/.foundry/bin/foundryup -C cast \
        && cp /root/.foundry/bin/cast /usr/local/bin/cast \
        && chmod 0755 /usr/local/bin/cast \
        && rm -rf /root/.foundry; \
    fi

# Create dedicated unprivileged system user (UID 10001, no login shell)
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin magma

# Copy compiled Trust Node binary
COPY --from=builder /build/target/release/magma-trust-node /usr/local/bin/magma-trust-node
RUN chmod 0755 /usr/local/bin/magma-trust-node

# Bind on all container interfaces so Docker port publishing works while
# localhost HEALTHCHECK remains reachable on 127.0.0.1:7700.
ENV MAGMA_TRUST_BIND=0.0.0.0:7700 \
    MAGMA_CAST_BIN=/usr/local/bin/cast

EXPOSE 7700

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:7700/health || exit 1

USER magma

ENTRYPOINT ["/usr/local/bin/magma-trust-node"]
