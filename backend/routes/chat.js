const express = require("express");
const mongoose = require("mongoose");
const Employee = require("./models/Employee");

const router = express.Router();

const chatMessageSchema = new mongoose.Schema(
  {
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    text: { type: String, trim: true, default: "", maxlength: 5000 },
    attachment: { type: mongoose.Schema.Types.Mixed, default: null },
    readAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: "chatmessages" }
);

const ChatMessage = mongoose.models.ChatMessage || mongoose.model("ChatMessage", chatMessageSchema);

// GET /api/chat/messages?userId=<signed-in-user>&withUserId=<other-user>
router.get("/messages", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");
    const withUserId = String(req.query.withUserId || "");

    if (!mongoose.Types.ObjectId.isValid(userId) || !mongoose.Types.ObjectId.isValid(withUserId)) {
      return res.status(400).json({ message: "Valid userId and withUserId are required." });
    }

    // Incoming messages are marked seen when the recipient opens this conversation.
    await ChatMessage.updateMany(
      { senderId: withUserId, recipientId: userId, readAt: null },
      { $set: { readAt: new Date() } }
    );

    const messages = await ChatMessage.find({
      $or: [
        { senderId: userId, recipientId: withUserId },
        { senderId: withUserId, recipientId: userId },
      ],
    }).sort({ createdAt: 1, _id: 1 }).limit(1000).lean();

    return res.json({ messages });
  } catch (error) {
    console.error("Get Chat Messages Error:", error);
    return res.status(500).json({ message: "Unable to load chat messages." });
  }
});

// POST /api/chat/messages
router.post("/messages", async (req, res) => {
  try {
    const senderId = String(req.body?.senderId || "");
    const recipientId = String(req.body?.recipientId || "");
    const text = String(req.body?.text || "").trim();
    const attachment = req.body?.attachment || null;

    if (!mongoose.Types.ObjectId.isValid(senderId) || !mongoose.Types.ObjectId.isValid(recipientId)) {
      return res.status(400).json({ message: "Valid senderId and recipientId are required." });
    }
    if (senderId === recipientId) {
      return res.status(400).json({ message: "You cannot send a message to yourself." });
    }
    if (!text && !attachment) {
      return res.status(400).json({ message: "Write a message or attach a file." });
    }
    if (text.length > 5000) {
      return res.status(400).json({ message: "Message must be 5000 characters or fewer." });
    }

    if (attachment) {
      const isMap = attachment.type === "application/x-chat-map" &&
        Number.isFinite(Number(attachment.latitude)) && Number.isFinite(Number(attachment.longitude));
      const isFile = typeof attachment.name === "string" &&
        typeof attachment.data === "string" && attachment.data.startsWith("data:");
      if (!isMap && !isFile) {
        return res.status(400).json({ message: "Invalid attachment." });
      }
      if (isFile && attachment.data.length > 11 * 1024 * 1024) {
        return res.status(413).json({ message: "Attachment is too large. Maximum file size is 8 MB." });
      }
    }

    const [sender, recipient] = await Promise.all([
      Employee.findById(senderId).select("_id"),
      Employee.findById(recipientId).select("_id"),
    ]);
    if (!sender || !recipient) {
      return res.status(404).json({ message: "Sender or recipient employee was not found." });
    }

    const chatMessage = await ChatMessage.create({ senderId, recipientId, text, attachment, readAt: null });
    return res.status(201).json({ message: "Message sent successfully.", chatMessage });
  } catch (error) {
    console.error("Send Chat Message Error:", error);
    return res.status(500).json({ message: "Unable to send message." });
  }
});

module.exports = router;
