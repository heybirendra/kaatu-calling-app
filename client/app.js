const socket = io();

// DOM Elements
const joinScreen = document.getElementById('join-screen');
const callScreen = document.getElementById('call-screen');
const joinBtn = document.getElementById('join-btn');
const createRoomBtn = document.getElementById('create-room-btn');
const userNameInput = document.getElementById('user-name');
const roomIdInput = document.getElementById('room-id');
const currentRoomIdDisplay = document.getElementById('current-room-id');
const videoGrid = document.getElementById('video-grid');
const copyRoomBtn = document.getElementById('copy-room-btn');
const toggleVideoBtn = document.getElementById('toggle-video-btn');
const toggleAudioBtn = document.getElementById('toggle-audio-btn');
const shareScreenBtn = document.getElementById('share-screen-btn');
const leaveCallBtn = document.getElementById('leave-call-btn');
const toggleChatBtn = document.getElementById('toggle-chat-btn');
const closeChatBtn = document.getElementById('close-chat-btn');
const chatPanel = document.getElementById('chat-panel');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendMessageBtn = document.getElementById('send-message-btn');
const unreadBadge = document.getElementById('unread-count');

// State
let localStream;
let screenStream;
let myPeerConnection;
const peers = {}; // socketId -> RTCPeerConnection
let roomId;
let userName;
let isVideoEnabled = true;
let isAudioEnabled = true;
let isScreenSharing = false;
let unreadCount = 0;
let isChatOpen = false;

// WebRTC Configuration
const rtcConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// Event Listeners
joinBtn.addEventListener('click', joinRoom);
createRoomBtn.addEventListener('click', createRoom);
copyRoomBtn.addEventListener('click', copyRoomId);
toggleVideoBtn.addEventListener('click', toggleVideo);
toggleAudioBtn.addEventListener('click', toggleAudio);
shareScreenBtn.addEventListener('click', toggleScreenShare);
leaveCallBtn.addEventListener('click', leaveCall);
toggleChatBtn.addEventListener('click', toggleChat);
closeChatBtn.addEventListener('click', toggleChat);
sendMessageBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
});

// Socket Events
socket.on('user-joined', handleUserJoined);
socket.on('user-left', handleUserLeft);
socket.on('existing-participants', handleExistingParticipants);
socket.on('offer', handleOffer);
socket.on('answer', handleAnswer);
socket.on('ice-candidate', handleIceCandidate);
socket.on('chat-message', handleChatMessage);
socket.on('user-video-toggled', handleUserVideoToggled);
socket.on('user-audio-toggled', handleUserAudioToggled);

// Functions

function createRoom() {
    const newRoomId = Math.random().toString(36).substring(2, 8);
    roomIdInput.value = newRoomId;
    // Auto-focus name input
    userNameInput.focus();
}

async function joinRoom() {
    userName = userNameInput.value.trim();
    roomId = roomIdInput.value.trim();

    if (!userName || !roomId) {
        alert('Please enter your name and a room ID');
        return;
    }

    try {
        // Get media stream
        localStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: true
        });

        // Switch screens
        joinScreen.classList.remove('active');
        callScreen.classList.add('active');
        currentRoomIdDisplay.textContent = roomId;

        // Add local video
        addVideoStream(localStream, true, socket.id, userName);

        // Join room via socket
        socket.emit('join-room', { roomId, userName });

    } catch (err) {
        console.error('Error accessing media devices:', err);
        alert('Could not access camera/microphone. Please check permissions.');
    }
}

