
const express = require("express");
const { randomUUID } = require("node:crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const instanceId = randomUUID();
const startedAt = new Date().toISOString();

// Allow cross-origin requests from Saturn's frontend
app.use((req, res, next) => {
    const allowedOrigin = "https://saturn-music-app-v19z.vercel.app";

    res.vary("Origin");

    if (req.headers.origin === allowedOrigin) {
        res.set("Access-Control-Allow-Origin", allowedOrigin);
        res.set("Access-Control-Allow-Credentials", "true");
        res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");

        if (req.method === "OPTIONS") {
            return res.sendStatus(204);
        }
    }

    next();
});

app.get("/", (req, res) => {
    res.send("Hostless Express server is running");
});

app.get("/health", (req, res) => {
    res.set("Cache-Control", "no-store");

    res.json({
        status: "ok",
        instanceId,
        startedAt,
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        environmentTest: process.env.TEST_VARIABLE === "saturn-test"
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on port ${PORT}`);
    console.log(`Started at: ${startedAt}`);
});
