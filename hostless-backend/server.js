const express = require("express");
const { randomUUID } = require("node:crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const instanceId = randomUUID();
const startedAt = new Date().toISOString();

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
