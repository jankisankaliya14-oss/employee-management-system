const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const cors = require("cors");
const crypto = require("crypto");
require("dotenv").config();

const Employee = require("./models/Employee");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, methods: ["GET", "POST"] },
});

// PERSISTENT VOICE / VIDEO CALL HISTORY
const callLogSchema = new mongoose.Schema(
  {
    callId: { type: String, required: true, unique: true, index: true },
    callerId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    callerName: { type: String, default: "Employee" },
    recipientName: { type: String, default: "Employee" },
    kind: { type: String, enum: ["audio", "video"], required: true },
    status: { type: String, enum: ["ringing", "answered", "missed", "declined", "completed"], default: "ringing", index: true },
    startedAt: { type: Date, default: Date.now, index: true },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: 0 },
    callerReadAt: { type: Date, default: null, index: true },
    recipientReadAt: { type: Date, default: null, index: true },
    callerClearedAt: { type: Date, default: null, index: true },
    recipientClearedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: "calllogs" }
);

const CallLog =
  mongoose.models.CallLog ||
  mongoose.model("CallLog", callLogSchema);

const callUserSockets = new Map();
const pendingCallTimers = new Map();

const getEmployeeDisplayName = (employee) =>
  employee?.name ||
  employee?.fullName ||
  employee?.employeeName ||
  employee?.email ||
  "Employee";

const updateCallLog = async (callId, update) => {
  if (!callId) return null;

  const call = await CallLog.findOneAndUpdate(
    { callId: String(callId) },
    { $set: update },
    { new: true }
  ).lean();

  const timer = pendingCallTimers.get(String(callId));

  if (timer && update.status && update.status !== "ringing") {
    clearTimeout(timer);
    pendingCallTimers.delete(String(callId));
  }

  return call;
};

