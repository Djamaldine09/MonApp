/**
 * Simple backend chat: Express + Socket.IO + MySQL
 *
 * Run:
 *   cd server
 *   npm install
 *   npm run dev
 *
 * Env:
 *   PORT=3001
 *   MYSQL_HOST=localhost
 *   MYSQL_PORT=3306
 *   MYSQL_USER=root
 *   MYSQL_PASSWORD=
 *   MYSQL_DATABASE=monapp
 *
 * NOTE: This is a starter backend. In production, add real auth (JWT), rate limiting, validation, etc.
 */

const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const mysql = require('mysql2/promise');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || 'localhost';
const API_URL = `http://${HOST}:${PORT}`;

const MYSQL_HOST = process.env.MYSQL_HOST || 'localhost';
const MYSQL_PORT = Number(process.env.MYSQL_PORT || 3306);
const MYSQL_USER = process.env.MYSQL_USER || 'root';
const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || '';
const MYSQL_DATABASE = process.env.MYSQL_DATABASE || 'monapp';

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Servir les fichiers statiques (avatars, etc)
app.use('/public', express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

const avatarsDir = path.join(__dirname, 'public', 'avatars');
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, avatarsDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, req.body.deviceId + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Seules les images sont autorisées'));
    }
  }
});

let pool;

