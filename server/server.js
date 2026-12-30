const Y = require("yjs");
const Room = require("./models/Room");
const authRoutes = require("./routes/authRoutes");
const codeRoutes = require("./routes/codeRoutes");

require("dotenv").config();

const connectDB = require("./config/db");

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const User = require("./models/User");

const app = express();

app.use(express.json());


const allowedOrigins = (
  process.env.CLIENT_URL || "http://localhost:5173"
)
  .split(",")
  .map((origin) => origin.trim());

app.use(cors({
  origin: allowedOrigins,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
}));


const server = http.createServer(app);

app.use("/api/auth", authRoutes);
app.use("/api", codeRoutes);

const yDocs = new Map();

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});



// Socket authentication middleware
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token;

    if (!token) {
      return next(new Error("Authentication error"));
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    const user = await User.findById(decoded.userId)
      .select("-password");

    if (!user) {
      return next(new Error("User not found"));
    }

    socket.user = user;

    next();

  } catch (error) {
    next(new Error("Authentication error"));
  }
});

const CURSOR_COLORS = [
  "blue",
  "green",
  "purple",
  "orange",
  "pink",
  "cyan",
  "yellow",
  "red",
  "teal",
  "violet",
  "lime",
  "rose",
  "indigo",
  "amber",
  "emerald",
  "sky",
  "fuchsia",
  "red-orange",
  "turquoise",
  "magenta",
];

