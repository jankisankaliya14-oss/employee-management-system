
import React, { useEffect, useMemo, useState, useRef } from "react";
import { io } from "socket.io-client";
import "./App.css";

const initialDepartments = ["IT", "Developer", "Manager", "HR", "Marketing"];

const departmentColors = {
  IT: "#fbbf24",
  Developer: "#0ea5e9",
  Manager: "#84cc16",
  HR: "#a855f7",
  Marketing: "#ec4899",
};

const initialEmployees = [
];

// Resolve the backend address from an optional runtime setting first.
// This avoids sending requests to the visitor's own localhost when the app
// is opened from another computer on the same network.
const getApiBase = () => {
  if (typeof window === "undefined") return "http://localhost:5000/api";

  const runtimeBase = String(window.__ELITE_HR_API_BASE__ || "").trim();
  let savedBase = "";
  try {
    savedBase = String(window.localStorage.getItem("eliteHrApiBaseUrl") || "").trim();
  } catch (_) {}

  const configuredBase = runtimeBase || savedBase;
  if (configuredBase) return configuredBase.replace(/\/+$/, "");

  const protocol = window.location.protocol === "https:" ? "https:" : "http:";
  const hostname = window.location.hostname || "localhost";
  return `${protocol}//${hostname}:5000/api`;
};

const API_BASE = getApiBase();

const normalizeEmployee = (employee) => ({
  ...employee,
  id: String(employee?._id || employee?.id || ""),
});

// Keep each signed-in employee's table layout separate on this browser.
const employeeLayoutStorageKey = (kind, email) =>
  `eliteEmployeeLayout:${kind}:${encodeURIComponent(
    String(email || "").trim().toLowerCase()
  )}`;

const emptyForm = {
  name: "",
  email: "",
  department: "",
  salary: "",
  password: "",
};

const normalizeSearch = (value) =>
  String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Treat equivalent department labels (for example Manager / Management)
// as the same department, and ignore case and accidental extra spaces.
const normalizeDepartmentKey = (value) => {
  const key = normalizeSearch(value);
  if (key === "manager" || key === "management") return "manager";
  return key;
};

const getEmployeeDepartmentLabel = (employee) =>
  String(employee?.department ?? "").trim() || "Unassigned";

const sortRows = (rows, key, direction) => {
  return [...rows].sort((a, b) => {
    const valueA = a[key];
    const valueB = b[key];
    let result;

    if (key === "salary" || key === "count") {
      result = Number(valueA || 0) - Number(valueB || 0);
    } else {
      result = String(valueA || "").localeCompare(
        String(valueB || ""),
        undefined,
        { sensitivity: "base" }
      );
    }

    return direction === "asc" ? result : -result;
  });
};