async function initDb() {
  try {
    console.log('Initialisation de la base de données...');
    
    // Création de la pool de connexion
    pool = mysql.createPool({
      host: MYSQL_HOST,
      port: MYSQL_PORT,
      user: MYSQL_USER,
      password: MYSQL_PASSWORD,
      database: MYSQL_DATABASE,
      waitForConnections: true,
      connectionLimit: 10,
      namedPlaceholders: true,
      dateStrings: true,
    });

    // Test de connexion
    const connection = await pool.getConnection();
    console.log('✅ Connexion MySQL établie');
    connection.release();

    // Création des tables
    console.log('Création des tables...');
    
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        device_id VARCHAR(128) NOT NULL,
        display_name VARCHAR(64) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_device_id (device_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    console.log('✅ Table users créée/vérifiée');

    await pool.execute(`
      CREATE TABLE IF NOT EXISTS rooms (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        slug VARCHAR(64) NOT NULL,
        name VARCHAR(64) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_slug (slug)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    console.log('✅ Table rooms créée/vérifiée');

    await pool.execute(`
      CREATE TABLE IF NOT EXISTS messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        room_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        text TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_room_created (room_id, created_at),
        CONSTRAINT fk_messages_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
        CONSTRAINT fk_messages_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    console.log('✅ Table messages créée/vérifiée');

    // Ajoutez une table pour les profils
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS user_profiles (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NOT NULL,
        avatar_url VARCHAR(255),
        bio TEXT,
        stats_messages_sent INT DEFAULT 0,
        stats_rooms_joined INT DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_user (user_id),
        CONSTRAINT fk_profile_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    console.log('✅ Table user_profil créée/vérifiée');

    // Seed default room
    const [result] = await pool.execute(
      `INSERT INTO rooms (slug, name) VALUES ('general','General') ON DUPLICATE KEY UPDATE slug=slug`
    );
    
    if (result.affectedRows > 0) {
      console.log('✅ Salle "general" créée');
    } else {
      console.log('ℹ️ Salle "general" existe déjà');
    }

    console.log('✅ Base de données initialisée avec succès');
    
  } catch (error) {
    console.error('❌ Erreur lors de l\'initialisation de la base de données:', error.message);
    console.error('Détails:', error);
    throw error;
  }
}

async function getOrCreateRoom(slug) {
  const clean = String(slug || 'general').trim().toLowerCase();
  const [rows] = await pool.execute('SELECT id, slug, name FROM rooms WHERE slug = :slug LIMIT 1', {
    slug: clean,
  });
  if (rows.length) return rows[0];

  const name = clean.charAt(0).toUpperCase() + clean.slice(1);
  const [res] = await pool.execute('INSERT INTO rooms (slug, name) VALUES (:slug, :name)', {
    slug: clean,
    name,
  });
  return { id: res.insertId, slug: clean, name };
}

async function getOrCreateUser(deviceId, displayName) {
  const dId = String(deviceId || '').trim();
  if (!dId) {
    const err = new Error('deviceId requis');
    err.status = 400;
    throw err;
  }

  const name = String(displayName || 'Anonyme').trim().slice(0, 64) || 'Anonyme';

  const [rows] = await pool.execute(
    'SELECT id, device_id, display_name FROM users WHERE device_id = :deviceId LIMIT 1',
    { deviceId: dId }
  );
  if (rows.length) {
    // Update display name if changed
    if (rows[0].display_name !== name) {
      await pool.execute('UPDATE users SET display_name = :name WHERE id = :id', {
        id: rows[0].id,
        name,
      });
      rows[0].display_name = name;
    }
    return rows[0];
  }

  const [res] = await pool.execute(
    'INSERT INTO users (device_id, display_name) VALUES (:deviceId, :name)',
    { deviceId: dId, name }
  );
  return { id: res.insertId, device_id: dId, display_name: name };
}

// --- HTTP API
app.get('/health', (req, res) => {
  res.json({ ok: true, db: pool !== undefined });
});

app.get('/test-db', async (req, res) => {
  try {
    const [tables] = await pool.execute('SHOW TABLES');
    res.json({ 
      tables: tables.map(t => Object.values(t)[0]),
      database: MYSQL_DATABASE 
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Route pour récupérer un profil
app.get('/profile/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;
    
    console.log('GET /profile/:deviceId - recherche deviceId:', deviceId);
    
    const [rows] = await pool.execute(`
      SELECT 
        u.id,
        u.device_id as deviceId,
        u.display_name as displayName,
        up.avatar_url as avatar,
        up.bio,
        up.stats_messages_sent as messagesSent,
        up.stats_rooms_joined as roomsJoined,
        u.created_at as joinDate,
        u.updated_at as lastSeen
      FROM users u
      LEFT JOIN user_profiles up ON up.user_id = u.id
      WHERE u.device_id = :deviceId
      LIMIT 1
    `, { deviceId });

    console.log('Résultat de la requête:', rows.length ? { deviceId: rows[0].deviceId, displayName: rows[0].displayName } : 'rien');

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Profil non trouvé' });
    }

    res.json({
      ...rows[0],
      stats: {
        messagesSent: rows[0].messagesSent || 0,
        roomsJoined: rows[0].roomsJoined || 1,
        joinDate: rows[0].joinDate
      }
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Route pour mettre à jour un profil
app.put('/profile', async (req, res) => {
  try {
    const { deviceId, displayName, bio, avatar } = req.body;
    
    // Mettre à jour le nom d'affichage
    await pool.execute(
      'UPDATE users SET display_name = :displayName WHERE device_id = :deviceId',
      { displayName, deviceId }
    );

    // Récupérer l'ID utilisateur
    const [userRows] = await pool.execute(
      'SELECT id FROM users WHERE device_id = :deviceId LIMIT 1',
      { deviceId }
    );

    if (userRows.length === 0) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }

    const userId = userRows[0].id;

    let avatarUrl = null;

    // Si un avatar base64 est fourni, le sauvegarder en fichier
    if (avatar && avatar.startsWith('data:image')) {
      try {
        // Extraire le type MIME et les données base64
        const matches = avatar.match(/^data:image\/(\w+);base64,(.+)$/);
        if (matches) {
          const mimeType = matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          
          // Créer un nom de fichier unique
          const filename = `${deviceId}-${Date.now()}.${mimeType}`;
          const filepath = path.join(avatarsDir, filename);
          
          // Sauvegarder le fichier
          fs.writeFileSync(filepath, buffer);
          
          // Stocker l'URL relative
          avatarUrl = `/public/avatars/${filename}`;
        }
      } catch (error) {
        console.error('Erreur lors de la sauvegarde de l\'avatar:', error);
        // Continuer même si la sauvegarde échoue
      }
    }

    // Mettre à jour ou créer le profil
    const [profileRows] = await pool.execute(
      'SELECT id FROM user_profiles WHERE user_id = :userId LIMIT 1',
      { userId }
    );

    if (profileRows.length > 0) {
      // Mettre à jour le profil existant
      await pool.execute(`
        UPDATE user_profiles 
        SET avatar_url = :avatar, bio = :bio, updated_at = CURRENT_TIMESTAMP 
        WHERE user_id = :userId
      `, { avatar: avatarUrl, bio, userId });
    } else {
      // Créer un nouveau profil
      await pool.execute(`
        INSERT INTO user_profiles (user_id, avatar_url, bio) 
        VALUES (:userId, :avatar, :bio)
      `, { userId, avatar: avatarUrl, bio });
    }

    // Récupérer le profil mis à jour
    const [updatedRows] = await pool.execute(`
      SELECT 
        u.id,
        u.device_id as deviceId,
        u.display_name as displayName,
        up.avatar_url as avatar,
        up.bio,
        up.stats_messages_sent as messagesSent,
        up.stats_rooms_joined as roomsJoined,
        u.created_at as joinDate
      FROM users u
      LEFT JOIN user_profiles up ON up.user_id = u.id
      WHERE u.device_id = :deviceId
      LIMIT 1
    `, { deviceId });

    const updatedProfile = {
      ...updatedRows[0],
      stats: {
        messagesSent: updatedRows[0].messagesSent || 0,
        roomsJoined: updatedRows[0].roomsJoined || 1,
        joinDate: updatedRows[0].joinDate
      }
    };

    // Notifier via Socket.IO avec l'URL publique
    console.log('📤 Émission profile_updated:', updatedProfile.displayName, 'avatar:', !!updatedProfile.avatar);
    io.emit('profile_updated', { profile: updatedProfile });

    res.json(updatedProfile);
  } catch (e) {
    console.error('Erreur PUT /profile:', e);
    res.status(500).json({ error: e.message });
  }
});

// Route pour uploader un avatar (optionnelle)
app.post('/upload-avatar', upload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier uploadé' });
    }
    
     const avatarUrl = `${API_URL}/avatars/${req.file.filename}`;
    
    // Mettre à jour le profil dans la base de données
    const [userRows] = await pool.execute(
      'SELECT id FROM users WHERE device_id = :deviceId LIMIT 1',
      { deviceId: req.body.deviceId }
    );
    
    if (userRows.length > 0) {
      const userId = userRows[0].id;
      
      // Mettre à jour ou créer le profil
      const [profileRows] = await pool.execute(
        'SELECT id FROM user_profiles WHERE user_id = :userId LIMIT 1',
        { userId }
      );
      
      if (profileRows.length > 0) {
        await pool.execute(
          'UPDATE user_profiles SET avatar_url = :avatarUrl WHERE user_id = :userId',
          { avatarUrl, userId }
        );
      } else {
        await pool.execute(
          'INSERT INTO user_profiles (user_id, avatar_url) VALUES (:userId, :avatarUrl)',
          { userId, avatarUrl }
        );
      }
    }
    
    res.json({ avatarUrl });
  } catch (e) {
    console.error('Erreur upload:', e);
    res.status(500).json({ error: e.message });
  }
});


app.get('/rooms', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT slug, name FROM rooms ORDER BY slug ASC');
    res.json({ rooms: rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/login', async (req, res) => {
  try {
    const { deviceId, displayName } = req.body || {};
    const user = await getOrCreateUser(deviceId, displayName);
    res.json({ user: { id: user.id, deviceId: user.device_id, displayName: user.display_name } });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.get('/messages', async (req, res) => {
  try {
    const roomSlug = req.query.room || 'general';
    const limit = Math.min(Number(req.query.limit || 50), 200);
    const room = await getOrCreateRoom(roomSlug);

    const [rows] = await pool.execute(
      `
      SELECT m.id, m.text, m.created_at as createdAt,
             u.device_id as senderId, u.display_name as senderName
      FROM messages m
      JOIN users u ON u.id = m.user_id
      WHERE m.room_id = :roomId
      ORDER BY m.created_at DESC
      LIMIT :limit
      `,
      { roomId: room.id, limit }
    );

    console.log('GET /messages - premiers messages:', rows.slice(0, 2).map(r => ({ senderId: r.senderId, senderName: r.senderName })));
    res.json({ room: { slug: room.slug, name: room.name }, messages: rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/messages', async (req, res) => {
  try {
    const { room, deviceId, displayName, text, clientMessageId } = req.body || {};
    const msgText = String(text || '').trim();
    if (!msgText) return res.status(400).json({ error: 'text requis' });

    const roomRow = await getOrCreateRoom(room || 'general');
    const user = await getOrCreateUser(deviceId, displayName);

    const [ins] = await pool.execute(
      'INSERT INTO messages (room_id, user_id, text) VALUES (:roomId, :userId, :text)',
      { roomId: roomRow.id, userId: user.id, text: msgText }
    );

    const [rows] = await pool.execute(
      `
      SELECT m.id, m.text, m.created_at as createdAt,
             u.device_id as senderId, u.display_name as senderName
      FROM messages m
      JOIN users u ON u.id = m.user_id
      WHERE m.id = :id
      LIMIT 1
      `,
      { id: ins.insertId }
    );

    const message = rows[0];

    // Push realtime event
    io.to(`room:${roomRow.slug}`).emit('new_message', {
      room: roomRow.slug,
      message,
    });

    // ACK to sender sockets (same deviceId) that message is saved (✓)
    io.to(`user:${user.device_id}`).emit('message_saved', {
      room: roomRow.slug,
      messageId: message.id,
      clientMessageId: clientMessageId ? String(clientMessageId) : null,
    });

    res.json({ message });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// --- Socket.IO realtime
io.on('connection', (socket) => {
  console.log('Nouveau client connecté:', socket.id);

  socket.on('identify', (payload) => {
    const deviceId = String(payload?.deviceId || '').trim();
    if (!deviceId) return;
    socket.join(`user:${deviceId}`);
    console.log(`Client ${socket.id} identifié comme device: ${deviceId}`);
  });

  socket.on('join', (payload) => {
    const room = String(payload?.room || 'general').trim().toLowerCase();
    socket.join(`room:${room}`);
    socket.emit('joined', { room });
    console.log(`Client ${socket.id} a rejoint la salle: ${room}`);
  });

  socket.on('leave', (payload) => {
    const room = String(payload?.room || 'general').trim().toLowerCase();
    socket.leave(`room:${room}`);
    console.log(`Client ${socket.id} a quitté la salle: ${room}`);
  });

  socket.on('typing', (payload) => {
    const room = String(payload?.room || 'general').trim().toLowerCase();
    const displayName = String(payload?.displayName || 'Anonyme').trim().slice(0, 64) || 'Anonyme';
    const isTyping = !!payload?.isTyping;

    socket.to(`room:${room}`).emit('typing', {
      room,
      displayName,
      isTyping,
    });
  });

  socket.on('delivered', (payload) => {
    const room = String(payload?.room || 'general').trim().toLowerCase();
    const messageId = payload?.messageId;
    const fromDeviceId = String(payload?.fromDeviceId || '').trim();
    if (!fromDeviceId || !messageId) return;

    io.to(`user:${fromDeviceId}`).emit('message_delivered', {
      room,
      messageId,
    });
  });

  socket.on('read', (payload) => {
    const room = String(payload?.room || 'general').trim().toLowerCase();
    const messageId = payload?.messageId;
    const fromDeviceId = String(payload?.fromDeviceId || '').trim();
    if (!fromDeviceId || !messageId) return;

    io.to(`user:${fromDeviceId}`).emit('message_read', {
      room,
      messageId,
    });
  });

  socket.on('disconnect', () => {
    console.log('Client déconnecté:', socket.id);
  });
});

// Démarrer le serveur
initDb()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`✅ API listening on http://localhost:${PORT}`);
      console.log(`✅ MySQL: ${MYSQL_HOST}:${MYSQL_PORT} db=${MYSQL_DATABASE}`);
    });
  })
  .catch((e) => {
    console.error('❌ Failed to init DB:', e.message);
    console.error('Vérifiez que:');
    console.error('1. MySQL est démarré');
    console.error('2. La base "monapp" existe dans phpMyAdmin');
    console.error('3. Les identifiants MySQL sont corrects');
    process.exit(1);
  });