// Socket connection
io.on("connection", (socket) => {
  console.log("User Connected:", socket.id);

  socket.on("join-room", async (roomId) => {
    try {
      const room = await Room.findOneAndUpdate(
        { roomId },
        {
          $setOnInsert: { roomId },
        },
        {
          upsert: true,
          returnDocument: "after",
        }
      );

      // Join Socket.IO room
      socket.join(roomId);
      
      // Initialize or retrieve the shared Yjs document for this room
      let ydoc = yDocs.get(roomId);

      if (!ydoc) {
        ydoc = new Y.Doc();

        const ytext = ydoc.getText("code");
        const initialCode = room.code || "";

        if (initialCode.length > 0) {
          ytext.insert(0, initialCode);
        }

        yDocs.set(roomId, ydoc);
      }

      // Send the current shared document state to this user
      socket.emit("y-sync", Y.encodeStateAsUpdate(ydoc));

      // Remember which room this socket belongs to
      socket.data.roomId = roomId;

      // Get users already in the room
      const existingSockets = await io.in(roomId).fetchSockets();

      // Get colors currently being used
      const usedColors = existingSockets
       .map((connectedSocket) => connectedSocket.data.cursorColor)
       .filter(Boolean);

      // Find the first unused color
      const availableColor = CURSOR_COLORS.find(
        (color) => !usedColors.includes(color)
      );

      // Assign color to this user
      socket.data.cursorColor =
        availableColor || CURSOR_COLORS[0];

      // Send saved code
      socket.emit("load-code", room.code);

      // Send saved chat
      socket.emit("load-chat", room.chat);

      // Get all sockets currently inside this room
      const sockets = await io.in(roomId).fetchSockets();

      const existingCursors = sockets
       .filter(
         (connectedSocket) =>
           connectedSocket.id !== socket.id &&
           connectedSocket.data.cursor
        )
        .map((connectedSocket) => ({
          socketId: connectedSocket.id,
          name: connectedSocket.user.name,
          color: connectedSocket.data.cursorColor,
          position: connectedSocket.data.cursor.position,
          selection: connectedSocket.data.cursor.selection,
      }));

     socket.emit("existing-cursors", existingCursors);

      const userList = sockets.map((connectedSocket) => ({
        socketId: connectedSocket.id,
        name: connectedSocket.user.name,
        color: connectedSocket.data.cursorColor,
      }));

      console.log("Sending user list:", userList);

      // Send updated list to everyone
      io.to(roomId).emit("user-list", userList);

      console.log(`${socket.id} joined room ${roomId}`);

    } catch (error) {
      console.error("Join room error:", error);
    }
  });

  
socket.on("y-update", async ({ roomId, update }) => {
  try {
    if (socket.data.roomId !== roomId) {
      return;
    }

    const ydoc = yDocs.get(roomId);

    if (!ydoc || !update) {
      return;
    }

    const updateBuffer = new Uint8Array(update);

    // Apply the update to the shared Yjs document.
    Y.applyUpdate(ydoc, updateBuffer);

    // Broadcast the update to other users.
    socket.to(roomId).emit("y-update", Array.from(updateBuffer));

    // Save the latest shared code to MongoDB.
    await Room.findOneAndUpdate(
      { roomId },
      { code: ydoc.getText("code").toString() }
    );

    console.log("Saved room code:",roomId,ydoc.getText("code").length,"characters");
    
  } catch (error) {
    console.error("Yjs update error:", error);
  }
});


  socket.on("y-sync-request", ({ roomId }) => {
  try {
    if (socket.data.roomId !== roomId) {
      return;
    }

    const ydoc = yDocs.get(roomId);

    if (!ydoc) {
      return;
    }

    socket.emit("y-sync", Y.encodeStateAsUpdate(ydoc));
  } catch (error) {
    console.error("Yjs sync error:", error);
  }
});
  
    // =========================
  // Cursor / Selection Sync
  // =========================

  socket.on("cursor-move", (data) => {
    try {
      const { roomId, position, selection } = data;

      // Make sure the socket is actually in this room
      if (socket.data.roomId !== roomId) {
        return;
      }

      if (!position) {
        return;
      }

      // Store cursor temporarily on the socket.
      // This is NOT persisted in MongoDB.
      socket.data.cursor = {
        position,
        selection: selection || null,
      };

      // Send cursor information to everyone else in the room
      socket.to(roomId).emit("remote-cursor", {
        socketId: socket.id,
        name: socket.user.name,
        color: socket.data.cursorColor,
        position,
        selection: selection || null,
      });

    } catch (error) {
      console.error("Cursor sync error:", error);
    }
  });

  socket.on("send-message", async (data) => {
    try {
      const chatMessage = {
        sender: socket.user.name,
        message: data.message,
        timestamp: new Date(),
      };

      await Room.findOneAndUpdate(
        { roomId: data.roomId },
        {
          $push: {
            chat: chatMessage,
          },
        }
      );

      io.to(data.roomId).emit(
        "receive-message",
        chatMessage
      );

    } catch (error) {
      console.error("Send message error:", error);
    }
  });

  socket.on("leave-room", async (roomId) => {
  try {
    // Make sure this socket is actually in this room
    if (socket.data.roomId !== roomId) {
      return;
    }

    // Leave the Socket.IO room
    socket.leave(roomId);

    socket.to(roomId).emit("cursor-left", {
      socketId: socket.id,
    });

    socket.data.cursor = null;
    socket.data.cursorColor = null;

    // Clear stored room information
    socket.data.roomId = null;

    // Get remaining users
    const sockets = await io.in(roomId).fetchSockets();

    const userList = sockets.map((connectedSocket) => ({
      socketId: connectedSocket.id,
      name: connectedSocket.user.name,
      color: connectedSocket.data.cursorColor,
    }));

    console.log(
      "Updated user list after leaving:",
      userList
    );

    // Tell remaining users about the updated list
    io.to(roomId).emit("user-list", userList);

  } catch (error) {
    console.error("Leave room error:", error);
  }
});

  socket.on("disconnect", async () => {
    console.log("User Disconnected:", socket.id);

    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    socket.to(roomId).emit("cursor-left", {
      socketId: socket.id,
    });
    
    try {
      // Get remaining users in the room
      const sockets = await io.in(roomId).fetchSockets();

      const userList = sockets.map((connectedSocket) => ({
        socketId: connectedSocket.id,
        name: connectedSocket.user.name,
      }));

      console.log(
        "Updated user list after disconnect:",
        userList
      );

      io.to(roomId).emit(
        "user-list",
        userList
      );

    } catch (error) {
      console.error("Disconnect error:", error);
    }
  });
});

const startServer = async () => {
  try {
    await connectDB();

    const PORT = process.env.PORT || 5000;

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

module.exports = { app, server, startServer };