function App() {
  const [departments, setDepartments] = useState(initialDepartments);

  const [departmentModal, setDepartmentModal] = useState(false);
  const [departmentEditing, setDepartmentEditing] = useState(null);
  const [departmentName, setDepartmentName] = useState("");
  const [departmentDeleteTarget, setDepartmentDeleteTarget] = useState(null);
  const [departmentSearch, setDepartmentSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [departmentPage, setDepartmentPage] = useState(1);
  const [departmentPageSize, setDepartmentPageSize] = useState(6);

  const [employees, setEmployees] = useState(initialEmployees);
  const [employeesBaseOrder, setEmployeesBaseOrder] = useState(initialEmployees);
  const [employeesLoaded, setEmployeesLoaded] = useState(false);

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [search, setSearch] = useState("");
  const [filterDept, setFilterDept] = useState("All");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Keep Employee List sorting separate for each pagination page.
  const [employeePageSortSettings, setEmployeePageSortSettings] = useState({});
  const [activeMenu, setActiveMenu] = useState("Dashboard");
  // Header session indicator for the Login / Logout controls.
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loggedInEmployee, setLoggedInEmployee] = useState(null);
  const currentLayoutUserEmail = String(loggedInEmployee?.email || "")
    .trim()
    .toLowerCase();
  const [showLoginPage, setShowLoginPage] = useState(true);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberLogin, setRememberLogin] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  // Drag-and-drop ordering for employee records in the Employees table.
  const [draggedEmployeeId, setDraggedEmployeeId] = useState(null);
  const draggedEmployeeIdRef = useRef(null);
  // Reorder the four Employee List data columns without changing other screens.
  const [employeeListColumnOrder, setEmployeeListColumnOrder] = useState([
    "name", "email", "department", "salary",
  ]);
  const [draggedEmployeeListColumn, setDraggedEmployeeListColumn] = useState(null);
  const [employeeColumnLabels, setEmployeeColumnLabels] = useState({
    name: "EMPLOYEE NAME", email: "EMAIL ADDRESS", department: "DEPARTMENT", salary: "SALARY",
  });
  const [deletedEmployeeColumns, setDeletedEmployeeColumns] = useState([]);
  const [employeeColumnMenu, setEmployeeColumnMenu] = useState(null);
  const [showRestoreColumns, setShowRestoreColumns] = useState(false);
  const [selectedRestoreColumns, setSelectedRestoreColumns] = useState([]);

  // Chat page: messages are stored on the shared API so different signed-in
  // employees/devices can exchange messages. The backend must expose the
  // GET/POST /chat/messages endpoints described in the companion server file.
  const [chatSearch, setChatSearch] = useState("");
  const [showChatContactInfo, setShowChatContactInfo] = useState(false);
  const [chatMessageSearch, setChatMessageSearch] = useState("");
  const [chatMessageSearchOpen, setChatMessageSearchOpen] = useState(false);
  const [chatMessageSearchType, setChatMessageSearchType] = useState("all");
  const [activeChatId, setActiveChatId] = useState(null);
  const [chatDraft, setChatDraft] = useState("");
  const [chatAttachment, setChatAttachment] = useState(null);
  const chatImageInputRef = useRef(null);
  const chatDocumentInputRef = useRef(null);
  const chatMessagesEndRef = useRef(null);
  const chatMessagesScrollRef = useRef(null);
  const lastAutoScrolledMessageRef = useRef("");
  // Start each newly opened conversation at the newest message. After that,
  // only follow new messages while the user is already at the bottom.
  const chatIsNearBottomRef = useRef(true);
  const chatNeedsInitialBottomRef = useRef(true);
  const chatForceBottomRef = useRef(false);
  const chatUserScrolledUpRef = useRef(false);
  const chatProgrammaticScrollRef = useRef(false);
  const chatSendingRef = useRef(false);
  // Voice-message recording state for the chat composer.
  const [isVoiceRecording, setIsVoiceRecording] = useState(false);
  const voiceRecorderRef = useRef(null);
  const voiceStreamRef = useRef(null);
  const voiceChunksRef = useRef([]);
  const [chatAttachmentMenuOpen, setChatAttachmentMenuOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState({});
  const [chatUnreadCounts, setChatUnreadCounts] = useState({});
  const [chatOnlineUsers, setChatOnlineUsers] = useState([]);
  const [chatError, setChatError] = useState("");
  // WebRTC voice/video calling state. Signaling is relayed by Socket.IO;
  // media travels peer-to-peer between the two browsers.
  const [callState, setCallState] = useState("idle");
  const [incomingCall, setIncomingCall] = useState(null);
  const [activeCall, setActiveCall] = useState(null);
  const [callKind, setCallKind] = useState("audio");
  const [callMuted, setCallMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [callError, setCallError] = useState("");
  const [callLogs, setCallLogs] = useState([]);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationItems, setNotificationItems] = useState([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const callSocketRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pendingIceRef = useRef([]);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const callStateRef = useRef("idle");
  const incomingCallRef = useRef(null);
  const activeCallRef = useRef(null);
  useEffect(() => { callStateRef.current = callState; }, [callState]);
  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);
  useEffect(() => { activeCallRef.current = activeCall; }, [activeCall]);
  // Always resolve the signed-in account to the same canonical employee ID
  // used in the employee directory. Some login APIs return only email/name.
  const signedInEmail = String(loggedInEmployee?.email || loginEmail || "")
    .trim()
    .toLowerCase();
  const signedInEmployeeRecord = employees.find(
    (person) => String(person.email || "").trim().toLowerCase() === signedInEmail
  );
  // Chat must use the same MongoDB employee ID on BOTH accounts.
  // Do not fall back to email: that would create a different conversation key.
  const currentChatUserId = String(
    signedInEmployeeRecord?._id ||
    signedInEmployeeRecord?.id ||
    loggedInEmployee?._id ||
    loggedInEmployee?.id ||
    loggedInEmployee?.employeeId ||
    ""
  ).trim();
  const demoChatAgents = [
    { id: "demo-anya", name: "Anya Tomlinson", department: "HR" },
    { id: "demo-mary", name: "Mary Monde", department: "Developer" },
    { id: "demo-robert", name: "Robert Owen", department: "IT" },
    { id: "demo-thomas", name: "Thomas Jones", department: "Manager" },
    { id: "demo-rick", name: "Rick Atkinson", department: "Marketing" },
    { id: "demo-jennifer", name: "Jennifer Cooper", department: "HR" },
    { id: "demo-matthew", name: "Matthew Smith", department: "IT" },
  ];
  const chatAgents = (employees.length ? employees : demoChatAgents).map((person, index) => ({
    id: String(person.id || person._id || `agent-${index}`),
    name: person.name || person.fullName || person.employeeName || person.email || `Employee ${index + 1}`,
    department: person.department || "Team Member",
    email: person.email || "",
    phone: person.phone || person.mobile || person.phoneNumber || person.contact || "",
    mobile: person.mobile || "",
    phoneNumber: person.phoneNumber || "",
    address: person.address || person.fullAddress || "",
    designation: person.designation || person.position || person.jobTitle || "",
    employeeCode: person.employeeCode || person.empId || person.employeeId || "",
    joiningDate: person.joiningDate || person.dateOfJoining || "",
    status: person.status || (person.isActive === false ? "Inactive" : "Active"),
  })).filter((person) => person.id !== currentChatUserId && person.email !== loggedInEmployee?.email);
  const filteredChatAgents = chatAgents.filter((agent) =>
    agent.name.toLowerCase().includes(chatSearch.toLowerCase())
  );
  const activeChatAgent = chatAgents.find((agent) => agent.id === activeChatId) || null;
  const chatConversationKey = activeChatAgent
    ? [currentChatUserId, activeChatAgent.id].sort().join("::")
    : "";
  const currentChatMessages = chatConversationKey ? (chatMessages[chatConversationKey] || []) : [];
  const currentChatCallLogs = callLogs.filter((call) =>
    [String(call.callerId), String(call.recipientId)].includes(String(currentChatUserId)) &&
    [String(call.callerId), String(call.recipientId)].includes(String(activeChatAgent?.id || ""))
  );
  const chatTimelineItems = [
    ...currentChatMessages.map((message) => ({ ...message, timelineType: "message", sortAt: message.createdAt || message.time || "" })),
    ...currentChatCallLogs.map((call) => ({
      ...call,
      id: `call-${call._id || call.callId}`,
      timelineType: "call",
      from: String(call.callerId) === String(currentChatUserId) ? "me" : "them",
      sortAt: call.startedAt || call.createdAt || "",
    })),
  ].sort((a, b) => new Date(a.sortAt || 0) - new Date(b.sortAt || 0));
  const normalizedChatMessageSearch = normalizeSearch(chatMessageSearch);
  const filteredChatTimelineItems = chatTimelineItems.filter((item) => {
    if (item.timelineType === "call") {
      if (chatMessageSearchType !== "all") return false;
      return !normalizedChatMessageSearch || normalizeSearch(`${item.kind || ""} ${item.status || ""}`).includes(normalizedChatMessageSearch);
    }
    const attachment = item.attachment || {};
    const isImage = Boolean(attachment.type?.startsWith("image/"));
    const isFile = Boolean(attachment.type && !isImage && attachment.type !== "application/x-chat-map" && attachment.type !== "application/x-chat-drive-link");
    if (chatMessageSearchType === "message" && !String(item.text || "").trim()) return false;
    if (chatMessageSearchType === "image" && !isImage) return false;
    if (chatMessageSearchType === "file" && !isFile) return false;
    if (!normalizedChatMessageSearch) return true;
    const searchable = chatMessageSearchType === "message"
      ? [item.text]
      : chatMessageSearchType === "image"
        ? [attachment.name, attachment.type, "image photo picture"]
        : chatMessageSearchType === "file"
          ? [attachment.name, attachment.type, "file document attachment"]
          : [item.text, attachment.name, attachment.type, isImage ? "image photo picture" : "", isFile ? "file document attachment" : "", attachment.type === "application/x-chat-map" ? "map location" : "", attachment.type === "application/x-chat-drive-link" ? "drive link" : ""];
    return normalizeSearch(searchable.filter(Boolean).join(" ")).includes(normalizedChatMessageSearch);
  });
  // A newly opened chat always starts at the very bottom. Once the user scrolls
  // upward, polling/new messages must not pull the view back down. Scrolling is
  // instant for programmatic positioning so it cannot be mistaken for a manual scroll.
  useEffect(() => {
    chatNeedsInitialBottomRef.current = true;
    chatIsNearBottomRef.current = true;
    chatUserScrolledUpRef.current = false;
    chatForceBottomRef.current = false;
    lastAutoScrolledMessageRef.current = "";
    setChatMessageSearch("");
    setChatMessageSearchOpen(false);
  }, [chatConversationKey]);

  useEffect(() => {
    const latest = currentChatMessages[currentChatMessages.length - 1];
    const latestId = String(latest?.id || latest?._id || "");
    const scrollKey = `${chatConversationKey || ""}:${latestId}`;
    if (!chatConversationKey || !latestId || lastAutoScrolledMessageRef.current === scrollKey) return;

    const shouldFollow = chatNeedsInitialBottomRef.current || chatForceBottomRef.current ||
      (!chatUserScrolledUpRef.current && chatIsNearBottomRef.current);
    if (!shouldFollow) {
      lastAutoScrolledMessageRef.current = scrollKey;
      return;
    }

    let frameOne = 0;
    let frameTwo = 0;
    frameOne = requestAnimationFrame(() => {
      frameTwo = requestAnimationFrame(() => {
        const container = chatMessagesScrollRef.current;
        if (container) {
          chatProgrammaticScrollRef.current = true;
          container.scrollTop = container.scrollHeight;
          chatIsNearBottomRef.current = true;
          chatUserScrolledUpRef.current = false;
          // Release after the browser has dispatched the resulting scroll event.
          requestAnimationFrame(() => { chatProgrammaticScrollRef.current = false; });
          lastAutoScrolledMessageRef.current = scrollKey;
          chatNeedsInitialBottomRef.current = false;
          chatForceBottomRef.current = false;
        }
      });
    });
    return () => {
      cancelAnimationFrame(frameOne);
      cancelAnimationFrame(frameTwo);
    };
  }, [chatConversationKey, currentChatMessages]);

  const loadChatUnreadCounts = async () => {
    if (!currentChatUserId) return;
    try {
      const response = await fetch(`${API_BASE}/chat/unread-counts?userId=${encodeURIComponent(currentChatUserId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not load unread counts.");
      setChatUnreadCounts(result.unreadCounts || {});
    } catch (error) {
      console.error("Unread message count error:", error);
    }
  };

  const loadCallHistory = async () => {
    if (!currentChatUserId) return;
    try {
      const response = await fetch(`${API_BASE}/chat/calls?userId=${encodeURIComponent(currentChatUserId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not load call history.");
      setCallLogs(Array.isArray(result.calls) ? result.calls : []);
    } catch (error) {
      console.error("Call history error:", error);
    }
  };

  const loadNotificationFeed = async () => {
    if (!currentChatUserId) return;
    try {
      const response = await fetch(`${API_BASE}/chat/notifications?userId=${encodeURIComponent(currentChatUserId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not load notifications.");
      setNotificationItems(Array.isArray(result.notifications) ? result.notifications : []);
      setUnreadNotificationCount(Number(result.unreadCount || 0));
    } catch (error) {
      console.error("Notification feed error:", error);
    }
  };

  const markAllNotificationsRead = async () => {
    if (!currentChatUserId) return;
    try {
      const response = await fetch(`${API_BASE}/chat/notifications/read-all`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentChatUserId }),
      });
      if (!response.ok) throw new Error("Could not mark notifications as read.");
      await loadNotificationFeed();
      await loadChatUnreadCounts();
    } catch (error) { console.error("Mark all notifications read error:", error); }
  };

  const clearNotification = async (item = null) => {
    if (!currentChatUserId) return;
    try {
      const response = await fetch(`${API_BASE}/chat/notifications/clear`, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentChatUserId, type: item?.type || "all", recordId: item?.recordId || "" }),
      });
      if (!response.ok) throw new Error("Could not clear notification.");
      await loadNotificationFeed();
    } catch (error) { console.error("Clear notification error:", error); }
  };

  const openNotificationItem = async (item) => {
    if (!item || !currentChatUserId) return;
    try {
      await fetch(`${API_BASE}/chat/notifications/read`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentChatUserId, type: item.type, recordId: item.recordId }),
      });
      if (item.type === "message") {
        setActiveChatId(String(item.fromUserId));
        setActiveMenu("Chat");
      } else {
        const otherUserId = String(item.callerId) === String(currentChatUserId) ? String(item.recipientId) : String(item.callerId);
        setActiveChatId(otherUserId);
        setActiveMenu("Chat");
      }
      await Promise.all([loadNotificationFeed(), loadCallHistory(), loadChatUnreadCounts()]);
      setNotificationOpen(false);
    } catch (error) {
      console.error("Open notification error:", error);
    }
  };

  const loadChatMessages = async (agent = activeChatAgent) => {
    if (!currentChatUserId || !agent?.id) return;
    try {
      const params = new URLSearchParams({
        userId: currentChatUserId,
        withUserId: String(agent.id),
      });
      const response = await fetch(`${API_BASE}/chat/messages?${params.toString()}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Could not load chat messages.");
      const list = Array.isArray(result) ? result : (result.messages || result.data?.messages || []);
      const normalized = list.map((item) => ({
        id: String(item._id || item.id || `${item.createdAt || ""}-${item.text || ""}`),
        text: item.text || item.message || "",
        attachment: item.attachment || null,
        readAt: item.readAt || null,
        createdAt: item.createdAt || null,
        from: String(item.senderId || item.from || "") === currentChatUserId ? "me" : "them",
        time: item.createdAt ? new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : (item.time || ""),
      }));
      setChatMessages((previous) => ({ ...previous, [[currentChatUserId, agent.id].sort().join("::")]: normalized }));
      // Refresh the badge after the server marks this open conversation as read.
      await loadChatUnreadCounts();
      setChatError("");
    } catch (error) {
      setChatError(`${error.message || "Chat server connection failed."} Check that the backend has app.use("/api/chat", chatRoutes) and is running on port 5000.`);
    }
  };

  // Keep the page itself fixed while Chat is open. Only the message list
  // (and the separate employee list) can scroll; the composer stays in place.
  useEffect(() => {
    if (activeMenu !== "Chat") return undefined;
    const contentArea = document.querySelector(".content-area");
    if (!contentArea) return undefined;
    const previous = {
      overflow: contentArea.style.overflow,
      overflowY: contentArea.style.overflowY,
      minHeight: contentArea.style.minHeight,
      display: contentArea.style.display,
      flexDirection: contentArea.style.flexDirection,
    };
    contentArea.style.overflow = "hidden";
    contentArea.style.overflowY = "hidden";
    contentArea.style.minHeight = "0";
    contentArea.style.display = "flex";
    contentArea.style.flexDirection = "column";
    return () => {
      contentArea.style.overflow = previous.overflow;
      contentArea.style.overflowY = previous.overflowY;
      contentArea.style.minHeight = previous.minHeight;
      contentArea.style.display = previous.display;
      contentArea.style.flexDirection = previous.flexDirection;
    };
  }, [activeMenu]);

  useEffect(() => {
    if (!currentChatUserId || activeMenu !== "Chat") return undefined;
    loadChatUnreadCounts();
    const timer = window.setInterval(loadChatUnreadCounts, 2500);
    return () => window.clearInterval(timer);
  }, [currentChatUserId, activeMenu]);

  useEffect(() => {
    if (!currentChatUserId) return undefined;
    loadCallHistory();
    const timer = window.setInterval(loadCallHistory, 4000);
    return () => window.clearInterval(timer);
  }, [currentChatUserId]);


  useEffect(() => {
    if (!currentChatUserId) {
      setNotificationItems([]);
      setUnreadNotificationCount(0);
      return undefined;
    }
    loadNotificationFeed();
    const timer = window.setInterval(loadNotificationFeed, 4000);
    return () => window.clearInterval(timer);
  }, [currentChatUserId]);

  // Keep this signed-in employee online while the app tab is active.
  useEffect(() => {
    if (!currentChatUserId) return undefined;
    const heartbeat = () => fetch(`${API_BASE}/chat/presence`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: currentChatUserId }),
    }).catch((error) => console.error("Presence heartbeat error:", error));
    const refreshOnlineUsers = () => fetch(`${API_BASE}/chat/online-users`)
      .then((response) => response.json())
      .then((result) => setChatOnlineUsers(result.onlineUsers || []))
      .catch((error) => console.error("Online users error:", error));
    heartbeat();
    refreshOnlineUsers();
    const heartbeatTimer = window.setInterval(heartbeat, 15000);
    const onlineTimer = window.setInterval(refreshOnlineUsers, 5000);
    return () => { window.clearInterval(heartbeatTimer); window.clearInterval(onlineTimer); };
  }, [currentChatUserId]);

  useEffect(() => {
    if (!activeChatAgent || !currentChatUserId) return undefined;
    loadChatMessages(activeChatAgent);
    const timer = window.setInterval(() => loadChatMessages(activeChatAgent), 2000);
    return () => window.clearInterval(timer);
  }, [activeChatId, currentChatUserId]);

  // Real-time call signaling. Install socket.io-client in the React project.
  useEffect(() => {
    if (!currentChatUserId) return undefined;
    const socket = io("http://localhost:5000", { transports: ["websocket", "polling"] });
    callSocketRef.current = socket;
    socket.on("connect", () => socket.emit("call:register", { userId: String(currentChatUserId) }));
    socket.on("call:registered", () => {});
    socket.on("call:started", ({ callId }) => {
      setActiveCall((previous) => previous ? { ...previous, callId } : previous);
      loadCallHistory();
    });
    socket.on("call:incoming", (payload) => {
      loadCallHistory();
      if (callStateRef.current !== "idle") {
        socket.emit("call:reject", { to: payload.from, callId: payload.callId, reason: "busy" });
        return;
      }
      setIncomingCall(payload);
      setCallState("ringing");
      setCallError("");
    });
    socket.on("call:accepted", async ({ answer }) => {
      try {
        if (peerConnectionRef.current && answer) {
          await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(answer));
          for (const candidate of pendingIceRef.current.splice(0)) {
            await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate));
          }
          setCallState("connected");
        }
      } catch (error) { setCallError(error.message || "Could not connect the call."); }
    });
    socket.on("call:ice", async ({ candidate }) => {
      try {
        const pc = peerConnectionRef.current;
        if (pc && pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(candidate));
        else pendingIceRef.current.push(candidate);
      } catch (error) { console.warn("ICE candidate error:", error); }
    });
    socket.on("call:rejected", ({ reason }) => {
      loadCallHistory();
      setCallError(reason === "busy" ? "The employee is busy." : "The call was declined.");
      endCall(false);
    });
    socket.on("call:ended", () => { loadCallHistory(); endCall(false); });
    socket.on("call:missed", () => {
      loadCallHistory();
      setCallError("Missed call. The other employee did not answer.");
      endCall(false);
    });
    socket.on("call:unavailable", () => {
      loadCallHistory();
      setCallError("This employee is offline or not connected to calling.");
      endCall(false);
    });
    socket.on("call:error", ({ message }) => setCallError(message || "Call signaling error."));
    return () => {
      socket.disconnect();
      if (callSocketRef.current === socket) callSocketRef.current = null;
    };
  }, [currentChatUserId]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    if (remoteVideoRef.current && remoteStreamRef.current) remoteVideoRef.current.srcObject = remoteStreamRef.current;
  }, [callState, activeCall]);

  const createPeerConnection = (remoteUserId) => {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
    });
    peerConnectionRef.current = pc;
    remoteStreamRef.current = new MediaStream();
    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remoteStreamRef.current.addTrack(track));
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStreamRef.current;
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) callSocketRef.current?.emit("call:ice", {
        to: String(remoteUserId), candidate: event.candidate,
      });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setCallState("connected");
      if (["failed", "disconnected", "closed"].includes(pc.connectionState) && callStateRef.current !== "idle") {
        if (pc.connectionState === "failed") setCallError("Connection failed. Check network or TURN server settings.");
      }
    };
    return pc;
  };

  const getCallMedia = async (kind) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera/microphone access requires HTTPS or localhost in a supported browser.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: kind === "video" ? { facingMode: "user" } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    return stream;
  };

  const startCall = async (kind) => {
    if (!activeChatAgent?.id || !currentChatUserId) return;
    if (!callSocketRef.current?.connected) {
      setCallError("Call server is not connected. Start/restart server.js and try again.");
      return;
    }
    try {
      setCallError(""); setCallKind(kind); setCallState("calling"); setActiveCall({
        peerId: String(activeChatAgent.id), peerName: activeChatAgent.name, kind, direction: "outgoing",
      });
      const stream = await getCallMedia(kind);
      const pc = createPeerConnection(activeChatAgent.id);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      callSocketRef.current.emit("call:start", {
        to: String(activeChatAgent.id), from: String(currentChatUserId),
        fromName: loggedInEmployee?.name || loggedInEmployee?.email || "Employee",
        kind, offer: pc.localDescription,
      });
    } catch (error) {
      setCallError(error.message || "Could not start the call. Allow camera and microphone permissions.");
      endCall(false);
    }
  };

  const acceptCall = async () => {
    const request = incomingCallRef.current;
    if (!request || !callSocketRef.current?.connected) return;
    try {
      setCallError(""); setCallKind(request.kind || "audio");
      setActiveCall({ peerId: String(request.from), peerName: request.fromName || "Employee", kind: request.kind || "audio", direction: "incoming", callId: request.callId });
      const stream = await getCallMedia(request.kind || "audio");
      const pc = createPeerConnection(request.from);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(request.offer));
      for (const candidate of pendingIceRef.current.splice(0)) await pc.addIceCandidate(new RTCIceCandidate(candidate));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      callSocketRef.current.emit("call:accept", { to: String(request.from), answer: pc.localDescription, callId: request.callId });
      setIncomingCall(null); setCallState("connected");
    } catch (error) {
      setCallError(error.message || "Could not answer the call. Check camera/microphone permissions.");
      callSocketRef.current?.emit("call:reject", { to: request.from, callId: request.callId, reason: "media-error" });
      endCall(false);
    }
  };

  const rejectCall = () => {
    const request = incomingCallRef.current;
    if (request) callSocketRef.current?.emit("call:reject", { to: request.from, callId: request.callId, reason: "declined" });
    setIncomingCall(null); setCallState("idle");
    window.setTimeout(loadCallHistory, 300);
  };

  const endCall = (notifyPeer = true) => {
    const call = activeCallRef.current || incomingCallRef.current;
    if (notifyPeer && call?.peerId) callSocketRef.current?.emit("call:end", { to: String(call.peerId), callId: call.callId });
    if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    if (peerConnectionRef.current) peerConnectionRef.current.close();
    peerConnectionRef.current = null; localStreamRef.current = null; remoteStreamRef.current = null;
    pendingIceRef.current = []; setIncomingCall(null); setActiveCall(null);
    setCallState("idle"); setCallMuted(false); setCameraOff(false);
    window.setTimeout(loadCallHistory, 500);
  };

  const toggleCallMute = () => {
    const next = !callMuted; setCallMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
  };
  const toggleCallCamera = () => {
    const next = !cameraOff; setCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = !next; });
  };

  // Capture one screenshot from the screen/window/tab selected by the user.
  const captureChatScreenshot = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setChatError("Screen capture is not available in this browser. Use Ctrl+V to paste a screenshot instead.");
      return;
    }

    let stream;
    try {
      setChatAttachmentMenuOpen(false);
      setChatError("");
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1 },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("No screen was selected for the screenshot.");

      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const sourceWidth = video.videoWidth || track.getSettings().width || 1280;
      const sourceHeight = video.videoHeight || track.getSettings().height || 720;
      const scale = Math.min(1, 1920 / sourceWidth, 1080 / sourceHeight);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the screenshot image.");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob) throw new Error("Could not create the screenshot. Please try again.");
      if (blob.size > 8 * 1024 * 1024) throw new Error("Screenshot is larger than 8 MB. Please select a smaller screen or paste a compressed screenshot.");

      const reader = new FileReader();
      const data = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read the screenshot image."));
        reader.readAsDataURL(blob);
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      setChatAttachment({ name: `Screenshot-${stamp}.jpg`, type: "image/jpeg", size: blob.size, data });
    } catch (error) {
      if (error?.name !== "NotAllowedError" && error?.name !== "AbortError") {
        setChatError(error.message || "Could not capture the screenshot.");
      }
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  };

  // Ctrl+V can attach a copied screenshot/image/file directly in the composer.
  const handleChatPaste = (event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const fileItem = items.find((item) => item.kind === "file");
    if (!fileItem) return; // Keep normal text paste behavior.
    const file = fileItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    if (file.size > 8 * 1024 * 1024) {
      setChatError("Pasted file size must be 8 MB or less.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setChatAttachment({ name: file.name || (file.type.startsWith("image/") ? "Pasted screenshot.png" : "Pasted file"), type: file.type || "application/octet-stream", size: file.size, data: String(reader.result || "") });
      setChatError("");
    };
    reader.onerror = () => setChatError("Could not read the pasted attachment.");
    reader.readAsDataURL(file);
  };

  // Open sent attachments in a new tab. Open the blank tab immediately
  // inside the click handler so browser popup blockers do not reject it.
  const openChatAttachment = (attachment) => {
    if (!attachment?.data) {
      setChatError("This attachment has no saved file data. Please ask the sender to send it again.");
      return;
    }

    const data = String(attachment.data);
    if (/^https:\/\/(drive\.google\.com|docs\.google\.com)\//i.test(data)) {
      const driveTab = window.open(data, "_blank", "noopener,noreferrer");
      if (!driveTab) setChatError("Please allow pop-ups to open this attachment.");
      return;
    }

    // Open the tab synchronously from the click so popup blockers do not stop it.
    const preview = window.open("about:blank", "_blank");
    if (!preview) {
      setChatError("Please allow pop-ups for this website, then click the attachment again.");
      return;
    }

    const fileName = String(attachment.name || "Shared file");
    const safeName = fileName.replace(/[\\/:*?"<>|]/g, "_");
    const dataHeader = data.startsWith("data:") ? data.slice(0, data.indexOf(",")) : "";
    const headerMime = dataHeader.match(/^data:([^;,]+)/i)?.[1] || "";
    const mimeType = headerMime || attachment.type || "application/octet-stream";
    const extension = (safeName.split(".").pop() || "").toLowerCase();
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

    try {
      let bytes;
      if (data.startsWith("data:")) {
        const comma = data.indexOf(",");
        if (comma < 0) throw new Error("Invalid attachment data URL");
        const header = data.slice(0, comma);
        const payload = data.slice(comma + 1);
        if (/;base64/i.test(header)) {
          const binary = atob(payload.replace(/\s/g, ""));
          bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        } else {
          const decoded = decodeURIComponent(payload);
          bytes = new TextEncoder().encode(decoded);
        }
      } else {
        // Older messages may contain plain text rather than a data URL.
        bytes = new TextEncoder().encode(data);
      }

      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      const isPdf = extension === "pdf" || mimeType === "application/pdf";
      const isImage = mimeType.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(safeName);
      const isMedia = mimeType.startsWith("audio/") || mimeType.startsWith("video/");

      // Formats that browsers natively display are opened as the actual file.
      if (isPdf || isImage || isMedia) {
        preview.location.replace(objectUrl);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30 * 60 * 1000);
        return;
      }

      // For office and text documents, render a browser-based preview page.
      // DOCX uses Mammoth; XLS/XLSX uses SheetJS. These libraries are loaded
      // from their public CDN only in the viewer tab, not in the HR application.
      const base64 = (() => {
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
      })();
      const downloadUrl = objectUrl;
      const textLike = /\.(txt|log|md|json|xml|html?|csv|rtf)$/i.test(safeName) ||
        mimeType.startsWith("text/") || ["application/json", "application/xml", "application/rtf"].includes(mimeType);
      const isDocx = extension === "docx" || mimeType.includes("wordprocessingml");
      const isExcel = ["xlsx", "xls", "xlsm", "ods"].includes(extension) || mimeType.includes("spreadsheet") || mimeType.includes("excel");
      const isLegacyDoc = extension === "doc";
      const isLegacyExcel = extension === "xls";

      preview.document.open();
      preview.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fileName)}</title><style>
        *{box-sizing:border-box}body{margin:0;background:#f3f4f6;color:#202124;font:14px Arial,sans-serif}.bar{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:12px 18px;display:flex;gap:12px;align-items:center;justify-content:space-between;z-index:2}.name{font-weight:700;overflow-wrap:anywhere}.download{background:#2563eb;color:white;padding:9px 14px;border-radius:7px;text-decoration:none;font-weight:700;white-space:nowrap}.page{max-width:1100px;margin:22px auto;padding:24px;background:#fff;min-height:75vh;box-shadow:0 1px 5px #0001;overflow:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 ui-monospace,monospace}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #d1d5db;padding:8px;text-align:left;vertical-align:top;white-space:pre-wrap}th{background:#eef2ff}h2{font-size:18px} .hint{color:#555;line-height:1.6} .sheet{margin-bottom:28px;overflow:auto}img{max-width:100%}
      </style></head><body><header class="bar"><div class="name">📎 ${escapeHtml(fileName)}</div><a class="download" href="${downloadUrl}" download="${escapeHtml(safeName)}">Download original file</a></header><main class="page" id="content"><p class="hint">Preparing file preview…</p></main>
      <script>
      const fileBase64 = ${JSON.stringify(base64)};
      const fileName = ${JSON.stringify(safeName)};
      const extension = ${JSON.stringify(extension)};
      const content = document.getElementById('content');
      function bytesFromBase64(value){const raw=atob(value);const out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;}
      function showMessage(message){content.innerHTML='<p class="hint">'+message+'</p>';}
      function addScript(src){return new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.onload=resolve;script.onerror=reject;document.head.appendChild(script);});}
      (async()=>{
        try {
          const bytes=bytesFromBase64(fileBase64);
          if (${JSON.stringify(textLike)}) {
            const text=new TextDecoder('utf-8').decode(bytes);
            if (extension==='csv') {
              const rows=text.replace(/^\\uFEFF/,'').split(/\\r?\\n/).filter(Boolean);
              const parsed=rows.map(line=>{const cells=[];let cell='',quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'&&line[i+1]==='"'&&quoted){cell+='"';i++;}else if(ch==='"')quoted=!quoted;else if(ch===','&&!quoted){cells.push(cell);cell='';}else cell+=ch;}cells.push(cell);return cells;});
              const table=document.createElement('table');parsed.forEach((row,index)=>{const tr=document.createElement('tr');row.forEach(value=>{const cell=document.createElement(index===0?'th':'td');cell.textContent=value;tr.appendChild(cell);});table.appendChild(tr);});content.replaceChildren(table);
            } else {const pre=document.createElement('pre');pre.textContent=text;content.replaceChildren(pre);}
            return;
          }
          if (${JSON.stringify(isDocx)}) {
            await addScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.9.0/mammoth.browser.min.js');
            const result=await mammoth.convertToHtml({arrayBuffer:bytes.buffer});
            content.innerHTML=result.value || '<p>No readable document content was found.</p>';
            return;
          }
          if (${JSON.stringify(isExcel)}) {
            await addScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
            const workbook=XLSX.read(bytes,{type:'array'});
            content.innerHTML='';
            workbook.SheetNames.forEach(name=>{const heading=document.createElement('h2');heading.textContent=name;const wrap=document.createElement('div');wrap.className='sheet';wrap.innerHTML=XLSX.utils.sheet_to_html(workbook.Sheets[name]);content.append(heading,wrap);});
            return;
          }
          if (${JSON.stringify(isLegacyDoc || isLegacyExcel)}) {
            showMessage('This is an older Microsoft Office format ('+extension.toUpperCase()+'). This browser cannot reliably preview this legacy format. Use “Download original file” and open it with Microsoft Word or Excel, or save it as DOCX/XLSX and send it again.');
            return;
          }
          showMessage('This file type cannot be rendered directly by a standard browser. The original file is available using “Download original file”. For PDF, DOCX, XLSX, images, audio, video and text files, the browser preview is supported.');
        } catch(error) {
          console.error('Attachment preview failed:',error);
          showMessage('The preview could not be created. Check your internet connection (Office preview needs its viewer library) and use “Download original file” to open the original in a compatible application.');
        }
      })();
      </script></body></html>`);
      preview.document.close();
      // Keep the blob URL valid while the preview/download page is open.
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30 * 60 * 1000);
    } catch (error) {
      console.error("Open chat attachment error:", error);
      try {
        preview.document.open();
        preview.document.write("<p style='font:16px Arial;padding:24px'>The attachment data is damaged or incomplete. Please send the file again.</p>");
        preview.document.close();
      } catch (_) {}
      setChatError("This attachment data could not be read. Please ask the sender to send it again.");
    }
  };

  // Start recording a voice message from the microphone.
  const startVoiceRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Voice recording requires HTTPS or localhost and a supported browser.");
      }
      setChatError("");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];

      const preferredMimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
      const mimeType = preferredMimeTypes.find((type) =>
        typeof MediaRecorder.isTypeSupported !== "function" || MediaRecorder.isTypeSupported(type)
      );
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) voiceChunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        setChatError("Voice recording failed. Please try again.");
        setIsVoiceRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
      };

      recorder.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, {
          type: recorder.mimeType || "audio/webm"
        });
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        voiceRecorderRef.current = null;
        setIsVoiceRecording(false);

        if (!blob.size) {
          setChatError("No voice was recorded. Please try again.");
          return;
        }
        if (blob.size > 8 * 1024 * 1024) {
          setChatError("Voice message is larger than 8 MB. Please record a shorter message.");
          return;
        }

        const extension = blob.type.includes("mp4") ? "m4a" : "webm";
        const reader = new FileReader();
        reader.onload = () => {
          const audioAttachment = {
            name: `Voice-message.${extension}`,
            type: blob.type || "audio/webm",
            size: blob.size,
            data: String(reader.result || "")
          };
          sendChatMessage(audioAttachment);
        };
        reader.onerror = () => setChatError("Could not prepare the voice message. Please try again.");
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsVoiceRecording(true);
    } catch (error) {
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      setIsVoiceRecording(false);
      setChatError(error?.message || "Microphone access was denied. Please allow microphone permission.");
    }
  };

  const stopVoiceRecording = () => {
    const recorder = voiceRecorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
    else {
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      setIsVoiceRecording(false);
    }
  };

  // Release the microphone if this page is closed while recording.
  useEffect(() => () => {
    const recorder = voiceRecorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const sendChatMessage = async (attachmentOverride = undefined) => {
    if (chatSendingRef.current) return;
    const messageText = String(chatDraft || "").trim();
    const attachmentToSend = attachmentOverride !== undefined ? attachmentOverride : chatAttachment;
    const recipientId = String(activeChatAgent?.id || "");
    const senderId = String(currentChatUserId || "");

    if (!messageText && !attachmentToSend) {
      setChatError("Please type a message or choose an image/file first.");
      return;
    }
    if (!recipientId) {
      setChatError("Please select an employee before sending a message.");
      return;
    }
    if (!senderId) {
      setChatError("Your employee ID is not loaded. Please sign in again after the employee list loads.");
      return;
    }
    if (senderId === recipientId) {
      setChatError("You cannot send a message to your own account.");
      return;
    }

    chatSendingRef.current = true;
    setChatError("");
    try {
      const response = await fetch(`${API_BASE.replace(/\/+$/, "")}/chat/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ senderId, recipientId, text: messageText, attachment: attachmentToSend }),
      });
      const responseText = await response.text();
      let result = {};
      try { result = responseText ? JSON.parse(responseText) : {}; }
      catch { throw new Error(`Chat server returned an invalid response (HTTP ${response.status}).`); }
      if (!response.ok) throw new Error(result.message || `Message could not be sent (HTTP ${response.status}).`);

      const saved = result.chatMessage || result.data?.chatMessage || result.message?.chatMessage ||
        (result.message && typeof result.message === "object" ? result.message : null) ||
        (result._id || result.id ? result : null);
      if (!saved || !(saved._id || saved.id)) {
        throw new Error("Server did not return the saved message. Please check the backend POST /api/chat/messages response.");
      }

      // Immediately show the confirmed saved message in this conversation.
      const savedId = String(saved._id || saved.id);
      const createdAt = saved.createdAt || new Date().toISOString();
      const conversationKey = [senderId, recipientId].sort().join("::");
      const visibleMessage = {
        id: savedId,
        text: saved.text || messageText,
        attachment: saved.attachment || attachmentToSend || null,
        readAt: saved.readAt || null,
        createdAt,
        from: "me",
        time: new Date(createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      chatForceBottomRef.current = true;
      chatIsNearBottomRef.current = true;
      setChatMessages((previous) => {
        const current = previous[conversationKey] || [];
        if (current.some((item) => String(item.id || item._id) === savedId)) return previous;
        return { ...previous, [conversationKey]: [...current, visibleMessage] };
      });

      // Clear the composer only after the backend confirms that it saved the message.
      setChatDraft("");
      setChatAttachment(null);
      if (chatImageInputRef.current) chatImageInputRef.current.value = "";
      if (chatDocumentInputRef.current) chatDocumentInputRef.current.value = "";
      setChatAttachmentMenuOpen(false);

      // Refresh from the database; the locally inserted confirmed message remains visible if refresh fails.
      loadChatMessages(activeChatAgent);
      loadChatUnreadCounts();
    } catch (error) {
      console.error("Chat send failed:", error);
      setChatError(error?.message || "Message could not be sent. Check that backend is running and MongoDB is connected.");
    } finally {
      chatSendingRef.current = false;
    }
  };

  const sendCurrentMapLocation = () => {
    setChatAttachmentMenuOpen(false);
    setChatError("");
    if (!navigator.geolocation) {
      setChatError("This browser does not support location sharing.");
      return;
    }
    setChatError("Getting your location… Please allow location access.");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = Number(position.coords.latitude.toFixed(6));
        const longitude = Number(position.coords.longitude.toFixed(6));
        const mapUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
        setChatAttachment({
          name: "Map Location",
          type: "application/x-chat-map",
          size: 0,
          data: mapUrl,
          latitude,
          longitude,
        });
        setChatError("");
      },
      (error) => {
        const reason = error.code === 1 ? "Location permission was denied. Allow location access in your browser and try again." : error.code === 2 ? "Your location is unavailable. Please try again." : "Location request timed out. Please try again.";
        setChatError(reason);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const saveEmployeeColumnSettings = (order, labels, deleted) => {
    if (!currentLayoutUserEmail) return;
    try {
      localStorage.setItem(employeeLayoutStorageKey("columns", currentLayoutUserEmail), JSON.stringify(order));
      localStorage.setItem(employeeLayoutStorageKey("column-labels", currentLayoutUserEmail), JSON.stringify(labels));
      localStorage.setItem(employeeLayoutStorageKey("deleted-columns", currentLayoutUserEmail), JSON.stringify(deleted));
    } catch (error) {
      console.warn("Could not save this user's column settings:", error);
    }
  };

  const renameEmployeeColumn = (columnKey) => {
    const currentLabel = employeeColumnLabels[columnKey] || columnKey;
    const nextLabel = window.prompt("Enter new column name:", currentLabel);
    if (!nextLabel || !nextLabel.trim()) return;
    const nextLabels = { ...employeeColumnLabels, [columnKey]: nextLabel.trim().toUpperCase() };
    setEmployeeColumnLabels(nextLabels);
    saveEmployeeColumnSettings(employeeListColumnOrder, nextLabels, deletedEmployeeColumns);
    setEmployeeColumnMenu(null);
  };

  const deleteEmployeeColumn = (columnKey) => {
    if (employeeListColumnOrder.length <= 1) {
      alert("At least one employee column must remain visible.");
      return;
    }
    const nextOrder = employeeListColumnOrder.filter((key) => key !== columnKey);
    const nextDeleted = [...deletedEmployeeColumns.filter((key) => key !== columnKey), columnKey];
    setEmployeeListColumnOrder(nextOrder);
    setDeletedEmployeeColumns(nextDeleted);
    saveEmployeeColumnSettings(nextOrder, employeeColumnLabels, nextDeleted);
    setEmployeeColumnMenu(null);
  };

  const submitRestoreEmployeeColumns = () => {
    if (!selectedRestoreColumns.length) {
      alert("Please select at least one deleted column.");
      return;
    }
    const nextDeleted = deletedEmployeeColumns.filter((key) => !selectedRestoreColumns.includes(key));
    const nextOrder = [...employeeListColumnOrder, ...selectedRestoreColumns.filter((key) => !employeeListColumnOrder.includes(key))];
    setEmployeeListColumnOrder(nextOrder);
    setDeletedEmployeeColumns(nextDeleted);
    saveEmployeeColumnSettings(nextOrder, employeeColumnLabels, nextDeleted);
    setSelectedRestoreColumns([]);
    setShowRestoreColumns(false);
  };
  const draggedEmployeeListColumnRef = useRef(null);

  const handleEmployeeListColumnDrop = (targetColumn) => {
    const sourceColumn = draggedEmployeeListColumnRef.current || draggedEmployeeListColumn;
    if (!sourceColumn || sourceColumn === targetColumn) {
      draggedEmployeeListColumnRef.current = null;
      setDraggedEmployeeListColumn(null);
      return;
    }

    setEmployeeListColumnOrder((previousOrder) => {
      const nextOrder = [...previousOrder];
      const fromIndex = nextOrder.indexOf(sourceColumn);
      const toIndex = nextOrder.indexOf(targetColumn);
      if (fromIndex < 0 || toIndex < 0) return previousOrder;
      const [movedColumn] = nextOrder.splice(fromIndex, 1);
      nextOrder.splice(toIndex, 0, movedColumn);
      if (currentLayoutUserEmail) {
        try {
          localStorage.setItem(
            employeeLayoutStorageKey("columns", currentLayoutUserEmail),
            JSON.stringify(nextOrder)
          );
        } catch (error) {
          console.warn("Could not save this user's column order:", error);
        }
      }
      return nextOrder;
    });

    draggedEmployeeListColumnRef.current = null;
    setDraggedEmployeeListColumn(null);
  };


  // Start a row drag from anywhere inside the employee row (name, email, department, or salary).
  // The native drag payload is kept separate from draggable column headers.
  const startEmployeeRowDrag = (event, employeeId) => {
    event.stopPropagation();
    const id = String(employeeId);
    draggedEmployeeIdRef.current = id;
    setDraggedEmployeeId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-employee-row", id);
    event.dataTransfer.setData("text/plain", id);
  };

  const handleEmployeeDrop = (targetEmployeeId) => {
    const sourceEmployeeId = draggedEmployeeIdRef.current || draggedEmployeeId;
    if (!sourceEmployeeId || String(sourceEmployeeId) === String(targetEmployeeId)) {
      draggedEmployeeIdRef.current = null;
      setDraggedEmployeeId(null);
      return;
    }

    // Reorder the currently displayed employee rows while preserving every
    // other record (including filtered-out rows and employees on other pages).
    const visibleIds = currentEmployees.map((employee) => String(employee.id));
    const fromVisible = visibleIds.indexOf(String(sourceEmployeeId));
    const toVisible = visibleIds.indexOf(String(targetEmployeeId));

    if (fromVisible < 0 || toVisible < 0) {
      draggedEmployeeIdRef.current = null;
      setDraggedEmployeeId(null);
      return;
    }

    const nextVisibleIds = [...visibleIds];
    const [movedId] = nextVisibleIds.splice(fromVisible, 1);
    nextVisibleIds.splice(toVisible, 0, movedId);

    setEmployees((previousEmployees) => {
      const visibleIdSet = new Set(visibleIds);
      const visibleEmployeesById = new Map(
        previousEmployees
          .filter((employee) => visibleIdSet.has(String(employee.id)))
          .map((employee) => [String(employee.id), employee])
      );
      let nextIndex = 0;
      const reorderedEmployees = previousEmployees.map((employee) => {
        if (!visibleIdSet.has(String(employee.id))) return employee;
        const reorderedId = nextVisibleIds[nextIndex++];
        return visibleEmployeesById.get(reorderedId) || employee;
      });
      // Keep the manually selected order after a browser refresh on this device.
      try {
        if (currentLayoutUserEmail) {
          localStorage.setItem(
            employeeLayoutStorageKey("rows", currentLayoutUserEmail),
            JSON.stringify(reorderedEmployees.map((employee) => String(employee.id)))
          );
        }
      } catch (error) {
        console.warn("Could not save employee row order locally:", error);
      }
      return reorderedEmployees;
    });

    // Manual order takes priority over a previous column sort on this page.
    setEmployeePageSortSettings((previous) => ({
      ...previous,
      [currentPage]: { key: "createdOrder", direction: "asc" },
    }));
    setSortSettings((previous) => ({
      ...previous,
      Employees: { key: "createdOrder", direction: "asc" },
    }));

    draggedEmployeeIdRef.current = null;
    setDraggedEmployeeId(null);
  };

  const handleEmployeeLogin = async (event) => {
    event.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    try {
      let response;
      try {
        response = await fetch(`${API_BASE}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
        });
      } catch (networkError) {
        throw new Error(
          `Backend server sathe connection thatu nathi. Backend server start karo (port 5000) ane API address check karo: ${API_BASE}.`
        );
      }

      const responseText = await response.text();
      let result = {};
      try {
        result = responseText ? JSON.parse(responseText) : {};
      } catch (_) {
        throw new Error(`Backend tarafthi valid JSON response nathi malyo (HTTP ${response.status}).`);
      }
      if (!response.ok) throw new Error(result.message || `Login failed (HTTP ${response.status}).`);
      const authenticatedEmployee = result.employee || result.data?.employee || result.user || null;
      const employeeFromList = employees.find(
        (employee) => String(employee.email || "").toLowerCase() === loginEmail.trim().toLowerCase()
      );
      setLoggedInEmployee(authenticatedEmployee || employeeFromList || {
        name: result.employee?.name || result.name || loginEmail.trim(),
        email: result.employee?.email || loginEmail.trim(),
      });
      setIsLoggedIn(true);
      setShowLoginPage(false);
      setLoginPassword("");
      if (rememberLogin) localStorage.setItem("eliteEmployeeEmail", result.employee?.email || loginEmail.trim());
      else localStorage.removeItem("eliteEmployeeEmail");
    } catch (error) {
      setLoginError(error.message || "Login failed. Please try again.");
    } finally {
      setLoginLoading(false);
    }
  };

  // DEPARTMENT POPUP
  const [chartDetail, setChartDetail] = useState(null);
  const detailRef = useRef(null);

  // POPUP SEARCH, SORTING AND PAGINATION
  const [detailSearch, setDetailSearch] = useState("");
  const [detailPage, setDetailPage] = useState(1);
  const [detailPageSize, setDetailPageSize] = useState(5);
  const [detailSort, setDetailSort] = useState({
    key: "name",
    direction: "asc",
  });

  const [sortSettings, setSortSettings] = useState({
    Dashboard: { key: "name", direction: "asc" },
    Employees: { key: "createdOrder", direction: "asc" },
    Departments: { key: "name", direction: "asc" },
    "Salary Management": { key: "name", direction: "asc" },
  });

  const currentSort =
    sortSettings[activeMenu] || {
      key: "createdOrder",
      direction: "asc",
    };

  useEffect(() => {
    const savedEmail = localStorage.getItem("eliteEmployeeEmail");
    if (savedEmail) {
      setLoginEmail(savedEmail);
      setRememberLogin(true);
    }
  }, []);

  // Load employees and departments from MongoDB through the Express API.
  useEffect(() => {
    const loadDatabaseData = async () => {
      try {
        const [employeeResponse, departmentResponse] = await Promise.all([
          fetch(`${API_BASE}/employees?page=1&limit=10000`),
          fetch(`${API_BASE}/departments`),
        ]);

        if (!employeeResponse.ok) {
          throw new Error("Employees could not be loaded from the database.");
        }
        if (!departmentResponse.ok) {
          throw new Error("Departments could not be loaded from the database.");
        }

        const employeeData = await employeeResponse.json();
        const departmentData = await departmentResponse.json();

        // The API normally returns { employees: [...] }; also accept a direct array
        // and common wrapped response shapes. Do not silently clear the list if the
        // server returns an unexpected response format.
        const employeeList = Array.isArray(employeeData)
          ? employeeData
          : Array.isArray(employeeData?.employees)
            ? employeeData.employees
            : Array.isArray(employeeData?.data?.employees)
              ? employeeData.data.employees
              : Array.isArray(employeeData?.data)
                ? employeeData.data
                : null;

        if (!employeeList) {
          throw new Error("Unexpected employee API response. Expected an employees array.");
        }

        const normalizedEmployees = employeeList.map(normalizeEmployee);
        // Load the canonical employee records first. The signed-in user's
        // own saved row order is applied separately after authentication.
        setEmployeesBaseOrder(normalizedEmployees);
        setEmployees(normalizedEmployees);
        setEmployeesLoaded(true);

        const departmentList = Array.isArray(departmentData)
          ? departmentData
          : Array.isArray(departmentData?.departments)
            ? departmentData.departments
            : Array.isArray(departmentData?.data)
              ? departmentData.data
              : null;
        if (departmentList) setDepartments(departmentList);
      } catch (error) {
        console.error("MongoDB load error:", error);
        alert(`${error.message} Please make sure the backend and MongoDB are running.`);
      }
    };

    loadDatabaseData();
  }, []);

  // Restore the active account's own row and column arrangement after login.
  // User A and User B therefore never overwrite each other's layout.
  useEffect(() => {
    if (!isLoggedIn || !currentLayoutUserEmail || !employeesLoaded) return;

    try {
      const savedRows = JSON.parse(
        localStorage.getItem(
          employeeLayoutStorageKey("rows", currentLayoutUserEmail)
        ) || "[]"
      );

      const canonicalEmployees = [...employeesBaseOrder];
      if (Array.isArray(savedRows) && savedRows.length) {
        const orderIndex = new Map(
          savedRows.map((id, index) => [String(id), index])
        );
        canonicalEmployees.sort((a, b) => {
          const indexA = orderIndex.has(String(a.id))
            ? orderIndex.get(String(a.id))
            : Number.MAX_SAFE_INTEGER;
          const indexB = orderIndex.has(String(b.id))
            ? orderIndex.get(String(b.id))
            : Number.MAX_SAFE_INTEGER;
          return indexA - indexB;
        });
      }
      // A user with no saved arrangement starts from the database's original order,
      // never from the previous account's in-memory arrangement.
      setEmployees(canonicalEmployees);

      const savedColumns = JSON.parse(localStorage.getItem(employeeLayoutStorageKey("columns", currentLayoutUserEmail)) || "null");
      const savedLabels = JSON.parse(localStorage.getItem(employeeLayoutStorageKey("column-labels", currentLayoutUserEmail)) || "null");
      const savedDeleted = JSON.parse(localStorage.getItem(employeeLayoutStorageKey("deleted-columns", currentLayoutUserEmail)) || "[]");
      const allowedColumns = ["name", "email", "department", "salary"];
      const deleted = Array.isArray(savedDeleted) ? savedDeleted.filter((key) => allowedColumns.includes(key)) : [];
      const visible = Array.isArray(savedColumns) ? savedColumns.filter((key) => allowedColumns.includes(key) && !deleted.includes(key)) : allowedColumns.filter((key) => !deleted.includes(key));
      setEmployeeListColumnOrder(visible);
      setDeletedEmployeeColumns(deleted);
      setEmployeeColumnLabels(savedLabels && typeof savedLabels === "object" ? { name: "EMPLOYEE NAME", email: "EMAIL ADDRESS", department: "DEPARTMENT", salary: "SALARY", ...savedLabels } : { name: "EMPLOYEE NAME", email: "EMAIL ADDRESS", department: "DEPARTMENT", salary: "SALARY" });
    } catch (error) {
      console.warn("Could not restore this user's employee table layout:", error);
      setEmployeeListColumnOrder(["name", "email", "department", "salary"]);
    }
  }, [isLoggedIn, currentLayoutUserEmail, employeesLoaded, employeesBaseOrder]);

  const totalSalary = employees.reduce(
    (total, emp) => total + Number(emp.salary || 0),
    0
  );

  const formatCurrency = (amount) =>
    "₹" + Number(amount || 0).toLocaleString("en-IN");

  // DEPARTMENT CHART DATA
  // Build chart categories from BOTH the department collection and employee
  // records. This prevents employees being omitted when a saved department
  // label differs only by capitalization, spacing, Manager/Management naming,
  // or when a department is missing from the departments collection.
  const departmentStats = useMemo(() => {
    const departmentNames = new Map();

    departments.forEach((department) => {
      const label = String(department ?? "").trim();
      const key = normalizeDepartmentKey(label);
      if (key && !departmentNames.has(key)) departmentNames.set(key, label);
    });

    employees.forEach((employee) => {
      const label = getEmployeeDepartmentLabel(employee);
      const key = normalizeDepartmentKey(label);
      if (key && !departmentNames.has(key)) departmentNames.set(key, label);
    });

    return Array.from(departmentNames.entries()).map(([key, name], index) => {
      const count = employees.filter(
        (employee) =>
          normalizeDepartmentKey(getEmployeeDepartmentLabel(employee)) === key
      ).length;

      const colorName =
        key === "manager" ? "Manager" :
        name;

      return {
        name,
        count,
        color:
          departmentColors[colorName] ||
          ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6"][
            index % 5
          ],
      };
    });
  }, [employees, departments]);

  // OPEN DEPARTMENT POPUP
  const openChartDetail = (department) => {
    setChartDetail({
      title: `${department} Department Details`,
      department,
    });

    setDetailSearch("");
    setDetailPage(1);
    setDetailSort({ key: "name", direction: "asc" });
  };

  // LIVE DEPARTMENT EMPLOYEES
  const filteredDetailEmployees = useMemo(() => {
    if (!chartDetail) return [];

    const searchText = normalizeSearch(detailSearch);

    const filtered = employees.filter((emp) => {
      const matchesDepartment =
        normalizeDepartmentKey(getEmployeeDepartmentLabel(emp)) ===
        normalizeDepartmentKey(chartDetail.department);

      const salary =
        Number(String(emp.salary ?? 0).replace(/[₹,\s]/g, "")) || 0;

      const values = [
        emp.name,
        emp.email,
        emp.department,
        emp.salary,
        salary,
        salary.toLocaleString("en-IN"),
        `₹${salary.toLocaleString("en-IN")}`,
        emp.id,
      ].map(normalizeSearch);

      const matchesSearch =
        !searchText ||
        values.some((value) => value.includes(searchText));

      return matchesDepartment && matchesSearch;
    });

    return sortRows(filtered, detailSort.key, detailSort.direction);
  }, [employees, chartDetail, detailSearch, detailSort]);

  const detailTotalPages = Math.max(
    1,
    Math.ceil(filteredDetailEmployees.length / detailPageSize)
  );

  const safeDetailPage = Math.min(detailPage, detailTotalPages);

  const currentDetailEmployees = filteredDetailEmployees.slice(
    (safeDetailPage - 1) * detailPageSize,
    safeDetailPage * detailPageSize
  );

  const handleDetailSort = (key) => {
    setDetailSort((prev) => ({
      key,
      direction:
        prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }));

    setDetailPage(1);
  };

  const detailSortArrow = (key) => {
    if (detailSort.key !== key) return "↕";
    return detailSort.direction === "asc" ? "▲" : "▼";
  };

  const handleSort = (key) => {
    setSortSettings((prev) => {
      const oldSort = prev[activeMenu] || {
        key: activeMenu === "Employees" ? "createdOrder" : "name",
        direction: "asc",
      };
      return {
        ...prev,
        [activeMenu]: {
          key,
          direction:
            oldSort.key === key && oldSort.direction === "asc" ? "desc" : "asc",
        },
      };
    });
    if (activeMenu === "Employees") setPage(1);
  };

  const sortArrow = (key) => {
    if (currentSort.key !== key) return "↕";
    return currentSort.direction === "asc" ? "▲" : "▼";
  };

  const sortableHeading = (label, key) => (
    <th
      onClick={() => handleSort(key)}
      title="Click to sort"
      style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
    >
      {label}
      <span
        style={{
          marginLeft: "9px",
          color: currentSort.key === key ? "#60a5fa" : "#9ca3af",
          fontSize: "12px",
        }}
      >
        {sortArrow(key)}
      </span>
    </th>
  );

  const filteredEmployees = useMemo(() => {
    const searchText = normalizeSearch(search);
    const searchWords = searchText.split(/\s+/).filter(Boolean);

    return employees.filter((emp) => {
      const salary =
        Number(String(emp.salary ?? 0).replace(/[₹,\s]/g, "")) || 0;

      const searchableValues = [
        emp.name,
        emp.email,
        emp.department,
        emp.salary,
        salary,
        salary.toLocaleString("en-IN"),
        `₹${salary.toLocaleString("en-IN")}`,
        emp.id,
      ];

      const normalizedValues = searchableValues.map(normalizeSearch);

      const matchesSearch =
        searchWords.length === 0 ||
        searchWords.every((word) =>
          normalizedValues.some((value) => value.includes(word))
        );

      const matchesDept =
        filterDept === "All" || emp.department === filterDept;

      return matchesSearch && matchesDept;
    });
  }, [employees, search, filterDept]);

  // Sort the complete filtered employee list before pagination so ascending
  // and descending order works across every page, not just the visible page.
  const sortedEmployees = sortRows(
    filteredEmployees,
    currentSort.key,
    currentSort.direction
  );

  const dashboardEmployees = useMemo(() => {
    const settings = sortSettings.Dashboard;
    return sortRows(employees.slice(-5), settings.key, settings.direction);
  }, [employees, sortSettings.Dashboard]);

  const departmentRows = useMemo(() => {
    const rows = departmentStats.map(({ name, count }) => ({ name, count }));
    const settings = sortSettings.Departments;
    return sortRows(rows, settings.key, settings.direction);
  }, [departmentStats, sortSettings.Departments]);

  const filteredDepartmentRows = useMemo(() => {
    const query = normalizeSearch(departmentSearch);
    return departmentRows.filter((dept) => {
      const matchesSearch =
        !query || normalizeSearch(dept.name).includes(query);

      const matchesFilter =
        departmentFilter === "All" ||
        (departmentFilter === "With Employees" && dept.count > 0) ||
        (departmentFilter === "No Employees" && dept.count === 0);

      return matchesSearch && matchesFilter;
    });
  }, [departmentRows, departmentSearch, departmentFilter]);

  const departmentTotalPages = Math.max(
    1,
    Math.ceil(filteredDepartmentRows.length / departmentPageSize)
  );

  const safeDepartmentPage = Math.min(
    departmentPage,
    departmentTotalPages
  );

  const currentDepartmentRows = filteredDepartmentRows.slice(
    (safeDepartmentPage - 1) * departmentPageSize,
    safeDepartmentPage * departmentPageSize
  );

  const salaryEmployees = useMemo(() => {
    const settings = sortSettings["Salary Management"];
    return sortRows(employees, settings.key, settings.direction);
  }, [employees, sortSettings]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredEmployees.length / pageSize)
  );

  const currentPage = Math.min(page, totalPages);

  const currentEmployees = sortedEmployees.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setPasswordChanged(false);
    setShowForm(false);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (name === "password") setPasswordChanged(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const employeeData = {
      name: form.name.trim(),
      email: form.email.trim(),
      department: form.department,
      salary: form.salary === "" ? 0 : Number(form.salary),
    };

    // New employees must receive a password; edited employees update it only when changed.
    if (String(form.password || "").trim() && (editingId === null || passwordChanged)) {
      employeeData.password = String(form.password).trim();
    }

    try {
      if (editingId !== null) {
        const response = await fetch(`${API_BASE}/employees/${encodeURIComponent(editingId)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(employeeData),
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Employee update failed.");

        // Accept the employee object directly or wrapped by common API response shapes.
        const updatedRecord =
          result?.employee ||
          result?.data?.employee ||
          result?.data ||
          result?.user ||
          result;
        const updatedEmployee = normalizeEmployee({
          ...updatedRecord,
          // Some APIs omit the ID in update responses; retain the edited record ID.
          _id: updatedRecord?._id || updatedRecord?.id || editingId,
          id: updatedRecord?.id || updatedRecord?._id || editingId,
        });
        setEmployees((prev) =>
          prev.map((emp) => String(emp.id) === String(editingId) ? { ...emp, ...updatedEmployee } : emp)
        );
        alert("Employee updated successfully!");
      } else {
        const hasData = Object.values(form).some(
          (value) => String(value).trim() !== ""
        );

        if (!hasData) {
          alert("Please enter at least one employee detail!");
          return;
        }

        const response = await fetch(`${API_BASE}/employees`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(employeeData),
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Employee add failed.");

        // Accept common API response formats: { employee: {...} },
        // { data: {...} }, or the employee object itself.
        const createdRecord =
          result?.employee ||
          result?.data?.employee ||
          result?.data ||
          result?.user ||
          result;

        const newEmployee = normalizeEmployee(createdRecord);
        if (!newEmployee.id) {
          throw new Error(
            "Employee was sent to the server, but the response did not include an employee ID. Check the backend POST /api/employees response."
          );
        }

        const updatedEmployees = [...employees, newEmployee];
        setEmployees(updatedEmployees);

        setSortSettings((prev) => ({
          ...prev,
          Employees: { key: "createdOrder", direction: "asc" },
        }));

        const searchText = normalizeSearch(search);
        const searchWords = searchText.split(/\s+/).filter(Boolean);
        const salary = Number(newEmployee.salary || 0);

        const searchableValues = [
          newEmployee.name,
          newEmployee.email,
          newEmployee.department,
          newEmployee.salary,
          salary.toLocaleString("en-IN"),
          `₹${salary.toLocaleString("en-IN")}`,
          newEmployee.id,
        ].map(normalizeSearch);

        const matchesSearch =
          searchWords.length === 0 ||
          searchWords.every((word) =>
            searchableValues.some((value) => value.includes(word))
          );

        const matchesDept =
          filterDept === "All" || newEmployee.department === filterDept;

        if (matchesSearch && matchesDept) {
          const newTotalPages = Math.max(
            1,
            Math.ceil((filteredEmployees.length + 1) / pageSize)
          );
          setPage(newTotalPages);
        }

        alert("Employee added successfully!");
      }

      resetForm();
    } catch (error) {
      console.error("Employee save error:", error);
      alert(error.message || "Employee could not be saved to MongoDB.");
    }
  };

  // Generate the password once and save it immediately to MongoDB.
  const handleGeneratePassword = async () => {
    if (passwordChanged || editingId === null) return;

    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$!";
    const bytes = new Uint32Array(12);
    window.crypto.getRandomValues(bytes);
    const generated = Array.from(
      bytes,
      (byte) => alphabet[byte % alphabet.length]
    ).join("");

    const existingEmployee = employees.find(
      (employee) => String(employee.id) === String(editingId)
    );
    if (!existingEmployee) {
      alert("Employee record not found. Please close and reopen Edit.");
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE}/employees/${encodeURIComponent(editingId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            name: existingEmployee.name,
            email: existingEmployee.email,
            department: existingEmployee.department,
            salary: Number(existingEmployee.salary || 0),
            password: generated,
          }),
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Password could not be saved.");

      setForm((prev) => ({ ...prev, password: generated }));
      setPasswordChanged(true);
      setEmployees((prev) =>
        prev.map((employee) =>
          String(employee.id) === String(editingId)
            ? normalizeEmployee(result)
            : employee
        )
      );
    } catch (error) {
      console.error("Password save error:", error);
      alert(error.message || "Password could not be saved to MongoDB.");
    }
  };

  const handleEdit = async (emp) => {
    const employeeId = String(emp._id || emp.id || "");
    setForm({
      name: emp.name || "",
      email: emp.email || "",
      department: emp.department || "",
      salary: emp.salary == null ? "" : String(emp.salary),
      password: "",
    });

    setEditingId(employeeId);
    setPasswordChanged(false);
    setShowForm(true);
    setActiveMenu("Employees");

    // Always bypass browser cache and fetch the latest saved password.
    try {
      const response = await fetch(
        `${API_BASE}/employees/${encodeURIComponent(employeeId)}/password?_=${Date.now()}`,
        {
          method: "GET",
          cache: "no-store",
          headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
        }
      );
      if (response.ok) {
        const result = await response.json();
        if (typeof result.password === "string") {
          setForm((prev) => ({ ...prev, password: result.password }));
        }
      } else if (response.status !== 404) {
        const result = await response.json().catch(() => ({}));
        console.warn("Saved employee password could not be loaded:", result.message);
      }
    } catch (error) {
      console.warn("Saved employee password could not be loaded:", error);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = (id) => {
    const employee = employees.find((emp) => emp.id === id);
    if (employee) setDeleteTarget(employee);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    try {
      const response = await fetch(
        `${API_BASE}/employees/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Employee delete failed.");

      setEmployees((prev) =>
        prev.filter((emp) => String(emp.id) !== String(deleteTarget.id))
      );

      if (currentEmployees.length === 1 && page > 1) {
        setPage(page - 1);
      }

      setDeleteTarget(null);
    } catch (error) {
      console.error("Employee delete error:", error);
      alert(error.message || "Employee could not be deleted from MongoDB.");
    }
  };

  const closeDepartmentModal = () => {
    setDepartmentModal(false);
    setDepartmentEditing(null);
    setDepartmentName("");
  };

  const openDepartmentModal = (name = null) => {
    setDepartmentEditing(name);
    setDepartmentName(name || "");
    setDepartmentModal(true);
  };

  const saveDepartment = async (e) => {
    e.preventDefault();

    const cleanName = departmentName.trim();

    if (!cleanName) {
      alert("Please enter department name.");
      return;
    }

    const duplicate = departments.some(
      (name) =>
        name.toLowerCase() === cleanName.toLowerCase() &&
        name !== departmentEditing
    );

    if (duplicate) {
      alert("This department already exists.");
      return;
    }

    try {
      const isEditing = Boolean(departmentEditing);
      const response = await fetch(
        isEditing
          ? `${API_BASE}/departments/${encodeURIComponent(departmentEditing)}`
          : `${API_BASE}/departments`,
        {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: cleanName }),
        }
      );

      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Department save failed.");

      if (isEditing) {
        setDepartments((prev) =>
          prev.map((name) => name === departmentEditing ? cleanName : name)
        );

        // Keep existing employee records linked to the renamed department.
        setEmployees((prev) =>
          prev.map((emp) =>
            emp.department === departmentEditing
              ? { ...emp, department: cleanName }
              : emp
          )
        );
      } else {
        setDepartments((prev) => [...prev, cleanName]);
      }

      closeDepartmentModal();
      setDepartmentPage(1);
    } catch (error) {
      console.error("Department save error:", error);
      alert(error.message || "Department could not be saved to MongoDB.");
    }
  };

  const requestDepartmentDelete = (name) => {
    const assignedCount = employees.filter(
      (emp) => emp.department === name
    ).length;

    if (assignedCount > 0) {
      alert(
        `Cannot delete "${name}" because ${assignedCount} employee(s) are assigned to it. Move those employees to another department first.`
      );
      return;
    }

    setDepartmentDeleteTarget(name);
  };

  const confirmDepartmentDelete = async () => {
    if (!departmentDeleteTarget) return;

    // A department can be deleted only when it has zero assigned employees.
    const assignedCount = employees.filter(
      (emp) => emp.department === departmentDeleteTarget
    ).length;

    if (assignedCount > 0) {
      alert(
        `Cannot delete "${departmentDeleteTarget}" because ${assignedCount} employee(s) are assigned to it. Move those employees to another department first.`
      );
      setDepartmentDeleteTarget(null);
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE}/departments/${encodeURIComponent(departmentDeleteTarget)}`,
        { method: "DELETE" }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Department delete failed.");

      setDepartments((prev) =>
        prev.filter((name) => name !== departmentDeleteTarget)
      );
      setDepartmentDeleteTarget(null);
    } catch (error) {
      console.error("Department delete error:", error);
      alert(error.message || "Department could not be deleted from MongoDB.");
    }
  };

  const exportCSV = () => {
    // Export every employee record, not only the current page.
    // UTF-8 BOM helps Microsoft Excel display Unicode text correctly.
    const columnValue = (emp, key) => key === "salary" ? emp.salary : emp[key];
    const exportColumns = employeeListColumnOrder;
    const headers = exportColumns.map((key) => employeeColumnLabels[key] || key.toUpperCase());

    const escapeCSVValue = (value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`;

    const exportEmployees = sortRows(employees, currentSort.key, currentSort.direction);
    const rows = exportEmployees.map((emp) => exportColumns.map((key) => columnValue(emp, key)));

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCSVValue).join(","))
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "Employee-Records.csv";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();

    // Revoke only after the browser has started the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintEmployees = () => {
    // Opens the browser's native Print Preview / Print dialog.
    window.focus();
    window.print();
  };

  const handleSaveEmployeesPDF = () => {
    // Build a real PDF containing every employee, in the active account's
    // saved row order, then open that PDF directly in the browser viewer.
    const pdfWindow = window.open("", "_blank");
    if (!pdfWindow) {
      alert("Please allow pop-ups for this site to open the employee PDF.");
      return;
    }

    const toPdfText = (value) => {
      // The built-in PDF Helvetica font supports WinAnsi. Keep the PDF valid
      // for names containing unsupported Unicode characters as well.
      const normalized = String(value ?? "—").normalize("NFKD");
      return normalized
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\x20-\x7E]/g, "?")
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)");
    };

    const drawText = (text, x, y, size = 8, font = "F1") =>
      `BT /${font} ${size} Tf ${x} ${y} Td (${toPdfText(text)}) Tj ET\n`;

    const accountName =
      loggedInEmployee?.name ||
      loggedInEmployee?.fullName ||
      loggedInEmployee?.employeeName ||
      loggedInEmployee?.email ||
      "Administrator";
    const pdfEmployees = sortRows(employees, currentSort.key, currentSort.direction);
    const rowsPerPage = 25;
    const pageCount = Math.max(1, Math.ceil(pdfEmployees.length / rowsPerPage));
    const pageStreams = [];

    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const pageEmployees = pdfEmployees.slice(
        pageIndex * rowsPerPage,
        (pageIndex + 1) * rowsPerPage
      );
      let content = "0.12 0.16 0.23 rg\n";
      content += drawText("ELITE HR - EMPLOYEE RECORDS", 42, 800, 17, "F2");
      content += drawText("Employee Directory", 42, 781, 10);
      content += drawText(`Account: ${accountName}`, 42, 763, 9);
      content += drawText(`Total Employees: ${employees.length}`, 430, 763, 9);
      content += drawText(`Page ${pageIndex + 1} of ${pageCount}`, 500, 800, 8);

      // Table heading and separator.
      content += "0.90 0.93 0.97 rg 42 727 511 22 re f\n";
      content += "0.65 0.69 0.75 RG 0.6 w 42 727 511 22 re S\n";
      content += "0.12 0.16 0.23 rg\n";
      const pdfColumnWidths = employeeListColumnOrder.length ? 480 / employeeListColumnOrder.length : 480;
      content += drawText("No.", 49, 735, 8, "F2");
      employeeListColumnOrder.forEach((key, columnIndex) => {
        const x = 78 + columnIndex * pdfColumnWidths;
        content += drawText((employeeColumnLabels[key] || key.toUpperCase()).slice(0, 22), x, 735, 7, "F2");
      });

      pageEmployees.forEach((emp, rowIndex) => {
        const y = 727 - (rowIndex + 1) * 23;
        if (rowIndex % 2 === 1) {
          content += "0.97 0.98 0.99 rg 42 " + (y - 1) + " 511 23 re f\n";
        }
        content += "0.78 0.81 0.86 RG 0.35 w 42 " + (y - 1) + " 511 23 re S\n";
        content += "0.12 0.16 0.23 rg\n";
        content += drawText(String(pageIndex * rowsPerPage + rowIndex + 1), 49, y + 7, 7);
        employeeListColumnOrder.forEach((key, columnIndex) => {
          const x = 78 + columnIndex * pdfColumnWidths;
          const value = key === "salary" ? `INR ${Number(emp.salary || 0).toLocaleString("en-IN")}` : (emp[key] || "—");
          content += drawText(String(value).slice(0, 24), x, y + 7, 7);
        });
      });
      pageStreams.push(content);
    }

    // Assemble a standards-compliant PDF using built-in Helvetica fonts.
    const objects = [];
    const pageObjectIds = pageStreams.map((_, index) => 3 + index * 2);
    const fontObjectId = 3 + pageStreams.length * 2;
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageStreams.length} >>`;

    pageStreams.forEach((stream, index) => {
      const pageId = pageObjectIds[index];
      const streamId = pageId + 1;
      objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontObjectId} 0 R /F2 ${fontObjectId + 1} 0 R >> >> /Contents ${streamId} 0 R >>`;
      objects[streamId] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
    });
    objects[fontObjectId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[fontObjectId + 1] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

    let pdf = "%PDF-1.4\n%ELITEHR\n";
    const offsets = [0];
    for (let objectId = 1; objectId < objects.length; objectId += 1) {
      offsets[objectId] = pdf.length;
      pdf += `${objectId} 0 obj\n${objects[objectId]}\nendobj\n`;
    }
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let objectId = 1; objectId < objects.length; objectId += 1) {
      pdf += `${String(offsets[objectId]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    const pdfBlob = new Blob([pdf], { type: "application/pdf" });
    const pdfUrl = URL.createObjectURL(pdfBlob);
    pdfWindow.location.href = pdfUrl;
    // Keep the object URL alive while the browser PDF viewer is displaying it.
    window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);
  };

  const menuItems = [
    { name: "Dashboard", icon: "▦" },
    { name: "Employees", icon: "♙" },
    { name: "Chat", icon: "▣" },
    { name: "Departments", icon: "▤" },
    { name: "Salary Management", icon: "₹" },
  ];

  // LIVE BAR CHART SCALE AND COLORS
  const chartBarColors = {
    IT: "#0ea5e9",
    Developer: "#8b5cf6",
    HR: "#10b981",
    Marketing: "#f59e0b",
    Manager: "#06b6d4",
  };

  const chartMaxCount = Math.max(
    10,
    Math.ceil(
      Math.max(...departmentStats.map((dept) => dept.count), 0) / 2
    ) * 2
  );

  // Responsive chart: every department shares the available screen width.
  // This keeps all bars visible without a horizontal scrollbar.
  const chartSvgWidth = 1000;
  const chartPlot = {
    left: 62,
    right: 980,
    top: 45,
    bottom: 330,
  };
  const chartSlotWidth =
    (chartPlot.right - chartPlot.left) / Math.max(departmentStats.length, 1);
  const chartBarWidth = Math.min(125, chartSlotWidth * 0.62);

  const chartPlotHeight = chartPlot.bottom - chartPlot.top;
  const chartTickStep = chartMaxCount / 5;

  if (showLoginPage) {
    return (
      <div className="ea-login">
        <style>{`
          @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@1,700;1,800&display=swap');
          .ea-login{min-height:100vh;display:grid;grid-template-columns:minmax(0,1.12fr) minmax(470px,.88fr);font-family:'DM Sans',system-ui,sans-serif;color:#f8fafc;background:#060910;overflow:hidden;position:relative}
          .ea-left{position:relative;isolation:isolate;min-height:100vh;padding:38px clamp(28px,5vw,86px);display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(ellipse at 18% 18%,rgba(240,202,105,.19),transparent 32%),radial-gradient(ellipse at 82% 76%,rgba(184,139,46,.18),transparent 36%),linear-gradient(135deg,#080c14 0%,#0b111d 50%,#151d2a 100%);overflow:hidden}
          .ea-left:before,.ea-left:after{content:"";position:absolute;z-index:-1;border-radius:50%;pointer-events:none}
          .ea-left:before{width:480px;height:480px;left:-280px;top:28%;border:1px solid rgba(230,190,82,.18);box-shadow:0 0 0 35px rgba(230,190,82,.035),0 0 0 75px rgba(230,190,82,.02)}
          .ea-left:after{width:340px;height:340px;right:-210px;top:-170px;background:linear-gradient(135deg,#f3d77e,#9c7424);opacity:.10}
          .ea-brand{display:flex;align-items:center;gap:15px;z-index:1}
          .ea-crown{width:64px;height:64px;display:grid;place-items:center;border-radius:20px;background:linear-gradient(145deg,#fff0b2 0%,#e6c15d 45%,#a87920 100%);color:#10131a;font-size:42px;box-shadow:0 12px 34px rgba(212,175,55,.28),inset 0 1px 0 rgba(255,255,255,.75);border:1px solid rgba(255,231,160,.65)}
          .ea-brand-title{font-size:clamp(30px,3.5vw,49px);font-weight:800;letter-spacing:-2.5px;line-height:1;color:#f8fafc}
          .ea-brand-title span{color:#e8c45f}
          .ea-tagline{font-size:13px;letter-spacing:4px;font-weight:800;color:#c7a84b;margin-top:9px}
          .ea-hero{position:relative;z-index:1;text-align:center;max-width:760px;margin:24px auto;width:100%}
          .ea-login-pills{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:20px auto 0}.ea-login-pills span{font-size:9px;font-weight:800;letter-spacing:1.1px;color:#e6c45e;border:1px solid rgba(226,190,91,.22);background:rgba(226,190,91,.055);border-radius:99px;padding:8px 11px}.ea-eyebrow{display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(226,190,91,.32);background:rgba(226,190,91,.07);padding:9px 16px;border-radius:99px;color:#e6c45e;font-size:12px;font-weight:800;letter-spacing:1.8px;text-transform:uppercase}
          .ea-headline{font-family:'Playfair Display',Georgia,serif;font-size:clamp(52px,6.2vw,92px);line-height:1.04;letter-spacing:-2.6px;margin:27px 0 16px;color:#fff;font-style:italic;text-shadow:0 12px 34px rgba(0,0,0,.28)}
          .ea-headline span{background:linear-gradient(90deg,#fff0b0,#d8ad43 55%,#a87920);-webkit-background-clip:text;background-clip:text;color:transparent}
          .ea-subtitle{font-size:clamp(16px,1.55vw,21px);font-weight:600;color:#c2cad6;margin:0}
          .ea-art-wrap{height:clamp(205px,29vh,292px);display:flex;align-items:center;justify-content:center;position:relative;margin:18px auto 10px;width:min(450px,92%)}
          .ea-orbit{position:absolute;width:252px;height:252px;border:1px dashed rgba(244,207,111,.48);border-radius:50%;animation:ea-spin 32s linear infinite;box-shadow:0 0 0 22px rgba(225,184,76,.035),0 0 65px rgba(218,174,57,.10)}
          .ea-orbit:before,.ea-orbit:after{content:"✦";position:absolute;color:#e4bd57;font-size:22px}
          .ea-orbit:before{top:15px;right:27px}.ea-orbit:after{bottom:18px;left:20px}
          .ea-glow{position:absolute;width:210px;height:70px;bottom:12px;border-radius:50%;background:rgba(218,174,57,.2);filter:blur(24px)}
          .ea-person{position:relative;z-index:2;font-size:clamp(115px,13vw,178px);line-height:1;filter:drop-shadow(0 18px 12px rgba(0,0,0,.48));transform:translateY(-4px)}
          .ea-laptop{position:absolute;z-index:3;bottom:4px;width:224px;height:98px;border-radius:17px 17px 6px 6px;background:linear-gradient(145deg,#fff0b1 0%,#d9b653 48%,#9b7020 100%);border:5px solid rgba(255,255,255,.22);box-shadow:0 22px 42px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.55);display:grid;place-items:center;color:#18202b;font-size:31px}
          .ea-laptop:after{content:"";position:absolute;bottom:-11px;left:-17px;right:-17px;height:11px;border-radius:0 0 13px 13px;background:linear-gradient(90deg,#8e6a21,#f2d77e,#9d7729)}
          .ea-quote{font-size:19px;line-height:1.55;font-weight:800;font-style:italic;color:#e8edf4;margin-top:13px}
          .ea-quote span{color:#e5bf59}
          .ea-footer{z-index:1;display:flex;justify-content:space-between;gap:12px;align-items:center;color:#d8b652;font-size:11px;font-weight:800;letter-spacing:1.4px}
          .ea-footer span:last-child{color:#8993a3}
          .ea-right{position:relative;display:flex;align-items:center;justify-content:center;padding:clamp(24px,4.5vw,70px);background:radial-gradient(circle at 85% 12%,rgba(226,190,91,.22),transparent 31%),radial-gradient(circle at 8% 90%,rgba(172,126,39,.13),transparent 34%),linear-gradient(145deg,#171f2d 0%,#0d1420 52%,#070a10 100%);overflow:hidden}
          .ea-right:before,.ea-right:after{content:"";position:absolute;border:1px solid rgba(224,190,91,.18);border-radius:50%;pointer-events:none}
          .ea-right:before{width:500px;height:500px;right:-280px;top:-230px;box-shadow:0 0 0 35px rgba(224,190,91,.035),0 0 0 75px rgba(224,190,91,.02)}
          .ea-right:after{width:380px;height:380px;left:-270px;bottom:-220px;box-shadow:0 0 0 35px rgba(224,190,91,.025)}
          .ea-card{position:relative;z-index:1;width:min(540px,100%);padding:clamp(30px,3.5vw,52px);border:1px solid rgba(237,204,112,.42);border-radius:32px;background:linear-gradient(150deg,rgba(27,37,52,.98),rgba(11,17,27,.99) 70%);box-shadow:0 34px 100px rgba(0,0,0,.58),0 0 0 8px rgba(226,190,91,.035),inset 0 1px 0 rgba(255,255,255,.08);text-align:left;backdrop-filter:blur(18px)}
          .ea-card:before{content:'';position:absolute;left:12%;right:12%;top:-1px;height:2px;border-radius:9px;background:linear-gradient(90deg,transparent,#f5dc8c,#b98c2d,transparent);box-shadow:0 0 22px rgba(230,190,82,.6)}
          .ea-card-top{text-align:center}.ea-card-kicker{margin:-7px 0 12px;color:#d8b652;font-size:10px;font-weight:800;letter-spacing:2.2px}
          .ea-autofill-trap{position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none}
          .ea-icon{width:86px;height:86px;margin:0 auto 20px;border-radius:27px;display:grid;place-items:center;color:#151923;font-size:36px;background:linear-gradient(145deg,#fff0b2 0%,#e4c15f 48%,#a87920 100%);box-shadow:0 16px 36px rgba(198,155,45,.28),inset 0 1px 0 rgba(255,255,255,.7);border:1px solid rgba(255,238,183,.6)}
          .ea-card h2{font-size:clamp(31px,3vw,43px);letter-spacing:-1.8px;line-height:1.1;margin:0;color:#f8fafc;font-weight:800}
          .ea-card h2 span{color:#e7c35e}
          .ea-card-desc{margin:10px 0 27px;color:#aeb8c8;font-size:15px}
          .ea-field-label{display:block;margin:17px 0 8px;color:#e4c15c;font-size:13px;font-weight:800;letter-spacing:.5px}
          .ea-field{height:66px;display:flex;align-items:center;gap:14px;padding:0 19px;border:1.5px solid #465267;border-radius:17px;background:linear-gradient(145deg,#0a111c,#101927);transition:.22s;box-shadow:inset 0 2px 5px rgba(0,0,0,.24),0 1px 0 rgba(255,255,255,.025)}
          .ea-field:focus-within{border-color:#d9b34d;box-shadow:0 0 0 4px rgba(217,179,77,.12);background:#0d1420}
          .ea-field-icon{font-size:20px;color:#e2bd59;min-width:22px;text-align:center}
          .ea-field input{width:100%;min-width:0;border:0;outline:0;background:transparent;font:500 16px 'DM Sans',sans-serif;color:#f7f8fa}
          .ea-field input::placeholder{color:#758196}
          .ea-eye{border:0;background:transparent;color:#d9bd70;font-size:20px;cursor:pointer;padding:5px}
          .ea-options{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:17px 0 23px;font-size:13px}
          .ea-remember{display:flex;align-items:center;gap:8px;color:#c6cfdb;font-weight:600}
          .ea-remember input{width:17px;height:17px;accent-color:#d7ae43}
          .ea-forgot{border:0;background:none;color:#e5c15d;font:700 13px 'DM Sans',sans-serif;cursor:pointer;padding:4px}
          .ea-submit{width:100%;height:66px;border:1px solid rgba(255,238,183,.55);border-radius:17px;color:#17140b;background:linear-gradient(105deg,#fff0ae 0%,#e5c15c 42%,#bd8d2d 100%);font:800 17px 'DM Sans',sans-serif;letter-spacing:.25px;cursor:pointer;box-shadow:0 16px 34px rgba(186,143,43,.27),inset 0 1px 0 rgba(255,255,255,.7);transition:transform .22s,box-shadow .22s,filter .22s}
          .ea-submit:hover{transform:translateY(-3px);filter:brightness(1.06);box-shadow:0 21px 40px rgba(186,143,43,.36)}
          .ea-submit:disabled{opacity:.65;cursor:wait;transform:none}
          .ea-error{padding:12px 14px;border-radius:12px;background:#351b20;border:1px solid #81404a;color:#ffb8bd;font-size:13px;margin:0 0 15px}
          .ea-divider{display:flex;align-items:center;gap:12px;color:#788496;font-size:11px;font-weight:800;letter-spacing:2px;margin:21px 0 15px}
          .ea-divider:before,.ea-divider:after{content:"";height:1px;flex:1;background:#303949}
          .ea-contact{display:flex;align-items:center;justify-content:center;gap:9px;color:#e3bd57;font-size:14px;font-weight:800;text-decoration:none}
          .ea-contact small{display:block;color:#8995a7;font-size:11px;font-weight:500;margin-top:3px}
          @keyframes ea-spin{to{transform:rotate(360deg)}}
          @media(max-width:900px){.ea-login{grid-template-columns:1fr}.ea-left{min-height:520px;padding:26px 25px}.ea-right{padding:28px 18px}.ea-art-wrap{height:190px}.ea-person{font-size:125px}.ea-laptop{width:170px;height:72px}.ea-footer{margin-top:18px}}
          @media(max-width:480px){.ea-login-pills{gap:5px;margin-top:14px}.ea-login-pills span{font-size:8px;padding:7px 8px}.ea-left{min-height:450px;padding:22px 18px}.ea-brand-title{font-size:31px}.ea-crown{width:48px;height:48px;font-size:32px}.ea-tagline{font-size:10px;letter-spacing:2.5px}.ea-headline{font-size:47px}.ea-art-wrap{height:155px}.ea-person{font-size:105px}.ea-laptop{width:145px;height:61px;font-size:23px}.ea-quote{font-size:16px}.ea-card{padding:27px 21px;border-radius:23px}.ea-options{font-size:12px}}
          @media(prefers-reduced-motion:reduce){.ea-orbit{animation:none}.ea-submit{transition:none}}
        `}</style>

        <section className="ea-left">
          <div className="ea-brand">
            <div className="ea-crown">♛</div>
            <div>
              <div className="ea-brand-title">ELITE <span>HR</span></div>
              <div className="ea-tagline">MANAGEMENT SYSTEM</div>
            </div>
          </div>

          <div className="ea-hero">
            <div className="ea-eyebrow">✦ YOUR WORKDAY STARTS HERE</div>
            <h1 className="ea-headline">Welcome <span>Back!</span></h1>
            <p className="ea-subtitle">A smarter way to manage your workday.</p>
            <div className="ea-login-pills"><span>✦ SMARTER WORKFLOWS</span><span>♛ PEOPLE FIRST</span><span>◆ SECURE ACCESS</span></div>
            <div className="ea-art-wrap" aria-hidden="true">
              <div className="ea-orbit" />
              <div className="ea-glow" />
              <div className="ea-person">👩🏻‍💻</div>
              <div className="ea-laptop">▦</div>
            </div>
            <div className="ea-quote">“Together we build<br/><span>a brighter</span> future.”</div>
          </div>

          <div className="ea-footer">
            <span>DREAM BIG • ACHIEVE MORE</span>
            <span>ELITE HR ©</span>
          </div>
        </section>

        <section className="ea-right">
          <form className="ea-card" onSubmit={handleEmployeeLogin} autoComplete="off">
            {/* Decoy fields help stop Chrome from autofilling previously saved credentials. */}
            <div className="ea-autofill-trap" aria-hidden="true">
              <input type="text" name="username" autoComplete="username" tabIndex={-1} />
              <input type="password" name="password" autoComplete="current-password" tabIndex={-1} />
            </div>
            <div className="ea-card-top">
              <div className="ea-icon">♟</div>
              <div className="ea-card-kicker">WELCOME TO YOUR WORKSPACE</div>
              <h2>Employee <span>Login</span></h2>
              <p className="ea-card-desc">Welcome back! Please sign in to your account.</p>
            </div>

            {loginError && <div className="ea-error" role="alert">{loginError}</div>}

            <label className="ea-field-label" htmlFor="ea-email">EMAIL ADDRESS</label>
            <div className="ea-field">
              <span className="ea-field-icon">✉</span>
              <input id="ea-email" name="ea-login-email-field" type="email" value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Enter your email address" autoComplete="off" required />
            </div>

            <label className="ea-field-label" htmlFor="ea-password">PASSWORD</label>
            <div className="ea-field">
              <span className="ea-field-icon">♙</span>
              <input id="ea-password" name="ea-login-password-field" type={showLoginPassword ? "text" : "password"}
                value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password" autoComplete="new-password" required />
              <button type="button" className="ea-eye"
                onClick={() => setShowLoginPassword(v => !v)}
                aria-label={showLoginPassword ? "Hide password" : "Show password"}>
                {showLoginPassword ? "◉" : "◎"}
              </button>
            </div>

            <div className="ea-options">
              <label className="ea-remember">
                <input type="checkbox" checked={rememberLogin}
                  onChange={(e) => setRememberLogin(e.target.checked)} />
                Remember me
              </label>
              <button type="button" className="ea-forgot"
                onClick={() => alert("Please contact your admin to reset your password.")}>
                Forgot password?
              </button>
            </div>

            <button className="ea-submit" type="submit" disabled={loginLoading}>
              {loginLoading ? "Signing in..." : "↗  Sign in to Dashboard"}
            </button>

            <div className="ea-divider">NEED HELP?</div>
            <div className="ea-contact">
              <span>◉</span>
              <span>Contact Admin<small>Ask your administrator for login support</small></span>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // Show the real attachment size in KB, MB, or GB. Older saved messages
  // may not have a size field, so estimate it from their stored data URL.
  const getChatAttachmentSizeLabel = (attachment) => {
    if (!attachment) return "";
    let bytes = Number(attachment.size) || 0;
    if (bytes <= 0 && typeof attachment.data === "string" && attachment.data.startsWith("data:")) {
      const commaIndex = attachment.data.indexOf(",");
      if (commaIndex >= 0) {
        const base64 = attachment.data.slice(commaIndex + 1);
        const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
        bytes = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
      }
    }
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    if (bytes < 1024 * 1024) {
      const kb = bytes / 1024;
      return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
    }
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  return (
    <div className="app-layout">
      <style>{`
        /* Only the Employee List records scroll; its column headings stay visible. */
        .employee-records-scroll {
          max-height: 430px;
          overflow-y: auto;
          overflow-x: auto;
          position: relative;
        }

        .employee-records-scroll thead th {
          position: sticky;
          top: 0;
          z-index: 5;
          background: #1b2a41;
        }

        /* Add/Edit modal: title and action area stay fixed; only form content scrolls. */
        .crud-modal-overlay {
          position: fixed;
          inset: 0;
          z-index: 100000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          background: rgba(2, 8, 23, 0.78);
          backdrop-filter: blur(7px);
        }

        .crud-modal {
          display: flex;
          flex-direction: column;
          width: min(680px, 100%);
          max-height: 88vh;
          overflow: hidden;
          border: 1px solid #3475d5;
          border-radius: 18px;
          background: linear-gradient(135deg, #142447, #101a35);
          color: #fff;
          box-shadow: 0 24px 75px rgba(0,0,0,.55);
        }

        .crud-modal-header {
          flex: 0 0 auto;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          padding: 23px 25px;
          border-bottom: 1px solid rgba(148,163,184,.2);
          background: #172846;
        }

        .crud-modal-header h2 {
          margin: 6px 0;
          color: #fff;
        }

        .crud-modal-header p {
          margin: 0;
          color: #aab8d4;
        }

        .crud-modal-close {
          flex: 0 0 auto;
          border: 0;
          border-radius: 8px;
          padding: 9px 12px;
          color: #fff;
          background: #dc3545;
          cursor: pointer;
        }

        .crud-modal-body {
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          padding: 24px 25px;
          overscroll-behavior: contain;
        }

        .crud-modal-actions {
          position: sticky;
          bottom: -24px;
          margin: 22px -25px -24px;
          padding: 16px 25px;
          background: #142447;
          border-top: 1px solid rgba(148,163,184,.2);
        }

        /* Department detail popup: title/search/pagination remain fixed; records scroll. */
        .department-records-scroll {
          flex: 1 1 0%;
          min-height: 0;
          height: 0;
          overflow-y: auto;
          overflow-x: auto;
          overscroll-behavior: contain;
          scroll-behavior: smooth;
          position: relative;
        }

        .department-records-scroll thead th {
          position: sticky;
          top: 0;
          z-index: 6;
          background: #1b2a41;
        }

        /* Departments page: dark navy and gold card design */
        .department-page-controls {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          margin: 0 0 24px;
        }

        .department-page-controls .dept-sort-btn {
          border: 1px solid #9b792c;
          border-radius: 9px;
          padding: 12px 18px;
          background: #0b101a;
          color: #f7c94b;
          font-weight: 800;
          cursor: pointer;
        }

        .department-page-controls .dept-sort-btn:hover {
          background: #292315;
        }

        .department-search-input,
        .department-filter-select,
        .department-page-size {
          border: 1px solid #46536a;
          border-radius: 9px;
          padding: 12px 14px;
          background: #111a2a;
          color: #e8edf7;
          outline: none;
        }

        .department-search-input {
          flex: 1;
          min-width: 210px;
        }

        .department-search-input:focus,
        .department-filter-select:focus,
        .department-page-size:focus {
          border-color: #d6ad43;
        }

        .department-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 22px;
        }

        .department-card {
          min-width: 0;
          padding: 32px;
          border: 1px solid #2b3a52;
          border-radius: 16px;
          background: linear-gradient(145deg,#172235 0%,#111927 100%);
          box-shadow: 0 10px 25px rgba(0,0,0,.16);
          color: #e8edf7;
          cursor: pointer;
          transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
        }

        .department-card:hover {
          transform: translateY(-3px);
          border-color: #9b792c;
          box-shadow: 0 14px 30px rgba(0,0,0,.25);
        }

        .department-card:focus-visible {
          outline: 2px solid #f7c94b;
          outline-offset: 3px;
        }

        .department-card .dept-icon {
          width: 56px;
          height: 56px;
          display: grid;
          place-items: center;
          border-radius: 15px;
          margin-bottom: 22px;
          background: #40351c;
          color: #f6c84d;
          font-size: 27px;
        }

        .department-card h2 {
          margin: 0 0 8px;
          color: #ffd15a;
          font-size: 23px;
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        .department-card p {
          margin: 0 0 18px;
          color: #b8c6dc;
          font-size: 14px;
        }

        .department-card .dept-progress {
          width: 100%;
          height: 6px;
          overflow: hidden;
          border-radius: 20px;
          background: #354154;
        }

        .department-card .dept-progress > div {
          height: 100%;
          border-radius: 20px;
          background: linear-gradient(90deg,#b88b2c,#f8d879);
          transition: width .3s ease;
        }

        .department-card-actions {
          display: flex;
          gap: 11px;
          margin-top: 20px;
        }

        .department-card-actions button {
          flex: 1;
          min-width: 0;
          border-radius: 10px;
          padding: 13px 10px;
          cursor: pointer;
          font-weight: 800;
          font-size: 16px;
          transition: transform .15s ease,filter .15s ease;
        }

        .department-card-actions button:hover {
          transform: translateY(-1px);
          filter: brightness(1.12);
        }

        .department-card-actions .dept-edit-btn {
          background: rgba(14,165,233,.17);
          border: 1px solid #0879a9;
          color: #65caff;
        }

        .department-card-actions .dept-delete-btn {
          background: rgba(239,68,68,.13);
          border: 1px solid #a62d3c;
          color: #ff8f98;
        }

        .department-pagination {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          flex-wrap: wrap;
          margin-top: 24px;
          padding: 17px 0;
          color: #aebbd0;
          font-size: 13px;
        }

        .department-pagination-buttons {
          display: flex;
          align-items: center;
          gap: 7px;
          flex-wrap: wrap;
        }

        .department-pagination-buttons button {
          min-width: 38px;
          padding: 9px 12px;
          border: 1px solid #39465b;
          border-radius: 8px;
          background: #111a2a;
          color: #dce5f3;
          cursor: pointer;
        }

        .department-pagination-buttons button.active {
          border-color: #d8b44f;
          background: #b88b2c;
          color: #111827;
          font-weight: 800;
        }

        .department-pagination-buttons button:disabled {
          opacity: .4;
          cursor: not-allowed;
        }

        @media (max-width: 1050px) {
          .department-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 650px) {
          .department-grid {
            grid-template-columns: 1fr;
          }

          .department-card {
            padding: 23px;
          }

          .department-page-controls {
            align-items: stretch;
          }

          .department-page-controls > * {
            width: 100%;
          }
        }

        .department-modal {
          width: min(520px,100%);
        }

        .department-modal .crud-modal-body label {
          display: block;
          margin-bottom: 9px;
          color: #cbd5e1;
          font-weight: 700;
        }

        .department-modal .crud-modal-body input {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid #45618e;
          border-radius: 9px;
          padding: 13px 14px;
          background: #0e1b34;
          color: #fff;
          font-size: 15px;
          outline: none;
        }

        .department-modal .crud-modal-body input:focus {
          border-color: #60a5fa;
          box-shadow: 0 0 0 3px rgba(96,165,250,.15);
        }

        @media (max-width: 600px) {
          .crud-modal-overlay {
            padding: 10px;
          }

          .crud-modal-header,
          .crud-modal-body {
            padding-left: 17px;
            padding-right: 17px;
          }

          .crud-modal-actions {
            margin-left: -17px;
            margin-right: -17px;
            padding-left: 17px;
            padding-right: 17px;
          }
        }
      `}</style>

      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">♛</div>
          <div>
            <h2>ELITE HR</h2>
            <span>MANAGEMENT SYSTEM</span>
          </div>
        </div>

        <div className="menu-heading">MAIN MENU</div>

        <nav>
          {menuItems.map((item) => (
            <button
              key={item.name}
              className={`menu-item ${
                activeMenu === item.name ? "active" : ""
              }`}
              onClick={() => {
                setActiveMenu(item.name);
                setShowForm(false);
                setEditingId(null);
                setForm(emptyForm);
              }}
            >
              <span className="menu-icon">{item.icon}</span>
              {item.name}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="admin-avatar">A</div>
          <div>
            <h4>Admin Panel</h4>
            <span>Administrator</span>
          </div>
          <span className="online-dot"></span>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="main-content">
        <header className="topbar">
          <div>
            <h3>Employee Management</h3>
            <p>Manage your organization efficiently</p>
          </div>

          <div className="topbar-right" style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <span className="date-label">✦ Management Portal</span>
            <button type="button" onClick={() => { setLoginError(""); setLoginEmail(""); setLoginPassword(""); setRememberLogin(false); setShowLoginPassword(false); setShowLoginPage(true); }}
              style={{border:"1px solid #d6b453",borderRadius:"12px",padding:"12px 20px",background:"linear-gradient(135deg,#f1d47d,#b88b2e)",color:"#111827",fontWeight:900,fontSize:"18px",cursor:"pointer"}}>
              {isLoggedIn ? (loggedInEmployee?.name || loggedInEmployee?.fullName || loggedInEmployee?.employeeName || loggedInEmployee?.email || "Employee") : "↪ Login"}
            </button>
            <div style={{ position: "relative" }}>
              <button type="button" onClick={() => { setNotificationOpen((open) => !open); loadNotificationFeed(); loadCallHistory(); }} aria-label="Notifications" title="Message and call notifications" style={{ position: "relative", border: "1px solid #e5e7eb", borderRadius: 12, padding: "10px 13px", background: "#fff", fontSize: 20, cursor: "pointer" }}>
                🔔
                {unreadNotificationCount > 0 && <span style={{ position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, padding: "0 4px", borderRadius: 20, background: "#ef4444", color: "#fff", fontSize: 10, fontWeight: 900, display: "grid", placeItems: "center" }}>{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</span>}
              </button>
              {notificationOpen && <div style={{ position: "absolute", right: 0, top: 48, zIndex: 5000, width: 340, maxHeight: 420, overflowY: "auto", background: "#fff", border: "1px solid #e5e7eb", borderRadius: 14, boxShadow: "0 12px 35px rgba(15,23,42,.18)", padding: 12 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
                  <strong style={{ color: "#172033", fontSize: 13 }}>Unread Messages & Missed Calls</strong>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" onClick={markAllNotificationsRead} disabled={!notificationItems.length} style={{ border: "1px solid #bfdbfe", borderRadius: 7, padding: "5px 7px", background: "#eff6ff", color: "#1d4ed8", fontSize: 10, fontWeight: 800, cursor: "pointer" }}>Read all</button>
                    <button type="button" onClick={() => clearNotification()} disabled={!notificationItems.length} style={{ border: "1px solid #fecaca", borderRadius: 7, padding: "5px 7px", background: "#fef2f2", color: "#b91c1c", fontSize: 10, fontWeight: 800, cursor: "pointer" }}>Clear all</button>
                  </div>
                </div>
                {notificationItems.length === 0 ? <p style={{ color: "#94a3b8", fontSize: 13 }}>No notifications yet.</p> : notificationItems.map((item) => {
                  const unread = !item.isRead;
                  const isCall = item.type === "call";
                  const incoming = isCall ? String(item.recipientId) === String(currentChatUserId) : true;
                  const otherName = isCall ? (incoming ? item.callerName : item.recipientName) : item.fromName;
                  const callLabel = isCall ? `${item.kind === "video" ? "📹 Video" : "📞 Voice"} Missed Call` : "💬 New Message";
                  return <div role="button" tabIndex={0} key={item.id} onClick={() => openNotificationItem(item)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") openNotificationItem(item); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 8px", border: 0, borderTop: "1px solid #f1f5f9", borderRadius: 8, background: unread ? "#eff6ff" : "#fff", cursor: "pointer", color: "#172033" }}>
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}><strong style={{ fontSize: 12 }}>{callLabel}</strong>{unread && <span style={{ width: 8, height: 8, flexShrink: 0, borderRadius: 20, background: "#2563eb" }} />}</span>
                    <span style={{ display: "block", color: "#475569", fontSize: 12, marginTop: 4 }}>{isCall ? `${incoming ? "From" : "To"} ${otherName || "Employee"}` : `From ${otherName || "Employee"}`}</span>
                    {isCall && <span style={{ display: "block", color: item.status === "missed" ? "#dc2626" : "#64748b", fontSize: 11, marginTop: 3 }}>From: {item.callerName} · To: {item.recipientName}</span>}
                    {!isCall && <span style={{ display: "block", color: "#64748b", fontSize: 11, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.text || "New message"}</span>}
                    <span style={{ display: "block", color: "#94a3b8", fontSize: 10, marginTop: 4 }}>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "Time unavailable"} · Unread</span>
                    <span style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 7 }} onClick={(event) => event.stopPropagation()}>
                      <button type="button" onClick={() => openNotificationItem(item)} style={{ border: "1px solid #bfdbfe", borderRadius: 6, padding: "4px 8px", background: "#eff6ff", color: "#1d4ed8", fontSize: 10, fontWeight: 800, cursor: "pointer" }}>Read</button>
                      <button type="button" onClick={() => clearNotification(item)} style={{ border: "1px solid #fecaca", borderRadius: 6, padding: "4px 8px", background: "#fff1f2", color: "#be123c", fontSize: 10, fontWeight: 800, cursor: "pointer" }}>Clear</button>
                    </span>
                  </div>;
                })}
              </div>}
            </div>
            <button type="button" onClick={() => { setIsLoggedIn(false); setLoggedInEmployee(null); localStorage.removeItem("eliteEmployeeEmail"); setShowLoginPage(true); setLoginEmail(""); setLoginPassword(""); setRememberLogin(false); setShowLoginPassword(false); setLoginError(""); }}
              style={{border:"1px solid #ef6b75",borderRadius:"12px",padding:"12px 20px",background:"linear-gradient(135deg,#ef6672,#bd3545)",color:"#fff",fontWeight:900,fontSize:"18px",cursor:"pointer"}}>
              ⇥ Logout
            </button>
            <div className="profile">{isLoggedIn ? (loggedInEmployee?.name || loggedInEmployee?.fullName || loggedInEmployee?.employeeName || "E").charAt(0).toUpperCase() : "A"}</div>
          </div>
        </header>

        <div className="content-area">
          {/* DASHBOARD */}
          {activeMenu === "Dashboard" && (
            <>
              <div className="welcome-section">
                <div>
                  <span className="eyebrow">OVERVIEW</span>
                  <h1>Dashboard Overview</h1>
                  <p>Welcome back! Here's your company overview.</p>
                </div>

                <button
                  className="primary-btn"
                  onClick={() => {
                    setActiveMenu("Employees");
                    setShowForm(true);
                    setForm(emptyForm);
                    setEditingId(null);
                    setPasswordChanged(false);
                  }}
                >
                  + Add New Employee
                </button>
              </div>

              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-top">
                    <span>Total Employees</span>
                    <div className="stat-icon gold">♙</div>
                  </div>
                  <h2>{employees.length}</h2>
                  <p>Registered employees</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Total Departments</span>
                    <div className="stat-icon blue">▤</div>
                  </div>
                  <h2>{departments.length}</h2>
                  <p>Available departments</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Total Salary</span>
                    <div className="stat-icon green">₹</div>
                  </div>
                  <h2>{formatCurrency(totalSalary)}</h2>
                  <p>Combined employee salary</p>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Active Employees</span>
                    <div className="stat-icon purple">✓</div>
                  </div>
                  <h2>{employees.length}</h2>
                  <p>Currently registered</p>
                </div>
              </div>

              {/* PRESERVED LIVE DEPARTMENT DONUT CHART */
              <section
                className="panel"
                style={{
                  marginBottom: "24px",
                  padding: "24px",
                  background:
                    "radial-gradient(circle at 50% 42%,#102653 0%,#081735 48%,#050d20 100%)",
                  border: "1px solid rgba(40,115,255,.35)",
                  borderRadius: "20px",
                  boxShadow: "inset 0 0 35px rgba(0,102,255,.08),0 18px 45px rgba(0,0,0,.22)",
                  overflow: "hidden",
                }}
              >
                <div className="panel-header" style={{ marginBottom: "28px" }}>
                  <div>
                    <h2>✦ Department Distribution</h2>
                    <p>Click a chart segment or department name to view employees</p>
                  </div>
                  <span
                    style={{
                      color: "#22e6d0",
                      fontSize: "13px",
                      fontWeight: 800,
                      letterSpacing: "1.2px",
                      whiteSpace: "nowrap",
                      padding: "9px 14px",
                      border: "1px solid rgba(34,230,208,.35)",
                      borderRadius: "999px",
                      background: "rgba(13,148,136,.12)",
                      boxShadow: "0 0 18px rgba(34,230,208,.12)",
                    }}
                  >
                    ● LIVE DATA
                  </span>
                </div>

                <style>{`
                  @keyframes premiumDonutReveal {
                    from { stroke-dasharray: 0 600; opacity: .15; }
                    to { opacity: 1; }
                  }
                  @keyframes premiumDonutGlow {
                    0%,100% { opacity:.45; transform:scale(.97); }
                    50% { opacity:.95; transform:scale(1.035); }
                  }
                  @keyframes premiumDonutOrbit {
                    from { transform:rotate(0deg); }
                    to { transform:rotate(360deg); }
                  }
                  @keyframes premiumDonutPulse {
                    0%,100% { transform:scale(1); text-shadow:0 0 12px rgba(70,150,255,.45); }
                    50% { transform:scale(1.055); text-shadow:0 0 28px rgba(80,170,255,.95),0 0 48px rgba(124,58,237,.45); }
                  }
                  .premium-donut-shell {
                    position:relative;
                    isolation:isolate;
                    width:min(460px,86vw);
                    aspect-ratio:1;
                    margin:0 auto;
                    filter:drop-shadow(0 18px 38px rgba(0,0,0,.28));
                  }
                  .premium-donut-shell::before {
                    content:"";
                    position:absolute;
                    inset:7%;
                    border-radius:50%;
                    background:radial-gradient(circle,rgba(0,153,255,.25),rgba(124,58,237,.13) 48%,transparent 72%);
                    filter:blur(22px);
                    animation:premiumDonutGlow 4s ease-in-out infinite;
                    z-index:-1;
                  }
                  .premium-donut-shell::after {
                    content:"";
                    position:absolute;
                    inset:1%;
                    border:1px solid rgba(0,119,255,.24);
                    border-radius:50%;
                    box-shadow:0 0 28px rgba(0,102,255,.12),inset 0 0 25px rgba(0,102,255,.07);
                    pointer-events:none;
                    animation:premiumDonutGlow 4.5s ease-in-out infinite;
                  }
                  .premium-donut-svg { width:100%;height:100%;overflow:visible; }
                  .premium-donut-segment {
                    cursor:pointer;
                    stroke-linecap:butt;
                    animation:premiumDonutReveal 1.45s cubic-bezier(.18,.78,.2,1) both;
                    transition:filter .25s ease,stroke-width .25s ease,opacity .25s ease;
                  }
                  .premium-donut-segment:hover {
                    filter:brightness(1.25) drop-shadow(0 0 12px currentColor);
                    stroke-width:37;
                  }
                  .premium-donut-center {
                    animation:premiumDonutPulse 3s ease-in-out infinite;
                    transform-origin:center;
                  }
                  .premium-donut-legend button {
                    transition:transform .22s ease,border-color .22s ease,background .22s ease,box-shadow .22s ease;
                  }
                  .premium-donut-legend button:hover {
                    transform:translateY(-3px);
                    border-color:rgba(56,189,248,.72) !important;
                    background:linear-gradient(110deg,#18345f,#172443) !important;
                    box-shadow:0 8px 24px rgba(0,0,0,.24),0 0 16px rgba(56,189,248,.13);
                  }
                  @media(max-width:640px) {
                    .premium-donut-shell { width:min(360px,82vw); }
                  }
                  @media(prefers-reduced-motion:reduce) {
                    .premium-donut-shell::before,.premium-donut-shell::after,
                    .premium-donut-segment,.premium-donut-center { animation:none !important; }
                  }
                `}</style>

                {(() => {
                  const donutRadius = 84;
                  const donutCircumference = 2 * Math.PI * donutRadius;
                  const donutGap = 5;
                  let donutOffset = 0;

                  const donutSegments = departmentStats.map((dept, index) => {
                    const portion =
                      employees.length > 0 ? dept.count / employees.length : 0;
                    const dash = portion * donutCircumference;
                    const segment = {
                      ...dept,
                      index,
                      dash,
                      offset: donutOffset,
                      percentage: portion * 100,
                      gradientId: `premium-donut-gradient-${index}`,
                    };
                    donutOffset += dash;
                    return segment;
                  });

                  return (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,300px),1fr))",
                        gap: "30px",
                        alignItems: "center",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minWidth: 0 }}>
                        <div className="premium-donut-shell">
                          <svg
                            className="premium-donut-svg"
                            viewBox="0 0 220 220"
                            role="img"
                            aria-label={`Live donut chart showing ${employees.length} employees across departments`}
                          >
                            <defs>
                              <filter id="premiumDonutSegmentGlow" x="-60%" y="-60%" width="220%" height="220%">
                                <feGaussianBlur stdDeviation="3.5" result="blur" />
                                <feMerge>
                                  <feMergeNode in="blur" />
                                  <feMergeNode in="SourceGraphic" />
                                </feMerge>
                              </filter>
                              {donutSegments.map((segment) => (
                                <linearGradient
                                  key={segment.gradientId}
                                  id={segment.gradientId}
                                  x1="0%" y1="0%" x2="100%" y2="100%"
                                >
                                  <stop offset="0%" stopColor={segment.color} />
                                  <stop offset="100%" stopColor={segment.color} />
                                </linearGradient>
                              ))}
                            </defs>

                            <circle
                              cx="110"
                              cy="110"
                              r={donutRadius}
                              fill="none"
                              stroke="rgba(31,73,139,.34)"
                              strokeWidth="32"
                            />

                            {donutSegments.map((segment) =>
                              segment.count > 0 ? (
                                <circle
                                  key={segment.name}
                                  className="premium-donut-segment"
                                  cx="110"
                                  cy="110"
                                  r={donutRadius}
                                  fill="none"
                                  stroke={`url(#${segment.gradientId})`}
                                  strokeWidth="32"
                                  strokeDasharray={`${Math.max(segment.dash - donutGap, 0)} ${donutCircumference}`}
                                  strokeDashoffset={-segment.offset}
                                  filter="url(#premiumDonutSegmentGlow)"
                                  style={{
                                    color: segment.color,
                                    animationDelay: `${segment.index * 120}ms`,
                                  }}
                                  onClick={() => openChartDetail(segment.name)}
                                >
                                  <title>{`${segment.name}: ${segment.count} employees (${segment.percentage.toFixed(1)}%)`}</title>
                                </circle>
                              ) : null
                            )}

                            <circle
                              cx="110"
                              cy="110"
                              r="59"
                              fill="none"
                              stroke="rgba(0,139,255,.48)"
                              strokeWidth="1.2"
                              style={{ filter: "drop-shadow(0 0 5px rgba(0,153,255,.8))" }}
                            />
                          </svg>

                          <div
                            style={{
                              position: "absolute",
                              inset: "24%",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              justifyContent: "center",
                              textAlign: "center",
                              pointerEvents: "none",
                              borderRadius: "50%",
                              background: "radial-gradient(circle,rgba(4,18,48,.98),rgba(5,17,43,.78) 72%,transparent)",
                            }}
                          >
                            <svg
                              width="42"
                              height="34"
                              viewBox="0 0 48 38"
                              fill="none"
                              aria-hidden="true"
                              style={{ marginBottom: "7px", filter: "drop-shadow(0 0 9px rgba(0,220,255,.8))" }}
                            >
                              <circle cx="24" cy="8" r="7" fill="#08d9f5" />
                              <circle cx="10" cy="13" r="5.5" fill="#08d9f5" />
                              <circle cx="38" cy="13" r="5.5" fill="#08d9f5" />
                              <path d="M10 31c0-7 5.5-12 14-12s14 5 14 12v4H10v-4Z" fill="#08d9f5" />
                              <path d="M1 33v-5c0-5 3.5-8 8-8 2 0 3.5.5 5 1.5-3 2.5-4.5 6-4.5 10V35H1v-2Z" fill="#08d9f5" />
                              <path d="M47 33v-5c0-5-3.5-8-8-8-2 0-3.5.5-5 1.5 3 2.5 4.5 6 4.5 10V35H47v-2Z" fill="#08d9f5" />
                            </svg>
                            <span style={{ color: "#a9c3ee", fontSize: "clamp(13px,2vw,17px)", letterSpacing: ".5px" }}>
                              Total
                            </span>
                            <strong
                              className="premium-donut-center"
                              style={{
                                color: "#fff",
                                fontSize: "clamp(38px,7vw,62px)",
                                lineHeight: 1.05,
                                display: "inline-block",
                                fontWeight: 800,
                              }}
                            >
                              {employees.length}
                            </strong>
                            <span style={{ color: "#8eaff0", fontSize: "clamp(12px,1.8vw,16px)", marginTop: "3px" }}>
                              Employees
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="premium-donut-legend" style={{ display: "grid", gap: "11px", minWidth: 0 }}>
                        {donutSegments.map((dept) => (
                          <button
                            key={dept.name}
                            type="button"
                            onClick={() => openChartDetail(dept.name)}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "14px minmax(70px,1fr) auto auto",
                              alignItems: "center",
                              gap: "12px",
                              width: "100%",
                              padding: "13px 15px",
                              border: "1px solid rgba(64,103,169,.42)",
                              borderRadius: "13px",
                              background: "rgba(18,37,72,.82)",
                              color: "#fff",
                              cursor: "pointer",
                              textAlign: "left",
                            }}
                          >
                            <span
                              style={{
                                width: "12px",
                                height: "12px",
                                borderRadius: "50%",
                                background: dept.color,
                                boxShadow: `0 0 12px ${dept.color}`,
                              }}
                            />
                            <strong>{dept.name}</strong>
                            <span style={{ color: "#aabbd9", whiteSpace: "nowrap" }}>
                              {employees.length ? `${dept.percentage.toFixed(1)}%` : "0.0%"}
                            </span>
                            <strong style={{ color: dept.color, minWidth: "18px", textAlign: "right", textShadow: `0 0 12px ${dept.color}` }}>
                              {dept.count}
                            </strong>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <p
                  style={{
                    textAlign: "center",
                    color: "#91a5c9",
                    fontSize: "13px",
                    marginTop: "22px",
                    marginBottom: 0,
                  }}
                >
                  ✦ Click any department to see employee details
                </p>
              </section>

              /* PROFESSIONAL LIVE DEPARTMENT BAR CHART */}
              <section
                className="panel department-bar-panel"
                style={{
                  marginBottom: "24px",
                  padding: "24px",
                  background:
                    "linear-gradient(135deg,#071a36 0%,#050d1e 55%,#071a36 100%)",
                  border: "1px solid #174b91",
                  borderRadius: "18px",
                  boxShadow: "0 14px 40px rgba(0,0,0,.22)",
                  overflow: "hidden",
                }}
              >
                <div
                  className="panel-header"
                  style={{
                    alignItems: "center",
                    gap: "16px",
                    marginBottom: "10px",
                  }}
                >
                  <div>
                    <h2 style={{ color: "#f4f8ff", marginBottom: "5px" }}>
                      ✦ Department Distribution
                    </h2>
                    <p style={{ color: "#a9c4ed" }}>
                      Employee count by department · Click a bar to view employees
                    </p>
                  </div>

                  <span
                    style={{
                      flex: "0 0 auto",
                      color: "#10e5b5",
                      border: "1px solid rgba(16,229,181,.35)",
                      borderRadius: "30px",
                      background: "rgba(16,229,181,.08)",
                      padding: "9px 15px",
                      fontSize: "12px",
                      fontWeight: 800,
                      letterSpacing: ".8px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    ● LIVE DATA
                  </span>
                </div>

                <div
                  style={{
                    width: "100%",
                    maxWidth: "100%",
                    overflow: "hidden",
                    padding: "4px 0 0",
                  }}
                >
                  <svg
                    viewBox={`0 0 ${chartSvgWidth} 455`}
                    role="img"
                    aria-label="Responsive department chart showing all employees grouped by department"
                    preserveAspectRatio="xMidYMid meet"
                    style={{
                      display: "block",
                      width: "100%",
                      maxWidth: "100%",
                      height: "auto",
                      overflow: "hidden",
                    }}
                  >
                    <defs>
                      <linearGradient
                        id="barIT"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#12c8f5" />
                        <stop offset="100%" stopColor="#0874f9" />
                      </linearGradient>

                      <linearGradient
                        id="barDeveloper"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#b58aff" />
                        <stop offset="100%" stopColor="#5945f5" />
                      </linearGradient>

                      <linearGradient
                        id="barHR"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#32edbd" />
                        <stop offset="100%" stopColor="#00bda9" />
                      </linearGradient>

                      <linearGradient
                        id="barMarketing"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#ffc32d" />
                        <stop offset="100%" stopColor="#ff762b" />
                      </linearGradient>

                      <linearGradient
                        id="barManager"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="0%" stopColor="#25e9e5" />
                        <stop offset="100%" stopColor="#00a9d5" />
                      </linearGradient>

                      <filter
                        id="barGlow"
                        x="-30%"
                        y="-30%"
                        width="160%"
                        height="170%"
                      >
                        <feGaussianBlur stdDeviation="5" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>

                    {/* Y-axis grid and values */}
                    {Array.from({ length: 6 }, (_, index) => {
                      const tickValue = chartTickStep * (5 - index);
                      const y =
                        chartPlot.top + (chartPlotHeight / 5) * index;

                      return (
                        <g key={`tick-${index}`}>
                          <line
                            x1={chartPlot.left}
                            y1={y}
                            x2={chartPlot.right}
                            y2={y}
                            stroke="#29466d"
                            strokeWidth="1.2"
                            strokeDasharray="7 5"
                            opacity=".8"
                          />

                          <text
                            x="48"
                            y={y + 7}
                            textAnchor="end"
                            fill="#dbeafe"
                            fontSize="22"
                            fontWeight="600"
                          >
                            {Math.round(tickValue)}
                          </text>
                        </g>
                      );
                    })}

                    <line
                      x1={chartPlot.left}
                      y1={chartPlot.top}
                      x2={chartPlot.left}
                      y2={chartPlot.bottom}
                      stroke="#8aa6cc"
                      strokeWidth="1.5"
                    />

                    <line
                      x1={chartPlot.left}
                      y1={chartPlot.bottom}
                      x2={chartPlot.right}
                      y2={chartPlot.bottom}
                      stroke="#8aa6cc"
                      strokeWidth="1.5"
                    />

                    {/* Interactive department bars */}
                    {departmentStats.map((dept, index) => {
                      const centerX =
                        chartPlot.left + chartSlotWidth * (index + 0.5);

                      const barWidth = chartBarWidth;

                      const barHeight =
                        (dept.count / chartMaxCount) * chartPlotHeight;

                      const barY = chartPlot.bottom - barHeight;

                      const gradientId =
                        dept.name === "IT"
                          ? "barIT"
                          : dept.name === "Developer"
                          ? "barDeveloper"
                          : dept.name === "HR"
                          ? "barHR"
                          : dept.name === "Marketing"
                          ? "barMarketing"
                          : "barManager";

                      return (
                        <g
                          key={dept.name}
                          role="button"
                          tabIndex="0"
                          aria-label={`${dept.name}: ${dept.count} employees. Open department details`}
                          onClick={() => openChartDetail(dept.name)}
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" ||
                              event.key === " "
                            ) {
                              event.preventDefault();
                              openChartDetail(dept.name);
                            }
                          }}
                          style={{ cursor: "pointer", outline: "none" }}
                        >
                          <rect
                            x={centerX - barWidth / 2}
                            y={chartPlot.top}
                            width={barWidth}
                            height={chartPlotHeight}
                            fill="transparent"
                          />

                          {dept.count > 0 && (
                            <rect
                              x={centerX - barWidth / 2}
                              y={barY}
                              width={barWidth}
                              height={barHeight}
                              rx="10"
                              fill={`url(#${gradientId})`}
                              filter="url(#barGlow)"
                              style={{
                                transition: "height .35s ease, y .35s ease",
                              }}
                            />
                          )}

                          <text
                            x={centerX}
                            y={Math.max(chartPlot.top + 25, barY - 13)}
                            textAnchor="middle"
                            fill="#f8fbff"
                            fontSize="30"
                            fontWeight="800"
                          >
                            {dept.count}
                          </text>

                          <text
                            x={centerX}
                            y="405"
                            textAnchor="middle"
                            fill={chartBarColors[dept.name] || "#38bdf8"}
                            fontSize="22"
                            fontWeight="800"
                          >
                            {dept.name === "IT"
                              ? "▣"
                              : dept.name === "Developer"
                              ? "</>"
                              : dept.name === "HR"
                              ? "♟"
                              : dept.name === "Marketing"
                              ? "◀"
                              : "↗"}
                          </text>

                          <text
                            x={centerX}
                            y="438"
                            textAnchor="middle"
                            fill="#f3f7ff"
                            fontSize={departmentStats.length > 5 ? "16" : "19"}
                            fontWeight="700"
                          >
                            {dept.name === "Manager"
                              ? "Management"
                              : dept.name}
                          </text>

                          <title>
                            {dept.name}: {dept.count} employees
                          </title>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: "16px",
                    width: "fit-content",
                    maxWidth: "100%",
                    margin: "8px auto 0",
                    padding: "13px 24px",
                    border: "1px solid #244b87",
                    borderRadius: "18px",
                    background: "linear-gradient(135deg,#102c56,#10203e)",
                    color: "#b9d2f7",
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ color: "#14b8ff", fontSize: "25px" }}>
                    ♟
                  </span>

                  <span style={{ fontSize: "16px", fontWeight: 600 }}>
                    Total Employees
                  </span>

                  <strong
                    style={{
                      color: "#fff",
                      fontSize: "30px",
                      lineHeight: 1,
                    }}
                  >
                    {employees.length}
                  </strong>
                </div>

                <p
                  style={{
                    textAlign: "center",
                    color: "#91a5c9",
                    fontSize: "12px",
                    margin: "13px 0 0",
                  }}
                >
                  ✦ Select any bar or department label to see its employee records
                </p>
              </section>

              {/* RECENT EMPLOYEES */}
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Recent Employees</h2>
                    <p>Click heading to sort records</p>
                  </div>

                  <button
                    className="outline-btn"
                    onClick={() => setActiveMenu("Employees")}
                  >
                    View All →
                  </button>
                </div>

                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        {sortableHeading("EMPLOYEE", "name")}
                        {sortableHeading("EMAIL ADDRESS", "email")}
                        {sortableHeading("DEPARTMENT", "department")}
                        {sortableHeading("SALARY", "salary")}
                      </tr>
                    </thead>

                    <tbody>
                      {dashboardEmployees.map((emp) => (
                        <tr key={emp.id}>
                          <td>
                            <div className="employee-cell">
                              <div className="employee-avatar">
                                {(emp.name || "?").charAt(0).toUpperCase()}
                              </div>
                              <strong>{emp.name || "—"}</strong>
                            </div>
                          </td>

                          <td>{emp.email || "—"}</td>

                          <td>
                            <span className="department-badge">
                              {emp.department || "—"}
                            </span>
                          </td>

                          <td className="salary-cell">
                            {formatCurrency(emp.salary)}
                          </td>
                        </tr>
                      ))}

                      {employees.length === 0 && (
                        <tr>
                          <td colSpan="4" className="empty-state">
                            No employees found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* CHAT PAGE */}
          {activeMenu === "Chat" && (
            <section style={{ background: "#fff", borderRadius: 18, width: "100%", maxWidth: "100%", height: "calc(100vh - 155px)", minHeight: 460, maxHeight: "calc(100vh - 155px)", boxSizing: "border-box", padding: 18, boxShadow: "0 8px 24px rgba(15,23,42,.06)", display: "grid", gridTemplateColumns: "minmax(220px, 30%) minmax(0, 1fr)", gap: 14, overflow: "hidden" }}>
              <div style={{ borderRight: "1px solid #edf0f4", paddingRight: 12, minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 18 }}>
                  <div><span className="eyebrow">TEAM MESSAGING</span><h1 style={{ fontSize: 23, margin: "5px 0" }}>Online Agents ({chatAgents.length})</h1></div>
                  <span style={{ background: "#e9f8ef", color: "#219653", borderRadius: 20, padding: "6px 10px", fontSize: 12, fontWeight: 800 }}>● Online</span>
                </div>
                <div style={{ position: "relative", marginBottom: 14 }}>
                  <input value={chatSearch} onChange={(event) => setChatSearch(event.target.value)} placeholder="Search agent..." aria-label="Search agents" style={{ width: "100%", boxSizing: "border-box", border: "1px solid #e5e7eb", borderRadius: 12, padding: "12px 14px", outline: "none", background: "#fafafa" }} />
                </div>
                <div style={{ display: "grid", gap: 5 }}>
                  {filteredChatAgents.map((agent, index) => (
                    <button key={agent.id} onClick={() => setActiveChatId(agent.id)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", border: activeChatAgent?.id === agent.id ? "1px solid #f3d3a8" : "1px solid transparent", background: activeChatAgent?.id === agent.id ? "#fff7ed" : "#fff", borderRadius: 14, padding: "12px 10px", cursor: "pointer", textAlign: "left" }}>
                      <span style={{ width: 39, height: 39, borderRadius: "50%", background: ["#f3d5c7", "#dbeafe", "#e9d5ff", "#d1fae5"][index % 4], display: "grid", placeItems: "center", color: "#374151", fontWeight: 900, flexShrink: 0 }}>{agent.name.charAt(0).toUpperCase()}</span>
                      <span style={{ minWidth: 0, flex: 1 }}><strong style={{ display: "block", color: "#374151", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agent.name}</strong><small style={{ color: chatOnlineUsers.includes(agent.id) ? "#16a34a" : "#9ca3af", display: "block" }}>{chatOnlineUsers.includes(agent.id) ? "● Online" : "● Offline"} · {agent.department}</small></span>
                      {(chatUnreadCounts[agent.id] || 0) > 0 && <span title={`${chatUnreadCounts[agent.id]} unread message${chatUnreadCounts[agent.id] === 1 ? "" : "s"}`} style={{ minWidth: 22, height: 22, padding: "0 6px", boxSizing: "border-box", borderRadius: 20, background: "#20b85a", color: "#fff", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 900, flexShrink: 0 }}>{chatUnreadCounts[agent.id] >= 3 ? "3+" : chatUnreadCounts[agent.id]}</span>}
                      <span title={chatOnlineUsers.includes(agent.id) ? "Online" : "Offline"} style={{ width: 9, height: 9, borderRadius: "50%", background: chatOnlineUsers.includes(agent.id) ? "#22c55e" : "#cbd5e1", flexShrink: 0 }} />
                    </button>
                  ))}
                  {filteredChatAgents.length === 0 && <p style={{ color: "#9ca3af", textAlign: "center", padding: 20 }}>No agents found</p>}
                </div>
              </div>
              <div style={{ minWidth: 0, minHeight: 0, height: "100%", display: "flex", flexDirection: "column", background: "#fff", borderRadius: 14, overflow: "hidden" }}>
                {activeChatAgent ? <>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "5px 4px 17px", borderBottom: "1px solid #edf0f4" }}>
                    <button type="button" onClick={() => setShowChatContactInfo(true)} title="View contact info" style={{ width: 42, height: 42, borderRadius: "50%", border: 0, background: "#ffedd5", display: "grid", placeItems: "center", fontWeight: 900, color: "#9a5b19", cursor: "pointer", flexShrink: 0 }}>{activeChatAgent.name.charAt(0).toUpperCase()}</button>
                    <button type="button" onClick={() => setShowChatContactInfo(true)} title="View contact info" style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", padding: 0, textAlign: "left", cursor: "pointer" }}><strong style={{ color: "#222", display: "block" }}>{activeChatAgent.name}</strong><small style={{ color: chatOnlineUsers.includes(activeChatAgent.id) ? "#16a34a" : "#9ca3af" }}>{chatOnlineUsers.includes(activeChatAgent.id) ? "● Online" : "● Offline"} · {activeChatAgent.department}</small></button>
                    <button type="button" onClick={() => startCall("audio")} title="Start voice call" style={{ border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#15803d", borderRadius: 10, padding: "8px 10px", fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", cursor: "pointer" }}>☎ Voice</button>
                    <button type="button" onClick={() => { setChatMessageSearchOpen((open) => !open); setChatMessageSearch(""); }} title="Search messages, images and files" style={{ border: "1px solid #e5e7eb", background: chatMessageSearchOpen ? "#eff6ff" : "#fff", color: "#334155", borderRadius: 10, padding: "8px 10px", fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", cursor: "pointer" }}>🔎 Search</button>
                    <button type="button" onClick={() => startCall("video")}  title="Start video call" style={{ border: "1px solid #dbeafe", background: "#eff6ff", color: "#2563eb", borderRadius: 10, padding: "8px 10px", fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", cursor: "pointer" }}>▣ Video</button>
                    <button onClick={() => setActiveChatId(null)} title="Close conversation" style={{ border: 0, background: "transparent", fontSize: 25, color: "#888", cursor: "pointer" }}>×</button>
                  </div>
                  {chatMessageSearchOpen && <div style={{ padding: "9px 4px", borderBottom: "1px solid #edf0f4", display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                      {[{ id: "message", label: "💬 Message" }, { id: "image", label: "🖼️ Image" }, { id: "file", label: "📄 File" }].map((option) => <button key={option.id} type="button" onClick={() => { setChatMessageSearchType(option.id); setChatMessageSearch(""); }} style={{ border: chatMessageSearchType === option.id ? "1px solid #2563eb" : "1px solid #e2e8f0", background: chatMessageSearchType === option.id ? "#eff6ff" : "#fff", color: chatMessageSearchType === option.id ? "#1d4ed8" : "#475569", borderRadius: 9, padding: "7px 12px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>{option.label}</button>)}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input autoFocus value={chatMessageSearch} onChange={(event) => setChatMessageSearch(event.target.value)} placeholder={chatMessageSearchType === "message" ? "Search message text..." : chatMessageSearchType === "image" ? "Search image name..." : "Search file name..."} aria-label={`Search chat ${chatMessageSearchType}`} style={{ flex: 1, minWidth: 0, border: "1px solid #dbe3ee", borderRadius: 10, padding: "10px 12px", outline: "none", fontSize: 13 }} />
                      <span style={{ color: "#64748b", fontSize: 11, whiteSpace: "nowrap" }}>{filteredChatTimelineItems.length} found</span>
                      <button type="button" onClick={() => { setChatMessageSearch(""); setChatMessageSearchType("all"); setChatMessageSearchOpen(false); }} style={{ border: 0, background: "#f1f5f9", borderRadius: 8, padding: "7px 10px", cursor: "pointer" }}>✕</button>
                    </div>
                  </div>}
                  <div ref={chatMessagesScrollRef} onScroll={(event) => { const element = event.currentTarget; const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 90; chatIsNearBottomRef.current = nearBottom; if (!chatProgrammaticScrollRef.current) chatUserScrolledUpRef.current = !nearBottom; }} style={{ flex: "1 1 0%", height: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehaviorY: "contain", overscrollBehaviorX: "none", WebkitOverflowScrolling: "touch", scrollBehavior: "auto", padding: "18px 8px", display: "flex", flexDirection: "column", gap: 13 }}>
                    <div style={{ textAlign: "center", color: "#b0b0b0", fontSize: 11, fontWeight: 700, marginBottom: 10 }}>CHAT STARTED</div>
                    {chatError && <div role="alert" style={{ color: "#b45309", background: "#fff7ed", borderRadius: 10, padding: "9px 12px", fontSize: 12, marginBottom: 8 }}>{chatError}</div>}
                    {filteredChatTimelineItems.length === 0 ? <div style={{ alignSelf: "center", color: "#a1a1aa", textAlign: "center", marginTop: 65 }}><div style={{ fontSize: 34, marginBottom: 8 }}>{normalizedChatMessageSearch ? "🔎" : "☏"}</div><strong>{normalizedChatMessageSearch ? "No matching messages" : "Start a conversation"}</strong><p style={{ fontSize: 13 }}>{normalizedChatMessageSearch ? "Try another search word or choose a different search type." : `Send a message to ${activeChatAgent.name}`}</p></div> : filteredChatTimelineItems.map((message) => message.timelineType === "call" ? (
                      <div key={message.id} style={{ alignSelf: message.from === "me" ? "flex-end" : "flex-start", width: "min(82%, 340px)", border: "1px solid #dbeafe", background: "#f8fbff", borderRadius: 14, padding: "11px 14px", color: "#334155", boxSizing: "border-box" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span style={{ fontSize: 22 }}>{message.kind === "video" ? "📹" : "📞"}</span>
                          <div style={{ flex: 1 }}>
                            <strong style={{ display: "block", fontSize: 13 }}>{message.kind === "video" ? "Video call" : "Voice call"} · {message.from === "me" ? "Outgoing" : "Incoming"}</strong>
                            <small style={{ color: message.status === "missed" ? "#dc2626" : "#64748b" }}>
                              {message.status === "missed" ? `Missed ${message.kind === "video" ? "Video" : "Voice"} Call` : message.status === "declined" ? "Declined" : message.status === "completed" ? `Completed · ${Math.floor((message.durationSeconds || 0) / 60)}m ${(message.durationSeconds || 0) % 60}s` : message.status === "answered" ? "Answered" : "Calling"}
                            </small>
                          </div>
                        </div>
                        <small style={{ display: "block", marginTop: 6, color: "#64748b" }}>From: {message.callerName || (message.from === "me" ? (loggedInEmployee?.name || "You") : activeChatAgent.name)} · To: {message.recipientName || (message.from === "me" ? activeChatAgent.name : (loggedInEmployee?.name || "You"))}</small>
                        <small style={{ display: "block", marginTop: 3, color: "#94a3b8" }}>{message.startedAt ? new Date(message.startedAt).toLocaleString() : ""}</small>
                      </div>
                    ) : (
                      <div key={message.id} style={{ alignSelf: message.from === "me" ? "flex-end" : "flex-start", width: "fit-content", maxWidth: "min(78%, 420px)", boxSizing: "border-box", background: message.from === "me" ? "#ffedd5" : "#f1f2f4", color: "#343434", borderRadius: message.from === "me" ? "18px 18px 4px 18px" : "18px 18px 18px 4px", padding: (message.attachment?.type?.startsWith("image/") && !message.text) ? "6px" : "12px 16px" }}>{message.text && <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.text}</div>}{message.attachment && (message.attachment.type === "application/x-chat-map" ? <div style={{ marginTop: message.text ? 8 : 0, width: "min(280px, 100%)", overflow: "hidden", borderRadius: 12, border: "1px solid #e5e7eb", background: "#fff" }}><iframe title="Shared map location" src={`https://www.google.com/maps?q=${message.attachment.latitude},${message.attachment.longitude}&output=embed`} width="100%" height="150" style={{ border: 0, display: "block" }} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /><a href={message.attachment.data || `https://www.google.com/maps?q=${message.attachment.latitude},${message.attachment.longitude}`} target="_blank" rel="noreferrer" style={{ display: "block", padding: "10px 12px", color: "#2563eb", fontSize: 13, fontWeight: 700, textDecoration: "none" }}>📍 Open Map Location</a></div> : message.attachment.type === "application/x-chat-drive-link" ? <a href={message.attachment.data} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: message.text ? 8 : 0, color: "#2563eb", textDecoration: "none", overflowWrap: "anywhere", fontWeight: 700 }}><span>📁</span><span>Open Google Drive: {message.attachment.name || "Shared file"} ↗</span></a> : message.attachment.type?.startsWith("audio/") ? <div style={{ marginTop: message.text ? 9 : 0, width: "min(310px, 100%)", maxWidth: "100%", padding: "10px 12px", boxSizing: "border-box", borderRadius: 14, background: "#fff", border: "1px solid #d1fae5" }}><div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7, color: "#047857", fontSize: 12, fontWeight: 800 }}><span>🎤</span><span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{message.attachment.name || "Voice message"}{getChatAttachmentSizeLabel(message.attachment) ? ` · ${getChatAttachmentSizeLabel(message.attachment)}` : ""}</span></div><audio controls preload="metadata" src={message.attachment.data} style={{ display: "block", width: "100%", maxWidth: "100%" }}>Your browser does not support audio playback.</audio></div> : message.attachment.type?.startsWith("image/") ? <button type="button" onClick={() => openChatAttachment(message.attachment)} title="Open shared image" style={{ display: "flex", alignItems: "center", gap: 11, marginTop: message.text ? 9 : 0, width: "min(310px, 100%)", maxWidth: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid #fed7aa", borderRadius: 14, background: "#fffaf5", color: "#9a3412", cursor: "pointer", textAlign: "left", font: "inherit" }}><span style={{ width: 42, height: 46, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: 10, background: "#ffedd5", fontSize: 23 }}>🖼️</span><span style={{ minWidth: 0, flex: 1 }}><strong style={{ display: "block", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{message.attachment.name || "Shared image"}</strong><small style={{ display: "block", marginTop: 4, color: "#9a3412", fontSize: 11 }}>{getChatAttachmentSizeLabel(message.attachment) ? `${getChatAttachmentSizeLabel(message.attachment)} · ` : ""}IMAGE ATTACHMENT · CLICK TO VIEW</small></span></button> : <button type="button" onClick={() => openChatAttachment(message.attachment)} title="Open shared file" style={{ display: "flex", alignItems: "center", gap: 12, marginTop: message.text ? 9 : 0, width: "min(310px, 100%)", maxWidth: "100%", boxSizing: "border-box", padding: "12px 14px", border: "1px solid #dbeafe", borderRadius: 14, background: "linear-gradient(135deg, #ffffff 0%, #eff6ff 100%)", color: "#1e3a8a", cursor: "pointer", textAlign: "left", font: "inherit", boxShadow: "0 3px 10px rgba(37,99,235,.08)" }}><span style={{ width: 42, height: 46, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: 10, background: "#dbeafe", color: "#1d4ed8", fontSize: 22 }}>📄</span><span style={{ minWidth: 0, flex: 1 }}><strong style={{ display: "block", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#1e40af" }}>{message.attachment.name || "Shared file"}</strong><small style={{ display: "block", marginTop: 4, color: "#64748b", fontSize: 11 }}>{getChatAttachmentSizeLabel(message.attachment) ? `${getChatAttachmentSizeLabel(message.attachment)} · ` : ""}FILE ATTACHMENT</small><span style={{ display: "inline-block", marginTop: 6, fontSize: 11, fontWeight: 800, color: "#2563eb" }}>OPEN FILE ↗</span></span></button>)}<small style={{ display: "block", color: "#9a9a9a", marginTop: 5, textAlign: "right" }}>{message.time}{message.from === "me" && <span title={message.readAt ? "Seen" : "Sent"} style={{ marginLeft: 6, color: message.readAt ? "#1685e8" : (chatOnlineUsers.includes(activeChatAgent?.id) ? "#9ca3af" : "#9ca3af"), fontWeight: 900, letterSpacing: -2 }}>{message.readAt ? "✓✓" : (chatOnlineUsers.includes(activeChatAgent?.id) ? "✓✓" : "✓")}</span>}</small></div>
                    ))}
                  </div>
                  <form onSubmit={(event) => { event.preventDefault(); void sendChatMessage(); }} style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #edf0f4", padding: "12px 4px 2px" }}>
                    {chatAttachment && <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "7px 10px", fontSize: 12 }}><span>{chatAttachment.type === "application/x-chat-map" ? "📍" : chatAttachment.type?.startsWith("image/") ? "🖼️" : "📎"}</span><span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{chatAttachment.name}</span><button type="button" onClick={() => { setChatAttachment(null); if (chatImageInputRef.current) chatImageInputRef.current.value = ""; if (chatDocumentInputRef.current) chatDocumentInputRef.current.value = ""; }} style={{ border: 0, background: "transparent", cursor: "pointer", fontSize: 18 }}>×</button></div>}
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      <input ref={chatImageInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 8 * 1024 * 1024) { setChatError("Image is too large. Please choose an image up to 8 MB."); event.target.value = ""; return; } const reader = new FileReader(); reader.onload = () => { setChatAttachment({ name: file.name, type: file.type || "image/*", size: file.size, data: String(reader.result || "") }); setChatError(""); }; reader.onerror = () => setChatError("Could not read the selected image."); reader.readAsDataURL(file); }} />
                      <input ref={chatDocumentInputRef} type="file" accept="*/*" style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 8 * 1024 * 1024) { setChatError("File is too large. Please choose a file up to 8 MB."); event.target.value = ""; return; } const reader = new FileReader(); reader.onload = () => { setChatAttachment({ name: file.name, type: file.type || "application/octet-stream", size: file.size, data: String(reader.result || "") }); setChatError(""); }; reader.onerror = () => setChatError("Could not read the selected file."); reader.readAsDataURL(file); }} />
                      <div style={{ position: "relative", flexShrink: 0 }}>
                        <button type="button" title="Attach image or file" aria-label="Attach image or file" aria-expanded={chatAttachmentMenuOpen} onClick={() => setChatAttachmentMenuOpen((open) => !open)} style={{ width: 42, height: 42, border: "1px solid #e5e7eb", borderRadius: 12, background: "#fff", color: "#6b7280", fontSize: 21, cursor: "pointer" }}>＋</button>
                        {chatAttachmentMenuOpen && <div style={{ position: "absolute", zIndex: 20, bottom: 50, left: 0, width: 170, padding: 6, background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, boxShadow: "0 8px 24px rgba(0,0,0,.14)" }}>
                          <button type="button" onClick={() => { setChatAttachmentMenuOpen(false); chatImageInputRef.current?.click(); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", border: 0, borderRadius: 8, background: "transparent", cursor: "pointer", textAlign: "left", color: "#374151" }}><span>🖼️</span> Send Image</button>
                          <button type="button" onClick={captureChatScreenshot} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", border: 0, borderRadius: 8, background: "transparent", cursor: "pointer", textAlign: "left", color: "#374151" }}><span>📸</span> Send Screenshot</button>
                          <button type="button" onClick={() => { setChatAttachmentMenuOpen(false); chatDocumentInputRef.current?.click(); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", border: 0, borderRadius: 8, background: "transparent", cursor: "pointer", textAlign: "left", color: "#374151" }}><span>📎</span> Send File</button>
                          <button type="button" onClick={() => { setChatAttachmentMenuOpen(false); const link = window.prompt("Paste Google Drive file sharing link:"); if (!link) return; const trimmed = link.trim(); if (!/^https:\/\/(drive\.google\.com|docs\.google\.com)\//i.test(trimmed)) { setChatError("Please paste a valid Google Drive or Google Docs sharing link."); return; } setChatAttachment({ name: "Google Drive File", type: "application/x-chat-drive-link", size: 0, data: trimmed }); setChatError(""); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", border: 0, borderRadius: 8, background: "transparent", cursor: "pointer", textAlign: "left", color: "#374151" }}><span>📁</span> Google Drive Link</button>
                          <button type="button" onClick={sendCurrentMapLocation} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px", border: 0, borderRadius: 8, background: "transparent", cursor: "pointer", textAlign: "left", color: "#374151" }}><span>📍</span> Send Map</button>
                        </div>}
                      </div>
                      <input value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} onPaste={handleChatPaste} placeholder="Message... (paste screenshot with Ctrl+V)" aria-label="Message" style={{ flex: 1, minWidth: 0, border: 0, outline: "none", padding: 12, fontSize: 14 }} />
                      <button
                        type="button"
                        onClick={isVoiceRecording ? stopVoiceRecording : startVoiceRecording}
                        title={isVoiceRecording ? "Stop and send voice message" : "Record voice message"}
                        aria-label={isVoiceRecording ? "Stop and send voice message" : "Record voice message"}
                        style={{
                          width: 42, height: 42, flexShrink: 0,
                          border: 0, borderRadius: "50%",
                          background: isVoiceRecording ? "#dc2626" : "#16a34a",
                          color: "#fff", fontSize: 19, cursor: "pointer",
                          display: "grid", placeItems: "center",
                          boxShadow: isVoiceRecording ? "0 0 0 5px rgba(220,38,38,.13)" : "0 3px 10px rgba(22,163,74,.22)"
                        }}
                      >
                        {isVoiceRecording ? "■" : "🎤"}
                      </button>
                      <button type="submit" disabled={!chatDraft.trim() && !chatAttachment} style={{ border: 0, borderRadius: 12, background: (chatDraft.trim() || chatAttachment) ? "#f4bd82" : "#e5e7eb", color: "#333", padding: "11px 18px", fontWeight: 800, cursor: (chatDraft.trim() || chatAttachment) ? "pointer" : "not-allowed" }}>Send ➤</button>
                    </div>
                  </form>
                </> : <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#9ca3af" }}>Select an agent to start chatting</div>}
              </div>
              {showChatContactInfo && activeChatAgent && (
                <div role="dialog" aria-modal="true" aria-label="Contact information" onClick={(event) => { if (event.target === event.currentTarget) setShowChatContactInfo(false); }} style={{ position: "fixed", inset: 0, zIndex: 9998, background: "rgba(15,23,42,.48)", display: "grid", placeItems: "center", padding: 18 }}>
                  <div style={{ width: "min(440px, 100%)", maxHeight: "min(88vh, 760px)", overflowY: "auto", background: "#f7f7f7", borderRadius: 18, boxShadow: "0 24px 70px rgba(0,0,0,.28)", position: "relative" }}>
                    <div style={{ display: "flex", alignItems: "center", padding: "14px 18px", background: "#fff", borderBottom: "1px solid #e5e7eb" }}>
                      <button type="button" onClick={() => setShowChatContactInfo(false)} aria-label="Back" style={{ border: 0, background: "transparent", fontSize: 24, color: "#475569", cursor: "pointer", marginRight: 12 }}>‹</button>
                      <strong style={{ color: "#334155" }}>Contact info</strong>
                      <button type="button" onClick={() => setShowChatContactInfo(false)} aria-label="Close contact info" style={{ marginLeft: "auto", border: 0, background: "transparent", fontSize: 24, color: "#64748b", cursor: "pointer" }}>×</button>
                    </div>
                    <div style={{ background: "#fff", padding: "26px 20px 22px", textAlign: "center" }}>
                      <div style={{ width: 112, height: 112, margin: "0 auto 12px", borderRadius: "50%", background: "linear-gradient(135deg,#dbeafe,#ffedd5)", display: "grid", placeItems: "center", color: "#334155", fontSize: 48, fontWeight: 800, boxShadow: "0 3px 14px rgba(15,23,42,.12)" }}>{activeChatAgent.name.charAt(0).toUpperCase()}</div>
                      <h2 style={{ margin: "0 0 5px", color: "#202124", fontSize: 23 }}>{activeChatAgent.name}</h2>
                      <div style={{ color: "#64748b", fontSize: 14 }}>{activeChatAgent.phone || activeChatAgent.mobile || activeChatAgent.phoneNumber || activeChatAgent.email || "Contact details not available"}</div>
                      <div style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 22 }}>
                        <button type="button" onClick={() => { setShowChatContactInfo(false); startCall("audio"); }} style={{ width: 88, border: "1px solid #d1fae5", borderRadius: 12, background: "#f0fdf4", color: "#15803d", padding: "10px 8px", cursor: "pointer", fontWeight: 700 }}><span style={{ display: "block", fontSize: 21 }}>☎</span><small>Audio</small></button>
                        <button type="button" onClick={() => { setShowChatContactInfo(false); startCall("video"); }} style={{ width: 88, border: "1px solid #dbeafe", borderRadius: 12, background: "#eff6ff", color: "#2563eb", padding: "10px 8px", cursor: "pointer", fontWeight: 700 }}><span style={{ display: "block", fontSize: 21 }}>▣</span><small>Video</small></button>
                        <button type="button" onClick={() => setShowChatContactInfo(false)} style={{ width: 88, border: "1px solid #e5e7eb", borderRadius: 12, background: "#fff", color: "#475569", padding: "10px 8px", cursor: "pointer", fontWeight: 700 }}><span style={{ display: "block", fontSize: 21 }}>💬</span><small>Message</small></button>
                      </div>
                    </div>
                    <div style={{ background: "#fff", marginTop: 9, padding: "15px 18px" }}>
                      <strong style={{ display: "block", color: "#64748b", fontSize: 12, marginBottom: 12 }}>EMPLOYEE INFORMATION</strong>
                      {[
                        ["Department", activeChatAgent.department],
                        ["Email", activeChatAgent.email],
                        ["Phone", activeChatAgent.phone || activeChatAgent.mobile || activeChatAgent.phoneNumber],
                        ["Designation", activeChatAgent.designation],
                        ["Employee ID", activeChatAgent.employeeCode],
                        ["Address", activeChatAgent.address],
                        ["Joining date", activeChatAgent.joiningDate],
                        ["Status", activeChatAgent.status],
                      ].filter((item) => String(item[1] || "").trim()).map(([label, value]) => (
                        <div key={label} style={{ padding: "11px 0", borderBottom: "1px solid #f1f5f9" }}>
                          <small style={{ display: "block", color: "#94a3b8", fontSize: 11, marginBottom: 4 }}>{label}</small>
                          <span style={{ color: "#334155", fontSize: 14, overflowWrap: "anywhere" }}>{String(value)}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ padding: "13px 18px", color: "#94a3b8", fontSize: 11, textAlign: "center" }}>Contact information from the employee record</div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* INCOMING CALL / ACTIVE VOICE & VIDEO CALL */}
          {(incomingCall || activeCall || callError) && (
            <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(15,23,42,.72)", display: "grid", placeItems: "center", padding: 18 }}>
              <div style={{ width: "min(680px, 100%)", background: "#fff", borderRadius: 22, padding: 22, boxShadow: "0 24px 80px rgba(0,0,0,.35)" }}>
                {incomingCall && !activeCall ? <>
                  <div style={{ textAlign: "center", padding: "18px 8px" }}>
                    <div style={{ fontSize: 48, marginBottom: 10 }}>{incomingCall.kind === "video" ? "📹" : "📞"}</div>
                    <h2 style={{ margin: 0, color: "#172033" }}>Incoming {incomingCall.kind === "video" ? "Video" : "Voice"} Call</h2>
                    <p style={{ color: "#64748b", margin: "8px 0 22px" }}>{incomingCall.fromName || "Employee"} is calling you</p>
                    <div style={{ display: "flex", justifyContent: "center", gap: 12 }}>
                      <button type="button" onClick={rejectCall} style={{ border: 0, borderRadius: 12, padding: "12px 20px", background: "#fee2e2", color: "#b91c1c", fontWeight: 800, cursor: "pointer" }}>Decline</button>
                      <button type="button" onClick={acceptCall} style={{ border: 0, borderRadius: 12, padding: "12px 22px", background: "#16a34a", color: "#fff", fontWeight: 800, cursor: "pointer" }}>Accept Call</button>
                    </div>
                  </div>
                </> : activeCall ? <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
                    <div><h2 style={{ margin: 0, color: "#172033" }}>{activeCall.peerName}</h2><small style={{ color: "#64748b" }}>{callState === "calling" ? "Calling…" : callState === "connected" ? (activeCall.kind === "video" ? "Video call connected" : "Voice call connected") : "Connecting…"}</small></div>
                    <button type="button" onClick={() => endCall(true)} style={{ border: 0, borderRadius: 12, padding: "10px 16px", background: "#dc2626", color: "#fff", fontWeight: 800, cursor: "pointer" }}>End Call</button>
                  </div>
                  {activeCall.kind === "video" ? <div style={{ position: "relative", background: "#0f172a", borderRadius: 16, minHeight: 260, overflow: "hidden" }}>
                    <video ref={remoteVideoRef} autoPlay playsInline style={{ width: "100%", height: 340, objectFit: "cover", display: "block" }} />
                    <video ref={localVideoRef} autoPlay muted playsInline style={{ position: "absolute", right: 12, bottom: 12, width: 120, height: 90, objectFit: "cover", borderRadius: 12, border: "2px solid #fff", background: "#334155" }} />
                  </div> : <div style={{ background: "#f1f5f9", borderRadius: 16, padding: 36, textAlign: "center" }}><div style={{ fontSize: 64 }}>🎧</div><strong style={{ color: "#334155" }}>{callState === "connected" ? "You are connected" : "Waiting for answer"}</strong><audio ref={remoteVideoRef} autoPlay /></div>}
                  <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 16 }}>
                    <button type="button" onClick={toggleCallMute} style={{ border: 0, borderRadius: 12, padding: "11px 16px", background: callMuted ? "#fee2e2" : "#e2e8f0", color: "#1e293b", fontWeight: 800, cursor: "pointer" }}>{callMuted ? "Unmute" : "Mute"}</button>
                    {activeCall.kind === "video" && <button type="button" onClick={toggleCallCamera} style={{ border: 0, borderRadius: 12, padding: "11px 16px", background: cameraOff ? "#fee2e2" : "#e2e8f0", color: "#1e293b", fontWeight: 800, cursor: "pointer" }}>{cameraOff ? "Camera On" : "Camera Off"}</button>}
                  </div>
                </> : <div style={{ textAlign: "center", padding: 18 }}><p style={{ color: "#b91c1c" }}>{callError}</p><button type="button" onClick={() => { setCallError(""); if (callState !== "idle") endCall(false); }} style={{ border: 0, borderRadius: 10, padding: "10px 18px", background: "#e2e8f0", cursor: "pointer", fontWeight: 700 }}>Close</button></div>}
              </div>
            </div>
          )}

          {/* EMPLOYEE PAGE */}
          {activeMenu === "Employees" && (
            <>
              <div className="welcome-section">
                <div>
                  <span className="eyebrow">EMPLOYEE DIRECTORY</span>
                  <h1>Employee Management</h1>
                  <p>Add, update and manage all employee records.</p>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button
                    className="outline-btn"
                    type="button"
                    onClick={() => { setSelectedRestoreColumns([]); setShowRestoreColumns(true); }}
                  >
                    ↶ Restore
                  </button>
                  <button
                    className="primary-btn"
                    onClick={() => {
                      if (showForm) resetForm();
                      else { setForm(emptyForm); setEditingId(null); setPasswordChanged(false); setShowForm(true); }
                    }}
                  >
                    {showForm ? "✕ Close Form" : "+ Add New Employee"}
                  </button>
                </div>
              </div>

              {showForm && (
                <div
                  className="crud-modal-overlay"
                  onClick={resetForm}
                  role="presentation"
                >
                  <section
                    className="crud-modal"
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="employee-form-title"
                  >
                    <div className="crud-modal-header">
                      <div>
                        <span className="eyebrow">EMPLOYEE DETAILS</span>
                        <h2 id="employee-form-title">
                          {editingId !== null
                            ? "Edit Employee Details"
                            : "Add New Employee"}
                        </h2>
                        <p>Enter employee information below</p>
                      </div>

                      <button
                        type="button"
                        className="crud-modal-close"
                        onClick={resetForm}
                        aria-label="Close"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="crud-modal-body">
                      <form onSubmit={handleSubmit}>
                        <div className="form-grid">
                          <div className="form-group">
                            <label>Employee Name</label>
                            <input
                              type="text"
                              name="name"
                              placeholder="Enter employee name"
                              value={form.name}
                              onChange={handleChange}
                              required
                            />
                          </div>

                          <div className="form-group">
                            <label>Email Address</label>
                            <input
                              type="email"
                              name="email"
                              placeholder="Enter email address"
                              value={form.email}
                              onChange={handleChange}
                              required
                            />
                          </div>

                          <div className="form-group">
                            <label>Department</label>
                            <select
                              name="department"
                              value={form.department}
                              onChange={handleChange}
                              required
                            >
                              <option value="">Select Department</option>
                              {departments.map((dept) => (
                                <option key={dept} value={dept}>
                                  {dept}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="form-group">
                            <label>Salary (₹)</label>
                            <input
                              type="number"
                              name="salary"
                              min="0"
                              placeholder="Enter salary"
                              value={form.salary}
                              onChange={handleChange}
                              required
                            />
                          </div>
                        </div>

                        <div className="form-group" style={{ marginTop: 16 }}>
                            <label htmlFor="employee-edit-password">Employee Password {editingId === null ? "*" : ""}</label>
                            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                              <input
                                id="employee-edit-password"
                                type="text"
                                name="password"
                                placeholder="Generate or enter password"
                                value={form.password || ""}
                                onChange={handleChange}
                                autoComplete="new-password"
                                required={editingId === null}
                              />
                              <button
                                type="button"
                                className="outline-btn"
                                onClick={handleGeneratePassword}
                                disabled={passwordChanged}
                                style={{ whiteSpace: "nowrap" }}
                              >
                                Generate Password
                              </button>
                            </div>
                            <small style={{ color: "#94a3b8" }}>
                              Generated password is saved immediately. The same password will appear again after refresh.
                            </small>
                          </div>

                        <div className="form-actions crud-modal-actions">
                          <button
                            type="button"
                            className="cancel-btn"
                            onClick={resetForm}
                          >
                            Cancel
                          </button>

                          <button type="submit" className="primary-btn">
                            {editingId !== null
                              ? "✓ Update Employee"
                              : "+ Add Employee"}
                          </button>
                        </div>
                      </form>
                    </div>
                  </section>
                </div>
              )}

              <section className="panel">
                <div className="panel-header employee-panel-header">
                  <div>
                    <h2>Employee List</h2>
                    <p>Click column heading to sort</p>
                  </div>

                  <div className="header-actions">
                    <button className="export-btn" onClick={exportCSV}>
                      ↓ Export CSV
                    </button>

                    <button
                      type="button"
                      className="outline-btn"
                      onClick={handlePrintEmployees}
                    >
                      🖨 Print
                    </button>

                    <button
                      type="button"
                      className="outline-btn"
                      onClick={handleSaveEmployeesPDF}
                    >
                      ↓ PDF
                    </button>
                  </div>
                </div>

                <div className="table-controls">
                  <div className="show-entries">
                    Show
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setPage(1);
                      }}
                    >
                      {[5, 10, 25, 50].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                    entries
                  </div>

                  <div className="filters">
                    <select
                      value={filterDept}
                      onChange={(e) => {
                        setFilterDept(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="All">All Departments</option>
                      {departments.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>

                    <input
                      type="search"
                      placeholder="⌕ Search name, email, department, salary..."
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                    />
                  </div>
                </div>

                <div className="table-wrapper employee-records-scroll">
                  <table>
                    <thead>
                      <tr>
                        {employeeListColumnOrder.map((columnKey) => {
                          const columnLabels = employeeColumnLabels;
                          return (
                            <th
                              key={columnKey}
                              draggable
                              onClick={() => handleSort(columnKey)}
                              onDragStart={(event) => {
                                event.stopPropagation();
                                draggedEmployeeListColumnRef.current = columnKey;
                                setDraggedEmployeeListColumn(columnKey);
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("application/x-employee-list-column", columnKey);
                              }}
                              onDragOver={(event) => {
                                const types = Array.from(event.dataTransfer.types || []);
                                if (!types.includes("application/x-employee-list-column")) return;
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                                event.currentTarget.style.outline = "2px dashed #60a5fa";
                              }}
                              onDragLeave={(event) => {
                                event.currentTarget.style.outline = "none";
                              }}
                              onDrop={(event) => {
                                const types = Array.from(event.dataTransfer.types || []);
                                if (!types.includes("application/x-employee-list-column")) return;
                                event.preventDefault();
                                event.stopPropagation();
                                event.currentTarget.style.outline = "none";
                                const transferColumn = event.dataTransfer.getData("application/x-employee-list-column");
                                if (!draggedEmployeeListColumnRef.current && transferColumn) {
                                  draggedEmployeeListColumnRef.current = transferColumn;
                                }
                                handleEmployeeListColumnDrop(columnKey);
                              }}
                              onDragEnd={() => {
                                draggedEmployeeListColumnRef.current = null;
                                setDraggedEmployeeListColumn(null);
                              }}
                              title={`Drag this header left or right to reorder the ${columnLabels[columnKey]} column; click to sort`}
                              style={{
                                cursor: draggedEmployeeListColumn === columnKey ? "grabbing" : "grab",
                                userSelect: "none",
                                opacity: draggedEmployeeListColumn === columnKey ? 0.45 : 1,
                                whiteSpace: "nowrap",
                                position: "relative",
                              }}
                            >
                              <span style={{ marginRight: 7, color: "#60a5fa", fontSize: 15 }}>⠿</span>
                              {columnLabels[columnKey] || columnKey.toUpperCase()}
                              <span style={{ marginLeft: 9, color: currentSort.key === columnKey ? "#60a5fa" : "#9ca3af", fontSize: 12 }}>
                                {sortArrow(columnKey)}
                              </span>
                              <button
                                type="button"
                                aria-label={`Options for ${columnLabels[columnKey] || columnKey}`}
                                title="Column options"
                                onClick={(event) => { event.stopPropagation(); setEmployeeColumnMenu(employeeColumnMenu === columnKey ? null : columnKey); }}
                                draggable={false}
                                style={{ marginLeft: 8, border: 0, background: "transparent", color: "inherit", cursor: "pointer", fontSize: 18, lineHeight: 1, padding: "2px 5px" }}
                              >⋮</button>
                              {employeeColumnMenu === columnKey && (
                                <div onClick={(event) => event.stopPropagation()} style={{ position: "absolute", zIndex: 30, marginTop: 8, minWidth: 125, background: "#fff", color: "#1f2937", border: "1px solid #d1d5db", borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.18)", padding: 5 }}>
                                  <button type="button" onClick={() => renameEmployeeColumn(columnKey)} style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 10px", border: 0, background: "transparent", cursor: "pointer", color: "#1f2937" }}>✎ Rename</button>
                                  <button type="button" onClick={() => deleteEmployeeColumn(columnKey)} style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 10px", border: 0, background: "transparent", cursor: "pointer", color: "#dc2626" }}>▤ Delete</button>
                                </div>
                              )}
                            </th>
                          );
                        })}
                        <th>ACTION</th>
                      </tr>
                    </thead>

                    <tbody>
                      {currentEmployees.map((emp) => (
                        <tr
                          key={emp.id}
                          draggable
                          onDragStart={(event) => startEmployeeRowDrag(event, emp.id)}
                          onDragEnd={() => {
                            draggedEmployeeIdRef.current = null;
                            setDraggedEmployeeId(null);
                          }}
                          onDragEnter={(event) => {
                            event.preventDefault();
                            event.currentTarget.style.outline = "1px dashed #60a5fa";
                          }}
                          onDragLeave={(event) => {
                            event.currentTarget.style.outline = "none";
                          }}
                          onDragOver={(event) => {
                            const types = Array.from(event.dataTransfer.types || []);
                            if (!types.includes("application/x-employee-row")) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                          }}
                          onDrop={(event) => {
                            const types = Array.from(event.dataTransfer.types || []);
                            if (!types.includes("application/x-employee-row")) return;
                            event.preventDefault();
                            event.stopPropagation();
                            event.currentTarget.style.outline = "none";
                            const transferId = event.dataTransfer.getData("application/x-employee-row");
                            if (!draggedEmployeeIdRef.current && transferId) {
                              draggedEmployeeIdRef.current = transferId;
                            }
                            handleEmployeeDrop(String(emp.id));
                          }}
                          style={{
                            cursor: draggedEmployeeId === String(emp.id) ? "grabbing" : "grab",
                            opacity: draggedEmployeeId === String(emp.id) ? 0.45 : 1,
                            transition: "background-color 120ms ease, opacity 120ms ease",
                          }}
                        >
                          {employeeListColumnOrder.map((columnKey) => {
                            switch (columnKey) {
                              case "name":
                                return (
                                  <td
                                    key={columnKey}
                                    title="Drag this employee row from anywhere in the row"
                                    style={{ cursor: "grab" }}
                                  >
                                    <div className="employee-cell">
                                      <div className="employee-avatar">
                                        {(emp.name || "?").charAt(0).toUpperCase()}
                                      </div>
                                      <strong
                                        onClick={() => handleEdit(emp)}
                                        title={`Edit ${emp.name || "employee"} details`}
                                        style={{
                                          cursor: "pointer",
                                          color: "#2563eb",
                                          textDecoration: "underline",
                                          textUnderlineOffset: "3px",
                                        }}
                                      >
                                        {emp.name || "—"}
                                      </strong>
                                    </div>
                                  </td>
                                );
                              case "email":
                                return (
                                  <td
                                    key={columnKey}
                                    title="Drag this employee row from anywhere in the row"
                                    style={{ cursor: "grab" }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                                      <span>{emp.email || "—"}</span>
                                    </div>
                                  </td>
                                );
                              case "department":
                                return (
                                  <td
                                    key={columnKey}
                                    title="Drag this employee row from anywhere in the row"
                                    style={{ cursor: "grab" }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                                      <span className="department-badge">
                                        {emp.department || "—"}
                                      </span>
                                    </div>
                                  </td>
                                );
                              case "salary":
                                return (
                                  <td
                                    key={columnKey}
                                    className="salary-cell"
                                    title="Drag this employee row from anywhere in the row"
                                    style={{ cursor: "grab" }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                                      <span>{formatCurrency(emp.salary)}</span>
                                    </div>
                                  </td>
                                );
                              default:
                                return null;
                            }
                          })}

                          <td>
                            <div className="action-buttons">
                              <button
                                className="edit-btn"
                                onClick={() => handleEdit(emp)}
                              >
                                ✎ Edit
                              </button>

                              <button
                                className="delete-btn"
                                onClick={() => handleDelete(emp.id)}
                              >
                                ♲ Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {currentEmployees.length === 0 && (
                        <tr>
                          <td colSpan="5" className="empty-state">
                            No matching employee records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="pagination">
                  <span>
                    Showing{" "}
                    {filteredEmployees.length === 0
                      ? 0
                      : (currentPage - 1) * pageSize + 1}
                    {" "}to{" "}
                    {Math.min(
                      currentPage * pageSize,
                      filteredEmployees.length
                    )}
                    {" "}of {filteredEmployees.length} entries
                  </span>

                  <div className="page-buttons">
                    <button
                      disabled={currentPage === 1}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      Previous
                    </button>

                    {Array.from(
                      { length: totalPages },
                      (_, i) => i + 1
                    ).map((n) => (
                      <button
                        key={n}
                        className={
                          currentPage === n ? "selected-page" : ""
                        }
                        onClick={() => setPage(n)}
                      >
                        {n}
                      </button>
                    ))}

                    <button
                      disabled={currentPage === totalPages}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* DEPARTMENTS PAGE */}
          {activeMenu === "Departments" && (
            <>
              <div className="welcome-section">
                <div>
                  <span className="eyebrow">ORGANIZATION</span>
                  <h1>Departments</h1>
                  <p>Overview of your company departments.</p>
                </div>

                <button
                  className="primary-btn"
                  type="button"
                  onClick={() => openDepartmentModal()}
                >
                  + Add Department
                </button>
              </div>

              <div className="department-page-controls">
                <button
                  type="button"
                  className="dept-sort-btn"
                  onClick={() => {
                    handleSort("name");
                    setDepartmentPage(1);
                  }}
                >
                  Department Name {sortArrow("name")}
                </button>

                <button
                  type="button"
                  className="dept-sort-btn"
                  onClick={() => {
                    handleSort("count");
                    setDepartmentPage(1);
                  }}
                >
                  Employee Count {sortArrow("count")}
                </button>

                <input
                  className="department-search-input"
                  type="search"
                  placeholder="⌕ Search departments..."
                  value={departmentSearch}
                  onChange={(e) => {
                    setDepartmentSearch(e.target.value);
                    setDepartmentPage(1);
                  }}
                />

                <select
                  className="department-filter-select"
                  value={departmentFilter}
                  onChange={(e) => {
                    setDepartmentFilter(e.target.value);
                    setDepartmentPage(1);
                  }}
                  aria-label="Filter departments"
                >
                  <option value="All">All Departments</option>
                  <option value="With Employees">With Employees</option>
                  <option value="No Employees">No Employees</option>
                </select>

                <select
                  className="department-page-size"
                  value={departmentPageSize}
                  onChange={(e) => {
                    setDepartmentPageSize(Number(e.target.value));
                    setDepartmentPage(1);
                  }}
                  aria-label="Departments per page"
                >
                  {[3, 6, 9, 12].map((size) => (
                    <option key={size} value={size}>
                      {size} per page
                    </option>
                  ))}
                </select>
              </div>

              <div className="department-grid">
                {currentDepartmentRows.map((dept) => (
                  <div
                    className="department-card"
                    key={dept.name}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${dept.name} department employee details`}
                    onClick={() => openChartDetail(dept.name)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openChartDetail(dept.name);
                      }
                    }}
                  >
                    <div className="dept-icon">
                      {dept.name.toLowerCase().includes("it")
                        ? "⌘"
                        : dept.name.toLowerCase().includes("develop")
                        ? "⌨"
                        : dept.name.toLowerCase().includes("manager")
                        ? "♙"
                        : dept.name.toLowerCase().includes("hr")
                        ? "▣"
                        : "✧"}
                    </div>

                    <h2>{dept.name}</h2>

                    <p>{dept.count} Employees</p>

                    <div className="dept-progress">
                      <div
                        style={{
                          width:
                            employees.length > 0
                              ? `${Math.min(
                                  100,
                                  (dept.count / employees.length) * 100
                                )}%`
                              : "0%",
                        }}
                      ></div>
                    </div>

                    <div className="department-card-actions">
                      <button
                        type="button"
                        className="dept-edit-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDepartmentModal(dept.name);
                        }}
                      >
                        ✎ Edit
                      </button>

                      <button
                        type="button"
                        className="dept-delete-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestDepartmentDelete(dept.name);
                        }}
                      >
                        ⌫ Delete
                      </button>
                    </div>
                  </div>
                ))}

                {filteredDepartmentRows.length === 0 && (
                  <p className="empty-state">
                    No matching departments. Change the search or filter, or add a department.
                  </p>
                )}
              </div>

              <div className="department-pagination">
                <span>
                  Showing{" "}
                  {filteredDepartmentRows.length === 0
                    ? 0
                    : (safeDepartmentPage - 1) * departmentPageSize + 1}
                  –
                  {Math.min(
                    safeDepartmentPage * departmentPageSize,
                    filteredDepartmentRows.length
                  )}
                  {" "}of {filteredDepartmentRows.length} departments
                </span>

                <div className="department-pagination-buttons">
                  <button
                    type="button"
                    disabled={safeDepartmentPage === 1}
                    onClick={() =>
                      setDepartmentPage((value) => Math.max(1, value - 1))
                    }
                  >
                    Previous
                  </button>

                  {Array.from(
                    { length: departmentTotalPages },
                    (_, index) => index + 1
                  ).map((number) => (
                    <button
                      type="button"
                      key={number}
                      className={
                        safeDepartmentPage === number ? "active" : ""
                      }
                      onClick={() => setDepartmentPage(number)}
                    >
                      {number}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={
                      safeDepartmentPage === departmentTotalPages
                    }
                    onClick={() =>
                      setDepartmentPage((value) =>
                        Math.min(departmentTotalPages, value + 1)
                      )
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}

          {/* SALARY MANAGEMENT PAGE */}
          {activeMenu === "Salary Management" && (
            <>
              <div className="welcome-section">
                <div>
                  <span className="eyebrow">PAYROLL OVERVIEW</span>
                  <h1>Salary Management</h1>
                  <p>Review employee salary details.</p>
                </div>
              </div>

              <div className="salary-summary">
                <div>
                  <span>Total Salary</span>
                  <h1>{formatCurrency(totalSalary)}</h1>
                  <p>Combined salary of all employees</p>
                </div>
                <div className="salary-symbol">₹</div>
              </div>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Employee Salary Details</h2>
                    <p>Click column heading to sort salary records</p>
                  </div>
                </div>

                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        {sortableHeading("EMPLOYEE", "name")}
                        {sortableHeading("DEPARTMENT", "department")}
                        {sortableHeading("SALARY", "salary")}
                      </tr>
                    </thead>

                    <tbody>
                      {salaryEmployees.map((emp) => (
                        <tr key={emp.id}>
                          <td>
                            <strong>{emp.name || "—"}</strong>
                          </td>

                          <td>
                            <span className="department-badge">
                              {emp.department || "—"}
                            </span>
                          </td>

                          <td className="salary-cell">
                            {formatCurrency(emp.salary)}
                          </td>
                        </tr>
                      ))}

                      {salaryEmployees.length === 0 && (
                        <tr>
                          <td colSpan="3" className="empty-state">
                            No salary records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          <footer className="footer">
            <span>© 2026 ELITE HR Management System</span>
            <span>Designed for Professional Management ✦</span>
          </footer>
        </div>
      </main>

      {/* CENTER DEPARTMENT DETAILS POPUP */}
      {chartDetail && (
        <div
          onClick={() => setChartDetail(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 99999,
            background: "rgba(0,0,0,0.78)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
        >
          <section
            ref={detailRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "1000px",
              height: "90vh",
              maxHeight: "90vh",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              padding: "25px",
              border: "1px solid #3475d5",
              borderRadius: "18px",
              background: "linear-gradient(135deg,#142447,#101a35)",
              boxShadow: "0 20px 70px rgba(0,0,0,0.6)",
              color: "#fff",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                flex: "0 0 auto",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "15px",
                marginBottom: "22px",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: "24px" }}>
                  ✦ {chartDetail.title}
                </h2>

                <p style={{ color: "#aab8d4", marginTop: "8px" }}>
                  Employee records for {chartDetail.department} department
                </p>
              </div>

              <button
                onClick={() => setChartDetail(null)}
                style={{
                  background: "#dc3545",
                  color: "#fff",
                  border: "none",
                  borderRadius: "8px",
                  padding: "10px 16px",
                  cursor: "pointer",
                  fontWeight: "bold",
                  flexShrink: 0,
                }}
              >
                ✕ Close
              </button>
            </div>

            {/* SUMMARY CARDS */}
            <div
              style={{
                flex: "0 0 auto",
                display: "flex",
                gap: "15px",
                flexWrap: "wrap",
                marginBottom: "20px",
              }}
            >
              <div
                style={{
                  flex: 1,
                  minWidth: "170px",
                  padding: "17px",
                  background: "#1c3155",
                  borderRadius: "10px",
                }}
              >
                <span style={{ color: "#aab8d4" }}>Total Employees</span>
                <h2 style={{ color: "#fff", marginTop: "7px" }}>
                  {
                    employees.filter(
                      (emp) => emp.department === chartDetail.department
                    ).length
                  }
                </h2>
              </div>

              <div
                style={{
                  flex: 1,
                  minWidth: "170px",
                  padding: "17px",
                  background: "#1c3155",
                  borderRadius: "10px",
                }}
              >
                <span style={{ color: "#aab8d4" }}>Total Salary</span>
                <h2 style={{ color: "#34d399", marginTop: "7px" }}>
                  {formatCurrency(
                    employees
                      .filter(
                        (emp) => emp.department === chartDetail.department
                      )
                      .reduce(
                        (sum, emp) => sum + Number(emp.salary || 0),
                        0
                      )
                  )}
                </h2>
              </div>
            </div>

            {/* SEARCH AND PAGE SIZE */}
            <div
              style={{
                flex: "0 0 auto",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "15px",
                flexWrap: "wrap",
                marginBottom: "18px",
              }}
            >
              <div style={{ color: "#cbd5e1" }}>
                Show

                <select
                  value={detailPageSize}
                  onChange={(e) => {
                    setDetailPageSize(Number(e.target.value));
                    setDetailPage(1);
                  }}
                  style={{
                    padding: "9px",
                    margin: "0 8px",
                    borderRadius: "7px",
                    background: "#172443",
                    color: "#fff",
                    border: "1px solid #334b70",
                  }}
                >
                  {[5, 10, 25, 50].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>

                entries
              </div>

              <input
                type="search"
                placeholder="⌕ Search name, email, salary..."
                value={detailSearch}
                onChange={(e) => {
                  setDetailSearch(e.target.value);
                  setDetailPage(1);
                }}
                style={{
                  width: "min(100%,320px)",
                  padding: "11px 14px",
                  borderRadius: "8px",
                  border: "1px solid #334b70",
                  background: "#172443",
                  color: "#fff",
                  outline: "none",
                }}
              />
            </div>

            {/* EMPLOYEE TABLE - ONLY THIS AREA SCROLLS */}
            <div
              className="table-wrapper department-records-scroll"
              style={{
                flex: "1 1 0%",
                minHeight: 0,
                height: 0,
                overflowY: "auto",
                overflowX: "auto",
              }}
            >
              <table>
                <thead>
                  <tr>
                    {[
                      ["EMPLOYEE NAME", "name"],
                      ["EMAIL ADDRESS", "email"],
                      ["DEPARTMENT", "department"],
                      ["SALARY", "salary"],
                    ].map(([label, key]) => (
                      <th
                        key={key}
                        onClick={() => handleDetailSort(key)}
                        title="Click to sort"
                        style={{
                          cursor: "pointer",
                          userSelect: "none",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {label}
                        <span
                          style={{
                            marginLeft: "9px",
                            color: "#60a5fa",
                            fontSize: "12px",
                          }}
                        >
                          {detailSortArrow(key)}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {currentDetailEmployees.map((emp) => (
                    <tr key={emp.id}>
                      <td>
                        <div className="employee-cell">
                          <div className="employee-avatar">
                            {(emp.name || "?").charAt(0).toUpperCase()}
                          </div>
                          <strong>{emp.name || "—"}</strong>
                        </div>
                      </td>

                      <td>{emp.email || "—"}</td>

                      <td>
                        <span className="department-badge">
                          {emp.department || "—"}
                        </span>
                      </td>

                      <td className="salary-cell">
                        {formatCurrency(emp.salary)}
                      </td>
                    </tr>
                  ))}

                  {currentDetailEmployees.length === 0 && (
                    <tr>
                      <td colSpan="4" className="empty-state">
                        No matching employee records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* PAGINATION */}
            <div
              className="pagination"
              style={{
                flex: "0 0 auto",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
                marginTop: "20px",
              }}
            >
              <span>
                Showing{" "}
                {filteredDetailEmployees.length === 0
                  ? 0
                  : (safeDetailPage - 1) * detailPageSize + 1}
                {" "}to{" "}
                {Math.min(
                  safeDetailPage * detailPageSize,
                  filteredDetailEmployees.length
                )}
                {" "}of {filteredDetailEmployees.length} entries
              </span>

              <div className="page-buttons">
                <button
                  disabled={safeDetailPage === 1}
                  onClick={() => setDetailPage(safeDetailPage - 1)}
                >
                  Previous
                </button>

                {Array.from(
                  { length: detailTotalPages },
                  (_, i) => i + 1
                ).map((n) => (
                  <button
                    key={n}
                    className={
                      safeDetailPage === n ? "selected-page" : ""
                    }
                    onClick={() => setDetailPage(n)}
                  >
                    {n}
                  </button>
                ))}

                <button
                  disabled={safeDetailPage === detailTotalPages}
                  onClick={() => setDetailPage(safeDetailPage + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* RESTORE DELETED EMPLOYEE TABLE COLUMNS */}
      {showRestoreColumns && (
        <div className="crud-modal-overlay" onClick={() => setShowRestoreColumns(false)} role="presentation">
          <section className="crud-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="restore-columns-title">
            <div className="crud-modal-header">
              <div><span className="eyebrow">EMPLOYEE LIST</span><h2 id="restore-columns-title">Restore Deleted Columns</h2><p>Select the columns you want to show again.</p></div>
              <button type="button" className="crud-modal-close" onClick={() => setShowRestoreColumns(false)} aria-label="Close">✕</button>
            </div>
            <div className="crud-modal-body">
              {deletedEmployeeColumns.length === 0 ? (
                <p>No deleted columns to restore.</p>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  {deletedEmployeeColumns.map((key) => (
                    <label key={key} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                      <input type="checkbox" checked={selectedRestoreColumns.includes(key)} onChange={(e) => setSelectedRestoreColumns((prev) => e.target.checked ? [...prev, key] : prev.filter((item) => item !== key))} />
                      {employeeColumnLabels[key] || key.toUpperCase()}
                    </label>
                  ))}
                </div>
              )}
              <div className="form-actions crud-modal-actions">
                <button type="button" className="cancel-btn" onClick={() => setShowRestoreColumns(false)}>Cancel</button>
                <button type="button" className="primary-btn" onClick={submitRestoreEmployeeColumns} disabled={deletedEmployeeColumns.length === 0}>Submit</button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ADD / EDIT DEPARTMENT POPUP - SAME MODAL STYLE AS EMPLOYEE FORM */}
      {departmentModal && (
        <div
          className="crud-modal-overlay"
          onClick={closeDepartmentModal}
          role="presentation"
        >
          <section
            className="crud-modal department-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="department-modal-title"
          >
            <div className="crud-modal-header">
              <div>
                <span className="eyebrow">ORGANIZATION DETAILS</span>
                <h2 id="department-modal-title">
                  {departmentEditing
                    ? "Edit Department Details"
                    : "Add New Department"}
                </h2>

                <p>
                  {departmentEditing
                    ? "Update the department name below. Existing employee records will be updated too."
                    : "Enter the department information below."}
                </p>
              </div>

              <button
                type="button"
                className="crud-modal-close"
                onClick={closeDepartmentModal}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="crud-modal-body">
              <form onSubmit={saveDepartment}>
                <div className="form-grid">
                  <div
                    className="form-group"
                    style={{ gridColumn: "1 / -1" }}
                  >
                    <label htmlFor="department-name-input">
                      Department Name
                    </label>

                    <input
                      id="department-name-input"
                      type="text"
                      autoFocus
                      value={departmentName}
                      onChange={(e) => setDepartmentName(e.target.value)}
                      placeholder="Enter department name"
                      maxLength={40}
                      required
                    />
                  </div>
                </div>

                <div className="form-actions crud-modal-actions">
                  <button
                    type="button"
                    className="cancel-btn"
                    onClick={closeDepartmentModal}
                  >
                    Cancel
                  </button>

                  <button type="submit" className="primary-btn">
                    {departmentEditing
                      ? "✓ Update Department"
                      : "+ Add Department"}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      )}

      {/* DEPARTMENT DELETE CONFIRMATION POPUP */}
      {departmentDeleteTarget && (
        <div
          className="crud-modal-overlay"
          onClick={() => setDepartmentDeleteTarget(null)}
          role="presentation"
        >
          <section
            className="crud-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="department-delete-title"
          >
            <div className="crud-modal-header">
              <div>
                <span className="eyebrow">CONFIRMATION</span>
                <h2 id="department-delete-title">Delete Department?</h2>
                <p>This action cannot be undone.</p>
              </div>

              <button
                type="button"
                className="crud-modal-close"
                onClick={() => setDepartmentDeleteTarget(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="crud-modal-body">
              <p style={{ color: "#dbeafe", marginTop: 0 }}>
                Are you sure you want to delete{" "}
                <strong>{departmentDeleteTarget}</strong>?
              </p>

              <div className="form-actions crud-modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={() => setDepartmentDeleteTarget(null)}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="delete-btn"
                  onClick={confirmDepartmentDelete}
                >
                  Yes, Delete
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* CUSTOM DELETE CONFIRMATION POPUP */}
      {deleteTarget && (
        <div
          className="crud-modal-overlay"
          onClick={() => setDeleteTarget(null)}
          role="presentation"
        >
          <section
            className="crud-modal delete-confirm-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <div className="crud-modal-header">
              <div>
                <span className="eyebrow">CONFIRMATION</span>
                <h2 id="delete-title">Delete Employee?</h2>
                <p>This action cannot be undone.</p>
              </div>

              <button
                type="button"
                className="crud-modal-close"
                onClick={() => setDeleteTarget(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="crud-modal-body">
              <p style={{ color: "#dbeafe", marginTop: 0 }}>
                Are you sure you want to delete{" "}
                <strong>{deleteTarget.name || "this employee"}</strong>?
              </p>

              <div className="form-actions crud-modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="delete-btn"
                  onClick={confirmDelete}
                >
                  Yes, Delete
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
