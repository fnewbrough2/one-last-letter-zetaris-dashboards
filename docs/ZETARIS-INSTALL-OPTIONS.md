# No-Cost Zetaris Install & Evaluation Options

Want to try **Zetaris data virtualization**, **Query Director**, and the **Unified Semantic Layer** without spending a dollar? Below are the verified **no-cost Zetaris options** available to hackathon participants, developers, and architects.

---

## Option 1: Local Docker Desktop / Engine Free Evaluation *(Recommended for This Repo)*

Run Zetaris locally right alongside this repository's PostgreSQL, MySQL, S3/RustFS Parquet, and Apache Kafka containers.

- **Best for:** Running this entire North Pole Observatory showcase live on your laptop or workstation (`http://localhost:3000`).
- **Cost:** Free evaluation.
- **Official Links:**
  - Zetaris Cloud / Evaluation Portal: https://www.zetaris.com/cloud
  - Free Evaluation Registration: https://cloud.enterprise.zetaris.com/register
  - Official Docker Getting-Started Repo: https://github.com/zetaris/getting-started
- **How it connects here:** Once your local Zetaris instance is listening on `http://localhost:3000`, copy `.env.example` to `.env`, enter your local credentials, and run `./start-dashboards.sh`. The dashboards detect Zetaris automatically and flip from **REHEARSAL PREVIEW** to **LIVE ZETARIS**.

---

## Option 2: Zetaris Cloud — Hobby Edition *(Free Forever)*

A hosted, zero-install way to explore Zetaris in the browser with no local Docker footprint.

- **Best for:** Exploring SQL Workspace, connecting cloud buckets or sample databases, and testing the **Unified Semantic Layer** without managing containers.
- **Cost:** Free forever (Hobby Edition from Zetaris).
- **Official Link:** https://www.zetaris.com/getting-started-with-zetaris

---

## Option 3: Zetaris Air — Self-Managed Edition *(Free Forever)*

A self-managed, free-forever edition you can deploy in your own environment to explore data virtualization across your own data sources.

- **Best for:** Developers and architects who want a persistent, self-managed Zetaris sandbox on a workstation, VM, or lab cluster.
- **Cost:** Free forever (Zetaris Air Self-Managed Edition).
- **Official Link:** https://www.zetaris.com/getting-started-with-zetaris

---

## Option 4: Legacy Docker Hub Freemium Guide

If you prefer the classic Docker Desktop walkthrough documented in the Zetaris Knowledge Base:

- **Best for:** Step-by-step Docker Desktop installation reference and troubleshooting.
- **Official Links:**
  - Knowledge Base Guide: https://kbase.zetaris.com/knowledge/docker-installation-on-docker-desktop
  - Legacy Freemium Repository: https://github.com/zetaris/Freemium

---

## Option 5: GitHub Codespaces *(Experimental)*

If your local laptop is tight on RAM or CPU, you can launch Zetaris in a browser-based cloud devcontainer via GitHub's free monthly Codespaces allowance:

- **Best for:** Trying Zetaris quickly from a Chromebook or lightweight laptop.
- **Official Link:** https://github.com/zetaris/getting-started

---

## Commercial Cloud & Enterprise Deployment Note

When moving beyond free exploration into production:
- **AWS Marketplace:** Zetaris is available for commercial procurement on **AWS Marketplace**: https://aws.amazon.com/marketplace/seller-profile?id=ba003b10-e04d-47b2-8da1-7b7c3ebf43a0
- **Microsoft Azure, Google Cloud (GCP), and On-Premises:** Fully supported directly through Zetaris (direct contract with Zetaris, deployable on AKS, GKE, EKS, OpenShift, Kubernetes, or RHEL).
