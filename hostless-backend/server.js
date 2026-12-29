
const express = require("express");
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");

const app = express();
const PORT = process.env.PORT || 3000;

const instanceId = randomUUID();
const startedAt = new Date().toISOString();

const allowedOrigin =
    "https://saturn-music-app-v19z.vercel.app";

const JWT_SECRET = process.env.JWT_SECRET;
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET;

const authConfigured = Boolean(
    JWT_SECRET &&
    REFRESH_TOKEN_SECRET &&
    JWT_SECRET.length >= 64 &&
    REFRESH_TOKEN_SECRET.length >= 64 &&
    JWT_SECRET !== REFRESH_TOKEN_SECRET
);

const testSessions = new Map();
const COOKIE_NAME = "hostless_test_refresh";

const cookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/auth/test"
};

let databaseTest = {
    connected: false,
    readWrite: false,
    cleanup: false
};

// Allow cross-origin requests from Saturn's frontend
app.use((req, res, next) => {
    res.vary("Origin");

    if (req.headers.origin === allowedOrigin) {
        res.set("Access-Control-Allow-Origin", allowedOrigin);
        res.set("Access-Control-Allow-Credentials", "true");
        res.set(
            "Access-Control-Allow-Methods",
            "GET, HEAD, POST, OPTIONS"
        );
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

app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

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
        environmentTest:
            process.env.TEST_VARIABLE === "saturn-test"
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
    const audioPath = path.join(__dirname, "Ringtone.mp3");

    res.set("Content-Type", "audio/mpeg");
    res.set("Cache-Control", "no-store");

    res.sendFile(audioPath, {
        acceptRanges: true,
        cacheControl: false
    });
});

// Test-only authentication configuration
app.get("/health/auth", (req, res) => {
    res.set("Cache-Control", "no-store");

    res.status(authConfigured ? 200 : 503).json({
        status: authConfigured ? "ok" : "not-ready",
        jwtConfigured: authConfigured,
        cookieSecure: cookieOptions.secure,
        cookieHttpOnly: cookieOptions.httpOnly,
        cookieSameSite: cookieOptions.sameSite
    });
});

// Restrict test authentication requests
app.use("/auth/test", (req, res, next) => {
    res.set("Cache-Control", "no-store");

    if (req.headers.origin !== allowedOrigin) {
        return res.status(403).json({
            message: "Origin not allowed"
        });
    }

    if (!authConfigured) {
        return res.status(503).json({
            message: "Authentication test is not configured"
        });
    }

    next();
});

function createAccessToken(sessionId) {
    return jwt.sign(
        {
            sub: "hostless-test-user",
            sid: sessionId,
            type: "access"
        },
        JWT_SECRET,
        {
            algorithm: "HS256",
            expiresIn: "5m"
        }
    );
}

function createRefreshToken(sessionId) {
    return jwt.sign(
        {
            sub: "hostless-test-user",
            sid: sessionId,
            type: "refresh",
            jti: randomUUID()
        },
        REFRESH_TOKEN_SECRET,
        {
            algorithm: "HS256",
            expiresIn: "15m"
        }
    );
}

// Remove expired test sessions
function cleanupSessions() {
    for (const [sessionId, session] of testSessions) {
        if (session.expiresAt <= Date.now()) {
            testSessions.delete(sessionId);
        }
    }
}

// Simulated login for an isolated dummy user
app.post("/auth/test/login", (req, res) => {
    cleanupSessions();

    if (testSessions.size >= 20) {
        return res.status(429).json({
            message: "Test session limit reached"
        });
    }

    const sessionId = randomUUID();
    const accessToken = createAccessToken(sessionId);
    const refreshToken = createRefreshToken(sessionId);

    testSessions.set(sessionId, {
        refreshToken,
        expiresAt: Date.now() + 15 * 60 * 1000
    });

    res.cookie(COOKIE_NAME, refreshToken, {
        ...cookieOptions,
        maxAge: 15 * 60 * 1000
    });

    res.json({
        status: "ok",
        message: "Test login successful",
        accessToken
    });
});

// Protected endpoint
app.get("/auth/test/profile", (req, res) => {
    const authorization = req.headers.authorization || "";

    if (!authorization.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Access token missing"
        });
    }

    try {
        const payload = jwt.verify(
            authorization.slice(7),
            JWT_SECRET,
            { algorithms: ["HS256"] }
        );

        const session = testSessions.get(payload.sid);

        if (
            payload.type !== "access" ||
            payload.sub !== "hostless-test-user" ||
            !session ||
            session.expiresAt <= Date.now()
        ) {
            throw new Error("Invalid session");
        }

        res.json({
            status: "ok",
            authenticated: true,
            user: payload.sub,
            refreshCookieReceived: Boolean(
                req.cookies[COOKIE_NAME]
            )
        });

    } catch {
        res.status(401).json({
            message: "Invalid or expired access token"
        });
    }
});

// Refresh access token using HttpOnly cookie
app.post("/auth/test/refresh", (req, res) => {
    const refreshToken = req.cookies[COOKIE_NAME];

    if (!refreshToken) {
        return res.status(401).json({
            message: "Refresh cookie missing"
        });
    }

    try {
        const payload = jwt.verify(
            refreshToken,
            REFRESH_TOKEN_SECRET,
            { algorithms: ["HS256"] }
        );

        const session = testSessions.get(payload.sid);

        if (
            payload.type !== "refresh" ||
            payload.sub !== "hostless-test-user" ||
            !session ||
            session.expiresAt <= Date.now() ||
            session.refreshToken !== refreshToken
        ) {
            throw new Error("Invalid refresh session");
        }

        const newAccessToken = createAccessToken(payload.sid);
        const newRefreshToken = createRefreshToken(payload.sid);

        testSessions.set(payload.sid, {
            refreshToken: newRefreshToken,
            expiresAt: Date.now() + 15 * 60 * 1000
        });

        res.cookie(COOKIE_NAME, newRefreshToken, {
            ...cookieOptions,
            maxAge: 15 * 60 * 1000
        });

        res.json({
            status: "ok",
            message: "Token refresh successful",
            accessToken: newAccessToken
        });

    } catch {
        res.status(401).json({
            message: "Invalid or expired refresh token"
        });
    }
});

// Revoke test session and clear refresh cookie
app.post("/auth/test/logout", (req, res) => {
    const refreshToken = req.cookies[COOKIE_NAME];

    let sessionRevoked = false;

    if (refreshToken) {
        try {
            const payload = jwt.verify(
                refreshToken,
                REFRESH_TOKEN_SECRET,
                { algorithms: ["HS256"] }
            );

            const session = testSessions.get(payload.sid);

            if (
                payload.type === "refresh" &&
                session?.refreshToken === refreshToken
            ) {
                sessionRevoked = testSessions.delete(payload.sid);
            }
        } catch {
            // Clear the cookie even if the token is invalid
        }
    }

    res.clearCookie(COOKIE_NAME, cookieOptions);

    res.json({
        status: "ok",
        message: "Test logout completed",
        sessionRevoked
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on port ${PORT}`);
    console.log(`Started at: ${startedAt}`);
    console.log("Authentication configured:", authConfigured);

    testMongoDB();
});