// SOCKET.IO CALL SIGNALING
io.on("connection", (socket) => {
  socket.on("call:register", async ({ userId } = {}) => {
    const id = String(userId || "");

    if (!mongoose.Types.ObjectId.isValid(id)) {
      socket.emit("call:error", {
        message: "Invalid employee account for calling.",
      });
      return;
    }

    const employeeExists = await Employee.exists({ _id: id }).catch(() => null);

    if (!employeeExists) {
      socket.emit("call:error", {
        message: "Employee account was not found.",
      });
      return;
    }

    socket.data.callUserId = id;

    if (!callUserSockets.has(id)) {
      callUserSockets.set(id, new Set());
    }

    callUserSockets.get(id).add(socket.id);
    socket.join(`employee:${id}`);

    socket.emit("call:registered", { userId: id });
  });

  socket.on("call:start", async ({ to, from, fromName, kind, offer } = {}) => {
    try {
      const senderId = String(socket.data.callUserId || "");
      const recipientId = String(to || "");

      if (
        !senderId ||
        senderId !== String(from || "") ||
        !mongoose.Types.ObjectId.isValid(recipientId) ||
        !offer ||
        !["audio", "video"].includes(kind) ||
        senderId === recipientId
      ) {
        socket.emit("call:error", {
          message: "Invalid call request.",
        });
        return;
      }

      const [caller, recipient] = await Promise.all([
        Employee.findById(senderId).select(
          "name fullName employeeName email"
        ),
        Employee.findById(recipientId).select(
          "name fullName employeeName email"
        ),
      ]);

      if (!caller || !recipient) {
        socket.emit("call:error", {
          message: "Caller or recipient employee was not found.",
        });
        return;
      }

      const callId = crypto.randomUUID();
      const startedAt = new Date();

      const callerName = getEmployeeDisplayName(caller);
      const recipientName = getEmployeeDisplayName(recipient);

      await CallLog.create({
        callId,
        callerId: senderId,
        recipientId,
        callerName,
        recipientName,
        kind,
        status: "ringing",
        startedAt,
      });

      socket.emit("call:started", { callId });

      const recipients = callUserSockets.get(recipientId);

      if (!recipients || recipients.size === 0) {
        await updateCallLog(callId, {
          status: "missed",
          endedAt: new Date(),
        });

        socket.emit("call:unavailable", { callId });
        socket.emit("call:missed", { callId });
        return;
      }

      io.to(`employee:${recipientId}`).emit("call:incoming", {
        callId,
        from: senderId,
        fromName: callerName,
        kind,
        offer,
      });

      const timer = setTimeout(async () => {
        try {
          const missed = await updateCallLog(callId, {
            status: "missed",
            endedAt: new Date(),
          });

          if (missed) {
            io.to(`employee:${senderId}`).emit("call:missed", { callId });
            io.to(`employee:${recipientId}`).emit("call:missed", { callId });
          }
        } catch (error) {
          console.error("Missed call update error:", error);
        }

        pendingCallTimers.delete(callId);
      }, 45000);

      pendingCallTimers.set(callId, timer);
    } catch (error) {
      console.error("Start call error:", error);

      socket.emit("call:error", {
        message: "Could not save or start the call.",
      });
    }
  });

  socket.on("call:accept", async ({ to, answer, callId } = {}) => {
    try {
      const from = String(socket.data.callUserId || "");
      const recipientId = String(to || "");

      if (
        !from ||
        !mongoose.Types.ObjectId.isValid(recipientId) ||
        !answer ||
        !callId
      ) {
        return;
      }

      const call = await CallLog.findOne({
        callId: String(callId),
        callerId: recipientId,
        recipientId: from,
      });

      if (!call) return;

      await updateCallLog(callId, {
        status: "answered",
        answeredAt: new Date(),
      });

      io.to(`employee:${recipientId}`).emit("call:accepted", {
        from,
        answer,
        callId,
      });
    } catch (error) {
      console.error("Accept call error:", error);
    }
  });

  socket.on("call:reject", async ({ to, callId, reason } = {}) => {
    try {
      const from = String(socket.data.callUserId || "");
      const recipientId = String(to || "");

      if (!from || !mongoose.Types.ObjectId.isValid(recipientId)) {
        return;
      }

      const call = callId
        ? await CallLog.findOne({
            callId: String(callId),
            callerId: recipientId,
            recipientId: from,
          })
        : null;

      if (call) {
        await updateCallLog(callId, {
          status: "declined",
          endedAt: new Date(),
        });
      }

      io.to(`employee:${recipientId}`).emit("call:rejected", {
        from,
        callId,
        reason,
      });
    } catch (error) {
      console.error("Reject call error:", error);
    }
  });

  socket.on("call:ice", ({ to, candidate } = {}) => {
    const from = String(socket.data.callUserId || "");
    const recipientId = String(to || "");

    if (
      !from ||
      !mongoose.Types.ObjectId.isValid(recipientId) ||
      !candidate
    ) {
      return;
    }

    io.to(`employee:${recipientId}`).emit("call:ice", {
      from,
      candidate,
    });
  });

  socket.on("call:end", async ({ to, callId } = {}) => {
    try {
      const from = String(socket.data.callUserId || "");
      const recipientId = String(to || "");

      if (
        !from ||
        !mongoose.Types.ObjectId.isValid(recipientId) ||
        !callId
      ) {
        return;
      }

      const call = await CallLog.findOne({
        callId: String(callId),
        $or: [
          { callerId: from, recipientId },
          { callerId: recipientId, recipientId: from },
        ],
      });

      if (
        call &&
        !["missed", "declined", "completed"].includes(call.status)
      ) {
        const endedAt = new Date();
        const answeredAt = call.answeredAt;

        await updateCallLog(callId, {
          status: answeredAt ? "completed" : "missed",
          endedAt,
          durationSeconds: answeredAt
            ? Math.max(
                0,
                Math.floor(
                  (endedAt - new Date(answeredAt)) / 1000
                )
              )
            : 0,
        });
      }

      io.to(`employee:${recipientId}`).emit("call:ended", {
        from,
        callId,
      });
    } catch (error) {
      console.error("End call error:", error);
    }
  });

  socket.on("disconnect", () => {
    const id = String(socket.data.callUserId || "");
    const sockets = callUserSockets.get(id);

    if (sockets) {
      sockets.delete(socket.id);

      if (sockets.size === 0) {
        callUserSockets.delete(id);
      }
    }
  });
});

