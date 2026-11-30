# Deploying `site/` to IPFS & `magma.crypto` (Unstoppable Domains)

The static landing page in `site/` is 100% self-contained (zero build step, relative asset paths) so the exact same folder powers both the **Web2 HTTPS mirror** and the **Web3 decentralized `magma.crypto` domain**.

> **Operational Note:** Keep `https://marcocerux.github.io/magma` (deployed automatically by `.github/workflows/pages.yml`) as the universal Web2 HTTPS mirror for standard Chrome, Safari, and Edge users, while pinning `site/` to IPFS for native `magma.crypto` resolution.

---

## Step 1 — Pin the `site/` Folder to IPFS

Choose any IPFS pinning provider and upload the entire `site/` directory (preserving `index.html` at the folder root):

- **Pinata (Web UI — fastest):** Log in to [Pinata](https://app.pinata.cloud/), click **Add Files → Folder**, select `site/`, and copy the resulting **CID** (e.g. `bafybeig...` or `Qm...`).
- **Fleek (CI-friendly):** Connect the `magma` GitHub repo on [Fleek](https://app.fleek.xyz/), set **Publish Directory** to `site` (no build command), deploy, and copy the IPFS **CID** from the deployment summary.
- **IPFS Desktop / Kubo CLI (local node):**
  ```bash
  ipfs add -r --cid-version=1 site/
  ```
  Copy the final CID printed for the root `site` directory (and pin it on a remote pinning service so it stays online 24/7).

Verify the CID resolves on a public IPFS gateway before updating DNS/Web3 records:

```text
https://ipfs.io/ipfs/<YOUR_CID>/
```

---

## Step 2 — Link the IPFS CID to `magma.crypto`

1. Sign in to [Unstoppable Domains](https://unstoppabledomains.com/) with the wallet holding **`magma.crypto`**.
2. Open **My Domains → `magma.crypto` → Manage → Website**.
3. Select **Link Website → IPFS Hash**, paste `<YOUR_CID>` into the IPFS field, and click **Confirm Changes** (sign the on-chain / Polygon update transaction).
4. Wait 1–2 minutes for indexing propagation.

---

## Step 3 — Verify Web3 & Web2 Mirrors

| Surface | URL | Target Browsers |
| :--- | :--- | :--- |
| **Native Web3 (IPFS)** | `https://magma.crypto` or `ipfs://<YOUR_CID>` | Brave Browser (built-in Unstoppable resolution), Opera, Unstoppable extension |
| **Web3 Gateway** | `https://ud.me/magma.crypto` | Any browser (resolves `magma.crypto` profile & linked IPFS site) |
| **Web2 HTTPS Mirror** | `https://marcocerux.github.io/magma` | Chrome, Safari, Edge, Firefox (auto-updated on push to `main` via GitHub Pages) |

Whenever `site/` is updated on `main`:
1. GitHub Pages automatically updates `https://marcocerux.github.io/magma`.
2. Re-pin `site/` to IPFS (or let Fleek auto-deploy) and update the IPFS hash on `magma.crypto` to keep Web2 and Web3 byte-identical.
