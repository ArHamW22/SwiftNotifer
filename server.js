const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Enable CORS for all routes
app.use(cors());
app.use(express.json());

// Store active pet findings
let activePets = [];
const MAX_PETS = 50; // Keep last 50 findings

// WebSocket connections
const clients = new Set();

wss.on('connection', (ws) => {
    console.log('New client connected');
    clients.add(ws);
    
    // Send existing pets to new client
    ws.send(JSON.stringify({
        type: 'initial',
        pets: activePets
    }));
    
    ws.on('close', () => {
        console.log('Client disconnected');
        clients.delete(ws);
    });
    
    ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        clients.delete(ws);
    });
});

// Broadcast to all connected clients
function broadcast(data) {
    const message = JSON.stringify(data);
    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

// REST API endpoint for scanner to post findings
app.post('/api/found', (req, res) => {
    try {
        const { pets, jobId, placeId, timestamp } = req.body;
        
        if (!pets || !Array.isArray(pets) || pets.length === 0) {
            return res.status(400).json({ error: 'Invalid pets array' });
        }
        
        if (!jobId || !placeId) {
            return res.status(400).json({ error: 'Missing jobId or placeId' });
        }
        
        const finding = {
            id: Date.now() + Math.random(),
            pets: pets,
            jobId: jobId,
            placeId: placeId,
            timestamp: timestamp || Date.now(),
            expiresAt: Date.now() + (5 * 60 * 1000) // Expire after 5 minutes
        };
        
        // Add to active pets
        activePets.unshift(finding);
        
        // Keep only MAX_PETS
        if (activePets.length > MAX_PETS) {
            activePets = activePets.slice(0, MAX_PETS);
        }
        
        // Broadcast to all connected clients
        broadcast({
            type: 'new_finding',
            finding: finding
        });
        
        console.log(`New finding: ${pets.length} pet(s) - JobId: ${jobId}`);
        
        res.json({ 
            success: true, 
            message: 'Finding recorded',
            petsFound: pets.length 
        });
        
    } catch (error) {
        console.error('Error processing finding:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get all active findings
app.get('/api/pets', (req, res) => {
    // Filter out expired pets
    const now = Date.now();
    activePets = activePets.filter(pet => pet.expiresAt > now);
    
    res.json({
        success: true,
        pets: activePets,
        count: activePets.length
    });
});

// Clear all findings (for testing)
app.post('/api/clear', (req, res) => {
    activePets = [];
    broadcast({ type: 'cleared' });
    res.json({ success: true, message: 'All findings cleared' });
});

// Health check
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        timestamp: Date.now(),
        activePets: activePets.length,
        connectedClients: clients.size
    });
});

// Root endpoint
app.get('/', (req, res) => {
    res.json({
        service: 'Brainrot Pet Tracker API',
        version: '1.0.0',
        endpoints: {
            'POST /api/found': 'Submit new pet finding',
            'GET /api/pets': 'Get all active findings',
            'POST /api/clear': 'Clear all findings',
            'GET /health': 'Health check',
            'WS /': 'WebSocket for real-time updates'
        }
    });
});

// Cleanup expired pets every minute
setInterval(() => {
    const before = activePets.length;
    const now = Date.now();
    activePets = activePets.filter(pet => pet.expiresAt > now);
    const after = activePets.length;
    
    if (before !== after) {
        console.log(`Cleaned up ${before - after} expired findings`);
        broadcast({
            type: 'cleanup',
            removed: before - after
        });
    }
}, 60000);

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📡 WebSocket server ready`);
});
