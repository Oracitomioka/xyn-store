# XYN Store

Static front-end prototype for the XYN Store website.

## Run locally

From this directory, run:

```powershell
python -m http.server 4173
```

Then open `http://localhost:4173`.

## Authentication notice

The current login and admin screens are a browser-only demo. Accounts and
sessions are stored in `localStorage`; this is not secure authentication and
must not be used for real accounts, orders, or administrative data. A real
deployment needs a trusted backend and server-side authorization.
