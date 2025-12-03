const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(cors());
app.use(express.json());
const path = require('path');
app.use(express.static(path.join(__dirname, '../client')));

const PORT = process.env.PORT || 3000;

// Store active rooms and participants
const rooms = new Map();

io.on('connection', (socket) => {
    console.log('New client connected:', socket.id);

    // Join a room
    socket.on('join-room', ({ roomId, userName }) => {
        socket.join(roomId);

        if (!rooms.has(roomId)) {
            rooms.set(roomId, new Map());
        }

        const room = rooms.get(roomId);
        room.set(socket.id, { userName, socketId: socket.id });

        // Notify others in the room
        socket.to(roomId).emit('user-joined', {
            socketId: socket.id,
            userName
        });

        // Send existing participants to the new user
        const participants = Array.from(room.values()).filter(p => p.socketId !== socket.id);
        socket.emit('existing-participants', participants);

        console.log(`User ${userName} (${socket.id}) joined room ${roomId}`);
    });

    // WebRTC signaling: offer
    socket.on('offer', ({ offer, to, from, userName }) => {
        io.to(to).emit('offer', {
            offer,
            from,
            userName
        });
    });

    // WebRTC signaling: answer
    socket.on('answer', ({ answer, to }) => {
        io.to(to).emit('answer', {
            answer,
            from: socket.id
        });
    });

    // WebRTC signaling: ICE candidate
    socket.on('ice-candidate', ({ candidate, to }) => {
        io.to(to).emit('ice-candidate', {
            candidate,
            from: socket.id
        });
    });

    // Chat message
    socket.on('chat-message', ({ roomId, message, userName }) => {
        io.to(roomId).emit('chat-message', {
            message,
            userName,
            socketId: socket.id,
            timestamp: new Date().toISOString()
        });
    });

    // Screen sharing started
    socket.on('screen-share-started', ({ roomId, userName }) => {
        socket.to(roomId).emit('screen-share-started', {
            socketId: socket.id,
            userName
        });
    });

    // Screen sharing stopped
    socket.on('screen-share-stopped', ({ roomId }) => {
        socket.to(roomId).emit('screen-share-stopped', {
            socketId: socket.id
        });
    });

    // Toggle video
    socket.on('toggle-video', ({ roomId, enabled }) => {
        socket.to(roomId).emit('user-video-toggled', {
            socketId: socket.id,
            enabled
        });
    });

    // Toggle audio
    socket.on('toggle-audio', ({ roomId, enabled }) => {
        socket.to(roomId).emit('user-audio-toggled', {
            socketId: socket.id,
            enabled
        });
    });

    // Disconnect
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);

        // Remove user from all rooms
        rooms.forEach((room, roomId) => {
            if (room.has(socket.id)) {
                const user = room.get(socket.id);
                room.delete(socket.id);

                // Notify others in the room
                socket.to(roomId).emit('user-left', {
                    socketId: socket.id,
                    userName: user.userName
                });

                // Clean up empty rooms
                if (room.size === 0) {
                    rooms.delete(roomId);
                }
            }
        });
    });
});

app.get('/health', (req, res) => {
    res.json({ status: 'ok', rooms: rooms.size });
});

server.listen(PORT, () => {
    console.log(`🚀 Kaatu Calling Server running on port ${PORT}`);
});