app.use(cors());
app.use(express.json({ limit: "18mb" }));

const PORT = process.env.PORT || 5000;

const API_DEFAULT_DEPARTMENTS = [
  "IT",
  "Developer",
  "Manager",
  "HR",
  "Marketing",
];

const departmentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
  },
  { timestamps: true, collection: "departments" }
);

const Department =
  mongoose.models.Department ||
  mongoose.model("Department", departmentSchema);

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// PASSWORD ENCRYPTION
const getPasswordKey = () => {
  const key = process.env.EMPLOYEE_PASSWORD_KEY;

  if (!key || !/^[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error(
      "EMPLOYEE_PASSWORD_KEY must be a 64-character hexadecimal key in backend/.env"
    );
  }

  return Buffer.from(key, "hex");
};

const encryptPassword = (password) => {
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getPasswordKey(),
    iv
  );

  let encrypted = cipher.update(password, "utf8", "hex");
  encrypted += cipher.final("hex");

  return {
    passwordEncrypted: encrypted,
    passwordIv: iv.toString("hex"),
    passwordAuthTag: cipher.getAuthTag().toString("hex"),
  };
};

const decryptPassword = (employee) => {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getPasswordKey(),
    Buffer.from(employee.passwordIv, "hex")
  );

  decipher.setAuthTag(
    Buffer.from(employee.passwordAuthTag, "hex")
  );

  let decrypted = decipher.update(
    employee.passwordEncrypted,
    "hex",
    "utf8"
  );

  decrypted += decipher.final("utf8");

  return decrypted;
};

// EMPLOYEE LOGIN
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required.",
      });
    }

    const employee = await Employee.findOne({
      email: {
        $regex: `^${escapeRegex(email)}$`,
        $options: "i",
      },
    }).select(
      "+passwordEncrypted +passwordIv +passwordAuthTag"
    );

    if (
      !employee ||
      !employee.passwordEncrypted ||
      !employee.passwordIv ||
      !employee.passwordAuthTag
    ) {
      return res.status(401).json({
        message:
          "Invalid email or password. Ask Admin to set a password first.",
      });
    }

    const savedPassword = Buffer.from(
      decryptPassword(employee),
      "utf8"
    );

    const suppliedPassword = Buffer.from(password, "utf8");

    const matches =
      savedPassword.length === suppliedPassword.length &&
      crypto.timingSafeEqual(savedPassword, suppliedPassword);

    if (!matches) {
      return res.status(401).json({
        message: "Invalid email or password.",
      });
    }

    return res.json({
      message: "Login successful",
      employee: {
        id: String(employee._id),
        name: employee.name,
        email: employee.email,
        department: employee.department,
      },
    });
  } catch (err) {
    console.error("Employee Login Error:", err);

    res.status(500).json({
      message: "Login service error. Please try again.",
    });
  }
});

