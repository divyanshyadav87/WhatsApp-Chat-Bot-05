const express = require("express");
const bodyParser = require("body-parser");
require("dotenv").config();

const mongoose = require("mongoose");
const Redis = require("ioredis");
const { v4: uuidv4 } = require("uuid");
const twilio = require("twilio");

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));

// ==========================
// DB CONNECTION
// ==========================
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("✅ MongoDB Connected"))
    .catch(err => console.log(err));

// ==========================
// REDIS
// ==========================
const redis = new Redis(process.env.REDIS_URL);

redis.on("connect", () => console.log("✅ Redis Connected"));
redis.on("error", (err) => console.log("❌ Redis Error:", err));

// ==========================
// MODEL
// ==========================
const Complaint = require("./models/Complaint");

// ==========================
// TWILIO CLIENT
// ==========================
const client = twilio(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN
);

// ==========================
// MAIN WEBHOOK
// ==========================
app.post("/webhook", async (req, res) => {
    try {
        const from = req.body.From;
        const msg = req.body.Body?.trim();
        const mediaUrl = req.body.MediaUrl0 || null;
        const latitude = req.body.Latitude;
        const longitude = req.body.Longitude;

        let session = await redis.get(from);
        session = session ? JSON.parse(session) : { step: "menu" };

        const twiml = new twilio.twiml.MessagingResponse();

        // ==========================
        // MENU (SEND BUTTON TEMPLATE)
        // ==========================
        if (session.step === "menu") {
            session.step = "choose";

            await client.messages.create({
                from: process.env.TWILIO_WHATSAPP_NUMBER, // e.g. whatsapp:+14155238886
                to: from,
                contentSid: process.env.TWILIO_TEMPLATE_SID, // HXxxxxxxxxxx
            });

            await redis.set(from, JSON.stringify(session), "EX", 300);

            res.writeHead(200, { "Content-Type": "text/xml" });
            res.end("<Response></Response>");
            return; // IMPORTANT
        }

        // ==========================
        // CHOICE (HANDLE BUTTON CLICK)
        // ==========================
        else if (session.step === "choose") {

            const userMsg = msg?.toLowerCase().trim();

            console.log("User clicked:", userMsg); // DEBUG

            if (userMsg.includes("register") || userMsg.includes("complaint")) {
                session.step = "description";
                twiml.message("📝 Please describe your complaint:");
            }
            else if (userMsg.includes("status") || userMsg.includes("check")) {
                session.step = "status";
                twiml.message("🔎 Enter your Complaint ID:");
            }
            else {
                twiml.message("❌ Please click a valid button.");
            }
        }

        // ==========================
        // DESCRIPTION
        // ==========================
        else if (session.step === "description") {
            session.description = msg;
            session.step = "location";

            twiml.message("📍 Share your location OR type your address:");
        }

        // ==========================
        // LOCATION
        // ==========================
        else if (session.step === "location") {
            if (latitude && longitude) {
                session.location = {
                    lat: latitude,
                    lng: longitude,
                };
            } else {
                session.location = {
                    address: msg,
                };
            }

            session.step = "image";
            twiml.message("📸 Send image (optional) OR type 'skip'");
        }

        // ==========================
        // IMAGE
        // ==========================
        else if (session.step === "image") {
            if (mediaUrl) {
                session.imageUrl = mediaUrl;
            }

            const complaintId = "MCD-" + uuidv4().slice(0, 8);

            await Complaint.create({
                complaintId,
                description: session.description,
                location: session.location,
                imageUrl: session.imageUrl,
            });

            session = { step: "menu" };

            twiml.message(
                `✅ Complaint Registered!\n\nID: ${complaintId}\nStatus: Pending`
            );
        }

        // ==========================
        // STATUS CHECK
        // ==========================
        else if (session.step === "status") {
            const complaint = await Complaint.findOne({
                complaintId: msg,
            });

            if (!complaint) {
                twiml.message("❌ Complaint not found.");
            } else {
                twiml.message(
                    `📊 Status: ${complaint.status}\n📅 Date: ${complaint.createdAt}`
                );
            }

            session = { step: "menu" };
        }

        // ==========================
        // SAVE SESSION
        // ==========================
        await redis.set(from, JSON.stringify(session), "EX", 300);

        res.writeHead(200, { "Content-Type": "text/xml" });
        res.end(twiml.toString());

    } catch (err) {
        console.log("❌ Error:", err);
        res.sendStatus(500);
    }
});

// ==========================
// SERVER
// ==========================
app.listen(process.env.PORT, () => {
    console.log(`🚀 Server running on port ${process.env.PORT}`);
});