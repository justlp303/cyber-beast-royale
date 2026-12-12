# Cyber-Beast Royale

A 2D multiplayer classroom probability game built with Express, Socket.IO and Canvas.

## Run locally

```bash
npm install
npm start
```
Open http://localhost:10000. Host creates a room; players join with the four-letter code. Render supports WebSockets for live play.

## Deploy

This repository includes a Render Blueprint at `render.yaml`. Connect the repository to Render and apply the Blueprint. The service uses the free web plan; free instances may sleep when idle.

## Prototype notes

This is a playable first prototype. Room state is held in server memory, so restarting the service ends active matches. For classroom use, keep the host tab open and start a fresh room per class. Review the in-game probability question bank and balance before a graded activity.