// GET ALL EMPLOYEES
app.get("/api/employees", async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);

    const limit = Math.min(
      10000,
      Math.max(1, Number(req.query.limit) || 10)
    );

    const search = (req.query.search || "").trim();

    const filter = search
      ? {
          $or: [
            { name: { $regex: search, $options: "i" } },
            { email: { $regex: search, $options: "i" } },
            { department: { $regex: search, $options: "i" } },
            { phone: { $regex: search, $options: "i" } },
          ],
        }
      : {};

    const totalEmployees = await Employee.countDocuments(filter);
    const totalPages = Math.ceil(totalEmployees / limit);

    const currentPage =
      totalPages === 0 ? 1 : Math.min(page, totalPages);

    const employees = await Employee.find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .skip((currentPage - 1) * limit)
      .limit(limit)
      .lean();

    res.json({
      employees,
      totalEmployees,
      totalPages,
      currentPage,
      limit,
    });
  } catch (err) {
    console.error("Get Employees Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// GET EMPLOYEE PASSWORD
app.get("/api/employees/:id/password", async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id).select(
      "+passwordEncrypted +passwordIv +passwordAuthTag"
    );

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    if (
      !employee.passwordEncrypted ||
      !employee.passwordIv ||
      !employee.passwordAuthTag
    ) {
      return res.json({ password: "" });
    }

    res.json({
      password: decryptPassword(employee),
    });
  } catch (err) {
    console.error("Get Employee Password Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// EMPLOYEE STATISTICS
app.get("/api/employees/stats", async (req, res) => {
  try {
    const totalEmployees = await Employee.countDocuments();
    const departments = await Employee.distinct("department");

    const salaryResult = await Employee.aggregate([
      {
        $group: {
          _id: null,
          totalSalary: { $sum: "$salary" },
        },
      },
    ]);

    res.json({
      totalEmployees,
      totalDepartments: departments.length,
      totalSalary: salaryResult[0]?.totalSalary || 0,
    });
  } catch (err) {
    console.error("Statistics Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// ADD EMPLOYEE
app.post("/api/employees", async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      department,
      salary,
      password,
    } = req.body;

    if (
      !name ||
      !email ||
      !department ||
      salary === "" ||
      salary === null ||
      salary === undefined
    ) {
      return res.status(400).json({
        message: "All required fields are required",
      });
    }

    const employee = await Employee.create({
      name: name.trim(),
      email: email.trim(),
      phone: phone || "",
      department: department.trim(),
      salary: Number(salary),

      ...(typeof password === "string" && password.trim()
        ? encryptPassword(password.trim())
        : {}),
    });

    await Department.updateOne(
      { name: employee.department },
      { $setOnInsert: { name: employee.department } },
      { upsert: true }
    );

    res.status(201).json(employee);
  } catch (err) {
    console.error("Add Employee Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// UPDATE EMPLOYEE
app.put("/api/employees/:id", async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      department,
      salary,
      password,
    } = req.body;

    const updateData = {
      name,
      email,
      department,
      salary: Number(salary),
    };

    if (phone !== undefined) {
      updateData.phone = phone;
    }

    if (typeof password === "string" && password.trim()) {
      Object.assign(
        updateData,
        encryptPassword(password.trim())
      );
    }

    const employee = await Employee.findByIdAndUpdate(
      req.params.id,
      updateData,
      {
        new: true,
        runValidators: true,
      }
    );

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    if (employee.department) {
      await Department.updateOne(
        { name: employee.department },
        { $setOnInsert: { name: employee.department } },
        { upsert: true }
      );
    }

    res.json(employee);
  } catch (err) {
    console.error("Update Employee Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// DELETE EMPLOYEE
app.delete("/api/employees/:id", async (req, res) => {
  try {
    const employee = await Employee.findByIdAndDelete(
      req.params.id
    );

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    res.json({
      message: "Employee deleted successfully",
    });
  } catch (err) {
    console.error("Delete Employee Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});
// GET ALL DEPARTMENTS
app.get("/api/departments", async (req, res) => {
  try {
    const departments = await Department.find()
      .sort({ name: 1 })
      .lean();

    res.json(departments.map((dept) => dept.name));
  } catch (err) {
    console.error("Get Departments Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// ADD DEPARTMENT
app.post("/api/departments", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();

    if (!name) {
      return res.status(400).json({
        message: "Department name is required",
      });
    }

    const existing = await Department.findOne({
      name: {
        $regex: `^${escapeRegex(name)}$`,
        $options: "i",
      },
    });

    if (existing) {
      return res.status(400).json({
        message: "This department already exists",
      });
    }

    const department = await Department.create({ name });

    res.status(201).json(department);
  } catch (err) {
    console.error("Add Department Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// UPDATE / RENAME DEPARTMENT
app.put("/api/departments/:name", async (req, res) => {
  try {
    const oldName = req.params.name;
    const newName = String(req.body.name || "").trim();

    if (!newName) {
      return res.status(400).json({
        message: "Department name is required",
      });
    }

    const department = await Department.findOne({
      name: oldName,
    });

    if (!department) {
      return res.status(404).json({
        message: "Department not found",
      });
    }

    const duplicate = await Department.findOne({
      name: {
        $regex: `^${escapeRegex(newName)}$`,
        $options: "i",
      },
      _id: { $ne: department._id },
    });

    if (duplicate) {
      return res.status(400).json({
        message: "This department already exists",
      });
    }

    department.name = newName;
    await department.save();

    await Employee.updateMany(
      { department: oldName },
      { $set: { department: newName } }
    );

    res.json({
      message: "Department updated successfully",
      department,
    });
  } catch (err) {
    console.error("Update Department Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// DELETE DEPARTMENT ONLY WHEN ZERO EMPLOYEES
app.delete("/api/departments/:name", async (req, res) => {
  try {
    const name = req.params.name;
    const department = await Department.findOne({ name });

    if (!department) {
      return res.status(404).json({
        message: "Department not found",
      });
    }

    const assignedCount = await Employee.countDocuments({
      department: name,
    });

    if (assignedCount > 0) {
      return res.status(400).json({
        message: `Cannot delete this department. ${assignedCount} employee(s) are assigned to it.`,
      });
    }

    await Department.deleteOne({
      _id: department._id,
    });

    res.json({
      message: "Department deleted successfully",
    });
  } catch (err) {
    console.error("Delete Department Error:", err);

    res.status(500).json({
      message: err.message,
    });
  }
});

// ONLINE PRESENCE
const chatOnlineUsers = new Map();

app.post("/api/chat/presence", async (req, res) => {
  try {
    const userId = String(req.body.userId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const exists = await Employee.exists({ _id: userId });

    if (!exists) {
      return res.status(404).json({
        message: "Employee not found.",
      });
    }

    chatOnlineUsers.set(userId, Date.now());

    return res.json({ online: true });
  } catch (err) {
    console.error("Chat Presence Error:", err);

    return res.status(500).json({
      message: "Unable to update online status.",
    });
  }
});

app.get("/api/chat/online-users", async (req, res) => {
  try {
    const now = Date.now();
    const onlineUsers = [];

    for (const [id, lastSeen] of chatOnlineUsers.entries()) {
      if (now - lastSeen <= 45000) {
        onlineUsers.push(id);
      } else {
        chatOnlineUsers.delete(id);
      }
    }

    return res.json({ onlineUsers });
  } catch (err) {
    console.error("Get Online Users Error:", err);

    return res.status(500).json({
      message: "Unable to load online users.",
    });
  }
});

// GET CALL HISTORY FOR SIGNED-IN EMPLOYEE
app.get("/api/chat/calls", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const exists = await Employee.exists({ _id: userId });

    if (!exists) {
      return res.status(404).json({
        message: "Employee not found.",
      });
    }

    const calls = await CallLog.find({
      $or: [
        { callerId: userId },
        { recipientId: userId },
      ],
    })
      .sort({ startedAt: -1, createdAt: -1 })
      .limit(200)
      .lean();

    return res.json({ calls });
  } catch (err) {
    console.error("Get Call History Error:", err);

    return res.status(500).json({
      message: "Unable to load call history.",
    });
  }
});

// INTERNAL EMPLOYEE CHAT
const chatMessageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    text: {
      type: String,
      default: "",
      trim: true,
      maxlength: 5000,
    },
    attachment: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    readAt: {
      type: Date,
      default: null,
      index: true,
    },
    dismissedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Employee",
      },
    ],
  },
  { timestamps: true, collection: "chatmessages" }
);

const ChatMessage =
  mongoose.models.ChatMessage ||
  mongoose.model("ChatMessage", chatMessageSchema);

// UNIFIED USER-WISE NOTIFICATIONS
// Only unread messages and missed calls appear.
app.get("/api/chat/notifications", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const exists = await Employee.exists({ _id: userId });

    if (!exists) {
      return res.status(404).json({
        message: "Employee not found.",
      });
    }

    const [messages, calls] = await Promise.all([
      ChatMessage.find({
        recipientId: userId,
        readAt: null,
        dismissedBy: { $ne: userId },
      })
        .sort({ createdAt: -1, _id: -1 })
        .limit(100)
        .populate("senderId", "name fullName employeeName email")
        .lean(),

      CallLog.find({
        status: "missed",
        $or: [
          {
            callerId: userId,
            callerReadAt: null,
            callerClearedAt: null,
          },
          {
            recipientId: userId,
            recipientReadAt: null,
            recipientClearedAt: null,
          },
        ],
      })
        .sort({ startedAt: -1, createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    const messageItems = messages.map((message) => ({
      id: `message:${message._id}`,
      type: "message",
      recordId: String(message._id),
      fromUserId: String(
        message.senderId?._id || message.senderId
      ),
      fromName:
        message.senderId?.name ||
        message.senderId?.fullName ||
        message.senderId?.employeeName ||
        message.senderId?.email ||
        "Employee",
      text:
        message.text ||
        (message.attachment?.name
          ? `Attachment: ${message.attachment.name}`
          : "New attachment"),
      createdAt: message.createdAt,
      isRead: Boolean(message.readAt),
    }));

    const callItems = calls.map((call) => {
      const isCaller = String(call.callerId) === userId;

      return {
        id: `call:${call.callId}`,
        type: "call",
        recordId: String(call.callId),
        callerId: String(call.callerId),
        recipientId: String(call.recipientId),
        callerName: call.callerName || "Employee",
        recipientName: call.recipientName || "Employee",
        kind: call.kind,
        status: call.status,
        createdAt: call.startedAt || call.createdAt,
        isRead: Boolean(
          isCaller ? call.callerReadAt : call.recipientReadAt
        ),
      };
    });

    const notifications = [...messageItems, ...callItems]
      .sort(
        (a, b) =>
          new Date(b.createdAt || 0) -
          new Date(a.createdAt || 0)
      )
      .slice(0, 150);

    return res.json({
      notifications,
      unreadCount: notifications.filter(
        (item) => !item.isRead
      ).length,
    });
  } catch (err) {
    console.error("Get Chat Notifications Error:", err);

    return res.status(500).json({
      message: "Unable to load notifications.",
    });
  }
});

// MARK ONE NOTIFICATION AS READ
app.patch("/api/chat/notifications/read", async (req, res) => {
  try {
    const userId = String(req.body.userId || "");
    const type = String(req.body.type || "");
    const recordId = String(req.body.recordId || "");

    if (
      !mongoose.Types.ObjectId.isValid(userId) ||
      !recordId ||
      !["message", "call"].includes(type)
    ) {
      return res.status(400).json({
        message: "Valid userId, type and recordId are required.",
      });
    }

    const now = new Date();

    if (type === "message") {
      if (!mongoose.Types.ObjectId.isValid(recordId)) {
        return res.status(400).json({
          message: "Invalid message id.",
        });
      }

      await ChatMessage.updateOne(
        {
          _id: recordId,
          recipientId: userId,
          readAt: null,
        },
        {
          $set: { readAt: now },
        }
      );
    } else {
      const call = await CallLog.findOne({
        callId: recordId,
        $or: [
          { callerId: userId },
          { recipientId: userId },
        ],
      })
        .select("callerId")
        .lean();

      if (call) {
        const field =
          String(call.callerId) === userId
            ? "callerReadAt"
            : "recipientReadAt";

        await CallLog.updateOne(
          { callId: recordId },
          { $set: { [field]: now } }
        );
      }
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("Mark Notification Read Error:", err);

    return res.status(500).json({
      message: "Unable to mark notification as read.",
    });
  }
});

// MARK ALL NOTIFICATIONS AS READ
app.patch("/api/chat/notifications/read-all", async (req, res) => {
  try {
    const userId = String(req.body.userId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const now = new Date();

    await Promise.all([
      ChatMessage.updateMany(
        {
          recipientId: userId,
          readAt: null,
        },
        {
          $set: { readAt: now },
        }
      ),

      CallLog.updateMany(
        {
          status: "missed",
          callerId: userId,
          callerReadAt: null,
        },
        {
          $set: { callerReadAt: now },
        }
      ),

      CallLog.updateMany(
        {
          status: "missed",
          recipientId: userId,
          recipientReadAt: null,
        },
        {
          $set: { recipientReadAt: now },
        }
      ),
    ]);

    return res.json({ success: true });
  } catch (err) {
    console.error("Mark All Notifications Read Error:", err);

    return res.status(500).json({
      message: "Unable to mark notifications as read.",
    });
  }
});

// CLEAR ONE NOTIFICATION OR ALL
app.delete("/api/chat/notifications/clear", async (req, res) => {
  try {
    const userId = String(req.body.userId || "");
    const type = String(req.body.type || "");
    const recordId = String(req.body.recordId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const now = new Date();

    if (!recordId || type === "all") {
      await Promise.all([
        ChatMessage.updateMany(
          {
            recipientId: userId,
            readAt: null,
          },
          {
            $addToSet: { dismissedBy: userId },
          }
        ),

        CallLog.updateMany(
          {
            status: "missed",
            callerId: userId,
            callerClearedAt: null,
          },
          {
            $set: { callerClearedAt: now },
          }
        ),

        CallLog.updateMany(
          {
            status: "missed",
            recipientId: userId,
            recipientClearedAt: null,
          },
          {
            $set: { recipientClearedAt: now },
          }
        ),
      ]);
    } else if (type === "message") {
      if (!mongoose.Types.ObjectId.isValid(recordId)) {
        return res.status(400).json({
          message: "Invalid message id.",
        });
      }

      await ChatMessage.updateOne(
        {
          _id: recordId,
          recipientId: userId,
        },
        {
          $addToSet: { dismissedBy: userId },
        }
      );
    } else if (type === "call") {
      const call = await CallLog.findOne({
        callId: recordId,
        status: "missed",
        $or: [
          { callerId: userId },
          { recipientId: userId },
        ],
      })
        .select("callerId")
        .lean();

      if (call) {
        const field =
          String(call.callerId) === userId
            ? "callerClearedAt"
            : "recipientClearedAt";

        await CallLog.updateOne(
          { callId: recordId },
          { $set: { [field]: now } }
        );
      }
    } else {
      return res.status(400).json({
        message: "A valid notification type is required.",
      });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("Clear Notifications Error:", err);

    return res.status(500).json({
      message: "Unable to clear notifications.",
    });
  }
});
// GET UNREAD MESSAGE COUNTS BY SENDER
app.get("/api/chat/unread-counts", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "A valid userId is required.",
      });
    }

    const counts = await ChatMessage.aggregate([
      {
        $match: {
          recipientId: new mongoose.Types.ObjectId(userId),
          readAt: null,
        },
      },
      {
        $group: {
          _id: "$senderId",
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadCounts = {};

    counts.forEach((item) => {
      unreadCounts[String(item._id)] = item.count;
    });

    return res.json({ unreadCounts });
  } catch (err) {
    console.error("Get Unread Chat Counts Error:", err);

    return res.status(500).json({
      message: "Unable to load unread message counts.",
    });
  }
});

// GET CHAT MESSAGES
// Opening a conversation marks incoming messages as seen.
app.get("/api/chat/messages", async (req, res) => {
  try {
    const { userId, withUserId } = req.query;

    if (
      !mongoose.Types.ObjectId.isValid(String(userId || "")) ||
      !mongoose.Types.ObjectId.isValid(String(withUserId || ""))
    ) {
      return res.status(400).json({
        message: "Valid userId and withUserId are required.",
      });
    }

    await ChatMessage.updateMany(
      {
        senderId: withUserId,
        recipientId: userId,
        readAt: null,
      },
      {
        $set: { readAt: new Date() },
      }
    );

    const messages = await ChatMessage.find({
      $or: [
        {
          senderId: userId,
          recipientId: withUserId,
        },
        {
          senderId: withUserId,
          recipientId: userId,
        },
      ],
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    return res.json({ messages });
  } catch (err) {
    console.error("Get Chat Messages Error:", err);

    return res.status(500).json({
      message: "Unable to load chat messages.",
    });
  }
});

// SEND CHAT MESSAGE OR ATTACHMENT
app.post("/api/chat/messages", async (req, res) => {
  try {
    const senderId = String(req.body.senderId || "");
    const recipientId = String(req.body.recipientId || "");
    const text = String(req.body.text || "").trim();
    const attachment = req.body.attachment || null;

    if (
      !mongoose.Types.ObjectId.isValid(senderId) ||
      !mongoose.Types.ObjectId.isValid(recipientId)
    ) {
      return res.status(400).json({
        message: "Valid senderId and recipientId are required.",
      });
    }

    if (senderId === recipientId) {
      return res.status(400).json({
        message: "You cannot send a message to yourself.",
      });
    }

    if (!text && !attachment) {
      return res.status(400).json({
        message: "Write a message or attach a file.",
      });
    }

    if (attachment) {
      if (
        typeof attachment !== "object" ||
        typeof attachment.name !== "string" ||
        typeof attachment.data !== "string" ||
        !(
          attachment.data.startsWith("data:") ||
          (
            attachment.type === "application/x-chat-drive-link" &&
            /^https:\/\/(drive\.google\.com|docs\.google\.com)\//i.test(
              attachment.data
            )
          )
        )
      ) {
        return res.status(400).json({
          message: "Invalid attachment.",
        });
      }

      if (
        attachment.type !== "application/x-chat-drive-link" &&
        attachment.data.length > 14 * 1024 * 1024
      ) {
        return res.status(413).json({
          message:
            "Attachment is too large. Maximum file size is 10 MB.",
        });
      }
    }

    if (text.length > 5000) {
      return res.status(400).json({
        message: "Message must be 5000 characters or fewer.",
      });
    }

    const [sender, recipient] = await Promise.all([
      Employee.findById(senderId).select("_id"),
      Employee.findById(recipientId).select("_id"),
    ]);

    if (!sender || !recipient) {
      return res.status(404).json({
        message: "Sender or recipient employee was not found.",
      });
    }

    const message = await ChatMessage.create({
      senderId,
      recipientId,
      text,
      attachment,
      readAt: null,
    });

    return res.status(201).json({
      message: "Message sent successfully.",
      chatMessage: message,
    });
  } catch (err) {
    console.error("Send Chat Message Error:", err);

    return res.status(500).json({
      message: "Unable to send message.",
    });
  }
});

// HEALTH CHECK
app.get("/", (req, res) => {
  res.json({
    message: "Employee Management API is running",
    database:
      mongoose.connection.readyState === 1
        ? "Connected"
        : "Disconnected",
  });
});

// CONNECT DATABASE AND START SERVER
const startServer = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing in backend/.env");
    }

    getPasswordKey();

    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB Connected Successfully");
    console.log("Database:", mongoose.connection.name);
    console.log("Employee Collection:", Employee.collection.name);
    console.log("Department Collection:", Department.collection.name);

    const employeeDepartments =
      await Employee.distinct("department");

    const allDepartmentNames = [
      ...API_DEFAULT_DEPARTMENTS,
      ...employeeDepartments.filter(Boolean),
    ];

    for (const name of allDepartmentNames) {
      await Department.updateOne(
        { name },
        { $setOnInsert: { name } },
        { upsert: true }
      );
    }

    console.log("Departments initialized successfully");

    httpServer.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log("Voice/video calling signaling is ready");
    });
  } catch (err) {
    console.error("Server / MongoDB Startup Error:", err);
    process.exit(1);
  }
};

startServer();