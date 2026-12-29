
const express = require("express");
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const path = require("node:path");

const app = express();
const PORT = process.env.PORT || 3000;

const instanceId = randomUUID();
const startedAt = new Date().toISOString();

let databaseTest = {
    connected: false,
    readWrite: false,
    cleanup: false
};

// Allow cross-origin requests from Saturn's frontend
app.use((req, res, next) => {
    const allowedOrigin = "https://saturn-music-app-v19z.vercel.app";

    res.vary("Origin");

    if (req.headers.origin === allowedOrigin) {
        res.set("Access-Control-Allow-Origin", allowedOrigin);
        res.set("Access-Control-Allow-Credentials", "true");
        res.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        res.set(
            "Access-Control-Allow-Headers",
            "Content-Type, Authorization, Range"
        );
        res.set(
            "Access-Control-Expose-Headers",
            "Content-Range, Accept-Ranges, Content-Length"
        );

        if (req.method === "OPTIONS") {
            return res.sendStatus(204);
        }
    }

    next();
});

// Test isolated MongoDB connectivity
async function testMongoDB() {
    if (!process.env.MONGO_URI) {
        console.error("MONGO_URI is missing");
        return;
    }

    try {
        await mongoose.connect(process.env.MONGO_URI, {
            dbName: "hostless_test",
            serverSelectionTimeoutMS: 10000,
            maxPoolSize: 5
        });

        databaseTest.connected = true;

        console.log("MongoDB connected successfully");

        const collection = mongoose.connection.db.collection(
            "connectivity_tests"
        );

        const testId = randomUUID();

        try {
            await collection.insertOne({
                testId,
                createdAt: new Date(),
                message: "Hostless MongoDB connectivity test"
            });

            const result = await collection.findOne({ testId });

            databaseTest.readWrite = result?.testId === testId;

        } finally {
            const cleanup = await collection.deleteOne({ testId });

            databaseTest.cleanup = cleanup.deletedCount === 1;
        }

        console.log("MongoDB test result:", databaseTest);

    } catch (error) {
        console.error("MongoDB test failed:", error.name);
    }
}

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

app.get("/health/database", (req, res) => {
    res.set("Cache-Control", "no-store");

    const connected = mongoose.connection.readyState === 1;

    const passed =
        connected &&
        databaseTest.readWrite &&
        databaseTest.cleanup;

    res.status(passed ? 200 : 503).json({
        status: passed ? "ok" : "not-ready",
        connected,
        database: "hostless_test",
        readWrite: databaseTest.readWrite,
        cleanup: databaseTest.cleanup
    });
});

// Test MP3 streaming and HTTP Range requests
app.get("/audio/test", (req, res) => {
    const audioPath = path.join(__dirname, "test-audio.mp3");

    res.set("Content-Type", "audio/mpeg");
    res.set("Cache-Control", "no-store");

    res.sendFile(audioPath, {
        acceptRanges: true,
        cacheControl: false
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on port ${PORT}`);
    console.log(`Started at: ${startedAt}`);

    testMongoDB();
});