function addVideoStream(stream, isLocal, id, name) {
    const container = document.createElement('div');
    container.className = `video-container ${isLocal ? 'local' : ''}`;
    container.id = `video-wrapper-${id}`;

    const video = document.createElement('video');
    video.srcObject = stream;
    video.autoplay = true;
    if (isLocal) video.muted = true;
    video.playsInline = true;

    const overlay = document.createElement('div');
    overlay.className = 'video-overlay';

    const nameTag = document.createElement('span');
    nameTag.className = 'participant-name';
    nameTag.textContent = isLocal ? `${name} (You)` : name;

    const statusIcons = document.createElement('div');
    statusIcons.className = 'video-status';
    // Add icons for mute status if needed

    overlay.appendChild(nameTag);
    overlay.appendChild(statusIcons);

    container.appendChild(video);
    container.appendChild(overlay);

    videoGrid.appendChild(container);
}

function handleUserJoined({ socketId, userName: newUserName }) {
    console.log(`${newUserName} joined`);
    createPeerConnection(socketId, newUserName, true); // Initiator
}

function handleExistingParticipants(participants) {
    participants.forEach(p => {
        createPeerConnection(p.socketId, p.userName, false); // Not initiator
    });
}

function createPeerConnection(socketId, remoteUserName, isInitiator) {
    const pc = new RTCPeerConnection(rtcConfig);
    peers[socketId] = pc;

    // Add local tracks to peer connection
    localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
    });

    // Handle remote stream
    pc.ontrack = (event) => {
        const existingVideo = document.getElementById(`video-wrapper-${socketId}`);
        if (!existingVideo) {
            addVideoStream(event.streams[0], false, socketId, remoteUserName);
        }
    };

    // Handle ICE candidates
    pc.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('ice-candidate', {
                candidate: event.candidate,
                to: socketId
            });
        }
    };

    // Negotiation needed (only for initiator)
    if (isInitiator) {
        pc.onnegotiationneeded = async () => {
            try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                socket.emit('offer', {
                    offer,
                    to: socketId,
                    from: socket.id,
                    userName
                });
            } catch (err) {
                console.error('Error creating offer:', err);
            }
        };
    }

    return pc;
}

async function handleOffer({ offer, from, userName: remoteName }) {
    const pc = peers[from] || createPeerConnection(from, remoteName, false);

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        socket.emit('answer', {
            answer,
            to: from
        });
    } catch (err) {
        console.error('Error handling offer:', err);
    }
}

async function handleAnswer({ answer, from }) {
    const pc = peers[from];
    if (pc) {
        try {
            await pc.setRemoteDescription(new RTCSessionDescription(answer));
        } catch (err) {
            console.error('Error handling answer:', err);
        }
    }
}

async function handleIceCandidate({ candidate, from }) {
    const pc = peers[from];
    if (pc) {
        try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
            console.error('Error adding ICE candidate:', err);
        }
    }
}

function handleUserLeft({ socketId, userName }) {
    // Remove video element
    const videoWrapper = document.getElementById(`video-wrapper-${socketId}`);
    if (videoWrapper) videoWrapper.remove();

    // Close peer connection
    if (peers[socketId]) {
        peers[socketId].close();
        delete peers[socketId];
    }

    addSystemMessage(`${userName} left the meeting`);
}

// Controls
function toggleVideo() {
    isVideoEnabled = !isVideoEnabled;
    localStream.getVideoTracks()[0].enabled = isVideoEnabled;
    toggleVideoBtn.classList.toggle('active');
    socket.emit('toggle-video', { roomId, enabled: isVideoEnabled });
}

function toggleAudio() {
    isAudioEnabled = !isAudioEnabled;
    localStream.getAudioTracks()[0].enabled = isAudioEnabled;
    toggleAudioBtn.classList.toggle('active');
    socket.emit('toggle-audio', { roomId, enabled: isAudioEnabled });
}

async function toggleScreenShare() {
    if (!isScreenSharing) {
        try {
            screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
            const screenTrack = screenStream.getVideoTracks()[0];

            // Replace video track in all peer connections
            Object.values(peers).forEach(pc => {
                const sender = pc.getSenders().find(s => s.track.kind === 'video');
                if (sender) {
                    sender.replaceTrack(screenTrack);
                }
            });

            // Update local video preview
            const localVideo = document.querySelector('.video-container.local video');
            localVideo.srcObject = screenStream;

            screenTrack.onended = () => {
                stopScreenSharing();
            };

            isScreenSharing = true;
            shareScreenBtn.classList.add('active');
            socket.emit('screen-share-started', { roomId, userName });

        } catch (err) {
            console.error('Error sharing screen:', err);
        }
    } else {
        stopScreenSharing();
    }
}

function stopScreenSharing() {
    if (screenStream) {
        screenStream.getTracks().forEach(track => track.stop());
    }

    // Revert to camera track
    const videoTrack = localStream.getVideoTracks()[0];
    Object.values(peers).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track.kind === 'video');
        if (sender) {
            sender.replaceTrack(videoTrack);
        }
    });

    // Update local video preview
    const localVideo = document.querySelector('.video-container.local video');
    localVideo.srcObject = localStream;

    isScreenSharing = false;
    shareScreenBtn.classList.remove('active');
    socket.emit('screen-share-stopped', { roomId });
}

function leaveCall() {
    socket.disconnect();
    location.reload();
}

function copyRoomId() {
    navigator.clipboard.writeText(roomId);
    const originalIcon = copyRoomBtn.innerHTML;
    copyRoomBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 6L9 17l-5-5" stroke-width="2"/></svg>`;
    setTimeout(() => {
        copyRoomBtn.innerHTML = originalIcon;
    }, 2000);
}

// Chat
function toggleChat() {
    isChatOpen = !isChatOpen;
    chatPanel.classList.toggle('active');
    if (isChatOpen) {
        unreadCount = 0;
        unreadBadge.textContent = '0';
        unreadBadge.classList.remove('show');
    }
}

function sendMessage() {
    const message = chatInput.value.trim();
    if (message) {
        socket.emit('chat-message', { roomId, message, userName });
        addChatMessage(userName, message, true);
        chatInput.value = '';
    }
}

function handleChatMessage({ message, userName: senderName, socketId }) {
    if (socketId !== socket.id) {
        addChatMessage(senderName, message, false);
        if (!isChatOpen) {
            unreadCount++;
            unreadBadge.textContent = unreadCount;
            unreadBadge.classList.add('show');
        }
    }
}

function addChatMessage(sender, message, isOwn) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `chat-message ${isOwn ? 'own' : ''}`;

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    msgDiv.innerHTML = `
        <div class="message-header">
            <span class="message-author">${isOwn ? 'You' : sender}</span>
            <span class="message-time">${time}</span>
        </div>
        <div class="message-content">${message}</div>
    `;

    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addSystemMessage(text) {
    const msgDiv = document.createElement('div');
    msgDiv.style.textAlign = 'center';
    msgDiv.style.color = 'var(--text-muted)';
    msgDiv.style.fontSize = '0.75rem';
    msgDiv.style.margin = '0.5rem 0';
    msgDiv.textContent = text;
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function handleUserVideoToggled({ socketId, enabled }) {
    // Could update UI to show camera off icon on the video tile
    console.log(`User ${socketId} video ${enabled ? 'enabled' : 'disabled'}`);
}

function handleUserAudioToggled({ socketId, enabled }) {
    // Could update UI to show mute icon on the video tile
    const videoWrapper = document.getElementById(`video-wrapper-${socketId}`);
    if (videoWrapper) {
        const statusIcons = videoWrapper.querySelector('.video-status');
        if (!enabled) {
            if (!statusIcons.querySelector('.muted-icon')) {
                const icon = document.createElement('div');
                icon.className = 'status-icon muted muted-icon';
                icon.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M1 1l22 22M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6" stroke-width="2"/></svg>`;
                statusIcons.appendChild(icon);
            }
        } else {
            const icon = statusIcons.querySelector('.muted-icon');
            if (icon) icon.remove();
        }
    }
}
